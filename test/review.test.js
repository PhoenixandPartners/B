const test = require('node:test'), assert = require('node:assert');
const V = require('../js/review.js'), R = require('../js/rules.js'), { Match, pack } = require('../js/match.js');

const name = (p) => (p ? 'Zara' : 'You');
// A move record as the page saves it. `alts` are [steps, equity] pairs, best first.
function record(b, p, d, steps, alts, extra = {}) {
  const play = (list) => { const x = R.clone(b); for (const s of list) R.applyTo(x, p, s.from, s.to); return x; };
  const mine = alts.find(([s]) => pack(play(s)) === pack(play(steps)));
  return { t: 'move', p, d, steps, b: pack(b), e: pack(play(steps)), c: { cube: 1, owner: -1 }, a: { top: alts.map(([s, q]) => ({ s, q, w: 0.5 + q / 2, g: 0.1, lg: 0.1 })), q: mine[1], w: 0.5 + mine[1] / 2, g: 0.1, err: alts[0][1] - mine[1], forced: false, luck: 0, ...extra } };
}
const st = (from, to, hit = false) => ({ from, to, die: from - to, hit });
const start = R.startBoard();
const point5 = [st(7, 4), st(5, 4)], runner = [st(23, 20), st(12, 11)], slot = [st(12, 9), st(5, 4)];
const game = (log, winner = 0) => ({ mode: 'bot', you: 0, log: [{ t: 'open', p: 0, tries: [[3, 1]] }, ...log], result: { winner, kind: 1, points: 1 } });
// The first two moves count as book, so put two quiet ones in front.
const quiet = record(start, 1, [3, 1], point5, [[point5, 0.1], [runner, 0]]);
const after = (r) => V.report(game([quiet, quiet, r]), 0).events[2];

test('a move is classed by how much it gives away', () => {
  const cls = (loss) => after(record(start, 0, [3, 1], runner, [[point5, 0.1], [runner, 0.1 - loss]])).cls;
  assert.deepStrictEqual([0.004, 0.012, 0.03, 0.06, 0.09].map(cls), ['excellent', 'good', 'inaccuracy', 'mistake', 'blunder']);
  assert.equal(after(record(start, 0, [3, 1], point5, [[point5, 0.1], [runner, 0.05]])).cls, 'best');
  assert.equal(after(record(start, 0, [3, 1], point5, [[point5, 0.3], [runner, 0.05]])).cls, 'great');
});

test('sound opening moves are book, bad ones are not', () => {
  const first = (r) => V.report(game([r]), 0).events[0].cls;
  assert.equal(first(record(start, 0, [3, 1], point5, [[point5, 0.1], [runner, 0]])), 'book');
  assert.equal(first(record(start, 0, [3, 1], runner, [[point5, 0.1], [runner, 0]])), 'blunder');
});

test('forced moves and rolls that cannot be played do not count towards accuracy', () => {
  const r = record(start, 0, [3, 1], point5, [[point5, 0.1]], { forced: true }), rep = V.report(game([quiet, quiet, r]), 0);
  assert.equal(rep.events[2].cls, 'forced');
  assert.equal(rep.you.acc, null);
  assert.equal(rep.them.n, 2);
});

test('passing up a hit is a missed chance', () => {
  const b = R.clone(start); // the opponent has a lone checker on our 5 point (their 20)
  b[25 + 23] = 1; b[25 + 19] = 1;
  const hit = [st(7, 4, true), st(5, 4)], quietly = [st(23, 20), st(12, 11)];
  const e = after(record(b, 0, [3, 1], quietly, [[hit, 0.3], [quietly, 0.05]]));
  assert.equal(e.cls, 'miss');
  assert.match(V.explain(e, name), /makes your 5 point with a hit/);
});

test('accuracy is 100 for perfect play and falls with every point lost', () => {
  assert.equal(V.worth(0), 100);
  const acc = (loss) => V.report(game([quiet, quiet, record(start, 0, [3, 1], runner, [[point5, 0.1], [runner, 0.1 - loss]])]), 0).you.acc;
  assert.ok(acc(0.01) > acc(0.05) && acc(0.05) > acc(0.2) && acc(0.2) > 0);
});

test('shots are counted over all 36 rolls', () => {
  const b = new Int8Array(50);
  b[6] = 1; b[0] = 14; b[25 + 23] = 1; b[25 + 0] = 14; // our blot on 7, their checker on our 1 point, six away
  assert.equal(V.shots(b, 1), 17); // 11 sixes, 5-1 4-2 twice each, 3-3, 2-2
  b[4] = 2; b[2] = 2; b[0] = 10;   // making 5 and 3 takes away 4-2 and 2-2
  assert.equal(V.shots(b, 1), 14);
});

test('points are named as the player at the bottom sees them, whoever moves', () => {
  const mineIs = V.explain(after(record(start, 0, [3, 1], point5, [[point5, 0.1], [runner, 0]])), name);
  const theirsIs = V.explain(after(record(start, 1, [3, 1], point5, [[point5, 0.1], [runner, 0]])), name);
  assert.match(mineIs, /Makes your 5 point/);
  assert.match(theirsIs, /Makes their 5 point/);
});

test('a missed double is its own event before the move', () => {
  const r = record(start, 0, [3, 1], point5, [[point5, 0.1], [runner, 0]], { nc: 0.12, cw: 0.72 }), ev = V.report(game([quiet, quiet, r]), 0).events;
  assert.deepStrictEqual(ev.map((e) => e.kind), ['move', 'move', 'nodouble', 'move']);
  assert.equal(ev[2].cls, 'blunder');
  assert.match(V.explain(ev[2], name), /72% to win/);
});

test('winning chances are always the reviewed player’s', () => {
  const ev = V.report(game([quiet, quiet]), 0).events, swapped = V.report(game([quiet, quiet]), 1).events;
  assert.ok(Math.abs(ev[0].w - 0.45) < 1e-9 && Math.abs(swapped[0].w - 0.55) < 1e-9);
});

test('a whole random game with doubles can be reported and explained', () => {
  const m = new Match({ length: 5, mode: 'bot', level: 'x', you: 0 });
  m.open();
  let n = 0;
  while (m.s.phase !== 'over') {
    if (m.s.phase === 'roll') { if (n++ === 6 && m.canDouble()) { const w = m.s.turn; m.double(); Object.assign(m.s.log.at(-1), { a: { nd: 0.4, dt: 0.5, dp: 1, w: 0.7, g: 0.2, err: 0, take: true } }); m.take(); m.s.log.at(-1).a = { err: 0, w: 0.3 }; assert.equal(m.s.turn, w); } m.roll(); }
    const all = R.turns(m.board, m.s.turn, ...m.s.dice), t = all[Math.floor(Math.random() * all.length)], b = R.clone(m.board);
    if (t) for (const s of t.steps) m.play(s.from, s.to);
    m.endTurn();
    const r = m.s.log.at(-1).t === 'move' ? m.s.log.at(-1) : m.s.log.at(-2), alts = all.length ? [t, ...all.filter((x) => x !== t)].slice(0, 4).map((x, i) => [x.steps, 0.2 - i * 0.03]) : [[[], 0]];
    const played = r.steps; Object.assign(r, record(b, r.p, r.d, played, alts.map((x, i) => (i ? x : [played, x[1]])), { forced: all.length < 2 }));
  }
  const rep = V.report(m.s, 0, [{ key: 'a', name: 'A', pr: 2, rating: 2000 }, { key: 'b', name: 'B', pr: 20, rating: 1200 }]);
  for (const e of rep.events) { const t = V.explain(e, name); assert.ok(t && !/undefined|NaN|null/.test(t), t); assert.ok(V.CLASSES[e.cls], e.cls); }
  assert.ok(V.verdict(m.s, rep, name).length > 10);
  assert.ok(rep.you.like.rating >= 600 && rep.you.like.rating <= 2000);
});
