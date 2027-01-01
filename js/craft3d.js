// Makes the things on the 3D board: the case, checkers, dice and cube as shapes, and
// their skins. All colour, grain, leather and stitching comes from js/art.js, so a
// board is the same board in 2D and 3D; here it is only left unlit, because these
// things stand in a real light.
(function (root) {
  const { THREE: T, BG } = root, { Art, Solid } = BG, P = Art.parts, { clamp, smooth, mix, make } = P, TAU = Math.PI * 2;

  const skin = (canvas, { wrap = false, sharp = 8, colour = true } = {}) => {
    const t = new T.CanvasTexture(canvas);
    if (colour) t.colorSpace = T.SRGBColorSpace;
    if (wrap) t.wrapS = t.wrapT = T.RepeatWrapping;
    t.anisotropy = sharp; t.minFilter = T.LinearMipmapLinearFilter;
    return t;
  };

  // ---------------------------------------------------------------- building shapes
  // Collects points, normals and picture coordinates, and turns every face the right way out.
  class Shape {
    constructor() { this.p = []; this.n = []; this.u = []; this.i = []; }
    add(x, y, z, nx, ny, nz, u, v) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.u.push(u, v); return this.p.length / 3 - 1; }
    face(a, b, c) {
      const p = this.p, n = this.n, e = (i, j, k) => p[i * 3 + k] - p[j * 3 + k], x = e(b, a, 1) * e(c, a, 2) - e(b, a, 2) * e(c, a, 1), y = e(b, a, 2) * e(c, a, 0) - e(b, a, 0) * e(c, a, 2), z = e(b, a, 0) * e(c, a, 1) - e(b, a, 1) * e(c, a, 0);
      if (x * x + y * y + z * z < 1e-12) return;
      const s = [0, 1, 2].reduce((t, k) => t + [x, y, z][k] * (n[a * 3 + k] + n[b * 3 + k] + n[c * 3 + k]), 0);
      if (s >= 0) this.i.push(a, b, c); else this.i.push(a, c, b);
    }
    // rows of points, joined into a skin
    weave(rows, closed = false) {
      for (let r = 1; r < rows.length; r++) for (let k = 0, m = rows[r].length; k < (closed ? m : m - 1); k++) {
        const a = rows[r - 1][k], b = rows[r - 1][(k + 1) % m], c = rows[r][k], d = rows[r][(k + 1) % m];
        this.face(a, b, c); this.face(b, d, c);
      }
    }
    done() {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(this.n, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(this.u, 2)); g.setIndex(this.i);
      return g;
    }
  }

  // ---------------------------------------------------------------- the case
  // The board seen from above, unlit: rails and bar from the 2D painter, the sunken fields painted here.
  function plan(g, key, res, { numbers = true } = {}) {
    const B = P.board(key), F = B.frame, c = make(g.w * res, g.h * res), x = c.getContext('2d'), px = 1 / res, flat = B.flat;
    const wood = P.material(F.mat), mid = wood.flat || tone(wood.tex);
    x.setTransform(c.width / g.w, 0, 0, c.height / g.h, 0, 0); x.imageSmoothingQuality = 'low';
    P.paintBoard(x, { ...g, points: F.crest ? g.points : [] }, { ...B, frame: { ...F, hi: mid, lo: mid, gloss: 0 } }, res, { numbers: false });
    const field = P.material(B.field), edge = P.rgb('#0a0406');
    const wells = [{ r: g.left }, { r: g.right }, { r: g.tray, tray: 1 }]; if (g.cubeTray) wells.push({ r: g.cubeTray, tray: 1 });
    wells.forEach(({ r, tray }, n) => {
      const q = { x: r.x, y: r.y, w: r.w, h: g.left.h };
      x.save(); x.beginPath(); x.rect(q.x, q.y, q.w, q.h); x.clip();
      if (field.wood) for (const s of [0, 1]) { // two leaves of veneer opened like a book
        x.save(); if (s) { x.translate(2 * q.x + q.w, 0); x.scale(-1, 1); }
        x.beginPath(); x.rect(q.x, q.y, q.w / 2 + px, q.h); P.fill(x, field, q.x, q.y, true, 60, 40 + n * 20); x.restore();
      } else { x.beginPath(); x.rect(q.x, q.y, q.w, q.h); if (field.slab) P.fill(x, field, 0, 0, false); else P.fill(x, field, q.x, q.y, false, [40, 300, 90, 210][n], [20, 170, 60, 330][n]); }
      if (!flat && !field.slab) { x.save(); x.globalAlpha = 0.5; x.translate(q.x, q.y); x.scale(q.w / 100, q.h / 160); x.drawImage(P.clouds(), n * 40, n * 24, 100, 160, 0, 0, 100, 160); x.restore(); }
      if (tray && !flat) { x.fillStyle = 'rgba(10,4,2,.2)'; x.fillRect(q.x, q.y, q.w, q.h); }
      if (!tray) {
        g.points.forEach((p, i) => { if ((p.x > g.cx) === (r === g.right)) P.point(x, g, B, p, i, px); });
        if (B.stitch) { const m = g.cw * 0.045 + 1.4; P.sew(x, [[q.x + m, q.y, q.x + m, q.y + q.h], [q.x + q.w - m, q.y, q.x + q.w - m, q.y + q.h]], B.stitch, clamp(g.cw / 62, 0.55, 1.25), res, 0.85); }
      }
      if (!flat) { // corners and edges, where the light of the room hardly reaches
        const e = g.cw * (tray ? 0.5 : 0.42), a = tray ? 0.5 : 0.42, R = [[q.x, 0, q.x + e, 0, q.x, q.y, e, q.h], [q.x + q.w, 0, q.x + q.w - e, 0, q.x + q.w - e, q.y, e, q.h], [0, q.y, 0, q.y + e, q.x, q.y, q.w, e], [0, q.y + q.h, 0, q.y + q.h - e, q.x, q.y + q.h - e, q.w, e]];
        for (const [x0, y0, x1, y1, ...box] of R) P.fade(x, x0, y0, x1, y1, edge, a, box, 2.4);
      }
      x.restore();
    });
    if (!flat) { // mitres
      x.strokeStyle = P.css(F.lo, 0.5); x.lineWidth = Math.max(px, 0.8); x.beginPath();
      for (const [a, b, m, n] of [[0, 0, g.fx, g.fy], [g.w, 0, g.w - g.fx, g.fy], [0, g.h, g.fx, g.h - g.fy], [g.w, g.h, g.w - g.fx, g.h - g.fy]]) { x.moveTo(a, b); x.lineTo(m, n); }
      x.stroke();
    }
    if (numbers) figures(x, g, B, px);
    return c;
  }
  // Point numbers, a little larger than in 2D and stretched, because the rail is seen at an angle.
  function figures(x, g, B, px) {
    const F = B.frame, size = clamp(g.fy * 0.6, 11, 19), dark = P.lum(B.ink) < 0.3;
    x.textAlign = 'center'; x.textBaseline = 'alphabetic'; x.font = `600 ${size}px ${P.FACE}`;
    const up = (x.measureText('0').actualBoundingBoxAscent || size * 0.7) / 2;
    g.points.forEach((p, i) => {
      x.save(); x.translate(p.x, p.top ? g.fy / 2 : g.h - g.fy / 2); x.scale(1, 1.12);
      if (F.khatam) { const w = size * 1.75, h = size * 1.24; x.beginPath(); x.ellipse(0, 0, w / 2, h / 2, 0, 0, TAU); x.fillStyle = '#1d0f08'; x.fill(); x.strokeStyle = '#d9ab58'; x.lineWidth = Math.max(px, 0.9); x.stroke(); }
      if (F.inlay) { x.strokeStyle = 'rgba(8,8,10,.7)'; x.lineWidth = 3.6; x.lineJoin = 'round'; x.strokeText(String(i + 1), 0, up); }
      if (!B.flat) { x.fillStyle = dark ? 'rgba(255,255,255,.5)' : 'rgba(0,0,0,.6)'; x.fillText(String(i + 1), 0, up + (dark ? 0.8 : -0.7)); }
      x.fillStyle = B.ink; x.fillText(String(i + 1), 0, up);
      x.restore();
    });
  }
  const tones = new Map();
  function tone(tex) { // the average colour of a texture
    if (!tones.has(tex)) { const c = make(1, 1), x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; const m = make(16, 16), y = m.getContext('2d'); y.drawImage(tex, 0, 0, 16, 16); x.drawImage(m, 0, 0, 1, 1); tones.set(tex, `#${[...x.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('')}`); }
    return tones.get(tex);
  }

  // The case itself. `top` is everything seen from above with rounded edges, `side` the upright faces
  // (they carry the grain along their length), `floor` the fields and trays.
  function caseShapes(g, q, mat, crest) {
    const top = new Shape(), side = new Shape(), floor = new Shape(), X = (x) => x - g.w / 2, Z = (y) => y - g.h / 2, L = (mat.tex ? mat.tex.width * mat.sx : 100), H = (mat.tex ? mat.tex.height * mat.sy : 100);
    const plan = (s, x, y, z, nx, ny, nz, px = x, pz = z) => s.add(x, y, z, nx, ny, nz, (px + g.w / 2) / g.w, 1 - (pz + g.h / 2) / g.h);
    const R = q.rail, STEPS = 4, arc = [...Array(STEPS + 1).keys()].map((i) => (i / STEPS) * (Math.PI / 2));
    let grain = 0;
    // stations: {ox, oz: outer edge, ix, iz: inner edge, nx, nz: outward, mx, mz: direction the inner face looks, at: distance along}
    const sweep = (st, { ro, ri, foot, floorAt = 0, closed = false }) => {
      const rows = [], put = (s, dist, y, nh, ny, inner) => st.map((t) => {
        const w = Math.hypot(t.ix - t.ox, t.iz - t.oz), k = inner ? 1 - dist / w : dist / w, x = t.ox + (t.ix - t.ox) * k, z = t.oz + (t.iz - t.oz) * k, a = inner ? [t.mx, t.mz] : [t.nx, t.nz], m = clamp(k, 1.6 / w, 1 - 1.6 / w); // the picture is read a little way in from the edge, or the cloth would show on the wood
        return s === top ? plan(top, x, y, z, a[0] * nh, ny, a[1] * nh, t.ox + (t.ix - t.ox) * m, t.oz + (t.iz - t.oz) * m) : side.add(x, y, z, a[0] * nh, ny, a[1] * nh, t.at / L, (y + grain) / H);
      });
      for (const a of arc) rows.push(put(top, ro * (1 - Math.cos(a)), R - ro * (1 - Math.sin(a)), Math.cos(a), Math.sin(a), false));
      for (const a of arc.slice().reverse()) rows.push(put(top, ri * (1 - Math.cos(a)), R - ri * (1 - Math.sin(a)), Math.cos(a), Math.sin(a), true));
      top.weave(rows, closed);
      const b = Math.min(3, q.base * 0.16);
      side.weave(foot < 0 ? [put(side, b, foot, 0.5, -0.8, false), put(side, 0, foot + b, 1, -0.2, false), put(side, 0, foot + b * 1.5, 1, 0, false), put(side, 0, R - ro, 1, 0, false)] : [put(side, 0, foot, 1, 0, false), put(side, 0, R - ro, 1, 0, false)], closed);
      side.weave([put(side, 0, R - ri, 1, 0, true), put(side, 0, floorAt, 1, 0, true)], closed);
      grain += 41;
    };
    { // the four outer rails, one unbroken ring with rounded corners
      const cr = Math.min(g.fx * 0.9, 12), w = g.w / 2, h = g.h / 2, iw = w - g.fx, ih = h - g.fy, st = [], K = 5;
      let at = 0, last = null;
      const put = (ox, oz, ix, iz, nx, nz, mx, mz) => { if (last) at += Math.hypot(ox - last[0], oz - last[1]); last = [ox, oz]; st.push({ ox, oz, ix, iz, nx, nz, mx, mz, at }); };
      for (const [sx, sz, a0] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) for (let i = 0; i <= K; i++) {
        const a = (a0 + i / K) * (Math.PI / 2), nx = Math.cos(a), nz = Math.sin(a), early = i < K / 2, m = (a0 + (early ? 0 : 1)) * (Math.PI / 2);
        put(sx * (w - cr) + nx * cr, sz * (h - cr) + nz * cr, sx * iw, sz * ih, nx, nz, -Math.round(Math.cos(m)), -Math.round(Math.sin(m)));
      }
      put(w, h - cr, iw, ih, 1, 0, -1, 0);
      sweep(st, { ro: Math.min(g.fx * 0.42, q.rail * 0.5), ri: Math.min(g.fx * 0.26, q.rail * 0.3), foot: -q.base });
    }
    // an upright between two wells, from (ax, az) to (bx, bz), `w` wide to both sides of that line
    const beam = (ax, az, bx, bz, w, r, lift = 0) => {
      const l = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / l, dz = (bz - az) / l, nx = dz * (w / 2), nz = -dx * (w / 2), st = [[ax, az, 0], [bx, bz, l]].map(([x, z, at]) => ({ ox: x + nx, oz: z + nz, ix: x - nx, iz: z - nz, nx: dz, nz: -dx, mx: -dz, mz: dx, at }));
      const keep = q.rail; if (lift) q.rail += lift;
      sweep(st, { ro: r, ri: r, foot: 0 }); q.rail = keep;
    };
    const ih = g.left.h / 2 + Math.min(g.fx * 0.26, q.rail * 0.3), half = g.bar.w / 2, soft = Math.min(half * 0.3, q.rail * 0.4), bx = X(g.bar.x);
    beam(bx + half / 2, -ih, bx + half / 2, ih, half, soft); beam(bx + half * 1.5, -ih, bx + half * 1.5, ih, half, soft);
    const trays = [g.tray, g.cubeTray].filter(Boolean);
    for (const t of trays) { // the strip of wood between field and tray
      const right = t.x > g.cx, a = right ? g.right.x + g.right.w : t.x + t.w, b = right ? t.x : g.left.x;
      beam(X((a + b) / 2), -ih, X((a + b) / 2), ih, b - a, Math.min((b - a) * 0.4, q.rail * 0.3));
    }
    const well = (r) => { const z0 = Z(g.left.y), z1 = z0 + g.left.h, x0 = X(r.x), x1 = X(r.x + r.w); floor.weave([[plan(floor, x0, 0, z0, 0, 1, 0), plan(floor, x1, 0, z0, 0, 1, 0)], [plan(floor, x0, 0, z1, 0, 1, 0), plan(floor, x1, 0, z1, 0, 1, 0)]]); };
    [g.left, g.right, ...trays].forEach(well);
    { const t = g.tray, b = Math.max(4, g.cw * 0.14); beam(X(t.x), 0, X(t.x + t.w), 0, b, b * 0.3); } // a bridge between the two players' halves
    if (!mat.flat) for (const t of [0.13, 0.87]) { // hinges: thin plates over the seam, in the picture the 2D painter made of them
      const w = Math.min(g.bar.w * 0.56, 34) / 2, h = Math.min(g.cw * 0.86, 46) / 2, x = X(g.cx), z = Z(g.bar.y + g.left.h * t), y = R + Math.max(0.8, g.cw * 0.03), e = 0.8;
      const loop = (k, y1, nh, ny) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => plan(top, x + a * (w - k), y1, z + b * (h - k), (a * nh) / 1.42, ny, (b * nh) / 1.42)), a = loop(0, R - 1, 1, 0), b = loop(0, y - e * 0.5, 0.9, 0.5), c = loop(e, y, 0, 1);
      top.weave([a, b, c], true); top.face(c[0], c[1], c[2]); top.face(c[0], c[2], c[3]);
    }
    if (crest) { // the medallion, set into the middle of the bar
      const r = Math.min(g.bar.w * 0.42, 40) * 1.07, N = 40, y = R + Math.max(0.8, g.cw * 0.03), loop = (k, y1, nh, ny) => [...Array(N).keys()].map((i) => { const a = (i / N) * TAU, c = Math.cos(a), s = Math.sin(a); return plan(top, c * (r - k), y1, s * (r - k), c * nh, ny, s * nh); });
      const edge = [loop(0, R - g.cw * 0.14, 1, 0), loop(0, y - 0.5, 0.9, 0.5), loop(0.8, y, 0, 1)], mid = plan(top, 0, y, 0, 0, 1, 0);
      top.weave(edge, true); edge[2].forEach((a, i) => top.face(mid, a, edge[2][(i + 1) % N]));
    }
    return { top: top.done(), side: side.done(), floor: floor.done() };
  }

  // ---------------------------------------------------------------- checkers
  const TALL = 0.6;                       // thickness, for a radius of 1
  const GROOVES = { turned: [[0.71, 0.022], [0.63, 0.018], [0.2, 0.02]], metal: [[0.72, 0.022], [0.16, 0.02]], flat: [[0.7, 0.02], [0.64, 0.016]] };
  const cutOf = (set) => { const m = P.piece(set, 0); return m.flat ? 'plain' : m.cut || 'dished'; };
  // A turned disc, alike on both faces. The dish or dome follows the same cross-section the 2D painter shades.
  function checkerShape(cut, round = 44) {
    const s = new Shape(), rim = 0.13, at = [0, 0.16, 0.32, 0.48, 0.6, 0.66, 0.7, 0.74, 0.78, 0.82, 1 - rim], slope = cut === 'plain' ? null : P.profile(cut), fine = GROOVES[cut] || [];
    const lean = (r) => { if (!slope || r > 0.86) return 0; return slope[Math.round(r * 1024)] - fine.reduce((t, [c, w], k) => { const q = (r - c) / w, d = { turned: [0.5, 0.4, 0.28], metal: [0.5, 0.3], flat: [0.45, 0.35] }[cut][k]; return t + d * 2 * q * Math.exp(-q * q); }, 0); };
    const high = at.map(() => 0); // added up from the rim inwards
    for (let i = at.length - 2; i >= 0; i--) { let t = 0; const n = 12, d = (at[i + 1] - at[i]) / n; for (let k = 0; k < n; k++) t += lean(at[i] + (k + 0.5) * d) * d; high[i] = high[i + 1] - t; }
    const ring = (r, y, nr, ny, strip) => [...Array(round + 1).keys()].map((k) => {
      const a = (k / round) * TAU, c = Math.cos(a), z = Math.sin(a);
      return s.add(r * c, y, r * z, nr * c, ny, nr * z, strip === undefined ? 0.5 + r * c * 0.49 : k / round, strip === undefined ? 0.2 + (0.5 - r * z * 0.49) * 0.8 : strip);
    });
    for (const up of [1, -1]) {
      const y = (v) => (up > 0 ? TALL + v : -v), rows = at.map((r, i) => { const d = lean(r), n = Math.hypot(d, 1); return ring(r, y(high[i]), (-d / n), up / n); });
      for (const a of [0.45, 0.85]) rows.push(ring(1 - rim + Math.sin(a) * rim, y(-(1 - Math.cos(a)) * rim), Math.sin(a), up * Math.cos(a)));
      s.weave(rows);
    }
    const side = [0.85, 1.2, Math.PI / 2].map((a) => [1 - rim + Math.sin(a) * rim, (1 - Math.cos(a)) * rim, Math.sin(a), Math.cos(a)]);
    const V = (y) => 0.01 + (y / TALL) * 0.16;
    s.weave([...side.map(([r, d, nr, ny]) => ring(r, TALL - d, nr, ny, V(TALL - d))), ...side.slice().reverse().map(([r, d, nr, ny]) => ring(r, d, nr, -ny, V(d)))]);
    return s.done();
  }
  // Its skin: the face above, a strip for the edge below. Two of each share one picture.
  function checkerSkin(set, side, N = 256) {
    const m = P.piece(set, side), c = make(N, N * 1.25), x = c.getContext('2d'), C = P.colour, strip = Math.round(N * 1.25 * 0.18), y0 = c.height - strip;
    if (m.flat) {
      x.fillStyle = m.edge; x.fillRect(0, 0, N, N); x.drawImage(Art.checker(set, side, N / 2, { dpr: 2 }), 0, 0, N, N);
      x.fillStyle = m.edge; x.fillRect(0, y0, N, strip); x.fillStyle = m.flat; x.fillRect(0, y0 + strip * 0.3, N, strip * 0.4);
      return c;
    }
    const colour = P.surface(m), ring = P.rgb(m.ring), ring2 = m.ring2 && P.rgb(m.ring2), edge = P.rgb(m.edge), fine = GROOVES[m.cut] || [[0.7, 0.03]], R = N / 2, soft = 2.2 / R;
    const im = x.createImageData(N, N), d = im.data;
    for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++, k += 4) {
      const u = (i + 0.5 - R) / R / 0.98, v = (j + 0.5 - R) / R / 0.98, r = Math.hypot(u, v);
      colour(u, v);
      const a = (1 - smooth(0.022, 0.022 + soft, Math.abs(r - 0.835))) * 0.92, b = ring2 ? (1 - smooth(0.012, 0.012 + soft, Math.abs(r - 0.64))) * 0.7 : 0, e = smooth(side ? 0.965 : 0.935, 1.01, r) * 0.55;
      let g = 1 - fine.reduce((t, [c0, w]) => t + 0.34 * Math.exp(-(((r - c0) / (w * 1.3)) ** 2)), 0);
      if (m.metal) { const q = ((u * 0.604 + v * 0.797) / (r + 1e-6)) ** 2; g *= 0.74 + 0.85 * q ** 4 + 0.22 * (1 - q) ** 6; } // turned on a lathe: the light fans out from the middle
      for (let c0 = 0; c0 < 3; c0++) d[k + c0] = mix(mix(mix(C[c0] * g, ring[c0], a), ring2 ? ring2[c0] : 0, b), edge[c0], e);
      d[k + 3] = 255;
    }
    x.putImageData(im, 0, 0);
    if (m.mark) P.inlay(c, m, R, 2);
    const es = x.createImageData(N, strip), q = es.data;
    for (let j = 0, k = 0; j < strip; j++) for (let i = 0; i < N; i++, k += 4) {
      const u = Math.sin((i / N) * TAU), v = (j / strip) * 2 - 1;
      colour(u * 0.9, v * 0.3 + Math.cos((i / N) * TAU) * 0.4);
      const a = (1 - smooth(0.1, 0.16, Math.abs(v))) * 0.7, e = smooth(0.66, 1, Math.abs(v)) * (side ? 0.5 : 0.62);
      for (let c0 = 0; c0 < 3; c0++) q[k + c0] = mix(mix(C[c0], ring[c0], a), edge[c0], e) * (side ? 1 : 0.84); // a light edge must stand apart from the light top of the next checker
      q[k + 3] = 255;
    }
    x.putImageData(es, 0, y0);
    return c;
  }

  // ---------------------------------------------------------------- dice and the cube
  // A cube with rounded edges, side 1. Each face has its own cell in a 3 x 2 picture, in the order given.
  function blockShape(order, r = 0.13) {
    const s = new Shape(), h = 0.5 - r, line = [-0.5, -0.5 + r * 0.42, -0.5 + r * 0.76, -0.5 + r, 0.5 - r, 0.5 - r * 0.76, 0.5 - r * 0.42, 0.5];
    order.forEach((n, f) => {
      const right = Math.abs(n[1]) ? [1, 0, 0] : [n[2], 0, -n[0]], down = [right[1] * n[2] - right[2] * n[1], right[2] * n[0] - right[0] * n[2], right[0] * n[1] - right[1] * n[0]]; // as read from outside
      const rows = line.map((b) => line.map((a) => {
        const p = [0, 1, 2].map((i) => n[i] * 0.5 + right[i] * a + down[i] * b), c = p.map((v) => clamp(v, -h, h)), d = p.map((v, i) => v - c[i]), l = Math.hypot(...d) || 1, m = d.map((v) => v / l);
        return s.add(...c.map((v, i) => v + m[i] * r), ...m, ((f % 3) + 0.5 + a * 0.97) / 3, 1 - (Math.floor(f / 3) + 0.5 + b * 0.97) / 2);
      }));
      s.weave(rows);
    });
    return s.done();
  }
  const DICE = [1, 2, 3, 4, 5, 6].map((v) => Solid.FACES[v]);
  const CUBE = [[0, 1, 0], [0, 0, 1], [1, 0, 0], [-1, 0, 0], [0, 0, -1], [0, -1, 0]]; // 2 4 8 16 32 64
  function blank(x, m, cell, ox, oy, paint) { // one plain face in the piece's own material
    const C = P.colour, edge = P.rgb(m.edge), im = x.createImageData(cell, cell), d = im.data, colour = P.surface(m), H = cell / 2;
    for (let j = 0, k = 0; j < cell; j++) for (let i = 0; i < cell; i++, k += 4) {
      const u = (i + 0.5 - H) / H, v = (j + 0.5 - H) / H; colour(u * 0.8, v * 0.8);
      const e = smooth(0.86, 1.04, Math.pow(u ** 8 + v ** 8, 1 / 8)) * 0.3, q = paint && paint(u, v);
      for (let c = 0; c < 3; c++) d[k + c] = mix(mix(C[c], edge[c], e), q ? q.c[c] : 0, q ? q.a : 0);
      d[k + 3] = 255;
    }
    x.putImageData(im, ox, oy);
  }
  function dieSkin(set, side, cell = 128) {
    const m = P.piece(set, side), c = make(cell * 3, cell * 2), x = c.getContext('2d'), pip = P.rgb(m.pip || '#000000'), R = 0.2;
    for (let v = 1; v <= 6; v++) {
      const ox = ((v - 1) % 3) * cell, oy = v > 3 ? cell : 0, at = P.PIPS[v];
      if (m.flat) { x.fillStyle = m.edge; x.fillRect(ox, oy, cell, cell); x.drawImage(Art.die(set, side, v, cell, { dpr: 1 }), ox, oy, cell, cell); continue; }
      blank(x, m, cell, ox, oy, (a, b) => { // drilled and filled: darker round the lip, so a pip reads as a hole
        for (let i = 0; i < at.length; i += 2) { const r = Math.hypot(a - at[i], b - at[i + 1]) / R; if (r < 1.25) return { c: pip.map((z) => z * (r > 0.72 ? 0.72 : 1)), a: 1 - smooth(1 - 2.6 / (cell * R), 1 + 2.6 / (cell * R), r) }; }
        return null;
      });
    }
    return c;
  }
  function cubeSkin(values, top, cell = 128) { // the face that counts in full ink, the others worn: two numbers can be seen at once
    const c = make(cell * 3, cell * 2), x = c.getContext('2d'), m = P.piece('ivory', 0);
    values.forEach((v, f) => {
      const ox = (f % 3) * cell, oy = f > 2 ? cell : 0, t = String(v), fs = cell * [0.8, 0.68, 0.48, 0.38][Math.min(t.length, 4) - 1];
      blank(x, m, cell, ox, oy);
      x.font = `700 ${fs}px ${P.NUMERAL}`; x.textAlign = 'center'; x.textBaseline = 'alphabetic';
      const q = x.measureText(t), px = ox + cell / 2 + ((q.actualBoundingBoxLeft || 0) - (q.actualBoundingBoxRight || 0)) / 2, py = oy + cell / 2 + ((q.actualBoundingBoxAscent || fs * 0.68) - (q.actualBoundingBoxDescent || 0)) / 2;
      x.globalAlpha = f === top ? 1 : 0.24; x.fillStyle = 'rgba(30,10,0,.35)'; x.fillText(t, px - 1, py - 1.2); x.fillStyle = '#5a1015'; x.fillText(t, px, py); x.globalAlpha = 1;
    });
    return c;
  }

  // ---------------------------------------------------------------- marks and light
  // Four kinds of mark on one picture: a dot to go to, a ring that may move, a bold ring, a dashed ring.
  const MARKS = ['dot', 'ring', 'bold', 'dash'];
  function markSkin(N = 128) {
    const c = make(N * 4, N), x = c.getContext('2d');
    MARKS.forEach((k, i) => {
      const o = (i + 0.5) * N, h = N / 2, R = h / 1.3; // R is the checker's own radius
      x.save(); x.beginPath(); x.rect(i * N, 0, N, N); x.clip();
      const ring = (r, w, a) => { x.beginPath(); x.arc(o, h, r, 0, TAU); x.lineWidth = w; x.strokeStyle = `rgba(255,255,255,${a})`; x.stroke(); };
      const halo = (r0, r1, r2, a) => { const g = x.createRadialGradient(o, h, r0, o, h, r2); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop((r1 - r0) / (r2 - r0), `rgba(255,255,255,${a})`); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(i * N, 0, N, N); };
      if (k === 'dot') { const g = x.createRadialGradient(o, h, 0, o, h, R * 0.86); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.5, 'rgba(255,255,255,1)'); g.addColorStop(0.58, 'rgba(255,255,255,.42)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(i * N, 0, N, N); }
      if (k === 'ring') { halo(R * 0.84, R * 1.01, R * 1.26, 0.55); ring(R * 1.0, R * 0.13, 1); }
      if (k === 'bold') { halo(R * 0.74, R * 1.02, R * 1.3, 0.8); ring(R * 1.0, R * 0.22, 1); }
      if (k === 'dash') { x.setLineDash([R * 0.3, R * 0.226]); ring(R * 0.76, R * 0.1, 0.95); }
      x.restore();
    });
    return c;
  }
  // A dark breath under the case, where it meets the table.
  function underSkin(ratio, N = 128) {
    const c = make(N, N), x = c.getContext('2d'); x.filter = 'none';
    const im = x.createImageData(N, N), d = im.data, pad = 0.2;
    for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++, k += 4) {
      const u = Math.max(0, Math.abs((i + 0.5) / N - 0.5) * 2 - (1 - pad)) / pad, v = Math.max(0, Math.abs((j + 0.5) / N - 0.5) * 2 - (1 - pad * ratio)) / (pad * ratio), r = Math.min(1, Math.hypot(u, v));
      d[k + 3] = 255 * 0.62 * Math.pow(1 - r, 2.2);
    }
    x.putImageData(im, 0, 0);
    return c;
  }
  // The room as the polished surfaces see it: a dim studio with a large soft window to the upper left,
  // a smaller one to the right, and the table's own colour coming back from below.
  function room(renderer, table) {
    const s = new T.Scene(), dark = new T.Color(table), made = [];
    const dome = make(4, 64), x = dome.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 64), b = dark.clone().multiplyScalar(0.8);
    g.addColorStop(0, '#8b8680'); g.addColorStop(0.3, '#77726e'); g.addColorStop(0.5, '#4b4746'); g.addColorStop(0.56, `#${b.getHexString()}`); g.addColorStop(1, `#${b.getHexString()}`);
    x.fillStyle = g; x.fillRect(0, 0, 4, 64);
    const shell = new Shape(), rows = [];
    for (let j = 0; j <= 12; j++) { const a = (j / 12) * Math.PI; rows.push([...Array(17).keys()].map((i) => { const q = (i / 16) * TAU, px = Math.sin(a) * Math.cos(q), pz = Math.sin(a) * Math.sin(q), py = Math.cos(a); return shell.add(px * 20, py * 20, pz * 20, -px, -py, -pz, 0.5, 1 - j / 12); })); }
    shell.weave(rows);
    const t = skin(dome), put = (geo, mat) => { const m = new T.Mesh(geo, mat); made.push(geo, mat); s.add(m); return m; };
    put(shell.done(), new T.MeshBasicMaterial({ map: t }));
    const lamp = (x0, y0, z0, w, h, k, tint) => { const m = put(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(tint).multiplyScalar(k), side: T.DoubleSide })); m.position.set(x0, y0, z0); m.lookAt(0, 0, 0); };
    lamp(-9, 11, -3, 9, 7, 9, '#fff3e0'); lamp(12, 7, -5, 3, 9, 4, '#dfeaff'); lamp(2, 8, 13, 14, 4, 2.2, '#fff6ea');
    const gen = new T.PMREMGenerator(renderer), out = gen.fromScene(s, 0.035, 0.1, 100);
    gen.dispose(); t.dispose(); made.forEach((m) => m.dispose());
    return out;
  }

  BG.Craft3D = { skin, plan, caseShapes, checkerShape, checkerSkin, cutOf, blockShape, DICE, CUBE, dieSkin, cubeSkin, MARKS, markSkin, underSkin, room, TALL };
})(self);
