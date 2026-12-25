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
  const MISTAKE = 0.03, BLUNDER = 0.08;

  class Play {
    constructor(app) {
      this.app = app; this.run = 0; this.m = null; this.sel = null; this.busy = false; this.shown = [167, 167];
      this.view = new root.BG.Board($('board'), {
        lift: (i) => this.lift(i), tap: (i) => this.tap(i), drop: (a, b) => this.go(a, b), cancel: () => this.mark(), dice: () => this.tapDice(),
      });
      this.view.sound = this.noise = (n, v) => { Sound.play(n, v); if (S.buzz && n !== 'shake' && navigator.vibrate && this.touched) navigator.vibrate(n === 'hit' ? 18 : 7); };
      this.view.repaint = () => { if (this.m && !this.rev) this.mark(); if (this.rev) this.showReview(); };
      addEventListener('pointerdown', (e) => { this.touched = e.pointerType === 'touch'; Sound.wake(); }, { passive: true });
      $('c-main').onclick = () => this.main(); $('c-undo').onclick = () => this.undo(); $('c-alt').onclick = () => this.alt();
      $('card').addEventListener('click', (e) => { const b = e.target.closest('[data-do]'); if (b) this.cardAction(b.dataset.do, b); });
    }

    // ---- small helpers
    get s() { return this.m.s; }
    get speed() { return SPEED[S.speed] ?? 1; }
    pause(ms) { return wait(this.speed ? ms * Math.min(1.25, this.speed) : Math.min(ms, 120)); }
    human(p) { return this.s.mode === 'two' || p === this.s.you; }
    name(p) { return this.s.mode === 'two' ? `Player ${p + 1}` : p === this.s.you ? 'You' : this.app.level(this.s.level).name; }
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
    save() { if (this.m) Store.saveMatch(this.s.phase === 'over' && this.s.result.matchOver ? null : this.s); }
    engine(fn, ...a) { return root.BG.Engine.urgent(fn, ...a); }

    // ---- life cycle
    start(m) {
      this.run++; this.m = m; this.rev = null; this.sel = null; this.busy = false; this.auto = false; this.hinted = null; this.tip = '';
      const v = this.view, s = m.s;
      v.speed = this.speed; v.sound = this.noise;
      v.viewer = this.viewerFor(s);
      v.setSides(S.last.side === 'dark' ? [1, 0] : [0, 1]);
      v.clearDice(); v.clearArrows(); v.clearMarks(); this.note('');
      v.show(m.board, { glide: true });
      v.setCube({ show: s.cubeOn && s.length !== 1 && !s.crawford, value: s.phase === 'double' ? s.cube * 2 : s.cube, owner: s.phase === 'double' ? -1 : s.owner, offer: s.phase === 'double' });
      if (s.dice) { v.setDice(s.turn, R.diceList(...s.dice).sort((a, b) => b - a)); v.useDice(s.turn, s.left); }
      this.shown = [0, 1].map((p) => R.pips(m.board, p));
      this.plates(true);
      this.advance();
    }
    stop() { this.run++; this.busy = false; this.note(''); if (this.m) this.save(); }
    viewerFor(s) { return s.mode === 'two' ? (S.flip && s.turn >= 0 ? s.turn : 0) : s.you; }

    async advance() {
      const run = this.run, s = this.s, v = this.view;
      this.save(); this.sel = null;
      if (s.phase === 'double' && this.human(1 - s.turn)) this.auto = false; // a double is always the player's own decision
      this.refresh();
      if (s.phase === 'opening') return this.opening(run);
      if (s.phase === 'over') return this.over(run);
      if (this.viewerFor(s) !== v.viewer) { v.viewer = this.viewerFor(s); v.show(this.m.board, { glide: true }); v.placeDice(); v.placeCube(true); this.plates(); await this.pause(350); if (run !== this.run) return; this.refresh(); }
      const human = this.human(s.phase === 'double' ? 1 - s.turn : s.turn);
      if (s.phase === 'roll') {
        if (!human) return this.botRoll(run);
        if (this.auto || (S.autoRoll && !this.m.canDouble())) { await this.pause(260); if (run === this.run) this.roll(); }
      } else if (s.phase === 'double') { if (!human) this.botAnswer(run); }
      else if (s.phase === 'move') { if (human) this.humanMove(run); else this.botMove(run); }
    }

    async opening(run) {
      const s = this.s, v = this.view;
      v.clearDice();
      this.note(s.length ? (s.crawford ? 'Crawford game: no doubling' : s.games.length ? `Game ${s.gameNo}` : `First to ${s.length}`) : `Game ${s.gameNo}`);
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
      this.advance();
    }

    // ---- the human's turn
    async roll() {
      const run = this.run, s = this.s, v = this.view;
      if (s.phase !== 'roll' || this.busy) return;
      const could = this.m.canDouble(), p = s.turn;
      this.busy = true;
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
    async pass(run) {
      this.view.dimDice(this.s.turn);
      this.note(this.human(this.s.turn) && this.s.mode !== 'two' ? 'No legal move' : `${this.name(this.s.turn)} can’t move`);
      await wait(1500); if (run !== this.run) return;
      this.note('');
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

    active() { const s = this.m && this.s; return s && !this.rev && !this.busy && s.phase === 'move' && this.human(s.turn) && !this.auto; }
    lift(i) {
      if (!this.active()) return null;
      const p = this.s.turn, from = this.view.loc(p, i);
      this.view.clearArrows();
      return { p, from, dests: from === R.OFF ? [] : this.m.destinations(from) };
    }
    tap(i) {
      if (this.rev) return this.step(1);
      if (!this.active()) { if (this.busy) this.queued = i; return; }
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
        this.say(`Selected. Can go to ${ds.map((d) => (d.to === R.OFF ? 'off' : d.to + 1)).join(', ')}`);
      } else { this.sel = null; this.mark(); }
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
      this.sel = null; this.busy = true; this.queued = null;
      v.clearMarks(); v.clearArrows(); this.save(); this.center();
      for (const [i, x] of steps.entries()) { await v.move(p, x, { from: i === 0 }); if (run !== this.run) return; }
      v.useDice(p, this.s.left);
      this.busy = false;
      this.say(R.notation(steps));
      this.refresh();
      const q = this.queued; this.queued = null;
      if (this.m.canFinishTurn()) { if (!S.confirm) this.humanMove(run); } else if (q !== null && q !== undefined) this.tap(q);
    }
    undo() {
      if (!this.active() || !this.m.undo()) return;
      this.sel = null; this.tip = '';
      this.view.show(this.m.board, { glide: true });
      this.view.useDice(this.s.turn, this.s.left);
      this.view.clearArrows();
      Sound.play('tick'); this.save(); this.card(''); this.refresh();
    }
    tapDice() {
      if (this.rev) return;
      if (this.active() && this.m.canFinishTurn()) return this.done();
      if (this.active() && this.m.swapDice()) { this.view.useDice(this.s.turn, this.s.left); Sound.play('tick'); this.mark(); }
    }
    main() {
      const s = this.s;
      if (this.busy) return;
      if (s.phase === 'roll') this.roll(); else if (s.phase === 'move') this.done(); else if (s.phase === 'double') this.answer(true);
    }
    alt() {
      const s = this.s;
      if (this.busy) return;
      if (s.phase === 'double') this.answer(false); else if (s.phase === 'roll' && this.m.canDouble()) this.double();
    }
    async done() {
      if (!this.active() || !this.m.canFinishTurn()) return;
      const s = this.s, run = this.run;
      if (S.coach !== 'off' && s.steps.length && s.mode === 'bot' && this.tip !== s.board) {
        this.busy = true; this.center();
        const a = await this.judge(unpack(s.start), s.turn, s.dice, this.m.ctx(), this.m.board).catch(() => null);
        if (run !== this.run) return;
        this.busy = false;
        if (a && a.err >= (S.coach === 'blunders' ? BLUNDER : MISTAKE)) {
          this.tip = s.board; this.hinted = a;
          this.card(`<h3>${a.err >= BLUNDER ? 'Wait, there is something better' : 'A better move exists'}</h3><p>Yours costs about ${cost(a.err)} points on average.</p><div class="row"><button class="btn slim pri" data-do="coach-show">Show me</button><button class="btn slim" data-do="coach-keep">Keep mine</button></div>`);
          this.center();
          return;
        }
      }
      this.commit();
    }
    commit() {
      const s = this.s, p = s.turn, v = this.view;
      this.tip = ''; this.hinted = null;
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
      this.m.double(); this.busy = true;
      Sound.play('cube'); this.card('');
      this.view.setCube({ value: s.cube * 2, owner: -1, offer: true });
      this.save(); this.center(); this.study(s, s.log[s.log.length - 1]);
      this.say(`${this.verb(s.turn, 'double', 'doubles')} to ${s.cube * 2}`);
      await this.pause(500); if (run !== this.run) return;
      this.busy = false; this.advance();
    }
    answer(yes) {
      const s = this.s, who = 1 - s.turn;
      if (yes) {
        this.m.take(); Sound.play('cube');
        this.view.setCube({ value: s.cube, owner: s.owner, offer: false });
        this.card(`<p>${esc(this.verb(who, 'take', 'takes'))}. The game is now worth ${s.cube}, and only ${this.name(who) === 'You' ? 'you' : esc(this.name(who))} can double next.</p>`);
      } else { this.m.drop(); this.view.setCube({ value: s.cube, owner: s.owner, offer: false }); this.card(''); }
      this.study(s, s.log[s.log.length - 1]);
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
          s.noResign = 1; this.offer = kind;
          if (this.auto) { this.note(`${this.name(p)} resigns`); await wait(1100); if (run !== this.run) return; this.note(''); return this.cardAction('resign-ok'); }
          const pts = kind * s.cube;
          this.card(`<h3>${esc(this.name(p))} resigns</h3><p>${plural(pts, 'point')} to you.</p><div class="row"><button class="btn slim pri" data-do="resign-ok">Accept</button><button class="btn slim" data-do="resign-no">Play on</button></div>`);
          return;
        }
      }
      if (this.m.canDouble() && await this.engine('chooseDouble', b, p, c, s.level)) { if (run === this.run) { await this.pause(500); if (run === this.run) this.double(); } return; }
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
    async judge(before, p, d, c, after, call = 'urgent') {
      const list = await root.BG.Engine[call]('rank', before, p, d[0], d[1], c, { plies: 1, keep: 6, include: after });
      const k = R.key(after), me = list.find((x) => R.key(Int8Array.from(x.board)) === k) || list[0], best = list[0];
      return { top: list.slice(0, 4).map((x) => ({ s: x.steps, q: x.eq, w: x.out[0], g: x.out[1], lg: x.out[3] })), q: me.eq, w: me.out[0], err: Math.max(0, best.eq - me.eq) };
    }
    async study(s, r) {
      const E = root.BG.Engine, b = unpack(r.b || s.board);
      try {
        if (r.t === 'move') {
          const one = R.turns(b, r.p, ...r.d).length < 2, a = await this.judge(b, r.p, r.d, r.c, unpack(r.e), 'call');
          a.forced = one;
          if (r !== s.log.find((x) => x.t === 'move')) a.luck = a.top[0].q - await E.call('rollEquity', b, r.p, r.c);
          if (r.nc) { const q = await E.call('cube', b, r.p, r.c, { plies: 1 }); a.nc = q.double ? Math.max(0, Math.min(q.dt, q.dp) - q.nd) : 0; a.cw = q.out[0]; }
          r.a = a;
        } else if (r.t === 'double') {
          const q = await E.call('cube', b, r.p, r.c, { plies: 1 }), dbl = Math.min(q.dt, q.dp);
          r.a = { nd: q.nd, dt: q.dt, dp: q.dp, w: q.out[0], g: q.out[1], err: Math.max(0, q.nd - dbl), take: q.take };
          const ans = s.log[s.log.indexOf(r) + 1];
          if (ans && (ans.t === 'take' || ans.t === 'drop')) this.gradeAnswer(r, ans);
        } else if (r.t === 'take' || r.t === 'drop') { const d = s.log[s.log.indexOf(r) - 1]; if (d && d.a) this.gradeAnswer(d, r); }
      } catch (e) { r.a = r.a || null; }
      if (this.m && this.m.s === s) this.save();
      if (this.onStudied) this.onStudied(s);
    }
    gradeAnswer(d, r) { r.a = { err: Math.max(0, r.t === 'take' ? d.a.dt - d.a.dp : d.a.dp - d.a.dt), w: 1 - d.a.w }; }
    // Error rate: average loss per real decision, on the usual x500 scale.
    grade(s, p) {
      let sum = 0, n = 0, luck = 0, theirs = 0, mist = 0, blun = 0, todo = 0;
      for (const r of s.log) {
        if (!['move', 'double', 'take', 'drop'].includes(r.t)) continue;
        if (!r.a) { todo++; continue; }
        if (r.p === p) {
          if (r.t !== 'move' || !r.a.forced) { sum += r.a.err; n++; if (r.a.err >= BLUNDER) blun++; else if (r.a.err >= MISTAKE) mist++; }
          if (r.a.nc) { sum += r.a.nc; n++; if (r.a.nc >= BLUNDER) blun++; else if (r.a.nc >= MISTAKE) mist++; }
          luck += r.a.luck || 0;
        } else theirs += r.a.luck || 0;
      }
      return { pr: n ? (sum / n) * 500 : null, n, sum, luck: luck - theirs, mist, blun, todo };
    }

    // ---- hints
    async hint(sure) {
      const s = this.m && this.s, run = this.run;
      if (!s || this.busy || this.rev || !this.human(s.phase === 'double' ? 1 - s.turn : s.turn)) return;
      if (this.hinted && s.phase === 'move') { this.hinted = null; this.view.clearArrows(); this.card(''); this.refresh(); return; }
      if (s.mode === 'bot' && !s.helped && !this.hinted) {
        if (sure !== true && s.length >= 3) return this.card(`<h3>Use hints?</h3><p>You can still win, but this match will no longer count for silver, gold or your rating.</p><div class="row"><button class="btn slim" data-do="hint-ok">Show hint</button><button class="btn slim pri" data-do="hint-no">No thanks</button></div>`);
        s.helped = 1; this.save();
      }
      const c = this.m.ctx();
      if (s.phase === 'move') {
        const a = await this.judge(unpack(s.start), s.turn, s.dice, c, this.m.board); if (run !== this.run) return;
        this.hinted = a; this.pickHint(0);
      } else if (s.phase === 'roll') {
        if (!this.m.canDouble()) return this.card('<p>Nothing to decide here. Just roll.</p>');
        const q = await this.engine('cube', this.m.board, s.turn, c, { plies: 1 }); if (run !== this.run) return;
        this.card(`<h3>${q.double ? 'Double now' : q.tooGood ? 'Too good to double' : 'Just roll'}</h3><p>You win about ${pct(q.out[0])}, ${pct(q.out[1])} by a gammon.</p><p class="dim">${q.double ? (q.take ? 'Your opponent should still take.' : 'Your opponent should drop.') : q.tooGood ? 'Play on for the gammon.' : 'You would give up the cube too early.'}</p>`);
      } else if (s.phase === 'double') {
        const q = await this.engine('cube', this.m.board, s.turn, s.log[s.log.length - 1].c, { plies: 1 }); if (run !== this.run) return;
        this.card(`<h3>${q.take ? 'Take it' : 'Drop it'}</h3><p>You still win about ${pct(1 - q.out[0])}. ${q.take ? 'Playing on costs less than giving up now.' : 'Playing on loses more than giving up now.'}</p>`);
      }
      this.refresh();
    }
    pickHint(i) {
      const a = this.hinted, s = this.s, best = a.top[0];
      this.hintAt = i;
      this.card(`<div class="hd"><h3>${a.top.length > 1 ? 'Best moves' : 'Only move'}</h3><button class="btn slim pri" data-do="hint-play">Play</button></div><div class="moves">${a.top.slice(0, 3).map((x, k) => `<button data-do="hint-${k}" aria-pressed="${k === i}"><span>${esc(R.notation(x.s))}</span><span class="v">${k ? '−' + cost(best.q - x.q) : 'best'}</span><small>wins ${pct(x.w)}<span class="more">, gammon ${pct(x.g)}</span></small></button>`).join('')}</div>`);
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
    cardAction(a, b) {
      if (a === 'hint-ok') return this.hint(true);
      if (a === 'hint-no') { this.card(''); return this.refresh(); }
      if (a.startsWith('hint-') && this.hinted) return a === 'hint-play' ? this.playHint(this.hintAt || 0) : this.pickHint(+a.slice(5));
      if (a === 'coach-show') { this.s.helped = 1; while (this.m.undo()); this.view.show(this.m.board, { glide: true }); this.view.useDice(this.s.turn, this.s.left); this.refresh(); return this.pickHint(0); }
      if (a === 'coach-keep') return this.commit();
      if (a === 'resign-ok') { this.m.resign(this.s.turn, this.offer); return this.advance(); }
      if (a === 'resign-no') { this.card(''); return this.advance(); }
      if (a === 'auto') { this.auto = !this.auto; this.refresh(); if (this.auto && !this.busy) this.advance(); return; }
      if (a === 'next-game') return this.app.nextGame();
      if (a === 'result') return this.app.result();
      if (a.startsWith('rev-')) return this.reviewAction(a.slice(4), b);
    }

    // ---- drawing the current state
    refresh() { this.plates(); this.center(); this.mark(); this.info(); this.app.tools(); }
    mark() {
      const v = this.view, s = this.s;
      if (!v.g || this.rev) return;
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
      const on = !this.busy && !this.rev && !this.auto && s.turn >= 0 && this.human(who);
      const done = on && s.phase === 'move' && this.m.canFinishTurn() && s.steps.length;
      const text = !on ? '' : s.phase === 'roll' ? 'Roll' : done ? 'Done' : s.phase === 'double' ? 'Take' : '';
      main.hidden = !text; if (text) main.textContent = text;
      main.classList.toggle('ready', text === 'Roll');
      un.hidden = !(on && s.phase === 'move' && s.steps.length);
      alt.hidden = !(on && (s.phase === 'double' || (s.phase === 'roll' && this.m.canDouble())));
      alt.textContent = s.phase === 'double' ? 'Drop' : 'Double';
      C.classList.toggle('flip', who !== this.view.viewer);
      C.classList.toggle('solo', !un.hidden && !text);
    }
    plates(now) {
      const s = this.s, b = this.rev && this.rev.board ? this.rev.board : this.m.board, v = this.view;
      for (const p of [0, 1]) {
        const el = $(p === v.viewer ? 'plate0' : 'plate1'), turn = s.phase === 'double' ? 1 - s.turn : s.turn, on = s.phase !== 'over' && turn === p && !this.rev;
        const need = this.m.away(p), think = on && !this.human(p);
        const sub = think ? '<span class="dots" role="status" aria-label="thinking"><i></i><i></i><i></i></span>' : R.offCount(b, p) ? `${R.offCount(b, p)} off` : on ? (this.name(p) === 'You' ? 'your turn' : 'to play') : '';
        const bot = s.mode === 'bot' && p !== s.you, html = `<i class="chip${bot ? ' av' : ''}" style="--chip:var(--${bot ? 'avatar' : `face${p}`})">${bot ? `<i style="--chip:var(--face${p})"></i>` : ''}</i><div class="who">${esc(this.name(p))}<small>${sub}</small></div><div class="pip" title="Pips: how far this side still has to go"><b>${this.shown[p]}</b><span>pips</span></div><div class="score">${s.length ? `<b>${s.score[p]}</b><span> of ${s.length}</span>` : `<b>${s.score[p]}</b><span> pts</span>`}</div>`;
        if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; }
        el.classList.toggle('on', on);
        el.setAttribute('aria-label', `${this.name(p)}: ${plural(R.pips(b, p), 'pip')} to go, ${plural(s.score[p], 'point')}${s.length ? `, needs ${need}` : ''}`);
      }
      $('match').innerHTML = s.length ? `<b>${s.crawford ? 'Crawford game' : `Match to ${s.length}`}</b>You need ${this.m.away(v.viewer)}` : `<b>Unlimited</b>Game ${s.gameNo}`;
      if (s.mode === 'two' && s.length) $('match').innerHTML = `<b>${s.crawford ? 'Crawford game' : `Match to ${s.length}`}</b>Game ${s.gameNo}`;
      const goal = [0, 1].map((p) => R.pips(b, p));
      if (now) { this.shown = goal; clearInterval(this.count); return; }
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
      if (this.hinted || this.rev || c.querySelector('[data-do^=resign],[data-do^=coach],[data-do=hint-ok]')) return;
      const l = this.lastMove, mine = s.turn >= 0 && this.human(s.phase === 'double' ? 1 - s.turn : s.turn);
      if (s.phase === 'double' && mine) return this.card(`<h3>${esc(this.verb(s.turn, 'double', 'doubles'))} to ${s.cube * 2}</h3><p>Take, and the game is worth ${s.cube * 2}. Drop, and you lose ${plural(s.cube, 'point')} now.</p>`);
      const finish = s.phase !== 'over' && s.phase !== 'opening' && s.mode === 'bot' && R.isRace(this.m.board) && R.allHome(this.m.board, 0) && R.allHome(this.m.board, 1);
      if (finish) return this.card(`<p>${this.auto ? 'Finishing the bear-off for you.' : 'No more contact.'}</p><div class="row"><button class="btn slim" data-do="auto">${this.auto ? 'Stop' : 'Finish for me'}</button></div>`);
      if (l && s.log.includes(l) && s.phase !== 'over' && !this.human(l.p) && mine && !s.steps.length) return this.card(`<p><span class="dim">${esc(this.name(l.p))} rolled ${l.d.join('-')}</span><br><b>${esc(R.notation(l.steps))}</b></p>`);
      if (s.phase === 'move' && mine && !s.steps.length && s.log.length < 2 && S.moves === 'choose') return this.card('<p class="dim">Tap a glowing checker, then where it goes. Or drag it. Tap the dice to swap their order.</p>');
      if (!c.querySelector('.keep')) this.card('');
    }

    // ---- the end of a game
    async over(run) {
      const s = this.s, r = s.result, won = this.name(r.winner) === 'You' || s.mode === 'two';
      this.auto = false; this.view.setCube({ offer: false });
      this.card('<div class="row" style="margin:0"><button class="btn slim pri" data-do="result">See result</button></div>');
      const fresh = !r.saved;
      if (fresh) {
        r.saved = 1; r.at = Date.now();
        if (s.mode === 'bot') Store.addGame({ t: r.at, lvl: s.level, len: s.length, won: r.winner === s.you, pts: r.points, kind: r.kind, how: r.how, match: r.matchOver }, s.rolls, s.you);
        if (s.mode === 'bot') this.app.award(s);
        this.save();
      }
      await this.pause(r.how === 'off' ? 650 : 900); if (run !== this.run) return;
      if (fresh) Sound.play(won ? 'win' : 'lose');
      this.app.result();
    }

    // ---- review
    review(s) {
      this.run++; this.busy = false; this.note('');
      const v = this.view;
      this.rev = { s, list: s.log.filter((r) => ['move', 'double', 'take', 'drop'].includes(r.t)), i: 0 };
      v.setCube({ offer: false }); v.clearMarks();
      this.center(); this.app.tools();
      const first = this.rev.list.findIndex((r) => this.bad(r));
      this.rev.i = Math.max(0, first);
      this.showReview();
    }
    bad(r) { const a = r.a, e = a && this.human(r.p) ? Math.max(a.err || 0, a.nc || 0) : 0; return e >= BLUNDER ? 2 : e >= MISTAKE ? 1 : 0; }
    step(d) { const v = this.rev; const i = v.i + d; if (i < 0 || i >= v.list.length) return; v.i = i; Sound.play('tick'); this.showReview(); }
    showReview() {
      const { s, list, i } = this.rev, r = list[i], v = this.view, a = r.a, move = r.t === 'move';
      const src = move ? r : r.t === 'double' ? r : list[i - 1] || r;
      const b = this.rev.board = unpack(src.b);
      v.clearArrows(); v.clearMarks(); v.clearDice();
      v.show(b, { glide: true });
      this.plates(true);
      v.setCube({ show: s.cubeOn && s.length !== 1, value: r.t === 'move' ? src.c.cube : src.c.cube * 2, owner: r.t === 'move' ? src.c.owner : -1, offer: r.t !== 'move' });
      let body = '';
      if (move) {
        v.setDice(r.p, R.diceList(...r.d));
        const best = a && a.top[0], off = a && a.err >= 0.005;
        if (r.steps.length) v.arrows(r.p, b, r.steps, off ? 'yours' : 'best');
        if (off) v.arrows(r.p, b, best.s, 'best');
        body = `<p>${esc(this.verb(r.p, 'rolled', 'rolled'))} ${r.d.join('-')}: <b class="${off && a.err >= MISTAKE ? 'bad' : ''}">${esc(R.notation(r.steps))}</b>${off ? ` <span class="${a.err >= MISTAKE ? 'bad' : 'dim'}">−${cost(a.err)}</span>` : a && !a.forced ? ' <span class="good">best</span>' : ''}</p>`;
        if (off) body += `<p>Better: <b class="good">${esc(R.notation(best.s))}</b></p>`;
        if (a) body += `<p class="dim">${pct(a.w)} to win${a.luck > 0.25 ? '. A lucky roll' : a.luck < -0.25 ? '. An unlucky roll' : ''}</p>`;
        if (a && a.nc >= MISTAKE) body += `<p class="bad">Should have doubled first: −${cost(a.nc)}</p>`;
      } else {
        body = `<p><b>${esc(r.t === 'double' ? this.verb(r.p, 'double', 'doubles') : r.t === 'take' ? this.verb(r.p, 'take', 'takes') : this.verb(r.p, 'drop', 'drops'))}</b>${a ? (a.err >= 0.005 ? ` <span class="bad">−${cost(a.err)}</span>` : ' <span class="good">correct</span>') : ''}</p>${a ? `<p class="dim">${pct(a.w)} to win</p>` : ''}`;
      }
      const any = list.some((x) => this.bad(x)), n = list.length;
      const arrow = (d) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
      this.card(`<div class="hd"><h3>Move ${i + 1} of ${n}</h3><button class="btn slim" data-do="rev-exit">Close</button></div><div class="track" role="group" aria-label="All moves">${list.map((x, k) => (n > 70 && !this.bad(x) && k !== i && k % 2 ? '' : `<button data-do="rev-go" data-k="${k}" class="m${this.bad(x)}${k === i ? ' now' : ''}" tabindex="-1" aria-label="Move ${k + 1}"></button>`)).join('')}</div><div class="rev">${body}</div><div class="nav"><button class="btn slim" data-do="rev-back" aria-label="Previous move" ${i ? '' : 'disabled'}>${arrow('M15 5l-7 7 7 7')}</button><button class="btn slim" data-do="rev-on" aria-label="Next move" ${i < n - 1 ? '' : 'disabled'}>${arrow('M9 5l7 7-7 7')}</button>${any ? '<button class="btn slim pri" data-do="rev-bad">Next mistake</button>' : ''}</div>`);
      this.say(`Move ${i + 1}`);
    }
    reviewAction(a, b) {
      const v = this.rev;
      if (!v) return;
      if (a === 'go') { v.i = +b.dataset.k; return this.showReview(); }
      if (a === 'back') return this.step(-1);
      if (a === 'on') return this.step(1);
      if (a === 'bad') { const n = v.list.length; for (let k = 1; k <= n; k++) { const j = (v.i + k) % n; if (this.bad(v.list[j])) { v.i = j; break; } } return this.showReview(); }
      if (a === 'exit') this.endReview();
    }
    endReview() {
      this.rev = null; const v = this.view;
      v.clearArrows(); v.clearMarks(); v.clearDice();
      v.show(this.m.board, { glide: true }); v.setCube({ value: this.s.cube, owner: this.s.owner, offer: false });
      this.shown = [0, 1].map((p) => R.pips(this.m.board, p));
      this.refresh();
      this.card('<div class="row" style="margin:0"><button class="btn slim pri" data-do="result">See result</button></div>');
      this.app.result();
    }

    key(e) {
      if (!this.m || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (this.rev) { if (k === 'arrowright') this.step(1); else if (k === 'arrowleft') this.step(-1); else if (k === 'escape') this.endReview(); else return; return e.preventDefault(); }
      const onButton = e.target.closest && e.target.closest('button');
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
  root.BG.util = { $, esc, plural, pct, cost, wait, KIND, MISTAKE, BLUNDER };
})(self);
