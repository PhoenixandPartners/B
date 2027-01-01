const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../js/cup.js');
const D = require('../js/dice.js');
const R = require('../js/rules.js');
const N = require('../js/net.js');
const { Match } = require('../js/match.js');

const secret = (n) => D.hex(D.sha256(`cup test ${n}`));
const make = (event, n = 0, o = {}) => C.create({ event, levels: N.LEVELS, rating: 1460, secret: secret(n), at: 1000 + n, length: 3, ...o });
// Gives a match a result without playing it, for testing what follows from results.
const give = (c, id, winner, loserPoints = 0) => {
  const m = C.byId(c, id), s = { phase: 'over', gameNo: m.games.length + 1, secret: 'x', log: [], helped: 0, score: [0, 0], result: { winner: 0, kind: 1, how: 'off', points: m.n, cube: 1, matchOver: true } }, at = C.seats(m), w = at.indexOf(winner);
  assert.ok(w >= 0, `${winner} is not in ${id}`);
  s.score[w] = m.n; s.score[1 - w] = loserPoints; s.result.winner = w;
  assert.ok(C.record(c, id, s));
};
const ask = (fn, _level, ...a) => N[fn](...a);
async function playOut(c, m, { human = 'rosa', stop = 1e9 } = {}) { // really plays a match, every seat by the engine
  const at = C.seats(m), lv = at.map((i) => (i ? c.players[i].k : human));
  const mt = new Match({ mode: 'two', length: m.n, jacoby: false, secret: D.newSecret() });
  for (let t = 0; t < stop; t++) {
    await C.turn(mt, lv, ask);
    if (mt.s.phase !== 'over') continue;
    C.record(c, m.id, mt.s);
    if (mt.s.result.matchOver) return mt;
    mt.newGame();
  }
  return mt;
}

test('the events: eight players in a cup, six in a league, harder from step to step', () => {
  const avg = (e) => e.field.reduce((t, k) => t + N.LEVELS.find((l) => l.key === k).rating, 0) / e.field.length;
  for (const e of C.EVENTS) {
    assert.equal(e.field.length, e.format === 'cup' ? 7 : 5, e.key);
    assert.equal(new Set(e.field).size, e.field.length);
    for (const k of e.field) assert.ok(N.LEVELS.some((l) => l.key === k), k);
  }
  for (const f of ['cup', 'league']) { const a = C.EVENTS.filter((e) => e.format === f).map(avg); assert.deepEqual([...a].sort((x, y) => x - y), a); }
  assert.ok(C.EVENTS.some((e) => e.step === 3 && e.field.includes('caspian')));
  assert.ok(C.EVENTS.filter((e) => e.step === 1).every((e) => !e.field.includes('caspian') && !e.field.includes('vera')));
});

test('knockout draw: everybody once, no byes, the two highest rated can only meet in the final', () => {
  const met = {}, first = {};
  for (let n = 0; n < 400; n++) {
    const c = make('grand', n), qf = C.inRound(c, 0), all = qf.flatMap((m) => m.p);
    assert.deepEqual([...all].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7]);
    const half = (k) => (all.indexOf(c.players.findIndex((p) => p.k === k)) < 4 ? 0 : 1);
    assert.notEqual(half('caspian'), half('vera'));
    const foe = c.players[C.other(C.mineIn(c), 0)].k;
    met[foe] = (met[foe] || 0) + 1; first[all.indexOf(0)] = (first[all.indexOf(0)] || 0) + 1;
  }
  assert.equal(Object.keys(met).length, 7); // the person can draw anyone
  for (const k of Object.keys(met)) assert.ok(met[k] > 20 && met[k] < 110, `${k} ${met[k]}`);
  assert.equal(Object.keys(first).length, 8);
});

test('the draw is settled by its secret', () => {
  assert.deepEqual(make('city', 5), make('city', 5));
  assert.notDeepEqual(make('city', 5).matches, make('city', 6).matches);
  const pick = C.drawer(secret(1)), seen = [0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < 7000; i++) seen[pick(7)]++;
  for (const n of seen) assert.ok(n > 850 && n < 1150, seen.join());
});

test('league: everyone meets everyone once, one match each round', () => {
  for (let n = 0; n < 20; n++) {
    const c = make('garden', n), pairs = new Set();
    assert.equal(c.matches.length, 15); assert.equal(C.roundsOf(c), 5);
    for (let r = 0; r < 5; r++) assert.deepEqual(C.inRound(c, r).flatMap((m) => m.p).sort(), [0, 1, 2, 3, 4, 5]);
    for (const m of c.matches) pairs.add([...m.p].sort().join());
    assert.equal(pairs.size, 15);
  }
});

test('knockout: winners go on, first-round losers play for the Plate, semi-final losers for third place', () => {
  const c = make('lantern', 3), id = (m) => m.p[0];
  for (let i = 0; i < 4; i++) { assert.equal(C.roundDone(c), false); assert.equal(C.advance(c), false); const m = C.byId(c, 'qf' + i); give(c, m.id, id(m), 1); }
  const qf = C.inRound(c, 0);
  assert.ok(C.advance(c)); assert.equal(c.round, 1);
  assert.deepEqual(C.byId(c, 'sf0').p, [qf[0].p[0], qf[1].p[0]]); assert.deepEqual(C.byId(c, 'sf1').p, [qf[2].p[0], qf[3].p[0]]);
  assert.deepEqual(C.byId(c, 'ps0').p, [qf[0].p[1], qf[1].p[1]]); assert.deepEqual(C.byId(c, 'ps1').p, [qf[2].p[1], qf[3].p[1]]);
  for (const k of ['sf0', 'sf1', 'ps0', 'ps1']) give(c, k, C.byId(c, k).p[1]);
  assert.ok(C.advance(c));
  assert.deepEqual(C.byId(c, 'final').p, [qf[1].p[0], qf[3].p[0]]); assert.deepEqual(C.byId(c, 'third').p, [qf[0].p[0], qf[2].p[0]]); assert.deepEqual(C.byId(c, 'pf').p, [qf[1].p[1], qf[3].p[1]]);
  assert.equal(C.byId(c, 'final').n, 5); assert.equal(C.byId(c, 'third').n, 3);
  for (const k of ['final', 'third', 'pf']) give(c, k, C.byId(c, k).p[0]);
  assert.ok(C.advance(c)); assert.equal(c.over, 1); assert.equal(C.advance(c), false);
  const order = C.places(c);
  assert.deepEqual([...order].sort(), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.equal(order[0], qf[1].p[0]); assert.equal(order[4], qf[1].p[1]);
});

test('everybody in a knockout plays at least twice', () => {
  for (let n = 0; n < 30; n++) {
    const c = make('city', n), mine = [];
    while (!c.over) { for (const m of C.inRound(c)) { assert.ok(!m.p.includes(null)); if (C.has(m, 0)) mine.push(m.id); give(c, m.id, C.has(m, 0) ? C.other(m, 0) : m.p[n % 2]); } C.advance(c); }
    assert.equal(mine.length, 2); // losing every time
  }
});

test('table: matches, then points difference, then the matches between those level, then points scored', () => {
  const c = make('garden', 1), by = (a, b) => c.matches.find((m) => C.has(m, a) && C.has(m, b)).id;
  // 1 beats everyone. 2, 3 and 4 win three each... built so that each tie-break decides once.
  const res = [[1, 2, 2], [1, 3, 0], [1, 4, 0], [1, 5, 0], [1, 0, 0], [2, 3, 1], [2, 4, 2], [0, 2, 0], [3, 4, 0], [3, 0, 2], [5, 3, 1], [4, 5, 0], [4, 0, 1], [5, 2, 2], [0, 5, 1]];
  for (const [w, l, pts] of res) give(c, by(w, l), w, pts);
  const t = C.table(c), row = (i) => t.find((x) => x.i === i);
  assert.equal(t[0].i, 1); assert.equal(t[0].won, 5); assert.equal(t[0].diff, 13);
  for (let k = 1; k < t.length; k++) {
    const a = t[k - 1], b = t[k];
    assert.ok(a.won > b.won || (a.won === b.won && (a.diff > b.diff || (a.diff === b.diff && a.h2h >= b.h2h))), JSON.stringify([a, b]));
  }
  assert.equal(t.reduce((n, x) => n + x.diff, 0), 0); assert.equal(t.reduce((n, x) => n + x.won, 0), 15);
  assert.deepEqual(row(1).form, [1, 1, 1, 1, 1]);
});

test('table: level on matches and difference, the match between them decides', () => {
  const c = make('garden', 2); c.matches = [];
  const add = (a, b, sa, sb) => c.matches.push({ id: `${a}${b}`, k: 'lg', r: 0, n: 5, p: [a, b], score: [sa, sb], games: [], won: sa > sb ? a : b });
  add(3, 2, 5, 3); add(2, 4, 5, 3); add(5, 3, 5, 3); add(1, 0, 5, 0);
  const t = C.table(c).map((x) => x.i); // 2 and 3: one win, difference 0, and 3 beat 2. 1: one win, +5. 5: one win, +2
  assert.deepEqual(t.slice(0, 4), [1, 5, 3, 2]);
  c.matches = []; add(2, 1, 5, 2); add(4, 2, 5, 2); add(3, 5, 5, 4); add(0, 3, 5, 4); // 2 and 3 never met: 3 scored more
  const u = C.table(c).map((x) => x.i);
  assert.ok(u.indexOf(3) < u.indexOf(2));
});

test('giving up a match loses it at once, and the tournament goes on', () => {
  const c = make('lantern', 8), m = C.mineIn(c), foe = C.other(m, 0);
  assert.ok(C.forfeit(c, m.id)); assert.equal(C.forfeit(c, m.id), false);
  assert.equal(m.won, foe); assert.equal(m.score[m.p.indexOf(foe)], m.n); assert.equal(m.score[m.p.indexOf(0)], 0);
  assert.ok(c.matches.some((x) => x.k === 'ps' && C.has(x, 0))); assert.equal(C.dueOut(c), false);
  for (const x of C.inRound(c)) if (x.won === null) give(c, x.id, x.p[0]);
  C.advance(c); C.forfeit(c, C.mineIn(c).id); assert.equal(C.dueOut(c), true);
});

test('a game written down and played back is the same game, whoever sat where', async () => {
  let checked = 0;
  for (let n = 0; n < 12; n++) {
    const c = make('lantern', n), m = C.mineIn(c), at = C.seats(m);
    assert.equal(at[0], 0);
    const mt = new Match({ mode: 'bot', level: c.players[at[1]].k, length: m.n, jacoby: false }), states = [];
    for (let over = false; !over;) {
      // the person's side: any legal order, sometimes one checker with both dice at once
      for (const s = mt.s; s.phase !== 'over';) {
        if (s.phase === 'opening') mt.open(); else if (s.phase === 'roll') { if (mt.canDouble() && Math.random() < 0.06) { mt.double(); if (Math.random() < 0.6) mt.take(); else mt.drop(); } else if (Math.random() < 0.004) mt.resign(s.turn, 1); else mt.roll(); } else {
          const l = mt.legal();
          if (l.length) { const f = l[Math.floor(Math.random() * l.length)].from, d = mt.destinations(f); mt.play(f, d[Math.floor(Math.random() * d.length)].to); if (Math.random() < 0.1) mt.undo(); } else mt.endTurn();
        }
      }
      states.push(JSON.parse(JSON.stringify(mt.s)));
      assert.ok(C.record(c, m.id, mt.s)); assert.equal(C.record(c, m.id, mt.s), false); // once only
      over = mt.s.result.matchOver; if (!over) mt.newGame();
    }
    const saved = C.restore(JSON.parse(JSON.stringify(c)));
    assert.ok(saved);
    states.forEach((s, k) => {
      const q = C.replay(saved, C.byId(saved, m.id), k), t = q.m.s;
      assert.deepEqual(t.log, s.log); assert.equal(t.board, s.board); assert.deepEqual(t.score, s.score); assert.equal(t.crawford, s.crawford); assert.equal(t.print, s.print);
      assert.deepEqual({ ...t.result, at: 0 }, { ...s.result, at: 0 }); assert.equal(t.mode, 'bot'); checked++;
      assert.deepEqual(q.before, k ? states[k - 1].score : [0, 0]);
    });
    const size = C.byId(c, m.id).games.reduce((t, g) => t + g.x.length, 0) / states.length;
    assert.ok(size < 900, `a game takes ${size} letters`);
  }
  assert.ok(checked > 12);
});

test('a record that was tampered with is refused', () => {
  const c = make('lantern', 4), m = C.byId(c, 'qf0'), mt = new Match({ mode: 'two', length: 3, jacoby: false });
  mt.open(); const d = mt.s.dice; while (mt.legal().length) { const l = mt.legal()[0]; mt.play(l.from, l.to); } mt.endTurn();
  const x = C.encode(mt.s);
  m.live = x; assert.equal(C.replay(c, m).m.s.board, mt.s.board); assert.deepEqual(C.replay(c, m).m.s.log[1].d, d);
  m.live = x.replace(/:(.)/, ':g'); assert.throws(() => C.replay(c, m)); // a checker from a point with none on it
  C.restore(c); assert.equal(m.live, undefined);
  assert.equal(C.restore({ v: 1, event: 'nowhere' }), null); assert.equal(C.restore(null), null); assert.equal(C.restore({ ...c, matches: [{}] }), null);
});

test('a half-played game goes on with the very dice it would have had', async () => {
  const c = make('lantern', 11), m = C.inRound(c).find((x) => !C.has(x, 0)), lv = C.seats(m).map((i) => c.players[i].k);
  const mt = new Match({ mode: 'two', length: m.n, jacoby: false });
  for (let i = 0; i < 9 && mt.s.phase !== 'over'; i++) await C.turn(mt, lv, ask);
  m.live = C.encode(mt.s);
  const back = C.replay(c, m).m;
  assert.deepEqual([back.s.board, back.s.turn, back.s.cube, back.s.owner, back.s.rollNo, back.s.phase, back.s.log], [mt.s.board, mt.s.turn, mt.s.cube, mt.s.owner, mt.s.rollNo, mt.s.phase, mt.s.log]);
  if (mt.s.phase === 'roll') { back.roll(); mt.roll(); assert.deepEqual(back.s.dice, mt.s.dice); }
});

test('the engine is asked about a position, its dice and the score, and nothing else', async () => {
  let asked = 0, ended = 0;
  for (let g = 0; g < 200 && (asked < 150 || ended < 3); g++) { // one game alone can be over after a few turns, when a double is dropped
    const mt = new Match({ mode: 'two', length: 3, jacoby: false }), seen = [];
    while (mt.s.phase !== 'over') await C.turn(mt, ['bibi', 'felix'], (fn, lv, ...a) => {
      seen.push([fn, lv, ...a]);
      if (fn === 'chooseMove') assert.deepEqual(a.slice(2, 4), mt.s.dice, 'dice other than those on the table');
      assert.ok(['chooseMove', 'chooseDouble', 'chooseTake'].includes(fn));
      return N[fn](...a);
    });
    assert.ok(!JSON.stringify(seen).includes(mt.s.secret), 'the secret of the dice was passed on');
    assert.ok(seen.every((a) => a.length <= 8 && a.every((x) => x !== mt && x !== mt.s)));
    for (const e of mt.s.log) if (e.t === 'skip') assert.ok(!e.d);
    asked += seen.length; ended++;
  }
  assert.ok(asked >= 150 && ended >= 3, `${asked} questions in ${ended} games`);
});

test('whole tournaments, every match really played, to the end', async () => {
  for (const [event, n] of [['lantern', 1], ['garden', 2]]) {
    let c = make(event, n, { length: 1 });
    while (!c.over) {
      for (const m of C.inRound(c)) { await playOut(c, m); c = C.restore(JSON.parse(JSON.stringify(c))); }
      assert.ok(C.advance(c));
    }
    const s = C.summary(c, 5), order = C.places(c);
    assert.equal(order.length, c.players.length); assert.equal(new Set(order).size, order.length);
    assert.equal(s.place, order.indexOf(0) + 1); assert.equal(s.at, 5); assert.ok(s.of >= 2);
    for (const m of c.matches) for (let k = 0; k < m.games.length; k++) { // every record stands up to its own dice
      const r = C.replay(c, m, k).m.s.result; assert.equal(C.seats(m)[r.winner], m.games[k].w); assert.equal(r.points, m.games[k].pts);
    }
    assert.ok(JSON.stringify(c).length < 60000);
  }
});

test('a very long tournament lets old moves go, never a result', () => {
  const c = make('garden', 1); let n = 0;
  for (const m of c.matches) for (let i = 0; i < 6; i++) m.games.push({ w: m.p[0], pts: 1, kind: 1, how: 'off', cube: 1, at: n++, x: 's:' + 'a'.repeat(900) });
  C.trim(c);
  const all = c.matches.flatMap((m) => m.games), size = all.reduce((t, g) => t + g.x.length, 0);
  assert.ok(size <= C.CAP && size > C.CAP - 1000); assert.equal(all.length, 90);
  assert.ok(c.matches.filter((m) => C.has(m, 0)).every((m) => m.games.every((g) => g.x))); // the person's own games go last
  const gone = c.matches.find((m) => m.games.some((g) => !g.x)); assert.equal(C.replay(c, gone, 0), null);
});

test('hints are remembered for the whole tournament', () => {
  const c = make('garden', 3), m = C.mineIn(c);
  const mt = new Match({ length: m.n }); mt.open(); mt.s.helped = 1; mt.resign(0, 1);
  C.record(c, m.id, mt.s); assert.equal(c.helped, 1); assert.equal(C.summary(c).helped, 1);
});
