// Runs a match on the board: whose turn it is, what the player may do now, the
// computer's turns, undo, hints, the coach, and the review afterwards.
(function (root) {
  const { Rules: R, Match, unpack, Store, Sound } = root.BG;
  const $ = (id) => document.getElementById(id);
  const S = Store.settings;
  const SPEED = { slow: 1.6, normal: 1, fast: 0.5, instant: 0 };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const KIND = { 1: 'a single game', 2: 'a gammon', 3: 'a backgammon' };
  const cost = (e) => e.toFixed(2); // in points at the current stake, as backgammon players count it
  const pct = (x) => `${Math.round(x * 100)}%`;
  const { mistake: BLUNDER, inaccuracy: MISTAKE } = root.BG.Review.LIMITS; // from these losses on: a blunder, a mistake
  const r4 = (x) => Math.round(x * 1e4) / 1e4;

  class Play {
    constructor(app) {
      this.app = app; this.run = 0; this.rev = null; this.practice = null; this.going = new Map(); this.pending = new Set(); this.queue = []; this.m = null; this.sel = null; this.busy = false; this.shown = [167, 167];
      this.view = new root.BG.Board($('board'), {
        lift: (i) => this.lift(i), tap: (i) => this.tap(i), drop: (a, b) => this.go(a, b), cancel: () => this.mark(), dice: () => this.tapDice(),
      });
      this.view.sound = this.noise = (n, v) => { Sound.play(n, v); if (S.buzz && !/shake|rattle|die/.test(n) && navigator.vibrate && this.touched) navigator.vibrate(n === 'hit' ? 18 : 7); };
      this.view.repaint = () => {
        if (this.rev && !this.practice) return this.rev.draw(false);
        if (!this.m) return;
        this.mark();
        if (this.hinted && $('card').querySelector('[data-do=hint-play]')) this.view.arrows(this.s.turn, unpack(this.s.start), this.hinted.top[this.hintAt || 0].s);
      };
      addEventListener('pointerdown', (e) => { this.touched = e.pointerType === 'touch'; Sound.wake(); }, { passive: true });
      $('c-main').onclick = () => this.main(); $('c-undo').onclick = () => this.undo(); $('c-alt').onclick = () => this.alt();
      $('card').addEventListener('click', (e) => { const b = e.target.closest('[data-do]'); if (b) this.cardAction(b.dataset.do); });
    }

    // ---- small helpers
    get s() { return this.m.s; }
    get speed() { return SPEED[S.speed] ?? 1; }
    pause(ms) { return wait(this.speed ? ms * Math.min(1.25, this.speed) : Math.min(ms, 120)); }
    human(p) { return this.s.mode === 'two' || p === this.s.you; }
    name(p) { const two = this.s.levels; if (two) return two[p] === 'you' ? 'You' : this.app.level(two[p]).name; return this.s.mode === 'two' ? `Player ${p + 1}` : p === this.s.you ? 'You' : this.app.level(this.s.level).name; }
    verb(p, you, they) { return `${this.name(p)} ${this.name(p) === 'You' ? you : they}`; }
    say(t) { $('live').textContent = t; }
    note(t) { const n = $('note'); n.hidden = !t; n.textContent = t || ''; if (t) { this.say(t); n.style.animation = 'none'; void n.offsetWidth; n.style.animation = ''; } }
    card(html) {
      const c = $('card');
      if (this.cardHtml === html && c.firstChild) return;
      this.cardHtml = html; c.innerHTML = html; c.scrollTop = 0;
      c.classList.remove('over');
      if (this.app.el.classList.contains('tall') && c.scrollHeight > c.clientHeight + 4) c.classList.add('over'); // small phones: rise over the name plate rather than squeeze the board
    }
    save() { if (this.m && !this.rev && this.s.cup) return root.BG.CupUI.keep(this.s); if (this.m && !this.rev) Store.saveMatch(this.s.phase === 'over' && this.s.result.matchOver ? null : this.s); }
    engine(fn, ...a) { return root.BG.Engine.urgent(fn, ...a); }

    // ---- life cycle
    start(m) {
      this.run++; this.m = m; this.rev = null; this.practice = null; this.sel = null; this.busy = false; this.auto = false; this.hinted = null; this.tip = ''; this.offer = 0; this.ended = 0;
      const v = this.view, s = m.s;
      if (s.phase === 'move' && !this.human(s.turn)) while (m.undo()); // left while the computer was moving: it plays the turn again from the start
      this.card('');
      v.speed = this.speed; v.sound = this.noise;
      v.viewer = this.viewerFor(s);
      v.setSides(s.side === 'dark' ? [1, 0] : [0, 1]);
      v.clearDice(); v.clearArrows(); v.clearMarks(); this.note('');
      v.show(m.board, { glide: true });
      v.setCube({ show: s.cubeOn && s.length !== 1 && !s.crawford, value: s.phase === 'double' ? s.cube * 2 : s.cube, owner: s.phase === 'double' ? -1 : s.owner, offer: s.phase === 'double' });
      if (s.dice) { v.setDice(s.turn, R.diceList(...s.dice).sort((a, b) => b - a)); v.useDice(s.turn, s.left); }
      this.shown = [0, 1].map((p) => R.pips(m.board, p));
      this.lastMove = s.log.filter((r) => r.t === 'move').pop() || null;
      this.plates(true);
      this.advance();
    }
    stop() { this.run++; this.busy = false; this.note(''); if (this.m) this.save(); }
    viewerFor(s) { return s.mode === 'two' ? (S.flip && s.turn >= 0 ? s.turn : 0) : s.you; }

    async advance() {
      const run = ++this.run, s = this.s, v = this.view; // whatever was still under way belongs to an earlier moment
      this.save(); this.sel = null; this.queue = []; this.sure = false;
      if (s.phase === 'double' && this.human(1 - s.turn)) this.auto = false; // a double is always the player's own decision
      this.refresh();
      if (s.phase === 'opening') return this.opening(run);
      if (s.phase === 'over') return this.over(run);
      if (this.viewerFor(s) !== v.viewer) { v.viewer = this.viewerFor(s); v.show(this.m.board, { glide: true }); v.placeDice(); v.placeCube(true); this.plates(); await this.pause(350); if (run !== this.run) return; this.refresh(); }
      const human = this.human(s.phase === 'double' ? 1 - s.turn : s.turn);
      if (s.phase === 'roll') {
        if (!human) return this.botRoll(run);
        if (this.m.stuck() && !this.mayDouble()) return this.skip(run);
        if (this.auto || (S.autoRoll && !this.m.canDouble())) { await this.pause(260); if (run === this.run) this.roll(); }
      } else if (s.phase === 'double') { if (!human) this.botAnswer(run); }
      else if (s.phase === 'move') { if (human) this.humanMove(run); else this.botMove(run); }
    }

    async opening(run) {
      const s = this.s, v = this.view;
      this.busy = true; // the dice are not in the player's hands yet
      v.clearDice();
      this.note(s.length ? (s.crawford ? 'Crawford game: no doubling' : s.games.length ? `Game ${s.gameNo}` : s.cup ? `${root.BG.CupUI.title(s)}, first to ${s.length}` : `First to ${s.length}`) : `Game ${s.gameNo}`);
      await this.pause(900); if (run !== this.run) return;
      this.note('');
      const tries = this.m.open();
      this.save();
      for (const [a, b] of tries) {
        await Promise.all([v.setDice(0, [a], { roll: true }), v.setDice(1, [b], { roll: true })]); if (run !== this.run) return;
        if (a === b) { this.note('A tie. Roll again'); await this.pause(900); if (run !== this.run) return; this.note(''); }
      }
      this.note(this.verb(s.turn, 'start', 'starts'));
      await this.pause(950); if (run !== this.run) return;
      this.note('');
      v.clearDice(); await v.setDice(s.turn, s.left);
      if (run !== this.run) return;
      this.busy = false;
      this.advance();
    }

    // ---- the human's turn
    async roll() {
      const run = this.run, s = this.s, v = this.view;
      if (s.phase !== 'roll' || this.busy || this.m.stuck()) return;
      const could = this.m.canDouble(), p = s.turn;
      this.busy = true; this.sure = false;
      v.clearMarks(); v.clearArrows(); this.hinted = null; this.card('');
      this.m.roll(); s.passed = could;
      this.save(); this.center();
      v.clearDice(1 - p);
      await v.setDice(p, s.left, { roll: true });
      if (run !== this.run) return;
      this.busy = false;
      this.say(`${this.verb(p, 'roll', 'rolls')} ${s.dice.join(' ')}`);
      this.advance();
    }
    async humanMove(run) {
      const s = this.s, m = this.m;
      if (!m.legal().length && !s.steps.length) return this.pass(run);
      if (this.auto) return this.playOut(run);
      if (S.forced && !s.steps.length && !this.keepManual) {
        const all = R.turns(m.board, s.turn, ...s.dice);
        if (all.length === 1) {
          this.busy = true; this.center();
          this.card('<p>Only one legal move, so it is played for you.</p>');
          await this.pause(420); if (run !== this.run) return;
          if (!await this.perform(all[0].steps, run)) return;
          await this.pause(480); if (run !== this.run) return;
          this.busy = false;
          return this.commit();
        }
      }
      if (m.canFinishTurn() && !S.confirm) { await this.pause(420); if (run === this.run && m.canFinishTurn()) this.done(); }
    }
    // Shut out, yet with enough checkers off that turning the cube is worth a thought: then the player decides.
    mayDouble() { return !this.auto && this.m.canDouble() && R.offCount(this.m.board, this.s.turn) >= 8; }
    // Nothing could be played whatever came up, so there is no roll.
    async skip(run) {
      const s = this.s, again = s.log.slice(-4).some((r) => r.t === 'skip' && r.p === s.turn);
      this.busy = true; this.center();
      this.view.clearDice(s.turn);
      this.note(this.human(s.turn) && s.mode !== 'two' ? 'No roll: you can’t move' : `No roll: ${this.name(s.turn)} can’t move`);
      await wait(again ? 800 : 1500); if (run !== this.run) return;
      this.note(''); this.busy = false;
      this.m.skip(); this.ended = Date.now();
      this.advance();
    }
    async pass(run) {
      this.busy = true; // nothing the player does may end this turn a second time
      this.view.dimDice(this.s.turn);
      this.note(this.human(this.s.turn) && this.s.mode !== 'two' ? 'No legal move' : `${this.name(this.s.turn)} can’t move`);
      await wait(1500); if (run !== this.run) return;
      this.note(''); this.busy = false;
      this.commit();
    }
    async perform(steps, run) {
      const s = this.s, v = this.view, p = s.turn;
      for (const [i, q] of steps.entries()) {
        for (const x of this.m.play(q.from, q.to)) await v.move(p, x);
        if (run !== this.run) return false;
        v.useDice(p, s.left); this.plates();
        if (i < steps.length - 1) await this.pause(110);
        if (run !== this.run) return false;
      }
      return true;
    }
    async playOut(run) {
      this.busy = true;
      const s = this.s, best = (await this.engine('rank', this.m.board, s.turn, s.dice[0], s.dice[1], this.m.ctx(), { plies: 0, keep: 1 }))[0];
      if (run !== this.run) return;
      if (!await this.perform(best.steps, run)) return;
      await this.pause(200); if (run !== this.run) return;
      this.busy = false; this.commit();
    }

    active() { const s = this.m && this.s; return s && (!this.rev || !!this.practice) && !this.busy && s.phase === 'move' && this.human(s.turn) && !this.auto; }
    lift(i) {
      if (!this.active()) return null;
      const p = this.s.turn, from = this.view.loc(p, i);
      this.view.clearArrows();
      return { p, from, dests: from === R.OFF ? [] : this.m.destinations(from) };
    }
    tap(i) {
      if (this.rev && !this.practice) return;
      if (!this.active()) { if (this.busy && this.queue.length < 8) this.queue.push(i); return; } // quick fingers: taps wait their turn
      const p = this.s.turn, loc = this.view.loc(p, i);
      if (this.sel !== null) {
        const ds = this.m.destinations(this.sel);
        if (loc !== this.sel && ds.some((d) => d.to === loc)) return this.go(this.sel, loc);
        if (loc === this.sel) return this.quick(loc);                 // second tap: play it with the first die
      }
      if (loc !== R.OFF && this.m.legal().some((x) => x.from === loc)) {
        if (S.moves === 'onetap') return this.quick(loc);
        this.sel = loc; Sound.play('tick'); this.mark();
        const ds = this.m.destinations(loc);
        this.say(`Selected. Can go to ${ds.map((d) => (d.to === R.OFF ? 'off' : this.view.spot(p, d.to) + 1)).join(', ')}`);
        const at = document.activeElement; // by keyboard: on to where it can go
        if (at && at.parentElement === this.view.hot && at.matches(':focus-visible')) this.view.keys[this.view.spot(p, ds[0].to)].focus();
      } else { this.sel = null; this.mark(); this.refuse(p, loc); }
    }
    refuse(p, loc) { // a checker of one's own that may not move: a word on why, where the reason is not plain to see
      const b = this.m.board, left = this.s.left, at = (i) => b[p * 25 + i], all = this.m.legal();
      if (loc === R.OFF || loc === R.BAR || !at(loc) || !all.length) return;
      const alone = [...new Set(left)].filter((d) => R.legalSteps(b, p, [d]).some((x) => x.from === loc));
      const t = at(R.BAR) ? `First bring your ${at(R.BAR) > 1 ? 'checkers' : 'checker'} in from the bar` : !alone.length ? '' : all.every((x) => !alone.includes(x.die)) ? 'Only one die can be played, and it must be the larger' : 'That would leave a die unplayed';
      if (!t) return;
      this.note(t); clearTimeout(this.noteT); this.noteT = setTimeout(() => { if ($('note').textContent === t) this.note(''); }, 1700);
    }
    quick(loc) {
      const opts = this.m.legal().filter((x) => x.from === loc), left = this.s.left;
      opts.sort((a, b) => left.indexOf(a.die) - left.indexOf(b.die));
      if (opts[0]) this.go(loc, opts[0].to);
    }
    async go(from, to) {
      const run = this.run, p = this.s.turn, v = this.view;
      if (!this.active()) return this.mark();
      const steps = this.m.play(from, to);
      this.sel = null; this.busy = true;
      v.clearMarks(); v.clearArrows(); this.save(); this.center();
      for (const [i, x] of steps.entries()) { await v.move(p, x, { from: i === 0 }); if (run !== this.run) return; }
      v.useDice(p, this.s.left);
      this.busy = false;
      this.say(R.notation(steps));
      this.refresh();
      if (this.m.canFinishTurn()) { this.queue = []; if (!S.confirm) this.humanMove(run); return; }
      while (this.queue.length && this.active()) this.tap(this.queue.shift());
      if (this.active()) this.focusBoard();
    }
    undo() {
      if (!this.active() || !this.m.undo()) return;
      this.sel = null; this.tip = ''; this.hinted = null; this.queue = [];
      this.view.show(this.m.board, { glide: true });
      this.view.useDice(this.s.turn, this.s.left);
      this.view.clearArrows();
      Sound.play('tick'); this.save(); if (!this.rev) this.card(''); this.refresh();
    }
    tapDice() {
      if (this.rev && !this.practice) return;
      if (this.active() && this.m.canFinishTurn()) return this.done();
      if (this.active() && this.m.swapDice()) { this.view.useDice(this.s.turn, this.s.left); Sound.play('tick'); this.mark(); }
    }
    // The second half of a double click must not land on the button that has just taken this one's place.
    get early() { return Date.now() - this.ended < 400; }
    get away() { return !!this.rev && !this.practice; } // the board is showing another game, which is not the player's to touch
    main() {
      const s = this.s;
      if (this.busy || this.early || this.away) return;
      if (s.phase === 'roll') { if (this.m.stuck()) this.skip(this.run); else this.roll(); } else if (s.phase === 'move') this.done(); else if (s.phase === 'double') this.answer(true);
    }
    alt() {
      const s = this.s;
      if (this.busy || this.early || this.away) return;
      if (s.phase === 'double') this.answer(false); else if (s.phase === 'roll' && this.m.canDouble()) { if (S.confirm && !this.sure) this.ask(); else this.double(); }
    }
    ask() { // a double cannot be taken back, and its button is next to Roll: the first tap only asks
      const s = this.s, foe = this.name(1 - s.turn), run = this.run;
      this.sure = true; this.ended = Date.now(); this.center();
      this.card(`<div class="advice"><p><b>Double to ${s.cube * 2}?</b> ${esc(foe)} can take, or drop and lose ${plural(s.cube, 'point')}.</p><p class="dim">Tap “Sure?” to offer it, or just roll.</p></div>`);
      this.say(`Double to ${s.cube * 2}? Press again to offer it.`);
      setTimeout(() => { if (this.sure && run === this.run) { this.sure = false; this.card(''); this.refresh(); } }, 6000);
    }
    async done() {
      if (!this.active() || !this.m.canFinishTurn()) return;
      const s = this.s, run = this.run;
      if (this.practice) return this.practice();
      if (S.coach !== 'off' && s.steps.length && s.mode === 'bot' && this.tip !== s.board) {
        this.busy = true; this.center();
        const a = await this.judge(unpack(s.start), s.turn, s.dice, this.m.ctx(), this.m.board).catch(() => null);
        if (run !== this.run) return;
        this.busy = false;
        if (a && a.err >= (S.coach === 'blunders' ? BLUNDER : MISTAKE)) {
          this.tip = s.board; this.hinted = a;
          this.card(`<h3>${a.err >= BLUNDER ? 'Wait, there is something better' : 'A better move exists'}</h3><p>Yours costs about ${cost(a.err)} points on average.${s.helped ? '' : ' Seeing it counts as using a hint.'}</p><div class="row"><button class="btn slim pri" data-do="coach-show">Show me</button><button class="btn slim" data-do="coach-keep">Keep mine</button></div>`);
          this.center();
          return;
        }
      }
      this.commit();
    }
    commit() {
      const s = this.s, p = s.turn, v = this.view;
      this.tip = ''; this.hinted = null; this.ended = Date.now();
      v.clearArrows(); v.clearMarks();
      this.m.endTurn();
      const rec = s.log[s.log.length - 1];
      if (s.passed) { rec.nc = 1; s.passed = false; }
      this.lastMove = rec;
      if (s.phase !== 'over') v.dimDice(p);
      this.study(s, rec);
      this.card('');
      this.advance();
    }

    // ---- doubling
    async double() {
      const run = this.run, s = this.s;
      this.m.double(); this.busy = true; this.sure = false;
      Sound.play('cube'); this.card('');
      this.view.setCube({ value: s.cube * 2, owner: -1, offer: true });
      this.save(); this.center(); this.study(s, s.log[s.log.length - 1]);
      this.say(`${this.verb(s.turn, 'double', 'doubles')} to ${s.cube * 2}`);
      await this.pause(500); if (run !== this.run) return;
      this.busy = false; this.ended = Date.now(); this.advance();
    }
    async answer(yes) {
      const s = this.s, who = 1 - s.turn, run = this.run;
      if (yes) { this.m.take(); Sound.play('cube'); } else this.m.drop();
      this.view.setCube({ value: s.cube, owner: s.owner, offer: false });
      this.card(''); this.study(s, s.log[s.log.length - 1]);
      if (yes) {
        this.busy = true; this.save(); this.center();
        this.note(`${this.verb(who, 'take', 'takes')}. The game is worth ${s.cube}`);
        await this.pause(1300); if (run !== this.run) return;
        this.note(''); this.busy = false; this.ended = Date.now();
      }
      this.advance();
    }

    // ---- the computer's turn
    async botRoll(run) {
      const s = this.s, p = s.turn, b = this.m.board, c = this.m.ctx();
      const t0 = Date.now();
      if (!s.noResign && R.offCount(b, 1 - p) + R.offCount(b, p) > 0) {
        const o = await this.engine('evaluate', b, p); if (run !== this.run) return;
        const kind = o[0] > 0.0008 ? 0 : o[3] < 0.002 ? 1 : o[3] > 0.998 && o[4] < 0.002 ? 2 : 0;
        if (kind) {
          this.offer = kind;
          if (this.auto) { this.note(`${this.name(p)} resigns`); await wait(1100); if (run !== this.run) return; this.note(''); return this.cardAction('resign-ok'); }
          const pts = s.jacoby && !s.length && s.cube === 1 ? 1 : kind * s.cube;
          this.card(`<h3>${esc(this.name(p))} resigns</h3><p>${plural(pts, 'point')} to you.</p><div class="row"><button class="btn slim pri" data-do="resign-ok">Accept</button><button class="btn slim" data-do="resign-no">Play on</button></div>`);
          return;
        }
      }
      if (this.m.canDouble() && await this.engine('chooseDouble', b, p, c, s.level)) { if (run === this.run) { await this.pause(500); if (run === this.run) this.double(); } return; }
      if (this.m.stuck()) return this.skip(run);
      await this.pause(Math.max(0, 620 - (Date.now() - t0))); if (run !== this.run) return;
      this.roll();
    }
    async botAnswer(run) {
      const s = this.s, p = 1 - s.turn, c = s.log[s.log.length - 1].c;
      const yes = await this.engine('chooseTake', this.m.board, p, c, s.level); if (run !== this.run) return;
      await this.pause(900); if (run !== this.run) return;
      this.answer(yes);
    }
    async botMove(run) {
      const s = this.s, m = this.m;
      if (!m.legal().length) return this.pass(run);
      const t0 = Date.now();
      const pick = await this.engine('chooseMove', m.board, s.turn, s.dice[0], s.dice[1], m.ctx(), s.level); if (run !== this.run) return;
      await this.pause(Math.max(0, 520 - (Date.now() - t0))); if (run !== this.run) return;
      if (!await this.perform(pick.steps, run)) return;
      await this.pause(260); if (run !== this.run) return;
      this.commit();
    }

    // ---- judging moves (coach, review, statistics)
    async judge(before, p, d, c, after, call = 'urgent', plies = 1) {
      const list = await root.BG.Engine[call]('rank', before, p, d[0], d[1], c, { plies, keep: 6, include: after });
      const k = R.key(after), me = list.find((x) => R.key(Int8Array.from(x.board)) === k) || list[0], best = list[0];
      return { top: list.slice(0, 4).map((x) => ({ s: x.steps, q: r4(x.eq), w: r4(x.out[0]), g: r4(x.out[1]), lg: r4(x.out[3]) })), q: r4(me.eq), w: r4(me.out[0]), g: r4(me.out[1]), lg: r4(me.out[3]), err: r4(Math.max(0, best.eq - me.eq)) };
    }
    // Judge one entry of the game log, once, however many ask for it.
    study(s, r) {
      if (r.a || r.fail) return Promise.resolve();
      if (!this.going.has(r)) this.going.set(r, this.examine(s, r, s.log).finally(() => { this.going.delete(r); this.judged(s); }));
      return this.going.get(r);
    }
    judged(s) {
      if (this.m && this.m.s === s) this.save();
      for (const g of [...this.pending]) if (!this.todo(g)) { this.pending.delete(g); if (g.mode !== 'bots') Store.archive(g); this.app.judged(g); } // a match between two computer players is not one of yours
      this.app.perf();
      if (this.rev && this.rev.game === s) this.rev.filled();
    }
    async examine(s, r, log) { // `log` is kept because the next game starts a new one
      const E = root.BG.Engine, b = unpack(r.b || s.board);
      try {
        if (r.t === 'move') {
          const one = R.turns(b, r.p, ...r.d).length < 2;
          let a = await this.judge(b, r.p, r.d, r.c, unpack(r.e), 'call');
          if (a.err >= MISTAKE && (s.mode !== 'bot' || r.p === s.you)) a = await this.judge(b, r.p, r.d, r.c, unpack(r.e), 'call', 2).catch(() => a); // look deeper before calling something a mistake
          a.forced = one;
          if (r !== log.find((x) => x.t === 'move')) a.luck = r4(a.top[0].q - await E.call('rollEquity', b, r.p, r.c));
          if (r.nc) { const q = await E.call('cube', b, r.p, r.c, { plies: 1 }); a.nc = q.double ? r4(Math.max(0, Math.min(q.dt, q.dp) - q.nd)) : 0; a.cw = r4(q.out[0]); }
          r.a = a;
        } else if (r.t === 'double') {
          const q = await E.call('cube', b, r.p, r.c, { plies: 1 }), dbl = Math.min(q.dt, q.dp);
          r.a = { nd: r4(q.nd), dt: r4(q.dt), dp: r4(q.dp), w: r4(q.out[0]), g: r4(q.out[1]), err: r4(Math.max(0, q.nd - dbl)), take: q.take };
          const ans = log[log.indexOf(r) + 1];
          if (ans && (ans.t === 'take' || ans.t === 'drop')) this.gradeAnswer(r, ans);
        } else if (r.t === 'take' || r.t === 'drop') { const d = log[log.indexOf(r) - 1]; if (d) { await this.study({ ...s, log }, d); if (d.a) this.gradeAnswer(d, r); else r.fail = 1; } }
      } catch (e) { if (!r.a) r.fail = 1; }
    }
    gradeAnswer(d, r) { r.a = { err: r4(Math.max(0, r.t === 'take' ? d.a.dt - d.a.dp : d.a.dp - d.a.dt)), w: r4(1 - d.a.w) }; }
    todo(s) { return s.log.filter((r) => ['move', 'double', 'take', 'drop'].includes(r.t) && !r.a && !r.fail).length; }
    async studyRest(s) { this.pending.add(s); for (const r of s.log) if (['move', 'double', 'take', 'drop'].includes(r.t)) await this.study(s, r); this.judged(s); }
    review(game, back) { return new root.BG.Reviewer(this, game, back); }

    // ---- hints
    async hint(sure) {
      const s = this.m && this.s, run = this.run;
      if (!s || this.busy || this.rev || !this.human(s.phase === 'double' ? 1 - s.turn : s.turn)) return;
      if (this.hinted && s.phase === 'move') { this.hinted = null; this.view.clearArrows(); this.card(''); this.refresh(); return; }
      if (s.mode === 'bot' && !s.helped && !this.hinted) {
        if (sure !== true && !s.hintOk) return this.card(`<h3>Use hints?</h3><p>${s.cup ? 'You can still win, but a tournament won with hints gives no trophy, and this match will not change your rating.' : s.length >= 3 ? 'You can still win, but this match will no longer count for silver, gold or your rating.' : s.length ? 'This match will no longer change your rating.' : 'Games in which you use them do not change your rating.'}</p><div class="row"><button class="btn slim" data-do="hint-ok">Show hint</button><button class="btn slim pri" data-do="hint-no">No thanks</button></div>`);
        s.helped = 1; s.hintOk = 1; this.save();
      }
      const c = this.m.ctx();
      if (s.phase === 'move') {
        const a = await this.judge(unpack(s.start), s.turn, s.dice, c, this.m.board); if (run !== this.run) return;
        this.hinted = a; this.pickHint(0);
      } else if (s.phase === 'roll') {
        if (!this.m.canDouble()) return this.card('<p class="advice">Nothing to decide here. Just roll.</p>');
        const q = await this.engine('cube', this.m.board, s.turn, c, { plies: 1 }); if (run !== this.run) return;
        this.card(`<div class="advice"><h3>${q.double ? 'Double now' : q.tooGood ? 'Too good to double' : 'Just roll'}</h3><p>You win about ${pct(q.out[0])}, ${pct(q.out[1])} by a gammon.</p><p class="dim">${q.double ? (q.take ? 'Your opponent should still take.' : 'Your opponent should drop.') : q.tooGood ? 'Play on for the gammon.' : 'You would give up the cube too early.'}</p></div>`);
      } else if (s.phase === 'double') {
        const q = await this.engine('cube', this.m.board, s.turn, s.log[s.log.length - 1].c, { plies: 1 }); if (run !== this.run) return;
        this.card(`<div class="advice"><h3>${q.take ? 'Take it' : 'Drop it'}</h3><p>You still win about ${pct(1 - q.out[0])}. ${q.take ? 'Playing on costs less than giving up now.' : 'Playing on loses more than giving up now.'}</p></div>`);
      }
      this.refresh();
    }
    pickHint(i) {
      const a = this.hinted, s = this.s, best = a.top[0];
      this.hintAt = i;
      this.card(`<div class="hd"><h3>${a.top.length > 1 ? 'Best moves' : 'Only move'}</h3><button class="btn slim pri" data-do="hint-play">Play</button></div><div class="moves">${a.top.slice(0, 3).map((x, k) => `<button data-do="hint-${k}" aria-pressed="${k === i}"><span>${esc(R.notation(x.s))}</span><span class="v">${k ? '−' + cost(best.q - x.q) : 'best'}</span> <small>wins ${pct(x.w)}<span class="more">, gammon ${pct(x.g)}</span></small></button>`).join('')}</div>`);
      this.view.clearArrows();
      this.view.arrows(s.turn, unpack(s.start), a.top[i].s);
    }
    async playHint(i) {
      const s = this.s, run = this.run, steps = this.hinted.top[i].s;
      while (this.m.undo());
      this.hinted = null; this.busy = true; this.tip = '';
      this.view.clearArrows(); this.view.clearMarks(); this.card('');
      this.view.show(this.m.board, { glide: true }); this.view.useDice(s.turn, s.left); this.center();
      await this.pause(120); if (run !== this.run) return;
      if (!await this.perform(steps, run)) return;
      this.busy = false; this.save(); this.refresh();
      if (!S.confirm) this.humanMove(run);
    }
    cardAction(a) {
      if (a === 'hint-ok') return this.hint(true);
      if (a === 'hint-no') { this.card(''); return this.refresh(); }
      if (a.startsWith('hint-') && this.hinted) return a === 'hint-play' ? this.playHint(this.hintAt || 0) : this.pickHint(+a.slice(5));
      if (a === 'coach-show') { const h = this.hinted; this.s.helped = 1; this.s.hintOk = 1; while (this.m.undo()); this.view.show(this.m.board, { glide: true }); this.view.useDice(this.s.turn, this.s.left); this.hinted = h; this.refresh(); return this.pickHint(0); }
      if (a === 'coach-keep') return this.commit();
      if (a === 'resign-ok') { this.m.resign(this.s.turn, this.offer); return this.advance(); }
      if (a === 'resign-no') { this.s.noResign = 1; this.card(''); return this.advance(); }
      if (a === 'auto') { const s = this.s; this.auto = !this.auto; this.refresh(); if (this.auto && !this.busy && s.phase !== 'over' && this.human(s.phase === 'double' ? 1 - s.turn : s.turn)) this.advance(); return; } // on the computer's turn it simply finishes that first
      if (a === 'next-game') return this.app.nextGame();
      if (a === 'result') return this.app.result();
    }

    // ---- drawing the current state
    refresh() {
      const s = this.s, mover = s.mode === 'two' && s.turn >= 0 ? s.turn : this.view.viewer;
      if (this.view.mover !== mover) { this.view.mover = mover; this.view.label(); }
      this.plates(); this.center(); this.mark(); this.info(); this.app.tools();
      if (this.lost && !this.busy) this.focusBoard(true);
    }
    // Keyboard players keep their place: from a button that has gone to the board, and from move to move.
    focusBoard(from) {
      const at = document.activeElement;
      if (!from && !(at && at.parentElement === this.view.hot)) return;
      const k = this.view.keys.find((b) => b.tabIndex === 0), main = $('c-main');
      const to = main.hidden ? k : main;
      if (to) { this.lost = false; to.focus({ preventScroll: true }); }
    }
    mark() {
      const v = this.view, s = this.s;
      if (!v.g || (this.rev && !this.practice)) return;
      v.clearMarks();
      v.hot.classList.toggle('live', this.active());
      if (this.active()) {
        const legal = this.m.legal(), locs = [...new Set(legal.map((x) => x.from))];
        if (this.sel !== null && locs.includes(this.sel)) { const ds = this.m.destinations(this.sel); v.select(s.turn, this.sel, ds); v.focusable(s.turn, [this.sel, ...ds.map((d) => d.to)]); }
        else { if (S.glow) v.movable(s.turn, locs); v.focusable(s.turn, locs); }
        return;
      }
      v.focusable(0, []);
      const l = this.lastMove;
      if (l && s.phase === 'roll' && s.log[s.log.length - 1] === l && !this.busy) v.trail(l.p, l.steps);
    }
    center() {
      const s = this.s, C = $('center'), main = $('c-main'), un = $('c-undo'), alt = $('c-alt'), who = s.phase === 'double' ? 1 - s.turn : s.turn;
      const on = !this.busy && (!this.rev || this.practice) && !this.auto && s.turn >= 0 && this.human(who);
      const done = on && s.phase === 'move' && this.m.canFinishTurn() && s.steps.length;
      const text = !on ? '' : s.phase === 'roll' ? (this.m.stuck() ? 'Skip' : 'Roll') : done ? 'Done' : s.phase === 'double' ? 'Take' : '';
      const at = document.activeElement;
      if (at && at.parentElement === C) this.lost = true; // its button may be about to go: refresh() finds the focus a new place
      main.hidden = !text; if (text) main.textContent = text;
      main.classList.toggle('ready', text === 'Roll');
      un.hidden = !(on && s.phase === 'move' && s.steps.length);
      alt.hidden = !(on && (s.phase === 'double' || (s.phase === 'roll' && this.m.canDouble())));
      alt.textContent = s.phase === 'double' ? 'Drop' : this.sure ? 'Sure?' : 'Double';
      alt.classList.toggle('sure', !!this.sure);
      C.classList.toggle('flip', who !== this.view.viewer);
      C.classList.toggle('solo', !un.hidden && !text);
    }
    plates(now) {
      const s = this.s, b = this.rev && this.rev.board ? this.rev.board : this.m.board, v = this.view;
      for (const p of [0, 1]) {
        const el = $(p === v.viewer ? 'plate0' : 'plate1'), turn = s.phase === 'double' ? 1 - s.turn : s.turn, on = s.phase !== 'over' && turn === p && !this.rev;
        const need = this.m.away(p), think = on && !this.human(p);
        const sub = think ? '<span class="dots" role="status" aria-label="thinking"><i></i><i></i><i></i></span>' : R.offCount(b, p) ? `${R.offCount(b, p)} off` : on ? (this.name(p) === 'You' ? 'your turn' : 'to play') : '';
        const bot = s.levels ? s.levels[p] !== 'you' : s.mode === 'bot' && p !== s.you, html = `<i class="chip${bot ? ' av' : ''}" style="--chip:var(--${bot ? (s.levels ? `avatar${p}` : 'avatar') : `face${p}`})">${bot ? `<i style="--chip:var(--face${p})"></i>` : ''}</i><div class="who">${esc(this.name(p))}<small>${sub}</small></div><div class="pip" title="Pips: how far this side still has to go"><b>${this.shown[p]}</b><span>pips</span></div><div class="score">${s.length ? `<b>${s.score[p]}</b><span> of ${s.length}</span>` : `<b>${s.score[p]}</b><span> pts</span>`}</div>`;
        if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; }
        el.classList.toggle('on', on);
        el.setAttribute('aria-label', `${this.name(p)}: ${plural(R.pips(b, p), 'pip')} to go, ${plural(s.score[p], 'point')}${s.length ? `, needs ${need}` : ''}`);
      }
      if (!this.rev && !s.cup) $('match').innerHTML = s.length ? `<b>${s.crawford ? 'Crawford game' : `Match to ${s.length}`}</b>You need ${this.m.away(v.viewer)}` : `<b>Unlimited</b>Game ${s.gameNo}`;
      if (!this.rev && s.cup) { const h = root.BG.CupUI.panel(s); if (this.panelHtml !== h || !$('match').querySelector('.cu-tag')) $('match').innerHTML = this.panelHtml = h; }
      if (!this.rev && s.mode === 'two' && s.length) $('match').innerHTML = `<b>${s.crawford ? 'Crawford game' : `Match to ${s.length}`}</b>Game ${s.gameNo}`;
      const goal = [0, 1].map((p) => R.pips(b, p));
      if (now) { this.shown = goal; clearInterval(this.count); this.count = null; return; }
      if (goal.some((g, p) => g !== this.shown[p]) && !this.count) { // the pip count ticks down (or jumps up after a hit)
        this.count = setInterval(() => {
          const g2 = [0, 1].map((p) => R.pips(this.rev && this.rev.board ? this.rev.board : this.m.board, p));
          let same = true;
          for (const p of [0, 1]) { const d = g2[p] - this.shown[p]; if (d) { same = false; this.shown[p] += Math.sign(d) * Math.max(1, Math.round(Math.abs(d) / 5)); } const n = $(p === v.viewer ? 'plate0' : 'plate1').querySelector('.pip b'); if (n) n.textContent = this.shown[p]; }
          if (same) { clearInterval(this.count); this.count = null; }
        }, 34);
      }
    }
    info() { // the card beside or below the board when nothing else needs it
      const s = this.s, c = $('card');
      if (s.phase === 'over' && !this.rev) return this.card('<div class="row" style="margin:0"><button class="btn slim pri" data-do="result">See result</button></div>');
      if (this.hinted || this.rev || this.practice || c.querySelector('[data-do^=resign],[data-do^=coach],[data-do=hint-ok],.advice')) return;
      const l = this.lastMove, mine = s.turn >= 0 && this.human(s.phase === 'double' ? 1 - s.turn : s.turn);
      if (s.phase === 'double' && mine) return this.card(`<h3>${esc(this.verb(s.turn, 'double', 'doubles'))} to ${s.cube * 2}</h3><p>Take, and the game is worth ${s.cube * 2}. Drop, and you lose ${plural(s.cube, 'point')} now.</p>`);
      const finish = s.phase !== 'over' && s.phase !== 'opening' && s.mode === 'bot' && R.isRace(this.m.board) && R.allHome(this.m.board, 0) && R.allHome(this.m.board, 1);
      if (finish) return this.card(`<p>${this.auto ? 'Finishing the bear-off for you.' : 'No one can be hit any more.'}</p><div class="row"><button class="btn slim" data-do="auto">${this.auto ? 'Stop' : 'Finish for me'}</button></div>`);
      const how = s.phase === 'move' && mine && !s.steps.length && (s.log.length < 2 || Store.stats.games.length < 4) && !s.log.some((r) => r.t === 'move' && this.human(r.p)) && S.moves === 'choose' && this.m.legal().length ? `<p class="dim">Tap a ${S.glow ? 'glowing ' : ''}checker, then where it goes. Or drag it. Tap the dice to swap their order.</p>` : '';
      if (l && s.log.includes(l) && s.phase !== 'over' && !this.human(l.p) && mine && !s.steps.length) return this.card(`<p><span class="dim">${esc(this.name(l.p))} rolled <span style="white-space:nowrap">${l.d.join('-')}</span></span><br><b>${esc(R.notation(l.steps))}</b></p>${how}`);
      if (how) return this.card(how);
      if (!c.querySelector('.keep')) this.card(s.cup ? root.BG.CupUI.ticker() : '');
    }

    // ---- the end of a game
    async over(run) {
      const s = this.s, r = s.result, won = this.name(r.winner) === 'You' || s.mode === 'two';
      this.auto = false; this.view.setCube({ offer: false }); this.info();
      const fresh = !r.saved;
      if (fresh) {
        r.saved = 1; r.at = Date.now();
        if (s.mode === 'bot') Store.addGame({ t: r.at, lvl: s.level, len: s.length, won: r.winner === s.you, pts: r.points, kind: r.kind, how: r.how, match: r.matchOver }, s.rolls, s.you);
        if (s.mode === 'bot') this.app.award(s);
        if (s.cup) root.BG.CupUI.gameOver(s);
        this.save();
      }
      // The finished game on its own, so the next one can start while this is still being judged.
      this.last = { ...s, score: [...s.score], games: s.games.slice() };
      if (fresh) Store.archive(this.last);
      this.studyRest(this.last);
      await this.pause(r.how !== 'off' ? 900 : won ? 350 : 650); if (run !== this.run) return;
      if (fresh) Sound.play(won ? 'win' : 'lose');
      if (fresh && won) { await root.BG.Finale.win(this.view, r.winner, this.app.headline(s)); if (run !== this.run) return; }
      this.app.result();
    }

    key(e) {
      if (!this.m || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (this.rev && (!this.practice || (k === 'escape' && this.sel === null))) { if (this.rev.key(k, e)) e.preventDefault(); return; }
      const b = e.target.closest && e.target.closest('button'), onButton = b && !(b.parentElement === this.view.hot && !$('c-main').hidden); // a point tapped earlier must not swallow Roll and Done
      if (this.view.dragging) return;
      if ((k === ' ' || k === 'enter') && !onButton) { if (!$('c-main').hidden) this.main(); }
      else if (k === 'u' || k === 'backspace') this.undo();
      else if (k === 'h') this.hint();
      else if (k === 's') this.tapDice();
      else if (k === 'd') { if (!$('c-alt').hidden && this.s.phase === 'roll') this.alt(); }
      else if (k === 'escape' && this.sel !== null) { this.sel = null; this.mark(); }
      else return;
      e.preventDefault();
    }
  }
  root.BG.Play = Play;
  root.BG.util = { $, esc, plural, pct, cost, wait, KIND };
})(self);
