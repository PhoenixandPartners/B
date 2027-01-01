// Watching a tournament match on the real board: a finished one from its record,
// or one still going on, turn by turn as it is played. Stands in for a review
// (play.rev) so that the board belongs to nobody while it runs.
(function (root) {
  const { Cup: C, Rules: R, Match, unpack } = root.BG;
  const { $, esc, plural } = root.BG.util;
  const SPEEDS = [['Normal', 1], ['Fast', 0.5], ['Very fast', 0.16]];
  const I = { prev: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7', pause: 'M8.500 5v14M15.500 5v14', play: 'M8 5l11 7-11 7z', end: 'M6 5l8 7-8 7zM18 5v14' };
  const icon = (n) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${I[n]}" ${n === 'play' || n === 'end' ? 'fill="currentColor"' : ''}/></svg>`;

  class Watch {
    constructor(ui, mt, k, back) {
      const play = this.play = ui.app.play, v = this.view = play.view;
      Object.assign(this, { ui, mt, back, tok: 0, rep: true, speed: ui.speed || 0, on: false, i: 0, k, kept: play.m });
      this.bar = `<button data-go="cup-dice">${root.BG.App.icon('die')}Dice</button><button data-go="cup-unwatch">${root.BG.App.icon('x')}Leave</button>`;
      play.run++; Object.assign(play, { busy: false, auto: false, sel: null, hinted: null, practice: null, lastMove: null, rev: this });
      play.note(''); play.cardHtml = null;
      ui.app.screen = 'play'; ui.app.el.dataset.screen = 'play'; ui.app.el.classList.add('watching');
      v.viewer = 0; v.mover = 0; v.setSides([0, 1]); v.sound = play.noise; v.hot.classList.remove('live'); v.focusable(0, []);
      this.load(k); play.center(); ui.app.fit(); // the buttons of the player's own game go away with it
      this.toggle(true);
    }
    get names() { return C.seats(this.mt).map((i) => this.ui.name(i)); }
    get live() { return this.k === this.mt.games.length && this.mt.won === null; }
    get label() { return `Game ${this.k + 1}`; }
    get decides() { return true; } // the last game of what is being watched settles a match
    get done() { return this.mt.games.length > this.k; } // this game has a result

    record(k) { try { return C.replay(this.ui.c, this.mt, k); } catch (_) { return null; } } // null: too old, or it cannot be read
    load(k) { // one game of the match, from its first roll. False, and nothing changes, if there is no record of it
      const ui = this.ui, t = k === this.mt.games.length && this.mt.won === null ? ui.hall.table(this.mt.id) : null, q = t ? null : this.record(k), src = t ? t.m.s : q && q.m.s;
      if (!src) return false;
      this.k = k; this.i = 0; this.tok++; this.counted = false; this.rush = false;
      ui.hall.watched = t ? this.mt.id : null;
      const at = C.seats(this.mt), score = [0, 0];
      for (const g of this.mt.games.slice(0, k)) { const w = at.indexOf(g.w); score[w] = Math.min(this.mt.n, score[w] + g.pts); }
      this.log = src.log; this.crawford = src.crawford;
      const m = this.play.m = new Match( // its own copy: nothing done here may reach the game itself
        { saved: { ...src, log: src.log.slice(), rolls: src.rolls.slice(), score, levels: at.map((i) => ui.c.players[i].k), mode: 'two' } });
      ui.app.avatar(m.s);
      this.start();
      return true;
    }
    start() { // the board as it stands after i entries of the record
      const v = this.view, at = this.state(this.i);
      v.speed = this.pace; v.clearMarks(); v.clearArrows(); v.clearDice();
      this.board = at.board; v.show(at.board, { glide: true });
      v.setCube({ show: this.mt.n !== 1 && !this.crawford, value: at.cube, owner: at.owner, offer: at.offer });
      const e = this.log[this.i - 1];
      if (e && e.t === 'move') { v.setDice(e.p, R.diceList(...e.d).sort((a, b) => b - a)); v.dimDice(e.p); v.trail(e.p, e.steps); }
      this.play.plates(true); this.say();
    }
    state(n) {
      let board = R.startBoard(), cube = 1, owner = -1, offer = false;
      for (const e of this.log.slice(0, n)) { if (e.t === 'move') board = unpack(e.e); else if (e.t === 'double') { cube = e.v; owner = -1; offer = true; } else if (e.t === 'take') { owner = e.p; offer = false; } else if (e.t === 'drop') { cube /= 2; offer = false; } }
      return { board, cube, owner, offer };
    }
    get pace() { return matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : SPEEDS[this.speed][1]; }
    rest(ms) { return new Promise((ok) => setTimeout(ok, ms * SPEEDS[this.speed][1])); }
    draw() { if (!this.log) return; this.tok++; this.start(); if (this.on) this.run(); } // the window changed size

    // ---- playing it
    async run() {
      const tok = ++this.tok, live = () => tok === this.tok && this.play.rev === this;
      while (live() && this.on) {
        if (document.hidden) { await new Promise((ok) => setTimeout(ok, 300)); continue; }
        if (this.rush && this.i < this.log.length) { this.i = this.log.length; if (Date.now() - (this.drawn || 0) > 180) { this.drawn = Date.now(); this.start(); } }
        if (this.i < this.log.length) { await this.show(this.log[this.i], live); if (!live()) return; continue; }
        if (!this.done) { const t = this.ui.hall.table(this.mt.id); if (t && t.m.s.log === this.log) t.want = true; this.wait(true); await new Promise((ok) => setTimeout(ok, this.rush ? 20 : 50)); continue; }
        if (this.rush) { this.rush = false; this.start(); }
        this.finish();
        await this.rest(2600); if (!live()) return;
        if (!this.ahead) { this.on = false; this.say(); return; }
        if (this.onward()) return this.run();
        this.on = false; this.say(); return;
      }
    }
    onward() { for (let k = this.k + 1; k < this.mt.games.length || (k === this.mt.games.length && this.mt.won === null); k++) if (this.load(k)) return true; return false; } // past any game that cannot be shown
    get ahead() { return this.k + 1 < this.mt.games.length || (this.k + 1 === this.mt.games.length && this.mt.won === null); } // is there another game to go to?
    wait(on) { const d = $('cw-dots'); if (d) d.hidden = !on; }
    async show(e, live) { // one entry of the record, with the dice and checkers moving
      const v = this.view, p = e.p, play = this.play, name = this.names[p], first = this.i === 1;
      this.wait(false); v.speed = this.pace;
      if (e.t === 'open') {
        v.clearDice(); play.note(this.crawford ? 'Crawford game: no doubling' : this.label); await this.rest(900); if (!live()) return; play.note('');
        for (const [a, b] of e.tries) { await Promise.all([v.setDice(0, [a], { roll: true }), v.setDice(1, [b], { roll: true })]); if (!live()) return; await this.rest(a === b ? 700 : 500); if (!live()) return; }
      } else if (e.t === 'move') {
        const dice = R.diceList(...e.d).sort((a, b) => b - a);
        v.clearMarks(); v.clearDice(1 - p); await v.setDice(p, dice, { roll: !first }); if (!live()) return;
        this.i++; this.turn(p); this.say(); await this.rest(e.steps.length ? 260 : 900); if (!live()) return;
        const left = dice.slice();
        for (const s of e.steps) { await v.move(p, s); if (!live()) return; left.splice(left.indexOf(s.die), 1); v.useDice(p, left); this.board = v.board; play.plates(); this.turn(p); await this.rest(110); if (!live()) return; }
        v.dimDice(p); this.board = unpack(e.e); await this.rest(700);
        return;
      } else if (e.t === 'double') { v.clearDice(); v.setCube({ value: e.v, owner: -1, offer: true }); play.noise('cube'); play.note(`${name} doubles to ${e.v}`); await this.rest(1300); if (live()) play.note(''); } else if (e.t === 'take') {
        const at = this.state(this.i + 1); v.setCube({ value: at.cube, owner: at.owner, offer: false }); play.noise('cube'); play.note(`${name} takes`); await this.rest(900); if (live()) play.note('');
      } else if (e.t === 'drop') { v.setCube({ ...this.state(this.i + 1), offer: false }); play.note(`${name} drops`); await this.rest(1000); if (live()) play.note(''); } else if (e.t === 'skip') { v.clearDice(1 - p); v.clearMarks(); play.note(`${name} can’t move, whatever the roll`); await this.rest(1200); if (live()) play.note(''); }
      if (!live()) return;
      this.i++; this.say();
    }
    turn(p) { for (const q of [0, 1]) $(q ? 'plate1' : 'plate0').classList.toggle('on', q === p); }
    finish() { // the score goes up
      const g = this.mt.games[this.k], w = C.seats(this.mt).indexOf(g.w), s = this.play.m.s;
      if (!this.counted) { this.counted = true; s.score[w] = Math.min(this.mt.n, s.score[w] + g.pts); }
      this.turn(-1); this.play.plates(); this.say();
      if (this.speed < 2) this.play.noise('tick');
    }

    // ---- what the card says
    say() {
      if (this.play.rev !== this) return;
      const over = this.i >= this.log.length && this.done, g = over && this.mt.games[this.k], last = this.log[this.i - 1], who = (p) => esc(this.names[p]), last2 = over && !this.ahead;
      const text = g ? `<p><b>${esc(this.ui.name(g.w))} ${g.w === 0 ? 'win' : 'wins'} ${last2 && this.decides ? 'the match' : plural(g.pts, 'point')}</b><br><span class="dim">${esc(this.ui.how(g))}</span></p>`
        : last && last.t === 'move' ? `<p><span class="dim">${who(last.p)} rolled ${last.d.join('-')}</span><br><b>${esc(R.notation(last.steps))}</b></p>` : '<p class="dim">The dice decide who starts.</p>';
      const b = (a, i, label, off) => `<button class="btn slim" data-go="cup-w" data-a="${a}" aria-label="${label}" ${off ? 'disabled' : ''}>${icon(i)}</button>`;
      this.play.card(`<div class="cw"><div class="cw-t"><b>${this.label}</b>${this.live ? '<span class="cu-tv">Live</span>' : ''}<span class="dots" id="cw-dots" hidden><i></i><i></i><i></i></span></div><div class="cw-s" aria-live="off">${text}</div>
        <div class="cw-b">${b('prev', 'prev', 'One turn back', this.i < 2 && !this.k)}<button class="btn slim pri" data-go="cup-w" data-a="${last2 ? 'again' : 'play'}" aria-label="${last2 ? 'Watch this game again' : this.on ? 'Pause' : 'Play'}">${last2 ? 'Again' : icon(this.on ? 'pause' : 'play')}</button>${b('next', 'next', 'One turn on', last2)}</div>
        <div class="cw-b two"><button class="btn slim" data-go="cup-w" data-a="speed" aria-label="Speed: ${SPEEDS[this.speed][0]}">${SPEEDS[this.speed][0]}</button><button class="btn slim" data-go="cup-w" data-a="skip" aria-label="Skip to the end of this game" ${last2 ? 'disabled' : ''}>Skip</button></div></div>`);
      $('match').innerHTML = `<button class="cu-tag" data-go="cup-unwatch"><b>${esc(this.ui.kind(this.mt))}</b>${this.ui.stake(this.mt)}</button>`;
    }
    action(a) {
      if (a === 'play') return this.toggle(!this.on);
      if (a === 'again') { this.load(this.k); return this.toggle(true); }
      if (a === 'speed') { this.speed = this.ui.speed = (this.speed + 1) % SPEEDS.length; this.view.speed = this.pace; this.say(); return; }
      this.tok++; this.play.note('');
      if (a === 'prev') {
        const first = this.i < 2 && this.k > 0;
        let i = this.i - 1; while (i > 1 && this.log[i - 1].t !== 'move') i--;
        this.on = false;
        const back = first && this.load(this.k - 1); // a very old game may have kept only its result
        if (!back) this.load(this.k);
        this.i = back ? this.log.length : Math.max(0, Math.min(i, this.log.length));
        return this.start();
      }
      if (a === 'next') { // one turn, moving, then wait
        this.on = false; this.start();
        const tok = this.tok, live = () => tok === this.tok && this.play.rev === this;
        if (this.i < this.log.length) { this.show(this.log[this.i], live).then(() => { if (live()) this.say(); }); return; }
        if (this.done) { if (!this.counted) return this.finish(); if (this.ahead) this.onward(); return; }
        const t = this.ui.hall.table(this.mt.id); if (t) t.want = true;
        this.wait(true); return void this.soon(live);
      }
      if (a === 'skip') { // to the end of this game: a live one is played out at full speed, not cut short
        this.rush = !this.done; this.on = true; this.i = this.log.length; this.start(); this.run();
      }
    }
    async soon(live) { // paused at the newest move: show the next one when it has been played
      const from = this.i;
      while (live() && this.log.length <= from && !this.done) await new Promise((ok) => setTimeout(ok, 50));
      if (live() && this.log.length > from) await this.show(this.log[from], live);
      if (live()) this.say();
    }
    toggle(on) { this.on = on; this.tok++; this.start(); if (on) this.run(); }
    key(k) {
      if (k === ' ') this.toggle(!this.on); else if (k === 'arrowright') this.action('next'); else if (k === 'arrowleft') this.action('prev'); else if (k === 'escape') this.exit(); else return false;
      return true;
    }
    size() { return null; } filled() {} tear() { this.stop(); } // what the page asks of whatever holds the board
    dice() { const s = this.play.m.s, t = this.live && this.ui.hall.table(this.mt.id); if (t) Object.assign(s, { phase: t.m.s.phase === 'over' ? 'roll' : t.m.s.phase, rolls: t.m.s.rolls }); this.ui.app.dice(); }
    stop() { // the board is wanted for something else
      const p = this.play, v = this.view;
      this.tok++; this.on = false; this.ui.hall.watched = null;
      if (p.rev !== this) return;
      p.rev = null; p.m = this.kept; p.cardHtml = null; p.card(''); p.note('');
      v.clearMarks(); v.clearArrows(); v.clearDice(); $('match').innerHTML = '';
      this.ui.app.el.classList.remove('watching'); this.ui.app.tools(); this.ui.app.fit();
    }
    exit() { this.stop(); this.back(); }
  }
  root.BG.Watch = Watch;
})(self);
