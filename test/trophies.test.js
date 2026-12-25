const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../js/trophies.js');
const { Match, pack } = require('../js/match.js');

const game = (o) => ({ won: true, kind: 1, how: 'off', cube: 1, points: 1, matchOver: false, length: 5, bot: 'rosa', prime: false, closeout: false, wasHit: true, barHits: 0, cashed: false, low: null, acc: null, n: 0, luck: null, ...o });
const bot = { key: 'rosa', rating: 1500 };

test('every achievement is well formed', () => {
  const keys = new Set();
  for (const a of T.LIST) {
    assert.ok(!keys.has(a.key)); keys.add(a.key);
    assert.equal(a.goals.length, a.how.length, a.key);
    assert.deepEqual([...a.goals].sort((x, y) => x - y), a.goals, a.key);
    assert.ok(a.goals.length <= 3 && a.name && a.group);
  }
});

test('nothing is earned by losing, except for finishing games', () => {
  const b = T.blank();
  for (let i = 0; i < 9; i++) assert.deepEqual(T.finish(b, game({ won: false }), bot).fresh, []);
  assert.deepEqual(T.finish(b, game({ won: false }), bot).fresh.map((x) => x.key), ['hourglass']);
});

test('medals: a game is bronze, a match to 3 silver with a prize, a match to 7 gold; never downgraded', () => {
  const b = T.blank();
  assert.deepEqual(T.finish(b, game(), bot).medal, { bot: 'rosa', tier: 'bronze', prize: false });
  assert.equal(T.finish(b, game(), bot).medal, null);
  assert.deepEqual(T.finish(b, game({ matchOver: true, length: 3 }), bot).medal, { bot: 'rosa', tier: 'silver', prize: true });
  assert.deepEqual(T.finish(b, game({ matchOver: true, length: 7 }), bot).medal, { bot: 'rosa', tier: 'gold', prize: false });
  assert.equal(T.finish(b, game(), bot).medal, null);
  assert.equal(b.bots.rosa, 3);
  assert.deepEqual(T.finish(T.blank(), game({ matchOver: true, length: 7 }), bot).medal, { bot: 'rosa', tier: 'gold', prize: true });
});

test('with hints a match still counts as a win, but not for silver, gold, rating or fine play', () => {
  const b = T.blank(), r = T.finish(b, game({ matchOver: true, length: 7, helped: true }), bot);
  assert.deepEqual([r.medal.tier, r.medal.prize, r.rating, b.rating, b.wins], ['bronze', false, null, 1500, 1]);
  assert.deepEqual(T.reviewed(b, game({ helped: true, acc: 99, n: 40 })), []);
});

test('each achievement is announced once per tier', () => {
  const b = T.blank(), seen = {};
  for (let i = 0; i < 120; i++) for (const a of T.finish(b, game({ kind: 2, barHits: 1 }), bot).fresh) { const k = a.key + a.tier; assert.ok(!seen[k], k); seen[k] = 1; }
  assert.ok(seen.hundredgold && seen.gammongold && seen.streakgold && seen.targetgold && seen.firstgold);
});

test('achievements that need the review arrive with it', () => {
  const b = T.blank();
  T.finish(b, game({ low: null }), bot);
  const got = T.reviewed(b, game({ low: 0.02, acc: 92.1, n: 30, luck: -1.2 }));
  assert.deepEqual(got.map((x) => [x.key, x.tier]), [['comeback', 'gold'], ['scales', 'gold'], ['seal', 'silver']]);
  assert.deepEqual(T.reviewed(b, game({ low: 0.02, acc: 92.1, n: 30, luck: -1.2 })), []);
  assert.deepEqual(T.reviewed(T.blank(), game({ won: false, acc: 99, n: 5 })), [], 'too few decisions to judge');
});

test('facts are read correctly from a real game log', () => {
  const m = new Match({ length: 1, level: 'zara', secret: 'ab'.repeat(32) });
  m.open();
  const at = (mine, theirs) => { const b = new Int8Array(50); for (const [k, n] of Object.entries(mine)) b[k - 1] = n; for (const [k, n] of Object.entries(theirs)) b[25 + (k - 1)] = n; return pack(b); };
  const wall = at({ 1: 2, 2: 2, 3: 2, 4: 2, 5: 2, 6: 3, 8: 2 }, { 25: 1, 6: 14 });
  m.s.log.push({ t: 'move', p: 0, d: [6, 1], steps: [{ from: 24, to: 18, die: 6, hit: true }], b: wall, e: wall, a: { w: 0.4 } });
  m.s.log.push({ t: 'move', p: 1, d: [6, 1], steps: [{ from: 5, to: 4, die: 1, hit: true }], b: wall, e: wall, a: { w: 0.93 } });
  m.s.phase = 'move'; m.finish(0, 2, 'off');
  const f = T.factsOf(m.s, 0, { acc: 94, n: 20, luck: 0.3 });
  assert.deepEqual([f.won, f.kind, f.prime, f.closeout, f.barHits, f.wasHit, f.matchOver, f.bot], [true, 2, true, true, 1, true, true, 'zara']);
  assert.ok(Math.abs(f.low - 0.07) < 1e-9);
  assert.equal(T.factsOf(m.s, 1, null).won, false);
});

test('rating: symmetric odds, sensible size, and it settles near true strength', () => {
  assert.ok(Math.abs(T.chance(1500, 1500, 5) - 0.5) < 1e-12);
  assert.ok(Math.abs(T.chance(1700, 1500, 7) + T.chance(1500, 1700, 7) - 1) < 1e-12);
  const b = T.blank(); let s = 7;
  const rnd = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296;
  let sum = 0, n = 0;
  for (let i = 0; i < 6000; i++) { T.rate(b, 1500, 5, rnd() < T.chance(1700, 1500, 5)); if (i > 1000) { sum += b.rating; n++; } }
  assert.ok(Math.abs(sum / n - 1700) < 40, `${sum / n}`);
});
