// The board during an online match, and while watching a game that somebody else has played.
// js/play.js runs a match between a person and the computer. Here the other side's actions
// arrive from js/online.js instead, already checked, and are shown one after the other.
(function (root) {
  const { Rules: R, Online: O, Sound, Store, unpack, Finale } = root.BG;
  const { $, esc, plural, wait } = root.BG.util;
  const S = Store.settings, F = () => root.BG.Friend;
  const KIND = { 1: 'a single game', 2: 'a gammon', 3: 'a backgammon' };

  class Play extends root.BG.Play {
    get far() { return !!this.m && this.s.mode === 'friend' && !this.rev; } // an online match is on the board
    get room() { return F().room; }
    get foe() { return this.app.level('friend').name; }

    start(m) {
      this.app.el.classList.toggle('far', m.s.mode === 'friend');
      if (m.s.mode !== 'friend') return super.start(m);
      if (!this.room || !this.room.cur || !this.room.core || this.room.status === 'invited') return F().back(); // the match went away while something else was on the screen
      if (!this.L || this.L.m !== m || this.L.acts !== this.room.acts) { this.L = F().table(); m = this.L.m; }
      try { sessionStorage.setItem('backgammon.playing', 'friend'); } catch (_) { /* fine without */ }
      this.hold = m.s.phase === 'over'; this.sig = ''; this.asked = 0; this.lastMove = m.s.log.filter((r) => r.t === 'move').pop() || null;
      super.start(m);
    }
    stop() { this.showing = false; this.app.el.classList.remove('far'); super.stop(); }
    save() {
      if (!this.m || this.s.mode !== 'friend') return super.save();
      if (!this.rev && this.L && this.L.m === this.m && this.room && this.room.cur) this.room.shown(this.L); // its own place: the match against the computer is left alone
    }
    advance() { return this.far ? this.live() : super.advance(); }

    // Something changed in the room. Only what matters to the board may disturb it.
    news() {
      if (!this.far || this.showing || this.acting) return;
      if (!this.room || !this.room.cur) return;
      const now = this.mark2();
      if (now !== this.sig) this.live(); else this.refresh2();
    }
    mark2() { const r = this.room; return JSON.stringify([r.epoch, r.acts.map((a) => a.length), r.status, r.synced, r.refused]); }
    refresh2() { this.plates(); this.info(); }

    // Play everything that has happened since the board was last looked at, then wait for whoever is next.
    async live(on) {
      const run = ++this.run, room = this.room;
      if (!room || !room.cur) return;
      if (this.L.acts !== room.acts) return this.app.enter((this.L = F().table()).m); // the lists were replaced: another device of mine went on with the match
      this.sel = null; this.queue = []; this.busy = true; this.showing = true; clearTimeout(this.slow);
      this.refresh();
      if (this.s.phase === 'over' && !on) this.hold = true; // the result is shown before anything that followed it
      for (let e; !this.hold && (e = this.L.step());) {
        await this.tell(e, run); if (run !== this.run) return;
        this.save();
        if (this.s.phase === 'over' && e.k !== 'game') this.hold = true;
      }
      this.showing = false; this.sig = this.mark2();
      if (this.hold) { this.busy = false; return this.over(run); }
      this.busy = !this.mine();
      this.waited = Date.now();
      this.refresh();
      if (this.busy) { this.slow = setTimeout(() => { if (run === this.run) this.info(); }, 4200); return; }
      const s = this.s;
      if (s.phase === 'roll' && S.autoRoll && !this.m.canDouble()) { await this.pause(260); if (run === this.run) this.roll(); } else if (s.phase === 'move' && !this.L.offer) this.humanMove(run);
    }
    mine() { const L = this.L, w = L.waits(), r = this.room; return !L.done && r.synced && !r.refused && r.status === 'play' && w.p === this.s.you && ['offer', 'double', 'roll', 'move'].includes(w.what); }

    // One thing that happened, on the board. The match itself is already past it.
    async tell(e, run) {
      const s = this.s, v = this.view, p = e.p, me = p === s.you, gone = () => run !== this.run, name = esc2(this.name(p));
      if (e.k === 'game') {
        this.lastMove = null; v.clearDice(); v.clearMarks(); v.show(this.m.board, { glide: true });
        v.setCube({ show: s.cubeOn && s.length !== 1 && !s.crawford, value: 1, owner: -1, offer: false }); this.plates();
      } else if (e.k === 'open') {
        v.clearDice();
        this.note(s.crawford ? 'Crawford game: no doubling' : s.length && !s.games.length ? `First to ${s.length}` : `Game ${s.gameNo}`);
        await this.pause(900); if (gone()) return; this.note('');
        for (const [a, b] of e.tries) {
          await Promise.all([v.setDice(0, [a], { roll: true }), v.setDice(1, [b], { roll: true })]); if (gone()) return;
          if (a === b) { this.note('A tie. Roll again'); await this.pause(900); if (gone()) return; this.note(''); }
        }
        this.note(this.verb(s.turn, 'start', 'starts'));
        await this.pause(950); if (gone()) return;
        this.note(''); v.clearDice(); await v.setDice(s.turn, s.left);
      } else if (e.k === 'roll') {
        v.clearMarks(); v.clearArrows(); this.card(''); v.clearDice(1 - p);
        await v.setDice(p, s.left.length ? s.left : R.diceList(...e.d), { roll: true }); if (gone()) return;
        this.say(`${this.verb(p, 'roll', 'rolls')} ${e.d.join(' ')}`);
        if (!me) await this.pause(320);
      } else if (e.k === 'move') {
        const r = e.rec, start = unpack(r.b), end = unpack(r.e);
        if (R.key(v.board) !== R.key(end)) {
          if (R.key(v.board) !== R.key(start)) v.show(start);
          const left = R.diceList(...r.d).sort((x, y) => y - x);
          for (const x of r.steps) { await v.move(p, x); if (gone()) return; left.splice(left.indexOf(x.die), 1); v.useDice(p, left); await this.pause(110); if (gone()) return; }
        }
        this.lastMove = r; this.plates();
        if (!me) this.say(`${name} played ${R.notation(r.steps)}`);
        if (s.phase !== 'over') v.dimDice(p);
        if (!r.steps.length && !me) { this.note(`${name} can’t move`); await wait(1400); if (gone()) return; this.note(''); } else if (!me) await this.pause(260);
      } else if (e.k === 'skip') {
        v.clearDice(p); this.plates();
        this.note(me ? 'No roll: you can’t move' : `No roll: ${name} can’t move`);
        await wait(s.log.slice(-4, -1).some((r) => r.t === 'skip') ? 800 : 1500); if (gone()) return; this.note('');
      } else if (e.k === 'double') {
        Sound.play('cube'); v.setCube({ value: s.cube * 2, owner: -1, offer: true });
        if (!me) { this.say(`${name} doubles to ${s.cube * 2}`); await this.pause(500); }
      } else if (e.k === 'take') {
        Sound.play('cube'); v.setCube({ value: s.cube, owner: s.owner, offer: false });
        if (!me) { this.note(`${name} takes`); await this.pause(1100); if (gone()) return; this.note(''); }
      } else if (e.k === 'drop') {
        v.setCube({ value: s.cube, owner: s.owner, offer: false });
        if (!me) { this.note(`${name} drops`); await this.pause(1100); if (gone()) return; this.note(''); }
      } else if (e.k === 'refuse' && !me) { this.note(`${name} plays on`); await this.pause(1300); if (gone()) return; this.note(''); } else if (e.k === 'resign' && !me) { this.note(`${name} resigns`); await this.pause(1300); if (gone()) return; this.note(''); }
    }

    // ---- what the player does here goes into their list first, and is shown from there
    act(a) {
      if (a[0] === 'g' && this.s.steps.length) { while (this.m.undo()); this.view.show(this.m.board); this.view.useDice(this.s.turn, this.s.left); } // checkers already moved go back first
      this.acting = true; // the room reports my own action too: it is shown once, from here
      const ok = this.room.act(a); this.acting = false;
      if (ok) return this.live();
      this.busy = true; this.sig = ''; return this.news();
    }
    roll() { if (!this.far) return super.roll(); if (!this.busy && this.s.phase === 'roll') return this.act('r'); }
    skip(run) { return this.far ? this.act('s') : super.skip(run); }
    double() { return this.far ? this.act('d') : super.double(); }
    answer(yes) { return this.far ? this.act(yes ? 't' : 'x') : super.answer(yes); }
    commit() {
      if (!this.far) return super.commit();
      const a = O.write(this.s.steps);
      this.tip = ''; this.hinted = null; this.ended = Date.now();
      this.view.clearArrows(); this.view.clearMarks();
      return this.act(a);
    }
    hint(sure) { return this.far ? undefined : super.hint(sure); } // nobody helps during an online match
    cardAction(a) {
      if (a === 'far-y' || a === 'far-n') return this.busy ? undefined : this.act(a.slice(4));
      if (a.startsWith('far-')) return F().go(a === 'far-page' ? 'friend' : 'friend-quit');
      return super.cardAction(a);
    }
    main() { if (this.far && this.L.offer) return; super.main(); }
    center() {
      super.center();
      if (this.far && this.L && this.L.offer) for (const id of ['c-main', 'c-undo', 'c-alt']) $(id).hidden = true; // the offer to resign is answered on the card
    }
    active() { return super.active() && !(this.far && this.L.offer); }

    // ---- words beside the board
    plates(now) {
      super.plates(now);
      if (!this.far) return;
      const s = this.s, offer = this.L && this.L.offer, turn = s.phase === 'over' || (this.room && ['ended', 'fault'].includes(this.room.status)) ? -1 : offer ? 1 - offer.p : s.phase === 'double' ? 1 - s.turn : s.turn;
      for (const p of [0, 1]) { // no dots: nobody is calculating. And an offer to resign waits for the other side
        const e = $(p === s.you ? 'plate0' : 'plate1'), small = e.querySelector('.who small'), off = R.offCount(this.m.board, p), t = off ? `${off} off` : turn !== p ? '' : p === s.you ? 'your turn' : offer || s.phase === 'double' ? 'to answer' : 'to play';
        if (small && small.textContent !== t) small.textContent = t;
        e.classList.toggle('on', turn === p);
      }
      const need = this.m.away(s.you);
      $('match').innerHTML = s.length ? `<b>${s.crawford ? 'Crawford game' : `Match to ${s.length}`}</b>You need ${need}` : `<b>Unlimited</b>Game ${s.gameNo}`;
    }
    info() {
      if (!this.far) return super.info();
      const s = this.s, L = this.L, r = this.room, st = r.status, name = esc(this.foe), box = (h, p = '', b = '') => this.card(`${h ? `<h3>${h}</h3>` : ''}${p}${b ? `<div class="row">${b}</div>` : ''}`);
      const btn = (a, t, pri) => `<button class="btn slim${pri ? ' pri' : ''}" data-do="far-${a}">${t}</button>`;
      if (this.hold && s.phase === 'over') return super.info();
      if (this.showing) return undefined;
      if (st === 'fault') return box('This match can’t go on', `<p>${esc(F().fault(r.fault, true))}</p>`, btn('quit', 'End it', 1));
      if (st === 'ended') { const by = L.ended ? L.ended.by : s.you; return box('The match has ended', `<p>${by < 0 ? 'The sealed dice for this session are used up.' : by === s.you ? 'You ended it here.' : `${name} ended it here.`} ${F().scoreLine(s)}</p>`, btn('page', 'Leave', 1)); }
      if (r.refused) return box('Not saved', `<p>${F().REFUSED}</p>`);
      const off = r.trouble ? '<p class="far-off">No connection. It goes on by itself once it is back.</p>' : '';
      if (L.offer && L.offer.p !== s.you) { const k = L.offer.kind, n = L.worth(L.offer.p, k); return box(`${name} offers to resign`, `<p>${cap(KIND[k])}: ${plural(n, 'point')} to you.</p>${off}`, btn('y', 'Accept', 1) + btn('n', 'Play on')); }
      if (this.mine()) {
        if (off && s.phase !== 'double') return box('', off.replace('It goes on by itself once it is back.', 'You can play your turn. It is sent once the connection is back.'));
        return super.info();
      }
      if (!r.synced) return box('', off || '<p class="dim">Connecting…</p>');
      const w = L.waits(), long = Date.now() - this.waited > 4000;
      if (L.offer) return box('You offered to resign', `<p>${name} can accept, or play on.</p>${off}`);
      if (w.what === 'link' || w.what === 'open') return box('', off || (long ? `<p><b>Waiting for ${name}</b></p><p class="dim">This roll needs both of you. It comes when ${name} has this page open.</p>` : '<p class="dim">Rolling…</p>'));
      return box('', `<p><b>Waiting for ${name}</b></p>${off || `<p class="dim">${esc(F().seen())}</p>`}`);
    }

    // ---- the end of a game
    async over(run) {
      if (!this.far) {
        const s = this.s, fresh = !s.result.saved, p = super.over(run);
        if (fresh && s.mode === 'bot') F().played(this.last);
        return p;
      }
      const s = this.s, r = s.result, won = r.winner === s.you, c = this.room.cur, first = (c.told || 0) < s.gameNo, known = this.room.priv.d.results.find((x) => x.id === `${c.mid}-${s.gameNo}`);
      c.told = Math.max(c.told || 0, s.gameNo);
      r.saved = 1; r.at = known ? known.at : Date.now();
      this.view.setCube({ offer: false }); this.info(); this.save();
      // For the record and the review it is a game like any other, with a friend in the computer's place.
      const { secret, print, ...rest } = s;
      if (!this.last || this.last.result.at !== r.at) this.last = { ...rest, mode: 'bot', level: 'friend', score: [...s.score], games: s.games.slice() };
      if (first) Store.archive(this.last);
      this.studyRest(this.last);
      if (first) {
        await this.pause(r.how === 'off' ? (won ? 350 : 650) : 900); if (run !== this.run) return;
        Sound.play(won ? 'win' : 'lose');
        if (won) { await Finale.win(this.view, r.winner, this.app.headline(s)); if (run !== this.run) return; }
      }
      this.app.result(); F().result();
    }
    judged(s) { super.judged(s); if (s.mode === 'bot' && s.level !== 'friend' && s.result) F().judged(s); }
    next() { // on to the next game, which may have begun already
      this.hold = false; this.live(true);
    }
  }
  const esc2 = (t) => String(t); // for note() and say(), which set text, not markup
  const cap = (t) => t[0].toUpperCase() + t.slice(1);
  root.BG.Play = Play;

  // Watching one finished game: the tournament's watch screen, with a game from a record.
  // names[p] is who played; `you` is the side at the bottom.
  class GameWatch extends root.BG.Watch {
    constructor(app, game, names, kind, back) {
      const r = game.result;
      super({ app, speed: GameWatch.speed || 0, hall: {}, name: () => names[r.winner], how: (g) => root.BG.CupUI.how(g), kind: () => kind, stake: () => (!game.length ? 'Unlimited play' : game.length === 1 ? 'One game' : `Match to ${game.length}`) },
        { id: 'x', n: game.length, p: [1, 2], won: 1, game, who: names, games: [{ w: names[r.winner] === 'You' ? 0 : 1, pts: r.points, how: r.how, kind: r.kind, cube: r.cube }] }, 0, back);
    }
    get names() { return this.mt.who; }
    get label() { return `Game ${this.mt.game.gameNo || 1}`; }
    get decides() { const g = this.mt.game; return g.length > 1 && g.result.matchOver; }
    get bar() { return `<button data-go="cup-unwatch">${root.BG.App.icon('x')}Leave</button>`; } set bar(_) { /* ours */ }
    load() {
      const g = this.mt.game, v = this.view;
      this.k = 0; this.i = 0; this.tok++; this.counted = false; this.rush = false;
      this.log = g.log; this.crawford = g.crawford;
      const w = g.result.winner, score = g.score.slice(); // the score before this game: count back from the one after it
      score[w] = this.before(g, w);
      this.play.m = new root.BG.Match({ saved: { ...g, score, levels: this.names.map((n, p) => (n === 'You' ? 'you' : p === g.you ? 'friend' : g.level)), mode: 'two' } });
      v.viewer = v.mover = g.you || 0; v.setSides(g.side === 'dark' ? [1, 0] : [0, 1]);
      this.ui.app.avatar(this.play.s); this.start();
      return true;
    }
    before(g, w) { return g.was ? g.was[w] : Math.max(0, g.score[w] - g.result.points); }
    start() { super.start(); if (!this.mt.game.cubeOn) this.view.setCube({ show: false }); }
    finish() {
      const g = this.mt.game, w = g.result.winner, s = this.play.m.s;
      if (!this.counted) { this.counted = true; s.score[w] = g.score[w]; }
      this.turn(-1); this.play.plates(); this.say(); this.play.noise('tick');
    }
    action(a) { super.action(a); GameWatch.speed = this.speed; }
  }
  root.BG.GameWatch = GameWatch;
})(self);
