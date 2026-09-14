// Game controller: a state machine that ties together Rules, Dice, Match,
// and AI. Framework-agnostic (no DOM access) so it can run headlessly in
// tests as well as under the browser UI.
//
// Turn flow for each game:
//   1. Opening roll (each side rolls one die; higher goes first and plays
//      both numbers as their first move -- no doubling is possible before
//      this roll, since it doubles as the decider of who moves first).
//   2. For every turn after that: pre-roll (the player on roll may offer a
//      double) -> if offered, the opponent accepts/declines -> roll dice ->
//      the player on roll plays a legal turn (or forfeits if none exists).
//   3. When a player bears off their 15th checker, the game ends; the
//      gammon/backgammon multiplier is computed and applied to the match
//      score, the cube resets, and (per the Crawford rule) the next game
//      may become a cube-less "Crawford game."
(function (global) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const Rules = isNode ? require('./rules.js') : global.Backgammon.Rules;
  const Dice = isNode ? require('./dice.js') : global.Backgammon.Dice;
  const Match = isNode ? require('./match.js') : global.Backgammon.Match;
  const AI = isNode ? require('./ai.js') : global.Backgammon.AI;

  function createGame({ matchLength = 7, aiLevel = 'advanced', humanColor = 'white', aiDelayMs = 500, moveDelayMs = 350 } = {}) {
    const listeners = [];
    let state = null;
    const wait = (fn, ms) => setTimeout(fn, ms);

    function notify() {
      for (const fn of listeners) fn(state);
    }

    function subscribe(fn) {
      listeners.push(fn);
      return () => {
        const idx = listeners.indexOf(fn);
        if (idx >= 0) listeners.splice(idx, 1);
      };
    }

    function log(message) {
      state.log = state.log.concat(message).slice(-50);
    }

    function aiOf(player) {
      return player === state.humanPlayer ? null : state.aiLevel;
    }

    function startNewGame() {
      const board = Rules.createInitialBoard();
      const { white, black, starter } = Rules.initialRoll(Dice.rollDie);
      state.board = board;
      state.turnStartBoard = Rules.cloneBoard(board);
      state.currentPlayer = starter;
      state.gameOver = false;
      state.diceValues = [white, black];
      state.turnSequences = Rules.generateTurns(board, starter, state.diceValues);
      state.movesMade = [];
      state.dice = { values: [white, black], isDouble: false };
      state.phase = 'moving';
      log(`New game. Opening roll: white ${white}, black ${black}. ${cap(starter)} goes first.`);
      notify();
      maybeRunAiMove();
    }

    function cap(s) {
      return s.charAt(0).toUpperCase() + s.slice(1);
    }

    function startPreRoll() {
      state.phase = 'pre-roll';
      state.dice = null;
      state.turnSequences = null;
      state.movesMade = [];
      notify();
      maybeRunAiPreRoll();
    }

    function offerDouble() {
      if (state.phase !== 'pre-roll') throw new Error('Cannot double right now.');
      if (!Match.canDouble(state.match, state.currentPlayer)) throw new Error('Doubling is not allowed right now.');
      state.match = Match.offerDouble(state.match, state.currentPlayer);
      state.phase = 'double-offered';
      log(`${cap(state.currentPlayer)} offers to double to ${state.match.pendingDouble.value}.`);
      notify();
      maybeRunAiDoubleDecision();
    }

    function rollDice() {
      if (state.phase !== 'pre-roll') throw new Error('Cannot roll right now.');
      rollAndProceed();
    }

    function acceptDouble() {
      if (state.phase !== 'double-offered') throw new Error('No double to accept.');
      const opponent = Rules.otherPlayer(state.match.pendingDouble.by);
      state.match = Match.acceptDouble(state.match);
      log(`${cap(opponent)} accepts. Cube is now at ${state.match.cube.value}.`);
      rollAndProceed();
    }

    function declineDouble() {
      if (state.phase !== 'double-offered') throw new Error('No double to decline.');
      const doubler = state.match.pendingDouble.by;
      const opponent = Rules.otherPlayer(doubler);
      log(`${cap(opponent)} declines the double.`);
      finishGameFromDecline(doubler);
    }

    function rollAndProceed() {
      const { dice, values, isDouble } = Dice.rollDice();
      state.dice = { values, isDouble };
      state.diceValues = dice;
      state.turnStartBoard = Rules.cloneBoard(state.board);
      state.turnSequences = Rules.generateTurns(state.board, state.currentPlayer, dice);
      state.movesMade = [];
      state.phase = 'moving';
      log(`${cap(state.currentPlayer)} rolls ${values[0]}-${values[1]}${isDouble ? ' (double)' : ''}.`);
      if (state.turnSequences.length === 1 && state.turnSequences[0].moves.length === 0) {
        log(`${cap(state.currentPlayer)} has no legal move.`);
        notify();
        // The AI just passes; a human gets to see the board and taps
        // Continue themselves rather than having the turn vanish on them.
        if (aiOf(state.currentPlayer)) wait(endTurn, moveDelayMs);
        return;
      }
      notify();
      maybeRunAiMove();
    }

    function allowedNextMoves() {
      if (!state.turnSequences) return [];
      return Rules.nextStepOptions(state.turnSequences, state.movesMade.length);
    }

    function playMove(move) {
      if (state.phase !== 'moving') throw new Error('Not in a moving phase.');
      const options = allowedNextMoves();
      const match = options.find((m) => m.from === move.from && m.to === move.to && m.die === move.die);
      if (!match) throw new Error('That move is not legal (it would not let you use your dice correctly).');
      state.board = Rules.applyMove(state.board, state.currentPlayer, match);
      state.movesMade.push(match);
      state.turnSequences = Rules.sequencesMatchingMove(state.turnSequences, state.movesMade.length - 1, match);
      if (Rules.hasWon(state.currentPlayer, state.board)) {
        notify();
        finishGameFromBoard(state.currentPlayer);
        return;
      }
      // Wait for an explicit confirmTurn() instead of auto-ending: the human
      // gets a chance to review (and undoTurn(), if they change their mind)
      // before the turn actually passes.
      notify();
    }

    function undoTurn() {
      if (state.phase !== 'moving') throw new Error('Nothing to undo right now.');
      if (state.movesMade.length === 0) throw new Error('No moves to undo yet.');
      state.board = Rules.cloneBoard(state.turnStartBoard);
      state.movesMade = [];
      state.turnSequences = Rules.generateTurns(state.board, state.currentPlayer, state.diceValues);
      log(`${cap(state.currentPlayer)} undoes this turn's moves.`);
      notify();
    }

    function confirmTurn() {
      if (state.phase !== 'moving') throw new Error('Nothing to confirm right now.');
      if (allowedNextMoves().length !== 0) throw new Error('You still have a legal move to make with these dice.');
      endTurn();
    }

    function endTurn() {
      state.currentPlayer = Rules.otherPlayer(state.currentPlayer);
      startPreRoll();
    }

    function finishGameFromBoard(winner) {
      const multiplier = Rules.resultMultiplier(winner, state.board);
      const before = state.match.score[winner];
      const updatedMatch = Match.applyGameResultFromBoard(state.match, winner, state.board);
      const gained = updatedMatch.score[winner] - before;
      const kind = multiplier === 3 ? 'backgammon' : multiplier === 2 ? 'gammon' : 'win';
      applyMatchUpdate(updatedMatch, winner, gained, kind);
    }

    function finishGameFromDecline(winner) {
      const before = state.match.score[winner];
      const updatedMatch = Match.declineDouble(state.match);
      const gained = updatedMatch.score[winner] - before;
      applyMatchUpdate(updatedMatch, winner, gained, 'win (double declined)');
    }

    function applyMatchUpdate(updatedMatch, winner, gained, kind) {
      state.match = updatedMatch;
      state.gameOver = true;
      log(`${cap(winner)} wins the game (${kind}, +${gained}). Score: White ${state.match.score.white} - Black ${state.match.score.black}.`);
      if (state.match.matchOver) {
        state.phase = 'match-over';
        log(`${cap(state.match.winner)} wins the match!`);
      } else {
        state.phase = 'game-over';
        if (state.match.crawfordGame) {
          log('The next game is the Crawford game: no doubling allowed.');
        }
      }
      notify();
    }

    // --- AI orchestration -------------------------------------------------

    function maybeRunAiPreRoll() {
      const level = aiOf(state.currentPlayer);
      if (!level) return;
      wait(() => {
        if (state.phase !== 'pre-roll') return;
        if (Match.canDouble(state.match, state.currentPlayer) && AI.shouldOfferDouble(state.board, state.currentPlayer, level)) {
          offerDouble();
        } else {
          rollAndProceed();
        }
      }, aiDelayMs);
    }

    function maybeRunAiDoubleDecision() {
      const opponent = Rules.otherPlayer(state.match.pendingDouble.by);
      const level = aiOf(opponent);
      if (!level) return;
      wait(() => {
        if (state.phase !== 'double-offered') return;
        if (AI.shouldAcceptDouble(state.board, opponent, level)) {
          acceptDouble();
        } else {
          declineDouble();
        }
      }, aiDelayMs);
    }

    function maybeRunAiMove() {
      const level = aiOf(state.currentPlayer);
      if (!level) return;
      if (state.turnSequences.length === 1 && state.turnSequences[0].moves.length === 0) return; // already handled by rollAndProceed
      wait(() => runFullAiTurn(level), aiDelayMs);
    }

    function runFullAiTurn(level) {
      if (state.phase !== 'moving') return;
      const diceValues = state.dice.isDouble ? [state.dice.values[0], state.dice.values[0], state.dice.values[0], state.dice.values[0]] : state.dice.values;
      const chosen = AI.chooseMove(state.board, state.currentPlayer, diceValues, level);
      if (!chosen) {
        wait(endTurn, moveDelayMs);
        return;
      }
      // Replay the chosen sequence's moves one at a time for a legible log
      // and so the UI can animate each checker if it wants to.
      const player = state.currentPlayer;
      let i = 0;
      function step() {
        if (state.phase !== 'moving' || state.currentPlayer !== player) return;
        if (i >= chosen.moves.length) {
          state.board = chosen.board;
          state.movesMade = chosen.moves;
          state.turnSequences = [chosen];
          notify();
          if (Rules.hasWon(player, state.board)) {
            finishGameFromBoard(player);
          } else {
            wait(endTurn, moveDelayMs);
          }
          return;
        }
        const mv = chosen.moves[i];
        state.board = Rules.applyMove(state.board, player, mv);
        state.movesMade = state.movesMade.concat(mv);
        i += 1;
        notify();
        wait(step, moveDelayMs);
      }
      step();
    }

    // --- public setup -------------------------------------------------

    function newMatch(opts = {}) {
      const length = opts.matchLength ?? matchLength;
      const level = opts.aiLevel ?? aiLevel;
      const human = opts.humanColor ?? humanColor;
      state = {
        humanPlayer: human,
        aiPlayer: Rules.otherPlayer(human),
        aiLevel: level,
        match: Match.createMatch(length, human),
        board: null,
        currentPlayer: null,
        dice: null,
        turnSequences: null,
        movesMade: [],
        phase: 'setup',
        gameOver: false,
        log: [],
      };
      startNewGame();
    }

    return {
      subscribe,
      newMatch,
      rollDice,
      offerDouble,
      acceptDouble,
      declineDouble,
      playMove,
      undoTurn,
      confirmTurn,
      startNewGame,
      allowedNextMoves,
      getState: () => state,
    };
  }

  const api = { createGame };

  if (isNode) {
    module.exports = api;
  } else {
    global.Backgammon = global.Backgammon || {};
    global.Backgammon.Game = api;
  }
})(typeof window !== 'undefined' ? window : typeof global !== 'undefined' ? global : this);
