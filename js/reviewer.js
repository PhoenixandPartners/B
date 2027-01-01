// The game review on screen. First a report of the whole game on a page of its own;
// then the game itself, move by move, on the board: the coach's comment, the moves
// that were possible, both arrows where one was better, and the whole game as a strip
// to slide along; and the player's own mistakes as an exercise. All judgement and all
// words about a position come from review.js.
(function (root) {
  const { Rules: R, Match, unpack, Sound, Review: V } = root.BG;
  const { $, esc, plural, pct } = root.BG.util;
  const K = V.CLASSES, still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
  const ICON = {
    roll: `<svg viewBox="0 0 24 24" aria-hidden="true">${[[7.5, 7.5], [16.5, 16.5], [16.5, 7.5], [7.5, 16.5]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.3"/>`).join('')}</svg>`,
    x: svg('M6 6l12 12M18 6 6 18'), back: svg('M14.5 5.5 8 12l6.5 6.5'), fwd: svg('M9.5 5.5 16 12l-6.5 6.5'), play: svg('M8 5.5v13l11-6.5z'), pause: svg('M8.5 6v12M15.5 6v12'),
    again: svg('M5 12a7 7 0 1 0 2.2-5.1M5 4v4.5h4.5'), list: svg('M8 6h12M8 12h12M8 18h12M3.5 6h.01M3.5 12h.01M3.5 18h.01'),
  };
  // The sign of a class of move. (`roll` is not a class: it marks a lucky throw.)
  const badge = (c, size = '') => (c === 'roll' ? `<i class="bdg roll ${size}" aria-hidden="true">${ICON.roll}</i>` : `<i class="bdg ${size}" style="--c:${K[c].color}" aria-hidden="true">${K[c].icon ? svg(K[c].icon) : K[c].mark}</i>`);
  const pts = (x) => Math.abs(x).toFixed(1);
  const PHASE = { opening: 'Opening', middle: 'Middle game', race: 'Race' };
  const COSTLY = ['inaccuracy', 'mistake', 'miss', 'blunder'], FINE = Object.keys(K).filter((k) => !COSTLY.includes(k));
  const TRIES = 3;

  class Reviewer {
    // `game` is a finished match state of its own; `back` is where leaving leads.
    constructor(play, game, back) {
      Object.assign(this, { play, game, back, at: -1, pick: null, tok: 0, drill: null, board: null, listing: false, auto: false });
      this.me = game.mode === 'two' ? 0 : game.you || 0;
      this.app = play.app; this.view = play.view; this.kept = play.m;
      play.run++; play.busy = false; play.auto = false; play.sel = null; play.hinted = null; play.practice = null;
      play.rev = this; play.m = this.m = new Match({ saved: game });
      play.note(''); play.card('');
      const v = this.view;
      v.speed = play.speed; v.sound = play.noise; v.viewer = this.me;
      v.setSides(game.side === 'dark' ? [1, 0] : [0, 1]);
      v.clearDice(); v.clearArrows(); v.clearMarks(); v.hot.classList.remove('live'); v.focusable(0, []);
      this.board = unpack(game.board); v.show(this.board); this.cube(null);
      play.center();
      this.build();
      this.app.screen = 'play'; this.app.el.dataset.screen = 'play'; this.app.avatar(game);
      this.app.el.classList.add('reviewing');
      this.judge();
      this.summary();
      this.app.close(); this.app.fit();
      $('rp-title').focus({ preventScroll: true });
      if (this.left) play.studyRest(game);
    }
    get neutral() { return this.game.mode !== 'bot'; } // nobody here is "you"
    name(p) { const g = this.game; return g.mode === 'bot' ? (p === g.you ? 'You' : this.app.level(g.level).name) : (g.names && g.names[p]) || `Player ${p + 1}`; }

    build() {
      const el = this.app.el, mk = (tag, id, cls) => { const e = document.createElement(tag); e.id = id; e.className = cls || ''; return e; };
      this.page = mk('section', 'report', 'rp in'); setTimeout(() => this.page.classList.remove('in'), 400); this.page.setAttribute('aria-labelledby', 'rp-title');
      this.ev = mk('div', 'rv-ev'); this.ev.setAttribute('role', 'img');
      this.line = mk('div', 'rv-line');
      this.panel = mk('section', 'rv-panel'); this.panel.setAttribute('aria-label', 'Game review');
      const tool = (a, icon, label, extra = '') => `<button type="button" data-go="rev" data-a="${a}" ${extra}>${ICON[icon]}${label}</button>`;
      this.panel.innerHTML = `<header class="rv-top">${tool('summary', 'back', '<span>Report</span>')}${tool('list', 'list', '<span id="rv-n"></span>', 'id="rv-count" aria-expanded="false" aria-controls="rv-list"')}${tool('exit', 'x', '', 'aria-label="Leave the review"')}</header>
        <div class="rv-main"><div class="rv-body" id="rv-body"><div id="rv-say" aria-live="polite"></div><div id="rv-alts"></div><div id="rv-list"></div></div>
        <div id="rv-slot"></div><div class="rv-nav" id="rv-nav"></div></div>`;
      el.append(this.page); $('play').append(this.ev, this.line, this.panel);
      $('rv-body').addEventListener('scroll', () => this.fold(), { passive: true });
      this.swipe(this.panel);
    }
    fold() { const b = $('rv-body'); if (b) b.classList.toggle('more', b.scrollHeight - b.clientHeight - b.scrollTop > 6); } // there is more to read below
    // ---- judging, which may still be going on
    judge() {
      const g = this.game, all = g.log.filter((r) => ['move', 'double', 'take', 'drop'].includes(r.t)).length;
      this.left = this.play.todo(g); this.all = all;
      this.rep = V.report(g, this.me, this.app.levels());
      this.tell = V.narrator(this.rep, (p) => this.name(p));
    }
    filled() { // one more move has been looked at
      if (!this.left) return;
      const was = this.at >= 0 ? this.rep.events[this.at] : null, blank = was && !was.rec.a;
      if (this.play.todo(this.game) && Date.now() - (this.drawn || 0) < 120 && !blank) return; // no need to redraw for every one
      this.drawn = Date.now();
      this.judge();
      if (was) this.at = this.rep.events.findIndex((e) => e.rec === was.rec && e.kind === was.kind); // a missed double adds a step
      if (this.mode === 'report') this.summary(); else if (!this.play.practice) { this.timeline(); this.moves(); if (blank && was.rec.a) this.say(); this.nav(); this.cursor(); }
    }

    // ---- the report
    show(mode) { this.mode = mode; this.app.el.dataset.review = mode; }
    summary() {
      const g = this.game, r = this.rep, y = r.you, t = r.them, me = this.me, foe = 1 - me, bad = this.mine(), busy = this.left > 0, name = (p) => this.name(p), first = !busy && !this.counted;
      if (this.mode !== 'report') this.tops = null;
      this.show('report');
      const N = (p) => esc(name(p)), face = (p) => (g.levels ? `avatar${p}` : g.mode === 'bot' && p !== g.you ? 'avatar' : ''), chip = (p) => `<i class="chip${face(p) ? ' av' : ''}" style="--chip:var(--${face(p) || `face${p}`})">${face(p) ? `<i style="--chip:var(--face${p})"></i>` : ''}</i>`;
      const score = (s, p) => `<div class="rp-who">${chip(p)}<span class="rp-nm"><b>${N(p)}</b><small>${busy ? '' : s.like && s.n >= 10 ? `played like ${s.like.rating}` : s.n ? `${plural(s.n, 'decision')}` : 'nothing to judge'}</small></span><span class="rp-n"><span class="sr">accuracy </span>${busy || s.acc === null ? '–' : s.acc.toFixed(1)}</span></div>`;
      const go = this.at < 0 ? 'Go through the game' : 'Back to the board', ending = esc(V.ending(g, name)).replace(/\d+–\d+/, '<span class="nb">$&</span>');
      const old = this.page.querySelector('.rp-main'), top = this.page.scrollTop, mainTop = old ? old.scrollTop : 0, had = this.page.contains(document.activeElement) && document.activeElement.dataset.a;
      this.page.innerHTML = `<div class="rp-rail"><div class="rp-bar"><button type="button" class="rp-x" data-go="rev" data-a="exit" aria-label="Leave the review">${ICON.x}</button><span>Game review</span></div>
          <h1 id="rp-title" tabindex="-1">${esc(V.verdict(g, r, name))}</h1><p class="rp-sub">${ending}</p>
          <div class="rp-acc"><p class="rp-lab">Accuracy</p>${score(y, me)}${score(t, foe)}</div></div>
        <div class="rp-go">${r.events.length ? `<button type="button" class="btn pri" data-go="rev" data-a="start">${go}</button>` : ''}${busy && r.events.length ? `<p class="rp-prog" role="status"><span>Going over the moves, ${this.all - this.left} of ${this.all}</span><i><i style="width:${(1 - this.left / this.all) * 100}%"></i></i></p>` : bad.length ? `<button type="button" class="btn" data-go="rev" data-a="drill">${this.neutral ? 'Solve' : 'Fix'} ${bad.length === 1 ? (this.neutral ? 'the mistake' : 'your mistake') : `${bad.length} mistakes`}</button>` : ''}</div>
        <div class="rp-main">${r.events.length ? this.graphHtml(busy) : '<p>The game ended before a move was made, so there is nothing to go over.</p>'}${busy || !r.events.length ? (r.events.length ? '<p class="rp-wait">The rest of the report appears once every move has been looked at. You can start going through the game now.</p>' : '') : this.sections()}</div>`;
      this.page.scrollTop = top; const main = this.page.querySelector('.rp-main'); main.scrollTop = mainTop;
      if (had) { const b = this.page.querySelector(`[data-a="${had}"]`); if (b) b.focus({ preventScroll: true }); } // filling in must not lose the keyboard's place
      this.wire(this.page.querySelector('.gr'), true); this.placeMarks();
      if (first) { this.counted = true; if (!still()) { this.page.classList.add('fresh'); this.page.querySelectorAll('.rp-n').forEach((e, i) => this.count(e, [y.acc, t.acc][i])); } } else this.page.classList.remove('fresh');
    }
    count(el, to) { // the accuracy counts up, once
      if (to === null) return;
      const text = el.lastChild, t0 = performance.now(), step = (now) => { const f = Math.min(1, Math.max(0, (now - t0) / 800)), e = 1 - (1 - f) ** 3; text.textContent = (to * e).toFixed(1); if (f < 1 && el.isConnected) requestAnimationFrame(step); };
      requestAnimationFrame(step);
      setTimeout(() => { text.textContent = to.toFixed(1); }, 1000);
    }
    sections() {
      const g = this.game, r = this.rep, me = this.me, foe = 1 - me, name = (p) => this.name(p), N = (p) => esc(name(p)), ev = r.events, ps = this.neutral ? [me, foe] : [me];
      const play = (e) => (e.kind === 'move' ? `${R.notation(e.rec.steps)} with ${e.rec.d.join('-')}` : this.what(e)), chance = (e) => { const b = this.before(e.i), from = e.p === me ? b : 1 - b, to = e.rec.a.top[0].w; return to - from >= 0.01 ? ` With the best move, chances from ${pct(from)} to ${pct(to)}.` : ''; };
      const row = (k, i) => {
        if (i === null) return '';
        const e = ev[i], [label, text, mark] = k === 'find' ? ['Best find', `${play(e)}. The next best was ${(e.rec.a.top[0].q - e.rec.a.top[1].q).toFixed(2)} worse.`, e.cls] : k === 'slip' ? ['Costliest', `${play(e)}, which cost ${e.err.toFixed(2)}.`, e.cls] : ['Luckiest roll', `${e.rec.d.join('-')}, worth ${e.rec.a.luck.toFixed(2)} more than average.${chance(e)}`, 'roll'];
        return `<button type="button" class="mo" data-go="rev" data-a="goto-${i}" data-i="${i}">${badge(mark)}<span><b>${label}</b><small>${esc(text)}</small></span></button>`;
      };
      const side = (h, p) => `<div class="mo-side"><p class="rp-lab">${N(p)}</p>${row('find', h.find)}${row('slip', h.slip)}${row('roll', h.roll)}${h.find === null && h.slip === null && h.roll === null ? '<p class="dim">Nothing that stood out.</p>' : ''}</div>`;
      const learn = ps.map((p) => {
        const L = V.lessons(r, p, name), you = name(p) === 'You', head = this.neutral ? `<p class="rp-lab">${N(p)}</p>` : '';
        return `<div>${head}${L.list.length ? L.list.map((x) => `<button type="button" class="wk" data-go="rev" data-a="goto-${x.i}" data-i="${x.i}"><span><b>${x.title}</b><small>${esc(x.text)}</small></span><span class="wk-c">${x.cost.toFixed(2)}<small>of ${L.loss.toFixed(2)} lost</small></span></button>`).join('') : `<p>${L.loss < 0.02 ? `${you ? 'You' : N(p)} gave away nothing worth mentioning.` : `${L.worst && L.worst.err >= V.LIMITS.mistake ? `There is no one habit behind it: ${plural(L.n, 'costly choice')}, of different kinds, gave away ${L.loss.toFixed(2)} points in all.` : `No pattern stands out. ${you ? 'You' : N(p)} gave away ${L.loss.toFixed(2)} points in the whole game, in small pieces.`}`}</p>${L.worst && L.worst.err >= V.LIMITS.mistake ? `<button type="button" class="wk" data-go="rev" data-a="goto-${L.worst.i}" data-i="${L.worst.i}"><span><b>Begin with the costliest</b><small>${esc(play(L.worst))}</small></span><span class="wk-c">${L.worst.err.toFixed(2)}<small>of ${L.loss.toFixed(2)} lost</small></span></button>` : ''}`}</div>`;
      }).join('');
      const scale = Math.max(1, Math.abs(r.dice), Math.abs(r.play)), bar = (label, x) => `<div class="sw-row"><span>${label}</span><i class="sw-bar"><i class="${x < 0 ? 'neg' : ''}" style="width:${(Math.abs(x) / scale) * 50}%"></i></i><b>${Math.abs(x) < 0.05 ? 'even' : `${pts(x)} to ${name(x > 0 ? me : foe) === 'You' ? 'you' : N(x > 0 ? me : foe)}`}</b></div>`;
      const gave = V.left(g, r), loser = 1 - g.result.winner;
      const table = (keys, head) => { const ks = keys.filter((k) => r.you.counts[k] || r.them.counts[k]); return ks.length ? `<table class="rp-t"><thead><tr><th scope="col">${head}</th><th scope="col">${N(me)}</th><th scope="col">${N(foe)}</th></tr></thead><tbody>${ks.map((k) => `<tr><th scope="row">${badge(k)}${K[k].name}</th><td>${r.you.counts[k] || '<span class="nil">0</span>'}</td><td>${r.them.counts[k] || '<span class="nil">0</span>'}</td></tr>`).join('')}</tbody></table>` : ''; };
      const at = (x) => (x === null ? '–' : x.toFixed(0));
      return `<section class="rp-mo"><h2>Moments that decided it</h2><div class="rp-two">${side(r.top[0], me)}${side(r.top[1], foe)}</div></section>
        <section class="rp-wk"><h2>${this.neutral ? 'What went wrong' : 'What to work on'}</h2><div class="${this.neutral ? 'rp-two' : ''}">${learn}</div></section>
        <section class="rp-sw"><h2>Moves and dice</h2><p>${esc(V.shares(g, r, name))}${gave ? ` ${N(loser)} still had about ${pct(gave)} when ${name(loser) === 'You' ? 'you' : 'they'} resigned.` : ''}</p>${bar('Moves', r.play)}${bar('Dice', r.dice)}<p class="rp-fine">In points. Dice: how much better each roll was than an average roll. Moves: what each side gave away against the best play. Together they come close to the result.</p></section>
        <section class="rp-cl"><h2>Every move, by quality</h2><div class="rp-two">${table(FINE, 'Sound')}${table(COSTLY, 'Costly') || '<p>No costly moves by either side.</p>'}</div></section>
        <section class="rp-st"><h2>Accuracy by stage</h2><table class="rp-t"><thead><tr><th scope="col">Stage</th><th scope="col">${N(me)}</th><th scope="col">${N(foe)}</th></tr></thead><tbody>${r.phases.map((x) => `<tr><th scope="row">${PHASE[x.key]}</th><td>${at(x.you)}</td><td>${at(x.them)}</td></tr>`).join('')}</tbody></table>
        <p class="rp-fine">Accuracy compares every choice with the best one: 100 is perfect, and a move that costs 0.10 scores ${V.worth(0.1).toFixed(0)}. Forced moves do not count. Costs are in points at the stake of the moment: ${V.perGame(0.1)} choices that cost 0.10 each turn one win into a loss.</p></section>`;
    }
    mine() { return this.rep.events.filter((e) => e.kind === 'move' && e.cls && K[e.cls].bad && (this.neutral || e.p === this.me)).map((e) => e.i); }
    // What the "next mistake" button walks through: one's own; where there are none, the moments that mattered.
    stops() { const own = this.rep.events.filter((e) => e.cls && K[e.cls].bad && (this.neutral || e.p === this.me)).map((e) => e.i); return own.length ? { i: own, t: 'mistake' } : { i: this.rep.moments, t: 'moment' }; }

    // ---- winning chances over the game
    points() { let w = 0.5; return this.rep.events.map((e) => { if (e.w !== null) w = e.w; return w; }); }
    before(i) { for (let k = i - 1; k >= 0; k--) if (this.rep.events[k].w !== null) return this.rep.events[k].w; return 0.5; }
    // The curve, from a level start to the last move judged so far.
    curve(busy) {
      const p = this.points(), n = Math.max(1, p.length), upTo = busy ? this.rep.events.reduce((k, e, i) => (e.w === null ? k : i), -1) + 1 : p.length;
      const xy = [[0, 0.5], ...p.slice(0, upTo).map((w, i) => [(i + 1) / n, w])], s = xy.map(([x, w]) => `${(x * 100).toFixed(2)},${((1 - w) * 100).toFixed(1)}`).join(' ');
      return `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path class="mid" d="M0 50H100"/><polygon points="0,50 ${s} ${(xy[xy.length - 1][0] * 100).toFixed(2)},50"/><polyline points="${s}"/></svg>`;
    }
    graphHtml(busy) {
      const me = this.name(this.me), foe = this.name(1 - this.me), you = me === 'You', p = this.points(), ev = this.rep.events, n = p.length, hi = p.indexOf(Math.max(...p)), lo = p.indexOf(Math.min(...p));
      const text = busy ? '' : `${you ? 'Your' : `${me}’s`} chances were highest at ${pct(p[hi])} after move ${hi + 1} and lowest at ${pct(p[lo])} after move ${lo + 1}, and ended at ${pct(p[n - 1])}.`;
      const mark = (i) => { const roll = !K[ev[i].cls] || !(K[ev[i].cls].bad || ['brilliant', 'great'].includes(ev[i].cls) || this.rep.top.some((h) => h.find === i)); return `<button type="button" class="pin" tabindex="-1" data-go="rev" data-a="goto-${i}" data-i="${i}" style="left:${((i + 1) / n) * 100}%;top:${(1 - p[i]) * 100}%" aria-hidden="true">${badge(roll ? 'roll' : ev[i].cls)}</button>`; };
      // the stages of the game, named along the bottom where there is room
      const st = []; let k = 0; ev.forEach((e, i) => { if (!e.rec.b) return; const ph = R.isRace(unpack(e.rec.b)) ? 'race' : k < 10 ? 'opening' : 'middle'; if (e.kind === 'move') k++; if (!st.length || st[st.length - 1].k !== ph) st.push({ k: ph, a: i }); });
      const stages = st.map((x, j) => { const a = x.a / n, z = (j + 1 < st.length ? st[j + 1].a : n) / n; return `<span style="left:${a * 100}%;width:${(z - a) * 100}%" class="${j ? 'cut' : ''}"><b>${PHASE[x.k]}</b></span>`; }).join('');
      return `<section class="rp-gr"><h2>${you ? 'Your' : `${esc(me)}’s`} chances of winning</h2><div class="gr-box"><div class="gr-y" aria-hidden="true"><span>100%</span><span>Even</span><span>0%</span></div>
        <div class="gr" role="slider" tabindex="0" aria-label="Winning chances, move by move. Enter opens the move." aria-valuemin="1" aria-valuemax="${n}" aria-valuenow="1" aria-valuetext="${esc(`${this.title(ev[0])}, ${pct(p[0])}`)}">${this.curve(busy)}${busy ? '' : this.rep.moments.map(mark).join('')}<i class="cur" hidden></i><span class="tip" hidden></span></div>
        <div class="gr-x" aria-hidden="true">${busy ? '' : stages}</div></div>${text ? `<p class="sr">${esc(text)}</p>` : ''}</section>`;
    }
    // Two badges that would sit on top of each other: the lesser one becomes a dot.
    placeMarks() {
      const g = this.page.querySelector('.gr'); if (!g) return;
      const box = g.getBoundingClientRect(), key = new Set(this.rep.top.flatMap((h) => [h.find, h.slip, h.roll])), put = [];
      [...g.querySelectorAll('.pin')].sort((a, b) => key.has(+b.dataset.i) - key.has(+a.dataset.i)).forEach((e) => {
        const x = (parseFloat(e.style.left) / 100) * box.width, y = (parseFloat(e.style.top) / 100) * box.height, hit = put.some(([a, b]) => Math.abs(a - x) < 24 && Math.abs(b - y) < 24);
        e.classList.toggle('dot', hit); if (!hit) put.push([x, y]);
      });
      this.page.querySelectorAll('.gr-x span').forEach((s) => { const b = s.firstChild; b.hidden = false; b.hidden = b.scrollWidth > s.clientWidth - 4; s.classList.toggle('mute', b.hidden); });
    }
    // Touch, mouse and keys on the graph (`big`) and on the strip under the board.
    wire(g, big) {
      if (!g) return;
      const n = () => this.rep.events.length, cur = g.querySelector('.cur'), tip = g.querySelector('.tip');
      const idx = (e) => { const r = g.getBoundingClientRect(), f = (e.clientX - r.left) / r.width; return Math.max(0, Math.min(n() - 1, big ? Math.round(f * n()) - 1 : Math.floor(f * n()))); };
      const show = (i) => {
        const e = this.rep.events[i], f = big ? (i + 1) / n() : (i + 0.5) / n(), p = this.points();
        tip.hidden = false; tip.replaceChildren(Object.assign(document.createElement('b'), { textContent: pct(p[i]) }), ` ${this.title(e)}`, ...(e.cls && K[e.cls].bad ? [Object.assign(document.createElement('em'), { textContent: K[e.cls].name })] : []));
        tip.style.left = f * 100 + '%'; tip.style.transform = `translateX(${-f * 100}%)`;
        if (big) { cur.hidden = false; cur.style.left = f * 100 + '%'; cur.style.setProperty('--y', (1 - p[i]) * 100 + '%'); }
        this.page.querySelectorAll('[data-i]').forEach((b) => b.classList.toggle('lit', +b.dataset.i === i));
      };
      const hide = () => { tip.hidden = true; if (big) { cur.hidden = true; this.page.querySelectorAll('.lit').forEach((b) => b.classList.remove('lit')); } };
      let down = false, k = Math.max(0, this.at);
      g.onpointermove = (e) => { const i = idx(e); show(i); if (down && !big && i !== this.at) this.go(i, false); };
      g.onpointerleave = () => { if (!down) hide(); };
      g.onpointerdown = (e) => { if (e.button) return; down = true; try { g.setPointerCapture(e.pointerId); } catch (_) { /* pointer already gone */ } const i = idx(e); show(i); if (!big && i !== this.at) this.go(i, false); };
      g.onpointercancel = () => { down = false; hide(); };
      g.onpointerup = (e) => {
        if (!down) return;
        down = false; if (e.pointerType !== 'mouse') hide();
        if (big) { const pin = document.elementsFromPoint(e.clientX, e.clientY).find((x) => x.classList.contains('pin')); this.action(`goto-${pin ? pin.dataset.i : idx(e)}`); }
      };
      g.onclick = (e) => e.stopPropagation(); // the pointer events above have dealt with it
      g.onfocus = () => { if (big && g.matches(':focus-visible')) show(k); };
      g.onblur = hide;
      g.onkeydown = (e) => {
        const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10, Home: -1e4, End: 1e4 }[e.key];
        if (d) {
          k = Math.max(0, Math.min(n() - 1, (big ? k : this.at) + d)); e.preventDefault(); e.stopPropagation();
          if (!big) return this.go(k, false);
          show(k); g.setAttribute('aria-valuenow', k + 1); g.setAttribute('aria-valuetext', `${this.title(this.rep.events[k])}, ${pct(this.points()[k])}`);
        } else if (e.key === 'Enter' && big) { e.stopPropagation(); this.action(`goto-${k}`); }
      };
      if (big) this.page.querySelectorAll('.mo,.wk').forEach((b) => { b.onpointerenter = b.onfocus = () => show(+b.dataset.i); b.onpointerleave = b.onblur = hide; }); // pointing at a moment shows where it is on the graph
    }
    what(e) { return e.kind === 'nodouble' ? 'No double' : e.kind === 'double' ? `Double to ${e.rec.v}` : e.kind === 'take' ? 'Take' : 'Drop'; }
    title(e) {
      const who = this.name(e.p), you = who === 'You';
      if (e.kind === 'move') return `${who}: ${e.rec.d.join('\u2060-\u2060')}, ${e.rec.steps.length ? R.notation(e.rec.steps) : 'no move'}`;
      if (e.kind === 'nodouble') return `${who} did not double`;
      return e.kind === 'double' ? `${who} ${you ? 'double' : 'doubles'} to ${e.rec.v}` : `${who} ${you ? e.kind : e.kind + 's'}`;
    }

    // ---- size: the board as large as in play, and what is left for the words
    size(pw, ph) {
      const W = innerWidth, wide = this.app.el.classList.contains('wide'), st = this.app.el.style, set = (k, v) => st.setProperty(k, v), fix = (a, x, b) => Math.max(a, Math.min(b, x));
      let w, h, under = false, big = false;
      if (wide) {
        const ev = W < 700 ? 22 : W < 1100 ? 26 : 32, pan = fix(214, W * 0.272, 540), gap = W < 700 ? 8 : 12;
        h = ph; w = Math.min(pw - ev - 4 - gap - pan, h * 1.62); h = Math.min(h, w / 1.27);
        const spare = ph - h; under = spare >= 48; big = ph >= 600;
        set('--evw', ev + 'px'); set('--rvgap', gap + 'px'); set('--linh', (under ? Math.min(spare - 8, 104) : big ? 96 : ph < 480 ? 24 : 38) + 'px');
      } else {
        const pan = fix(218, ph * 0.4, 470), room = ph - 46 - 26 - 12 - pan;
        w = pw; h = Math.min(room, w * 1.24);
        if (h < w * 1.04) h = Math.min(room, w * 0.84);
        big = ph >= 940; set('--linh', (big ? 84 : ph < 690 ? 26 : 46) + 'px');
      }
      const c = this.app.el.classList; c.toggle('rv-big', big); c.toggle('rv-under', under);
      const host = under ? $('play') : $('rv-slot'); if (this.line.parentElement !== host) host.append(this.line);
      requestAnimationFrame(() => { if (this.play.rev !== this) return; if (this.mode === 'report') this.placeMarks(); else this.fold(); });
      return [w, h];
    }

    // ---- move by move
    async go(i, animate = true) {
      const ev = this.rep.events;
      if (i < 0 || i >= ev.length) return;
      this.stopTry(); this.drill = null;
      this.at = i; this.pick = null; this.listing = false;
      if (this.mode !== 'steps') { this.show('steps'); this.timeline(); this.moves(); }
      this.say(); this.nav(); this.cursor();
      return this.draw(animate);
    }
    cube(c, offer = false, owner) {
      const g = this.game, show = g.cubeOn && g.length !== 1 && !(c ? c.crawford : g.crawford);
      this.view.setCube({ show, value: c ? c.cube * (offer ? 2 : 1) : g.cube, owner: offer ? -1 : owner !== undefined ? owner : c ? c.owner : g.owner, offer });
    }
    // The steps on show: those played, or the alternative that was tapped.
    shown(e) { return this.pick === null ? e.rec.steps : e.rec.a.top[this.pick].s; }
    async draw(animate = true) {
      const e = this.at >= 0 && this.rep.events[this.at], v = this.view, r = e && e.rec, tok = ++this.tok, live = () => tok === this.tok && this.play.rev === this;
      if (!e || this.mode !== 'steps' || this.drillOver) return;
      const on = animate && this.play.speed > 0 && !still(), rest = (ms) => new Promise((ok) => setTimeout(ok, ms * this.play.speed));
      v.clearMarks(); v.clearArrows();
      if (e.kind !== 'move') {
        const d = e.of || r, taken = e.kind === 'take';
        v.clearDice(); this.set(unpack(d.b));
        if (taken) this.cube({ ...d.c, cube: d.c.cube * 2 }, false, e.p); else this.cube(d.c, e.kind !== 'nodouble');
        return;
      }
      const b = unpack(r.b), steps = this.shown(e), end = R.clone(b), dice = R.diceList(...r.d).sort((x, y) => y - x);
      for (const s of steps) R.applyTo(end, e.p, s.from, s.to);
      this.cube(r.c); v.clearDice(1 - e.p);
      if (on && steps.length) {
        this.set(b); v.setDice(e.p, dice);
        await rest(this.pick === null ? 280 : 160); if (!live()) return;
        for (const s of steps) { await v.move(e.p, s); if (!live()) return; await rest(60); if (!live()) return; }
      }
      this.set(end);
      v.setDice(e.p, dice); v.dimDice(e.p);
      v.trail(e.p, steps);
      const a = r.a, cls = this.pick === null ? e.cls : V.byLoss(a.top[0].q - a.top[this.pick].q);
      if (steps.length && cls) v.badge(e.p, steps[steps.length - 1].to, badge(cls));
      if (!a || !cls) return;
      if (on) { await rest(240); if (!live()) return; }
      if (this.pick !== null) v.arrows(e.p, b, steps, this.pick ? 'other' : 'best');
      else if (K[cls].bad) this.both(e.p, b, steps, a.top[0].s);
    }
    // The move played and the better one together. A checker that goes the same way in both is drawn once, faintly.
    both(p, b, played, best) {
      const trips = (steps) => { const t = []; for (const s of steps) { const k = t.find((x) => x.to === s.from && s.from !== R.BAR); if (k) { k.to = s.to; k.steps.push(s); } else t.push({ from: s.from, to: s.to, steps: [s] }); } return t; };
      const A = trips(played), B = trips(best), common = [], v = this.view;
      for (let i = A.length - 1; i >= 0; i--) { const k = B.findIndex((x) => x.from === A[i].from && x.to === A[i].to); if (k >= 0) { common.push(...A.splice(i, 1)[0].steps); B.splice(k, 1); } }
      const from = R.clone(b), flat = (t) => t.flatMap((x) => x.steps);
      if (common.length) { v.arrows(p, b, common, 'common'); for (const s of common) R.applyTo(from, p, s.from, s.to); }
      v.arrows(p, from, flat(A), 'yours'); v.arrows(p, from, flat(B), 'best');
    }
    set(b) { this.board = b; this.view.show(b, { glide: true }); }

    // ---- the panel: words first, then what was possible
    say() {
      const e = this.rep.events[this.at], r = e.rec, a = r.a, c = e.cls, N = this.name(e.p), you = N === 'You', bad = !!(c && K[c].bad), move = e.kind === 'move';
      const text = this.tell(this.at), tight = !this.app.el.classList.contains('rv-big'), words = tight && !bad ? text.slice(0, 2) : text;
      const luck = move && a && Math.abs(a.luck || 0) >= 0.45 ? a.luck : 0, last = this.at === this.rep.events.length - 1 ? this.finale() : '';
      const say = move ? (r.steps.length ? `${N} played ${R.notation(r.steps)} with ${r.d.join('-')}` : `${N} rolled ${r.d.join('-')}`) : '';
      const mean = bad && e.err >= 0.04 && (!tight || this.meant === undefined || this.meant === this.at) ? (this.meant = this.at, `Cost ${e.err.toFixed(2)}: ${V.perGame(e.err)} such choices turn one win into a loss.`) : '';
      $('rv-say').innerHTML = `<div class="rv-h">${c ? badge(c, 'lg') : ''}<h2>${c ? (move ? K[c].name : V.verdictOn(e)) : a ? '' : 'Not judged yet'}${bad && move ? `<small aria-hidden="true">${esc(this.name(e.p))}, with <span class="nb">${e.rec.d.join('-')}</span></small>` : move ? '' : `<small>${esc(this.title(e))}</small>`}</h2>${bad && move && (this.neutral || you) ? `<button type="button" class="rv-try" data-go="rev" data-a="retry" aria-label="Try this move again">${ICON.again}<span>Try again</span></button>` : ''}</div>${move ? `<p class="rv-what${bad ? ' sr' : ''}">${esc(say)}</p>` : ''}${bad || !move ? '<div id="rv-duel"></div>' : ''}<p class="rv-why">${esc(words.join(' '))}</p>${mean ? `<p class="rv-mean">${mean}</p>` : ''}${luck ? `<p class="rv-luck">${badge('roll')}<span>${luck > 0 ? 'A lucky roll' : 'An unlucky roll'}: ${Math.abs(luck).toFixed(2)} points ${luck > 0 ? 'better' : 'worse'} than average.</span></p>` : ''}${last ? `<p class="rv-last">${esc(last)}</p>` : ''}`;
      this.alts(e); this.bar();
      $('rv-body').scrollTop = 0; $('rv-body').classList.remove('listing'); this.fold();
      $('rv-n').textContent = `${this.at + 1} of ${this.rep.events.length}`; $('rv-count').setAttribute('aria-expanded', 'false');
    }
    finale() { return V.ending(this.game, (p) => this.name(p)); }
    // The moves compared. For a mistake the two that matter stand above the comment and double as the arrows' legend.
    alts(e) {
      const r = e.rec, a = r.a, box = $('rv-alts'), duel = $('rv-duel'), you = this.name(e.p) === 'You';
      box.innerHTML = ''; if (!a) return;
      if (e.kind !== 'move') {
        const o = V.choices(e), n = (x) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(2)}`;
        duel.innerHTML = o.length ? `<div class="rv-cap"><span>The choice</span><span>points</span></div>${o.map((x) => `<div class="alt opt${x.best ? ' top' : ''}"><i class="key dot ${x.best ? 'best' : x.played ? 'yours' : ''}"></i><span class="mv"><b>${x.t}</b><small>${[x.best ? 'best' : '', x.played ? 'chosen' : ''].filter(Boolean).join(', ') || 'not chosen'}</small></span><span class="win">${x.q === undefined ? (x.best ? `+${x.d.toFixed(2)}` : '0') : n(x.q)}</span></div>`).join('')}` : '';
        box.innerHTML = o.length ? `<p class="rv-note">${e.kind === 'nodouble' ? 'What doubling would have added' : 'Points are what each choice brings on average'}, at the stake before the double.${o[0].take === undefined && o[1].take === undefined ? '' : (o[0].take === undefined ? o[1] : o[0]).take ? ' A double counts as taken here: that is the right answer.' : ' A double counts as dropped here: that is the right answer.'}</p>` : '';
        return;
      }
      if (!r.steps.length) return;
      const k = R.key(unpack(r.e)), at = a.top.findIndex((t) => { const x = unpack(r.b); for (const s of t.s) R.applyTo(x, e.p, s.from, s.to); return R.key(x) === k; });
      const lost = a.lg !== undefined ? a.lg : at >= 0 ? a.top[at].lg : undefined, risk = at !== 0 && V.counts(r, 1 - e.p) && lost !== undefined && a.top[0].lg !== undefined && lost - a.top[0].lg >= 0.04 && a.top[0].w - a.w < 0.02; // the same chances, but one loses more gammons: then that is what to show
      const row = (i, t, mine, cls) => { const d = a.top[0].q - (mine && i < 0 ? a.q : t.q), tag = [i === 0 ? 'best' : '', mine ? 'played' : '', d >= 0.005 ? `costs ${d.toFixed(2)}` : i > 0 || (mine && i !== 0) ? 'as good' : '', risk && (mine ? lost : t.lg) !== undefined ? `gammon lost ${pct(mine ? lost : t.lg)}` : ''].filter(Boolean).join(', '); return `<button type="button" class="alt${i === 0 ? ' top' : ''}" data-go="rev" data-a="alt-${mine ? 'p' : i}" aria-pressed="false"><i class="key ${cls}">${cls ? '' : i + 1}</i><span class="mv"><b>${esc(R.notation(mine ? r.steps : t.s))}</b><small>${tag}</small></span><span class="win">${pct(mine ? a.w : t.w)}</span></button>`; };
      const cap = (t) => `<div class="rv-cap"><span>${t}</span><span>${you ? 'you win' : `${esc(this.name(e.p))} wins`}</span></div>`;
      const bad = duel && at !== 0, others = a.top.map((t, i) => [t, i]).filter(([, i]) => !bad || (i !== 0 && i !== at));
      if (bad) { duel.innerHTML = cap('Tap to see it') + row(0, a.top[0], false, 'best') + row(at, a.top[at] || {}, true, 'yours'); if (others.length) box.innerHTML = cap('Other plays') + others.map(([t, i]) => row(i, t, false, '')).join(''); } else if (!a.forced) box.innerHTML = cap('Plays compared') + others.map(([t, i]) => row(i, t, i === at, '')).join('') + (at < 0 ? row(-1, {}, true, '').replace('>0<', '>–<') : '');
      this.press();
    }
    press() { this.panel.querySelectorAll('button.alt').forEach((b) => b.setAttribute('aria-pressed', String(this.pick !== null && b.dataset.a === `alt-${this.pick}`) )); }
    bar() { // the evaluation beside the board: the reviewed side's share of the wins, filling up from their end
      const e = this.rep.events[this.at], a = e.rec.a, w = this.pick === null ? this.points()[this.at] : e.p === this.me ? a.top[this.pick].w : 1 - a.top[this.pick].w;
      const mine = this.name(this.me), full = (x) => (x === 100 ? ' class="full"' : ''), face = () => `<span class="ev-t"><b${full(100 - Math.round(w * 100))}>${Math.round(100 - Math.round(w * 100))}<u>%</u></b><em>${esc(this.name(1 - this.me))}</em></span><span class="ev-b"><b${full(Math.round(w * 100))}>${Math.round(w * 100)}<u>%</u></b><em>${esc(mine)}</em></span>`;
      if (!this.ev.firstChild) this.ev.innerHTML = '<div class="ev-base"></div><div class="ev-fill"></div><i class="ev-mid"></i>';
      this.ev.children[0].innerHTML = this.ev.children[1].innerHTML = face(); this.ev.style.setProperty('--w', w * 100 + '%');
      this.ev.setAttribute('aria-label', `${mine}: ${pct(w)} to win`);
    }
    nav() {
      const n = this.rep.events.length, st = this.stops(), more = st.i.some((i) => i > this.at), at = document.activeElement, was = at && this.panel.contains(at) ? at.dataset.a : null;
      const b = (a, html, label, off, cls = '') => `<button type="button" class="btn ${cls}" data-go="rev" data-a="${a}" ${label ? `aria-label="${label}"` : ''} ${off ? 'disabled' : ''}>${html}</button>`;
      const over = this.at === n - 1;
      $('rv-nav').className = 'rv-nav';
      $('rv-nav').innerHTML = b('prev', ICON.back, 'Previous move', this.at <= 0, 'sq') + b('auto', this.auto ? ICON.pause : ICON.play, this.auto ? 'Stop playing' : 'Play on by itself', over, this.auto ? 'sq on' : 'sq') + (more || !over ? b('key', `<span>Next ${st.t}</span>`, '', !more, 'key') : b('summary', '<span>Report</span>', '', false, 'key')) + b('next', ICON.fwd, 'Next move', over, 'sq pri');
      if (was) { const q = this.panel.querySelector(`[data-a="${was}"]`); if (q && !q.disabled) q.focus({ preventScroll: true }); else { const p = this.panel.querySelector('[data-a=prev]'); if (p) p.focus({ preventScroll: true }); } }
    }

    // ---- the whole game as a strip: the curve above, every decision below it. Own moves point
    // up, the other side's down; the longer the bar, the more it cost.
    timeline() {
      const ev = this.rep.events, tall = { inaccuracy: 55, mistake: 75, miss: 100, blunder: 100, brilliant: 70, great: 60 };
      this.line.innerHTML = `<div class="gr strip" role="slider" tabindex="0" aria-label="The whole game, move by move" aria-valuemin="1" aria-valuemax="${ev.length}"><div class="st-c">${this.curve(this.left > 0)}</div><div class="st-b">${ev.map((e) => `<i class="${e.p === this.me ? 'up' : 'dn'}${tall[e.cls] ? ' on' : ''}" style="${tall[e.cls] ? `--c:${K[e.cls].color};--h:${tall[e.cls]}%` : ''}"></i>`).join('')}</div><i class="cur"></i><span class="tip" hidden></span></div>`;
      this.wire(this.line.firstChild, false);
    }
    cursor() {
      const g = this.line.firstChild, n = this.rep.events.length; if (!g) return;
      const cur = g.querySelector('.cur'); cur.style.left = ((this.at + 0.5) / n) * 100 + '%'; cur.style.width = `max(3px, ${100 / n}%)`;
      g.setAttribute('aria-valuenow', this.at + 1); g.setAttribute('aria-valuetext', `${this.title(this.rep.events[this.at])}, ${pct(this.points()[this.at])}`);
      const l = $('rv-list'), on = l.querySelector('[aria-current]'), to = l.children[this.at + 1];
      if (on) on.removeAttribute('aria-current');
      if (to) { to.setAttribute('aria-current', 'true'); if (l.offsetParent && l.scrollHeight > l.clientHeight) l.scrollTop = to.offsetTop - l.offsetTop - l.clientHeight / 2 + 20; }
    }
    moves() { // every decision by name
      $('rv-list').innerHTML = `<h3>All moves <button type="button" data-go="rev" data-a="auto">${ICON.play}Play on by itself</button></h3>${this.rep.events.map((e, i) => `<button type="button" class="ml ${e.p === this.me ? 'a' : 'b'}" data-go="rev" data-a="goto-${i}"><i class="chip" style="--chip:var(--face${e.p})"></i><span class="sr">${esc(this.name(e.p))}</span><span class="ml-d">${e.kind === 'move' ? e.rec.d.join('-') : ''}</span><span class="ml-m">${esc(e.kind === 'move' ? (e.rec.steps.length ? R.notation(e.rec.steps) : 'no move') : this.what(e))}</span>${e.cls ? `${badge(e.cls)}<span class="sr">${K[e.cls].name}</span>` : ''}</button>`).join('')}`;
    }

    // ---- by itself
    async run() {
      this.auto = true; this.nav();
      const my = this.turn = {};
      while (this.auto && this.turn === my && this.at < this.rep.events.length - 1) {
        const i = this.at + 1; await this.go(i); if (!this.auto || this.turn !== my || this.at !== i) return;
        const e = this.rep.events[i], calm = !e.cls || !(K[e.cls].bad || ['brilliant', 'great'].includes(e.cls));
        await new Promise((ok) => setTimeout(ok, e.forced ? 700 : calm ? 1300 : 3200));
        if (this.play.rev !== this) return;
      }
      if (this.turn === my) { this.auto = false; this.nav(); }
    }
    halt() { if (this.auto) { this.auto = false; this.turn = null; if (this.mode === 'steps') this.nav(); } }

    // ---- the exercise: one's own mistakes again, three tries each
    startDrill(list, single = false) { this.drill = { list, k: 0, res: list.map(() => null), single }; this.puzzle(); }
    puzzle() {
      const d = this.drill, i = d.list[d.k];
      this.at = i; this.pick = null; this.drillOver = false; d.tries = 0; d.nudged = 0;
      if (this.mode !== 'steps') { this.show('steps'); this.timeline(); this.moves(); }
      this.cursor(); this.setUp();
    }
    // Put the position back and let the player move.
    setUp(hint = '') {
      const e = this.rep.events[this.at], r = e.rec, g = this.game, p = this.play, v = this.view, d = this.drill, b = unpack(r.b), left = R.diceList(...r.d).sort((x, y) => y - x);
      this.stopTry(); this.tok++; this.pick = null; this.board = null;
      p.m = new Match({ saved: { ...g, mode: 'two', board: r.b, start: r.b, phase: 'move', turn: e.p, dice: r.d, left, steps: [], result: null, log: [{ t: 'open' }], cube: r.c.cube, owner: r.c.owner } });
      p.sel = null; p.busy = false; p.practice = () => this.check();
      v.clearMarks(); v.clearArrows(); v.show(b, { glide: true }); v.clearDice(); v.setDice(e.p, left); this.cube(r.c);
      const you = this.neutral ? this.name(e.p) : 'You';
      this.task('Find a better move', hint || `${you} played ${R.notation(r.steps)} here, and it cost ${e.err.toFixed(2)}.`, hint ? '' : d.tries ? '' : `${plural(TRIES, 'try').replace('trys', 'tries')}. Move the checkers on the board.`);
      this.bar();
      p.refresh();
      if (!hint && !d.tries) v.arrows(e.p, b, r.steps, 'yours');
      this.foot([d.nudged < 2 && ['nudge', d.nudged ? 'Another hint' : 'Hint'], ['solve', 'Show me'], this.skipper()]);
    }
    skipper() { const d = this.drill; return d.single ? ['stop', 'Stop', 1] : ['skip', d.k + 1 < d.list.length ? 'Skip' : 'Finish', 1]; }
    // The panel during the exercise: where one is in the set, what to do, how it went.
    task(title, text, small = '', cls = null) {
      const d = this.drill, left = TRIES - d.tries;
      $('rv-body').classList.remove('listing'); $('rv-alts').innerHTML = '';
      $('rv-say').innerHTML = `<div class="rv-set">${d.single ? '' : `<ol aria-label="Puzzle ${d.k + 1} of ${d.list.length}">${d.list.map((_, i) => `<li class="${d.res[i] ? (d.res[i].ok ? 'ok' : 'no') : i === d.k ? 'now' : ''}"></li>`).join('')}</ol><span>${d.k + 1} of ${d.list.length}</span>`}</div><div class="rv-h">${cls ? badge(cls, 'lg') : ''}<h2>${esc(title)}</h2></div><p class="rv-why">${esc(text)}</p>${small ? `<p class="rv-mean">${esc(small)}</p>` : ''}${d.res[d.k] || left === TRIES || left < 1 ? '' : `<p class="rv-mean">${left === 1 ? 'One try' : 'Two tries'} left.</p>`}`;
      $('rv-n').textContent = 'Exercise'; $('rv-body').scrollTop = 0; this.fold();
    }
    foot(list) { const n = $('rv-nav'); n.className = 'rv-nav drill'; n.innerHTML = list.filter(Boolean).map(([a, t, go]) => `<button type="button" class="btn${go === 2 ? ' pri' : ''}" data-go="rev" data-a="${a}"><span>${t}</span></button>`).join(''); }
    stopTry() {
      const p = this.play;
      if (!p.practice) return;
      p.practice = null; p.m = this.m; p.sel = null; p.busy = false;
      p.center(); this.view.clearMarks(); this.view.hot.classList.remove('live'); this.view.focusable(0, []);
    }
    async check() {
      const p = this.play, e = this.rep.events[this.at], r = e.rec, d = this.drill, tok = ++this.tok, end = R.clone(p.m.board), steps = p.m.s.steps.slice();
      p.busy = true; p.center();
      const a = await p.judge(unpack(r.b), e.p, r.d, r.c, end, 'urgent', 2).catch(() => null);
      if (tok !== this.tok || p.rev !== this || this.drill !== d) return;
      this.stopTry();
      this.board = end;
      // The review itself may have judged the best play from fewer rolls ahead: what it called best is right here too.
      const same = R.key(end) === R.key(this.endOf(r, r.a.top[0].s)), err = same ? 0 : a ? a.err : 0, c = V.byLoss(err), ok = err < V.LIMITS.excellent;
      this.view.clearArrows(); this.view.dimDice(e.p); this.view.badge(e.p, steps[steps.length - 1].to, badge(c));
      Sound.play(ok ? 'win' : 'lose', 0.5);
      d.tries++;
      if (ok) return this.solved(true, steps, c);
      if (d.tries >= TRIES) return this.solved(false);
      this.task(err < V.LIMITS.good ? 'Very close' : 'Not that one', `${R.notation(steps)} costs ${err.toFixed(2)}${Math.abs(err - e.err) < 0.005 ? ', the same as before' : err < e.err ? `, better than the ${e.err.toFixed(2)} before` : `, more than the ${e.err.toFixed(2)} before`}.`, '', c);
      this.foot([d.nudged < 2 && ['nudge', d.nudged ? 'Another hint' : 'Hint'], ['solve', 'Show me'], ['again', 'Try again', 2]]);
      this.grab('again');
    }
    endOf(r, steps) { const x = unpack(r.b); for (const s of steps) R.applyTo(x, r.p, s.from, s.to); return x; }
    nudge() { const d = this.drill, e = this.rep.events[this.at]; d.nudged = Math.min(2, d.nudged + 1); this.setUp(V.nudge(e, d.nudged)); }
    solved(ok, steps, cls) {
      const d = this.drill, e = this.rep.events[this.at], best = e.rec.a.top[0], more = d.k + 1 < d.list.length;
      this.stopTry();
      d.res[d.k] = { ok, tries: d.tries, nudged: d.nudged };
      const why = this.tell(this.at).join(' ').replace('Yours', 'Your move in the game').replace(/, this (\d)/, ', the one in the game $1'), first = ok && d.tries === 1 && !d.nudged;
      if (ok) { this.task(first ? 'First try' : 'You found it', R.notation(steps) === R.notation(best.s) ? why : `${R.notation(steps)} is as good as it gets. ${why}`, '', cls); } else {
        this.task('Here it is', why, '', 'best'); this.pick = 0; this.bar(); this.draw(true);
      }
      this.foot([['again', 'Once more'], d.single ? ['stop', 'Done', 2] : ['skip', more ? 'Next one' : 'See how it went', 2]]);
      this.grab(d.single ? 'stop' : 'skip');
    }
    grab(a) { const b = this.panel.querySelector(`[data-a="${a}"]`); if (b) b.focus({ preventScroll: true }); }
    skip() {
      const d = this.drill;
      this.stopTry(); d.res[d.k] = d.res[d.k] || { ok: false, tries: d.tries, skipped: true };
      if (d.k + 1 < d.list.length) { d.k++; return this.puzzle(); }
      this.tally();
    }
    tally() { // the end of the set
      const d = this.drill, n = d.list.length, ok = d.res.filter((x) => x.ok), first = ok.filter((x) => x.tries === 1 && !x.nudged).length, missed = d.list.filter((_, i) => !d.res[i].ok);
      this.drillOver = true; this.tok++; this.view.clearMarks(); this.view.clearArrows();
      $('rv-alts').innerHTML = ''; $('rv-n').textContent = 'Exercise';
      const text = ok.length === n ? (first === n ? 'Every one at the first try.' : `${first ? `${first} at the first try. ` : ''}${n === 1 ? 'Solved' : 'All of them solved'} in the end.`) : ok.length ? `${first ? `${first} at the first try. ` : ''}${plural(missed.length, 'position')} still to crack.` : (n === 1 ? 'A hard one. Look at the hint, then try it once more.' : 'Hard ones. Look at the hints, then try them once more.');
      $('rv-say').innerHTML = `<p class="rv-score"><b>${ok.length}</b> of ${n} found</p><p class="rv-why">${text}</p><div class="rv-res">${d.list.map((i, k) => { const e = this.rep.events[i], x = d.res[k]; return `<button type="button" data-go="rev" data-a="goto-${i}">${badge(x.ok ? 'best' : e.cls)}<span>${esc(R.notation(e.rec.a.top[0].s))}<small>${x.ok ? (x.nudged ? 'with a hint' : x.tries === 1 ? 'first try' : `${x.tries} tries`) : x.skipped && !x.tries ? 'skipped' : 'not found'}</small></span></button>`; }).join('')}</div>`;
      $('rv-body').scrollTop = 0; this.fold();
      this.foot([missed.length && ['missed', missed.length === n ? 'Once more' : 'Try the rest again'], ['summary', 'Report', 2]]);
      this.missed = missed; this.grab('summary');
    }

    // ---- buttons, keys and fingers
    action(a) {
      const d = this.drill;
      if (a !== 'auto') this.halt();
      if (a === 'exit') return this.exit();
      if (a === 'summary') { this.stopTry(); this.tok++; this.drill = null; this.drillOver = false; this.pick = null; this.summary(); $('rp-title').focus({ preventScroll: true }); return; }
      if (a === 'start') { this.drillOver = false; const p = this.go(Math.max(0, this.at), this.at < 0); this.grab('next'); return p; }
      if (a === 'drill') { const l = this.mine(); return l.length && this.startDrill(l); }
      if (a.startsWith('goto-')) { this.drillOver = false; const p = this.go(+a.slice(5), this.mode === 'report'); return p; }
      if (a === 'retry') { const e = this.rep.events[this.at]; return e && e.kind === 'move' && e.cls && K[e.cls].bad && this.startDrill([this.at], true); }
      if (d) { // during the exercise
        if (a === 'nudge') return this.nudge();
        if (a === 'solve') return this.solved(false);
        if (a === 'again') { if (d.res[d.k]) { d.res[d.k] = null; d.tries = 0; d.nudged = 0; } return this.setUp(); }
        if (a === 'skip') return this.skip();
        if (a === 'missed') return this.startDrill(this.missed);
        if (a === 'stop') return this.go(this.at, false);
        return;
      }
      if (a === 'auto') { if (this.auto) return this.halt(); this.grab('next'); return this.run(); }
      if (a === 'list') { const on = !$('rv-body').classList.contains('listing'); $('rv-body').classList.toggle('listing', on); $('rv-count').setAttribute('aria-expanded', String(on)); return this.cursor(); }
      if (a === 'next') return this.go(this.at + 1);
      if (a === 'prev') return this.go(this.at - 1, false);
      if (a === 'key') { const i = this.stops().i.find((x) => x > this.at); return i !== undefined && this.go(i); }
      if (a === 'key-back') { const i = this.stops().i.filter((x) => x < this.at).pop(); return i !== undefined && this.go(i); }
      if (a.startsWith('alt-')) { const k = a.slice(4), to = k === 'p' ? 'p' : +k; this.pick = to === 'p' || this.pick === to ? null : to; this.press(); this.bar(); return this.draw(true); }
    }
    key(k, e) {
      const t = e.target, button = t.closest && t.closest('button'), steps = this.mode === 'steps';
      if (k === 'escape') { if (steps) this.action('summary'); else if (this.at >= 0) this.action('start'); else this.exit(); return true; }
      if (!steps) return false;
      if (this.drill) return false;
      if (k === 'arrowright' || (k === ' ' && !button)) this.action('next'); else if (k === 'arrowleft') this.action('prev');
      else if (k === 'arrowdown' || k === 'n') this.action('key'); else if (k === 'arrowup') this.action('key-back');
      else if (k === 'b') { const c = this.rep.events[this.at]; if (c.kind === 'move' && c.rec.a && !c.forced && c.rec.steps.length) this.action('alt-0'); } else if (k === 'r') this.action('retry'); else if (k === 'p') this.action('auto');
      else return false;
      return true;
    }
    swipe(el) { // left and right through the game, anywhere on the panel but the strip
      let d = null;
      el.addEventListener('pointerdown', (e) => { d = e.pointerType === 'touch' && !e.target.closest('.gr') ? { x: e.clientX, y: e.clientY, id: e.pointerId } : null; });
      addEventListener('pointerup', this.up = (e) => {
        if (!d || e.pointerId !== d.id) return;
        const x = e.clientX - d.x, y = e.clientY - d.y; d = null;
        if (Math.abs(x) < 44 || Math.abs(x) < 2 * Math.abs(y) || this.drill || this.mode !== 'steps') return;
        this.swiped = Date.now(); this.action(x < 0 ? 'next' : 'prev');
      });
      el.addEventListener('pointercancel', () => { d = null; });
      el.addEventListener('click', (e) => { if (Date.now() - (this.swiped || 0) < 350) { e.stopPropagation(); e.preventDefault(); } }, true); // the end of a swipe is not a tap
    }
    tear() { // take the review off the screen
      this.tok++; this.auto = false; this.turn = null; this.stopTry();
      removeEventListener('pointerup', this.up);
      for (const e of [this.page, this.ev, this.line, this.panel]) e.remove();
      const el = this.app.el; delete el.dataset.review; el.classList.remove('reviewing', 'rv-big', 'rv-under');
    }
    exit() {
      const p = this.play, v = this.view;
      if (p.rev !== this) return;
      this.tear();
      p.rev = null; p.m = this.kept; p.cardHtml = null; p.card('');
      v.clearMarks(); v.clearArrows(); v.clearDice(); $('match').innerHTML = '';
      this.app.tools(); this.app.fit();
      this.back();
    }
  }
  root.BG.Reviewer = Reviewer;
  root.BG.badge = badge;
})(self);
