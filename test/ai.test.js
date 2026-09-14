const test = require('node:test');
const assert = require('node:assert/strict');
const Rules = require('../js/rules.js');
const Dice = require('../js/dice.js');
const AI = require('../js/ai.js');

function playGame(levelWhite, levelBlack, maxTurns = 400) {
  let board = Rules.createInitialBoard();
  let player = 'white';
  for (let turn = 0; turn < maxTurns; turn++) {
    const level = player === 'white' ? levelWhite : levelBlack;
    const { dice } = Dice.rollDice();
    const move = AI.chooseMove(board, player, dice, level);
    if (move) board = move.board;
    if (Rules.hasWon(player, board)) return { winner: player, turns: turn + 1 };
    player = Rules.otherPlayer(player);
  }
  return { winner: null, turns: maxTurns };
}

test('chooseMove always returns one of the legal generated turns', () => {
  const board = Rules.createInitialBoard();
  for (const level of ['beginner', 'intermediate', 'advanced', 'expert']) {
    const turns = Rules.generateTurns(board, 'white', [3, 5]);
    const move = AI.chooseMove(board, 'white', [3, 5], level);
    assert.ok(turns.some((t) => Rules.boardSignature(t.board) === Rules.boardSignature(move.board)), `level ${level} chose an illegal-looking turn`);
  }
});

test('a full simulated game terminates with a legal winner', () => {
  const result = playGame('beginner', 'intermediate');
  assert.ok(result.winner === 'white' || result.winner === 'black', `game did not finish in time: ${JSON.stringify(result)}`);
});

test('expert AI is fast enough for interactive play', () => {
  const board = Rules.createInitialBoard();
  const start = Date.now();
  AI.chooseMove(board, 'white', [3, 5], 'expert');
  const elapsed = Date.now() - start;
  assert.ok(elapsed < 3000, `expert move took too long: ${elapsed}ms`);
});

test('higher difficulty levels win the majority of games against beginner', { timeout: 60000 }, () => {
  let expertWins = 0;
  let advancedWins = 0;
  const games = 20;
  for (let i = 0; i < games; i++) {
    const r1 = playGame('expert', 'beginner');
    if (r1.winner === 'white') expertWins++;
    const r2 = playGame('beginner', 'expert');
    if (r2.winner === 'black') expertWins++;

    const r3 = playGame('advanced', 'beginner');
    if (r3.winner === 'white') advancedWins++;
    const r4 = playGame('beginner', 'advanced');
    if (r4.winner === 'black') advancedWins++;
  }
  const totalGames = games * 2;
  // Backgammon has enough dice variance that even a strong player loses a
  // sizeable minority of games against a weak one, so this only checks for
  // a clear, statistically comfortable edge rather than dominance.
  assert.ok(expertWins > totalGames * 0.55, `expert only won ${expertWins}/${totalGames} vs beginner`);
  assert.ok(advancedWins > totalGames * 0.55, `advanced only won ${advancedWins}/${totalGames} vs beginner`);
});
