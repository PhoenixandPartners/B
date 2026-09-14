// Core backgammon rules engine: board representation, legal move generation,
// and move application. No UI or randomness lives here so it can be unit
// tested in isolation.
//
// Board representation
// ---------------------
// points[0..23]  -> index i represents "point i+1" on the physical board.
//                   Positive count = White checkers, negative = Black.
// bar.white/black -> checkers on the bar, waiting to re-enter.
// off.white/black -> checkers already borne off.
//
// White moves from point 24 (index 23) down to point 1 (index 0) and off.
// Black moves from point 1 (index 0) up to point 24 (index 23) and off.
// This mirrors the standard convention where each player's checkers travel
// from their opponent's home board into their own.
(function (global) {
  const WHITE = 'white';
  const BLACK = 'black';

  function otherPlayer(player) {
    return player === WHITE ? BLACK : WHITE;
  }

  function createInitialBoard() {
    const points = new Array(24).fill(0);
    // White: 2 on point24(idx23), 5 on point13(idx12), 3 on point8(idx7), 5 on point6(idx5)
    points[23] = 2;
    points[12] = 5;
    points[7] = 3;
    points[5] = 5;
    // Black: 2 on point1(idx0), 5 on point12(idx11), 3 on point17(idx16), 5 on point19(idx18)
    points[0] = -2;
    points[11] = -5;
    points[16] = -3;
    points[18] = -5;
    return {
      points,
      bar: { white: 0, black: 0 },
      off: { white: 0, black: 0 },
    };
  }

  function cloneBoard(board) {
    return {
      points: board.points.slice(),
      bar: { white: board.bar.white, black: board.bar.black },
      off: { white: board.off.white, black: board.off.black },
    };
  }

  function boardSignature(board) {
    return board.points.join(',') + '|' + board.bar.white + ',' + board.bar.black + '|' + board.off.white + ',' + board.off.black;
  }

  function direction(player) {
    return player === WHITE ? -1 : 1;
  }

  function homeRange(player) {
    return player === WHITE ? [0, 5] : [18, 23];
  }

  // Pip distance from a point index to bearing off, for a given player.
  function exactDieFor(player, idx) {
    return player === WHITE ? idx + 1 : 24 - idx;
  }

  function isBlocked(board, idx, byPlayer) {
    const count = board.points[idx];
    if (byPlayer === WHITE) return count >= 2;
    return count <= -2;
  }

  function isAllHome(player, board) {
    if (board.bar[player] > 0) return false;
    if (player === WHITE) {
      for (let idx = 6; idx < 24; idx++) {
        if (board.points[idx] > 0) return false;
      }
    } else {
      for (let idx = 0; idx < 18; idx++) {
        if (board.points[idx] < 0) return false;
      }
    }
    return true;
  }

  function farthestFromOffIdx(player, board) {
    if (player === WHITE) {
      for (let idx = 5; idx >= 0; idx--) {
        if (board.points[idx] > 0) return idx;
      }
    } else {
      for (let idx = 18; idx <= 23; idx++) {
        if (board.points[idx] < 0) return idx;
      }
    }
    return null;
  }

  function pipCount(player, board) {
    let total = board.bar[player] * 25;
    if (player === WHITE) {
      for (let idx = 0; idx < 24; idx++) {
        if (board.points[idx] > 0) total += board.points[idx] * (idx + 1);
      }
    } else {
      for (let idx = 0; idx < 24; idx++) {
        if (board.points[idx] < 0) total += -board.points[idx] * (24 - idx);
      }
    }
    return total;
  }

  function hasWon(player, board) {
    return board.off[player] === 15;
  }

  // A loss is a "gammon" if the loser has borne off no checkers, and a
  // "backgammon" if additionally the loser still has a checker on the bar
  // or in the winner's home board.
  function resultMultiplier(winner, board) {
    const loser = otherPlayer(winner);
    if (board.off[loser] > 0) return 1;
    if (board.bar[loser] > 0) return 3;
    const [homeStart, homeEnd] = homeRange(winner);
    for (let idx = homeStart; idx <= homeEnd; idx++) {
      const count = board.points[idx];
      if (winner === WHITE ? count < 0 : count > 0) return 3;
    }
    return 2;
  }

  // Generate the atomic moves available for a single die value from the
  // current board state (does not consider other dice in the turn).
  function generateAtomicMoves(board, player, die) {
    const moves = [];
    const opp = otherPlayer(player);
    const dir = direction(player);

    if (board.bar[player] > 0) {
      const entryIdx = player === WHITE ? 24 - die : die - 1;
      if (!isBlocked(board, entryIdx, opp)) {
        moves.push({ from: 'bar', to: entryIdx, die });
      }
      return moves;
    }

    const canBearOff = isAllHome(player, board);
    const farIdx = canBearOff ? farthestFromOffIdx(player, board) : null;

    for (let idx = 0; idx < 24; idx++) {
      const count = board.points[idx];
      const hasChecker = player === WHITE ? count > 0 : count < 0;
      if (!hasChecker) continue;

      const target = idx + dir * die;
      if (target >= 0 && target <= 23) {
        if (!isBlocked(board, target, opp)) {
          moves.push({ from: idx, to: target, die });
        }
      } else if (canBearOff) {
        const exact = exactDieFor(player, idx);
        if (exact === die) {
          moves.push({ from: idx, to: 'off', die });
        } else if (die > exact && idx === farIdx) {
          moves.push({ from: idx, to: 'off', die });
        }
      }
    }
    return moves;
  }

  function applyMove(board, player, move) {
    const b = cloneBoard(board);
    const opp = otherPlayer(player);

    if (move.from === 'bar') {
      b.bar[player] -= 1;
    } else if (player === WHITE) {
      b.points[move.from] -= 1;
    } else {
      b.points[move.from] += 1;
    }

    if (move.to === 'off') {
      b.off[player] += 1;
    } else {
      const destCount = b.points[move.to];
      const isHit = player === WHITE ? destCount === -1 : destCount === 1;
      if (isHit) {
        b.bar[opp] += 1;
        b.points[move.to] = 0;
      }
      b.points[move.to] += player === WHITE ? 1 : -1;
    }
    return b;
  }

  // Enumerate every legal *complete turn* for the given dice roll, obeying
  // the official rule that a player must use as many dice as legally
  // possible, and if only one of two different dice can be played, must
  // play the higher one if that is one of the legal options.
  //
  // `diceValues` is either [d1, d2] (d1 !== d2) or [d, d, d, d] for doubles.
  // Returns a de-duplicated array of { moves, board } where `moves` is one
  // example ordered list of atomic moves achieving that resulting `board`.
  function generateTurns(board, player, diceValues) {
    const isDouble = diceValues.length === 4;
    const orderings = isDouble
      ? [diceValues]
      : diceValues[0] === diceValues[1]
        ? [diceValues]
        : [[diceValues[0], diceValues[1]], [diceValues[1], diceValues[0]]];

    const leaves = [];

    function dfs(currentBoard, order, index, movesSoFar) {
      if (index === order.length) {
        leaves.push({ moves: movesSoFar.slice(), board: currentBoard });
        return;
      }
      const die = order[index];
      const atomicMoves = generateAtomicMoves(currentBoard, player, die);
      if (atomicMoves.length === 0) {
        leaves.push({ moves: movesSoFar.slice(), board: currentBoard });
        return;
      }
      for (const move of atomicMoves) {
        const nextBoard = applyMove(currentBoard, player, move);
        movesSoFar.push(move);
        dfs(nextBoard, order, index + 1, movesSoFar);
        movesSoFar.pop();
      }
    }

    for (const order of orderings) {
      dfs(board, order, 0, []);
    }

    let maxUsed = 0;
    for (const leaf of leaves) maxUsed = Math.max(maxUsed, leaf.moves.length);
    let candidates = leaves.filter((leaf) => leaf.moves.length === maxUsed);

    // Official rule: if a player can play only one number, and playing
    // either of the (different) two dice individually is possible but not
    // both, the higher number must be played.
    if (maxUsed === 1 && !isDouble && diceValues[0] !== diceValues[1]) {
      const higher = Math.max(diceValues[0], diceValues[1]);
      const canPlayHigher = candidates.some((leaf) => leaf.moves[0].die === higher);
      if (canPlayHigher) {
        candidates = candidates.filter((leaf) => leaf.moves[0].die === higher);
      }
    }

    const seen = new Map();
    for (const leaf of candidates) {
      const sig = boardSignature(leaf.board);
      if (!seen.has(sig)) seen.set(sig, leaf);
    }
    return Array.from(seen.values());
  }

  // Given the set of maximal turn sequences from generateTurns (or a
  // filtered subset from a previous step), return the distinct legal next
  // atomic moves at position `stepIndex` in the sequence.
  function nextStepOptions(sequences, stepIndex) {
    const seen = new Map();
    for (const seq of sequences) {
      if (seq.moves.length > stepIndex) {
        const mv = seq.moves[stepIndex];
        const key = mv.from + '>' + mv.to + '#' + mv.die;
        if (!seen.has(key)) seen.set(key, mv);
      }
    }
    return Array.from(seen.values());
  }

  function sequencesMatchingMove(sequences, stepIndex, move) {
    return sequences.filter((seq) => {
      if (seq.moves.length <= stepIndex) return false;
      const mv = seq.moves[stepIndex];
      return mv.from === move.from && mv.to === move.to && mv.die === move.die;
    });
  }

  function initialRoll(rollFn) {
    // Official opening rule: each player rolls one die; the higher goes
    // first and plays both numbers rolled; ties are re-rolled.
    let white, black;
    do {
      white = rollFn();
      black = rollFn();
    } while (white === black);
    return { white, black, starter: white > black ? WHITE : BLACK };
  }

  const api = {
    WHITE,
    BLACK,
    otherPlayer,
    createInitialBoard,
    cloneBoard,
    boardSignature,
    direction,
    homeRange,
    exactDieFor,
    isBlocked,
    isAllHome,
    farthestFromOffIdx,
    pipCount,
    hasWon,
    resultMultiplier,
    generateAtomicMoves,
    applyMove,
    generateTurns,
    nextStepOptions,
    sequencesMatchingMove,
    initialRoll,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.Backgammon = global.Backgammon || {};
    global.Backgammon.Rules = api;
  }
})(typeof window !== 'undefined' ? window : typeof global !== 'undefined' ? global : this);
