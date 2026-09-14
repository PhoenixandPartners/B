// Match-play state: score tracking, the doubling cube, and the Crawford
// rule, per official match-play rules (not money play -- so the Jacoby
// rule and automatic doubles/beavers, which are money-game variants, are
// intentionally not implemented).
//
// Crawford rule: the very next game after a player first reaches a score
// exactly one point short of winning the match is the "Crawford game," in
// which the doubling cube may not be used at all. Normal cube use resumes
// in every game after that ("post-Crawford"), regardless of score.
(function (global) {
  const Rules = typeof module !== 'undefined' && module.exports ? require('./rules.js') : global.Backgammon.Rules;

  function createMatch(matchLength, startingPlayer) {
    return {
      matchLength, // 0 means an unlimited single game (money-style, no target)
      score: { white: 0, black: 0 },
      cube: { value: 1, owner: null }, // owner: null (centered) | 'white' | 'black'
      crawfordGame: false, // is the CURRENT game the Crawford game?
      crawfordPlayed: false, // has the Crawford game already happened?
      turn: startingPlayer,
      matchOver: false,
      winner: null,
    };
  }

  function canDouble(match, player) {
    if (match.matchLength === 0) return match.cube.owner === null || match.cube.owner === player;
    if (match.crawfordGame) return false;
    if (match.cube.value >= 64) return false;
    return match.cube.owner === null || match.cube.owner === player;
  }

  function offerDouble(match, player) {
    if (!canDouble(match, player)) throw new Error('Doubling is not allowed right now.');
    return { ...match, pendingDouble: { by: player, value: match.cube.value * 2 } };
  }

  function acceptDouble(match) {
    if (!match.pendingDouble) throw new Error('No pending double to accept.');
    const by = match.pendingDouble.by;
    const value = match.pendingDouble.value;
    const next = { ...match, cube: { value, owner: Rules.otherPlayer(by) } };
    delete next.pendingDouble;
    return next;
  }

  // Declining a double ends the game immediately: the doubler wins at the
  // cube's value *before* this double (since the game never continued to a
  // gammon/backgammon-eligible finish).
  function declineDouble(match) {
    if (!match.pendingDouble) throw new Error('No pending double to decline.');
    const winner = match.pendingDouble.by;
    return applyGameResult(match, winner, match.cube.value);
  }

  // Call when a game ends normally (someone bore off all 15 checkers).
  // `board` is used to compute the gammon/backgammon multiplier.
  function applyGameResultFromBoard(match, winner, board) {
    const multiplier = Rules.resultMultiplier(winner, board);
    return applyGameResult(match, winner, match.cube.value * multiplier);
  }

  function applyGameResult(match, winner, points) {
    const loser = Rules.otherPlayer(winner);
    const score = { ...match.score, [winner]: match.score[winner] + points };
    const matchOver = match.matchLength > 0 && score[winner] >= match.matchLength;

    // If the game that just ended WAS the Crawford game, Crawford is now
    // permanently used up for the rest of the match, even if a score of
    // one-away still holds (e.g. the Crawford game itself ended 4-1 in a
    // 5-point match: white is still one-away, but this is post-Crawford).
    let crawfordPlayed = match.crawfordPlayed || match.crawfordGame;
    let crawfordGame = false;
    if (!matchOver && match.matchLength > 0 && !crawfordPlayed) {
      const oneAway = match.matchLength - 1;
      if (score.white === oneAway || score.black === oneAway) {
        crawfordGame = true;
      }
    }

    return {
      ...match,
      score,
      matchOver,
      winner: matchOver ? winner : null,
      cube: { value: 1, owner: null },
      crawfordGame,
      crawfordPlayed,
      turn: loser, // loser of the previous game rolls first, per standard convention... (actually either may roll, but we alternate deterministically)
      pendingDouble: undefined,
    };
  }

  function pointsToWin(match, player) {
    if (match.matchLength === 0) return null;
    return Math.max(0, match.matchLength - match.score[player]);
  }

  const api = {
    createMatch,
    canDouble,
    offerDouble,
    acceptDouble,
    declineDouble,
    applyGameResultFromBoard,
    applyGameResult,
    pointsToWin,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.Backgammon = global.Backgammon || {};
    global.Backgammon.Match = api;
  }
})(typeof window !== 'undefined' ? window : typeof global !== 'undefined' ? global : this);
