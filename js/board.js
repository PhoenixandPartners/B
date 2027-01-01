// The board on screen. Holds 30 persistent checkers, the dice and the cube,
// animates them, and reports what the player touches. Knows nothing about turns
// or legality; the game tells it what may be lifted and where it may go.
//
// This file draws it flat. js/board3d.js draws the same Board as a solid object:
// it is fetched the first time 3D is asked for, and takes over the methods that
// put things on screen. Everything the rest of the game calls stays the same.
(function (root) {
  const { Rules: R, Geo } = root.BG;
  const SVG = 'http://www.w3.org/2000/svg';
  const mk = (tag, cls, parent) => { const e = document.createElement(tag); if (cls) e.className = cls; if (parent) parent.append(e); return e; };
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const FACE = { 1: [0, 0], 6: [0, 180], 3: [0, -90], 4: [0, 90], 2: [-90, 0], 5: [90, 0] }; // turn the cube so this face looks at us
  const PLACE = { 1: 'rotateY(0deg)', 6: 'rotateY(180deg)', 3: 'rotateY(90deg)', 4: 'rotateY(-90deg)', 2: 'rotateX(90deg)', 5: 'rotateX(-90deg)' };

  const HERE = document.currentScript ? document.currentScript.src.replace(/[^/]*$/, '') : 'js/';
  const fetchScript = (name) => new Promise((ok, no) => { const s = document.createElement('script'); s.src = HERE + name; s.async = false; s.onload = ok; s.onerror = () => { s.remove(); no(new Error(name)); }; document.head.append(s); });
  let solid = null; // the 3D parts, once fetched
  const load3d = () => solid || (solid = ['vendor/three.min.js', 'solid.js', 'craft3d.js', 'board3d.js'].reduce((p, f) => p.then(() => fetchScript(f)), Promise.resolve()).catch((e) => { solid = null; throw e; }));

  class Board {
    // on: {lift(loc)->[{to,steps}], tap(loc), drop(from,to), dice()}
    constructor(host, on = {}) {
      this.host = host; this.on = on;
      this.viewer = 0; this.sides = [0, 1]; this.speed = 1; this.board = R.startBoard();
      this.look = { board: 'walnut', set: null, numbers: true, homeRight: true };
      this.surface = mk('canvas', 'surface', host);
      this.surface.setAttribute('aria-hidden', 'true');
      this.marks = mk('div', 'marks', host);
      this.cks = mk('div', 'cks', host);
      this.dice3d = mk('div', 'dice', host);
      this.cube = mk('div', 'cube', host);
      this.ink = document.createElementNS(SVG, 'svg'); this.ink.setAttribute('class', 'ink'); this.ink.setAttribute('aria-hidden', 'true'); host.append(this.ink);
      this.hot = mk('div', 'hot', host);
      this.stacks = [0, 1].map(() => Array.from({ length: 26 }, () => [])); // [player][loc], loc 25 = off
      this.all = [];
      for (const p of [0, 1]) for (let i = 0; i < 15; i++) {
        const e = mk('div', 'ck p' + p, this.cks); mk('i', 'sh', e); mk('i', 'face', e); mk('i', 'edge', e); mk('b', 'n', e);
        e.p = p; this.all.push(e); this.stacks[p][25].push(e);
      }
      this.diceEls = [[], []];
      this.cubeState = { value: 1, owner: -1, show: false, offer: false };
      this.buildHot();
      this.wire();
    }

    // ---- look and size
    setLook(look) { Object.assign(this.look, look); this.paint(); if (look.view) this.setView(look.view); }
    get solid() { return false; } // true while the board is drawn in 3D
    // Switch between flat and solid at any moment. Resolves with what is on screen now.
    // If 3D cannot run here, the board stays flat and `onView(false, why)` is told.
    async setView(view) {
      const want = this.want = view === '3d';
      if (want === this.solid) return this.solid;
      let why = '';
      if (want) {
        try { await load3d(); } catch (_) { why = 'The 3D board could not be loaded'; }
        if (this.want !== want || this.solid) return this.solid;
        if (!why) { try { this.become(root.BG.Board3D); } catch (e) { why = '3D is not available in this browser'; if (this.solid) this.become(Board); } }
      } else this.become(Board);
      this.want = this.solid;
      if (this.onView) this.onView(this.solid, why);
      return this.solid;
    }
    // The same object, drawn another way: position, dice, cube and everything the game holds on to stay put.
    become(kind) {
      const dice = [0, 1].map((p) => this.diceEls[p].map((w) => [w.v, this.spent(w)]));
      this.clearDice(); this.clearMarks(); this.clearArrows();
      this.leave();
      Object.setPrototypeOf(this, kind.prototype);
      this.g = null;
      for (const e of this.all) e.busy = false; // one in the air lands at once
      this.enter();
      if (this.w) this.paint(false);
      dice.forEach((d, p) => { if (!d.length) return; this.setDice(p, d.map((x) => x[0])); this.diceEls[p].forEach((w, i) => this.spend(w, d[i][1])); });
      if (this.w && this.repaint) this.repaint();
    }
    enter() {} leave() {}
    setSides(sides) { this.sides = sides; this.paint(); }   // sides[p] = 0 light, 1 dark
    get set() { return this.look.set || root.BG.Art.BOARDS.find((b) => b.key === this.look.board).set; }
    resize(w, h) {
      if (this.g && this.w === w && this.h === h) return;
      this.w = w; this.h = h; this.paint();
    }
    paint(tell = true) {
      if (!this.w) return;
      const A = root.BG.Art, dpr = Math.min(3, root.devicePixelRatio || 1);
      const g = this.g = Geo.layout(this.w, this.h, { homeRight: this.look.homeRight });
      const st = this.host.style;
      st.width = g.w + 'px'; st.height = g.h + 'px';
      A.drawBoard(this.surface, g, this.look.board, { dpr, numbers: this.look.numbers });
      this.surface.style.width = g.w + 'px'; this.surface.style.height = g.h + 'px';
      const ds = this.ds = Math.round(Math.max(28, Math.min(60, g.d * 0.98)));
      this.ew = Math.round(g.tray.w * 0.86); this.et = Math.max(4, Math.min(g.d * 0.34, (g.tray.h / 2 - g.d * 0.6) / 15));
      const url = (c) => `url(${c.toDataURL()})`;
      this.skins(Math.round(g.d), dpr); st.setProperty('--ds', ds + 'px'); st.setProperty('--ew', this.ew + 'px'); st.setProperty('--et', this.et + 'px');
      for (const p of [0, 1]) {
        const s = this.sides[p];
        st.setProperty(`--edge${p}`, url(A.checkerEdge(this.set, s, this.ew, Math.ceil(this.et), { dpr })));
        for (let v = 1; v <= 6; v++) st.setProperty(`--die${p}${v}`, url(A.die(this.set, s, v, ds, { dpr })));
      }
      this.cubePx = Math.round(g.cubeTray ? g.cubeTray.w * 0.72 : g.bar.w * 0.86);
      this.placeHot();
      this.place();
      this.placeDice();
      this.placeCube();
      this.clearMarks(); this.clearArrows();
      if (tell && this.repaint) this.repaint();
    }
    skins(d, dpr) { // what the page around the board uses too: the size of a checker, and both checkers for the name plates
      this.host.style.setProperty('--d', d + 'px');
      for (const p of [0, 1]) document.documentElement.style.setProperty(`--face${p}`, `url(${root.BG.Art.checker(this.set, this.sides[p], d, { dpr }).toDataURL()})`);
    }

    // ---- where things sit. loc: 0..23 own points, 24 bar, -1 off
    slot(p, loc, k, n) {
      const g = this.g, mine = p === this.viewer, ih = g.left.h, gap = ih / 2 - g.ph;
      if (loc === R.OFF || loc === 25) {
        const x = g.tray.x + g.tray.w / 2, off = this.et * (k + 0.5) + 3;
        return { x, y: mine ? g.tray.y + ih - off : g.tray.y + off, edge: true };
      }
      if (loc === R.BAR) {
        const room = ih / 2 - gap - g.d * 1.2, step = n > 1 ? Math.min(g.d * 0.98, room / (n - 1)) : 0, off = gap + g.d * 0.55 + k * step;
        return { x: g.cx, y: mine ? g.cy - off : g.cy + off };
      }
      const pt = g.points[mine ? loc : 23 - loc], step = n > 1 ? Math.min(g.d * 0.995, (g.ph - g.d) / (n - 1)) : 0, off = g.d / 2 + 1 + k * step;
      return { x: pt.x, y: pt.top ? pt.y + off : pt.y - off };
    }
    rest(p, loc, k, n) { return this.slot(p, loc, k, n); } // where a checker comes to lie, in whatever terms fly() understands
    at(e, s) {
      e.classList.toggle('off', !!s.edge);
      e.x = s.x; e.y = s.y;
      e.style.transform = `translate(${s.x}px,${s.y}px)`;
    }
    key(loc) { return loc === R.OFF ? 25 : loc; }

    // Lay out one stack (or all). With glide, checkers slide from where they are.
    place(only, glide = 0) {
      for (const p of [0, 1]) for (let loc = 0; loc < 26; loc++) {
        if (only && !only.some((o) => o[0] === p && o[1] === loc)) continue;
        const st = this.stacks[p][loc];
        st.forEach((e, k) => {
          if (e.busy) return;
          const s = this.slot(p, loc, k, st.length), x0 = e.x, y0 = e.y;
          this.at(e, s);
          e.style.zIndex = k + 1;
          e.lastChild.textContent = loc < 25 && st.length > 6 && k === st.length - 1 ? st.length : '';
          if (glide && x0 !== undefined && (Math.abs(x0 - s.x) > 0.5 || Math.abs(y0 - s.y) > 0.5)) {
            e.animate([{ transform: `translate(${x0}px,${y0}px)` }, { transform: `translate(${s.x}px,${s.y}px)` }], { duration: glide, easing: 'cubic-bezier(.3,.7,.3,1)' });
          }
        });
      }
    }

    // Show a position. Checkers already in the right place stay put.
    show(board, { glide = false } = {}) {
      this.gen = (this.gen || 0) + 1; // any move still in the air belongs to an older position
      this.board = R.clone(board);
      for (const p of [0, 1]) {
        const want = Array.from({ length: 26 }, (_, i) => (i < 25 ? board[p * 25 + i] : R.offCount(board, p))), spare = [];
        for (let i = 0; i < 26; i++) while (this.stacks[p][i].length > want[i]) spare.push(this.stacks[p][i].pop());
        for (let i = 25; i >= 0; i--) while (this.stacks[p][i].length < want[i]) this.stacks[p][i].push(spare.pop());
      }
      for (const e of this.all) { e.busy = false; e.getAnimations().forEach((a) => a.cancel()); }
      this.place(null, glide && this.speed && !still() ? 260 * this.speed : 0);
      this.label();
    }

    // Fly one checker. Resolves when it lands (and the checker it hit is on the bar).
    async move(p, step, { from = null } = {}) {
      const a = this.key(step.from), z = this.key(step.to), src = this.stacks[p][a], dst = this.stacks[p][z];
      const e = src.pop(), o = 1 - p, hitLoc = 23 - step.to;
      dst.push(e);
      const n = dst.length, end = this.rest(p, z, n - 1, n);
      const hit = step.hit ? this.stacks[o][hitLoc].pop() : null;
      if (hit) this.stacks[o][R.BAR].push(hit);
      R.applyTo(this.board, p, step.from, step.to);
      e.busy = true; if (hit) hit.busy = true;
      const gen = this.gen, ms = this.speed && !still() ? 1 : 0;
      this.place([[p, a], [p, z]], ms * 160 * this.speed);
      await this.fly(e, end, from ? 0.45 : 1, hit);
      if (gen !== this.gen) return;
      e.busy = false; e.style.zIndex = n;
      if (this.sound) this.sound(step.to === R.OFF ? 'off' : hit ? 'hit' : 'place');
      if (hit) {
        const bar = this.stacks[o][R.BAR];
        await this.fly(hit, this.rest(o, R.BAR, bar.length - 1, bar.length), 0.9);
        if (gen !== this.gen) return;
        hit.busy = false;
        this.place([[o, R.BAR]], ms * 120);
        if (this.sound) this.sound('place', 0.5);
      }
      this.place([[p, z]]);
      this.label();
    }
    async fly(e, to, scale = 1) {
      const x0 = e.x, y0 = e.y, dist = Math.hypot(to.x - x0, to.y - y0);
      this.at(e, to);
      if (!this.speed || still() || dist < 1) return;
      const ms = Math.max(170, Math.min(560, 190 + dist * 0.75)) * this.speed * scale, t = (x, y, s = 1) => `translate(${x}px,${y}px) scale(${s})`;
      const lift = Math.min(26, dist * 0.08);
      e.style.zIndex = 60;
      const opt = { duration: ms, easing: 'cubic-bezier(.4,.05,.25,1)' };
      e.firstChild.animate([{ transform: 'none', opacity: 1 }, { transform: 'translate(7px,13px) scale(1.12)', opacity: 0.55, offset: 0.5 }, { transform: 'none', opacity: 1 }], opt);
      const an = e.animate([{ transform: t(x0, y0) }, { transform: t((x0 + to.x) / 2, (y0 + to.y) / 2 - lift, 1.14), offset: 0.5 }, { transform: t(to.x, to.y) }], opt);
      // Animations stall while a tab is hidden; never let the game wait on one.
      await Promise.race([an.finished.catch(() => {}), new Promise((r) => setTimeout(r, ms + 120))]);
    }

    // ---- dice
    dieSpot(p, i, n) {
      const g = this.g, f = p === this.viewer ? g.right : g.left, s = this.ds * (n > 2 ? (g.tall ? 0.8 : 0.84) : 1), gap = s * (n > 2 ? 0.2 : 0.34);
      if (g.tall && n > 2) return { x: f.x + f.w / 2 + ((i % 2) - 0.5) * (s + gap), y: g.cy + ((i >> 1) - 0.5) * (s + gap), s: s / this.ds }; // upright: two by two, clear of the buttons in the middle
      const mid = g.tall ? (f === g.right ? 0.6 : 0.4) : 0.5;
      return { x: f.x + f.w * mid + (i - (n - 1) / 2) * (s + gap), y: g.cy, s: s / this.ds };
    }
    makeDie(p, v) {
      const w = mk('div', 'die p' + p, this.dice3d); mk('i', 'dsh', w);
      const c = mk('div', 'body', w);
      for (const core of [1, 0]) for (const f of [1, 2, 3, 4, 5, 6]) {
        const q = mk('i', core ? 'core' : 'side', c);
        q.style.transform = `${PLACE[f]} translateZ(${core ? 'calc(var(--ds)*.485)' : 'calc(var(--ds)*.5)'})`;
        q.style.backgroundImage = `var(--die${p}${f})`;
      }
      w.v = v; w.tilt = ((v * 37 + this.diceEls[p].length * 53) % 21) - 10;
      return w;
    }
    // Throw or show a player's dice. `left` marks which are still to be played.
    async setDice(p, vals, { roll = false } = {}) {
      this.clearDice(p);
      const n = vals.length, els = this.diceEls[p] = [];
      for (const v of vals) els.push(this.makeDie(p, v));
      this.placeDice();
      if (!roll || !this.speed || still()) return;
      const g = this.g, mine = p === this.viewer, ms = 820 * this.speed;
      if (this.sound) this.sound('shake');
      const thrown = els.slice(0, 2).map((w, i) => {
        const s = this.dieSpot(p, i, n), [rx, ry] = FACE[w.v];
        const sx = mine ? g.w + 40 : -60, sy = s.y + (mine ? 1 : -1) * g.h * (0.16 + 0.1 * i), sp = i ? 1 : -1;
        const f = (x, y, z, ax, ay, az) => ({ transform: `translate3d(${x}px,${y}px,${z}px) scale(${s.s}) rotateZ(${az}deg) rotateX(${ax}deg) rotateY(${ay}deg)` });
        const an = w.children[1].animate([
          { ...f(sx - s.x, sy - s.y, 90, rx + 700 * sp, ry - 560, w.tilt + 170 * sp), easing: 'cubic-bezier(.2,.6,.5,1)' },
          { ...f((mine ? -1 : 1) * 16, 6 * sp, 34, rx + 190 * sp, ry - 150, w.tilt + 40 * sp), offset: 0.62, easing: 'cubic-bezier(.35,0,.4,1)' },
          { ...f(0, 0, 0, rx, ry, w.tilt) }], { duration: ms + i * 90 * this.speed });
        w.children[0].animate([{ opacity: 0, transform: `translate(${sx - s.x}px,${sy - s.y + 40}px)` }, { opacity: 0.5, transform: `translate(${mine ? -16 : 16}px,14px)`, offset: 0.62 }, { opacity: 1, transform: 'none' }], { duration: ms + i * 90 * this.speed });
        return an.finished.catch(() => {});
      });
      els.slice(2).forEach((w) => { w.style.visibility = 'hidden'; });
      await Promise.race([Promise.all(thrown), new Promise((r) => setTimeout(r, ms + 300))]);
      for (const w of els.slice(2)) {
        w.style.visibility = '';
        w.animate([{ opacity: 0, scale: 0.4 }, { opacity: 1, scale: 1 }], { duration: 160 * this.speed, easing: 'ease-out' });
      }
    }
    placeDice() {
      for (const p of [0, 1]) this.diceEls[p].forEach((w, i, a) => {
        const s = this.dieSpot(p, i, a.length), [rx, ry] = FACE[w.v];
        w.style.left = s.x + 'px'; w.style.top = s.y + 'px';
        w.children[1].style.transform = `scale(${s.s}) rotateZ(${w.tilt}deg) rotateX(${rx}deg) rotateY(${ry}deg)`;
      });
    }
    // Fade the dice that have been used; `left` is in playing order.
    useDice(p, left) {
      const els = this.diceEls[p], rest = left.slice();
      if (els.length === 2 && rest.length === 2 && els[0].v !== rest[0]) { // order swapped
        this.swapDice(els);
      }
      for (let i = els.length - 1; i >= 0; i--) {
        const k = rest.lastIndexOf(els[i].v);
        this.spend(els[i], k < 0);
        if (k >= 0) rest.splice(k, 1);
      }
    }
    dimDice(p, on = true) { this.diceEls[p].forEach((w) => this.spend(w, on)); }
    spend(w, on) { w.classList.toggle('used', on); }
    spent(w) { return w.classList.contains('used'); }
    swapDice(els) { els.reverse(); this.placeDice(); els.forEach((w) => w.animate([{ scale: 0.86 }, { scale: 1 }], { duration: 140 })); }
    diceAt(e) { return this.diceEls.some((a) => a.some((w) => { const r = w.getBoundingClientRect(); return Math.abs(e.clientX - r.left) < this.ds * 0.75 && Math.abs(e.clientY - r.top) < this.ds * 0.75; })); }
    clearDice(p) { for (const q of p === undefined ? [0, 1] : [p]) { this.diceEls[q].forEach((w) => w.remove()); this.diceEls[q] = []; } }

    // ---- cube
    setCube(state) { Object.assign(this.cubeState, state); this.placeCube(true); }
    placeCube(anim) {
      const g = this.g, c = this.cubeState, e = this.cube;
      e.hidden = !c.show;
      if (!g || !c.show) return;
      const big = c.offer, px = this.cubePx, half = px / 2 + 6, mine = c.owner === this.viewer;
      let x, y;
      if (big) { x = g.left.x + g.left.w * 0.5; y = g.cy; }
      else if (g.cubeTray) { x = g.cubeTray.x + g.cubeTray.w / 2; y = c.owner < 0 ? g.cy : mine ? g.fy + g.left.h - half : g.fy + half; }
      else if (c.owner < 0) { x = (g.homeRight ? g.left.x : g.right.x + g.right.w - 1.2 * g.cw) + 0.6 * g.cw; y = g.cy; }
      else { x = g.cx; y = mine ? g.fy + g.left.h - half : g.fy + half; }
      const v = c.value === 1 ? 64 : c.value;
      if (e.v !== v || e.px !== px) { e.v = v; e.px = px; e.style.width = e.style.height = px + 'px'; e.style.backgroundImage = `url(${root.BG.Art.cube(v, px * 1.7, { dpr: Math.min(3, root.devicePixelRatio || 1) }).toDataURL()})`; }
      e.classList.toggle('glide', !!anim && !!this.speed && !still());
      e.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%) rotate(${c.owner < 0 && !big ? -90 : 0}deg) scale(${big ? 1.7 : 1})`;
      e.setAttribute('aria-label', c.value === 1 ? 'Doubling cube, in the middle' : `Doubling cube at ${c.value}, ${c.owner < 0 ? 'offered' : mine ? 'yours' : 'theirs'}`);
    }

    // ---- marks: what can move, where it can go, what just moved
    clearMarks() { this.marks.textContent = ''; this.all.forEach((e) => e.classList.remove('can', 'sel')); }
    movable(p, locs) { for (const l of locs) { const s = this.stacks[p][this.key(l)]; if (s.length) s[s.length - 1].classList.add('can'); } }
    select(p, loc, dests) {
      this.clearMarks();
      const s = this.stacks[p][this.key(loc)];
      if (s.length) s[s.length - 1].classList.add('sel');
      for (const { to, steps } of dests) {
        if (to === R.OFF) {
          const g = this.g, m = mk('i', 'goal tray', this.marks);
          Object.assign(m.style, { left: g.tray.x + 'px', top: (p === this.viewer ? g.cy : g.tray.y) + 'px', width: g.tray.w + 'px', height: g.tray.h / 2 + 'px' });
          continue;
        }
        const n = this.stacks[p][to].length, blot = steps[steps.length - 1].hit, q = blot ? this.slot(1 - p, 23 - to, 0, 1) : this.slot(p, to, n, n + 1);
        const m = mk('i', 'goal' + (blot ? ' blot' : ''), this.marks);
        m.style.transform = `translate(${q.x}px,${q.y}px)`;
      }
    }
    trail(p, steps) { // quiet rings where the last player's checkers came from
      for (const s of steps) {
        if (s.from === R.BAR) continue;
        const n = this.stacks[p][s.from].length, q = this.slot(p, s.from, n, n + 1);
        const m = mk('i', 'was', this.marks); m.style.transform = `translate(${q.x}px,${q.y}px)`;
      }
    }

    badge(p, loc, html) { // the verdict on a move, pinned to the checker that made it
      const k = this.key(loc), n = this.stacks[p][k].length, q = this.slot(p, k, Math.max(0, n - 1), n), g = this.g, m = mk('span', 'badge', this.marks), r = g.d * 0.36;
      m.innerHTML = html;
      const x = Math.min(g.w - g.d * 0.3, q.x + r), y = Math.max(g.d * 0.3, q.y - r);
      m.style.transform = `translate(${x}px,${y}px)`;
    }

    // ---- arrows for hints, lessons and review
    clearArrows() { this.ink.textContent = ''; if (this.air) this.air.textContent = ''; }
    arrows(p, board, steps, cls = 'best') {
      const g = this.g, b = R.clone(board), ink = this.air || this.ink; // the 3D board draws arrows in front of itself, not on its surface
      ink.setAttribute('viewBox', `0 0 ${this.w} ${this.h}`);
      const legs = [];
      for (const s of steps) {
        const n = b[p * 25 + s.from], a = this.slot(p, s.from, n - 1, n);
        R.applyTo(b, p, s.from, s.to);
        const m = s.to === R.OFF ? R.offCount(b, p) : b[p * 25 + s.to], z = this.slot(p, s.to === R.OFF ? 25 : s.to, m - 1, m);
        const prev = legs.find((l) => l.loc === s.from && s.from !== R.BAR && !l.hit);
        if (prev) { prev.z = z; prev.loc = s.to; prev.hit = s.hit; } else legs.push({ a, z, loc: s.to, hit: s.hit });
      }
      for (const { a, z } of legs) {
        const dx = z.x - a.x, dy = z.y - a.y, len = Math.hypot(dx, dy) || 1, bend = Math.min(g.d * 1.1, len * 0.18), sgn = a.y > g.cy ? -1 : 1;
        const mx = (a.x + z.x) / 2 - (dy / len) * bend * 0.4, my = (a.y + z.y) / 2 + sgn * bend * (Math.abs(dy) < g.d ? 1.6 : 0.3);
        const back = g.d * 0.34, ang = Math.atan2(z.y - my, z.x - mx), ex = z.x - Math.cos(ang) * back, ey = z.y - Math.sin(ang) * back, h = Math.max(8, g.d * 0.36);
        const grp = document.createElementNS(SVG, 'g'); grp.setAttribute('class', cls);
        const dstr = `M${a.x} ${a.y}Q${mx} ${my} ${ex} ${ey}`;
        const pt = (t, r) => `${ex + Math.cos(ang + t) * r} ${ey + Math.sin(ang + t) * r}`;
        const head = `M${pt(0, h * 0.75)}L${pt(2.45, h)}L${pt(-2.45, h)}Z`;
        for (const c of ['halo', 'line']) for (const [path, kind] of [[dstr, 'shaft'], [head, 'head']]) {
          const q = document.createElementNS(SVG, 'path'); q.setAttribute('d', path); q.setAttribute('class', `${c} ${kind}`); q.style.setProperty('--sw', Math.max(3, g.d * 0.13) + 'px'); grp.append(q);
        }
        ink.append(grp);
      }
    }

    // ---- touch, mouse, keyboard
    buildHot() {
      this.keys = [];
      for (let i = 0; i < 26; i++) {
        const b = mk('button', '', this.hot); b.type = 'button'; b.dataset.i = i; this.keys.push(b); // viewer points 0..23, 24 bar, 25 tray
      }
    }
    placeHot() {
      const g = this.g, ih = g.left.h;
      this.keys.forEach((b, i) => {
        const s = b.style;
        if (i < 24) { const pt = g.points[i]; Object.assign(s, { left: pt.x - g.cw / 2 + 'px', top: (pt.top ? pt.y : pt.y - g.ph) + 'px', width: g.cw + 'px', height: g.ph + 'px' }); }
        else { const r = i === 24 ? g.bar : g.tray; Object.assign(s, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: ih + 'px' }); }
      });
    }
    label() {
      const b = this.board, v = this.viewer, me = this.mover === undefined ? v : this.mover, who = (p) => (p === me ? 'your' : 'opposing');
      this.keys.forEach((e, i) => {
        let t;
        if (i < 24) { const a = b[v * 25 + i], o = b[(1 - v) * 25 + 23 - i], n = a || o; t = `Point ${i + 1}, ${n ? `${n} ${who(a ? v : 1 - v)} checker${n > 1 ? 's' : ''}` : 'empty'}`; }
        else if (i === 24) t = `Bar, ${b[me * 25 + 24]} your, ${b[(1 - me) * 25 + 24]} opposing`;
        else t = `Borne off: you ${R.offCount(b, me)}, opponent ${R.offCount(b, 1 - me)}`;
        e.setAttribute('aria-label', t);
      });
    }
    focusable(p, locs) { // only useful targets are reachable with Tab
      const set = new Set(locs.map((l) => this.spot(p, l)));
      this.keys.forEach((b, i) => { b.tabIndex = set.has(i) ? 0 : -1; });
    }
    spot(p, loc) { return loc === R.OFF ? 25 : loc === R.BAR ? 24 : p === this.viewer ? loc : 23 - loc; }
    loc(p, i) { return i === 25 ? R.OFF : i === 24 ? R.BAR : p === this.viewer ? i : 23 - i; }
    hitTest(x, y) {
      const g = this.g, inX = (r) => x >= r.x && x < r.x + r.w;
      const right = g.tray.x > g.cx, edge = right ? g.tray.x - (g.right.x + g.right.w) : g.left.x - (g.tray.x + g.tray.w); // generous outwards, never over a point
      if (x >= g.tray.x - (right ? edge : 14) && x <= g.tray.x + g.tray.w + (right ? 14 : edge)) return 25;
      if (inX(g.bar)) return 24;
      const f = inX(g.left) ? g.left : inX(g.right) ? g.right : null;
      if (!f) return null;
      const top = y < g.cy;
      let best = null, bd = 1e9;
      g.points.forEach((pt, i) => { if (pt.top === top && Math.abs(pt.x - x) < bd) { bd = Math.abs(pt.x - x); best = i; } });
      return best;
    }
    spotOf(e) { const r = this.host.getBoundingClientRect(); return [(e.clientX - r.left) * (this.g.w / r.width), (e.clientY - r.top) * (this.g.h / r.height)]; }
    hold(el, x, y) { el.style.transform = `translate(${x}px,${y}px) scale(1.16)`; }
    wire() {
      let d = null, lastTap = 0;
      const pos = (e) => this.spotOf(e);
      const drop = (cancel) => {
        const { el, from, dests, x, y, p, far, touch } = d, home = this.spot(p, from);
        el.classList.remove('held'); el.busy = false; this.dragging = false;
        let hit = null;
        if (!cancel) {
          const i = this.hitTest(x, y);
          hit = dests.find((q) => this.spot(p, q.to) === i) || null;
          if (!hit && i !== home) { // forgiving: nearest legal landing spot within a checker and a half
            let bd = this.g.d * 1.5;
            for (const q of dests) { const n = this.stacks[p][this.key(q.to)].length, s = this.slot(p, this.key(q.to), n, n + 1), r = Math.hypot(s.x - x, s.y - y); if (r < bd) { bd = r; hit = q; } }
          }
        }
        el.x = x; el.y = y;
        d = null;
        if (hit) this.on.drop(from, hit.to);
        else { this.place([[p, this.key(from)]], 200); this.on.cancel && this.on.cancel(); if (!cancel && far < (touch ? 18 : 11)) this.on.tap && this.on.tap(home); } // an unsteady tap is still a tap
      };
      this.host.addEventListener('pointerdown', (e) => {
        if (e.button || d || !this.g || e.target.closest('.center,.cube')) return;
        const [x, y] = pos(e);
        if (this.diceAt(e)) { d = { dice: true, x0: x, y0: y, id: e.pointerId }; return; }
        const i = this.hitTest(x, y);
        d = { i, x0: x, y0: y, id: e.pointerId, touch: e.pointerType === 'touch' };
      });
      addEventListener('pointermove', (e) => {
        if (!d || e.pointerId !== d.id || d.dice || d.i === null) return;
        const [x, y] = pos(e);
        if (!d.el) {
          if (Math.hypot(x - d.x0, y - d.y0) < 7) return;
          const l = this.on.lift && this.on.lift(d.i);
          if (!l || !l.dests.length) { d.i = null; return; }
          const st = this.stacks[l.p][this.key(l.from)];
          Object.assign(d, l, { el: st[st.length - 1] });
          d.far = 0; this.dragging = true; d.el.busy = true; d.el.classList.add('held'); d.el.classList.remove('off'); d.el.style.zIndex = 80;
          this.select(l.p, l.from, l.dests);
          try { this.host.setPointerCapture(d.id); } catch (_) { /* pointer already gone */ }
        }
        d.far = Math.max(d.far, Math.hypot(x - d.x0, y - d.y0));
        d.x = x; d.y = y - (d.touch ? this.g.d * 0.9 : 0);
        this.hold(d.el, d.x, d.y);
      });
      const up = (cancel) => (e) => {
        if (!d || e.pointerId !== d.id) return;
        if (d.el) return drop(cancel);
        const t = d; d = null;
        if (cancel) return;
        lastTap = Date.now();
        if (t.dice) this.on.dice && this.on.dice(); else if (t.i !== null) this.on.tap && this.on.tap(t.i);
      };
      addEventListener('pointerup', up(false));
      addEventListener('pointercancel', up(true));
      this.hot.addEventListener('click', (e) => { // keyboard and assistive technology
        const b = e.target.closest('button');
        if (b && Date.now() - lastTap > 500) this.on.tap && this.on.tap(+b.dataset.i);
      });
      this.host.addEventListener('contextmenu', (e) => e.preventDefault());
    }
  }
  root.BG.Board = Board;
})(self);
