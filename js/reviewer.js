// The game review on screen: first a report, then the game move by move on the
// board with a badge on every move, the coach's comment, the best move, and a
// second try at the mistakes. All judgement comes from review.js.
(function (root) {
  const { Rules: R, Match, unpack, Store, Sound, Review: V } = root.BG;
  const { $, esc, plural, pct } = root.BG.util;
  const badge = (c, size = '') => `<i class="bdg ${size}" style="--c:${V.CLASSES[c].color}" aria-hidden="true">${V.CLASSES[c].mark}</i>`;
  const signed = (x) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(1)}`;
  const PHASE = { opening: 'Opening', middle: 'Middle game', race: 'Race' };

  class Reviewer {
    // `game` is a finished match state of its own; `back` is where leaving leads.
    constructor(play, game, back) {
      Object.assign(this, { play, game, back, at: -1, best: false, tok: 0, drill: null, board: null });
      this.me = game.mode === 'bot' ? game.you : 0;
      this.app = play.app; this.view = play.view; this.kept = play.m;
      play.run++; play.busy = false; play.auto = false; play.sel = null; play.hinted = null; play.practice = null;
      play.rev = this; play.m = this.m = new Match({ saved: game });
      play.note(''); play.card('');
      const v = this.view;
      v.speed = play.speed; v.sound = play.noise; v.viewer = this.me;
      v.setSides(game.side === 'dark' ? [1, 0] : [0, 1]);
      this.app.screen = 'play'; this.app.el.dataset.screen = 'play'; this.app.avatar(game);
      v.clearDice(); v.clearArrows(); v.clearMarks(); v.hot.classList.remove('live'); v.focusable(0, []);
      this.board = unpack(game.board); v.show(this.board); this.cube(null);
      play.plates(true); play.center();
      this.summary();
      play.studyRest(game);
    }
    get two() { return this.game.mode === 'two'; }
    name(p) { return this.play.name(p); }
    coach(p) { return this.two && !this.game.levels ? 'You' : this.name(p); } // with two players the coach speaks to whoever moved

    // ---- the report
    summary() {
      const g = this.game, left = this.play.todo(g);
      if (left) {
        const all = g.log.filter((r) => ['move', 'double', 'take', 'drop'].includes(r.t)).length;
        if (this.app.sheetIs('review-wait')) { $('rv-bar').style.width = `${(1 - left / all) * 100}%`; $('rv-left').textContent = `${plural(left, 'move')} to go`; return; }
        this.app.open('Game review', `<div id="review-wait"><p>Going over every move by both sides.</p><i class="bar wide-bar"><i id="rv-bar" style="width:${(1 - left / all) * 100}%"></i></i><p class="dim" id="rv-left">${plural(left, 'move')} to go</p></div>`, '<button class="btn fill" data-go="rev" data-a="exit">Leave</button>', true);
        return;
      }
      const r = this.rep = this.rep || V.report(g, this.me, this.app.levels()), y = r.you, t = r.them, me = this.me, bad = this.mine();
      const col = (s, p) => `<div class="rv-side"><span class="rv-who"><i class="chip" style="--chip:var(--face${p})"></i>${esc(this.name(p))}</span><b>${s.acc === null ? '–' : s.acc.toFixed(1)}</b><span>accuracy</span>${s.like && s.n >= 10 ? `<small>Played like ${s.like.rating}</small>` : ''}</div>`;
      const row = (k) => (y.counts[k] || t.counts[k] ? `<tr><th scope="row">${V.CLASSES[k].name}</th><td>${y.counts[k]}</td><td>${badge(k)}</td><td>${t.counts[k]}</td></tr>` : '');
      const swing = r.turn && Math.abs(r.turn.d) >= 0.12 ? r.events[r.turn.i] : null, won = g.result.winner;
      this.app.open('Game review', `<p class="rv-verdict">${esc(this.two ? `${this.name(won)} won. ${this.closer(y, t)}` : V.verdict(g, r, (p) => this.name(p)))}</p>
        <div class="rv-head"><div class="rv-top">${col(y, me)}${col(t, 1 - me)}</div>
        <div><span class="lab">${this.two ? `${esc(this.name(0))}’s` : 'Your'} winning chances</span>${this.graph(true)}</div></div>
        ${swing ? `<button class="rv-swing" data-go="rev" data-a="goto-${swing.i}">${badge(swing.cls || 'forced')}<span><b>Turning point</b>${esc(this.title(swing))}, from ${pct(swing.w - r.turn.d)} to ${pct(swing.w)}</span></button>` : ''}
        <table class="rv-table"><thead><tr><th><span class="sr">Kind of move</span></th><th scope="col">${esc(this.name(me))}</th><td></td><th scope="col">${esc(this.name(1 - me))}</th></tr></thead><tbody>${Object.keys(V.CLASSES).map(row).join('')}</tbody></table>
        <div><span class="lab">Accuracy by stage</span><table class="rv-table"><tbody>${r.phases.map((x) => `<tr><th scope="row">${PHASE[x.key]}</th><td>${x.you === null ? '–' : x.you.toFixed(0)}</td><td></td><td>${x.them === null ? '–' : x.them.toFixed(0)}</td></tr>`).join('')}<tr><th scope="row">Luck, in points</th><td>${signed(y.luck)}</td><td></td><td>${signed(t.luck)}</td></tr></tbody></table></div>
        <p class="dim">Accuracy compares each choice with the best one the computer found. Forced moves do not count. Luck is how much better your rolls were than average.</p>`,
      `<button class="btn fill" data-go="rev" data-a="exit">Leave</button>${bad.length ? `<button class="btn fill" data-go="rev" data-a="drill">Retry ${plural(bad.length, 'mistake')}</button>` : ''}<button class="btn pri fill" data-go="rev" data-a="start">${this.at < 0 ? 'Start review' : 'Back to the board'}</button>`, true);
      this.wireGraph($('sheet').querySelector('.gr'));
    }
    closer(y, t) { return y.acc === null || t.acc === null ? '' : Math.abs(y.acc - t.acc) < 1.5 ? `${this.game.levels ? 'They' : 'You'} both played about equally well.` : `${this.name(y.acc > t.acc ? 0 : 1)} played the more accurate game.`; }
    mine() { return this.rep.events.filter((e) => e.kind === 'move' && V.CLASSES[e.cls] && V.CLASSES[e.cls].bad && (this.two || e.p === this.me)).map((e) => e.i); }

    // ---- winning chances over the game
    points() { let w = 0.5; return this.rep.events.map((e) => { if (e.w !== null) w = e.w; return w; }); }
    graph(big) {
      const p = this.points(), n = Math.max(1, p.length - 1), x = (i) => (i / n) * 100, line = p.map((w, i) => `${x(i).toFixed(2)},${((1 - w) * 100).toFixed(1)}`).join(' ');
      const dots = this.rep.moments.map((i) => { const e = this.rep.events[i]; return `<i class="dot" style="left:${x(i)}%;top:${(1 - p[i]) * 100}%;--c:${V.CLASSES[e.cls || 'forced'].color}"></i>`; }).join('');
      return `<div class="gr${big ? ' big' : ''}" role="slider" tabindex="0" aria-label="Winning chances, move by move" aria-valuemin="1" aria-valuemax="${p.length}" aria-valuenow="1"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path class="mid" d="M0 50H100"/><polygon points="0,100 ${line} 100,100"/><polyline points="${line}"/></svg>${dots}<i class="cur" hidden></i><span class="tip" hidden></span></div>`;
    }
    wireGraph(g) {
      if (!g) return;
      const p = this.points(), n = Math.max(1, p.length - 1), cur = g.querySelector('.cur'), tip = g.querySelector('.tip'), big = g.classList.contains('big');
      const idx = (e) => { const r = g.getBoundingClientRect(); return Math.max(0, Math.min(p.length - 1, Math.round(((e.clientX - r.left) / r.width) * n))); };
      const show = (i) => {
        const e = this.rep.events[i], f = i / n;
        tip.hidden = false; tip.innerHTML = `<b>${pct(p[i])}</b> ${esc(this.title(e))}`; tip.style.left = f * 100 + '%'; tip.style.transform = `translateX(${-f * 100}%)`;
        if (big) { cur.hidden = false; cur.style.left = f * 100 + '%'; }
      };
      const hide = () => { tip.hidden = true; if (big) cur.hidden = true; };
      let down = false;
      g.onpointermove = (e) => { const i = idx(e); show(i); if (down && !big && i !== this.at) this.go(i, false); };
      g.onpointerleave = hide;
      g.onpointerdown = (e) => { down = true; g.setPointerCapture(e.pointerId); show(idx(e)); if (!big) this.go(idx(e), false); };
      g.onpointercancel = () => { down = false; hide(); };
      g.onpointerup = (e) => { down = false; hide(); if (big) this.action(`goto-${idx(e)}`); };
      let k = 0;
      if (big) g.onkeydown = (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { k = Math.max(0, Math.min(p.length - 1, k + d)); show(k); g.setAttribute('aria-valuenow', k + 1); g.setAttribute('aria-valuetext', `${this.title(this.rep.events[k])}, ${pct(p[k])}`); e.preventDefault(); } else if (e.key === 'Enter') this.action(`goto-${k}`); };
    }
    title(e) {
      const who = this.name(e.p), you = who === 'You';
      if (e.kind === 'move') return `${who}: ${e.rec.d.join('-')}, ${e.rec.steps.length ? R.notation(e.rec.steps) : 'no move'}`;
      if (e.kind === 'nodouble') return `${who} did not double`;
      return e.kind === 'double' ? `${who} ${you ? 'double' : 'doubles'} to ${e.rec.v}` : `${who} ${you ? e.kind : e.kind + 's'}`;
    }

    // ---- move by move
    frame() {
      this.framed = true;
      this.app.el.classList.add('reviewing'); this.app.fit(); this.app.tools();
      this.play.cardHtml = null;
      this.play.card(`<div class="rv"><div id="rv-graph">${this.graph(false)}</div><div class="rv-say" id="rv-say"></div><div class="rv-act" id="rv-act"></div><div class="rv-nav"><button class="btn slim" data-do="rev-prev" aria-label="Previous move">‹</button><button class="btn slim" data-do="rev-key" id="rv-key">Key move</button><button class="btn slim pri" data-do="rev-next" aria-label="Next move">›</button></div></div>`);
      this.wireGraph($('card').querySelector('.gr'));
    }
    async go(i, animate = true) {
      const ev = this.rep.events;
      if (i < 0 || i >= ev.length) return;
      this.stopTry();
      this.at = i; this.best = false;
      if (!this.framed) this.frame();
      this.say(); this.draw(animate);
    }
    cube(c, offer = false, owner) {
      const g = this.game, show = g.cubeOn && g.length !== 1 && !(c ? c.crawford : g.crawford);
      this.view.setCube({ show, value: c ? c.cube * (offer ? 2 : 1) : g.cube, owner: offer ? -1 : owner !== undefined ? owner : c ? c.owner : g.owner, offer });
    }
    async draw(animate = true) {
      const e = this.rep && this.rep.events[this.at], v = this.view, r = e && e.rec, tok = ++this.tok, live = () => tok === this.tok && this.play.rev === this;
      if (!e) return;
      const on = animate && this.play.speed > 0 && !matchMedia('(prefers-reduced-motion: reduce)').matches;
      const rest = (ms) => new Promise((ok) => setTimeout(ok, ms * this.play.speed));
      v.clearMarks(); v.clearArrows();
      if (e.kind !== 'move') {
        const d = e.kind === 'take' || e.kind === 'drop' ? this.rep.events[this.at - 1].rec : r, taken = e.kind === 'take';
        v.clearDice(); this.set(unpack(d.b));
        if (taken) this.cube({ ...d.c, cube: d.c.cube * 2 }, false, e.p); else this.cube(d.c, e.kind !== 'nodouble');
        return;
      }
      const b = unpack(r.b), steps = this.best ? r.a.top[0].s : r.steps, end = R.clone(b);
      for (const s of steps) R.applyTo(end, e.p, s.from, s.to);
      this.cube(r.c); v.clearDice(1 - e.p);
      if (on && steps.length) {
        this.set(b); v.setDice(e.p, R.diceList(...r.d).sort((x, y) => y - x));
        await rest(280); if (!live()) return;
        for (const s of steps) { await v.move(e.p, s); if (!live()) return; await rest(60); if (!live()) return; }
      }
      this.set(end);
      v.setDice(e.p, R.diceList(...r.d).sort((x, y) => y - x)); v.dimDice(e.p);
      v.trail(e.p, steps);
      if (steps.length) { const c = this.best ? 'best' : e.cls || 'forced'; v.badge(e.p, steps[steps.length - 1].to, badge(c)); }
    }
    set(b) { this.board = b; this.view.show(b, { glide: true }); this.play.plates(); }

    say() {
      const e = this.rep.events[this.at], r = e.rec, a = r.a, c = this.best ? 'best' : e.cls || 'forced', K = V.CLASSES, you = this.two || e.p === this.me;
      const luck = e.kind === 'move' && a && Math.abs(a.luck || 0) >= 0.45 ? a.luck : 0;
      const move = this.best ? R.notation(a.top[0].s) : e.kind === 'move' ? (r.steps.length ? R.notation(r.steps) : 'No move') : { nodouble: 'No double', double: `Double to ${r.v}`, take: 'Take', drop: 'Drop' }[e.kind];
      const bad = !!(K[c] && K[c].bad), again = e.kind === 'move' && e.cls && K[e.cls].bad;
      const text = this.best ? `Best with ${r.d.join('-')}. It wins ${pct(a.top[0].w)} of the time, ${pct(a.top[0].g)} with a gammon.` : V.explain(e, (p) => this.coach(p));
      $('rv-say').innerHTML = `${this.head(c, K[c].name, `${this.name(e.p)}${e.kind === 'move' ? `, ${r.d.join('-')}` : ''}`, `${esc(move)}${bad && e.err >= 0.005 ? ` <span>−${e.err.toFixed(2)}</span>` : ''}`, e.w)}<p>${esc(text)}</p>${luck && !this.best ? `<p class="rv-luck ${luck > 0 === you ? 'good' : 'bad'}">${luck > 0 ? 'A very lucky roll' : 'A very unlucky roll'} (${signed(luck)})</p>` : ''}`;
      this.acts(again ? [['best', this.best ? 'As played' : 'Best move'], you && ['retry', 'Try again']] : []);
      $('rv-say').scrollTop = 0;
      const g = $('card').querySelector('.gr'), n = Math.max(1, this.rep.events.length - 1), cur = g.querySelector('.cur');
      cur.hidden = false; cur.style.left = (this.at / n) * 100 + '%';
      g.setAttribute('aria-valuenow', this.at + 1); g.setAttribute('aria-valuetext', `${this.title(e)}, ${pct(this.points()[this.at])}`);
      const w = this.points()[this.at];
      $('match').innerHTML = `<div class="ev" role="img" aria-label="${this.two ? esc(this.name(0)) : 'You'}: ${pct(w)} to win"><i style="height:${w * 100}%"></i><b>${pct(w)}</b></div>`;
      const nav = (k, off) => { const b = $('card').querySelector(`[data-do=rev-${k}]`); if (off && b === document.activeElement) $('card').querySelector('[data-do=rev-prev]').focus(); b.disabled = off; };
      nav('prev', this.at === 0); nav('next', this.at === this.rep.events.length - 1); nav('key', !this.drill && this.key1(1) === undefined);
      $('rv-key').textContent = this.drill ? 'Next mistake' : 'Key move';
    }
    head(c, name, who, move, w = null) { return `<div class="rv-h">${badge(c, 'lg')}<div><span><b>${name}</b> <small>${esc(who)}</small></span><b class="rv-m">${move}</b></div>${w === null ? '' : `<span class="rv-w">${pct(w)}</span>`}</div>`; }
    acts(list) { $('rv-act').innerHTML = list.filter(Boolean).map(([a, t, pri]) => `<button class="btn slim${pri ? ' pri' : ''}" data-do="rev-${a}">${t}</button>`).join(''); }
    key1(d) { const m = this.rep.moments; return d > 0 ? m.find((i) => i > this.at) : m.filter((i) => i < this.at).pop(); }

    // ---- a second try
    retry() {
      const e = this.rep.events[this.at], r = e.rec, g = this.game, p = this.play, v = this.view;
      this.tok++; this.best = false; this.board = null;
      const s = { ...g, board: r.b, start: r.b, phase: 'move', turn: e.p, dice: r.d, left: R.diceList(...r.d).sort((x, y) => y - x), steps: [], result: null, log: [{ t: 'open' }], cube: r.c.cube, owner: r.c.owner };
      p.m = new Match({ saved: s }); p.sel = null; p.busy = false;
      p.practice = () => this.check();
      v.clearMarks(); v.show(unpack(r.b), { glide: true }); v.clearDice(); v.setDice(e.p, s.left); this.cube(r.c);
      $('rv-say').innerHTML = `${this.head(e.cls, 'Try again', '', `${r.d.join('-')} to play`)}<p>${esc(R.notation(r.steps))} cost ${e.err.toFixed(2)} points. Find something better.</p>`;
      this.acts([['best', 'Show me']]);
      p.refresh();
    }
    stopTry() {
      const p = this.play;
      if (!p.practice) return;
      p.practice = null; p.m = this.m; p.sel = null; p.busy = false;
      p.center(); this.view.clearMarks(); this.view.hot.classList.remove('live'); this.view.focusable(0, []);
    }
    async check() {
      const p = this.play, e = this.rep.events[this.at], r = e.rec, tok = ++this.tok, after = R.clone(p.m.board), steps = p.m.s.steps.slice();
      p.busy = true; p.center();
      const a = await p.judge(unpack(r.b), e.p, r.d, r.c, after, 'urgent', 2).catch(() => null);
      if (tok !== this.tok || p.rev !== this) return;
      this.stopTry();
      this.board = after; p.plates();
      const err = a ? a.err : 0, c = V.byLoss(err), good = err < V.LIMITS.good, more = this.drill && this.drill.length;
      this.view.dimDice(e.p); this.view.badge(e.p, steps[steps.length - 1].to, badge(c));
      Sound.play(good ? 'win' : 'lose', 0.5);
      const text = c === 'best' ? 'Exactly right. That is the best move.' : good ? `Good. That is nearly as strong as ${R.notation(a.top[0].s)}.` : err < e.err - 0.005 ? `Better than before, but it still costs ${err.toFixed(2)} points.` : 'There is still something better.';
      $('rv-say').innerHTML = `${this.head(c, V.CLASSES[c].name, `${this.name(e.p)}, ${r.d.join('-')}`, esc(R.notation(steps)))}<p>${esc(text)}</p>`;
      this.acts([good ? more && ['key', 'Next mistake', 1] : ['retry', 'Try again', 1], c !== 'best' && ['best', 'Best move']]);
    }

    // ---- buttons and keys
    action(a) {
      const ev = this.rep && this.rep.events;
      if (a === 'exit') return this.exit();
      if (a === 'summary') { this.stopTry(); this.drill = null; if (ev) { this.go(this.at, false); this.summary(); } return; }
      if (!ev) return;
      if (a === 'start') { const from = this.at < 0 ? 0 : this.at; this.drill = null; this.shut(); if (!this.framed) this.go(from); return; }
      if (a === 'drill') { this.drill = this.mine(); this.shut(); return this.nextTry(); }
      if (a.startsWith('goto-')) { this.drill = null; this.shut(from(a)); return; }
      if (a === 'next') return this.go(this.at + 1);
      if (a === 'prev') return this.go(this.at - 1, false);
      if (a === 'key') return this.drill ? this.nextTry() : this.key1(1) !== undefined && this.go(this.key1(1));
      if (a === 'key-back') return this.key1(-1) !== undefined && this.go(this.key1(-1));
      if (a === 'retry') { this.stopTry(); return this.retry(); }
      if (a === 'best') { const was = !!this.play.practice || !this.best; this.stopTry(); this.best = was; this.say(); return this.draw(true); }
    }
    shut(to) { if (to !== undefined || this.at < 0) this.at = Math.max(0, to || 0); this.app.close(); if (to !== undefined) this.go(this.at); }
    async nextTry() {
      const i = this.drill && this.drill.shift();
      if (i === undefined) { this.drill = null; return this.summary(); }
      await this.go(i, false); this.retry();
    }
    key(k, e) {
      if (!this.rep) return false;
      const focused = e.target.closest && e.target.closest('button');
      if (k === 'arrowright' || (k === ' ' && !focused)) this.action('next'); else if (k === 'arrowleft') this.action('prev');
      else if (k === 'arrowdown' || k === 'n') this.action('key'); else if (k === 'arrowup') this.action('key-back');
      else if ((k === 'b' || k === 'r') && $('card').querySelector(`[data-do=rev-${k === 'b' ? 'best' : 'retry'}]`)) this.action(k === 'b' ? 'best' : 'retry');
      else if (k === 'escape') this.action('summary'); else return false;
      return true;
    }
    closed() { if (this.play.rev === this && this.at < 0) this.exit(); } // the report was dismissed before the game was opened
    exit() {
      const p = this.play, v = this.view;
      if (p.rev !== this) return;
      this.tok++; this.stopTry();
      p.rev = null; p.m = this.kept; p.cardHtml = null; p.card('');
      this.app.el.classList.remove('reviewing');
      v.clearMarks(); v.clearArrows(); v.clearDice(); $('match').innerHTML = '';
      this.app.close(); this.app.tools(); this.app.fit();
      this.back();
    }
  }
  const from = (a) => +a.slice(5);
  root.BG.Reviewer = Reviewer;
  root.BG.badge = badge;
})(self);
