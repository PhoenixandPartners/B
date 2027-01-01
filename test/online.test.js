// Online matches: the dice two people throw together, the merged match, and two clients that talk
// through a database which is slow, forgetful and sometimes tampered with.
const test = require('node:test'), assert = require('node:assert/strict');
const O = require('../js/online.js'), R = require('../js/rules.js'), D = require('../js/dice.js'), { Match } = require('../js/match.js'), T = require('../js/trophies.js');
const { World, Client, sleep } = require('./fakedb.js');
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const copy = (x) => JSON.parse(JSON.stringify(x));

// ---------------------------------------------------------------- dice
test('a chain is published from its end, and only the true next link fits', () => {
  const seed = D.newSecret(), c = O.chain(seed, 50);
  assert.equal(c.length, 51); assert.equal(c[50], seed);
  for (let k = 1; k <= 50; k++) assert.equal(D.hex(D.sha256(c[k])), c[k - 1]);
  assert.deepEqual(O.follow([c[0]], 1, c[1]), [c[1]]);
  assert.deepEqual(O.follow([c[0], c[1]], 5, c[5]), c.slice(2, 6)); // several at once: the ones between follow from the last
  const bent = (x) => (x[0] === 'a' ? 'b' : 'a') + x.slice(1);
  for (let k = 1; k <= 50; k++) assert.equal(O.follow(c.slice(0, k), k, bent(c[k])), null);
  assert.equal(O.follow([c[0]], 1, c[2]), null, 'a link out of turn'); assert.equal(O.follow([c[0]], 2, c[1]), null, 'a link given twice');
  assert.equal(O.follow([c[0]], 1, D.newSecret()), null);
});

test('all 36 rolls come equally often', () => {
  const N = 360000, seen = new Array(36).fill(0), a = D.newSecret(), b = D.newSecret();
  for (let n = 0; n < N; n++) { const r = O.pair(a, b, n); seen[(r[0] - 1) * 6 + r[1] - 1]++; }
  const chi = seen.reduce((t, x) => t + (x - N / 36) ** 2 / (N / 36), 0);
  assert.ok(chi < 73.4, `chi squared ${chi.toFixed(1)}, where 35 degrees of freedom allow 73.4 one time in ten thousand`);
});

test('a roll depends on both links and on its number', () => {
  const a = D.newSecret(), b = D.newSecret(), rolls = (f) => Array.from({ length: 200 }, (_, i) => f(i).join('')).join(' ');
  const base = rolls((n) => O.pair(a, b, n));
  for (const other of [rolls((n) => O.pair(D.newSecret(), b, n)), rolls((n) => O.pair(a, D.newSecret(), n)), rolls((n) => O.pair(b, a, n)), rolls((n) => O.pair(a, b, n + 1))]) assert.notEqual(other, base);
  assert.equal(rolls((n) => O.pair(a, b, n)), base);
});

// ---------------------------------------------------------------- two lists, one match
// Plays a match straight from two lists, with a player's wishes drawn at random. Returns everything.
function play({ length = 3, cube = true, chain = 900, wild = 0.1, seed = [D.newSecret(), D.newSecret()], games = 99 } = {}) {
  const own = seed.map((s) => O.chain(s, chain)), acts = [[], []], links = [own[0], own[1]], core = new O.Replay({ length, cube, acts, links, chain }), events = [];
  for (let guard = 0; guard < 60000 && !core.done; guard++) {
    events.push(...core.run());
    if (core.done || core.s.gameNo > games) break;
    const p = [0, 1].find((q) => core.owes(q));
    if (p !== undefined) { acts[p].push(core.owes(p)); continue; }
    const w = core.waits();
    acts[w.p].push(choose(core, w, wild));
  }
  return { core, acts, own, events, length, cube, chain };
}
function choose(core, w, wild = 0.1) {
  const m = core.m, s = m.s;
  if (w.what === 'offer') return Math.random() < 0.5 ? 'y' : 'n';
  if (w.what === 'double') return Math.random() < 0.7 ? 't' : 'x';
  if (Math.random() < wild * 0.25) { const k = pick([1, 2, 3]); if (core.mayResign(s.turn, k) && core.can(s.turn, 'g' + k)) return 'g' + k; }
  if (w.what === 'roll') { if (m.stuck()) return Math.random() < 0.5 && m.canDouble() ? 'd' : 's'; return m.canDouble() && Math.random() < wild ? 'd' : 'r'; }
  return O.write(pick(R.turns(m.board, s.turn, ...s.dice)).steps);
}
const state = (core) => { const { you, ...s } = copy(core.s); return s; };

test('both clients build the same match, however the lists arrive', () => {
  for (let i = 0; i < 40; i++) {
    const g = play({ length: pick([0, 1, 3, 5, 7]), cube: i % 3 > 0, games: 4 }), links = g.own, want = state(g.core);
    for (const size of [1, 3, 1e9]) { // the same lists in pieces, one side running ahead of the other
      const acts = [[], []], core = new O.Replay({ length: g.length, cube: g.cube, acts, links, chain: g.chain, you: 1 }), events = [];
      let at = [0, 0];
      while (at[0] < g.acts[0].length || at[1] < g.acts[1].length) { const p = Math.random() < 0.5 ? 0 : 1, n = Math.ceil(Math.random() * size); acts[p].push(...g.acts[p].slice(at[p], at[p] + n)); at[p] += n; events.push(...core.run()); }
      assert.deepEqual(state(core), want); assert.equal(core.fault, null); assert.equal(core.count, g.core.count); // whatever the order, the same number of steps
    }
  }
});

test('a match follows the rules of js/match.js to the letter', () => {
  let crawford = 0, jacoby = 0, doubled = 0, offers = 0, refused = 0, drops = 0;
  for (let i = 0; i < 120; i++) {
    const g = play({ length: pick([0, 1, 3, 5]), cube: i % 4 > 0, games: 6, wild: 0.15 });
    const s = g.core.s, L = g.core.m;
    assert.equal(g.core.fault, null);
    if (s.length && g.core.over) assert.ok(Math.max(...s.score) === s.length && s.result.matchOver);
    if (s.length === 1 || !g.cube) assert.ok(!g.events.some((e) => e.k === 'double'));
    assert.ok(s.games.length >= 1 || !g.core.done); assert.ok(L.s.secret === '' && L.s.print === '');
    for (const e of g.events) { if (e.k === 'double') doubled++; if (e.k === 'offer') offers++; if (e.k === 'refuse') refused++; if (e.k === 'drop') drops++; }
    if (s.crawford) { crawford++; assert.ok(!L.canDouble()); }
    if (!s.length) for (const r of s.games) if (r.cube === 1 && r.how !== 'drop') { assert.equal(r.points, 1); if (r.kind > 1) jacoby++; }
  }
  for (const [n, name] of [[crawford, 'Crawford games'], [jacoby, 'gammons cut by Jacoby'], [doubled, 'doubles'], [offers, 'offers to resign'], [refused, 'offers refused'], [drops, 'drops']]) assert.ok(n > 0, `no ${name} came up`);
});

test('the link that lets a turn be played alone is only ever given when the roller has nothing to decide', () => {
  const links = [O.chain(D.newSecret(), 60), O.chain(D.newSecret(), 60)], acts = [[], []], c = new O.Replay({ length: 5, cube: true, acts, links, chain: 60 });
  acts[0].push('o'); acts[1].push('o'); c.run();
  const t = c.s.turn, o = 1 - t;
  acts[t].push(O.write(R.turns(c.m.board, t, ...c.s.dice)[0].steps)); c.run();
  assert.equal(c.owes(t), null, 'the other side can double: nothing is given before they say they roll'); assert.equal(c.can(t, 'a'), false);
  acts[o].push('r'); c.run(); assert.equal(c.owes(t), 'a'); assert.equal(c.can(o, 'd'), false, 'having rolled, it is too late to double');
  acts[t].push('a'); c.run(); assert.equal(c.s.phase, 'move');
  acts[o].push(O.write(R.turns(c.m.board, o, ...c.s.dice)[0].steps)); c.run();
  acts[t].push('d'); c.run(); acts[o].push('t'); c.run();
  assert.equal(c.owes(o), 'a', 'the cube is theirs now, so the roller has nothing left to decide');
});

test('a shut-out side does not roll, and both clients pass its turn without being told', () => {
  const links = [O.chain(D.newSecret(), 900), O.chain(D.newSecret(), 900)];
  for (const [off, owner, want] of [[0, 1, 'skip'], [0, 0, 'skip'], [9, 0, 'asks'], [9, 1, 'skip']]) { // player 0 on the bar against six closed points; `off` checkers of theirs are already home
    const acts = [['o'], ['o']], c = new O.Replay({ length: 7, cube: true, acts, links, chain: 900 }); c.run();
    const b = new Int8Array(50); b[24] = 1; b[0] = 14 - off; for (let i = 0; i < 6; i++) b[25 + i] = 2; b[25 + 8] = 3; // the other side holds its six home points
    Object.assign(c.s, { phase: 'roll', turn: 0, cube: 2, owner, dice: null, left: [], steps: [] }); c.m.setBoard(b); c.s.start = c.s.board; c.given = [null, null];
    assert.ok(c.m.stuck()); const e = c.run();
    if (want === 'asks') { assert.equal(e.length, 0); assert.equal(c.waits().p, 0); assert.equal(c.can(0, 'r'), false); assert.ok(c.can(0, 's') && c.can(0, 'd')); acts[0].push('s'); assert.equal(c.run()[0].k, 'skip'); } else assert.equal(e[0].k, 'skip');
    assert.equal(c.s.turn, 1); assert.equal(c.owes(0), owner === 0 ? 'a' : null, 'the shut-out side still gives its half of the dice');
    assert.equal(c.s.log.at(-1).t, 'skip');
  }
});

test('resigning: an offer where there is something to argue about, the end where there is not', () => {
  const fresh = (o) => { const links = [O.chain(D.newSecret(), 900), O.chain(D.newSecret(), 900)], acts = [['o'], ['o']], c = new O.Replay({ length: 5, cube: true, chain: 900, ...o, acts, links }); c.run(); return { c, acts, t: c.s.turn }; };
  let { c, acts, t } = fresh(); acts[t].push('g1'); c.run();
  assert.deepEqual(c.offer, { p: t, kind: 1 }); assert.equal(c.waits().p, 1 - t); assert.equal(c.can(t, 'm'), false);
  acts[1 - t].push('n'); c.run(); assert.equal(c.can(t, 'g1'), false, 'once a turn'); assert.equal(c.waits().what, 'move');
  ({ c, acts, t } = fresh()); acts[t].push('g1'); acts[1 - t].push('y'); c.run(); assert.equal(c.s.score[1 - t], 1);
  ({ c, acts, t } = fresh()); acts[t].push('g3'); c.run(); assert.equal(c.s.score[1 - t], 3, 'nothing worse is possible');
  ({ c, acts, t } = fresh({ length: 1 })); acts[t].push('g1'); c.run(); assert.ok(c.over, 'one point is the match');
  ({ c, acts, t } = fresh({ length: 0 })); acts[t].push('g1'); c.run(); assert.equal(c.s.score[1 - t], 1, 'Jacoby: a gammon would count no more');
});

test('unlimited play stops between games while there are links to spare, and no match runs out', () => {
  const g = play({ length: 0, cube: false, chain: 1000, wild: 0 });
  assert.deepEqual(g.core.ended, { by: -1 }); assert.equal(g.core.s.phase, 'opening'); assert.ok(g.core.used[0] > 400 && g.core.used[0] < 1000);
  const short = play({ length: 7, cube: false, chain: 30, wild: 0 }); // far too short a chain for a match: it must stop cleanly, and never give the seed
  assert.deepEqual(short.core.ended, { by: -1 }); assert.equal(Math.max(...short.core.used), 29);
  assert.ok(Math.max(...play({ length: 11, cube: false, wild: 0, chain: O.CHAIN }).core.used) < O.CHAIN);
});

// ---------------------------------------------------------------- tampering, straight at the replay
test('an illegal, early or foreign action stops the match and changes nothing', () => {
  for (let i = 0; i < 150; i++) {
    const g = play({ length: 3, games: 1 }), cut = 2 + Math.floor(Math.random() * 20);
    // play the first `cut` actions, then let one side do something it may not
    const acts = [[], []], core = new O.Replay({ length: 3, cube: true, acts, links: g.own, chain: g.chain }), at = [0, 0];
    for (let n = 0; n < cut; n++) { const p = [0, 1].find((q) => g.acts[q][at[q]] !== undefined && core.can(q, g.acts[q][at[q]])); if (p === undefined) break; acts[p].push(g.acts[p][at[p]++]); core.run(); }
    if (core.done || core.s.phase === 'over') continue;
    const before = JSON.stringify(core.s), w = core.waits(), bad = [];
    for (const a of ['o', 'r', 'a', 'd', 't', 'x', 's', 'y', 'n', 'g1', 'g2', 'g3']) for (const p of [0, 1]) if (!core.can(p, a)) bad.push([p, a]);
    if (w.what === 'move') { const ok = new Set(R.turns(core.m.board, w.p, ...core.s.dice).map((t) => R.key(t.board))); for (const a of ['m', 'mx6', 'mx6x5', 'mm1h1', 'ma1b1', 'my6y5', 'mf6f5e4d3', 'mx1x1x1x1']) { const m = new Match({ saved: copy(core.s) }); if (!O.hops(m, a)) bad.push([w.p, a]); else assert.ok(ok.has(R.key(m.board))); } bad.push([1 - w.p, 'm']); }
    const [p, a] = pick(bad);
    acts[p].push(a); core.run();
    assert.equal(JSON.stringify(core.s), before, `${a} by ${p} at ${w.what}`);
    assert.ok(core.fault || core.unread().includes(p));
  }
});

// ---------------------------------------------------------------- finished games in short form
function finished(o = {}) { // a whole game through js/match.js as the page plays it
  const m = new Match({ mode: 'bot', level: 'rosa', length: o.length ?? pick([0, 1, 3, 5]), cubeOn: o.cube ?? Math.random() < 0.8 });
  const games = [];
  for (let n = 0; n < (o.games || 4); n++) {
    if (n) m.newGame();
    m.open();
    while (m.s.phase !== 'over') {
      const s = m.s;
      if (s.phase === 'roll') { if (m.stuck()) { m.skip(); continue; } if (m.canDouble() && Math.random() < 0.15) { m.double(); continue; } if (Math.random() < 0.004) { m.resign(pick([0, 1]), pick([1, 2])); continue; } const could = m.canDouble(); m.roll(); s.passed = could; } else if (s.phase === 'double') { if (Math.random() < 0.7) m.take(); else m.drop(); } else { for (const x of pick(R.turns(m.board, s.turn, ...s.dice)).steps) m.play(x.from, x.to); m.endTurn(); if (s.passed) { s.log[s.log.length - 1].nc = 1; s.passed = false; } }
    }
    m.s.result.at = 1e12 + n;
    games.push(copy(m.s));
    if (m.s.result.matchOver) break;
  }
  return games;
}
test('a shared game comes back exactly as it was, and says nothing it should not', () => {
  for (let i = 0; i < 60; i++) for (const s of finished()) {
    const rec = copy(O.packGame(s)), text = JSON.stringify(rec), b = O.unpackGame(rec);
    assert.ok(b, text); assert.deepEqual(copy(b.log), s.log); assert.deepEqual(b.score, s.score); assert.equal(b.board, s.board); assert.equal(b.crawford, s.crawford);
    for (const k of ['winner', 'kind', 'how', 'points', 'cube', 'matchOver', 'jacobyCut', 'at']) assert.equal(b.result[k], s.result[k], k);
    assert.ok(!text.includes(s.secret) && !text.includes(s.print) && !('secret' in rec) && !('print' in rec)); assert.ok(text.length < 4000);
  }
});
test('a shared game that was tampered with is refused, not shown', () => {
  let bad = 0;
  for (let i = 0; i < 60; i++) {
    const s = finished({ games: 1 })[0], rec = copy(O.packGame(s)), k = Math.floor(Math.random() * rec.acts.length);
    for (const spoil of [() => { rec.acts[k] = 'm11a1'; }, () => { rec.acts.splice(k, 1); }, () => { rec.acts.push('d'); }, () => { rec.acts = 'o61'; }, () => { rec.acts[k] = '<b>'; }, () => { rec.length = 1e9; }, () => { rec.score = [99, 0]; }, () => { rec.acts = new Array(3000).fill('d'); }, () => { rec.level = { toString: 1 }; }, () => { rec.v = 2; }]) {
      const keep = copy(rec); spoil(); const got = O.unpackGame(copy(rec)); if (!got) bad++; else assert.ok(got.phase === 'over' && R.startBoard()); Object.assign(rec, keep);
    }
  }
  assert.ok(bad > 560, `${bad} of 600 refused`); // a few changes leave a legal game behind, which is all a record can promise
  for (let i = 0; i < 20; i++) { // the first move is played with the opening roll, whatever its own note says
    const rec = copy(O.packGame(finished({ games: 1 })[0])), d = rec.acts[0].slice(-2), other = d.includes('6') ? '54' : '65';
    if (rec.acts[1][0] !== 'm') continue;
    assert.ok(O.unpackGame(copy(rec))); rec.acts[1] = 'm' + other + rec.acts[1].slice(3); assert.equal(O.unpackGame(rec), null);
  }
  for (const junk of [null, 5, 'x', [], {}, { v: 1 }, { v: 1, acts: [] }]) { assert.equal(O.unpackGame(junk), null); assert.equal(O.readSide(junk), null); }
});

test('profiles and names from the other side are cut to size', () => {
  const evil = '<img src=x onerror=alert(1)>“O\'Neil”\u202e\n\tand a very long rest of it';
  assert.ok(!/[<>&"'`\n\u202e]/.test(O.clean(evil))); assert.ok(O.clean(evil).length <= 20); assert.equal(O.clean({}), ''); assert.equal(O.clean("  Jo  O'Neil "), 'Jo O’Neil');
  const p = O.readProfile({ v: 1, nick: evil, rating: 'x', curve: [1, NaN, 'a', 1e99], medals: { bibi: 77, __proto__: 3, constructor: 2, nobody: 1 }, by: { bibi: [3, 'x'], vera: 'x' }, got: { first: 1, hack: 9 }, acc: 1e9, accs: {}, games: -5, seen: Infinity }, ['bibi', 'vera'], ['first']);
  assert.deepEqual([p.rating, p.medals, p.by, p.got, p.acc, p.accs, p.games, p.seen], [1500, { bibi: 3 }, { bibi: [3, 0], vera: [0, 0] }, { first: 1 }, 100, [], 0, 0]);
  assert.ok(p.curve.every((x) => x >= 0 && x <= 9999));
  for (const junk of [null, 5, 'x', [], {}, { v: 3 }]) assert.equal(O.readProfile(junk, [], []), null);
  const book = T.blank(); T.finish(book, { won: true, kind: 2, how: 'off', cube: 1, length: 3, matchOver: true, bot: 'rosa', barHits: 0, low: null, acc: null, n: 0, luck: null }, { rating: 1700 });
  const mine = O.profile(book, { games: [{ t: 1, lvl: 'rosa', won: true, acc: 80, n: 10 }, { t: 2, lvl: 'rosa', won: false, acc: 90, n: 30 }] }, ' Ann ', 5, 6), back = O.readProfile(copy(mine), ['rosa'], T.LIST.map((x) => x.key));
  assert.deepEqual([back.nick, back.by.rosa, back.acc, back.medals.rosa, back.games], ['Ann', [1, 1], 87.5, 2, 2]);
});

test('the profile says which cups were won and played, and nobody can make up others', () => {
  const book = T.blank(); book.cups = [{ e: 'garden', place: 1 }, { e: 'garden', place: 1, helped: 1 }, { e: 'garden', place: 3 }, { e: 'lantern', place: 2 }];
  const back = O.readProfile(copy(O.profile(book, { games: [] }, '', 1, 1)), [], [], ['garden', 'lantern', 'grand']);
  assert.deepEqual(back.cups, { garden: [1, 3], lantern: [0, 1] }); // a cup won with hints counts as played
  assert.deepEqual(O.readProfile({ v: 1, cups: { garden: [-4, 1e99], lantern: 'x', moon: [1, 1] } }, [], [], ['garden', 'lantern']).cups, { garden: [0, 1e6], lantern: [0, 0] });
  for (const cups of [null, 5, 'garden', [[1, 1]]]) assert.deepEqual(O.readProfile({ v: 1, cups }, [], [], ['garden']).cups, {});
});

// ---------------------------------------------------------------- two clients and a database
const CHAINS = 1500; // shorter chains keep these tests quick
class Person {
  constructor(world, uid, friend, o = {}) { Object.assign(this, { world, uid, friend, o, disk: null, finished: [], wild: 0.1, lives: 0 }); this.open(); }
  open(fresh = false) { // a page load, here or on another device
    this.lives++;
    if (fresh) this.disk = null;
    this.client = new Client(this.world, this.uid, this.o);
    const kept = this.disk ? JSON.stringify(this.disk) : null;
    this.priv = new O.Private(this.client.db, this.uid, { get: () => JSON.parse(kept), set: (d) => { this.disk = copy(d); } });
    this.priv.d.on = true;
    const room = this.room = new O.Room({ db: this.client.db, me: this.uid, friend: this.friend, priv: this.priv, chain: CHAINS, retry: 5, finished: (s, r) => this.finished.push(r.id) });
    this.ready = (async () => { await this.priv.load(); if (this.room === room) await room.start(); })();
  }
  reload(fresh = false) { this.room.stop(); this.client.close(); this.open(fresh); }
  // One thing a person might do now.
  async move() {
    const r = this.room;
    if (r.inv && !r.live) return r.accept().catch(() => {});
    if (!r.turn || this.client.offline) return false;
    return r.act(choose(r.core, r.core.waits(), this.wild));
  }
}
async function until(f, ms = 20000, what = '') { const end = Date.now() + ms; while (!f()) { if (Date.now() > end) assert.fail(`waited in vain: ${what || f}`); await sleep(2); } }
const slow = (ms) => () => Math.random() * ms;
async function pairUp(o = {}) {
  const world = new World(), a = new Person(world, 'anna', 'bo', o), b = new Person(world, 'bo', 'anna', o);
  await Promise.all([a.ready, b.ready]);
  return { world, a, b };
}
async function match({ a, b }, terms, chaos = () => {}) {
  await a.room.invite(terms);
  let n = 0;
  await until(() => { for (const p of [a, b]) p.move(); chaos(n++); return [a, b].every((p) => p.room.status === 'over') || [a, b].some((p) => p.room.status === 'fault'); }, 40000, 'the end of the match');
  for (const p of [a, b]) assert.equal(p.room.fault, null, `${p.uid}: ${JSON.stringify(p.room.fault)}`);
  assert.deepEqual(state(a.room.core), state(b.room.core));
}
const done = (...p) => p.forEach((x) => { x.room.stop(); x.client.close(); });
// Nothing shared may hold a seed, or a link that had not been given yet.
function private_(world, people) {
  const shared = world.writes.filter((w) => w.path.startsWith('players/') && w.json), all = shared.map((w) => w.json).join('\n');
  for (const p of people) {
    for (const seed of p.seeds || []) assert.ok(!all.includes(seed), 'a seed was shared');
  }
  for (const w of shared.filter((x) => x.path.includes('/matches/'))) { const d = JSON.parse(w.json); if (!d.acts) continue; const k = d.acts.filter((a) => /^[ora]$/.test(a)).length, own = chains.get(d.tip); if (own) { assert.equal(d.link, k ? own[k] : ''); } for (const x of w.json.match(/[0-9a-f]{64}/g) || []) assert.ok(x === d.tip || x === d.link, 'an unknown secret-looking string'); }
  return shared.length;
}
const chains = new Map();
const note = (p) => { const c = p.room.cur; if (c && c.seed && !chains.has(c.tips[c.role])) { chains.set(c.tips[c.role], O.chain(c.seed, CHAINS)); (p.seeds = p.seeds || []).push(c.seed); } };

test('two clients play whole matches, and no seed or coming link is ever shared', async () => {
  for (const [length, cube, wild] of [[3, true, 0.1], [3, false, 0.1], [1, true, 0.1], [5, true, 0.1], [1, false, 0]]) {
    const w = await pairUp({ delay: slow(2) }); w.a.wild = w.b.wild = wild;
    await match(w, { length, cube }, () => { note(w.a); note(w.b); });
    assert.ok(private_(w.world, [w.a, w.b]) > (wild ? 2 : 20), 'too few writes to have looked at anything'); assert.equal(w.a.seeds.length, 1); // who resigns at once leaves only a few
    assert.deepEqual(w.a.finished, w.b.finished); assert.equal(w.a.finished.length, w.a.room.core.s.games.length);
    const h = O.headToHead(w.a.priv.d.results), k = O.headToHead(w.b.priv.d.results);
    assert.deepEqual(h.games, k.games.slice().reverse()); assert.equal(h.matches[0] + h.matches[1], length > 1 ? 1 : 0);
    done(w.a, w.b);
  }
});

test('reloading at any moment, on either side, on both at once, or on a new device', async () => {
  let lives = 0;
  for (let i = 0; i < 6; i++) {
    const w = await pairUp({ delay: slow(3), stale: i % 2 === 1 });
    w.a.wild = w.b.wild = 0.2;
    await match(w, { length: 3, cube: i % 3 > 0 }, () => {
      if (Math.random() < 0.05) w.a.reload(); if (Math.random() < 0.05) w.b.reload(); if (Math.random() < 0.02) { w.a.reload(); w.b.reload(); }
      if (Math.random() < 0.008) pick([w.a, w.b]).reload(true); // nothing in this browser: the seed comes from the private copy
    });
    lives += w.a.lives + w.b.lives; done(w.a, w.b);
  }
  assert.ok(lives > 30, `hardly any reloads: ${lives}`);
});

test('lost answers, broken listeners and no connection for a while', async () => {
  for (let i = 0; i < 4; i++) {
    const w = await pairUp({ delay: slow(3), hang: 0.08 });
    await match(w, { length: 3, cube: i % 2 > 0 }, () => {
      for (const p of [w.a, w.b]) { const c = p.client; if (Math.random() < 0.01) c.breakListeners(); if (!c.offline && Math.random() < 0.01) { c.offline = true; setTimeout(() => { c.online(); p.room.nudge(); }, 30 + Math.random() * 60); } }
    });
    done(w.a, w.b);
  }
});

test('with no cube a turn can be played while the other page is closed', async () => {
  const w = await pairUp({ delay: slow(1) });
  await w.a.room.invite({ length: 1, cube: false }); await until(() => w.b.room.inv); await w.b.room.accept();
  await until(() => w.a.room.turn || w.b.room.turn);
  for (let n = 0; n < 12; n++) {
    await until(() => w.a.room.turn || w.b.room.turn);
    const me = w.a.room.turn ? w.a : w.b, other = me === w.a ? w.b : w.a;
    other.room.stop(); other.client.close(); // away
    for (let k = 0; k < 2 && me.room.turn; k++) { assert.ok(await me.move()); await sleep(3); }
    await until(() => !me.room.turn || me.room.status !== 'play', 2000, 'the whole turn, alone'); if (me.room.status === 'over') break;
    await me.room.flush(); assert.equal(me.room.turn, false);
    other.open(); await other.ready;
  }
  done(w.a, w.b);
});

test('both invite at once: one match comes of it', async () => {
  for (let i = 0; i < 12; i++) {
    const w = await pairUp({ delay: slow(6) });
    await Promise.all([w.a.room.invite({ length: 1, cube: false }), sleep(Math.random() * 6).then(() => w.b.room.invite({ length: 3, cube: true }).catch(() => {}))]);
    await until(() => { for (const p of [w.a, w.b]) if (p.room.inv && !p.room.live) p.move(); return w.a.room.status === 'play' && w.b.room.status === 'play'; }, 5000, 'one match');
    assert.equal(w.a.room.cur.mid, w.b.room.cur.mid); assert.equal(w.a.room.cur.length, w.b.room.cur.length); done(w.a, w.b);
  }
});

test('declining, taking back, stopping, and a rematch', async () => {
  const w = await pairUp({ delay: slow(2) }), { a, b } = w;
  await a.room.invite({ length: 3, cube: true }); await until(() => b.room.inv);
  await b.room.decline(); await until(() => a.room.status === 'none'); assert.equal(a.room.notice.k, 'declined'); assert.equal(b.room.inv, null);
  await a.room.invite({ length: 5, cube: true }); await until(() => b.room.inv); assert.equal(b.room.inv.length, 5);
  a.room.leave(); await until(() => !b.room.inv && a.room.acked === 1);
  await a.room.invite({ length: 1, cube: false }); await until(() => b.room.inv); await b.room.accept();
  await until(() => a.room.turn || b.room.turn); b.room.leave();
  await until(() => a.room.status === 'ended' && b.room.status === 'ended'); assert.deepEqual(a.room.core.ended, { by: 1 });
  b.reload(); await b.ready; assert.equal(b.room.status, 'ended');
  for (let i = 0; i < 2; i++) await match(w, { length: 1, cube: false });
  assert.equal(O.headToHead(a.priv.d.results).games.reduce((x, y) => x + y), 2); done(a, b);
});

// ---- a friend who does not play by the rules
async function midway(o = {}) {
  const w = await pairUp({ delay: slow(1), ...o }), { a, b } = w;
  a.wild = b.wild = 0;
  await a.room.invite({ length: 5, cube: true }); await until(() => b.room.inv); await b.room.accept();
  const mid = a.room.cur.mid, path = `players/bo/matches/${mid}`;
  for (let n = 0; n < 9; n++) { await until(() => a.room.turn || b.room.turn); (a.room.turn ? a : b).move(); await sleep(2); }
  await until(() => a.room.turn || b.room.turn); await sleep(8);
  return { ...w, mid, path };
}
async function caught(w, why, path, spoil) {
  w.b.room.stop(); const d = w.world.get(path), had = JSON.stringify(w.a.room.core.s), score = w.a.room.core.s.score.slice();
  spoil(d); w.world.force(path, d);
  await until(() => w.a.room.fault, 4000, why); assert.ok([].concat(why).includes(w.a.room.fault.why), `${w.a.room.fault.why}, not ${why}`); assert.equal(w.a.room.turn, false);
  assert.deepEqual(w.a.room.core.s.score, score); if (why !== 'link' && why !== 'rewrite') assert.equal(JSON.stringify(w.a.room.core.s), had); // the position is as it was
  w.a.reload(); await w.a.ready; await until(() => w.a.room.fault, 4000, 'still stopped after a reload');
  w.a.room.leave(); assert.equal(w.a.room.status, 'ended'); done(w.a, w.b);
}
test('a changed link is caught', async () => { const w = await midway(); await caught(w, 'link', w.path, (d) => { d.link = D.newSecret(); d.acts.push(d.acts.at(-1) === 'r' ? 'm' : 'a'); }); });
test('a link of another chain is caught', async () => { const w = await midway(); await caught(w, 'terms', w.path, (d) => { const c = O.chain(D.newSecret(), 50), k = d.acts.filter((a) => /^[ora]$/.test(a)).length; d.tip = c[0]; d.link = c[k]; }); });
test('an earlier action rewritten is caught', async () => { const w = await midway(); await caught(w, 'rewrite', w.path, (d) => { const i = d.acts.findIndex((a) => a[0] === 'm'); d.acts[i] = d.acts[i] === 'mx1' ? 'mx2' : 'mx1'; }); });
test('moving out of turn is caught', async () => { const w = await midway(); while (!w.a.room.turn) { await w.b.move(); await sleep(6); } await caught(w, 'turn', w.path, (d) => { d.acts.push('mx1m2'); }); });
test('an illegal move is caught', async () => {
  for (let i = 0; i < 3; i++) {
    const w = await midway(); while (!w.b.room.turn || w.b.room.core.waits().what !== 'move') { (w.a.room.turn ? w.a : w.b).move(); await sleep(6); }
    await until(() => w.a.room.core.waits().what === 'move'); await caught(w, 'move', w.path, (d) => { d.acts.push(pick(['mx6x6x6x6x6'.slice(0, 9), 'ma6', 'my1y2'])); });
  }
});
test('a move that did not get through is sent again, though nothing else happens', async () => {
  const w = await midway(), p = w.a.room.turn ? w.a : w.b, q = p === w.a ? w.b : w.a, n = () => q.room.acts[p.room.you].length, had = n();
  p.client.hang = 1; p.client.world.commit = () => {}; p.move(); await until(() => p.room.trouble); assert.equal(n(), had);
  delete p.client.world.commit; p.client.hang = 0; // and nobody calls nudge()
  await until(() => n() > had, 4000, 'the move'); await until(() => !p.room.trouble, 4000); done(w.a, w.b);
});
test('something that is no action at all is caught', async () => { const w = await midway(); await caught(w, 'broken', w.path, (d) => { d.acts.push('<script>'); }); });
test('a side that has vanished is noticed', async () => { const w = await midway(); w.b.room.stop(); w.world.force(w.path, null); await until(() => w.a.room.fault, 4000); assert.equal(w.a.room.fault.why, 'gone'); done(w.a, w.b); });
test('an old copy of the other side is not taken for tampering', async () => {
  const w = await midway(), d = w.world.get(w.path), was = w.a.room.core.count; w.b.room.stop();
  w.world.force(w.path, { ...d, acts: d.acts.slice(0, 3), link: '' }); await sleep(60); assert.equal(w.a.room.fault, null); assert.equal(w.a.room.core.count, was);
  w.world.force(w.path, d); await sleep(20); assert.equal(w.a.room.fault, null); done(w.a, w.b);
});

test('an account that may not write is told so, and nothing breaks', async () => {
  const w = await pairUp({ delay: slow(1) }), { a, b } = w;
  b.client.refuse = true; await a.room.invite({ length: 3, cube: true }); await until(() => b.room.inv);
  await assert.rejects(b.room.accept()); assert.equal(b.room.refused, true); assert.equal(b.room.status, 'none'); assert.ok(b.room.inv); done(a, b);
});

test('a finished game waits until it has really been shared', async () => {
  const world = new World(), games = finished({ games: 3, length: 0 }).map((g, i) => [`game-${i}`, O.packGame(g)]), has = () => [...world.docs.keys()].filter((k) => k.includes('/games/')).length;
  let kept = null, c = new Client(world, 'anna'), priv = new O.Private(c.db, 'anna', { get: () => kept, set: (d) => { kept = copy(d); } }), s = new O.Shelf(c.db, 'anna'); priv.d.on = true;
  await s.send(priv, ...games[0]); assert.equal(has(), 1); assert.equal(kept.due.length, 0);
  c.offline = true; await s.send(priv, ...games[1]); assert.equal(has(), 1); assert.equal(kept.due.length, 1);
  c.offline = false; c.delay = () => 30; s.send(priv, ...games[2]); c.close(); // the page is closed with both on their way
  c = new Client(world, 'anna'); priv = new O.Private(c.db, 'anna', { get: () => kept, set: (d) => { kept = copy(d); } }); s = new O.Shelf(c.db, 'anna');
  await sleep(50); assert.equal(has(), 1); await s.send(priv); assert.equal(has(), games.length); assert.equal(kept.due.length, 0);
  await priv.save(); assert.ok(!/"due"/.test(JSON.parse(world.writes.filter((w) => w.path === 'data/users/anna/online').pop().json).json), 'only this browser needs the list');
});

test('sharing can be taken back completely', async () => {
  const world = new World(), c = new Client(world, 'anna'), s = new O.Shelf(c.db, 'anna'), d = new Client(world, 'bo'), t = new O.Shelf(d.db, 'bo'), book = T.blank(), stats = { games: [] };
  for (const g of finished({ games: 3, length: 0 })) await s.share('g' + g.result.at, O.packGame(g));
  assert.ok(await s.publish(O.profile(book, stats, 'Anna', 1, 1)));
  const n = world.writes.length; await s.publish(O.profile(book, stats, 'Anna', 2, 2)); assert.equal(world.writes.length, n, 'nothing new, nothing written');
  assert.equal((await t.list('anna')).length, 3); assert.deepEqual((await t.others()).list.map((x) => x.id), ['anna']); assert.ok((await t.list('anna')).every((x) => O.unpackGame(x.d)));
  assert.equal(await t.share('x', { v: 1 }), true); await assert.rejects(d.db.doc('players/anna/games/x').set({ v: 1 })); await assert.rejects(d.db.doc('data/users/anna/online').get());
  await s.prune(2); assert.equal((await t.list('anna')).length, 2);
  c.delay = () => 20 * Math.random(); s.share('late', { v: 1 }); s.publish(O.profile(book, stats, 'Ann', 3, 3)); // still on their way when sharing is stopped
  await s.wipe(); assert.equal(await s.share('after', { v: 1 }), false); await sleep(60); assert.deepEqual([...world.docs.keys()].filter((p) => p.startsWith('players/anna')), []);
});
