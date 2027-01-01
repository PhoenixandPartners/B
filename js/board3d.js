// The board as a solid object under a light: the same Board as js/board.js, drawn with
// WebGL. Loaded only when 3D is switched on. The game's position, turns and dice results
// all come from outside; nothing here decides anything.
//
// Drawing happens on demand. When nothing moves, nothing runs.
(function (root) {
  const { THREE: T, BG } = root, { Rules: R, Solid: M, Craft3D: K, Board, Art, Painter } = BG;
  const { clamp } = Art.parts, PI = Math.PI, FLAT = [0, 0, 0, 1], RIM = M.qaxis(1, 0, 0, PI / 2);
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ease = (t) => t * t * (3 - 2 * t), out = (t) => 1 - (1 - t) ** 3, mix = (a, b, t) => a + (b - a) * t;
  const layer = (tag, cls, before) => { const e = tag === 'svg' ? document.createElementNS('http://www.w3.org/2000/svg', 'svg') : document.createElement(tag); e.setAttribute('class', cls); e.setAttribute('aria-hidden', 'true'); before.before(e); return e; };
  const SHOWN = [2, 4, 8, 16, 32, 64];

  // A softer, steadier shadow edge than the library's: twelve fixed samples instead of five scattered ones.
  const chunk = T.ShaderChunk.shadowmap_pars_fragment, taps = [...Array(12).keys()].map((i) => { const r = Math.sqrt((i + 0.5) / 12), a = i * 2.39996; return `texture(shadowMap,vec3(shadowCoord.xy+vec2(${(Math.cos(a) * r).toFixed(4)},${(Math.sin(a) * r).toFixed(4)})*radius,shadowCoord.z))`; });
  T.ShaderChunk.shadowmap_pars_fragment = chunk.replace(/shadow\s*=\s*\(\s*texture[\s\S]*?\)\s*\*\s*0?\.2\s*;/, `shadow=(${taps.join('+')})/12.;`);

  class Board3D extends Board {
    get solid() { return true; }

    // ---------------------------------------------------------------- setting up and clearing away
    enter() {
      this.tweens = []; this.keep = {}; this.marked = []; this.cage = null; this.moved = true; // first, so that leave() can tidy up after a failure at any point below
      const canvas = document.createElement('canvas'), gl = canvas.getContext('webgl2', { antialias: true, alpha: true, powerPreference: 'high-performance' });
      if (!gl) throw new Error('no WebGL');
      this.canvas = canvas; canvas.className = 'solid-view'; canvas.setAttribute('aria-hidden', 'true');
      this.surface.after(canvas);
      const r = this.gl = new T.WebGLRenderer({ canvas, context: gl, antialias: true, alpha: true });
      r.shadowMap.enabled = true; r.shadowMap.type = T.PCFShadowMap; r.shadowMap.autoUpdate = false;
      r.toneMapping = T.NeutralToneMapping; r.toneMappingExposure = 0.97; r.setClearColor(0, 0);
      r.debug.checkShaderErrors = false;
      this.scene = new T.Scene(); this.eye = new T.PerspectiveCamera(); this.eye.matrixAutoUpdate = false;
      const sun = this.sun = new T.DirectionalLight('#fff8ef', 2.5); sun.castShadow = true; this.scene.add(sun, sun.target);
      this.near = new T.DirectionalLight('#ffffff', 0.85); this.near.position.set(0.25, 0.22, 1); this.scene.add(this.near); // a little light from the player's side, or the faces turned to them would be nearly black
      this.fill = new T.HemisphereLight('#ffffff', '#6b5a4c', 0.35); this.scene.add(this.fill);
      this.pins = layer('div', 'pins', this.hot); this.air = layer('svg', 'ink air', this.hot);
      this.app = this.host.closest('[data-screen]');
      this.host.classList.add('solid'); if (this.app) this.app.classList.add('solid');
      this.ear = new AbortController();
      const on = (o, e, f) => o.addEventListener(e, f, { signal: this.ear.signal });
      on(document, 'visibilitychange', () => { if (document.hidden) this.finish(); else this.wake(); });
      on(canvas, 'webglcontextlost', (e) => { e.preventDefault(); this.lost(); });
      if (this.app) { this.watch = new MutationObserver(() => this.pose()); this.watch.observe(this.app, { attributes: true, attributeFilter: ['data-screen'] }); }
      const c = this.host.querySelector('.center');
      if (c) { this.mind = new MutationObserver(() => this.clearButtons()); this.mind.observe(c, { attributes: true, subtree: true, childList: true, characterData: true, attributeFilter: ['hidden', 'class'] }); }
      this.tick = this.tick.bind(this);
      this.all.forEach((e, i) => { e.turn = ((i * 0.618034) % 1) * 2 * PI; });
    }
    leave() {
      this.finish(); cancelAnimationFrame(this.raf); this.raf = 0;
      if (this.ear) this.ear.abort(); if (this.watch) this.watch.disconnect(); if (this.mind) this.mind.disconnect();
      Object.values(this.keep).forEach((k) => k.free()); this.keep = {};
      if (this.gl) { this.gl.dispose(); const lose = this.gl.getContext().getExtension('WEBGL_lose_context'); if (lose) lose.loseContext(); } // browsers allow only a few at a time
      for (const e of [this.canvas, this.pins, this.air]) if (e) e.remove();
      this.host.classList.remove('solid'); if (this.app) this.app.classList.remove('solid');
      for (const l of [this.marks, this.ink, this.hot]) l.style.cssText = '';
      for (const k of ['gl', 'scene', 'eye', 'sun', 'near', 'fill', 'canvas', 'air', 'pins', 'seat', 'cam', 'rings', 'watch', 'mind', 'tick', 'pieces', 'dieKit']) delete this[k];
      for (const e of this.all) { delete e.at3; delete e.struck; }
      const st = this.host.style; st.removeProperty('--mx'); st.removeProperty('--my');
    }
    // The graphics card was taken away (a phone under pressure, a driver restart). Play goes on flat, and 3D is tried again.
    async lost() {
      const n = this.losses = (this.losses || 0) + 1, on = this.onView;
      this.onView = null; await this.setView('2d'); this.onView = on;
      this.want = true;
      await new Promise((ok) => setTimeout(ok, 600 * n));
      if (n < 4 && this.want) this.setView('3d'); else if (on) on(false, 'This device stopped drawing in 3D');
      clearTimeout(this.calm); this.calm = setTimeout(() => { this.losses = 0; }, 60000);
    }
    // Keep something expensive until its key changes, then free it and make it again.
    made(name, key, make) {
      const old = this.keep[name];
      if (old && old.key === key) return old.it;
      if (old) old.free();
      const bin = [], it = make((x) => { bin.push(x); return x; });
      this.keep[name] = { key, it, free: () => bin.forEach((x) => { if (x.parent) x.parent.remove(x); if (x.dispose) x.dispose(); }) };
      return it;
    }

    // ---------------------------------------------------------------- building the scene
    resize(w, h) {
      if (this.g && this.w === w && this.h === h) { this.frame(); return; }
      this.w = w; this.h = h; this.paint();
    }
    paint(tell = true) {
      if (!this.w) return;
      this.finish((t) => t !== 'cam'); this.era = (this.era || 0) + 1;
      const { g, cam, size } = this.seat = M.seat(this.w, this.h, { homeRight: this.look.homeRight }), st = this.host.style, key = this.look.board, B = Art.parts.board(key), dpr = Math.min(3, root.devicePixelRatio || 1);
      this.g = g; this.ds = size.die;
      st.width = this.w + 'px'; st.height = this.h + 'px';
      const d = Math.round((g.d * cam.f) / cam.dist), page = document.documentElement; st.setProperty('--d', d + 'px');
      for (const p of [0, 1]) Painter.style(page, `--face${p}`, 'checker', [this.set, this.sides[p], d, { dpr }]); // the name plates show both checkers too
      const sharp = Math.min(8, this.gl.capabilities.getMaxAnisotropy()), sizeKey = [this.w, this.h, this.look.homeRight].join(), S = this.scene;
      const fine = Math.min(2, dpr) * 1.1, res = Math.min(fine, 2048 / g.w, 2048 / g.h);
      S.environment = this.made('room', B.ui.table, (own) => own(K.room(this.gl, B.ui.table2))).texture;
      S.environmentIntensity = B.flat ? 0.4 : 0.5; this.fill.intensity = B.flat ? 1.5 : 0.35; this.sun.intensity = B.flat ? 1.9 : 2.4;

      this.made('case', [key, sizeKey, this.look.numbers, res.toFixed(3)].join('|'), (own) => {
        const F = B.frame, mat = Art.parts.material(F.mat), shapes = K.caseShapes(g, size, mat, F.crest), map = own(K.skin(K.plan(g, key, res, { numbers: this.look.numbers }), { sharp }));
        const metal = F.mat.kind === 'brushed', rough = metal ? 0.42 : 0.56 - F.gloss * 0.24, base = { roughness: rough, metalness: metal ? 0.55 : 0 };
        const wood = own(new T.MeshStandardMaterial({ map, ...base })), cloth = own(new T.MeshStandardMaterial({ map, roughness: { leather: 0.66, baize: 0.97, linen: 0.95, flat: 0.9 }[B.field.kind] ?? 0.42, envMapIntensity: B.field.kind === 'baize' ? 0.5 : 0.75 }));
        const side = own(new T.MeshStandardMaterial(mat.flat ? { color: mat.flat, ...base } : { map: own(K.skin(mat.tex, { wrap: true, sharp })), ...base }));
        for (const [geo, m, cast] of [[shapes.top, wood, true], [shapes.side, side, true], [shapes.floor, cloth, false]]) { const x = own(new T.Mesh(own(geo), m)); x.castShadow = cast; x.receiveShadow = true; S.add(x); }
        const y = -size.base, table = own(new T.Mesh(own(new T.PlaneGeometry(g.w * 2.4, g.h * 2.6)), own(new T.ShadowMaterial({ opacity: 0.5 })))), w = g.w * 1.16, under = own(new T.Mesh(own(new T.PlaneGeometry(w, g.h + g.w * 0.16)), own(new T.MeshBasicMaterial({ map: own(K.skin(K.underSkin(g.w / g.h))), transparent: true, depthWrite: false, toneMapped: false }))));
        for (const x of [table, under]) { x.rotation.x = -PI / 2; x.position.y = y; x.renderOrder = -1; S.add(x); } under.position.y = y - 0.3; under.renderOrder = -2; table.receiveShadow = true;
      });
      this.light(g, size, dpr);

      const set = this.set, cut = K.cutOf(set);
      this.pieces = [0, 1].map((p) => this.made('checker' + p, [set, this.sides[p]].join(), (own) => {
        const m = Art.parts.piece(set, this.sides[p]), geo = own(K.checkerShape(cut)); geo.translate(0, -K.TALL / 2, 0);
        const map = own(K.skin(K.checkerSkin(set, this.sides[p]), { sharp })), mat = own(new T.MeshStandardMaterial({ map, roughness: m.flat ? 0.8 : m.metal ? 0.3 : clamp(0.6 - m.gloss * 0.36, 0.22, 0.6), metalness: m.metal ? 0.85 : 0, envMapIntensity: m.metal ? 1.9 : 1 }));
        if (m.glow) { mat.emissive.set('#ffffff'); mat.emissiveMap = map; mat.emissiveIntensity = m.glow * 0.3; }
        const x = own(new T.InstancedMesh(geo, mat, 15)); x.castShadow = x.receiveShadow = true; x.frustumCulled = false; x.instanceMatrix.setUsage(T.DynamicDrawUsage); S.add(x);
        return x;
      }));
      this.dieKit = [0, 1].map((p) => this.made('die' + p, [set, this.sides[p]].join(), (own) => {
        const m = Art.parts.piece(set, this.sides[p]), map = own(K.skin(K.dieSkin(set, this.sides[p]), { sharp }));
        return { geo: own(K.blockShape(K.DICE)), mat: own(new T.MeshStandardMaterial({ map, roughness: m.flat ? 0.8 : m.metal ? 0.4 : 0.36, metalness: m.metal ? 0.7 : 0, envMapIntensity: m.metal ? 1.5 : 0.8 })) };
      }));
      this.rings = this.made('marks', B.ui.glow, (own) => {
        const map = own(K.skin(K.markSkin(), { colour: false })), mat = own(new T.MeshBasicMaterial({ color: B.ui.glow, alphaMap: null, map, transparent: true, depthWrite: false, toneMapped: false }));
        return Object.fromEntries(K.MARKS.map((k, i) => {
          const geo = own(new T.PlaneGeometry(2.6, 2.6)); geo.rotateX(-PI / 2);
          const uv = geo.attributes.uv; for (let j = 0; j < uv.count; j++) uv.setX(j, (i + 0.01 + uv.getX(j) * 0.98) / K.MARKS.length);
          const x = own(new T.InstancedMesh(geo, mat, 30)); x.frustumCulled = false; x.count = 0; x.renderOrder = 3; S.add(x); return [k, x];
        }));
      });
      this.cubePx = size.cube;
      this.frame();
      this.overlay();
      this.placeHot();
      this.place();
      this.placeDice();
      this.placeCube();
      this.clearMarks(); this.clearArrows();
      if (tell && this.repaint) this.repaint();
    }
    light(g, q, dpr) { // from the upper left, like the light in the 2D artwork
      const s = this.sun, r = Math.max(g.w, g.h), c = s.shadow.camera, n = Math.min(2048, Math.max(1024, Math.round((r * Math.min(2, dpr)) / 1024) * 1024));
      s.position.set(-0.56 * r, 1 * r, -0.42 * r); s.target.position.set(0, 0, 0); s.target.updateMatrixWorld();
      const reach = Math.hypot(g.w, g.h) / 2 + g.cw;
      Object.assign(c, { left: -reach, right: reach, top: reach * 0.86, bottom: -reach * 0.86, near: r * 0.4, far: r * 2.1 }); c.updateProjectionMatrix();
      if (s.shadow.mapSize.x !== n) { s.shadow.mapSize.set(n, n); if (s.shadow.map) { s.shadow.map.dispose(); s.shadow.map = null; } }
      const texel = (2 * reach) / n; s.shadow.radius = clamp((g.cw * 0.075) / texel, 1.2, 4); s.shadow.normalBias = texel * 0.9; s.shadow.bias = -0.0006;
    }

    // ---------------------------------------------------------------- the camera
    // Two views: seated at the board, and the sweeping one behind the menu.
    views() {
      const c = this.seat.cam, w = this.w, h = this.h;
      if (!this.atHome) return c;
      const wide = innerWidth > innerHeight * 1.08;
      const far = { ...c, tilt: 0.9, turn: -0.36, dist: w * 2.3, f: w * 2.3 * 1.24, ox: w * 0.6, oy: h * 0.13 };
      if (!wide && this.floor) { // upright, the whole case stays above the title
        const { g, size } = this.seat, low = Math.max(...[-1, 1].map((s) => M.project(far, (s * g.w) / 2, -size.base, g.h / 2).y));
        far.oy -= Math.max(0, low - this.floor);
      }
      return wide ? { ...c, tilt: 0.9, turn: -0.42, dist: w * 2.3, f: w * 2.3 * 1.42, ox: w * 1.2, oy: h * 0.62 } : far;
    }
    frame() { // the picture covers the whole window, so dice can come from outside the board and shadows fade on the table
      const r = this.host.getBoundingClientRect(), W = innerWidth, H = innerHeight, box = { x: -r.left, y: -r.top, w: W, h: H };
      const ratio = Math.min(2, root.devicePixelRatio || 1, Math.sqrt(4.5e6 / (W * H))) * (this.thrift || 1), k = [box.x, box.y, W, H, ratio].map((v) => v.toFixed(2)).join();
      if (k !== this.cage || !this.cam) {
        this.cage = k; this.box = box;
        Object.assign(this.canvas.style, { left: box.x + 'px', top: box.y + 'px', width: W + 'px', height: H + 'px' });
        this.gl.setPixelRatio(ratio); this.gl.setSize(W, H, false);
      }
      if (!this.cam || (this.home === this.atHome && !this.tweens.some((t) => t.tag === 'cam'))) { this.home = this.atHome; this.cam = { ...this.views() }; }
      this.aim(); this.pose();
    }
    clearOf(e) { // the title on the home screen: where the board has to end, upright
      const y = e.getBoundingClientRect().top - this.host.getBoundingClientRect().top;
      if (this.floor === y) return;
      this.floor = y; if (this.gl && this.cam && this.atHome) this.frame();
    }
    get atHome() { return !!this.app && this.app.dataset.screen === 'home'; }
    pose() { // glide between the two views
      if (!this.cam || this.home === this.atHome) return;
      this.home = this.atHome;
      const a = { ...this.cam };
      this.run('cam', this.speed === 0 || still() ? 0 : 950, (t) => { const b = this.views(), q = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2; for (const k of Object.keys(b)) this.cam[k] = mix(a[k], b[k], q); this.aim(); });
    }
    aim() {
      const c = this.cam, e = this.eye, b = this.box, near = c.dist * 0.3, far = c.dist * 2.2, s = Math.sin(c.tilt), k = Math.cos(c.tilt), P = e.projectionMatrix.elements;
      // looking down the tilt, turned about the vertical
      const q = M.qmul(M.qaxis(0, 1, 0, c.turn), M.qaxis(1, 0, 0, c.tilt - PI / 2)), d = M.spin(M.qaxis(0, 1, 0, c.turn), [0, k * c.dist, s * c.dist]);
      e.matrix.compose(new T.Vector3(c.tx + d[0], d[1], c.tz + d[2]), new T.Quaternion(...q), new T.Vector3(1, 1, 1)); e.matrixWorldNeedsUpdate = true;
      P.fill(0); P[0] = (2 * c.f) / b.w; P[5] = (2 * c.f) / b.h; P[8] = 1 - (2 * (c.ox - b.x)) / b.w; P[9] = (2 * (c.oy - b.y)) / b.h - 1; P[10] = -(far + near) / (far - near); P[14] = (-2 * far * near) / (far - near); P[11] = -1;
      e.projectionMatrixInverse.copy(e.projectionMatrix).invert();
      this.wake(false);
    }
    // Page elements that lie on the board (keyboard targets, lesson highlights) are laid out flat and turned with it.
    overlay() {
      const c = this.seat.cam, g = this.g, m = `matrix3d(${M.plane(c, g, this.seat.size.thick * 0.5).map((v) => +v.toFixed(7)).join()})`;
      for (const l of [this.marks, this.ink, this.hot]) Object.assign(l.style, { width: g.w + 'px', height: g.h + 'px', right: 'auto', bottom: 'auto', transformOrigin: '0 0', transform: m });
      const q = M.project(c, 0, this.seat.size.rail, 0), st = this.host.style; st.setProperty('--mx', q.x + 'px'); st.setProperty('--my', q.y + 'px');
    }

    // ---------------------------------------------------------------- time
    // One clock for everything that moves. Every promise it gives is kept: if the page is hidden, a newer
    // position arrives or frames stop coming, the movement jumps to its end.
    run(tag, ms, step, to) { // to: where a checker will end up, so place() can tell a movement that is still right from one that is not
      this.tweens.filter((t) => t.tag === tag).forEach((t) => this.end(t, false));
      if (!(ms > 0) || document.hidden) { step(1); this.wake(); return Promise.resolve(); }
      return new Promise((ok) => {
        const t = { tag, ms, step, ok, to, t0: null }; t.timer = setTimeout(() => this.end(t), ms + 700);
        this.tweens.push(t); step(0); this.wake();
      });
    }
    end(t, land = true) { const i = this.tweens.indexOf(t); if (i < 0) return; this.tweens.splice(i, 1); clearTimeout(t.timer); if (land) t.step(1); t.ok(); if (this.gl) this.wake(); }
    finish(only = () => true) { for (const t of this.tweens.filter((x) => only(x.tag))) this.end(t); }
    wake(moved = true) { if (moved) this.moved = true; if (!this.raf && this.gl && !document.hidden) this.raf = requestAnimationFrame(this.tick); }
    tick(now) {
      this.raf = 0;
      if (!this.gl || !this.cam) return;
      for (const t of [...this.tweens]) {
        if (t.t0 === null) t.t0 = now;
        const u = (now - t.t0) / t.ms;
        if (u >= 1) this.end(t); else t.step(u);
      }
      const busy = this.follow(now);
      this.sync();
      this.gl.shadowMap.needsUpdate = this.moved; this.moved = false;
      this.gl.render(this.scene, this.eye);
      if (this.tweens.length || busy) { this.pace(now); this.wake(); } else this.beat = 0;
    }
    pace(now) { // a phone that cannot keep up gets fewer pixels rather than fewer frames
      if (this.beat) { const d = now - this.beat; this.slow = mix(this.slow || 16, Math.min(d, 90), 0.06); if (this.slow > 27 && (this.thrift || 1) > 0.55 && BG.Board3D.adapt) { this.thrift = (this.thrift || 1) * 0.84; this.slow = 16; this.cage = null; this.frame(); } }
      this.beat = now;
    }

    // ---------------------------------------------------------------- checkers
    spin3(e, edge) { const m = Art.parts.piece(this.set, 0), yaw = M.qaxis(0, 1, 0, m.mark || m.flat || m.metal ? (e.turn - PI) * 0.05 : e.turn); return edge ? M.qmul(RIM, yaw) : yaw; }
    // Where a checker rests, as the middle of the piece and the way it is turned.
    rest(p, loc, k, n, e) {
      const q = this.seat.size, s = M.rest(this.g, q, p === this.viewer, this.key(loc), k);
      return { x: s.x, y: s.edge ? s.y : s.y + q.thick / 2, z: s.z, edge: s.edge, q: this.spin3(e || this.stacks[p][this.key(loc)][k] || this.all[0], s.edge) };
    }
    // The same place on the screen, for the page and for touch.
    slot(p, loc, k, n) { const s = this.rest(p, loc, k, n), q = M.project(this.seat.cam, s.x, s.edge ? s.y : s.y + this.seat.size.thick / 2, s.z); return { x: q.x, y: q.y, edge: !!s.edge }; }
    place(only, glide = 0) {
      for (const p of [0, 1]) for (let loc = 0; loc < 26; loc++) {
        if (only && !only.some((o) => o[0] === p && o[1] === loc)) continue;
        this.stacks[p][loc].forEach((e, k, st) => {
          if (e.busy) return;
          const s = this.rest(p, loc, k, st.length, e), a = e.at3;
          if (glide && a && Math.hypot(a.x - s.x, a.y - s.y, a.z - s.z) > 0.5) this.carry(e, s, glide, 0.5);
          else {
            const t = this.tweens.find((q) => q.tag === e);
            if (t && t.to && Math.hypot(t.to.x - s.x, t.to.y - s.y, t.to.z - s.z) < 0.5) return; // still settling there
            if (t) this.end(t, false);
            e.at3 = s;
          }
        });
      }
      this.counts(); this.wake();
    }
    counts() { // a number on piles too deep to count at a glance
      const cap = Math.round(this.g.ph / this.g.d - 0.35);
      this.pins.querySelectorAll('.pile').forEach((x) => x.remove());
      for (const p of [0, 1]) for (let loc = 0; loc < 25; loc++) {
        const n = this.stacks[p][loc].filter((e) => !e.busy).length; if (n <= cap) continue;
        const s = this.slot(p, loc, n - 1, n), b = document.createElement('b'); b.className = 'pile'; b.innerHTML = `<i>${n}</i>`; b.style.transform = `translate(${s.x}px,${s.y}px)`; this.pins.append(b);
      }
    }
    show(board, o) { this.finish((t) => t && t.p !== undefined && !!t.style); super.show(board, o); }

    // Pick up, carry, put down. `hop` is how high it goes.
    carry(e, to, ms, hop = 1, drop = 0) {
      const a = e.at3 || to, dx = to.x - a.x, dz = to.z - a.z, dist = Math.hypot(dx, dz), c = this.g.cw, high = (c * 0.75 + Math.min(c * 1.1, dist * 0.14)) * hop, top = Math.max(a.y, to.y + drop), q0 = a.q, turn = dist > 1 ? [dz / dist, 0, -dx / dist] : [1, 0, 0];
      return this.run(e, ms, (t) => {
        const s = ease(clamp((t - 0.05) / 0.9, 0, 1)), up = Math.sin(PI * Math.min(1, t ** 0.86)) ** 0.8, lean = Math.sin(2 * PI * s) * 0.2 * hop;
        const y = mix(a.y, to.y + drop, s), q = a.edge === to.edge ? M.slerp(q0, to.q, s) : M.slerp(q0, to.q, ease(clamp((t - 0.25) / 0.5, 0, 1)));
        e.at3 = { x: mix(a.x, to.x, s), y: t === 1 ? to.y + drop : Math.max(y, mix(y, top, 0.2)) + high * (t === 1 ? 0 : up), z: mix(a.z, to.z, s), edge: to.edge, q: lean && t < 1 ? M.qmul(M.qaxis(...turn, lean), q) : q };
      }, to);
    }
    settle(e, to, k) { // the last small rattle as it comes to rest
      if (!e.at3 || Math.hypot(e.at3.x - to.x, e.at3.z - to.z) > 0.5) return;
      const a = Math.random() * 2 * PI, n = [Math.cos(a), 0, Math.sin(a)], r = this.g.d / 2;
      this.run(e, 190 * this.speed, (t) => { const w = (1 - t) ** 2 * Math.abs(Math.cos(t * PI * 2.5)) * 0.075 * k; e.at3 = t === 1 ? to : { ...to, y: to.y + r * Math.sin(w), q: M.qmul(M.qaxis(...n, w), to.q) }; }, to);
    }
    async fly(e, to, scale = 1, hit = null) {
      const a = e.at3 || to, dist = Math.hypot(to.x - a.x, to.z - a.z);
      if (!this.speed || still() || (dist < 1 && !e.struck)) { e.at3 = to; e.struck = null; this.wake(); return; }
      const ms = clamp(250 + dist * 0.8, 230, 640) * this.speed * scale, gen = this.gen, era = this.era;
      if (e.struck) return this.knocked(e, to, ms * 1.12);
      await this.carry(e, to, ms, scale < 0.6 ? 0.5 : 1, hit ? this.seat.size.thick : 0);
      if (!this.gl || gen !== this.gen || era !== this.era) return; // another position, or another size of board, came along meanwhile
      if (!hit) { this.settle(e, to, 1); return; }
      hit.struck = { x: to.x - a.x, z: to.z - a.z }; // it lands on the lone checker, which shoots out from under it
      const y0 = to.y + this.seat.size.thick;
      this.run(e, 150 * this.speed, (t) => { const u = clamp((t - 0.25) / 0.75, 0, 1); e.at3 = { ...to, y: mix(y0, to.y, u * u), q: M.qmul(M.qaxis(1, 0, 0, Math.sin(PI * u) * 0.12), to.q) }; }, to).then(() => { if (this.gl && era === this.era) this.settle(e, to, 0.8); });
    }
    knocked(e, to, ms) { // kicked out sideways, over once in the air, and down on the bar
      const a = e.at3, era = this.era, in1 = a.z > 0 ? -1 : 1, c = this.g.cw, side = Math.sign(e.struck.x || 1), P = [[a.x, a.y, a.z], [a.x + side * c * 0.5, a.y + c * 0.25, a.z + in1 * c * 2.1], [mix(a.x, to.x, 0.72), to.y + c * 3.4, mix(a.z, to.z, 0.7)], [to.x, to.y, to.z]], flip = [in1, 0, -side * 0.35], n = Math.hypot(...flip);
      e.struck = null;
      return this.run(e, ms, (t) => {
        const u = t, v = 1 - u, b = [v * v * v, 3 * v * v * u, 3 * v * u * u, u * u * u], at = [0, 1, 2].map((i) => b.reduce((s, k, j) => s + k * P[j][i], 0)), r = ease(clamp((t - 0.12) / 0.74, 0, 1)) * 2 * PI;
        e.at3 = t === 1 ? to : { x: at[0], y: at[1], z: at[2], edge: 0, q: M.qmul(M.qaxis(...flip.map((x) => x / n), r), M.slerp(a.q, to.q, t)) };
      }, to).then(() => { if (this.gl && era === this.era) this.settle(e, to, 1.3); });
    }
    sync() { // positions to the graphics card
      const m = new T.Matrix4(), v = new T.Vector3(), q = new T.Quaternion(), s = new T.Vector3(), r = this.g.d / 2, n = [0, 0];
      const put = (mesh, i, a, k, lift = 0) => { m.compose(v.set(a.x, a.y + lift, a.z), q.set(...a.q), s.set(k, k, k)); mesh.setMatrixAt(i, m); };
      for (const e of this.all) { const a = e.at3; if (a) put(this.pieces[e.p], n[e.p]++, a, r); }
      this.pieces.forEach((x, p) => { x.count = n[p]; x.instanceMatrix.needsUpdate = true; });
      const c = Object.fromEntries(K.MARKS.map((k) => [k, 0])), h = this.seat.size.thick / 2 + this.g.d * 0.012;
      for (const o of this.marked) { const a = o.e ? o.e.at3 : o.at; if (!a || a.edge) continue; const up = M.spin(a.q, [0, 1, 0]), y = o.e ? h : this.g.d * 0.012; put(this.rings[o.kind], c[o.kind]++, { x: a.x + up[0] * y, y: a.y + up[1] * y, z: a.z + up[2] * y, q: a.q }, r * (o.size || 1)); }
      for (const k of K.MARKS) { this.rings[k].count = c[k]; this.rings[k].instanceMatrix.needsUpdate = true; }
    }

    // ---------------------------------------------------------------- dice
    makeDie(p, v) { const mesh = new T.Mesh(this.dieKit[p].geo, this.dieKit[p].mat.clone()); mesh.castShadow = mesh.receiveShadow = true; mesh.scale.setScalar(this.ds); mesh.visible = false; this.scene.add(mesh); return { v, p, mesh, used: false }; }
    putDie(w, x, y, z, q) { w.mesh.visible = true; w.mesh.position.set(x, y, z); w.mesh.quaternion.set(...q); }
    field(p) { const g = this.g, f = p === this.viewer ? g.right : g.left; return { x0: f.x - g.w / 2, x1: f.x + f.w - g.w / 2, z0: -g.left.h / 2, z1: g.left.h / 2 }; }
    cubeLies() { const c = this.cubeState, g = this.g; return c.show && !c.offer && c.owner < 0 && !g.cubeTray ? { x: (g.homeRight ? g.left.x : g.right.x + g.right.w - 1.2 * g.cw) + 0.6 * g.cw - g.w / 2, z: 0 } : null; } // on the field itself: boards without a tray for it
    posts() { // every checker lying on a field, and the cube: dice bounce off them and never come to rest on one
      const o = [], q = this.seat.size, cube = this.cubeLies(); if (cube) o.push({ ...cube, r: this.cubePx * 0.6, top: this.cubePx }); for (const p of [0, 1]) for (let l = 0; l < 24; l++) this.stacks[p][l].forEach((_, k) => { const s = M.rest(this.g, q, p === this.viewer, l, k); o.push({ x: s.x, z: s.z, r: this.g.d / 2, top: s.y + q.thick }); });
      return o;
    }
    // The middle of the board belongs to the buttons and messages; dice keep out of it, as far as there is room.
    keepOut(room) {
      if (room > 1) return [];
      const d = (this.g.d * this.seat.cam.f) / this.seat.cam.dist, c = M.project(this.seat.cam, 0, this.seat.size.rail, 0), w = Math.max(92, d * 3.3) / 2 + 4, h = clamp(d * 1.62, 50, 92) / 2 + 3;
      return [room ? this.behind(c.x - w, c.y - h, c.x + w, c.y + h) : this.behind(c.x - Math.max(w, 88), c.y - Math.max(h, 30), c.x + Math.max(w, 88), c.y + Math.max(h, 30))];
    }
    // The part of the board where a die would show behind this rectangle of the screen: its foot is lowest in the picture, its far top edge highest.
    behind(l, t, r, b) { const c = this.seat.cam, p = M.unproject(c, l, t, 0), q = M.unproject(c, r, b, this.ds), o = M.unproject(c, l, b, 0), e = M.unproject(c, r, t, 0); return { x0: Math.min(p.x, o.x), x1: Math.max(q.x, e.x), z0: p.z, z1: q.z }; }
    spots(p, n) { // side by side in the clear part of the field, two by two where there is no room for a row
      const box = this.field(p), s = this.ds, posts = this.posts(), right = box.x0 + box.x1 > 0, cube = this.cubeLies(), e = this.cubePx * 0.7;
      const x0 = cube && !right && cube.x < 0 ? cube.x + e : box.x0, x1 = cube && right && cube.x > 0 ? cube.x - e : box.x1; // beside the cube, not around it
      for (const r of [0, 1, 2]) {
        const keep = this.keepOut(r), a = right ? Math.max(x0, keep.length ? keep[0].x1 : -1e9) : x0, b = right ? x1 : Math.min(x1, keep.length ? keep[0].x0 : 1e9);
        for (const [gap, cols] of [[1.5, n], [1.34, n], [1.42, 2], [1.31, 2]]) {
          const rows = Math.ceil(n / cols); if (cols > n || cols * gap * s > b - a) continue;
          const at = M.places([...Array(n).keys()].map((i) => ({ x: (a + b) / 2 + ((i % cols) - (cols - 1) / 2) * gap * s, z: (((i / cols) | 0) - (rows - 1) / 2) * gap * s + (rows === 1 ? (i % 2 ? 1 : -1) * s * 0.07 : 0) })), { s, box, posts, keep });
          if (at.every((q) => q && q.far < 1.2)) return at;
        }
      }
      return M.places([...Array(n).keys()].map(() => ({ x: (box.x0 + box.x1) / 2, z: 0 })), { s, box, posts, near: 1.1 }).map((q, i) => q || { x: (box.x0 + box.x1) / 2 + (i - (n - 1) / 2) * s * 1.2, z: 0 });
    }
    async setDice(p, vals, { roll = false } = {}) {
      this.clearDice(p);
      const els = this.diceEls[p] = vals.map((v) => this.makeDie(p, v));
      if (!this.g) return;
      const live = roll && this.speed && !still() && !document.hidden && this.seat;
      let t = null;
      if (live) for (const r of [0, 1]) if (!t) t = M.toss({ vals, s: this.ds, box: this.field(p), posts: this.posts(), keep: this.keepOut(r), from: p === this.viewer ? 1 : -1, side: p === this.viewer ? 1 : -1, unit: this.g.cw, limit: 26 });
      if (!t) { this.placeDice(p); return; }
      if (this.sound) this.sound('rattle');
      const k = { i: 0 }, half = this.ds / 2, sp = this.speed;
      els.forEach((w, i) => { const e = t.spots[i]; w.x = e.x; w.z = e.z; w.q = i < 2 ? t.paths[i].at[t.paths[i].at.length - 1].q : M.lying(w.v, (i * 2.4) % PI); });
      const n = t.paths[0].at.length - 1;
      await this.run(els, t.time * 940 * sp, (u) => {
        const f = u * n, i = Math.min(n, Math.floor(f)), j = Math.min(n, i + 1), w = f - i;
        if (u < 1) while (k.i < t.knocks.length && t.knocks[k.i].t <= u * t.time) { const c = t.knocks[k.i++]; if (this.sound) this.sound('die', clamp(c.v / (this.g.cw * 26), 0.12, 1)); }
        t.paths.forEach((c, d) => { const a = c.at[i], b = c.at[j]; this.putDie(els[d], mix(a.p[0], b.p[0], w), mix(a.p[1], b.p[1], w), mix(a.p[2], b.p[2], w), M.slerp(a.q, b.q, w)); });
      });
      if (this.diceEls[p] !== els || !this.gl) return;
      if (els.length > 2) { // a double is played four times: two more are set down beside the two that were thrown
        await this.run(els, 190 * sp, (u) => els.slice(2).forEach((w, i) => { const q = clamp(u * 1.3 - i * 0.3, 0, 1); this.putDie(w, w.x, half + (1 - q * q) * this.ds * 1.1, w.z, w.q); w.mesh.scale.setScalar(this.ds * mix(0.6, 1, out(q))); }));
        if (this.diceEls[p] !== els || !this.gl) return;
        if (this.sound) this.sound('die', 0.5);
      }
      this.clearButtons();
    }
    placeDice(only) {
      if (!this.g || !this.seat) return;
      for (const p of only === undefined ? [0, 1] : [only]) {
        const els = this.diceEls[p]; if (!els.length) continue;
        const at = this.spots(p, els.length);
        els.forEach((w, i) => { w.x = at[i].x; w.z = at[i].z; w.q = M.lying(w.v, (((w.v * 37 + i * 53) % 21) - 10) * 0.022); w.mesh.scale.setScalar(this.ds); this.putDie(w, w.x, this.ds / 2, w.z, w.q); });
      }
      this.wake();
    }
    slide(w, x, z, ms, hop = 0) { const a = { x: w.x, z: w.z }; w.x = x; w.z = z; return this.run(w, ms * this.speed * (still() ? 0 : 1), (t) => { const s = ease(t); this.putDie(w, mix(a.x, x, s), this.ds / 2 + Math.sin(PI * t) * hop, mix(a.z, z, s), w.q); }); }
    swapDice(els) { const [a, b] = els, A = [a.x, a.z], B = [b.x, b.z]; els.reverse(); this.slide(a, ...B, 200, this.ds * 1.15); this.slide(b, ...A, 200); }
    spend(w, on) {
      if (w.used === on) return;
      w.used = on;
      const m = w.mesh.material, a = m.opacity, b = on ? 0.4 : 1, clear = (v) => { if (m.transparent !== v) { m.transparent = v; m.needsUpdate = true; } };
      w.mesh.castShadow = !on; clear(true);
      this.run(m, 180, (t) => { m.opacity = mix(a, b, t); if (t === 1) clear(on); });
    }
    spent(w) { return w.mesh ? w.used : super.spent(w); }
    clearDice(p) {
      for (const q of p === undefined ? [0, 1] : [p]) {
        const els = this.diceEls[q]; this.diceEls[q] = [];
        for (const w of els) if (w.mesh) { this.finish((t) => t === els || t === w || t === w.mesh.material); this.scene.remove(w.mesh); w.mesh.material.dispose(); } else w.remove();
      }
      if (this.gl) this.wake();
    }
    diceAt(e) { const [x, y] = this.spotOf(e), r = ((this.ds * this.seat.cam.f) / this.seat.cam.dist) * 0.78; return this.diceEls.some((a) => a.some((w) => { const q = M.project(this.seat.cam, w.x, this.ds / 2, w.z); return Math.hypot(q.x - x, q.y - y) < r; })); }
    // If a button appears where dice lie, or the cube is put there, the dice move over.
    clearButtons() {
      if (!this.seat || !this.gl || this.tweens.some((t) => Array.isArray(t.tag))) return;
      const o = this.host.getBoundingClientRect(), pad = 3, keep = [...this.host.querySelectorAll('.center button:not([hidden])')].map((b) => b.getBoundingClientRect()).filter((r) => r.width).map((r) => this.behind(r.left - o.left - pad, r.top - o.top - pad, r.right - o.left + pad, r.bottom - o.top + pad));
      const l = this.cubeLies(), k = this.cubePx * 0.45; if (l) keep.push({ x0: l.x - k, x1: l.x + k, z0: l.z - k, z1: l.z + k });
      if (!keep.length) return;
      for (const p of [0, 1]) {
        const els = this.diceEls[p], m = this.ds * 0.7; if (!els.length || !els.some((w) => keep.some((r) => w.x > r.x0 - m && w.x < r.x1 + m && w.z > r.z0 - m && w.z < r.z1 + m))) continue;
        const at = M.places(els.map((w) => ({ x: w.x, z: w.z })), { s: this.ds, box: this.field(p), posts: this.posts(), keep });
        if (at.every(Boolean)) els.forEach((w, i) => this.slide(w, at[i].x, at[i].z, 180));
      }
    }

    // ---------------------------------------------------------------- the doubling cube
    placeCube(anim) {
      super.placeCube(false); // keeps its label for screen readers
      const c = this.cubeState, g = this.g;
      if (!g || !this.gl) return;
      const v = c.value === 1 ? 64 : c.value, faces = SHOWN.includes(v) ? SHOWN : [v, v / 2, v / 4, v / 8, v / 16, 64].map(Math.round);
      const box = this.made('cube', faces.join(), (own) => { const m = own(new T.Mesh(own(K.blockShape(K.CUBE, 0.11)), own(new T.MeshStandardMaterial({ roughness: 0.45, envMapIntensity: 0.85 })))); m.skins = {}; m.own = own; m.castShadow = m.receiveShadow = true; this.scene.add(m); return m; });
      const skin = box.skins[v] || (box.skins[v] = box.own(K.skin(K.cubeSkin(faces, faces.indexOf(v))))); if (box.material.map !== skin) { box.material.needsUpdate = !box.material.map; box.material.map = skin; }
      box.visible = !!c.show; if (!c.show) { box.at = null; this.wake(); return; }
      const mine = c.owner === this.viewer, px = this.cubePx * (c.offer ? 1.5 : 1), X = (x) => x - g.w / 2, end = g.left.h / 2 - px / 2 - g.cw * 0.12, tray = g.cubeTray;
      const at = c.offer ? { x: X(g.left.x + g.left.w * 0.5), z: 0, y: 0 } : tray ? { x: X(tray.x + tray.w / 2), z: c.owner < 0 ? 0 : mine ? end : -end, y: 0 } : c.owner < 0 ? { ...this.cubeLies(), y: 0 } : { x: X(g.cx), z: mine ? end : -end, y: this.seat.size.rail };
      if (this.cubeLies()) this.clearButtons();
      const n = K.CUBE[faces.indexOf(v)], up = [0, 1, 0], first = M.between(n, up);
      // upright for the reader: find the quarter turn that brings the figure's foot towards us
      const foot = Math.abs(n[1]) ? [0, 0, n[1]] : [0, -1, 0], now = M.spin(first, foot), yaw = Math.atan2(now[0], now[2]), to = { x: at.x, y: at.y + px / 2, z: at.z, s: px, q: M.qmul(M.qaxis(0, 1, 0, -yaw + (c.owner < 0 && !c.offer ? PI / 2 : 0)), first) }, a = box.at;
      const set = (p) => { box.at = p; box.position.set(p.x, p.y, p.z); box.scale.setScalar(p.s); box.quaternion.set(...p.q); };
      if (!anim || !a || !this.speed || still() || !a.s) { this.finish((t) => t === 'cube'); set(to); this.wake(); return; }
      const far = Math.hypot(a.x - to.x, a.z - to.z); if (far < 1 && a.s === to.s && Math.abs(M.qmul(M.qinv(a.q), to.q)[3]) > 0.999) return;
      this.run('cube', (300 + Math.min(300, far * 0.9)) * this.speed, (t) => { const s = ease(t), k = mix(a.s, to.s, s); set({ x: mix(a.x, to.x, s), y: Math.max(mix(a.y, to.y, s) + Math.sin(PI * t) * (k * 0.9 + far * 0.08), k / 2), z: mix(a.z, to.z, s), s: k, q: M.slerp(a.q, to.q, ease(clamp((t - 0.1) / 0.75, 0, 1))) }); });
    }

    // ---------------------------------------------------------------- marks
    clearMarks() { super.clearMarks(); if (!this.gl) return; this.marked = []; this.pins.querySelectorAll('.badge').forEach((b) => b.remove()); this.wake(false); }
    movable(p, locs) { for (const l of locs) { const s = this.stacks[p][this.key(l)]; if (s.length) this.marked.push({ kind: 'ring', e: s[s.length - 1] }); } this.wake(false); }
    select(p, loc, dests) {
      this.clearMarks();
      const s = this.stacks[p][this.key(loc)], g = this.g;
      if (s.length) this.marked.push({ kind: 'bold', e: s[s.length - 1] });
      for (const { to, steps } of dests) {
        if (to === R.OFF) { const m = document.createElement('i'); m.className = 'goal tray'; Object.assign(m.style, { left: g.tray.x + 'px', top: (p === this.viewer ? g.cy : g.tray.y) + 'px', width: g.tray.w + 'px', height: g.tray.h / 2 + 'px' }); this.marks.append(m); continue; }
        const blot = steps[steps.length - 1].hit, lone = blot && this.stacks[1 - p][23 - to][0];
        if (lone) this.marked.push({ kind: 'bold', e: lone }); else this.spotMark('dot', p, to);
      }
      this.wake(false);
    }
    spotMark(kind, p, loc) { const n = this.stacks[p][loc].filter((e) => !e.busy || e.at3).length, s = this.rest(p, loc, n, n + 1); this.marked.push({ kind, at: { ...s, y: s.y - this.seat.size.thick / 2, q: FLAT } }); }
    trail(p, steps) { for (const s of steps) if (s.from !== R.BAR) this.spotMark('dash', p, s.from); this.wake(false); }
    badge(p, loc, html) {
      const k = this.key(loc), n = this.stacks[p][k].length, q = this.slot(p, k, Math.max(0, n - 1), n), d = (this.g.d * this.seat.cam.f) / this.seat.cam.dist, m = document.createElement('span');
      m.className = 'badge'; m.innerHTML = html;
      const r = Math.max(11, d * 0.42), room = Math.max(11, d * 0.31) + 3; // as on the flat board: towards the middle, clear of its stack
      m.style.transform = `translate(${Math.min(this.w - room, q.x + r)}px,${Math.max(room, Math.min(this.h - room, q.y + (q.y < this.h / 2 ? r : -r)))}px)`; this.pins.append(m);
    }

    // ---------------------------------------------------------------- touch and mouse, in perspective
    spotOf(e) { const r = this.host.getBoundingClientRect(); return [(e.clientX - r.left) * (this.w / r.width), (e.clientY - r.top) * (this.h / r.height)]; }
    hitTest(x, y) { // what the eye sees: first the checkers themselves, then the surface behind
      const c = this.seat.cam, g = this.g, t = this.seat.size.thick / 2, r = g.d / 2 + 0.5;
      let best = null, near = Infinity;
      for (const p of [0, 1]) for (let l = 0; l < 25; l++) for (const e of this.stacks[p][l]) {
        const a = e.at3; if (!a || e.busy || (this.held && this.held.el === e)) continue; // never the one in the hand
        for (const h of [t, 0, -t]) { const q = M.unproject(c, x, y, a.y + h); if (Math.hypot(q.x - a.x, q.z - a.z) > r) continue; const deep = M.project(c, q.x, a.y + h, q.z).deep; if (deep < near) { near = deep; best = this.spot(p, this.unkey(l)); } break; }
      }
      if (best !== null) return best;
      const up = M.unproject(c, x, y, this.seat.size.rail), flat = M.unproject(c, x, y, 0), bar = Math.abs(up.x) < g.bar.w / 2;
      return super.hitTest((bar ? up : flat).x + g.w / 2, (bar ? up : flat).z + g.h / 2);
    }
    unkey(l) { return l === 25 ? R.OFF : l; }
    hold(el, x, y) { // lifted off the board; it follows the finger with a little weight
      const q = M.unproject(this.seat.cam, x, y, this.g.cw * 1.15), k = this.held;
      if (k && k.el === el) Object.assign(k, q); else { this.finish((t) => t === el); this.held = { el, ...q, last: 0 }; }
      this.wake();
    }
    follow(now) {
      const h = this.held; if (!h) return false;
      if (!h.el.busy) { this.held = null; return false; } // let go
      const a = h.el.at3, dt = h.last ? Math.min(0.05, (now - h.last) / 1000) : 0.016, k = 1 - Math.exp(-dt * 26), up = this.g.cw * 1.15, dx = h.x - a.x, dz = h.z - a.z, lean = clamp(Math.hypot(dx, dz) / this.g.cw, 0, 1) * 0.3, n = Math.hypot(dx, dz) || 1;
      h.last = now; this.moved = true;
      h.el.at3 = { x: a.x + dx * k, y: a.y + (up - a.y) * k, z: a.z + dz * k, edge: 0, q: lean > 0.004 ? M.qmul(M.qaxis(dz / n, 0, -dx / n, -lean), this.spin3(h.el, 0)) : this.spin3(h.el, 0) };
      return Math.hypot(dx, dz, up - a.y) > 0.3;
    }
  }
  Board3D.adapt = true; // off: always full sharpness, for pictures and tests
  BG.Board3D = Board3D;
})(self);
