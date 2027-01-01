const test = require('node:test');
const assert = require('node:assert/strict');
const { Match, unpack } = require('../js/match.js');
const R = require('../js/rules.js');
const D = require('../js/dice.js');

const secret = (n) => D.fingerprint('test' + n);
const seq = (n) => { let s = n * 7919 + 1; return (k) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % k; }; };
function playTurn(m, r) { let s; while ((s = m.legal()).length) { const x = s[r(s.length)]; m.play(x.from, x.to); } m.endTurn(); }
function playGame(m, r, cube = true) {
  if (m.s.phase === 'opening') m.open();
  for (let i = 0; i < 2000 && m.s.phase !== 'over'; i++) {
    if (m.s.phase === 'roll') {
      if (cube && m.canDouble() && r(12) === 0) { m.double(); if (r(4) === 0) { m.drop(); break; } m.take(); }
      m.roll();
    }
    if (m.s.phase === 'move') playTurn(m, r);
  }
  assert.equal(m.s.phase, 'over');
}
const over = (m, winner, kind, how = 'off') => { m.s.phase = 'move'; m.finish(winner, kind, how); };

test('opening: ties are rolled again, higher die starts and plays both numbers', () => {
  let ties = 0;
  for (let i = 0; i < 60; i++) {
    const m = new Match({ secret: secret(i) }), tries = m.open(), last = tries[tries.length - 1];
    ties += tries.length - 1;
    assert.equal(m.s.turn, last[0] > last[1] ? 0 : 1);
    assert.deepEqual([...m.s.dice].sort(), [...last].sort());
  }
  assert.ok(ties > 0, 'this set of games includes at least one opening tie');
});

test('undo steps back one action at a time, and a two-dice move comes back whole', () => {
  const m = new Match({ secret: secret(1) });
  m.open(); m.s.turn = 0; m.setDice([6, 5]);
  const start = m.s.board;
  m.play(23, 12);
  assert.equal(m.s.steps.length, 2);
  assert.ok(m.undo());
  assert.equal(m.s.board, start);
  assert.deepEqual([...m.s.left].sort(), [5, 6]);
  m.play(12, 6);
  const mid = m.s.board;
  m.play(12, 7);
  m.undo();
  assert.equal(m.s.board, mid);
  assert.deepEqual(m.s.left, [5]);
  m.undo();
  assert.equal(m.s.board, start);
  assert.equal(m.undo(), false);
  assert.throws(() => m.endTurn(), /still a move/);
});

test('undo restores a checker that was hit', () => {
  const m = new Match({ secret: secret(2) });
  m.open(); m.s.turn = 0;
  const b = R.startBoard(); b[25 + 23] = 1; b[25 + 19] = 1; // opponent split to our 5 point
  m.setBoard(b); m.setDice([3, 1]);
  m.play(7, 4);
  assert.equal(m.board[25 + R.BAR], 1);
  m.undo();
  assert.deepEqual([...m.board], [...b]);
});

test('cube: only before rolling, only the owner redoubles, dropping pays the old stake', () => {
  const m = new Match({ length: 9, secret: secret(3) });
  m.open();
  assert.equal(m.canDouble(), false);
  playTurn(m, seq(1));
  const p = m.s.turn;
  assert.ok(m.canDouble());
  m.double(); m.take();
  assert.deepEqual([m.s.cube, m.s.owner], [2, 1 - p]);
  assert.equal(m.canDouble(), false);
  m.roll(); playTurn(m, seq(2));
  assert.ok(m.canDouble());
  m.double(); m.drop();
  assert.equal(m.s.score[1 - p], 2);
});

test('no cube in a 1-point match, in the Crawford game, or when it is dead for the doubler', () => {
  const one = new Match({ length: 1, secret: secret(4) });
  one.open(); playTurn(one, seq(1));
  assert.equal(one.canDouble(), false);

  const m = new Match({ length: 5, secret: secret(5) });
  m.open(); over(m, 0, 2); m.newGame(secret(6));
  assert.equal(m.s.crawford, false);
  m.open(); over(m, 0, 2); m.newGame(secret(7));            // 4-0: one away
  assert.equal(m.s.crawford, true);
  m.open(); playTurn(m, seq(1));
  assert.equal(m.canDouble(), false);
  over(m, 1, 1); m.newGame(secret(8));                      // 4-1: after Crawford
  assert.equal(m.s.crawford, false);
  m.open(); m.s.phase = 'roll';
  m.s.turn = 1; assert.equal(m.canDouble(), true);
  m.s.turn = 0; assert.equal(m.canDouble(), false, 'the leader needs one point: a double could only help the trailer');
});

test('scoring: gammon 2, backgammon 3, times the cube; Jacoby only in unlimited play', () => {
  const m = new Match({ length: 25, secret: secret(9) });
  m.open(); m.s.cube = 4; over(m, 1, 3);
  assert.equal(m.s.score[1], 12);
  const u = new Match({ length: 0, secret: secret(10) });
  u.open(); over(u, 0, 2);
  assert.deepEqual([u.s.score[0], u.s.result.jacobyCut], [1, true]);
  u.newGame(secret(11)); u.open(); u.s.cube = 2; over(u, 0, 2);
  assert.equal(u.s.score[0], 5);
  const n = new Match({ length: 0, jacoby: false, secret: secret(12) });
  n.open(); over(n, 0, 2);
  assert.equal(n.s.score[0], 2);
});

test('whole matches run to the end, can be saved and resumed at any moment, and every roll checks out', () => {
  for (let i = 0; i < 12; i++) {
    let m = new Match({ length: [1, 3, 5, 7][i % 4], secret: secret(100 + i) });
    const r = seq(i);
    for (let g = 0; g < 60; g++) {
      if (g) m.newGame(secret(1000 * i + g));
      m = new Match({ saved: JSON.parse(JSON.stringify(m)) });
      playGame(m, r);
      const s = m.s;
      assert.equal(D.fingerprint(s.secret), s.print);
      let n = 0;
      for (const e of s.log) {
        if (e.t === 'open') for (const t of e.tries) assert.deepEqual(t, D.roll(s.secret, n++));
        else if (e.t === 'move' && n < s.rollNo && e !== s.log[1]) assert.deepEqual(e.d, D.roll(s.secret, n++));
      }
      assert.equal(s.rolls.length, s.log.filter((e) => e.t === 'move').length);
      let b = s.log.find((e) => e.t === 'move').b;
      for (const e of s.log.filter((x) => x.t === 'move')) { assert.equal(e.b, b); const x = unpack(e.b); for (const q of e.steps) R.applyTo(x, e.p, q.from, q.to); assert.deepEqual([...x], [...unpack(e.e)]); b = e.e; }
      if (s.result.matchOver) break;
    }
    assert.ok(m.s.result.matchOver);
    assert.equal(m.s.score[m.s.result.winner], m.s.length, 'extra points do not count');
  }
});

test('the computer is told the position and the score, never the secret', () => {
  const m = new Match({ secret: secret(77) });
  assert.ok(!JSON.stringify(m.ctx()).includes(m.s.secret.slice(0, 12)));
  assert.deepEqual(Object.keys(m.ctx()).sort(), ['away', 'crawford', 'cube', 'cubeOn', 'jacoby', 'length', 'owner']);
});

test('undo puts the dice back in the order they lay', () => {
  const m = new Match({ length: 5 });
  m.s.phase = 'roll'; m.s.turn = 0; m.setDice([4, 1]);
  const small = m.legal().find((x) => x.die === 1);
  m.play(small.from, small.to);
  assert.deepStrictEqual(m.s.left, [4]);
  m.undo();
  assert.deepStrictEqual(m.s.left, [4, 1]);
});

test('hints and declined resignations are forgotten when the next game starts, where they should be', () => {
  for (const [length, helped] of [[0, 0], [5, 1]]) { // in a match, help counts for the whole match
    const m = new Match({ length });
    m.open(); m.s.helped = 1; m.s.noResign = 1;
    m.resign(0, 1); m.newGame();
    assert.equal(m.s.noResign, 0);
    assert.equal(m.s.helped, helped);
  }
});

test('shut out on the bar: nothing is rolled, the turn passes, and the sealed dice stay in order', () => {
  const m = new Match({ length: 5, secret: secret(5) });
  m.open();
  const at = (me, them) => { const b = new Int8Array(50); for (const k in me) b[k - 1] = me[k]; for (const k in them) b[24 + +k] = them[k]; m.setBoard(b); m.s.start = m.s.board; m.s.phase = 'roll'; m.s.turn = 0; };
  at({ 25: 1, 6: 5 }, { 1: 2, 2: 2, 3: 2, 4: 2, 5: 2, 6: 2 });
  assert.ok(m.stuck());
  const n = m.s.rollNo, rolls = m.s.rolls.length, board = m.s.board;
  m.skip();
  assert.deepEqual([m.s.turn, m.s.phase, m.s.rollNo, m.s.rolls.length, m.s.board], [1, 'roll', n, rolls, board]);
  assert.equal(m.s.log.at(-1).t, 'skip');
  assert.ok(!m.stuck() && m.legal().length === 0);
  assert.throws(() => m.skip());
  assert.deepEqual(m.roll(), D.roll(m.s.secret, n));
  at({ 25: 1, 6: 5 }, { 1: 2, 2: 2, 3: 2, 4: 2, 5: 2, 6: 1 }); // one blot is a way in
  assert.ok(!m.stuck());
});

test('no roll is skipped that could have been played, and none is made that could not', () => {
  const r = seq(41);
  let seen = 0;
  for (let g = 0; g < 400; g++) {
    const b = new Int8Array(50);
    if (g % 2) { // on the bar against a home board with at most one way in
      for (let k = 0; k < 6; k++) b[25 + k] = 2;
      if (r(2)) b[25 + r(6)] = r(2);
      b[24] = 1 + r(3); b[6 + r(12)] += 5;
    } else for (let p = 0; p < 2; p++) for (let i = 0; i < 15; i++) { const k = r(4) ? r(7) : r(25); if (k === 24 || !b[(1 - p) * 25 + 23 - k]) b[p * 25 + k]++; }
    const m = new Match({ length: 0 });
    m.setBoard(b); m.s.phase = 'roll'; m.s.turn = 0;
    let any = false;
    for (let x = 1; x < 7; x++) for (let y = 1; y <= x; y++) any = any || R.turns(b, 0, x, y).some((t) => t.steps.length);
    assert.equal(m.stuck(), !any);
    seen += !any;
  }
  assert.ok(seen > 50 && seen < 350, `${seen} of 400 positions were shut out`);
});
