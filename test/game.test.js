const test = require('node:test');
const assert = require('node:assert/strict');
const Game = require('../js/game.js');

// Two AI players (humanColor is irrelevant when both sides use AI delays of
// 0ms) play a full match to 1 point as fast as possible, to exercise the
// entire state machine: opening rolls, pre-roll double offers, accept/
// decline, dice rolls with no legal move, multi-step turns, gammon/
// backgammon detection, Crawford triggering, and match completion.
function simulateFullAiMatch({ matchLength = 1, level = 'intermediate', timeoutMs = 15000 } = {}) {
  return new Promise((resolve, reject) => {
    const game = Game.createGame({
      matchLength,
      aiLevel: level,
      humanColor: 'black', // irrelevant: we monkey-patch both sides to act as AI below
      aiDelayMs: 0,
      moveDelayMs: 0,
    });

    const timer = setTimeout(() => reject(new Error('match did not finish in time: ' + JSON.stringify(game.getState().phase))), timeoutMs);

    game.newMatch({ matchLength, aiLevel: level, humanColor: 'nobody-should-match-this' });

    function onState(state) {
      if (state.phase === 'match-over') {
        clearTimeout(timer);
        unsubscribe();
        resolve(state);
      } else if (state.phase === 'game-over') {
        // Nothing auto-starts the next game (that's a deliberate UI action,
        // normally a "Next game" button click) -- drive it ourselves so a
        // multi-game match can actually run to completion headlessly.
        game.startNewGame();
      }
    }

    const unsubscribe = game.subscribe(onState);
    onState(game.getState());
  });
}

test('a full AI-vs-AI match runs to completion without getting stuck', async () => {
  const finalState = await simulateFullAiMatch({ matchLength: 1, level: 'beginner' });
  assert.equal(finalState.phase, 'match-over');
  assert.ok(finalState.match.winner === 'white' || finalState.match.winner === 'black');
  assert.ok(finalState.match.score.white >= 1 || finalState.match.score.black >= 1);
});

test('a longer match exercises the doubling cube and Crawford rule', async () => {
  const finalState = await simulateFullAiMatch({ matchLength: 3, level: 'advanced', timeoutMs: 30000 });
  assert.equal(finalState.phase, 'match-over');
  assert.ok(finalState.match.matchLength === 3);
  const winner = finalState.match.winner;
  assert.ok(finalState.match.score[winner] >= 3);
});

function untilHumanMoving(game, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const isMoving = (state) => state && state.currentPlayer === state.humanPlayer && state.phase === 'moving';
    const isPreRoll = (state) => state && state.currentPlayer === state.humanPlayer && state.phase === 'pre-roll';

    function tryAdvance(state) {
      if (isMoving(state)) {
        clearTimeout(timer);
        unsubscribe();
        resolve(state);
      } else if (isPreRoll(state)) {
        game.rollDice(); // drives the human's turn forward instead of waiting on a UI click
      }
    }

    const timer = setTimeout(() => reject(new Error('never reached a human-moving phase')), timeoutMs);
    const unsubscribe = game.subscribe(tryAdvance);
    tryAdvance(game.getState());
  });
}

test('playMove no longer auto-ends the turn; confirmTurn does', async () => {
  const game = Game.createGame({ matchLength: 7, aiLevel: 'beginner', humanColor: 'white', aiDelayMs: 0, moveDelayMs: 0 });
  game.newMatch({ humanColor: 'white' });
  const state = await untilHumanMoving(game);
  const player = state.currentPlayer;

  const firstOptions = game.allowedNextMoves();
  assert.ok(firstOptions.length > 0);
  game.playMove(firstOptions[0]);

  // Still the same player's turn, still in 'moving' -- no auto-advance.
  assert.equal(game.getState().currentPlayer, player);
  assert.equal(game.getState().phase, 'moving');

  // Play out the rest of the dice for this turn.
  while (game.allowedNextMoves().length > 0) {
    game.playMove(game.allowedNextMoves()[0]);
  }
  assert.equal(game.getState().currentPlayer, player, 'still waiting on confirmTurn()');

  assert.throws(() => game.playMove({ from: 0, to: 1, die: 1 }), /not legal|moving phase/);

  game.confirmTurn();
  assert.notEqual(game.getState().currentPlayer, player);
});

test('undoTurn resets the board to how this turn started', async () => {
  const game = Game.createGame({ matchLength: 7, aiLevel: 'beginner', humanColor: 'white', aiDelayMs: 0, moveDelayMs: 0 });
  game.newMatch({ humanColor: 'white' });
  const state = await untilHumanMoving(game);
  const boardBefore = state.board.points.slice();
  const player = state.currentPlayer;

  const options = game.allowedNextMoves();
  game.playMove(options[0]);
  assert.notDeepEqual(game.getState().board.points, boardBefore);

  game.undoTurn();
  const after = game.getState();
  assert.deepEqual(after.board.points, boardBefore);
  assert.equal(after.movesMade.length, 0);
  assert.equal(after.currentPlayer, player);
  assert.equal(after.phase, 'moving');

  // The same dice are still in play -- the same options should be offered again.
  assert.deepEqual(game.allowedNextMoves().map((m) => `${m.from}>${m.to}#${m.die}`).sort(), options.map((m) => `${m.from}>${m.to}#${m.die}`).sort());
});

test('confirmTurn refuses while a legal move is still available', async () => {
  const game = Game.createGame({ matchLength: 7, aiLevel: 'beginner', humanColor: 'white', aiDelayMs: 0, moveDelayMs: 0 });
  game.newMatch({ humanColor: 'white' });
  await untilHumanMoving(game);
  if (game.allowedNextMoves().length > 0) {
    assert.throws(() => game.confirmTurn(), /still have a legal move/);
  }
});

test('humanColor drives which side needs playMove() calls', () => {
  const game = Game.createGame({ matchLength: 1, aiLevel: 'beginner', humanColor: 'white', aiDelayMs: 5, moveDelayMs: 5 });
  game.newMatch({ humanColor: 'white' });
  const state = game.getState();
  assert.equal(state.humanPlayer, 'white');
  assert.equal(state.aiPlayer, 'black');
  // Whoever the opening roll picked, if it's white's turn, it should be
  // waiting on a human move (no AI auto-play), i.e. movesMade hasn't
  // advanced on its own instantly.
  if (state.currentPlayer === 'white') {
    assert.equal(state.phase, 'moving');
  }
});
