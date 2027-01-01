// The screens around the board: home, new match, boards, settings, statistics,
// dice record, rules, results. Also sizes the board to the window.
(function (root) {
  const { Rules: R, Match, Store, Sound, Play, Dice, Art, Painter, Engine, Trophies: T, Review, Odds, Picker, Luck } = root.BG;
  const { $, esc, plural, pct, wait, KIND } = root.BG.util, Cups = root.BG.CupUI, Friend = root.BG.Friend;
  const S = Store.settings, app = $('app'), sheet = $('sheet');

  const PATHS = {
    menu: 'M4 7h16M4 12h16M4 17h16', hint: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.7 10.7c.7.6 1.2 1.4 1.2 2.3h5c0-.9.5-1.7 1.2-2.3A6 6 0 0 0 12 3Z',
    x: 'M6 6l12 12M18 6 6 18', learn: 'M12 6.5C10 5 7 4.5 3.5 4.7v13.6C7 18 10 18.6 12 20c2-1.4 5-2 8.500-1.7V4.700C17 4.500 14 5 12 6.500Zm0 0V20', boards: 'M4 4h16v16H4zM12 4v16M6 5l1.500 8L9 5M15 5l1.500 8L18 5',
    stats: 'M5 20V11M12 20V4M19 20v-6', gear: 'M4 8h9M17 8h3M4 16h3M11 16h9M15 8m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0M9 16m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
    cup: 'M8 4h8v5a4 4 0 0 1-8 0zM8 5H4.500v1.500A3.500 3.500 0 0 0 8 10M16 5h3.500v1.500A3.500 3.500 0 0 1 16 10M12 13v4M8.500 20h7M10 17h4', lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3',
    full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', die: 'M5 5h14v14H5zM9 9h.01M15 15h.01M12 12h.01',
  };
  const icon = (n) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[n]}"/></svg>`;
  const EMBLEM = { bibi: 'chick', rosa: 'hare', otto: 'bee', mei: 'tortoise', felix: 'cat', zara: 'hawk', idris: 'fox', vera: 'owl', caspian: 'lion' };
  // A medal painted into every <canvas data-medal="kind" data-tier data-px>.
  const medal = (kind, px, tier = 'plain', dim = false) => `<canvas data-medal="${kind}" data-tier="${tier}" data-px="${px}" ${dim ? 'data-dim="1"' : ''} style="width:${px}px;height:${px}px"></canvas>`;
  function paintMedals(box) {
    for (const c of box.querySelectorAll('canvas[data-medal]')) {
      const { medal: k, tier, px, dim } = c.dataset;
      Painter.canvas(c, 'medal', [EMBLEM[k] || k, +px, { dpr: 2, tier, dim: !!dim }]);
    }
  }
  const won = (bot) => Store.book.bots[bot] || 0;
  let known = [];
  const levels = () => known;

  const App = {
    screen: 'home', el: app, icon, medal, paintMedals,
    levels: () => known,
    sheetIs: (id) => sheet.open && !!sheet.querySelector('#' + id),
    level(k) { if (k === 'friend') return { name: Friend.name, key: k }; return levels().find((l) => l.key === k) || { name: 'Computer', key: k }; },

    // ---- size and look
    fit() {
      const W = innerWidth, H = innerHeight, wide = W > H * 1.08, xl = this.textSize();
      app.classList.toggle('wide', wide); app.classList.toggle('tall', !wide);
      const cs = getComputedStyle($('play')), pw = W - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), ph = H - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      const clamp = (a, x, b) => Math.max(a, Math.min(b, x));
      let w, h;
      const own = this.play.rev && this.play.rev.size(pw, ph); // the review lays out its own screen
      if (own) [w, h] = own;
      else if (wide) { // the board first; the side rails share what is left
        const l = clamp(104, W * 0.115, 170), r = clamp(118, W * 0.15, 210), gaps = 20;
        h = ph; w = Math.min(pw - l - r - gaps, h * 1.62); h = Math.min(h, w / 1.27);
        const spare = pw - gaps - w, rw = clamp(r, spare * 0.58, 330), lw = clamp(l, Math.min(spare * 0.42, spare - rw), 230);
        app.style.setProperty('--lw', lw + 'px'); app.style.setProperty('--rw', rw + 'px');
        app.classList.toggle('roomy', lw >= 158);
      } else {
        app.classList.remove('roomy');
        const room = ph - $('plate1').offsetHeight - $('plate0').offsetHeight - 30 - (xl ? Math.max(96, $('tools').offsetHeight) : 96);
        w = pw; h = Math.min(room, w * 1.24);
        if (h < w * 1.04) h = Math.min(room, w * 0.84);
      }
      this.play.view.resize(Math.floor(w), Math.floor(Math.max(200, h)));
      this.lift();
      clearTimeout(this.tt);
      this.tt = setTimeout(() => this.paintTable(), this.painted ? 120 : 0);
    },
    textSize() { // how far the browser enlarges text on its own; the layout makes room for it (.xl in sheets.css)
      const el = $('probe'), root = document.documentElement, x = (this.ruler = this.ruler || document.createElement('canvas').getContext('2d'));
      x.font = '50px sans-serif'; // a canvas knows nothing of text zoom, so the two widths differ by exactly that
      const z = Math.max(1, Math.round((20 * el.offsetWidth) / x.measureText(el.textContent).width) / 20) || 1;
      root.style.setProperty('--tz', z); root.classList.toggle('xl', z >= 1.15);
      return z >= 1.15;
    },
    lift() { // upright, the board behind the menu keeps clear of the title
      if (this.screen !== 'home' || !app.classList.contains('tall')) return;
      if (this.play.view.solid) return this.play.view.clearOf($('title')); // the 3D board has a camera to move instead
      const b = $('stage'), w = b.offsetWidth / 2, h = b.offsetHeight / 2, m = new DOMMatrix('perspective(1300px) rotateX(48deg) rotateZ(-20deg) scale(1.3)'); // as in app.css
      const low = Math.max(...[[-w, h], [w, h]].map(([x, y]) => { const q = m.transformPoint(new DOMPoint(x, y)); return q.y / q.w; }));
      const over = b.offsetParent.getBoundingClientRect().top + b.offsetTop + h - 0.68 * h + low - $('title').getBoundingClientRect().top;
      app.style.setProperty('--lift', `${Math.max(0, Math.round(over))}px`);
    },
    paintTable() {
      this.painted = true;
      Painter.canvas($('table'), 'table', [S.board, innerWidth, innerHeight]);
    },
    look(all = true) {
      const b = Art.BOARDS.find((x) => x.key === S.board) || Art.BOARDS[0];
      if (b.key !== S.board) S.board = b.key;
      if (S.set && ![...Art.SETS, ...(Art.PRIZES || [])].some((x) => x.key === S.set)) S.set = null;
      const st = document.documentElement.style;
      for (const [k, v] of Object.entries(b.ui)) st.setProperty('--' + k, v);
      document.querySelector('meta[name=theme-color]').content = b.ui.table2;
      this.play.view.setLook({ board: b.key, set: S.set, numbers: S.numbers, homeRight: S.homeRight, view: S.view });
      if (all) this.paintTable();
    },

    // ---- home
    home() {
      Cups.left();
      this.play.stop();
      clearInterval(this.play.count); this.play.count = null; // the pip count may still be ticking
      if (this.play.rev) this.play.rev.tear();
      this.play.m = null; this.play.rev = null; this.play.practice = null;
      this.screen = 'home'; app.dataset.screen = 'home';
      try { sessionStorage.removeItem('backgammon.playing'); } catch (_) { /* fine without */ }
      this.close();
      const s = Store.loadMatch(), v = this.play.view;
      v.clearMarks(); v.clearArrows(); v.hot.classList.remove('live'); v.focusable(0, []);
      let first = '';
      if (s) {
        const who = s.mode === 'two' ? 'Two players' : this.level(s.level).name;
        first = `<button class="go first" data-go="resume">Continue<small>${esc(who)}, ${s.length ? `${s.score[s.you]}–${s.score[1 - s.you]} in a match to ${s.length}` : `game ${s.gameNo}`}</small></button>`;
      }
      const cup = Cups.homeButton(); // a tournament in progress is offered beside the friendly match, never instead of it
      if (first && cup.first) first = `<div class="duo">${first}${cup.first}</div>`; else first += cup.first;
      $('menu').innerHTML = `${first}<button class="go ${first ? '' : 'first'}" data-go="bot">Play the computer<small>From newcomer to master</small></button><div class="duo"><button class="go" data-go="cup-list">Tournaments<small>${cup.small}</small></button><button class="go" data-go="friend" id="fr-go"></button></div>
        <div class="quad five">${[['learn', 'learn', 'Learn'], ['trophies', 'cup', 'Trophies'], ['boards', 'boards', 'Boards'], ['stats', 'stats', 'Stats'], ['settings', 'gear', 'Settings']].map(([a, i, t]) => `<button data-go="${a}">${icon(i)}${t}</button>`).join('')}</div>`;
      Friend.tile();
      this.avatar(s || { mode: 'bot', level: S.last.level }); // ready before the game is
      this.lift();
      if (s) { v.clearDice(); v.show(root.BG.unpack(s.board), { glide: true }); if (s.dice) { v.setDice(s.turn, R.diceList(...s.dice)); v.useDice(s.turn, s.left); } v.setCube({ show: s.cubeOn && s.length !== 1, value: s.cube, owner: s.owner, offer: false }); } else this.demo();
    },
    // With nothing to resume, the board behind the menu plays itself, gently.
    async demo() {
      const run = ++this.play.run, v = this.play.view, on = () => run === this.play.run && this.screen === 'home';
      const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
      v.setCube({ show: true, value: 1, owner: -1, offer: false });
      try { await Engine.ready; } catch (_) { return; }
      if (!on()) return;
      v.sound = null;
      for (let g = 0; on(); g++) {
        let b = R.startBoard(), p = g % 2;
        const ctx = { length: 0, away: [0, 0], cube: 1, owner: -1, crawford: false, cubeOn: false, jacoby: false };
        v.show(b, { glide: true });
        for (let n = 0; n < 90 && on(); n++) {
          const d = [1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)];
          const t = (await Engine.call('rank', b, p, d[0], d[1], ctx, { plies: 0, keep: 1 }))[0]; if (!on()) return;
          const quick = n < 14 || still; // open on a position with some life in it
          if (quick) { for (const s of t.steps) R.applyTo(b, p, s.from, s.to); if (n === 13) v.show(b); } else {
            v.speed = 1.5;
            v.clearDice(1 - p); await v.setDice(p, R.diceList(...d).sort((x, y) => y - x), { roll: true }); if (!on()) return;
            for (const s of t.steps) { if (!on()) return; await v.move(p, s); R.applyTo(b, p, s.from, s.to); await wait(160); }
            if (!on()) return;
            v.dimDice(p); await wait(900);
            while (document.hidden && on()) await wait(500);
          }
          if (still && n === 13) { v.setDice(p, d); return; }
          if (R.wonBy(b, p)) break;
          p = 1 - p;
        }
        await wait(2500);
      }
    },
    avatar(s) {
      const put = (name, k, tier) => Painter.style(document.documentElement, name, 'medal', [EMBLEM[k] || 'star', 44, { dpr: 3, tier }]);
      if (s.levels) s.levels.forEach((k, p) => put(`--avatar${p}`, k, 'plain')); // two computer players at one table
      if (s.mode === 'bot') put('--avatar', s.level, ['plain', ...T.TIERS][won(s.level)]);
    },
    enter(m) {
      this.avatar(m.s);
      this.screen = 'play'; app.dataset.screen = 'play';
      if (!m.s.cup) Cups.left();
      try { sessionStorage.setItem('backgammon.playing', m.s.cup ? 'cup' : '1'); } catch (_) { /* fine without */ }
      this.close();
      this.play.start(m);
    },
    resume() { const s = Store.loadMatch(); if (!s) return this.home(); if (!s.side) s.side = S.last.side === 'dark' ? 'dark' : 'light'; this.enter(new Match({ saved: s })); },
    begin(o) {
      S.last = { ...S.last, ...o }; Store.set('last', S.last);
      const l = S.last, side = l.side === 'random' ? (Math.random() < 0.5 ? 'light' : 'dark') : l.side;
      const m = new Match({ mode: l.mode, level: l.mode === 'bot' ? l.level : null, length: +l.length, cubeOn: l.cube });
      m.s.side = side; this.enter(m);
    },
    nextGame() { const m = this.play.m; this.close(); if (m.s.mode === 'friend') return Friend.next(); if (m.s.result.matchOver) return m.s.cup ? Cups.board() : this.begin({}); m.newGame(); this.play.start(m); },

    tools() {
      const p = this.play, s = p.m && p.s, t = $('tools');
      if (p.rev && p.rev.bar) { t.innerHTML = p.rev.bar; t.dataset.rev = 'w'; return; } // watching a tournament match
      if (t.dataset.rev === 'w') { t.innerHTML = ''; t.dataset.rev = ''; }
      if (!t.firstChild) t.innerHTML = `<button data-go="menu" aria-haspopup="dialog">${icon('menu')}Menu</button><button data-go="hint" id="t-hint">${icon('hint')}Hint</button>`;
      const can = s && !p.busy && !p.rev && !p.auto && s.phase !== 'over' && s.phase !== 'opening' && p.human(s.phase === 'double' ? 1 - s.turn : s.turn);
      $('t-hint').disabled = !can; $('t-hint').setAttribute('aria-pressed', !!p.hinted);
    },

    // ---- sheets
    open(title, body, foot = '', big = false) {
      sheet.className = big ? 'big' : '';
      sheet.innerHTML = `<header><h2 id="sheet-title" tabindex="-1" autofocus>${esc(title)}</h2><button class="x" data-go="close" aria-label="Close">${icon('x')}</button></header><div class="body">${body}</div>${foot ? `<footer>${foot}</footer>` : ''}`;
      if (!sheet.open) sheet.showModal();
      const box = sheet.querySelector('.body');
      box.scrollTop = 0; box.onscroll = this.more; this.more();
      paintMedals(sheet);
      $('sheet-title').focus({ preventScroll: true });
    },
    more() { const box = sheet.querySelector('.body'); if (box) sheet.classList.toggle('more', box.scrollHeight - box.scrollTop - box.clientHeight > 6); }, // a fade at the foot while there is more below
    close() { if (sheet.open) sheet.close(); },

    async newMatch(mode) {
      if (mode === 'bot' && !levels().length) {
        this.open('Play the computer', `<p>${this.broken ? 'The computer player could not be loaded. Check the connection and reload the page. Two players still works.' : 'Waking the computer player…'}</p>`);
        if (this.broken) return;
        const title = $('sheet-title');
        await this.met; // the opponents are known, or the engine could not be loaded
        if (!sheet.open || !title.isConnected) return; // closed, or something else was opened meanwhile
        if (!levels().length) return this.newMatch(mode);
      }
      const l = S.last, ls = levels();
      const pick = (name, opts, cur) => `<div class="pick" role="radiogroup">${opts.map(([v, t]) => `<label><input type="radio" name="${name}" value="${v}" ${String(v) === String(cur) ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div>`;
      const foes = mode === 'bot' ? Picker.html(ls, l, medal) : '';
      this.open(mode === 'bot' ? 'Play the computer' : 'Two players', `<form id="new" data-mode="${mode}">${foes}
        <fieldset><legend>Play to</legend>${pick('length', [[1, '1'], [3, '3'], [5, '5'], [7, '7'], [11, '11'], [0, 'Unlimited']], l.length)}</fieldset>
        <fieldset><legend>${mode === 'bot' ? 'Your checkers' : 'Player 1 has'}</legend>${pick('side', [['light', 'Light'], ['dark', 'Dark'], ['random', 'Surprise me']], l.side)}</fieldset>
        <label class="sw"><div>Doubling cube<small>Raise the stakes mid-game. Leave it off while you are learning.</small></div><input type="checkbox" name="cube" id="n-cube" ${l.cube ? 'checked' : ''}></label>
        ${mode === 'bot' ? `<label class="sw"><div>Coach<small>Speaks up before you make a serious mistake.</small></div><input type="checkbox" id="n-coach" ${S.coach !== 'off' ? 'checked' : ''}></label>` : ''}</form>`,
      `${this.replaces()}<button class="btn pri fill" data-go="begin">Start</button>`, mode === 'bot');
      if (foes) { const f = $('new'), fill = () => { Picker.fill(f); this.avatar({ mode, level: new FormData(f).get('level') }); }; fill(); f.addEventListener('change', fill); }
    },
    replaces() { // starting over would end a match that is still going
      const s = Store.loadMatch();
      if (!s || (s.gameNo < 2 && s.log.length < 3)) return '';
      return `<p class="dim" style="flex:1 1 100%">This replaces your ${s.length ? `match to ${s.length}` : 'game'} against ${s.mode === 'two' ? 'a friend' : esc(this.level(s.level).name)}, at ${s.score[s.you]}–${s.score[1 - s.you]}.</p>`;
    },
    startNew() {
      const f = $('new'), d = new FormData(f);
      if ($('n-coach')) Store.set('coach', $('n-coach').checked ? (S.coach === 'off' ? 'blunders' : S.coach) : 'off');
      const foe = d.get('level');
      this.begin({ mode: f.dataset.mode, ...(foe && { level: foe, chosen: Picker.chosen(foe) }), length: +d.get('length'), side: d.get('side'), cube: $('n-cube').checked });
    },

    boards() {
      this.open('Boards', `${this.views()}<div><span class="lab">Board</span><div class="looks">${Art.BOARDS.map((b) => { const lock = b.prize && won(b.prize) < 3; return `<button data-board="${b.key}" aria-pressed="${b.key === S.board}" ${lock ? `class="lock" data-why="Win a match to 7 against ${esc(this.level(b.prize).name)}, without hints, to win this board."` : ''}><canvas></canvas>${lock ? icon('lock') : ''}${esc(b.name)}</button>`; }).join('')}</div></div>
        <div><span class="lab">Checkers</span><div class="looks sets"><button data-set="" aria-pressed="${!S.set}"><canvas></canvas>Matched</button>${Art.SETS.map((x) => `<button data-set="${x.key}" aria-pressed="${x.key === S.set}"><canvas></canvas>${esc(x.name)}</button>`).join('')}</div></div>
        ${Art.PRIZES ? `<div><span class="lab">Prizes, won from opponents</span><div class="looks sets">${Art.PRIZES.map((x) => { const lock = won(x.from) < 2; return `<button data-set="${x.key}" aria-pressed="${x.key === S.set}" ${lock ? `class="lock" data-why="Win a match to 3 or longer against ${esc(this.level(x.from).name)}, without hints, and these are yours."` : ''}><canvas></canvas>${lock ? icon('lock') : ''}${esc(x.name)}</button>`; }).join('')}</div></div>` : ''}<p id="why" class="dim" role="status"></p>`, '<button class="btn pri fill" data-go="close">Done</button>', true);
      this.paintLooks();
    },
    views() { return `<fieldset><legend>View</legend><div class="pick">${[['2d', 'Flat'], ['3d', '3D']].map(([v, n]) => `<label><input type="radio" name="s-view" data-s="view" value="${v}" ${S.view === v ? 'checked' : ''}><span>${n}</span></label>`).join('')}</div></fieldset>`; },
    viewed(solid, why) { // the board has changed over, or could not
      this.lift();
      if (why) { Store.set('view', '2d'); this.say('Showing the flat board', `${why}.`); }
      for (const i of sheet.querySelectorAll('[name=s-view]')) i.checked = i.value === (solid ? '3d' : '2d');
    },
    paintLooks() {
      for (const b of sheet.querySelectorAll('[data-board]')) { const k = b.dataset.board; Painter.canvas(b.firstChild, 'thumb', [k, S.set || Art.BOARDS.find((x) => x.key === k).set, 150, 108, { dpr: 2 }], { live: () => b.isConnected }); }
      this.paintSets();
    },
    paintSets() {
      const def = Art.BOARDS.find((x) => x.key === S.board).set;
      for (const b of sheet.querySelectorAll('[data-set]')) this.pair(b.firstChild, b.dataset.set || def);
    },
    pair(c, k) { // one light, one dark, the dark one in front
      const both = [], job = (c.pair = {}), live = () => c.pair === job && c.isConnected;
      for (const side of [0, 1]) Painter.want('checker', [k, side, 44, { dpr: 2 }], (p) => {
        both[side] = p;
        if (!both[0] || !both[1]) return;
        const x = c.getContext('2d'); c.width = 168; c.height = 104;
        x.shadowColor = '#000a'; x.shadowBlur = 8; x.shadowOffsetY = 4;
        x.drawImage(both[0], 6, 4, 88, 88); x.drawImage(both[1], 72, 8, 88, 88);
      }, { live });
    },

    settings() {
      const sw = (k, t, n = '') => `<label class="sw"><div>${t}${n ? `<small>${n}</small>` : ''}</div><input type="checkbox" id="s-${k}" data-s="${k}" ${S[k] ? 'checked' : ''}></label>`;
      const seg = (k, t, o) => `<fieldset><legend>${t}</legend><div class="pick">${o.map(([v, n]) => `<label><input type="radio" name="s-${k}" data-s="${k}" value="${v}" ${S[k] === v ? 'checked' : ''}><span>${n}</span></label>`).join('')}</div></fieldset>`;
      this.open('Settings', `${this.views()}${seg('moves', 'Moving a checker', [['choose', 'Tap, then choose'], ['onetap', 'One tap']])}
        ${seg('speed', 'Speed', [['slow', 'Slow'], ['normal', 'Normal'], ['fast', 'Fast'], ['instant', 'Instant']])}
        ${seg('coach', 'Coach', [['off', 'Off'], ['blunders', 'Big mistakes'], ['mistakes', 'All mistakes']])}
        <div class="sws">${sw('confirm', 'Confirm each turn', 'Off: the turn ends as soon as the last die is used, with no undo after that.')}
        ${sw('forced', 'Play forced moves for me')}${sw('autoRoll', 'Roll for me', 'Whenever doubling is not possible.')}
        ${sw('glow', 'Show which checkers can move')}${sw('numbers', 'Point numbers')}${sw('homeRight', 'Home board on the right')}
        ${sw('flip', 'Turn the board between players', 'For two players on one screen.')}
        ${sw('sound', 'Sound')}${'vibrate' in navigator ? sw('buzz', 'Vibration') : ''}</div>`, '<button class="btn pri fill" data-go="close">Done</button>');
    },
    setting(k, v) {
      Store.set(k, v);
      if (k === 'sound') { Sound.on = v; if (v) Sound.play('place'); }
      if (k === 'view') { // the 3D parts are fetched the first time
        const slow = setTimeout(() => this.say('Getting the 3D board', 'Only the first time takes a moment.'), 700);
        this.play.view.setView(v).then(() => clearTimeout(slow)); return;
      }
      if (k === 'numbers' || k === 'homeRight') this.look(false);
      if (k === 'speed') { this.play.view.speed = this.play.speed; }
      if (this.screen === 'play' && this.play.m && !this.play.rev && !this.play.busy) this.play.mark();
    },

    menu() {
      if (this.play.far) return Friend.menu();
      const p = this.play, s = p.s, live = s.phase !== 'over' && s.phase !== 'opening' && !p.rev;
      const canQuit = live;
      this.open('Menu', `<div class="opts">
        <button class="btn" data-go="view">${S.view === '3d' ? 'Switch to the flat board' : 'Switch to the 3D board'}</button>
        <button class="btn" data-go="dice">Dice record</button><button class="btn" data-go="boards">Boards and checkers</button><button class="btn" data-go="settings">Settings</button><button class="btn" data-go="rules">Rules</button>
        ${document.fullscreenEnabled ? `<button class="btn" data-go="full">${document.fullscreenElement ? 'Leave full screen' : 'Full screen'}</button>` : ''}
        ${live ? `<button class="btn" data-go="resign" ${canQuit ? '' : 'disabled'}>Resign this game</button>` : ''}${s.cup ? '<button class="btn" data-go="cup-giveup">Give up this match</button><button class="btn" data-go="cup">See the tournament</button>' : ''}</div>`, '<button class="btn fill" data-go="home">Save and leave</button><button class="btn pri fill" data-go="close">Back to the game</button>');
    },
    async full() {
      this.close();
      try { if (document.fullscreenElement) await document.exitFullscreen(); else { await document.documentElement.requestFullscreen(); if (screen.orientation && screen.orientation.lock) await screen.orientation.lock('landscape').catch(() => {}); } } catch (_) { /* not allowed here */ }
    },
    async resign(sure) {
      const p = this.play, s = p.s, me = sure ? this.quitter : s.mode === 'bot' ? s.you : s.phase === 'double' ? 1 - s.turn : s.turn; // whoever opened the question is the one resigning, even if the turn has passed since
      this.quitter = me;
      if (sure) { this.close(); if (s.phase === 'over' || s.phase === 'opening') return; if (s.phase === 'double' && s.turn !== me) p.m.drop(); else p.m.resign(me, this.giveUp); p.busy = false; return p.advance(); }
      let kind = 1;
      if (s.phase !== 'double' && !R.offCount(p.m.board, me)) { const o = await Engine.urgent('evaluate', p.m.board, me).catch(() => null); if (o && o[3] > 0.5) kind = 2; }
      this.giveUp = kind;
      const pts = s.jacoby && !s.length && s.cube === 1 ? 1 : kind * s.cube;
      this.open('Resign?', `<p>${esc(p.name(1 - me))} ${p.name(1 - me) === 'You' ? 'win' : 'wins'} ${plural(pts, 'point')}${kind === 2 && pts > 1 ? ', because this game is most likely a gammon' : ''}.</p>`, '<button class="btn fill" data-go="close">Keep playing</button><button class="btn pri fill" data-go="resign-yes">Resign</button>');
    },

    // ---- after a game
    headline(s) {
      const r = s.result, w = this.play.name(r.winner);
      return `${w} ${w === 'You' ? 'win' : 'wins'} ${r.matchOver ? 'the match' : r.how === 'drop' ? 'by a pass' : r.how === 'resign' ? 'by resignation' : r.kind === 1 ? 'the game' : KIND[r.kind]}`;
    },
    result() {
      const p = this.play, s = p.s, r = s.result;
      if (!r || s.phase !== 'over' || p.rev) return;
      const w = p.name(r.winner), loser = p.name(1 - r.winner), me = p.view.viewer, n = s.length;
      const how = r.how === 'drop' ? `${loser} dropped the double.` : r.how === 'resign' ? `${loser} resigned.` : r.matchOver && r.kind > 1 ? `It ended with ${KIND[r.kind]}.` : '';
      const pts = `${plural(r.points, 'point')}${r.cube > 1 && r.kind > 1 && !r.jacobyCut ? ` (${r.kind} × cube at ${r.cube})` : r.cube > 1 ? ` (cube at ${r.cube})` : ''}`;
      const side = (q) => `<li><i class="chip" style="--chip:var(--face${q})"></i><span>${esc(p.name(q))}</span>${n ? `<span class="pts" aria-hidden="true">${Array.from({ length: n }, (_, i) => `<i${i < s.score[q] ? ' class="f"' : ''}></i>`).join('')}</span>` : ''}<b>${s.score[q]}</b></li>`;
      const need = !n ? `Unlimited play, after ${plural(s.games.length, 'game')}.` : r.matchOver ? `That is the match, first to ${n}.` : `First to ${n}. ${[me, 1 - me].map((q, i) => `${p.name(q)}${i ? '' : p.name(q) === 'You' ? ' need' : ' needs'} ${n - s.score[q]}`).join(', ')}.`;
      this.open(this.headline(s), `<p>${esc(how)} ${esc(w)} ${w === 'You' ? 'take' : 'takes'} ${pts}.${r.jacobyCut ? ' Gammons count once in unlimited play until the cube has been turned.' : ''}</p>
        <div><ul class="tally">${side(me)}${side(1 - me)}</ul><p class="dim">${esc(need)}</p></div>
        <div><div id="perf" class="nums"></div><p id="perf-note"></p></div>${s.cup && r.matchOver ? `<p><b>${esc(Cups.after(s))}</b></p>` : ''}${this.another(s)}<div id="won"></div>`,
      `<button class="btn fill quiet" data-go="home">Home</button><button class="btn fill" data-go="review">Game review</button><button class="btn pri fill" data-go="next">${!r.matchOver ? 'Next game' : s.cup ? 'To the tournament' : 'Rematch'}</button>`);
      this.showAward();
      this.perf();
    },
    another(s) { // after a clear run, somebody who would make it closer
      if (s.mode !== 'bot' || s.cup || (s.length && !s.result.matchOver)) return '';
      const g = Store.stats.games, tip = Odds.suggest(Odds.form(g, Store.book, known), g, known, s.length);
      return tip ? `<div class="another">${medal(tip.to.key, 44, ['plain', ...T.TIERS][won(tip.to.key)])}<p>${esc(tip.say)}</p><button class="btn slim" data-go="another" data-level="${tip.to.key}">Play ${esc(tip.to.name)}</button></div>` : '';
    },
    perf() { // the result sheet fills in as the moves are judged
      const p = this.play, g = p.last, box = $('perf');
      if (!box || !box.isConnected || !g || !p.m || p.rev) return;
      const left = p.todo(g), r = left ? null : this.report(g), two = g.mode === 'two', me = two ? 0 : g.you, foe = p.name(1 - me);
      if (r && r.you.acc === null && r.them.acc === null) { box.innerHTML = $('perf-note').textContent = ''; return this.more(); } // every move was forced: nothing to judge
      const tile = (v, t) => `<div><b>${v}</b><span>${t}</span></div>`, acc = (x) => (x ? (x.acc === null ? '–' : x.acc.toFixed(1)) : '<i class="wait"></i>'), net = r ? r.dice : 0;
      box.innerHTML = tile(acc(r && r.you), `${two ? 'Player 1’s' : 'your'} accuracy`) + tile(acc(r && r.them), `${esc(foe)}’s accuracy`) + (two ? '' : tile(r ? `${net >= 0 ? '+' : '−'}${Math.abs(net).toFixed(1)}` : '<i class="wait"></i>', r ? (Math.abs(net) < 0.15 ? 'luck, about even' : net > 0 ? 'luck, in your favour' : 'luck, against you') : 'luck'));
      $('perf-note').className = left ? 'dim' : '';
      $('perf-note').textContent = left ? `Going over the game, ${plural(left, 'move')} to go` : two || !Review.verdict ? '' : `${Review.verdict(g, r, (q) => p.name(q))}.`;
      this.more();
    },
    report(g) { if (this.rep && this.rep.g === g) return this.rep.r; const r = Review.report(g, g.mode === 'bot' ? g.you : 0, known); this.rep = { g, r }; return r; },
    judged(g) { // every move of a finished game has been looked at
      if (g.mode !== 'bot') return;
      const rec = Store.stats.games.find((x) => x.t === g.result.at), r = this.report(g), y = r.you;
      if (!rec || rec.acc !== undefined || y.acc === null) return;
      const luck = y.luck - r.them.luck;
      Object.assign(rec, { acc: +y.acc.toFixed(1), pr: +y.pr.toFixed(2), n: y.n, luck: +luck.toFixed(3) });
      Store.saveStats();
      this.awardLate(g, { acc: y.acc, n: y.n, luck });
    },
    // ---- trophies
    award(s) { // called once, when a game against the computer ends
      s.result.award = T.finish(Store.book, T.factsOf(s, s.you, null), this.level(s.level));
      Store.saveBook();
      if (s.helped) { Store.stats.games[Store.stats.games.length - 1].help = 1; Store.saveStats(); } // hints say nothing about the player's own strength
    },
    awardLate(s, grade) { // the review has judged every move
      const more = T.reviewed(Store.book, T.factsOf(s, s.you, grade));
      Store.saveBook();
      if (!more.length || !s.result.award) return;
      s.result.award.fresh.push(...more); this.play.save();
      if (this.play.m && this.play.s.result === s.result && !this.play.rev) this.showAward(); else this.toast(more); // the result sheet lists them, also when it has yet to open
    },
    showAward() {
      const box = $('won'), s = this.play.s, a = s.result && s.result.award;
      if (!box || !a) return;
      const items = [], who = this.level(s.level), prize = a.medal && a.medal.prize && (Art.PRIZES || []).find((x) => x.from === a.medal.bot);
      if (a.medal) items.push(`<li>${medal(a.medal.bot, 64, a.medal.tier)}<div><b>${esc(who.name)}, ${a.medal.tier}</b><small>${a.medal.tier === 'bronze' ? 'You beat them in a game' : a.medal.tier === 'silver' ? 'You beat them in a match' : 'You beat them in a long match'}</small></div></li>`);
      if (prize) items.push(`<li><canvas data-pair="${prize.key}" style="width:84px;height:52px"></canvas><div><b>You won ${esc(prize.name)}</b><button class="btn slim" data-use="${prize.key}">Play with them</button></div></li>`);
      for (const x of a.fresh) items.push(`<li>${medal(x.key, 64, x.tier)}<div><b>${esc(x.name)}</b><small>${esc(x.how)}</small></div></li>`);
      const rate = s.helped && a.rating === null ? '<p class="dim">You used hints, so your rating stays as it was.</p>' : a.rating !== null && a.rating !== undefined ? `<p>Your rating is now <b>${Math.round(Store.book.rating)}</b> (${a.rating >= 0 ? '+' : '−'}${Math.abs(a.rating).toFixed(1)}).</p>` : '';
      box.innerHTML = `${items.length ? `<span class="lab">${items.length > 1 ? 'New trophies' : 'New trophy'}</span><ul class="won">${items.join('')}</ul>` : ''}${rate}`;
      paintMedals(box); box.querySelectorAll('[data-pair]').forEach((c) => this.pair(c, c.dataset.pair));
      this.more();
      if (items.length && s.result.cheer !== items.length) { s.result.cheer = items.length; setTimeout(() => Sound.play('win', 0.6), 700); }
    },
    earn(what, n) { // lessons finished, dice checked
      const fresh = T.note(Store.book, what, n);
      Store.saveBook();
      if (fresh.length) this.toast(fresh);
    },
    toast(list) {
      this.pop(list.map((x) => `${medal(x.key, 48, x.tier)}<div><b>${esc(x.name)}</b><small>${esc(x.how)}</small></div>`).join(''));
      paintMedals($('toast')); Sound.play('win', 0.6);
    },
    say(title, text) { this.pop(`<div style="margin-left:8px"><b>${esc(title)}</b><small>${esc(text)}</small></div>`); },
    pop(html) {
      const t = $('toast');
      t.innerHTML = html;
      (sheet.open ? sheet : document.body).append(t);
      t.hidden = false;
      clearTimeout(this.toastT); this.toastT = setTimeout(() => { t.hidden = true; document.body.append(t); }, 5000);
    },
    trophies() {
      const b = Store.book, ls = levels(), groups = [...new Set(T.LIST.map((a) => a.group))];
      const next = ['Win a game', 'Win a match to 3 or longer', 'Win a match to 7 or longer', 'Beaten in full'];
      const h = b.history, lo = Math.min(...h, 1500), hi = Math.max(...h, 1500), pts = h.slice(-60).map((v, i, a) => `${(i / Math.max(1, a.length - 1)) * 100},${30 - ((v - lo) / Math.max(20, hi - lo)) * 28}`).join(' ');
      this.open('Trophies', `<div class="nums"><div><b>${Math.round(b.rating)}</b><span>rating${b.rated ? '' : ', everyone starts here'}</span></div><div><b>${Object.values(b.bots).reduce((t, x) => t + x, 0)}<small> / ${ls.length * 3 || 27}</small></b><span>opponent medals</span></div><div><b>${Object.keys(b.got).length}<small> / ${T.LIST.length}</small></b><span>achievements</span></div>${h.length > 2 ? `<div><svg class="spark" viewBox="0 0 100 32" preserveAspectRatio="none" role="img" aria-label="Rating over time"><polyline points="${pts}"/></svg><span>rating so far</span></div>` : ''}</div>
        ${Cups.shelf()}
        <div><span class="lab">Opponents</span><div class="case foe">${ls.map((x) => `<div>${medal(x.key, 84, ['plain', ...T.TIERS][won(x.key)], !won(x.key))}<b>${esc(x.name)}</b><small>${next[won(x.key)]}</small></div>`).join('')}</div><p class="dim" style="margin-top:10px">Win silver and their checkers are yours to play with. Silver, gold and your rating only count matches played without hints.</p></div>
        ${groups.map((g) => `<div><span class="lab">${esc(g)}</span><div class="case">${T.LIST.filter((a) => a.group === g).map((a) => { const q = T.progress(b, a); return `<div>${medal(a.key, 72, q.tier || 'plain', !q.tier)}<b>${esc(a.name)}</b><small>${esc(q.how)}</small>${q.text ? `<i class="bar" role="img" aria-label="${q.text}"><i style="width:${Math.round(q.frac * 100)}%"></i></i><small>${q.text}</small>` : ''}</div>`; }).join('')}</div></div>`).join('')}`, '<button class="btn pri fill" data-go="close">Done</button>', true);
      Cups.paint(sheet);
    },
    stats() {
      const g = Store.stats.games, d = Store.stats.dice, n = g.length;
      if (!n) return this.open('Stats', '<p>Finish a game against the computer and your results appear here: wins by opponent, how accurately you play, how lucky you have been, your recent games to review, and a record of every die rolled.</p>' + this.recent(), '<button class="btn pri fill" data-go="bot">Play a game</button>');
      const won = g.filter((x) => x.won).length, rated = g.filter((x) => x.acc !== undefined), last = rated.slice(-20), avg = (a) => a.reduce((t, x) => t + x.acc * x.n, 0) / Math.max(1, a.reduce((t, x) => t + x.n, 0));
      const low = Math.min(70, Math.floor(Math.min(...last.map((x) => x.acc), 100) / 10) * 10 - 10);
      const rows = levels().map((l) => { const a = g.filter((x) => x.lvl === l.key); return a.length ? `<tr><td>${esc(l.name)}</td><td class="r">${a.length}</td><td class="r">${pct(a.filter((x) => x.won).length / a.length)}</td></tr>` : ''; }).join('');
      this.open('Stats', `<div class="nums"><div><b>${n}</b><span>${n === 1 ? 'game' : 'games'}</span></div><div><b>${pct(won / n)}</b><span>won</span></div>${last.length ? `<div><b>${avg(last).toFixed(1)}</b><span>accuracy${last.length > 1 ? `, last ${last.length} games` : ''}</span></div>` : ''}<div><b>${Math.round(Store.book.rating)}</b><span>rating</span></div></div>
        ${Luck.panel(Store.stats, Store.games())}
        ${this.recent()}
        ${last.length > 2 ? `<div><span class="lab">Accuracy, game by game</span><div class="accs" role="img" aria-label="Accuracy in the last ${last.length} games, oldest first: ${last.map((x) => x.acc.toFixed(0)).join(', ')}">${last.map((x) => `<i title="${x.acc.toFixed(1)}" style="height:${Math.max(4, ((x.acc - low) / (100 - low)) * 100)}%"></i>`).join('')}</div><p class="dim" style="margin-top:6px">Oldest to newest, on a scale from ${low} to 100.</p></div>` : ''}
        <div><span class="lab">By opponent</span><table><tr><th>Opponent</th><th class="r">Games</th><th class="r">Won</th></tr>${rows}</table></div>
        <details><summary>How often each number came up</summary>${this.faces(d)}</details>`, '<button class="btn" data-go="clear-stats">Clear</button><button class="btn pri fill" data-go="close">Done</button>');
    },
    recent() { // the games still kept whole
      const all = Store.games().reverse();
      if (!all.length) return '';
      return `<div><span class="lab">Recent games</span><div class="recent">${all.map((s) => {
        const r = s.result, two = s.mode === 'two', w = two ? `Player ${r.winner + 1} won` : r.winner === s.you ? 'Won' : 'Lost', x = Store.stats.games.find((y) => y.t === r.at);
        return `<button data-go="review-game" data-at="${r.at}">${two ? '' : medal(s.level, 36, 'plain')}<span><b>${w}${two ? '' : ` against ${esc(this.level(s.level).name)}`}, ${plural(r.points, 'point')}</b><small>${new Date(r.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}${s.length ? `, match to ${s.length}` : ''}${x && x.acc !== undefined ? `, accuracy ${x.acc.toFixed(1)}` : ''}</small></span><em>Review</em></button>`;
      }).join('')}</div></div>`;
    },
    faces(d, a = 'You', b = 'Computer', more = '') { // the share of each number, side by side
      const tot = (x) => x.reduce((t, v) => t + v, 0), y = tot(d.you), t = tot(d.them), p1 = (x, n) => (n ? ((100 * x) / n).toFixed(1) + '%' : '–');
      return `<table><tr><th></th><th class="r">${esc(a)}</th><th class="r">${esc(b)}</th></tr>${[1, 2, 3, 4, 5, 6].map((f) => `<tr><td>Rolled a ${f}</td><td class="r">${p1(d.you[f - 1], y)}</td><td class="r">${p1(d.them[f - 1], t)}</td></tr>`).join('')}${more}</table><p class="dim" style="margin-top:8px">Over many games every number settles at 16.7%.</p>`;
    },
    diceTable(d, a, b) {
      const sum = (x) => x.reduce((q, v, i) => q + v * (i + 1), 0), row = (n, f) => `<tr><td>${n}</td><td class="r">${f('you')}</td><td class="r">${f('them')}</td></tr>`, n = (w) => d[w + 'Rolls'];
      return `<div><span class="lab">Dice so far</span>${this.faces(d, a, b, row('Doubles', (w) => (n(w) ? `${d[w + 'Doubles']} of ${n(w)}` : '–')) + row('Average die', (w) => (n(w) ? (sum(d[w]) / (2 * n(w))).toFixed(2) : '–')) + row('Rolls', n))}</div>`;
    },
    dice() {
      if (this.play.far) return Friend.dice();
      const p = this.play, s = p.s, done = s.phase === 'over', d = { you: [0, 0, 0, 0, 0, 0], them: [0, 0, 0, 0, 0, 0], youRolls: 0, themRolls: 0, youDoubles: 0, themDoubles: 0 };
      for (const [q, a, b] of s.rolls) { const w = q === p.view.viewer ? 'you' : 'them'; d[w][a - 1]++; d[w][b - 1]++; d[w + 'Rolls']++; if (a === b) d[w + 'Doubles']++; }
      this.open('Dice record', `<p>All the rolls of this game were fixed before the first one was thrown. This fingerprint seals them:</p><p class="code">${s.print}</p>
        ${done ? `<p>The game is over, so here is the secret behind it:</p><p class="code">${s.secret}</p><div id="proof"><button class="btn" data-go="verify">Check every roll</button></div><p class="dim">Or check it yourself with any SHA-256 tool: hash the secret and you get the fingerprint. Hash the secret followed by “:0”, “:1”, “:2” and so on for each roll in turn. Take the bytes in order, skip any above 251, and the first two, divided by 6, leave remainders one less than the dice.</p>` : '<p class="dim">When the game ends you get the secret that produced it and can check every roll. The computer opponent is only ever told the position and the current roll.</p>'}
        ${this.diceTable(d, p.name(p.view.viewer), p.name(1 - p.view.viewer))}`, '<button class="btn pri fill" data-go="close">Done</button>');
    },
    verify() {
      const s = this.play.s, sealed = Dice.fingerprint(s.secret) === s.print, seen = [];
      for (const e of s.log) if (e.t === 'open') seen.push(...e.tries); else if (e.t === 'move' && e !== s.log.find((x) => x.t === 'move')) seen.push(e.d);
      const ok = sealed && seen.every((r, i) => { const q = Dice.roll(s.secret, i); return q[0] === r[0] && q[1] === r[1]; });
      $('proof').innerHTML = `<p class="${ok ? 'good' : 'bad'}"><b>${ok ? `The secret matches its fingerprint, and all ${seen.length} rolls follow from it.` : 'Something does not match.'}</b></p>`;
      if (ok && !s.result.checked) { s.result.checked = 1; this.play.save(); this.earn('checked'); }
    },
    rules() {
      const h = (t, x) => `<div><span class="lab" style="margin-bottom:3px">${t}</span><p>${x}</p></div>`;
      this.open('Rules', [
        ['The aim', 'Bring all fifteen of your checkers into your home board, points 1 to 6, then take them off. First to take off all fifteen wins. The big number beside your name is your pip count: how many steps you still have to go. It starts at 167.'],
        ['Moving', 'Each die moves one checker that many points toward home. One checker may use both. You may land on an empty point, on your own checkers, or on a single opposing checker, but never where the opponent has two or more. Doubles are played four times.'],
        ['You must play both dice if you can', 'If only one can be played, it has to be the higher one when there is a choice. The game only offers moves that respect this.'],
        ['Hitting', 'Landing on a single opposing checker sends it to the bar. It must come back in on your side of the board before its owner can move anything else. If no roll could bring it in, its owner does not roll and the turn passes.'],
        ['Taking off', 'Once all your checkers are home, a die takes off a checker from that point. If the die is higher than your highest point, it takes one from the highest.'],
        ['Points', 'A win is worth 1 point, a gammon 2 (the loser has taken nothing off), and a backgammon 3 (and still has a checker on the bar or in the winner’s home). Multiply by the cube.'],
        ['The doubling cube', 'Before rolling, you may offer to double the stakes. The opponent takes, and then owns the cube, or drops and loses the current stake. Only the owner may double again.'],
        ['Matches', 'When someone first gets to one point from winning, the next game is played without doubling: the Crawford game. After that the cube is back. In unlimited play, gammons count double only once the cube has been turned.'],
      ].map((x) => h(...x)).join(''), '<button class="btn pri fill" data-go="close">Done</button>');
    },

    go(a, b) {
      const p = this.play;
      Sound.wake();
      const f = {
        close: () => this.close(), resume: () => this.resume(), bot: () => this.newMatch('bot'), two: () => this.newMatch('two'), begin: () => this.startNew(),
        learn: () => root.BG.Learn.list(this), boards: () => this.boards(), stats: () => this.stats(), trophies: () => this.trophies(), settings: () => this.settings(), menu: () => (root.BG.Learn.active ? root.BG.Learn.exit() : this.menu()), hint: () => p.hint(),
        dice: () => this.dice(), verify: () => this.verify(), rules: () => this.rules(), full: () => this.full(), view: () => { this.close(); this.setting('view', S.view === '3d' ? '2d' : '3d'); }, resign: () => this.resign(), 'resign-yes': () => this.resign(true),
        home: () => this.home(), next: () => this.nextGame(), another: () => this.begin({ level: b.dataset.level, chosen: b.dataset.level }), review: () => { const m = p.m; p.review(p.last, () => { this.enter(m); }); },
        'review-game': () => { const g = Store.games().find((x) => x.result.at === +b.dataset.at); if (g) p.review(g, () => { this.home(); this.stats(); }); },
        rev: () => p.rev && p.rev.action(b.dataset.a),
        'clear-stats': () => { if (b.dataset.sure) { Store.clearStats(); this.stats(); } else { b.dataset.sure = 1; b.textContent = 'Really clear?'; } },
      }[a];
      if (f) f(); else if (a.startsWith('friend')) Friend.go(a, b); else Cups.go(a, b);
    },

    init() {
      Sound.on = S.sound;
      this.play = new Play(this);
      this.play.view.onView = (solid, why) => this.viewed(solid, why);
      Cups.init(); Friend.init();
      const mode = () => { const wide = innerWidth > innerHeight * 1.08; app.classList.toggle('wide', wide); app.classList.toggle('tall', !wide); };
      mode();
      this.tools();
      this.look(false);
      const plates = '<i class="chip"></i><div class="who">You<small></small></div><div class="pip"><b>167</b><span>pips</span></div><div class="score"><b>0</b></div>';
      for (const id of ['plate0', 'plate1']) if (!$(id).innerHTML) $(id).innerHTML = plates;
      this.fit();
      let back = ''; // a refresh in the middle of a game goes straight back to it
      try { back = sessionStorage.getItem('backgammon.playing') || ''; } catch (_) { /* start at home */ }
      if (back === '1' && Store.loadMatch()) this.resume(); else if (back === 'friend' && Friend.resume()) { /* back at the online match */ } else if (!(back === 'cup' || back === 'table') || !Cups.resume(back)) this.home();
      Store.onSync = () => { Friend.synced(); if (this.screen === 'home' && !sheet.open && !(root.BG.Learn && root.BG.Learn.active)) { this.look(); this.home(); } };
      const sized = new ResizeObserver(() => this.fit()); sized.observe(app); sized.observe($('probe'));
      document.fonts && document.fonts.ready.then(() => this.fit());
      document.addEventListener('click', (e) => {
        const b = e.target.closest('[data-go]'); if (b) return this.go(b.dataset.go, b);
        const no = e.target.closest('.lock'); if (no) { $('why').textContent = no.dataset.why; $('why').scrollIntoView({ block: 'nearest' }); return; }
        const bd = e.target.closest('[data-board]'), st = e.target.closest('[data-set]');
        if (bd) { Store.set('board', bd.dataset.board); Sound.play('tick'); this.look(); sheet.querySelectorAll('[data-board]').forEach((x) => x.setAttribute('aria-pressed', x === bd)); this.paintSets(); }
        if (st) { Store.set('set', st.dataset.set || null); Sound.play('place'); this.look(false); sheet.querySelectorAll('[data-set]').forEach((x) => x.setAttribute('aria-pressed', x === st)); this.paintLooks(); }
        const use = e.target.closest('[data-use]'); if (use) { Store.set('set', use.dataset.use); this.look(false); use.textContent = 'On the board'; use.disabled = true; Sound.play('place'); }
        if (e.target === sheet) this.close();
      });
      sheet.addEventListener('change', (e) => { const x = e.target; if (x.dataset.s) this.setting(x.dataset.s, x.type === 'checkbox' ? x.checked : x.value); });
      sheet.addEventListener('submit', (e) => e.preventDefault());
      sheet.addEventListener('toggle', () => this.more(), true); // a folded part was opened
      addEventListener('keydown', (e) => { if (this.screen === 'play' && !sheet.open && !(root.BG.Learn && root.BG.Learn.active)) this.play.key(e); });
      addEventListener('pagehide', () => { if (this.screen === 'play') this.play.save(); });
      document.addEventListener('visibilitychange', () => { if (document.hidden && this.screen === 'play') this.play.save(); });
      this.met = Engine.ready.then(() => Engine.call('LEVELS')).then((l) => {
        known = l;
        if (!l.some((x) => x.key === S.last.level)) S.last.level = l[1].key;
        if (this.screen === 'home' && !sheet.open) this.home(); else if (this.play.m) this.play.refresh();
        for (const g of Store.games().slice(-3)) if (this.play.todo(g)) this.play.studyRest(g); // the page was closed before these were judged
      }).catch(() => { this.broken = true; });
    },
  };
  root.BG.App = App;
  App.init();
})(self);
