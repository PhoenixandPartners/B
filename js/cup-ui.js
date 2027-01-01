// The tournament screens: the list of events, one event before the start, the
// bracket or the league table, match and round summaries, and the prize-giving.
// What happens in a tournament is decided in cup.js, the other tables are played
// in cup-hall.js, and watching them is cup-watch.js.
(function (root) {
  const { Cup: C, Store, Engine, Sound, Trophies: T, Art, Hall, Rules: R } = root.BG;
  const { $, esc, plural, wait } = root.BG.util;
  const STEPS = { 1: 'A friendly start', 2: 'Harder', 3: 'The strongest players' };
  const RANK = { gold: 5, silver: 4, bronze: 3, plate: 2, dish: 1 };
  const LEFT = 'M15 5l-7 7 7 7';
  const svg = (d) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const day = (at) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const sheetOpen = () => $('sheet').open;

  const UI = {
    c: null, view: null, see: 0, len: 5, speed: 0,
    get app() { return root.BG.App; },

    // ---- loading and saving
    load() {
      this.c = C.restore(Store.loadCup());
      this.see = this.c ? this.c.round : 0;
      this.hall.open(this.c);
    },
    save(soft) { if (this.c) { this.hall.note(); this.dirty = 0; Store.saveCup(this.c, soft); } },
    match() { // the person's own match, as far as it was played, or null
      const s = Store.loadCupMatch(), m = this.c && C.mineIn(this.c);
      return s && m && m.won === null && s.cup && s.cup.id === this.c.id && s.cup.m === m.id ? s : null;
    },
    keep(s) { // Play saves here instead of in the place for friendly matches
      if (this.c && s.cup.id === this.c.id) { const m = C.byId(this.c, s.cup.m); Store.saveCupMatch(m && m.won === null ? s : null); }
    },
    // Is the person at the tournament now? The other tables only play while they are.
    get here() { const a = this.app, m = a.play && a.play.m; return !!this.c && !this.c.over && (a.screen === 'cup' || (a.screen === 'play' && !!m && !!m.s.cup && m.s.cup.id === this.c.id)); },
    allow(heavy) {
      if (document.hidden || !this.here || !this.app.levels().length) return false;
      const p = this.app.play, s = p.m && p.m.s;
      if (this.app.screen !== 'play' || (s && s.phase === 'over')) return !heavy || Engine.idle;
      if (p.rev) return !heavy || (Engine.idle && !p.practice);
      // The person is playing. A short look (a few thousandths of a second) may go in at any
      // time; a long one only as their turn begins, so it is done before the opponent has to think.
      return !heavy || (Engine.where === 'worker' && Engine.idle && !p.hinted && !p.auto && s.turn >= 0 && p.human(s.turn) && (s.phase === 'roll' || s.phase === 'move') && !s.steps.length);
    },
    gap() { return this.app.screen === 'play' && !this.app.play.rev ? 1500 : 850; },
    event(what, t) { // something happened at another table
      const now = Date.now();
      if (what === 'game') { this.save(); this.changed(); } else if (!this.dirty) this.dirty = now; else if (now - this.dirty > 4000) this.save(true);
      if (this.app.screen === 'cup' && (this.view === 'board')) { this.tickCard(t.mt); this.act(); }
    },
    changed() {
      const p = this.app.play, c = this.c;
      if (this.here && this.app.screen === 'play' && !p.rev && $('card').querySelector('.cu-tick')) p.card(this.ticker());
      if (this.app.screen !== 'cup' || this.view !== 'board') return;
      if (c.format === 'league') this.league();
      for (const m of c.matches) this.tickCard(m);
      this.act();
      if (this.rush && C.roundDone(c)) { if (this.rush === 'all' && C.dueOut(c)) { C.advance(c); this.hall.open(c); this.hall.all = !c.over; this.save(); if (c.over) return this.end(); this.see = c.round; return this.board(); } this.rush = null; }
      if (C.roundDone(c) && !sheetOpen()) this.summary();
    },

    // ---- words
    name(i) { const p = this.c.players[i]; return i === 0 ? 'You' : this.called(p.k); },
    called(k) { return k === 'you' ? 'You' : (this.app.levels().find((l) => l.key === k) || { name: k[0].toUpperCase() + k.slice(1) }).name; },
    kind(m) { return m.k === 'lg' ? `Round ${m.r + 1}` : C.KINDS[m.k]; },
    stake(m) { return m.n === 1 ? 'One game' : `Match to ${m.n}`; },
    how(g) {
      const k = g.how === 'drop' ? 'The double was dropped' : g.how === 'resign' ? 'By resignation' : { 1: 'A single game', 2: 'A gammon', 3: 'A backgammon' }[g.kind];
      return k + (g.cube > 1 ? `, cube at ${g.cube}` : '');
    },
    format(e, n) { return `${e.format === 'cup' ? 'Knockout, 8 players' : 'League, 6 players'}${n ? `, matches to ${n}${e.format === 'cup' ? `, final to ${C.finalOf(n)}` : ''}` : ''}`; },
    score(m, i) { return m.score[m.p.indexOf(i)]; },
    token(i, px) { const k = this.c.players[i].k; return this.face(k, px); },
    face(k, px) { return k === 'you' ? `<i class="cu-me" style="width:${px}px;height:${px}px"></i>` : this.app.medal(k, px, 'plain'); },
    pic(e, metal, h, cls = '') { return `<canvas class="cu-pic ${cls}" data-cup="${e}" data-metal="${metal || ''}" data-h="${h}" style="height:${h}px;width:${Math.round(h * 100 / 136)}px"></canvas>`; },
    async paint(box) { // cups take a moment to draw, so one at a time
      for (const c of box.querySelectorAll('canvas[data-cup]')) {
        if (c.dataset.drawn) continue;
        await wait(0); if (!c.isConnected) continue;
        const src = Art.trophy(c.dataset.cup, c.dataset.metal || null, +c.dataset.h, { dpr: 2 });
        c.width = src.width; c.height = src.height; c.getContext('2d').drawImage(src, 0, 0); c.dataset.drawn = 1; c.classList.add('in');
      }
    },
    plaque(title, line, metal) { return `<span class="plq m-${metal || 'none'}"><b>${esc(title)}</b><small>${esc(line)}</small></span>`; },

    // ---- the home screen
    homeButton() {
      const c = this.c, wins = this.cups().filter((x) => x.place === 1).length;
      if (!c) return { first: '', small: wins ? `${plural(wins, 'cup')} won` : 'Cups and leagues' };
      const e = C.eventOf(c.event), m = C.mineIn(c), s = this.match();
      const line = c.over ? 'See how it ended' : m && m.won === null ? `${this.name(C.other(m, 0))}, ${s || m.games.length ? `${this.score(m, 0)}–${this.score(m, C.other(m, 0))} in the ` : ''}${this.kind(m).toLowerCase()}` : C.roundName(c, c.round);
      return { first: `<button class="go first" data-go="cup">${esc(e.name)}<small>${esc(line)}</small></button>`, small: 'One in progress' };
    },

    // ---- the frame every screen here shares
    frame(view, title, sub, body, { foot = '', back = 'home', cls = '', more = '' } = {}) {
      const a = this.app, p = a.play, el = this.el();
      this.view = view;
      if (a.screen !== 'cup') {
        if (this.watching) { this.watching.stop(); this.watching = null; }
        p.stop(); clearInterval(p.count); p.count = null; if (p.rev) p.rev.tear(); p.m = null; p.rev = null; p.practice = null;
        p.view.clearMarks(); p.view.clearArrows();
      }
      a.screen = 'cup'; a.el.dataset.screen = 'cup';
      try { sessionStorage.setItem('backgammon.playing', 'table'); } catch (_) { /* fine without */ }
      a.close();
      el.className = `v-${view} ${cls}`;
      el.innerHTML = `<header class="cu-top"><button class="cu-ib" data-go="${back}" aria-label="Back">${svg(LEFT)}</button><div class="cu-h"><h2 id="cu-title" tabindex="-1">${esc(title)}</h2>${sub ? `<p>${esc(sub)}</p>` : ''}</div>${more}</header><div class="cu-act" id="cu-act" ${foot ? '' : 'hidden'}>${foot}</div><div class="cu-body" id="cu-body">${body}</div>`;
      a.paintMedals(el); $('cu-title').focus({ preventScroll: true });
    },
    el() { let e = $('cup'); if (!e) { e = document.createElement('section'); e.id = 'cup'; e.setAttribute('aria-labelledby', 'cu-title'); this.app.el.append(e); } return e; },
    left() { // gone home, or to a friendly match
      if (this.watching) { this.watching.stop(); this.watching = null; }
      this.rush = null; this.hall.all = false; if (this.c && this.dirty) this.save(true);
    },

    // ---- the events
    cups() { return (Store.book.cups || []).filter((x) => !x.helped); },
    best(key) { // the finest thing won in this event
      let top = null;
      for (const x of this.cups()) if (x.e === key) { const q = C.prize(x.f, x.place); if (q.metal && (!top || RANK[q.metal] > RANK[top.metal])) top = { ...q, n: 0 }; }
      if (top) top.n = this.cups().filter((x) => x.e === key && C.prize(x.f, x.place).metal === top.metal).length;
      return top;
    },
    strip(e, px) { return `<span class="cu-strip">${e.field.map((k) => this.app.medal(k, px, 'plain')).join('')}</span>`; },
    list() {
      const rate = (k) => (this.app.levels().find((l) => l.key === k) || {}).rating, c = this.c;
      const row = (e) => { const b = this.best(e.key), lo = rate(e.field[0]), hi = rate(e.field[e.field.length - 1]); return `<button class="cu-ev" data-go="cup-ev" data-e="${e.key}">${this.pic(e.key, b ? b.metal : null, 88)}<span class="cu-et"><b>${esc(e.name)}</b><span>${this.format(e)}${lo ? `, rated ${lo} to ${hi}` : ''}</span>${this.strip(e, 26)}${b ? `<em>${esc(b.name)}${b.n > 1 ? `, ${b.n} times` : ''}</em>` : ''}</span></button>`; };
      this.frame('list', 'Tournaments', '', `${c ? `<button class="go first cu-on" data-go="cup">Continue the ${esc(C.eventOf(c.event).name)}<small>${c.over ? 'It is over. See how it ended' : C.roundName(c, c.round)}</small></button>` : ''}
        ${[1, 2, 3].map((s) => `<section class="cu-step"><h3>${STEPS[s]}</h3>${C.EVENTS.filter((e) => e.step === s).map(row).join('')}</section>`).join('')}
        <p class="cu-foot">The other players are the computer opponents you know. They play their matches too, move by move, and you can watch them. <button class="cu-link" data-go="cup-rules">Tournament rules</button></p>`);
      this.paint(this.el());
    },
    page(key) { // one event, before the start
      const e = C.eventOf(key), me = Math.round(Store.book.rating), ls = this.app.levels(), rate = (k) => (ls.find((l) => l.key === k) || { rating: 1500 }).rating;
      const field = [...e.field.map((k) => ({ k, r: rate(k) })), { k: 'you', r: me }].sort((a, b) => b.r - a.r), past = (Store.book.cups || []).filter((x) => x.e === key).slice(-6).reverse();
      const prizes = e.format === 'cup' ? [['gold', 'Winner'], ['silver', 'Runner-up'], ['bronze', 'Third place'], ['plate', 'Plate winner']] : [['gold', 'Winner'], ['silver', 'Runner-up'], ['bronze', 'Third place']];
      const pick = `<fieldset class="cu-len"><legend>Matches to</legend><div class="pick" role="radiogroup">${C.LENGTHS.map((n) => `<label><input type="radio" name="cu-len" value="${n}" ${n === this.len ? 'checked' : ''}><span>${n}</span></label>`).join('')}</div><p class="dim" id="cu-lent">${this.lenText(e)}</p></fieldset>`;
      this.frame('event', e.name, this.format(e), `<div class="cu-hero">${this.pic(key, 'gold', 236, 'big')}</div>
        <div class="cu-info"><p class="cu-lead">${esc(e.blurb)}</p>
        <section><h3>Who is playing</h3><ol class="cu-field">${field.map((p) => `<li class="${p.k === 'you' ? 'me' : ''}">${this.face(p.k, 46)}<b>${esc(this.called(p.k))}</b><span>${p.r}</span></li>`).join('')}</ol></section>
        ${pick}
        <section><h3>How it works</h3><p>${e.format === 'cup' ? 'Win and you go on: quarter-final, semi-final, final. Lose your first match and you play on for the Plate, the cup for the four who lost first. Lose a semi-final and you play for third place. So you always have at least two matches.' : 'Everyone plays everyone once, in five rounds. The most matches won comes first. If players are level, the better points difference decides, then the match between them.'}</p></section>
        <section><h3>What you can win</h3><ul class="cu-prizes">${prizes.map(([m, t]) => `<li>${this.pic(key, m, 92)}<span>${t}</span></li>`).join('')}</ul><p class="dim">Hints are allowed, but a tournament in which you use one gives no trophy.</p></section>
        ${past.length ? `<section><h3>Past winners</h3><ul class="cu-past">${past.map((x) => `<li>${this.face(x.champ, 28)}<b>${esc(this.called(x.champ))}</b><span>${day(x.at)}${x.champ === 'you' ? '' : `, you: ${esc(C.prize(x.f, x.place).name.toLowerCase())}`}</span></li>`).join('')}</ul></section>` : ''}
        <p><button class="cu-link" data-go="cup-rules">Tournament rules</button></p></div>`,
      { back: 'cup-list', foot: this.c ? `<p>You are still in the ${esc(C.eventOf(this.c.event).name)}.</p><button class="btn pri" data-go="cup">Go there</button>` : `<button class="btn pri fill" data-go="cup-start" data-e="${key}" ${ls.length ? '' : 'disabled'}>Make the draw</button>` });
      this.evt = e; this.paint(this.el());
    },
    lenText(e) { const n = this.len; return n === 1 ? `One game decides each match${e.format === 'cup' ? ', and the final is to 3' : ''}. Quick, and the dice count for more.` : `${{ 3: 'Short matches', 5: 'The usual length', 7: 'Long matches, where the better player has the edge' }[n]}${e.format === 'cup' ? `. The final is to ${C.finalOf(n)}` : ''}.`; },
    start(key) {
      if (this.c || !this.app.levels().length) return;
      this.c = C.create({ event: key, length: this.len, levels: this.app.levels(), rating: Store.book.rating });
      Store.saveCupMatch(null); this.see = 0;
      this.hall.open(this.c); this.save();
      this.board(true);
      if (!still()) this.c.players.forEach((_, i) => setTimeout(() => { if (this.view === 'board') Sound.play('place', 0.5); }, 320 + i * 190));
    },

    // ---- the tournament itself
    board(drawing) {
      const c = this.c;
      if (!c) return this.list();
      if (c.over) return this.end();
      const e = C.eventOf(c.event), more = `<button class="cu-ib" data-go="cup-more" aria-label="More">${svg('M5 12h.01M12 12h.01M19 12h.01')}</button>`;
      this.see = Math.min(this.see, C.roundsOf(c) - 1);
      this.frame('board', e.name, this.format(e, c.length).replace(/^.*?, \d players, /, '').replace(/^m/, 'M'), c.format === 'cup' ? this.tree() : '<div class="cu-league" id="cu-league"></div>', { foot: ' ', more, cls: `${c.format}${drawing ? ' drawing' : ''}` });
      if (c.format === 'league') this.league(); else this.snap();
      this.act();
      if (drawing) setTimeout(() => this.el().classList.remove('drawing'), 2600);
      if (C.roundDone(c) && c.told < c.round) this.summary();
    },
    // A match as a slip of two names. The person's own is marked.
    slip(m) {
      const c = this.c, t = this.hall.table(m.id), mine = C.has(m, 0), s = mine && this.match(), on = m.won === null && m.r === c.round;
      const state = m.won !== null ? (m.ff ? 'Given up' : 'Result') : !on ? this.stake(m) : mine ? (s || m.games.length ? 'Your match, started' : 'Your match') : `<span class="cu-tv">${m.games.length + 1 > 1 ? `Game ${m.games.length + 1}` : 'Live'}</span>${t && t.m.s.cube > 1 ? ` cube ${t.m.s.cube}` : ''}`;
      const side = (q) => {
        const i = m.p[q];
        if (i === null) return `<span class="cu-p none"><i class="cu-q"></i><span>${esc(this.maybe(m, q))}</span></span>`;
        const d = c.round === 0 && m.r === 0 ? `style="--d:${c.matches.indexOf(m) * 2 + q}"` : '';
        return `<span class="cu-p ${m.won === i ? 'win' : m.won !== null ? 'out' : ''} ${i === 0 ? 'me' : ''}" ${d}>${this.token(i, 26)}<span>${esc(this.name(i))}</span><b>${on || m.won !== null ? m.score[q] : ''}</b></span>`;
      };
      return `<span class="cu-cap"><span>${esc(this.kind(m))}</span><span>${state}</span></span>${side(0)}${side(1)}`;
    },
    maybe(m, q) { // who could still come to this place
      const f = Object.keys(C.FEED).find((id) => C.FEED[id].some((x) => x && x[0] === m.id && x[1] === q)), a = C.byId(this.c, f);
      return a && !a.p.includes(null) ? `${this.name(a.p[0])} or ${this.name(a.p[1])}`.replace('or You', 'or you') : 'Not known yet';
    },
    cell(m, cls = '') {
      const c = this.c, mine = C.has(m, 0);
      return `<div class="cu-cell ${m.id} k-${m.k} ${m.won === 0 && C.FEED[m.id] ? 'path' : ''} ${cls}"><button class="cu-m ${mine ? 'mine' : ''} ${m.won !== null ? 'done' : m.r === c.round ? 'now' : 'later'}" data-go="cup-m" data-id="${m.id}" aria-label="${esc(this.aloud(m))}" ${m.p.includes(null) ? 'disabled' : ''}>${this.slip(m)}</button></div>`;
    },
    aloud(m) { // a slip in one sentence, for a screen reader
      const on = m.won === null && m.r === this.c.round, [a, b] = [0, 1].map((q) => (m.p[q] === null ? this.maybe(m, q) : this.name(m.p[q])));
      return `${this.kind(m)}: ${on || m.won !== null ? `${a} ${m.score[0]}, ${b} ${m.score[1]}` : `${a} against ${b}`}. ${m.won !== null ? `${this.name(m.won)} won.` : !on ? `${this.stake(m)}, still to come.` : C.has(m, 0) ? 'Your match.' : `Game ${m.games.length + 1} is being played.`}`;
    },
    tickCard(m) {
      const b = this.el().querySelector(`.cu-m[data-id="${m.id}"]`);
      if (!b) return;
      const was = document.activeElement === b, old = b.parentElement, t = document.createElement('div'); t.innerHTML = this.cell(m);
      const html = t.innerHTML; if (old.dataset.h === html) return;
      const fresh = t.firstChild; fresh.dataset.h = html; old.replaceWith(fresh); this.app.paintMedals(fresh); if (was) fresh.firstChild.focus({ preventScroll: true });
    },
    tree() {
      const c = this.c, at = (id) => this.cell(C.byId(c, id)), out = C.byId(c, 'qf0').won === null;
      return `<nav class="cu-tabs" aria-label="Rounds">${[0, 1, 2].map((r) => `<button data-go="cup-tab" data-r="${r}">${C.roundName(c, r)}</button>`).join('')}</nav>
        <div class="cu-rounds" id="cu-rounds"><div class="cu-tree main">${['qf0', 'qf1', 'qf2', 'qf3', 'sf0', 'sf1', 'final'].map(at).join('')}<div class="cu-cell cup-pic">${this.pic(c.event, 'gold', 108)}</div>${at('third')}</div>
        <div class="cu-tree second"><div class="cu-plate"><h3>The Plate</h3><p>${'The four who lose their quarter-final play on here, for a smaller cup.'}</p></div>${['ps0', 'ps1', 'pf'].map(at).join('')}</div></div>`;
    },
    snap() { // upright phones: one round at a time, sideways
      const box = $('cu-rounds'), tabs = [...this.el().querySelectorAll('.cu-tabs button')];
      this.paint(this.el());
      const col = () => { const a = box.querySelector('.qf0'), b = box.querySelector('.sf0'); return b.offsetLeft - a.offsetLeft; };
      const mark = () => { const end = box.scrollLeft + box.clientWidth >= box.scrollWidth - 4, r = end && box.scrollWidth > box.clientWidth + 4 ? 2 : Math.min(2, Math.round(box.scrollLeft / Math.max(1, col()))); tabs.forEach((t, i) => t.setAttribute('aria-current', i === r ? 'true' : 'false')); };
      this.toRound = (r, smooth) => box.scrollTo({ left: r * col(), behavior: smooth && !still() ? 'smooth' : 'instant' });
      box.onscroll = mark; this.toRound(this.see); mark();
    },
    league() {
      const c = this.c, box = $('cu-league'), n = C.roundsOf(c), rows = C.table(c), played = c.matches.some((m) => m.won !== null); // no medals before anything is won
      if (!box) return;
      const form = (t) => Array.from({ length: n }, (_, r) => `<i class="${t.form[r] === undefined ? (r === c.round ? 'now' : '') : t.form[r] ? 'w' : 'l'}"></i>`).join('');
      box.innerHTML = `<div class="cu-tablebox"><table class="cu-table"><thead><tr><th></th><th scope="col">Player</th><th scope="col" class="f">Rounds</th><th scope="col" class="r">Won</th><th scope="col" class="r">Points</th></tr></thead><tbody>${rows.map((t, i) => `<tr class="${t.i === 0 ? 'me' : ''}"><td><i class="pos ${played ? `p${i + 1}` : ''}">${i + 1}</i></td><th scope="row">${this.token(t.i, 30)}<span>${esc(this.name(t.i))}</span></th><td class="f" aria-label="${t.won} won, ${t.lost} lost">${form(t)}</td><td class="r"><b>${t.won}</b><span class="of">/${t.played}</span></td><td class="r">${t.diff > 0 ? '+' : t.diff < 0 ? '−' : ''}${Math.abs(t.diff)}</td></tr>`).join('')}</tbody></table><p class="cu-tie">Points are those won minus those lost. Level on wins: the better points difference, then the match between them.</p></div>
        <div class="cu-fix"><nav class="cu-tabs" aria-label="Rounds">${Array.from({ length: n }, (_, r) => `<button data-go="cup-tab" data-r="${r}" aria-current="${r === this.see}">${r === c.round ? 'Round ' : ''}${r + 1}</button>`).join('')}</nav><div class="cu-slips">${C.inRound(c, this.see).map((m) => this.cell(m)).join('')}</div></div>`;
      this.app.paintMedals(box);
    },
    tab(r) { this.see = r; if (this.c.format === 'league') { this.league(); this.el().querySelector(`[data-go=cup-tab][data-r="${r}"]`).focus(); } else if (this.toRound) this.toRound(r, true); },

    // What to do next: one line and one button, always in the same place.
    act() {
      const c = this.c, box = $('cu-act'); if (!box || this.view !== 'board') return;
      const m = C.mineIn(c), left = this.hall.left;
      let html;
      if (m && m.won === null) {
        const foe = C.other(m, 0), s = this.match();
        html = `<p><b>${esc(this.kind(m))}</b> ${s || m.games.length ? `${this.score(m, 0)}–${this.score(m, foe)} against ${esc(this.name(foe))}` : `You play ${esc(this.name(foe))}, rated ${c.players[foe].r}`}</p><button class="btn pri" data-go="cup-play">${s || m.games.length ? 'Go on playing' : 'Play'}</button>`;
      } else if (C.roundDone(c)) html = `<p><b>${esc(C.roundName(c, c.round))}</b> All results are in</p><button class="btn pri" data-go="cup-sum">${c.round + 1 < C.roundsOf(c) ? 'Go on' : 'Prize-giving'}</button>`;
      else if (this.rush) {
        const f = Math.round(this.hall.progress() * 100), bar = box.querySelector('.cu-bar i');
        if (bar) { bar.style.width = Math.max(f, parseFloat(bar.style.width) || 0) + '%'; $('cu-left').textContent = `${plural(left, 'table')} still playing`; return; }
        html = `<p><b>Playing at full speed</b> <span id="cu-left">${plural(left, 'table')} still playing</span></p><span class="cu-bar" role="img" aria-label="Progress of this round"><i style="width:${f}%"></i></span><button class="btn" data-go="cup-slow">Slow down</button>`;
      } else {
        const gone = C.dueOut(c);
        html = `<p><b>${gone ? 'Your matches are over' : 'Your match is over'}</b> ${plural(left, 'table')} still playing. Tap one to watch</p><button class="btn pri" data-go="cup-rush" data-a="${gone ? 'all' : 'round'}">${gone ? 'Play it all out' : 'Finish the round'}</button>`;
      }
      if (box.dataset.h !== html) { const at = document.activeElement && box.contains(document.activeElement); box.dataset.h = html; box.hidden = false; box.innerHTML = html; if (at) { const b = box.querySelector('button'); if (b) b.focus({ preventScroll: true }); } }
    },

    // ---- the person's own match
    play() {
      const c = this.c, m = c && C.mineIn(c);
      if (!m || m.won !== null) return this.board();
      let s = this.match();
      if (!s) { s = C.replay(c, m).m.s; s.side = Store.settings.last.side === 'dark' ? 'dark' : 'light'; }
      this.rush = null; this.hall.all = false;
      this.app.enter(new root.BG.Match({ saved: s }));
    },
    title(s) { const m = this.c && s.cup && C.byId(this.c, s.cup.m); return m ? this.kind(m) : ''; },
    panel(s) { return `<button class="cu-tag" data-go="cup-look"><b>${esc(s.crawford ? 'Crawford game' : this.title(s))}</b>${this.stake({ n: s.length })}</button>`; },
    ticker() { // the other tables, while you play
      const c = this.c, ms = c ? C.inRound(c).filter((m) => !C.has(m, 0)) : [];
      if (!ms.length) return '';
      return `<div class="cu-tick" aria-live="off"><b>Other tables</b>${ms.map((m) => `<div class="${m.won !== null ? 'done' : ''}" aria-label="${esc(`${this.name(m.p[0])} ${m.score[0]}, ${this.name(m.p[1])} ${m.score[1]}${m.won !== null ? ', finished' : ''}`)}"><span>${esc(this.name(m.p[0]))}</span><b>${m.score[0]}–${m.score[1]}</b><span>${esc(this.name(m.p[1]))}</span></div>`).join('')}</div>`;
    },
    gameOver(s) { // called once, when a game of the person's own match ends
      const c = this.c;
      if (!c || s.cup.id !== c.id) return;
      C.record(c, s.cup.m, s);
      if (s.result.matchOver) Store.saveCupMatch(null);
      this.save();
    },
    after(s) { // one line for the result sheet: where that leaves you
      const c = this.c, m = c && s.cup && s.cup.id === c.id && C.byId(c, s.cup.m);
      if (!m || m.won === null) return '';
      const won = m.won === 0, name = C.eventOf(c.event).name;
      if (m.k === 'lg') { const t = C.table(c).find((x) => x.i === 0); return `That is ${plural(t.won, 'win')} from ${plural(t.played, 'match').replace('matchs', 'matches')} in the ${name}.`; }
      return { qf: won ? 'You are through to the semi-finals.' : 'You play on for the Plate, the cup for those who lost first.', sf: won ? 'You are in the final.' : 'You still have a match to play, for third place.', ps: won ? 'You are in the Plate final.' : 'That was your last match in this tournament.', final: won ? `You have won the ${name}.` : `You finish second in the ${name}.`, third: won ? `You finish third in the ${name}.` : `You finish fourth in the ${name}.`, pf: won ? 'You have won the Plate.' : 'You finish second in the Plate.' }[m.k];
    },
    giveUp(sure) {
      const c = this.c, m = c && C.mineIn(c);
      if (!m || m.won !== null) return;
      if (!sure) return this.app.open('Give up this match?', `<p>${esc(this.name(C.other(m, 0)))} wins the match, and it counts for your rating like any other loss. The tournament goes on.</p>`, '<button class="btn fill" data-go="cup-giveup" data-sure="1">Give up</button><button class="btn pri fill" data-go="close">Keep playing</button>');
      this.lose(m); this.save(); this.board();
    },
    lose(m) { // a match given up is a match lost
      const s = this.match(), foe = this.app.level(this.c.players[C.other(m, 0)].k), b = Store.book;
      if (foe.rating && !(s && s.helped)) T.rate(b, foe.rating, m.n, false);
      b.streak = 0; Store.saveBook();
      if (s && s.helped) this.c.helped = 1; // a hint counts even in a match that was not finished
      C.forfeit(this.c, m.id); Store.saveCupMatch(null);
      if (this.app.screen === 'play') this.app.play.m = null; // nothing of it left to save
    },
    leave(sure) {
      const c = this.c, e = c && C.eventOf(c.event), m = c && C.mineIn(c), begun = m && m.won === null && (this.match() || m.games.length);
      if (!c) return this.list();
      if (!sure) return this.app.open(`Leave the ${e.name}?`, `<p>${c.over ? 'It is over, so nothing is lost.' : `The tournament ends here for you, without a prize.${begun ? ' The match you have begun counts as lost.' : ''}`}</p>`, '<button class="btn fill" data-go="cup-leave" data-sure="1">Leave</button><button class="btn pri fill" data-go="close">Stay</button>');
      if (begun) this.lose(m);
      this.close(); this.list();
    },
    close() { this.c = null; this.rush = null; this.hall.close(); Store.saveCup(null); },

    // ---- sheets
    more() {
      this.app.open(C.eventOf(this.c.event).name, `<div style="display:grid;gap:8px"><button class="btn" data-go="cup-rules">Tournament rules</button>${C.mineIn(this.c) && C.mineIn(this.c).won === null && (this.match() || C.mineIn(this.c).games.length) ? '<button class="btn" data-go="cup-giveup">Give up this match</button>' : ''}<button class="btn" data-go="cup-leave">Leave the tournament</button><button class="btn" data-go="home">Home, and go on later</button></div>`, '<button class="btn pri fill" data-go="close">Done</button>');
    },
    rules() {
      const h = (t, x) => `<div><span class="lab" style="margin-bottom:3px">${t}</span><p>${x}</p></div>`;
      this.app.open('Tournament rules', [
        ['Matches', 'Every match is played to the number of points you choose, with the doubling cube. When someone first gets to one point from winning, the next game is played without the cube: the Crawford rule. The Jacoby rule is not used, so gammons and backgammons always count in full. A cup final is two points longer.'],
        ['The draw', 'In a cup the two highest rated players start in opposite halves, so they can only meet in the final. Everyone else is drawn at random.'],
        ['Cups', 'Win and you go on. The four who lose a quarter-final play for the Plate. The two who lose a semi-final play for third place.'],
        ['Leagues', 'Everyone meets everyone once. Most matches won comes first, then points difference, then the matches between those who are level, then points won.'],
        ['The other tables', 'The computer players really play their matches, move by move, at the strength you know them by and with the same sealed dice. Nothing is made up. Tap any match to watch it, and check its dice when a game is over. They play while you are in the tournament and wait when you leave.'],
        ['Hints', 'You may use them. But then this tournament gives no trophy, and that match does not change your rating.'],
        ['Giving up', 'A match you give up is a match lost.'],
      ].map((x) => h(...x)).join(''), '<button class="btn pri fill" data-go="close">Done</button>');
    },
    sheet(id) { // one match: its games, and a way to watch or review them
      const c = this.c, m = C.byId(c, id), t = this.hall.table(id), mine = C.has(m, 0), on = m.won === null;
      if (on && mine && m.r === c.round) return this.play();
      if (on && !t) return this.app.open(this.kind(m), `<p>${esc(this.name(m.p[0]))} and ${esc(this.name(m.p[1]))} play this match, to ${m.n}, in the next round.</p>`, '<button class="btn pri fill" data-go="close">Done</button>');
      if (on) return this.watch(id, m.games.length);
      const big = (q) => `<div class="${m.won === m.p[q] ? 'win' : ''}">${this.token(m.p[q], 56)}<b>${esc(this.name(m.p[q]))}</b><strong>${m.score[q]}</strong></div>`;
      this.app.open(this.kind(m), `<div class="cu-vs">${big(0)}<span>${m.ff ? 'given up' : `to ${m.n}`}</span>${big(1)}</div>
        ${m.games.length ? `<ol class="cu-games">${m.games.map((g, k) => `<li><span><b>${esc(this.name(g.w))}, ${plural(g.pts, 'point')}</b><small>Game ${k + 1}. ${esc(this.how(g))}</small></span>${g.x ? `<button class="btn slim" data-go="cup-watch" data-id="${id}" data-k="${k}">Watch</button><button class="btn slim" data-go="cup-review" data-id="${id}" data-k="${k}">Review</button>` : '<small>Can no longer be replayed</small>'}</li>`).join('')}</ol>` : '<p>No game of this match was finished.</p>'}`, '<button class="btn pri fill" data-go="close">Done</button>');
    },
    readable(m, k) { // a finished game whose record cannot be played back is kept as a result only
      const g = m.games[k]; if (!g) return true;
      try { if (C.replay(this.c, m, k)) return true; } catch (_) { delete g.x; this.save(); }
      this.sheet(m.id); return false;
    },
    watch(id, k) {
      const m = C.byId(this.c, id);
      if (!this.readable(m, k)) return;
      this.app.close(); this.rush = null; this.hall.all = false;
      this.watching = new root.BG.Watch(this, m, k, () => { this.watching = null; this.see = m.r; this.board(); });
      this.app.tools();
    },
    review(id, k) {
      const m = C.byId(this.c, id), back = () => { this.see = m.r; this.board(); if (!sheetOpen()) this.sheet(id); }, kept = C.has(m, 0) && Store.games().find((g) => g.result.at === m.games[k].at);
      if (!kept && !this.readable(m, k)) return;
      const q = kept || (this.read || (this.read = new Map())).get(`${id}|${k}`) || C.replay(this.c, m, k).m.s;
      if (!kept && !C.has(m, 0)) Object.assign(q, { mode: 'bots', names: C.seats(m).map((i) => this.name(i)) }); // two computer players: nobody is "you"
      if (!kept) this.read.set(`${id}|${k}`, q); // what the review worked out is kept until the page closes
      this.app.play.review(q, back);
    },
    summary() { // a round is over
      const c = this.c, m = C.mineIn(c), last = c.round + 1 >= C.roundsOf(c), ms = C.inRound(c);
      c.told = c.round; this.rush = null; this.hall.all = false; this.save();
      const line = (x) => { const w = x.won, l = C.other(x, w), up = c.players[l].r - c.players[w].r >= 150; return `<li class="${C.has(x, 0) ? 'me' : ''}">${this.token(w, 30)}<span><b>${esc(this.name(w))}</b> beat ${esc(l === 0 ? 'you' : this.name(l))}${up ? ', a surprise' : ''}<small>${esc(this.kind(x))}</small></span><strong>${this.score(x, w)}–${this.score(x, l)}</strong></li>`; };
      const next = !last && c.matches.find((x) => x.r === c.round + 1 && C.has(x, 0)), foe = next && !next.p.includes(null) ? C.other(next, 0) : null;
      const head = !m ? 'The round is over.' : m.won === 0 ? (m.k === 'qf' ? 'You won, and you are in the semi-finals.' : m.k === 'sf' ? 'You won, and you are in the final.' : m.k === 'ps' ? 'You won, and you are in the Plate final.' : 'You won your match.') : m.k === 'qf' ? 'You lost your match, and now play for the Plate.' : m.k === 'sf' ? 'You lost your semi-final, and now play for third place.' : 'You lost your match.';
      this.app.open(`${C.roundName(c, c.round)}: the results`, `<p class="rv-verdict">${head}</p><ul class="cu-res">${ms.map(line).join('')}</ul>${foe !== null ? `<div class="cu-next"><span>Next for you: ${esc(this.kind(next).toLowerCase())}, ${esc(this.stake(next).toLowerCase())}</span>${this.token(foe, 44)}<b>${esc(this.name(foe))}</b><small>rated ${c.players[foe].r}</small></div>` : ''}`, `<button class="btn pri fill" data-go="cup-on">${last ? 'To the prize-giving' : c.format === 'cup' ? `On to the ${C.roundName(c, c.round + 1).toLowerCase()}` : `On to round ${c.round + 2}`}</button>`);
    },
    on() { // the next round
      const c = this.c;
      if (!c || !C.advance(c)) return this.board();
      this.app.close();
      if (c.over) { this.save(); return this.end(); }
      this.see = c.round; this.hall.open(c); this.save(); this.board();
    },

    // ---- the end
    end() {
      const c = this.c, e = C.eventOf(c.event), order = C.places(c);
      this.hall.close();
      const first = !c.sum;
      if (first) { c.sum = C.summary(c); c.fresh = T.cup(Store.book, c.sum); Store.saveBook(); Store.saveCup(c); }
      const s = c.sum, q = C.prize(c.format, s.place), metal = s.helped ? null : q.metal, champ = order[0] === 0;
      const title = champ ? 'You win!' : metal === 'plate' ? 'You win the Plate' : `${this.name(order[0])} wins`;
      this.frame('end', title, e.name, `<div class="cu-hero ${first ? 'rise' : ''}">${metal ? `<div class="cu-glow"></div>${this.pic(e.key, metal, 264, 'big')}${this.plaque(e.name, q.name, metal)}` : `<div class="cu-champ">${this.token(order[0], 132)}</div>${this.plaque(e.name, `Won by ${this.name(order[0])}`, 'gold')}`}</div>
        <div class="cu-info"><p class="cu-lead">${esc(champ ? `The ${e.name} is yours: ${plural(s.won, 'match').replace('matchs', 'matches')} won out of ${s.of}.` : `You finish ${['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth'][s.place]} of ${order.length}, with ${plural(s.won, 'win').replace(/^0 wins/, 'no wins')} from ${s.of} matches.`)}${s.helped ? ' You used hints, so there is no trophy this time.' : metal && !champ ? ` That earns you ${{ silver: 'the silver cup', bronze: 'the bronze cup', plate: 'the silver Plate', dish: 'a bronze dish' }[metal]}.` : ''}</p>
        ${c.fresh && c.fresh.length ? `<ul class="won">${c.fresh.map((x) => `<li>${this.app.medal(x.key, 56, x.tier)}<div><b>${esc(x.name)}</b><small>${esc(x.how)}</small></div></li>`).join('')}</ul>` : ''}
        <ol class="cu-final">${order.map((i, k) => `<li class="${i === 0 ? 'me' : ''}"><i class="pos p${k + 1}">${k > 5 && c.format === 'cup' ? 7 : k + 1}</i>${this.token(i, 30)}<b>${esc(this.name(i))}</b><span>${esc(C.prize(c.format, k + 1).name)}</span></li>`).join('')}</ol></div>`,
      { foot: '<button class="btn fill" data-go="trophies">Trophies</button><button class="btn pri fill" data-go="cup-done">Done</button>', cls: metal ? 'prize' : '' });
      this.paint(this.el());
      if (first && metal) setTimeout(() => Sound.play('win', champ ? 1 : 0.7), still() ? 0 : 900);
    },

    // ---- the trophy shelf, for the trophies sheet
    shelf() {
      const plates = this.cups().filter((x) => x.f === 'cup' && x.place === 5), past = (Store.book.cups || []).slice().reverse().slice(0, 12);
      const item = (e) => { const b = this.best(e.key); return `<div class="${b ? '' : 'no'}">${this.pic(e.key, b && b.metal, 118)}${this.plaque(e.name, b ? `${b.name}${b.n > 1 ? ` ×${b.n}` : ''}` : 'Not won yet', b && b.metal)}</div>`; };
      return `<div><span class="lab">Tournament cups</span><div class="cu-shelf">${C.EVENTS.map(item).join('')}</div>${plates.length ? `<p class="dim" style="margin-top:10px">You have won the Plate ${plates.length === 1 ? 'once' : `${plates.length} times`}.</p>` : ''}
        ${past.length ? `<span class="lab" style="margin-top:16px">Tournaments played</span><ul class="cu-past">${past.map((x) => `<li>${this.face(x.champ, 28)}<b>${esc(C.eventOf(x.e).name)}</b><span>${day(x.at)}, ${x.champ === 'you' ? 'you won' : `won by ${esc(this.called(x.champ))}, you: ${esc(C.prize(x.f, x.place).name.toLowerCase())}`}${x.helped ? ', with hints' : ''}</span></li>`).join('')}</ul>` : ''}</div>`;
    },

    // ---- buttons
    go(a, b) {
      const d = b ? b.dataset : {};
      const f = {
        cup: () => this.board(), 'cup-look': () => this.board(), 'cup-list': () => this.list(), 'cup-ev': () => this.page(d.e), 'cup-start': () => this.start(d.e), 'cup-play': () => this.play(), 'cup-m': () => this.sheet(d.id),
        'cup-tab': () => this.tab(+d.r), 'cup-rush': () => { this.rush = d.a; this.hall.all = true; this.act(); }, 'cup-slow': () => { this.rush = null; this.hall.all = false; this.act(); }, 'cup-sum': () => this.summary(), 'cup-on': () => this.on(),
        'cup-watch': () => this.watch(d.id, +d.k), 'cup-review': () => this.review(d.id, +d.k), 'cup-unwatch': () => this.watching && this.watching.exit(), 'cup-dice': () => this.watching && this.watching.dice(), 'cup-w': () => this.watching && this.watching.action(d.a),
        'cup-rules': () => this.rules(), 'cup-more': () => this.more(), 'cup-giveup': () => this.giveUp(d.sure), 'cup-leave': () => this.leave(d.sure), 'cup-done': () => { this.close(); this.app.home(); },
      }[a];
      if (f) f();
    },
    resume(where) { // after a reload
      if (!this.c) return false;
      if (where === 'cup' && this.match()) this.play(); else this.board();
      return true;
    },
    init() { // called by the app once, before the first screen
      this.hall = new Hall({ allow: (h) => this.allow(h), gap: () => this.gap(), on: (w, t) => this.event(w, t) });
      this.load();
      Store.onCup = () => { // a newer one came from another device
        const was = this.app.screen; this.load();
        if (was === 'cup') { if (this.view === 'board' || this.view === 'end') this.board(); } else if (was === 'play' && this.app.play.m && this.app.play.s.cup && !this.app.play.rev) { this.app.play.m = null; this.board(); }
      };
      Engine.ready.then(() => Engine.call('LEVELS')).then((l) => {
        this.hall.deep = new Set(l.filter((x) => x.plies > 1).map((x) => x.key));
        setTimeout(() => { if (this.app.screen === 'cup' && !sheetOpen()) { if (this.view === 'board') this.board(); else if (this.view === 'list') this.list(); } }, 0);
      }).catch(() => {});
      document.addEventListener('change', (e) => { if (e.target.name === 'cu-len') { this.len = +e.target.value; $('cu-lent').textContent = this.lenText(this.evt); } });
      addEventListener('keydown', (e) => { if (e.key === 'Escape' && this.app.screen === 'cup' && !sheetOpen()) { const b = this.el().querySelector('.cu-top [data-go]'); if (b) b.click(); } });
      addEventListener('pagehide', () => { if (this.c && !this.c.over) this.save(true); });
      document.addEventListener('visibilitychange', () => { if (document.hidden && this.c && !this.c.over) this.save(true); });
    },
  };
  root.BG.CupUI = UI;
})(self);
