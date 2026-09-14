const test = require('node:test');
const assert = require('node:assert/strict');
const Rules = require('../js/rules.js');

function emptyBoard() {
  return { points: new Array(24).fill(0), bar: { white: 0, black: 0 }, off: { white: 0, black: 0 } };
}

test('initial board matches official 2/5/3/5 setup', () => {
  const b = Rules.createInitialBoard();
  assert.equal(b.points[23], 2); // white point 24
  assert.equal(b.points[12], 5); // white point 13
  assert.equal(b.points[7], 3); // white point 8
  assert.equal(b.points[5], 5); // white point 6
  assert.equal(b.points[0], -2); // black point 1
  assert.equal(b.points[11], -5); // black point 12
  assert.equal(b.points[16], -3); // black point 17
  assert.equal(b.points[18], -5); // black point 19
  const totalWhite = b.points.filter((c) => c > 0).reduce((a, c) => a + c, 0);
  const totalBlack = b.points.filter((c) => c < 0).reduce((a, c) => a - c, 0);
  assert.equal(totalWhite, 15);
  assert.equal(totalBlack, 15);
});

test('pip count of initial position is 167 for both sides', () => {
  const b = Rules.createInitialBoard();
  assert.equal(Rules.pipCount('white', b), 167);
  assert.equal(Rules.pipCount('black', b), 167);
});

test('must use both dice when possible', () => {
  const b = Rules.createInitialBoard();
  const turns = Rules.generateTurns(b, 'white', [6, 5]);
  for (const t of turns) assert.equal(t.moves.length, 2);
});

test('must play higher die when only one of two can ever be played', () => {
  // Two white checkers: A (idx10) can play either die individually, but
  // whichever it plays first lands it on idx8 or idx5, both of which are
  // blocked from playing the *other* die by a black point at idx3. B
  // (idx20) can never move with either die (blocked at idx18 and idx15),
  // and stays outside the home board throughout, so bearing off never
  // becomes eligible. This means the maximum number of dice playable this
  // turn is exactly 1, and both dice are individually legal choices for
  // that single move -- so the official rule requires playing the higher
  // one (5).
  const b = emptyBoard();
  b.points[10] = 1; // white A
  b.points[20] = 1; // white B (never able to move this turn)
  b.points[3] = -2; // blocks idx10-5=idx5? no: blocks idx8-5=idx3 and idx5-2=idx3
  b.points[18] = -2; // blocks B with die=2 (idx20-2=idx18)
  b.points[15] = -2; // blocks B with die=5 (idx20-5=idx15)

  const turns = Rules.generateTurns(b, 'white', [2, 5]);
  for (const t of turns) assert.equal(t.moves.length, 1);
  assert.ok(turns.every((t) => t.moves[0].die === 5));
});

test('no legal moves at all forfeits the turn', () => {
  const b = emptyBoard();
  b.points[10] = 1; // white checker at point11 (idx10)
  b.points[7] = -2; // black block at point8 (idx7): idx10-3=idx7 blocked (die=3)
  b.points[5] = -2; // black block at point6 (idx5): idx10-5=idx5 blocked (die=5)
  const turns = Rules.generateTurns(b, 'white', [3, 5]);
  assert.equal(turns.length, 1);
  assert.equal(turns[0].moves.length, 0);
});

test('bar entry required before any other move', () => {
  const b = emptyBoard();
  b.bar.white = 1;
  b.points[10] = 2; // some other white checkers on the board
  b.points[18] = -2; // blocks entry for die=6 (idx=24-6=18)
  const turns = Rules.generateTurns(b, 'white', [6, 3]);
  // die=6 entry blocked; only die=3 entry (idx=24-3=21, open) should be used,
  // and no other checker may move while the second bar checker... there's
  // only one on the bar here, so after entering with 3, second die (6) may
  // then move another checker if legal, but its destination is unrelated.
  for (const t of turns) {
    assert.ok(t.moves[0].from === 'bar');
  }
});

test('cannot move other checkers while any remain on the bar', () => {
  const b = emptyBoard();
  b.bar.white = 2;
  b.points[18] = -2; // blocks die=6 entry
  b.points[21] = -2; // blocks die=3 entry
  const turns = Rules.generateTurns(b, 'white', [6, 3]);
  assert.equal(turns.length, 1);
  assert.equal(turns[0].moves.length, 0); // fully closed out, forfeits turn
});

test('bearing off exact and oversized-die rules', () => {
  const b = emptyBoard();
  b.points[5] = 1; // white point6 (idx5)
  b.points[3] = 1; // white point4 (idx3)
  // die=6 bears off idx5 exactly (exactDie=6).
  let moves = Rules.generateAtomicMoves(b, 'white', 6);
  assert.deepEqual(moves.find((m) => m.to === 'off'), { from: 5, to: 'off', die: 6 });

  // die=6 with no checker on point6 must bear off the farthest remaining (point4).
  const b2 = emptyBoard();
  b2.points[3] = 1; // only point4
  moves = Rules.generateAtomicMoves(b2, 'white', 6);
  assert.deepEqual(moves.find((m) => m.to === 'off'), { from: 3, to: 'off', die: 6 });

  // die=4 exactly matches point4 (idx3): both a normal move within home and
  // bearing off are legal (mover's choice) -- verify bear-off is offered.
  const b3 = emptyBoard();
  b3.points[3] = 1;
  moves = Rules.generateAtomicMoves(b3, 'white', 4);
  assert.ok(moves.some((m) => m.to === 'off'));
});

test('cannot bear off until all checkers are home', () => {
  const b = emptyBoard();
  b.points[5] = 1; // point6, home
  b.points[6] = 1; // point7, NOT home
  const moves = Rules.generateAtomicMoves(b, 'white', 6);
  assert.equal(moves.some((m) => m.to === 'off'), false);
});

test('hitting a blot sends it to the bar', () => {
  const b = emptyBoard();
  b.points[10] = 1; // white on point11 idx10
  b.points[7] = -1; // black blot on point8 idx7
  const move = { from: 10, to: 7, die: 3 };
  const after = Rules.applyMove(b, 'white', move);
  assert.equal(after.points[7], 1); // white now occupies it
  assert.equal(after.bar.black, 1);
});

test('result multiplier: single, gammon, backgammon', () => {
  const single = emptyBoard();
  single.off.white = 15;
  single.off.black = 3;
  assert.equal(Rules.resultMultiplier('white', single), 1);

  const gammon = emptyBoard();
  gammon.off.white = 15;
  gammon.off.black = 0;
  gammon.points[10] = -1; // black checker outside white's home, not on bar
  assert.equal(Rules.resultMultiplier('white', gammon), 2);

  const backgammonBar = emptyBoard();
  backgammonBar.off.white = 15;
  backgammonBar.off.black = 0;
  backgammonBar.bar.black = 1;
  assert.equal(Rules.resultMultiplier('white', backgammonBar), 3);

  const backgammonHome = emptyBoard();
  backgammonHome.off.white = 15;
  backgammonHome.off.black = 0;
  backgammonHome.points[2] = -1; // black checker still in white's home (idx0-5)
  assert.equal(Rules.resultMultiplier('white', backgammonHome), 3);
});

test('nextStepOptions and sequencesMatchingMove drive incremental play', () => {
  const b = Rules.createInitialBoard();
  const seqs = Rules.generateTurns(b, 'white', [6, 5]);
  const firstOptions = Rules.nextStepOptions(seqs, 0);
  assert.ok(firstOptions.length > 0);
  const chosen = firstOptions[0];
  const filtered = Rules.sequencesMatchingMove(seqs, 0, chosen);
  assert.ok(filtered.length > 0);
  const secondOptions = Rules.nextStepOptions(filtered, 1);
  assert.ok(secondOptions.length > 0);
});
