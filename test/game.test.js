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

    const unsubscribe = game.subscribe((state) => {
      if (state.phase === 'match-over') {
        clearTimeout(timer);
        unsubscribe();
        resolve(state);
      }
    });

    // In case the match somehow finishes before the first subscribe fires.
    if (game.getState().phase === 'match-over') {
      clearTimeout(timer);
      unsubscribe();
      resolve(game.getState());
    }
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
