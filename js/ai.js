// Tiered AI opponents. All levels play only strictly legal moves (produced
// by Rules.generateTurns); difficulty comes from how well they evaluate
// which legal move is best, not from bending the rules.
//
// Levels:
//   beginner     - picks a uniformly random legal turn. No strategy at all.
//   intermediate - 1-ply heuristic (pip count, blot exposure, made points),
//                  with a little randomness mixed in so it stays beatable.
//   advanced     - the same heuristic, fully weighted, always plays the
//                  best-scoring option (deterministic, no randomness).
//   expert       - looks one extra ply ahead: for its top candidate moves,
//                  it estimates the opponent's best expected reply across
//                  all 21 possible dice rolls (a shallow expectimax) and
//                  picks the move that leaves the opponent worst off.
(function (global) {
  const Rules = typeof module !== 'undefined' && module.exports ? require('./rules.js') : global.Backgammon.Rules;

  const ALL_ROLLS = (() => {
    // The 21 distinct dice rolls with their probability weight out of 36.
    const rolls = [];
    for (let a = 1; a <= 6; a++) {
      for (let b = a; b <= 6; b++) {
        const weight = a === b ? 1 : 2;
        const dice = a === b ? [a, a, a, a] : [a, b];
        rolls.push({ dice, weight });
      }
    }
    return rolls;
  })();

  // Approximate number of dice-roll combinations (out of 36) that hit a
  // blot from a given pip distance, ignoring intervening blocked points.
  // This is the standard "shot count" table used by simple heuristic bots.
  const SHOTS_FROM_DISTANCE = {
    1: 11, 2: 12, 3: 14, 4: 15, 5: 15, 6: 17,
    7: 6, 8: 6, 9: 5, 10: 3, 11: 2, 12: 3,
    15: 1, 16: 1, 18: 1, 20: 1, 24: 1,
  };

  function hitChance(distance) {
    const shots = SHOTS_FROM_DISTANCE[distance] || 0;
    return shots / 36;
  }

  // Higher is always better for `player`.
  function evaluate(board, player) {
    const opp = Rules.otherPlayer(player);
    const dir = Rules.direction(player);

    const myPips = Rules.pipCount(player, board);
    const oppPips = Rules.pipCount(opp, board);
    let score = (oppPips - myPips) * 1.0;

    // Made points (2+ checkers) are valuable, especially in the home board
    // and the "bar point" just outside it, since they restrict the
    // opponent's movement and re-entry.
    for (let idx = 0; idx < 24; idx++) {
      const count = board.points[idx];
      const mine = player === 'white' ? count >= 2 : count <= -2;
      if (!mine) continue;
      const [homeStart, homeEnd] = Rules.homeRange(player);
      let bonus = 3;
      if (idx >= homeStart && idx <= homeEnd) bonus = 6;
      const barPointIdx = player === 'white' ? homeEnd + 1 : homeStart - 1;
      if (idx === barPointIdx) bonus = 7;
      score += bonus;
    }

    // Blot exposure: penalize own checkers that stand alone somewhere an
    // opponent checker could plausibly hit them, weighted by how far the
    // hit would set them back.
    for (let idx = 0; idx < 24; idx++) {
      const count = board.points[idx];
      const isMyBlot = player === 'white' ? count === 1 : count === -1;
      if (!isMyBlot) continue;
      let combinedMissChance = 1;
      for (let oIdx = 0; oIdx < 24; oIdx++) {
        const oCount = board.points[oIdx];
        const hasOpp = player === 'white' ? oCount < 0 : oCount > 0;
        if (!hasOpp) continue;
        // Opponent moves toward `player`'s checkers from behind it, i.e. in
        // the same direction `player` moves.
        const distance = (idx - oIdx) * dir;
        if (distance <= 0 || distance > 24) continue;
        combinedMissChance *= 1 - hitChance(distance);
      }
      // Also account for a checker on the bar re-entering directly onto the blot.
      if (board.bar[opp] > 0) {
        const entryDistanceAsDie = player === 'white' ? 24 - idx : idx + 1;
        if (entryDistanceAsDie >= 1 && entryDistanceAsDie <= 6) {
          combinedMissChance *= 1 - hitChance(entryDistanceAsDie);
        }
      }
      const hitProb = 1 - combinedMissChance;
      const pipsAtRisk = Rules.exactDieFor(player, idx) + 8; // rough cost of being sent back
      score -= hitProb * pipsAtRisk * 0.6;
    }

    // Reward progress already made (checkers borne off) and mild urgency
    // for checkers still stuck on the bar or deep in the opponent's home.
    score += board.off[player] * 4;
    score -= board.bar[player] * 12;

    return score;
  }

  function randomChoice(list) {
    const idx = Math.floor(Math.random() * list.length);
    return list[idx];
  }

  function bestByHeuristic(turns, player, count) {
    const scored = turns.map((t) => ({ t, s: evaluate(t.board, player) }));
    scored.sort((a, b) => b.s - a.s);
    return scored.slice(0, count).map((x) => x.t);
  }

  // Shallow expectimax: for each of `player`'s candidate resulting boards,
  // estimate the opponent's expected best reply value across all 21 dice
  // rolls, and prefer the candidate that minimizes that (i.e. maximizes
  // player's position net of the opponent's best response).
  function expectimaxScore(board, player) {
    const opp = Rules.otherPlayer(player);
    let expected = 0;
    for (const roll of ALL_ROLLS) {
      const oppTurns = Rules.generateTurns(board, opp, roll.dice);
      let bestOppScore = -Infinity;
      for (const t of oppTurns) {
        const s = evaluate(t.board, opp);
        if (s > bestOppScore) bestOppScore = s;
      }
      expected += bestOppScore * (roll.weight / 36);
    }
    return evaluate(board, player) - expected;
  }

  function chooseMove(board, player, diceValues, level) {
    const turns = Rules.generateTurns(board, player, diceValues);
    if (turns.length === 0) return null;
    if (turns.length === 1) return turns[0];

    switch (level) {
      case 'beginner':
        return randomChoice(turns);

      case 'intermediate': {
        // Mostly plays well, but samples among the top few options instead
        // of always the single best, so it stays beatable.
        const top = bestByHeuristic(turns, player, Math.max(1, Math.ceil(turns.length * 0.35)));
        return randomChoice(top);
      }

      case 'advanced': {
        const [best] = bestByHeuristic(turns, player, 1);
        return best;
      }

      case 'expert': {
        // Beam search: narrow to the best few candidates by the cheap
        // 1-ply heuristic, then spend the expensive 2-ply lookahead only
        // on those, keeping it fast enough for interactive play.
        const beamSize = Math.min(turns.length, 8);
        const shortlist = bestByHeuristic(turns, player, beamSize);
        let best = shortlist[0];
        let bestScore = -Infinity;
        for (const t of shortlist) {
          const s = expectimaxScore(t.board, player);
          if (s > bestScore) {
            bestScore = s;
            best = t;
          }
        }
        return best;
      }

      default:
        return bestByHeuristic(turns, player, 1)[0];
    }
  }

  // Simple cube-decision heuristics, based on pip-count-derived rough
  // equity rather than a full rollout. Good enough to make sensible,
  // difficulty-appropriate decisions without pretending to be a real
  // cube-equity engine.
  function shouldOfferDouble(board, player, level) {
    if (level === 'beginner') return false;
    const margin = evaluate(board, player);
    const threshold = level === 'expert' ? 18 : level === 'advanced' ? 24 : 32;
    return margin > threshold;
  }

  function shouldAcceptDouble(board, player, level) {
    if (level === 'beginner') return true;
    const margin = evaluate(board, player);
    // Roughly: decline only when clearly and durably behind. A real cube
    // engine reasons about win probability, not raw heuristic score; this
    // is a deliberately simple stand-in that still makes fair decisions.
    const threshold = level === 'expert' ? -20 : level === 'advanced' ? -26 : -34;
    return margin > threshold;
  }

  const api = { evaluate, chooseMove, shouldOfferDouble, shouldAcceptDouble, ALL_ROLLS };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.Backgammon = global.Backgammon || {};
    global.Backgammon.AI = api;
  }
})(typeof window !== 'undefined' ? window : typeof global !== 'undefined' ? global : this);
