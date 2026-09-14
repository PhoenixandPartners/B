(function () {
  const Rules = window.Backgammon.Rules;
  const Game = window.Backgammon.Game;

  const QUADRANTS = {
    topLeft: [12, 13, 14, 15, 16, 17],
    topRight: [18, 19, 20, 21, 22, 23],
    bottomLeft: [11, 10, 9, 8, 7, 6],
    bottomRight: [5, 4, 3, 2, 1, 0],
  };

  const el = (id) => document.getElementById(id);

  const setupScreen = el('setup-screen');
  const infoScreen = el('info-screen');
  const gameScreen = el('game-screen');

  let matchLength = 5;
  let aiLevel = 'advanced';
  let humanColor = 'white';

  function wireSegmented(groupId, onPick) {
    const group = el(groupId);
    group.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      group.querySelectorAll('button').forEach((b) => b.classList.remove('selected'));
      btn.classList.add('selected');
      onPick(btn.dataset.value);
    });
  }

  wireSegmented('match-length-group', (v) => (matchLength = Number(v)));
  wireSegmented('ai-level-group', (v) => (aiLevel = v));
  wireSegmented('color-group', (v) => (humanColor = v));

  el('btn-how-to-play').addEventListener('click', () => {
    setupScreen.hidden = true;
    infoScreen.hidden = false;
  });
  el('btn-info-back').addEventListener('click', () => {
    infoScreen.hidden = true;
    setupScreen.hidden = false;
  });

  let game = null;
  let selectedOrigin = null; // 'bar' | number | null

  el('btn-start').addEventListener('click', () => {
    setupScreen.hidden = true;
    gameScreen.hidden = false;
    startNewMatch();
  });

  // ?fast=1 shortens the AI "thinking" pauses -- useful for quickly testing
  // a full match end-to-end without waiting on the normal, friendlier pacing.
  const fastMode = new URLSearchParams(location.search).get('fast') === '1';

  function startNewMatch() {
    selectedOrigin = null;
    const delays = fastMode ? { aiDelayMs: 20, moveDelayMs: 20 } : {};
    game = Game.createGame({ matchLength, aiLevel, humanColor, ...delays });
    game.subscribe(render);
    game.newMatch({ matchLength, aiLevel, humanColor });
  }

  // ---------------- Board skeleton (built once) ----------------

  const boardEl = el('board');

  function buildPoint(idx, rowClass, positionInQuadrant) {
    const point = document.createElement('div');
    point.className = 'point ' + ((idx + 1) % 2 === 0 ? 'dark' : 'light');
    point.dataset.idx = String(idx);
    const triangle = document.createElement('div');
    triangle.className = 'triangle';
    point.appendChild(triangle);
    const number = document.createElement('div');
    number.className = 'point-number';
    number.textContent = String(idx + 1);
    point.appendChild(number);
    const checkers = document.createElement('div');
    checkers.className = 'checkers';
    point.appendChild(checkers);
    return point;
  }

  function buildQuadrant(indices) {
    const q = document.createElement('div');
    q.className = 'quadrant';
    for (const idx of indices) q.appendChild(buildPoint(idx));
    return q;
  }

  function buildBoardSkeleton() {
    boardEl.innerHTML = '';

    const topRow = document.createElement('div');
    topRow.className = 'board-row top';
    const topLeft = buildQuadrant(QUADRANTS.topLeft);
    const topBar = document.createElement('div');
    topBar.className = 'bar-cell';
    topBar.dataset.bar = 'black';
    topBar.innerHTML = '<div class="bar-checkers" data-bar-checkers="black"></div>';
    const topRight = buildQuadrant(QUADRANTS.topRight);
    const blackOff = document.createElement('div');
    blackOff.className = 'off-cell';
    blackOff.dataset.off = 'black';
    blackOff.innerHTML = '<div class="off-stack" data-off-stack="black"></div>';
    topRow.append(topLeft, topBar, topRight, blackOff);

    const bottomRow = document.createElement('div');
    bottomRow.className = 'board-row bottom';
    const bottomLeft = buildQuadrant(QUADRANTS.bottomLeft);
    const bottomBar = document.createElement('div');
    bottomBar.className = 'bar-cell';
    bottomBar.dataset.bar = 'white';
    bottomBar.innerHTML = '<div class="bar-checkers" data-bar-checkers="white"></div>';
    const bottomRight = buildQuadrant(QUADRANTS.bottomRight);
    const whiteOff = document.createElement('div');
    whiteOff.className = 'off-cell';
    whiteOff.dataset.off = 'white';
    whiteOff.innerHTML = '<div class="off-stack" data-off-stack="white"></div>';
    bottomRow.append(bottomLeft, bottomBar, bottomRight, whiteOff);

    boardEl.append(topRow, bottomRow);
  }

  buildBoardSkeleton();

  // ---------------- Rendering ----------------

  function checkerEl(color, label) {
    const c = document.createElement('div');
    c.className = 'checker ' + color;
    if (label) c.textContent = label;
    return c;
  }

  function renderPointCheckers(idx, count) {
    const point = boardEl.querySelector(`.point[data-idx="${idx}"]`);
    const container = point.querySelector('.checkers');
    container.innerHTML = '';
    if (count === 0) return;
    const color = count > 0 ? 'white' : 'black';
    const n = Math.abs(count);
    const shown = Math.min(n, 5);
    for (let i = 0; i < shown; i++) {
      const isTop = i === shown - 1 && n > 5;
      container.appendChild(checkerEl(color, isTop ? String(n) : ''));
    }
  }

  function renderBar(state) {
    const whiteBar = boardEl.querySelector('[data-bar-checkers="white"]');
    const blackBar = boardEl.querySelector('[data-bar-checkers="black"]');
    whiteBar.innerHTML = '';
    blackBar.innerHTML = '';
    for (let i = 0; i < state.board.bar.white; i++) whiteBar.appendChild(checkerEl('white'));
    for (let i = 0; i < state.board.bar.black; i++) blackBar.appendChild(checkerEl('black'));
  }

  function renderOff(state) {
    const whiteOff = boardEl.querySelector('[data-off-stack="white"]');
    const blackOff = boardEl.querySelector('[data-off-stack="black"]');
    whiteOff.innerHTML = `<div class="checker white"></div><div class="off-count">${state.board.off.white}</div>`;
    blackOff.innerHTML = `<div class="checker black"></div><div class="off-count">${state.board.off.black}</div>`;
  }

  function clearHighlights() {
    boardEl.querySelectorAll('.selectable, .selected, .legal-target').forEach((elm) => {
      elm.classList.remove('selectable', 'selected', 'legal-target');
    });
  }

  function isHumanMoving(state) {
    return state.phase === 'moving' && state.currentPlayer === state.humanPlayer;
  }

  function applyHighlights(state) {
    clearHighlights();
    if (!isHumanMoving(state)) return;
    const options = game.allowedNextMoves();
    if (selectedOrigin === null) {
      for (const mv of options) {
        if (mv.from === 'bar') {
          boardEl.querySelector(`.bar-cell[data-bar="${state.humanPlayer}"]`).classList.add('selectable');
        } else {
          boardEl.querySelector(`.point[data-idx="${mv.from}"]`).classList.add('selectable');
        }
      }
    } else {
      if (selectedOrigin === 'bar') {
        boardEl.querySelector(`.bar-cell[data-bar="${state.humanPlayer}"]`).classList.add('selected');
      } else {
        boardEl.querySelector(`.point[data-idx="${selectedOrigin}"]`).classList.add('selected');
      }
      for (const mv of options) {
        if (mv.from !== selectedOrigin) continue;
        if (mv.to === 'off') {
          boardEl.querySelector(`.off-cell[data-off="${state.humanPlayer}"]`).classList.add('legal-target');
        } else {
          boardEl.querySelector(`.point[data-idx="${mv.to}"]`).classList.add('legal-target');
        }
      }
    }
  }

  function renderDice(state) {
    const tray = el('dice-tray');
    tray.innerHTML = '';
    if (!state.dice) return;
    const values = state.dice.isDouble
      ? [state.dice.values[0], state.dice.values[0], state.dice.values[0], state.dice.values[0]]
      : state.dice.values.slice();
    const usedCounts = {};
    for (const mv of state.movesMade) usedCounts[mv.die] = (usedCounts[mv.die] || 0) + 1;
    const remaining = { ...usedCounts };
    for (const v of values) {
      const die = document.createElement('div');
      die.className = 'die';
      die.textContent = String(v);
      if (remaining[v] > 0) {
        die.classList.add('used');
        remaining[v] -= 1;
      }
      tray.appendChild(die);
    }
  }

  function renderCube(state) {
    const cube = el('cube');
    cube.textContent = String(state.match.cube.value);
    cube.classList.remove('owned-white', 'owned-black');
    if (state.match.cube.owner) cube.classList.add('owned-' + state.match.cube.owner);
  }

  function renderScores(state) {
    el('score-white').textContent = state.match.score.white;
    el('score-black').textContent = state.match.score.black;
    if (state.match.matchLength > 0) {
      el('need-white').textContent = `need ${Math.max(0, state.match.matchLength - state.match.score.white)}`;
      el('need-black').textContent = `need ${Math.max(0, state.match.matchLength - state.match.score.black)}`;
    } else {
      el('need-white').textContent = '';
      el('need-black').textContent = '';
    }
    el('crawford-badge').hidden = !state.match.crawfordGame;
    el('ai-level-badge').textContent = 'AI: ' + cap(state.aiLevel);
  }

  function cap(s) {
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function renderTurnIndicator(state) {
    const t = el('turn-indicator');
    if (state.phase === 'match-over') { t.textContent = ''; return; }
    const who = state.currentPlayer === state.humanPlayer ? 'Your turn' : `${cap(state.currentPlayer)} (AI) thinking…`;
    t.textContent = who;
  }

  function renderButtons(state) {
    const showRoll = state.phase === 'pre-roll' && state.currentPlayer === state.humanPlayer;
    const showDouble = showRoll && humanCanDouble(state);
    const showAcceptDecline = state.phase === 'double-offered' && state.match.pendingDouble && Rules.otherPlayer(state.match.pendingDouble.by) === state.humanPlayer;
    const showDone = state.phase === 'moving' && isHumanMoving(state) && state.movesMade.length > 0 && game.allowedNextMoves().length === 0;

    el('btn-roll').hidden = !showRoll;
    el('btn-double').hidden = !showDouble;
    el('btn-accept').hidden = !showAcceptDecline;
    el('btn-decline').hidden = !showAcceptDecline;
    el('btn-done').hidden = !showDone;
  }

  function humanCanDouble(state) {
    if (state.match.matchLength === 0) return state.match.cube.owner === null || state.match.cube.owner === state.humanPlayer;
    if (state.match.crawfordGame) return false;
    if (state.match.cube.value >= 64) return false;
    return state.match.cube.owner === null || state.match.cube.owner === state.humanPlayer;
  }

  function renderMessage(state) {
    const box = el('message');
    if (state.phase === 'double-offered' && state.match.pendingDouble) {
      const by = state.match.pendingDouble.by;
      box.textContent = by === state.humanPlayer
        ? `Waiting for ${cap(Rules.otherPlayer(by))} to respond to your double…`
        : `${cap(by)} offers to double to ${state.match.pendingDouble.value}. Accept or decline?`;
      return;
    }
    if (state.phase === 'pre-roll' && state.currentPlayer === state.humanPlayer) {
      box.textContent = 'Your turn: roll the dice, or double if you like your position.';
      return;
    }
    if (state.phase === 'moving' && isHumanMoving(state)) {
      const remaining = game.allowedNextMoves().length;
      box.textContent = remaining > 0 ? 'Tap a checker, then tap where to move it.' : 'No more legal moves this turn.';
      return;
    }
    box.textContent = '';
  }

  function renderLog(state) {
    const log = el('log');
    log.innerHTML = state.log.map((line) => `<div>${escapeHtml(line)}</div>`).join('');
    log.scrollTop = log.scrollHeight;
  }

  function escapeHtml(s) {
    return s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  }

  function renderOverlay(state) {
    const overlay = el('result-overlay');
    if (state.phase !== 'game-over' && state.phase !== 'match-over') {
      overlay.hidden = true;
      return;
    }
    overlay.hidden = false;
    const lastLine = state.log[state.log.length - 1] || '';
    if (state.phase === 'match-over') {
      el('result-title').textContent = `${cap(state.match.winner)} wins the match!`;
      el('result-detail').textContent = `Final score: White ${state.match.score.white} – Black ${state.match.score.black}.`;
      el('btn-next').textContent = 'New match';
    } else {
      const wonLine = [...state.log].reverse().find((l) => l.includes('wins the game'));
      el('result-title').textContent = wonLine ? wonLine.split('.')[0] + '.' : 'Game over';
      el('result-detail').textContent = `Score: White ${state.match.score.white} – Black ${state.match.score.black}.` + (state.match.crawfordGame ? ' Next game is the Crawford game (no doubling).' : '');
      el('btn-next').textContent = 'Next game';
    }
  }

  function render(state) {
    if (!state || !state.board) return;
    for (const idx of [...QUADRANTS.topLeft, ...QUADRANTS.topRight, ...QUADRANTS.bottomLeft, ...QUADRANTS.bottomRight]) {
      renderPointCheckers(idx, state.board.points[idx]);
    }
    renderBar(state);
    renderOff(state);
    applyHighlights(state);
    renderDice(state);
    renderCube(state);
    renderScores(state);
    renderTurnIndicator(state);
    renderButtons(state);
    renderMessage(state);
    renderLog(state);
    renderOverlay(state);
  }

  // ---------------- Interaction ----------------

  boardEl.addEventListener('click', (e) => {
    const state = game && game.getState();
    if (!state || !isHumanMoving(state)) return;

    const pointEl = e.target.closest('.point');
    const barEl = e.target.closest('.bar-cell');
    const offEl = e.target.closest('.off-cell');

    if (selectedOrigin !== null) {
      const options = game.allowedNextMoves().filter((m) => m.from === selectedOrigin);
      let targetMove = null;
      if (pointEl) {
        const idx = Number(pointEl.dataset.idx);
        targetMove = options.find((m) => m.to === idx);
      } else if (offEl && offEl.dataset.off === state.humanPlayer) {
        targetMove = options.find((m) => m.to === 'off');
      }
      if (targetMove) {
        // Clear the selection *before* playing the move: playMove() notifies
        // subscribers (i.e. triggers a render) synchronously, so if we reset
        // this after the call, that render would see the stale selection.
        selectedOrigin = null;
        try {
          game.playMove(targetMove);
        } catch (err) {
          console.error(err);
        }
        return;
      }
      if ((pointEl && Number(pointEl.dataset.idx) === selectedOrigin) || (barEl && selectedOrigin === 'bar')) {
        selectedOrigin = null;
        applyHighlights(state);
        return;
      }
    }

    const options = game.allowedNextMoves();
    if (barEl && barEl.dataset.bar === state.humanPlayer && options.some((m) => m.from === 'bar')) {
      selectedOrigin = 'bar';
      applyHighlights(state);
      return;
    }
    if (pointEl) {
      const idx = Number(pointEl.dataset.idx);
      if (options.some((m) => m.from === idx)) {
        selectedOrigin = idx;
        applyHighlights(state);
      }
    }
  });

  el('btn-roll').addEventListener('click', () => game.rollDice());
  el('btn-double').addEventListener('click', () => game.offerDouble());
  el('btn-accept').addEventListener('click', () => game.acceptDouble());
  el('btn-decline').addEventListener('click', () => game.declineDouble());
  el('btn-done').addEventListener('click', () => {
    // Dice remain that could theoretically still be played by rule, but if
    // the player has no legal moves left this is a no-op safety valve; the
    // engine already auto-advances the turn once no moves remain.
  });

  el('log-toggle').addEventListener('click', () => {
    const log = el('log');
    log.hidden = !log.hidden;
    el('log-toggle').textContent = log.hidden ? 'Match log ▾' : 'Match log ▴';
  });

  el('btn-next').addEventListener('click', () => {
    const state = game.getState();
    if (state.phase === 'match-over') {
      el('result-overlay').hidden = true;
      startNewMatch();
    } else {
      el('result-overlay').hidden = true;
      game.startNewGame();
    }
  });

  el('btn-quit').addEventListener('click', () => {
    el('result-overlay').hidden = true;
    gameScreen.hidden = true;
    setupScreen.hidden = false;
  });
})();
