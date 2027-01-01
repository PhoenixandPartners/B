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

test('a roll that nobody could play is left out, and told with the next move', () => {
  const skip = { t: 'skip', p: 1, b: pack(start), c: { cube: 1, owner: -1 } }, mine = () => record(start, 0, [3, 1], point5, [[point5, 0.1], [runner, 0]]);
  const plain = V.report(game([quiet, mine(), mine()]), 0), rep = V.report(game([quiet, mine(), skip, mine()]), 0);
  assert.deepStrictEqual(rep.events.map((e) => e.kind), ['move', 'move', 'move']);
  assert.deepStrictEqual(rep.events.map((e) => e.cls), plain.events.map((e) => e.cls));
  for (const k of ['acc', 'n', 'luck', 'loss']) { assert.equal(rep.you[k], plain.you[k]); assert.equal(rep.them[k], plain.them[k]); }
  assert.deepStrictEqual([rep.dice, rep.play], [plain.dice, plain.play]);
  const say = V.narrator(rep, name);
  assert.match(say(2)[0], /^Zara was shut out/);
  assert.doesNotMatch(say(1).join(' '), /shut out/);
});

test('the coach does not say the same thing twice in a row', () => {
  const same = () => record(start, 0, [3, 1], point5, [[point5, 0.1], [runner, 0.06]]), rep = V.report(game([quiet, quiet, same(), same(), same()]), 0), say = V.narrator(rep, name);
  const why = [2, 3, 4].map((i) => say(i).join(' '));
  assert.equal(why.filter((t) => /one of the best points/.test(t)).length, 1, why.join(' | '));
  assert.equal(say(2), say(2), 'a comment stays as it was');
});

test('a mistake is explained against the better move, with numbers that are true', () => {
  const e = after(record(start, 0, [3, 1], runner, [[point5, 0.15], [runner, 0.05]])), t = V.explain(e, name), { b, L, T } = V.compare(e);
  assert.match(t, /^8\/5 6\/5 makes your 5 point/);
  for (const [, n] of t.matchAll(/(\d+) of 36 rolls that hit/g)) assert.equal(+n, L.shots);
  assert.ok(L.shots > T.shots && b.length === 50);
  assert.match(V.nudge(e, 1), /\.$/);
  assert.equal(V.nudge(e, 2), 'Start with the 8 point and the 6 point.');
});

test('taking checkers off is never called burying them', () => {
  const b = new Int8Array(50); b[3] = 4; b[2] = 3; b[0] = 3; b[25 + 24] = 1; b[25 + 23] = 1; // all home, one of theirs on the bar
  const two = [st(3, -1), st(0, -1)], one = [st(3, 2), st(3, -1)], e = after(record(b, 0, [5, 1], one, [[two, 0.9], [one, 0.8]]));
  assert.doesNotMatch(V.explain(e, name), /deep|no more work/);
  assert.match(V.explain(e, name), /takes two checkers off. Yours takes only one off/);
  assert.notEqual(V.compare(e).k, 'deep');
});

test('between two named players nobody is "you"', () => {
  const both = (p) => (p ? 'Idris' : 'Zara'), s = { ...game([quiet, record(start, 0, [3, 1], runner, [[point5, 0.1], [runner, 0]]), record(start, 1, [3, 1], runner, [[point5, 0.1], [runner, 0]])], 1), mode: 'bots', names: ['Zara', 'Idris'] };
  const rep = V.report(s, 0), say = V.narrator(rep, both), all = [V.verdict(s, rep, both), V.ending(s, both), V.shares(s, rep, both), ...rep.events.flatMap((e, i) => say(i)), ...[0, 1].flatMap((p) => V.lessons(rep, p, both).list.map((l) => l.text))].join(' ');
  assert.doesNotMatch(all, /\b[Yy]ou(r|rs)?\b/);
  assert.match(all, /Idris/);
});

test('the highlights point at the costliest decision, the best find and the luckiest roll', () => {
  const lucky = record(start, 0, [3, 1], point5, [[point5, 0.1], [runner, 0.09]]), slip = record(start, 0, [3, 1], runner, [[point5, 0.1], [runner, -0.1]]), find = record(start, 0, [3, 1], point5, [[point5, 0.4], [runner, 0.1]]);
  lucky.a.luck = 0.5;
  const rep = V.report(game([quiet, quiet, lucky, slip, find]), 0);
  assert.deepStrictEqual(rep.top[0], { find: 4, slip: 3, roll: 2 });
  assert.deepStrictEqual(rep.top[1], { find: null, slip: null, roll: null });
  for (const i of [2, 3, 4]) assert.ok(rep.moments.includes(i));
});

test('dice and moves are added up at the stake of the moment', () => {
  const a = record(start, 0, [3, 1], runner, [[point5, 0.1], [runner, 0]]), b = record(start, 1, [3, 1], runner, [[point5, 0.1], [runner, 0.05]], { luck: 0.2 });
  a.a.luck = 0.3; b.a.luck = 0.2; b.c = { cube: 2, owner: 0 };
  const rep = V.report(game([a, b]), 0), turned = V.report(game([a, b]), 1);
  assert.ok(Math.abs(rep.dice - (0.3 - 0.4)) < 1e-9 && Math.abs(rep.play - (-0.1 + 0.1)) < 1e-9, `${rep.dice} ${rep.play}`);
  assert.ok(Math.abs(rep.dice + turned.dice) < 1e-9 && Math.abs(rep.play + turned.play) < 1e-9);
});

test('what to work on comes from counted mistakes only', () => {
  const bad = () => record(start, 0, [3, 1], runner, [[point5, 0.1], [runner, 0]]), rep = V.report(game([quiet, quiet, bad(), bad()]), 0), L = V.lessons(rep, 0, name);
  assert.equal(L.list.length, 1);
  assert.match(L.list[0].text, /^Twice /);
  assert.ok(Math.abs(L.list[0].cost - 0.2) < 1e-9 && Math.abs(L.loss - 0.2) < 1e-9);
  assert.deepStrictEqual(V.lessons(rep, 1, name).list, []);
});

test('a cost is put in games: two points lie between a win and a loss', () => {
  assert.equal(V.perGame(0.17), 12);
  assert.equal(V.perGame(0.1), 20);
  assert.equal(V.perGame(3), 1);
});

test('the choices of a double are set side by side, the best one first', () => {
  const dbl = (nd, dt, dp, take) => ({ t: 'double', p: 0, v: 2, b: pack(start), c: { cube: 1, owner: -1 }, a: { nd, dt, dp, w: 0.7, g: 0.2, err: Math.max(0, nd - Math.min(dt, dp)), take } });
  const ev = (d, r) => V.report(game([quiet, quiet, d, ...(r ? [r] : [])]), 0).events.slice(2), early = ev(dbl(0.5, 0.3, 1, true))[0];
  assert.deepStrictEqual(V.choices(early).map((x) => [x.t, !!x.best, !!x.played]), [['Roll on', true, false], ['Double', false, true]]);
  assert.equal(V.verdictOn(early), 'Too early');
  const [right, drop] = ev(dbl(0.5, 0.7, 1, true), { t: 'drop', p: 1, b: pack(start), c: { cube: 1, owner: -1 }, a: { err: 0.3, w: 0.3 } });
  assert.equal(V.verdictOn(right), 'Right to double');
  assert.equal(V.verdictOn(drop), 'Better to take');
  assert.deepStrictEqual(V.choices(drop).map((x) => [x.t, x.q]), [['Take', -0.7], ['Drop', -1]]);
});

test('the headline and the ending say how it was won', () => {
  const s = { ...game([quiet]), length: 5, score: [2, 0], result: { winner: 0, kind: 2, points: 2, cube: 1 } };
  assert.match(V.ending(s, name), /^2 points, with a gammon\. 2–0 to you in a match to 5\.$/);
  assert.match(V.ending({ ...s, result: { winner: 1, kind: 1, points: 1, how: 'resign' }, score: [0, 1] }, name), /^You resigned: 1 point\./);
  assert.equal(V.verdict(s, V.report({ ...s, log: [] }, 0), name), 'You beat Zara');
});

test('a lucky roll is measured by what it allowed, not by the move then played', () => {
  const r = record(start, 0, [3, 1], runner, [[point5, 0.6], [runner, -0.2]]); r.a.luck = 0.3; // 50% before, 80% with the best move, 40% after the one played
  const small = record(start, 0, [3, 1], point5, [[point5, -0.2], [runner, -0.21]]); small.a.luck = 0.4; // more points on average, but the same chances
  assert.equal(V.report(game([r, small]), 0).top[0].roll, 0);
});

test('two choices worth the same: the one made counts as right, and the words agree with the list', () => {
  const at = (nd, err) => ({ kind: 'double', p: 1, err, rec: { t: 'double', p: 1, a: { nd, dt: 1.4, dp: 1, take: false, err } } });
  const same = at(1.002, 0.002), close = at(1.012, 0.012), early = at(1.1, 0.1);
  assert.deepStrictEqual(V.choices(same).map((x) => [x.t, !!x.best]), [['Double', true], ['Roll on', false]]);
  assert.equal(V.verdictOn(same), 'Right to double');
  assert.equal(V.verdictOn(close), 'A close call');
  assert.equal(V.choices(early)[0].t, 'Roll on');
  assert.equal(V.verdictOn(early), 'Too good to double');
});

test('a move that only loses more gammons says so, and only where gammons count', () => {
  const at = (c) => { const r = record(start, 0, [3, 1], runner, [[point5, -0.9], [runner, -1.17]], { w: 0.004, lg: 0.62 }); r.a.top.forEach((t, i) => Object.assign(t, { w: 0.004, g: 0, lg: i ? 0.62 : 0.35 })); r.c = { cube: 1, owner: -1, ...c }; return V.explain(after(r), name); };
  assert.match(at({ length: 5, away: [3, 4] }), /loses a gammon 35% of the time, this 62%/);
  assert.match(at({ length: 0, away: [0, 0], cube: 2, owner: 0 }), /loses a gammon 35%/);
  assert.doesNotMatch(at({ length: 5, away: [3, 1] }), /gammon/); // the other side needs one point only
  assert.doesNotMatch(at({ length: 1, away: [1, 1] }), /gammon/);
  assert.doesNotMatch(at({ length: 0, away: [0, 0], jacoby: true }), /gammon/); // unlimited play, cube not turned
});

test('the score after a game names whoever leads', () => {
  const s = game([quiet]), end = (score, length = 5, kind = 1) => V.ending({ ...s, length, score, result: { winner: 0, kind, points: kind, how: 'off', matchOver: length === 1 } }, name);
  assert.equal(end([2, 1]), '1 point. 2–1 to you in a match to 5.');
  assert.equal(end([1, 2]), '1 point. Zara leads 2–1 in a match to 5.');
  assert.equal(end([2, 2]), '1 point. 2–2 in a match to 5.');
  assert.equal(end([1, 0], 1, 3), 'It ended with a backgammon. You win the match 1–0.');
});

test('mistakes of many kinds are counted, with the costliest named', () => {
  const ev = [0.05, 0.3, 0.1].map((loss) => record(start, 0, [3, 1], runner, [[point5, 0.1], [runner, 0.1 - loss]])), rep = V.report(game([quiet, quiet, ...ev]), 0), L = V.lessons(rep, 0, name);
  assert.equal(L.n, 3); assert.equal(L.worst.i, 3); assert.ok(Math.abs(L.loss - 0.45) < 1e-9);
});
