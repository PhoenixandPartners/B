// Artwork: boards, checkers, dice, the doubling cube and the table, all painted in code.
// One soft light, high and to the upper left. Materials are seeded textures, made once
// and shared, so nothing changes between redraws.
(function (root) {
  const TAU = Math.PI * 2;
  const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
  const rgb = (c) => (typeof c === 'string' ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) : c);
  const css = (c, a = 1) => { c = rgb(c); return `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`; };
  const blend = (a, b, t) => { a = rgb(a); b = rgb(b); return a.map((v, i) => mix(v, b[i], t)); };
  const lum = (c) => {
    const [r, g, b] = rgb(c).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const make = (w, h) => {
    w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
    if (typeof document === 'undefined') return new OffscreenCanvas(w, h); // in js/paint-worker.js
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  };
  function rng(seed) {
    let a = (seed * 2654435761) >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const store = new Map();
  const once = (key, fn) => { if (!store.has(key)) store.set(key, fn()); return store.get(key); };

  // ---------------------------------------------------------------- noise and textures
  // Seamless layered noise, roughly -1..1. px and py are how many bumps fit across; unequal values stretch it.
  function noise(W, H, px, py, oct, seed, gain = 0.5) {
    const out = new Float32Array(W * H);
    const weights = (f) => { const g = 1 - f, a = (g * g * g) / 6, d = (f * f * f) / 6, b = (3 * f * f * f - 6 * f * f + 4) / 6; return [a, b, 1 - a - b - d, d]; };
    let amp = 1;
    for (let o = 0; o < oct; o++, amp *= gain) {
      const nx = Math.min(px << o, W), ny = Math.min(py << o, H), r = rng(seed * 131 + o * 17 + 1);
      const lat = new Float32Array(nx * ny).map(() => r() * 2 - 1), tmp = new Float32Array(W * ny);
      for (let x = 0; x < W; x++) {
        const t = (x * nx) / W, i = t | 0, [w0, w1, w2, w3] = weights(t - i), a = (i + nx - 1) % nx, c = (i + 1) % nx, d = (i + 2) % nx;
        for (let y = 0, k = 0; y < ny; y++, k += nx) tmp[y * W + x] = lat[k + a] * w0 + lat[k + i] * w1 + lat[k + c] * w2 + lat[k + d] * w3;
      }
      for (let y = 0; y < H; y++) {
        const t = (y * ny) / H, i = t | 0, [w0, w1, w2, w3] = weights(t - i).map((v) => v * amp);
        const a = ((i + ny - 1) % ny) * W, b = i * W, c = ((i + 1) % ny) * W, d = ((i + 2) % ny) * W, e = y * W;
        for (let x = 0; x < W; x++) out[e + x] += tmp[a + x] * w0 + tmp[b + x] * w1 + tmp[c + x] * w2 + tmp[d + x] * w3;
      }
    }
    let s = 0, n = 0;
    for (let i = 0; i < out.length; i += 7, n++) s += out[i] * out[i];
    const k = 0.4 / Math.sqrt(s / n);
    for (let i = 0; i < out.length; i++) out[i] *= k;
    return out;
  }
  function ramp(stops) {                  // [[t, colour], ...] -> 1024-step table
    const t = new Float32Array(1024 * 3);
    for (let i = 0, k = 0; i < 1024; i++) {
      const v = i / 1023;
      while (k < stops.length - 2 && v > stops[k + 1][0]) k++;
      t.set(blend(stops[k][1], stops[k + 1][1], clamp((v - stops[k][0]) / (stops[k + 1][0] - stops[k][0]))), i * 3);
    }
    return t;
  }
  const even = (...c) => c.map((v, i) => [i / (c.length - 1), v]);
  // A canvas from a function giving 0..1 per texel, coloured through a ramp, with a breath of dither against banding.
  function paint(W, H, stops, fn) {
    const c = make(W, H), g = c.getContext('2d'), im = g.createImageData(W, H), d = im.data, lut = ramp(stops), r = rng(W + H);
    const dith = new Float32Array(997).map(() => (r() - 0.5) * 2.2);
    for (let y = 0, i = 0, k = 0; y < H; y++) for (let x = 0; x < W; x++, i++, k += 4) {
      const t = fn(x, y, i), j = ((t <= 0 ? 0 : t >= 1 ? 1023 : t * 1023) | 0) * 3, q = dith[(i * 7) % 997];
      d[k] = lut[j] + q; d[k + 1] = lut[j + 1] + q; d[k + 2] = lut[j + 2] + q; d[k + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    return c;
  }

  // Wood, grain along x. One texel is half a CSS pixel across the grain and two along it.
  const GX = 2, GY = 0.5;
  function wood(o) {
    const W = o.W || 700, H = o.H || 512, s = o.seed;
    const wave = noise(W, H, 2, 3, 3, s, 0.42), fibre = once('fibre' + W + H, () => noise(W, H, 6, H >> 2, 2, 5, 0.8));
    const fig = once('fig' + W + H, () => noise(W, H, 10, 3, 3, 6));
    const c = o.centre * H, tex = paint(W, H, o.stops, (x, y, i) => {
      const v = y - c + wave[i] * o.wave, z = (x / W - 0.5) * o.taper;
      const p = Math.sqrt(v * v + z * z + 60) * o.rings + fibre[i] * 0.1 + fig[i] * 0.12;
      const f = p - Math.floor(p), ring = f < 0.8 ? Math.pow(f / 0.8, 2.4) : 1 - smooth(0.8, 1, f);
      return o.mid - ring * o.figure + fibre[i] * o.fibre + fig[i] * o.cloud + wave[i] * 0.05;
    });
    const g = tex.getContext('2d'), r = rng(s + 40);
    for (let pass = 0; pass < 3; pass++) {  // pores: short dark dashes lying with the grain
      g.beginPath();
      for (let n = 0; n < o.pores / 3; n++) {
        const x = r() * W, y = r() * H, l = 2 + r() * r() * o.poreLen;
        g.moveTo(x, y); g.lineTo(x + l, y + wave[(y | 0) * W + (x | 0)] * 0.6);
      }
      g.strokeStyle = css(o.pore, 0.16 + pass * 0.14); g.lineWidth = 0.7 + pass * 0.25; g.stroke();
    }
    return tex;
  }
  const WOODS = {
    walnut: { seed: 3, centre: 0.62, wave: 30, taper: 150, rings: 0.052, mid: 0.72, figure: 0.36, fibre: 0.13, cloud: 0.16, pores: 5200, poreLen: 12, pore: '#1c0d05', stops: even('#1d0e07', '#371d0f', '#523018', '#6e4524', '#8c5f34') },
    mahogany: { seed: 8, centre: 0.3, wave: 20, taper: 90, rings: 0.036, mid: 0.66, figure: 0.2, fibre: 0.15, cloud: 0.26, pores: 6200, poreLen: 9, pore: '#2a0905', stops: even('#30100a', '#541c10', '#762d18', '#964425', '#b8613a') },
    oak: { seed: 12, centre: 0.45, wave: 26, taper: 190, rings: 0.07, mid: 0.74, figure: 0.38, fibre: 0.14, cloud: 0.12, pores: 6400, poreLen: 11, pore: '#8d6d48', stops: even('#a98b63', '#c5a980', '#d8c19b', '#e6d5b6', '#f1e6cf') },
    burr: { seed: 21, centre: 0.5, wave: 44, taper: 240, rings: 0.042, mid: 0.66, figure: 0.4, fibre: 0.11, cloud: 0.18, pores: 4200, poreLen: 10, pore: '#0c0502', stops: even('#120805', '#211109', '#331c0f', '#4a2a16', '#643e22') },
    box: { seed: 31, W: 256, H: 256, centre: 0.7, wave: 14, taper: 60, rings: 0.05, mid: 0.72, figure: 0.3, fibre: 0.12, cloud: 0.12, pores: 300, poreLen: 5, pore: '#a9803f', stops: even('#b98d4c', '#d3ab66', '#e4c383', '#eed39b', '#f6e3b6') },
    rose: { seed: 37, W: 256, H: 256, centre: 0.4, wave: 18, taper: 70, rings: 0.06, mid: 0.62, figure: 0.5, fibre: 0.12, cloud: 0.12, pores: 700, poreLen: 6, pore: '#120303', stops: even('#120403', '#260b08', '#3b130d', '#521f14', '#692e1e') },
  };
  const S = 512;                          // side of the shared square tiles; one texel is half a CSS pixel
  const mottle = () => once('mottle', () => noise(256, 256, 3, 3, 5, 90, 0.55));

  // Surface relief shared by every leather, cloth and stone, as brightness offsets around zero.
  const RELIEF = {
    leather() {                           // pebbled cells with creases between them, lit from the upper left
      const n = 96, k = n / S, r = rng(77), jx = new Float32Array(n * n).map(() => r()), jy = new Float32Array(n * n).map(() => r());
      const h = new Float32Array(S * S), bend = noise(S, S, 8, 8, 3, 78), soft = noise(S, S, 40, 40, 2, 79);
      for (let y = 0, i = 0; y < S; y++) for (let x = 0; x < S; x++, i++) {
        const u = x * k + bend[i] * 0.5 + 2, v = y * k + soft[i] * 0.35 + 2, cx = Math.floor(u), cy = Math.floor(v);
        let a = 9, b = 9;
        for (let q = -1; q < 2; q++) for (let p = -1; p < 2; p++) {
          const m = ((cy + q) % n) * n + ((cx + p) % n), dx = cx + p + jx[m] - u, dy = cy + q + jy[m] - v, d = dx * dx + dy * dy;
          if (d < a) { b = a; a = d; } else if (d < b) b = d;
        }
        const e = Math.sqrt(b) - Math.sqrt(a);
        h[i] = Math.sqrt(e > 0.5 ? 0.5 : e) * 0.8 + soft[i] * 0.16;
      }
      const out = new Float32Array(S * S), M = S - 1;
      for (let y = 0, i = 0; y < S; y++) for (let x = 0; x < S; x++, i++) {
        const dn = h[((y + 1) & M) * S + ((x + 1) & M)], up = h[((y - 1) & M) * S + ((x - 1) & M)];
        out[i] = (dn - up) * 0.5 + (h[i] - 0.42) * 0.3 + bend[i] * 0.05;
      }
      return out;
    },
    baize() {                             // napped wool: short fibres lying both ways under a fine fuzz
      const a = noise(S, S, 70, 256, 1, 61), b = noise(S, S, 256, 70, 1, 62), c = noise(S, S, 20, 20, 3, 63), r = rng(64);
      return a.map((v, i) => v * 0.17 + b[i] * 0.17 + c[i] * 0.05 + (r() - 0.5) * 0.62);
    },
    linen() {                             // plain weave: rounded threads over and under, each uneven along its length
      const n = 96, k = n / S, a = noise(S, S, 6, n, 3, 65, 0.6), b = noise(S, S, n, 6, 3, 66, 0.6), r = rng(70), out = new Float32Array(S * S);
      const ta = new Float32Array(n).map(() => r() - 0.5), tb = new Float32Array(n).map(() => r() - 0.5);
      for (let y = 0, i = 0; y < S; y++) for (let x = 0; x < S; x++, i++) {
        const u = x * k, v = y * k, cx = u | 0, cy = v | 0, bump = Math.sin((u - cx) * Math.PI) * Math.sin((v - cy) * Math.PI), warp = (cx + cy) & 1;
        out[i] = (bump - 0.45) * 0.34 + (warp ? b[i] * 0.2 + tb[cx] * 0.14 : a[i] * 0.2 + ta[cy] * 0.14) + (a[i] + b[i]) * 0.09 + (r() - 0.5) * 0.2;
      }
      return out;
    },
    brushed() {
      const a = noise(S, S, 3, 256, 1, 71), b = noise(S, S, 2, 64, 2, 72), r = rng(73);
      return a.map((v, i) => v * 0.5 + b[i] * 0.3 + (r() - 0.5) * 0.1);
    },
  };
  const dyed = (kind, colour, depth) => once(`${kind}|${colour}|${depth}`, () => {
    const f = once('relief-' + kind, RELIEF[kind]);
    return paint(S, S, [[0, rgb(colour).map((v, i) => v * [0.44, 0.38, 0.34][i])], [0.5, colour], [1, blend(colour, '#fffaee', 0.42)]], (x, y, i) => 0.5 + f[i] * depth);
  });
  // Marble: veins follow warped parallel bedding planes, so they run and fork like real ones instead of closing into loops.
  // Each family is [waves across, waves down, bend, line width, line strength, smoke strength, smoke reach].
  function marble(o) {
    const { W, H } = o, warp = noise(W, H, 3, 2, 6, o.seed, 0.5), haze = noise(W, H, 2, 2, 5, o.seed + 1, 0.55), gate = noise(W, H, 4, 3, 3, o.seed + 2);
    const N = W * H, sum = new Float32Array(N);
    o.veins.forEach(([p, q, bend, wide, strong, smoke, reach], f) => {
      const ax = p / W, ay = q / H, sg = f % 2 ? -1 : 1, ph = new Float32Array(N);
      for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) ph[i] = x * ax + y * ay + (warp[i] * sg + haze[i] * 0.6) * bend;
      for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
        const t = ph[i] - Math.floor(ph[i]) - 0.5, r = x < W - 1 ? ph[i + 1] - ph[i] : ph[i] - ph[i - 1], d = y < H - 1 ? ph[i + W] - ph[i] : ph[i] - ph[i - W];
        const g = Math.sqrt(r * r + d * d) + 0.0006, dist = t / g, here = clamp(0.5 + sg * gate[i] * 1.1 + haze[i] * 0.5), far = dist < 0 ? -dist * 2.6 : dist;
        if (here <= 0) continue;
        const w = wide * (0.35 + here), line = Math.abs(dist) < w ? 1 - Math.abs(dist) / w : 0;
        sum[i] += (line * strong + smoke * Math.exp(-far / reach)) * here * here;
      }
    });
    return paint(W, H, o.stops, (x, y, i) => o.base + haze[i] * o.cloud + warp[i] * o.cloud * 0.6 - sum[i]);
  }
  function flecks(c, seed, n, colour, alpha) {
    const g = c.getContext('2d'), r = rng(seed);
    for (let i = 0; i < n; i++) { const x = r() * c.width, y = r() * c.height, q = 0.35 + r() * r() * 1.1; g.globalAlpha = alpha * (0.3 + r() * 0.7); g.fillStyle = colour; g.fillRect(x, y, q * 1.3, q); }
    g.globalAlpha = 1;
    return c;
  }
  const STONES = {
    carrara: () => marble({ W: 840, H: 600, seed: 208, base: 0.84, cloud: 0.09, veins: [[4, -2, 0.62, 2.6, 0.3, 0.42, 26], [7, -5, 0.5, 1.4, 0.26, 0.14, 12], [3, 4, 0.7, 1.2, 0.2, 0.08, 14]], stops: even('#4d555e', '#878e95', '#bfc3c6', '#e3e3e1', '#f7f5f1') }),
    marquina: () => marble({ W: S, H: S, seed: 301, base: 0.1, cloud: 0.05, veins: [[3, 2, 0.6, 2.4, -0.95, -0.12, 9], [2, -4, 0.55, 1.3, -0.6, -0.06, 7], [6, 3, 0.5, 0.9, -0.4, 0, 5]], stops: even('#09090b', '#1c1c20', '#4a494b', '#a5a09a', '#f0eadf') }),
    onyx: () => {                         // honey onyx: translucent bands across the stone, a few chalky white
      const a = noise(S, S, 3, 2, 5, 311), b = noise(S, S, 5, 5, 4, 312), r = rng(313), n = 23, tone = new Float32Array(n).map(() => r());
      return paint(S, S, even('#7a3b0a', '#ad681a', '#cd8d33', '#e9c47c', '#f9ebc9'), (x, y, i) => {
        const p = (x / S) * n + a[i] * 3.4 + 2 * n, k = Math.floor(p), f = p - k, t = mix(tone[k % n], tone[(k + 1) % n], smooth(0.1, 0.9, f));
        return 0.28 + t * 0.44 + b[i] * 0.2 + Math.pow(Math.max(0, 1 - Math.abs(f - 0.5) * 9), 2) * (tone[(k + 5) % n] > 0.55 ? 0.3 : -0.12);
      });
    },
    turquoise: () => marble({ W: S, H: S, seed: 324, base: 0.58, cloud: 0.13, veins: [[3, 5, 0.8, 1.6, 0.34, 0.1, 9], [6, -4, 0.7, 1.1, 0.3, 0.04, 7], [9, 5, 0.6, 0.8, 0.2, 0, 5]], stops: even('#4a3a22', '#1c6c6e', '#1f9294', '#38b0ad', '#80d3c8') }),
    lapis: () => {                        // deep blue with pale wisps and flecks of pyrite
      const c = marble({ W: S, H: S, seed: 341, base: 0.42, cloud: 0.2, veins: [[4, 3, 0.9, 1.1, -0.26, -0.1, 12], [2, -5, 0.8, 0.9, -0.16, 0, 6]], stops: even('#0a1547', '#132a7a', '#1f419f', '#4a72c4', '#b9c8ea') });
      return flecks(c, 341, 700, '#f0cb62', 1);
    },
    goldleaf: () => {                     // laid in small squares, so faint laps and creases show
      const a = noise(S, S, 5, 5, 5, 351, 0.6), b = noise(S, S, 12, 12, 3, 352), r = rng(353), n = 4, tone = new Float32Array(n * n).map(() => r() - 0.5), q = S / n;
      return paint(S, S, even('#7d5212', '#b27c22', '#d3a03a', '#e9c365', '#f9e5a6'), (x, y, i) => {
        const u = x + b[i] * 3, v = y + a[i] * 4, cx = ((u / q + n) | 0) % n, cy = ((v / q + n) | 0) % n, lap = Math.min(((u % q) + q) % q, ((v % q) + q) % q);
        return 0.5 + a[i] * 0.13 + tone[cy * n + cx] * 0.12 + (lap < 4 ? 0.12 * (1 - lap / 4) : 0) + b[i] * 0.07;
      });
    },
    lacquer: () => {                      // midnight urushi: near black, deep blue, dusted with gold
      const a = noise(S, S, 3, 3, 4, 361);
      return flecks(paint(S, S, even('#04081a', '#080e28', '#0d1636', '#142046'), (x, y, i) => 0.45 + a[i] * 0.4), 362, 1700, '#e2b24c', 0.55);
    },
    saffron: () => {
      const a = noise(S, S, 3, 60, 3, 331, 0.7), b = noise(S, S, 5, 5, 4, 332);
      return paint(S, S, even('#8e4a0a', '#c57a14', '#df9a26', '#eeb748', '#f8d488'), (x, y, i) => 0.52 + a[i] * 0.2 + b[i] * 0.16);
    },
  };
  // {tex, sx, sy}: a texture and the CSS size of one texel.
  function material(m) {
    if (m.kind === 'flat') return { flat: m.colour };
    if (WOODS[m.kind]) return { tex: once('wood-' + m.kind, () => wood(WOODS[m.kind])), sx: GX, sy: GY, wood: true };
    if (STONES[m.kind]) { const k = m.kind === 'carrara' ? 1.35 : 0.62; return { tex: once(m.kind, STONES[m.kind]), sx: k, sy: k, slab: m.kind === 'carrara', leaf: m.kind === 'goldleaf' }; }
    return { tex: dyed(m.kind, m.colour, m.depth), sx: m.kind === 'brushed' ? 2 : 0.5, sy: 0.5 };
  }
  // Fills the current path. (x, y) pins the texture; down turns the grain to run vertically; ox, oy pick another part of the tile.
  function fill(g, mat, x, y, down, ox = 0, oy = 0) {
    if (mat.flat) { g.fillStyle = mat.flat; g.fill(); return; }
    g.save();
    g.translate(x, y);
    if (down) g.transform(0, 1, 1, 0, 0, 0);
    g.scale(mat.sx, mat.sy); g.translate(-ox, -oy);
    g.fillStyle = g.createPattern(mat.tex, 'repeat');
    g.fill();
    g.restore();
  }

  // ---------------------------------------------------------------- boards
  const BOARDS = [
    { key: 'walnut', name: 'Walnut', blurb: 'Saddle leather in a walnut case', set: 'pearl',
      ui: { table: '#0f3d3a', table2: '#072422', panel: '#0c302e', panel2: '#16504b', ink: '#f4ecdc', dim: '#b2ccc3', line: '#2a625b', accent: '#f0a35c', accentInk: '#2c1405', glow: '#1fadff' },
      cloth: 'felt',
      frame: { mat: { kind: 'walnut' }, hi: '#ffdfb0', lo: '#140702', gloss: 0.5 }, ink: '#f1ddb4', metal: '#d9b266',
      field: { kind: 'leather', colour: '#b98146', depth: 0.5 }, stitch: '#efd9ae',
      points: [{ kind: 'leather', colour: '#5f2f1a', depth: 0.5 }, { kind: 'leather', colour: '#d6b780', depth: 0.42 }],
      shape: { base: 0.84, tip: 0.05, raise: true, stitch: ['#a9764a', '#a47f4c'] } },
    { key: 'emerald', name: 'Emerald', blurb: 'Card-room baize and polished mahogany', set: 'ivory',
      ui: { table: '#4f1026', table2: '#2c0614', panel: '#3e0b1d', panel2: '#651a35', ink: '#fbeee6', dim: '#d9a9b2', line: '#7d2c46', accent: '#46c285', accentInk: '#03251a', glow: '#29a9ff' },
      cloth: 'velvet',
      frame: { mat: { kind: 'mahogany' }, hi: '#ffc9a0', lo: '#160402', gloss: 0.62 }, ink: '#f3dcae', metal: '#e0b765',
      field: { kind: 'baize', colour: '#1c6a47', depth: 0.34 },
      points: [{ kind: 'baize', colour: '#741f27', depth: 0.26 }, { kind: 'baize', colour: '#d8c490', depth: 0.12 }],
      shape: { base: 0.88, tip: 0.02 }, edge: { colour: '#d9b46a', w: 1 } },
    { key: 'navy', name: 'Riviera', blurb: 'Bleached oak and navy linen, a summer on the coast', set: 'cherry',
      ui: { table: '#08577b', table2: '#053a55', panel: '#083f5a', panel2: '#0d5a7d', ink: '#f3fafc', dim: '#cbe6f0', line: '#1f7ba1', accent: '#ff8a6b', accentInk: '#3a0d04', glow: '#f4ff2e' },
      cloth: 'linen',
      frame: { mat: { kind: 'oak' }, hi: '#fffdf2', lo: '#5b4426', gloss: 0.35 }, ink: '#4a3216', metal: '#d8dde0',
      field: { kind: 'linen', colour: '#1c3560', depth: 0.3 },
      points: [{ kind: 'linen', colour: '#dd6a52', depth: 0.26 }, { kind: 'linen', colour: '#d6b985', depth: 0.24 }],
      shape: { base: 0.8, tip: 0.17, dot: 0.15 }, edge: { colour: '#f3ead6', w: 0.8 } },
    { key: 'noir', name: 'Noir', blurb: 'Black leather, grey thread, gunmetal', set: 'brass',
      ui: { table: '#3f1b50', table2: '#1b0a27', panel: '#2b1239', panel2: '#512768', ink: '#f8effa', dim: '#cdb0d6', line: '#653a7c', accent: '#f3b9a4', accentInk: '#361309', glow: '#86f7ff' },
      cloth: 'velvet',
      frame: { mat: { kind: 'brushed', colour: '#565b63', depth: 0.34 }, hi: '#eef4ff', lo: '#04050a', gloss: 0.8 }, ink: '#eef0f3', metal: '#aab0b8',
      field: { kind: 'leather', colour: '#1e1e23', depth: 0.42 }, stitch: '#8c9099',
      points: [{ kind: 'leather', colour: '#666973', depth: 0.42 }, { kind: 'leather', colour: '#aca093', depth: 0.4 }],
      shape: { base: 0.82, tip: 0.05, raise: true, stitch: ['#a3a7b0', '#6f675d'] } },
    { key: 'tabriz', name: 'Tabriz', blurb: 'Persian khatam: stars of brass, bone and ebony', set: 'cherry',
      ui: { table: '#1d3491', table2: '#0e1a55', panel: '#142368', panel2: '#2542a8', ink: '#f7f1e1', dim: '#c0cbf0', line: '#3a57bd', accent: '#f5b83d', accentInk: '#2b1702', glow: '#a6fbff' },
      cloth: 'girih',
      frame: { mat: { kind: 'burr' }, hi: '#f2c98c', lo: '#0a0402', gloss: 0.55, khatam: true }, ink: '#f6dfa6', metal: '#dcae57',
      field: { kind: 'burr' }, points: [{ kind: 'turquoise' }, { kind: 'saffron' }],
      shape: { base: 0.86, tip: 0.02, ogee: true, star: 0.17 }, edge: { colour: '#ecd49c', w: 0.9 } },
    { key: 'carrara', name: 'Carrara', blurb: 'White marble, black marble, honey onyx, brass', set: 'brass',
      ui: { table: '#7b2f4b', table2: '#4b1529', panel: '#551a31', panel2: '#8a3a57', ink: '#fff4f1', dim: '#f5d6de', line: '#a04f6c', accent: '#f2c879', accentInk: '#33200a', glow: '#1a9dff' },
      cloth: 'velvet',
      frame: { mat: { kind: 'marquina' }, hi: '#dfe3ea', lo: '#000000', gloss: 0.6, inlay: '#cfa04f' }, ink: '#f4dba4', metal: '#cfa04f',
      field: { kind: 'carrara' }, points: [{ kind: 'marquina' }, { kind: 'onyx' }],
      shape: { base: 0.84, tip: 0.02 }, edge: { colour: '#c1914a', w: 1.3, metal: true } },
    { key: 'clear', name: 'High contrast', blurb: 'Flat, calm and easy to read', set: 'contrast', flat: true,
      ui: { table: '#12304f', table2: '#12304f', panel: '#0c2239', panel2: '#1d4469', ink: '#ffffff', dim: '#c4d6e8', line: '#4f7396', accent: '#ffd23f', accentInk: '#141000', glow: '#ff6ee8' },
      frame: { mat: { kind: 'flat', colour: '#0a1b2c' }, hi: '#ffffff', lo: '#000000', gloss: 0 }, ink: '#ffffff', metal: '#9fb4c8',
      field: { kind: 'flat', colour: '#6d8299' },
      points: [{ kind: 'flat', colour: '#1d4270' }, { kind: 'flat', colour: '#ecb23c' }],
      shape: { base: 0.92, tip: 0.02 }, edge: { colour: '#0a1b2c', w: 1 } },
    { key: 'master', name: "The Master's table", blurb: 'Midnight lacquer, gold leaf and lapis lazuli', set: 'cherry', prize: 'caspian',
      ui: { table: '#0a5240', table2: '#04261f', panel: '#073629', panel2: '#0f6850', ink: '#fbf3dc', dim: '#c4e6d7', line: '#1f7d62', accent: '#f3c85b', accentInk: '#2b1c02', glow: '#74fbff' },
      cloth: 'malachite',
      frame: { mat: { kind: 'lacquer' }, hi: '#9fb4ff', lo: '#000005', gloss: 0.62, inlay: '#dcb04c', crest: 'lion' }, ink: '#f6dc98', metal: '#dcae4c',
      field: { kind: 'lacquer' }, points: [{ kind: 'lapis' }, { kind: 'goldleaf' }],
      shape: { base: 0.84, tip: 0.02, ogee: true, dot: 0.13 }, edge: { colour: '#e2b955', w: 1.1, metal: true } },
  ];
  const board = (key) => BOARDS.find((b) => b.key === key) || BOARDS[0];

  // ---------------------------------------------------------------- drawing helpers
  function rr(g, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    g.beginPath(); g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }
  const quad = (g, ...p) => { g.beginPath(); for (let i = 0; i < p.length; i += 2) g[i ? 'lineTo' : 'moveTo'](p[i], p[i + 1]); g.closePath(); };
  const line = (g, x0, y0, x1, y1, style, w) => { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.strokeStyle = style; g.lineWidth = w; g.stroke(); };
  function fade(g, x0, y0, x1, y1, colour, a, rect, curve = 2) {   // a soft edge from alpha a to nothing
    const gr = g.createLinearGradient(x0, y0, x1, y1);
    for (let i = 0; i <= 8; i++) gr.addColorStop(i / 8, css(colour, a * Math.pow(1 - i / 8, curve)));
    g.fillStyle = gr; g.fillRect(...rect);
  }
  // A point's outline: base on the rail at p.y, tip ph away.
  function pointPath(g, geo, p, shape) {
    const dir = p.top ? 1 : -1, half = (geo.cw * shape.base) / 2, X = p.x, Y = (t) => p.y + dir * t;
    const len = geo.ph - geo.cw * ((shape.star || 0) * 2.15 + (shape.dot || 0) * 2.1);
    g.beginPath();
    g.moveTo(X - half, Y(-2)); g.lineTo(X - half, Y(0));
    if (shape.ogee) {
      const n = half * 0.2;
      g.bezierCurveTo(X - half, Y(len * 0.28), X - half * 0.62, Y(len * 0.42), X - n * 1.35, Y(len * 0.8));
      g.quadraticCurveTo(X - n * 0.7, Y(len * 0.93), X, Y(len));
      g.quadraticCurveTo(X + n * 0.7, Y(len * 0.93), X + n * 1.35, Y(len * 0.8));
      g.bezierCurveTo(X + half * 0.62, Y(len * 0.42), X + half, Y(len * 0.28), X + half, Y(0));
    } else {                              // straight sides running into a round nose
      const r = Math.max(0.5, geo.cw * shape.tip), cy = len - r, th = Math.atan2(half, cy) - Math.asin(Math.min(1, r / Math.hypot(half, cy)));
      g.lineTo(X - r * Math.cos(th), Y(cy + r * Math.sin(th)));
      if (dir > 0) g.arc(X, Y(cy), r, Math.PI - th, th, true); else g.arc(X, Y(cy), r, th - Math.PI, -th, false);
      g.lineTo(X + half, Y(0));
    }
    g.lineTo(X + half, Y(-2)); g.closePath();
  }
  function starPath(g, x, y, r, n, k) {
    g.beginPath();
    for (let i = 0; i < n * 2; i++) { const a = (i * Math.PI) / n - Math.PI / 2, q = i % 2 ? r * k : r; g[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * q, y + Math.sin(a) * q); }
    g.closePath();
  }
  // Sewing: a puckered groove, then threads catching the light. One stitch is drawn once and repeated along each run.
  const stitch = (colour, k, res) => sprite(`stitch|${colour}|${k.toFixed(2)}|${res.toFixed(2)}`, () => {
    const c = make(5.3 * k * res, 5 * k * res), g = c.getContext('2d'), bar = (y, x0, x1, w, style) => line(g, x0, y, x1, y, style, w);
    g.scale(c.width / 5.3, c.height / 5);
    bar(2.5, 0, 5.3, 3, 'rgba(0,0,0,.08)'); bar(2.5, 0, 5.3, 1.9, 'rgba(0,0,0,.14)');
    bar(3.05, 1.1, 4.7, 1.15, 'rgba(0,0,0,.5)'); bar(2.5, 0.8, 4.4, 1.05, css(colour)); bar(2.2, 0.8, 4.4, 0.4, 'rgba(255,255,255,.35)');
    return c;
  });
  function sew(g, runs, colour, k, res, alpha) {
    const tile = stitch(colour, k, res), sx = (5.3 * k) / tile.width, sy = (5 * k) / tile.height;
    g.save(); g.globalAlpha = alpha; g.fillStyle = g.createPattern(tile, 'repeat-x');
    for (const [x0, y0, x1, y1] of runs) {
      g.save(); g.translate(x0, y0); g.rotate(Math.atan2(y1 - y0, x1 - x0)); g.scale(sx, sy); g.translate(0, -tile.height / 2);
      g.fillRect(0, 0, Math.hypot(x1 - x0, y1 - y0) / sx, tile.height); g.restore();
    }
    g.restore();
  }

  // Khatam: a mosaic of small triangles whose cells form six-pointed stars. t is the side of one triangle.
  const khatam = (t, res) => sprite(`khatam|${t.toFixed(2)}|${res.toFixed(2)}`, () => {
    const hgt = (t * Math.sqrt(3)) / 2, W = 18 * t, H = 6 * hgt, c = make(W * res, H * res), g = c.getContext('2d'), r = rng(404);
    g.scale(c.width / W, c.height / H);
    const pal = { hub: ['#1b8a80', '#23978c'], heart: ['#a8322a', '#972a22'], tip: ['#f2e2bd', '#e9d5a8', '#f7ecd2'], ebony: ['#130b08', '#1f130d'], brass: ['#c6953f', '#d8aa55', '#b3832f'] };
    const res3 = (v) => { v = ((v % 3) + 3) % 3; return v === 2 ? -1 : v; };
    for (let row = -1; row < 7; row++) for (let col = -4; col < 24; col++) for (let up = 0; up < 2; up++) {
      const a = col - Math.floor(row / 2), b = row, v = up ? [[a, b], [a + 1, b], [a, b + 1]] : [[a + 1, b], [a + 1, b + 1], [a, b + 1]];
      const near = v.map(([p, q]) => [p, q, res3(p), res3(q)]), hub = near.find((n) => !n[2] && !n[3]);
      let kind;
      if (hub) kind = (((hub[0] - hub[1]) / 3) % 3 + 3) % 3 ? 'hub' : 'heart';
      else {
        const [m, n] = near.filter((o) => o[2] * o[3] !== 1), same = m && n && m[0] - m[2] === n[0] - n[2] && m[1] - m[3] === n[1] - n[3];
        kind = same ? 'tip' : up ? 'ebony' : 'brass';
      }
      quad(g, ...v.flatMap(([p, q]) => [(p + q / 2) * t, q * hgt]));
      g.fillStyle = pal[kind][(r() * pal[kind].length) | 0]; g.fill(); g.strokeStyle = 'rgba(12,6,3,.6)'; g.lineWidth = t * 0.07; g.stroke();
    }
    return c;
  });

  function hinge(g, x, y, w, h, colour, px) {
    const leaf = w * 0.4, pale = (t) => css(blend(colour, '#ffffff', t)), deep = (t) => css(blend(colour, '#000000', t));
    fade(g, 0, y + h, 0, y + h + 3, '#000000', 0.4, [x, y + h, w + 1, 3]); fade(g, x + w, 0, x + w + 3, 0, '#000000', 0.35, [x + w, y + 1, 3, h]);
    rr(g, x, y, w, h, 1.5);
    const gr = g.createLinearGradient(x, y, x + w, y + h);
    gr.addColorStop(0, pale(0.4)); gr.addColorStop(0.45, css(colour)); gr.addColorStop(1, deep(0.32));
    g.fillStyle = gr; g.fill(); g.strokeStyle = deep(0.55); g.lineWidth = px; g.stroke();
    line(g, x + 1, y + px, x + w - 1, y + px, pale(0.55), px); line(g, x + px, y + 1, x + px, y + h - 1, pale(0.55), px);
    const kx = x + leaf, kw = w * 0.2, kr = g.createLinearGradient(kx, 0, kx + kw, 0);
    kr.addColorStop(0, deep(0.5)); kr.addColorStop(0.3, pale(0.7)); kr.addColorStop(0.55, css(colour)); kr.addColorStop(1, deep(0.6));
    g.fillStyle = kr; g.fillRect(kx, y - 0.5, kw, h + 1);
    for (let i = 0; i <= 5; i++) line(g, kx, y + (h * i) / 5, kx + kw, y + (h * i) / 5, 'rgba(0,0,0,.6)', px);
    const s = Math.min(leaf * 0.27, h * 0.1);
    if (s > 1) for (const sx of [x + leaf / 2, x + w - leaf / 2]) for (const sy of [y + h * 0.24, y + h * 0.76]) {
      g.beginPath(); g.arc(sx, sy, s, 0, TAU); g.fillStyle = deep(0.18); g.fill(); g.strokeStyle = 'rgba(0,0,0,.5)'; g.lineWidth = px; g.stroke();
      const c = Math.cos(sx * 1.7 + sy) * s * 0.8, d = Math.sin(sx * 1.7 + sy) * s * 0.8;
      line(g, sx - c, sy - d, sx + c, sy + d, 'rgba(0,0,0,.65)', Math.max(px, s * 0.3));
    }
  }

  // ---------------------------------------------------------------- the board
  const FACE = '"Optima","Candara","Gill Sans","Gill Sans MT","Lato","Carlito","Segoe UI",sans-serif';
  // Paints a board in CSS pixels; res is device pixels per CSS pixel of the current transform.
  function paintBoard(g, geo, B, res, { numbers = true, numbersFor = 'bottom' } = {}) {
    const { w, h, fx, fy, cw } = geo, px = 1 / res, snap = (v) => Math.round(v * res) / res, F = B.frame, flat = B.flat;
    const frame = material(F.mat), R = Math.max(4, fx * 0.4), L = snap(fx), T = snap(fy), Rt = snap(w - fx), Bt = snap(h - fy);
    const box = (r) => { const x = snap(r.x), y = snap(r.y); return { x, y, w: snap(r.x + r.w) - x, h: snap(r.y + r.h) - y }; };
    const bar = box(geo.bar), cx = snap(bar.x + bar.w / 2), barR = bar.x + bar.w, barB = bar.y + bar.h;
    const wells = [{ ...box(geo.left), points: 0 }, { ...box(geo.right), points: 1 }, { ...box(geo.tray), tray: true, split: true }];
    if (geo.cubeTray) wells.push({ ...box(geo.cubeTray), tray: true });

    g.save();
    rr(g, 0, 0, w, h, R); g.clip();
    // The case: four mitred rails, then the uprights between the wells, each cut from its own run of grain.
    const cut = (n, down, x, y, ...pts) => { quad(g, ...pts); fill(g, frame, x, y, down, ...(frame.wood ? [(n * 37) % 100, 10 + n * 61] : [n * 83, n * 57])); };
    const top = [0, 0, w, 0, Rt, T, L, T], bottom = [0, h, w, h, Rt, Bt, L, Bt], left = [0, 0, L, T, L, Bt, 0, h], right = [w, 0, Rt, T, Rt, Bt, w, h];
    g.fillStyle = css(F.lo); g.fillRect(0, 0, w, h);
    cut(6, true, L, T, L, T, Rt, T, Rt, Bt, L, Bt);
    cut(0, false, 0, 0, ...top); cut(1, false, 0, Bt, ...bottom); cut(2, true, 0, 0, ...left); cut(3, true, Rt, 0, ...right);
    cut(4, true, bar.x, bar.y, bar.x, bar.y, cx, bar.y, cx, barB, bar.x, barB); cut(5, true, cx, bar.y, cx, bar.y, barR, bar.y, barR, barB, cx, barB);

    if (!flat) {
      // Rounded top of each rail: brighter towards the light, falling away on the far side.
      const round = (x, y, ww, hh, down) => {
        const gr = down ? g.createLinearGradient(0, y, 0, y + hh) : g.createLinearGradient(x, 0, x + ww, 0);
        gr.addColorStop(0, css(F.hi, 0.34 * F.gloss)); gr.addColorStop(0.3, css(F.hi, 0.16 * F.gloss)); gr.addColorStop(0.55, css(F.lo, 0)); gr.addColorStop(1, css(F.lo, 0.34));
        g.fillStyle = gr; g.fillRect(x, y, ww, hh);
      };
      const within = (pts, fn) => { g.save(); quad(g, ...pts); g.clip(); fn(); g.restore(); };
      within(top, () => round(0, 0, w, T, true)); within(bottom, () => round(0, Bt, w, h - Bt, true));
      within(left, () => round(0, 0, L, h, false)); within(right, () => round(Rt, 0, w - Rt, h, false));
      round(bar.x, bar.y, cx - bar.x, bar.h, false); round(cx, bar.y, barR - cx, bar.h, false);
      for (const [a, b, c, d] of [[0, 0, L, T], [w, 0, Rt, T], [0, h, L, Bt], [w, h, Rt, Bt]]) {
        line(g, a, b, c, d, css(F.lo, 0.6), Math.max(px, 0.7)); line(g, a + px, b, c + px, d, css(F.hi, 0.16), px);
      }
      if (F.khatam) {                     // a mosaic band on every rail and both halves of the bar, with plain plaques for the numbers
        const b = T * 0.7, s = L * 0.66, half = bar.w / 2, bb = half * 0.56, pw = Math.min(cw * 0.7, 24), ph = Math.min(T - 2, 17);
        within(top, () => band(g, 0, (T - b) / 2, w, b, false, res)); within(bottom, () => band(g, 0, Bt + (T - b) / 2, w, b, false, res));
        within(left, () => band(g, (L - s) / 2, 0, h, s, true, res)); within(right, () => band(g, Rt + (L - s) / 2, 0, h, s, true, res));
        band(g, bar.x + (half - bb) / 2, bar.y, bar.h, bb, true, res, 2); band(g, cx + (half - bb) / 2, bar.y, bar.h, bb, true, res, 2);
        if (numbers) for (const p of geo.points) {
          rr(g, p.x - pw / 2, (p.top ? T / 2 : h - T / 2) - ph / 2, pw, ph, ph / 2);
          g.fillStyle = '#1d0f08'; g.fill(); g.strokeStyle = '#d9ab58'; g.lineWidth = Math.max(px, 0.8); g.stroke();
        }
      }
      if (F.inlay) {
        const q = Math.max(1, fx * 0.09), i = fx * 0.2;
        g.strokeStyle = css(F.inlay); g.lineWidth = q; g.strokeRect(i, i, w - 2 * i, h - 2 * i);
        g.strokeStyle = 'rgba(40,25,5,.45)'; g.lineWidth = px; g.strokeRect(i - q / 2, i - q / 2, w - 2 * i + q, h - 2 * i + q);
        g.strokeStyle = 'rgba(255,240,205,.8)'; g.strokeRect(i + q / 2, i + q / 2, w - 2 * i - q, h - 2 * i - q);
      }
    }

    wells.forEach((q, n) => well(g, geo, B, q, n, px));

    if (!flat) {                          // folding seam, hinges, polished outer edge, and the light of the room
      const sw = Math.max(px, 0.8), hw = Math.min(bar.w * 0.56, 34), hh = Math.min(cw * 0.86, 46), e = Math.max(1, fy * 0.06);
      line(g, cx, 0, cx, h, css(F.lo, 0.85), sw); line(g, cx + sw, 0, cx + sw, h, css(F.hi, 0.3), px);
      for (const t of [0.13, 0.87]) hinge(g, cx - hw / 2, bar.y + bar.h * t - hh / 2, hw, hh, B.metal, px);
      if (F.crest) {
        const r = Math.min(bar.w * 0.42, 40), q = Math.max(0.9, r * 0.05), gilt = tint(emblem(EMBLEMS[F.crest], Math.max(8, Math.round(r * 1.75 * res)), true), F.inlay), gold = material({ kind: 'goldleaf' });
        g.beginPath(); g.arc(cx, geo.cy, r + q * 1.6, 0, TAU); fill(g, gold, cx, geo.cy, false); g.beginPath(); g.arc(cx, geo.cy, r, 0, TAU); fill(g, frame, cx, geo.cy, false, 60, 90);
        g.beginPath(); g.arc(cx, geo.cy, r - q * 1.7, 0, TAU); g.strokeStyle = css(F.inlay, 0.7); g.lineWidth = Math.max(px, q * 0.5); g.stroke();
        g.drawImage(gilt, cx - r * 0.875, geo.cy - r * 0.875, r * 1.75, r * 1.75);
        const f = fx * 0.36; g.strokeStyle = css(F.inlay, 0.55); g.lineWidth = Math.max(px, 0.6); g.strokeRect(f, f, w - 2 * f, h - 2 * f);
        g.fillStyle = css(F.inlay);
        geo.points.forEach((p, i) => { if (i % 6 && i !== 0) { const o = geo.points[i - 1]; g.beginPath(); g.arc((p.x + o.x) / 2, p.top ? T / 2 : h - T / 2, Math.max(0.8, fy * 0.05), 0, TAU); g.fill(); } });
      }
      const rim = g.createLinearGradient(0, 0, w, h);
      rim.addColorStop(0, css(F.hi, 0.6)); rim.addColorStop(0.42, css(F.hi, 0.22)); rim.addColorStop(0.55, css(F.lo, 0.3)); rim.addColorStop(1, css(F.lo, 0.7));
      rr(g, 0, 0, w, h, R); g.lineWidth = e * 2; g.strokeStyle = rim; g.stroke();
      const air = g.createLinearGradient(0, 0, w * 0.9, h * 1.1);
      air.addColorStop(0, 'rgba(255,248,230,.13)'); air.addColorStop(0.4, 'rgba(255,248,230,.02)'); air.addColorStop(0.55, 'rgba(0,0,10,0)'); air.addColorStop(1, 'rgba(10,4,12,.13)');
      g.fillStyle = air; g.fillRect(0, 0, w, h);
    }

    if (numbers) {
      const size = clamp(fy * 0.52, 10, 13.5), dark = lum(B.ink) < 0.3;
      g.font = `600 ${size}px ${FACE}`; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
      const up = (g.measureText('0').actualBoundingBoxAscent || size * 0.7) / 2;
      geo.points.forEach((p, i) => {
        const n = String(numbersFor === 'top' ? 24 - i : i + 1), y = (p.top ? T / 2 : h - T / 2) + up;
        if (F.inlay) { g.strokeStyle = 'rgba(8,8,10,.55)'; g.lineWidth = 3.4; g.lineJoin = 'round'; g.strokeText(n, p.x, y); }
        if (!flat) { g.fillStyle = dark ? 'rgba(255,255,255,.6)' : 'rgba(0,0,0,.6)'; g.fillText(n, p.x + (dark ? 0.4 : -0.3), y + (dark ? 0.7 : -0.6)); }
        g.fillStyle = B.ink; g.fillText(n, p.x, y);
      });
    }
    g.restore();
  }

  // A strip of khatam between bone fillets: one row of stars touching both edges, or two staggered rows.
  function band(g, x, y, len, wide, down, res, rows = 1) {
    const R3 = Math.sqrt(3), t = wide / (rows === 1 ? 2.06 * R3 : 3 * R3), tile = khatam(t, res), k = (18 * t) / tile.width;
    g.save(); g.translate(x, y); if (down) g.transform(0, 1, 1, 0, 0, 0);
    g.fillStyle = '#0f0805'; g.fillRect(0, -1.7, len, wide + 3.4);
    g.fillStyle = '#e8cf98'; g.fillRect(0, -1.2, len, 0.8); g.fillRect(0, wide + 0.4, len, 0.8);
    g.beginPath(); g.rect(0, 0, len, wide);
    g.save(); g.translate(0, wide / 2 - 1.5 * R3 * t); g.scale(k, k); g.fillStyle = g.createPattern(tile, 'repeat'); g.fill(); g.restore();
    const gr = g.createLinearGradient(0, 0, 0, wide); gr.addColorStop(0, 'rgba(255,240,205,.16)'); gr.addColorStop(0.5, 'rgba(255,240,205,0)'); gr.addColorStop(1, 'rgba(0,0,0,.22)');
    g.fillStyle = gr; g.fillRect(0, 0, len, wide);
    g.restore();
  }

  // A sunken opening: the two playing fields and the trays.
  function well(g, geo, B, q, n, px) {
    const { cw, fy } = geo, F = B.frame, flat = B.flat, field = material(B.field), { x, y, w, h } = q, r = q.tray ? Math.min(5, cw * 0.1) : 0;
    const c = Math.max(1, fy * 0.085);
    if (!flat) {                          // chamfer: away from the light on top and left, facing it on the bottom and right
      const side = (colour, a, ...p) => { quad(g, ...p); g.fillStyle = css(colour, a); g.fill(); }, k = 0.4 + F.gloss;
      side(F.lo, 0.62, x - c, y - c, x + w + c, y - c, x + w, y, x, y); side(F.lo, 0.48, x - c, y - c, x, y, x, y + h, x - c, y + h + c);
      side(F.hi, 0.5 * k, x + w + c, y - c, x + w + c, y + h + c, x + w, y + h, x + w, y); side(F.hi, 0.6 * k, x - c, y + h + c, x, y + h, x + w, y + h, x + w + c, y + h + c);
    }
    if (F.inlay) {
      const q = Math.max(0.9, fy * 0.05);
      g.strokeStyle = css(F.inlay); g.lineWidth = q; g.strokeRect(x - q / 2, y - q / 2, w + q, h + q);
      line(g, x - q, y - q, x + w + q, y - q, 'rgba(255,240,205,.7)', px); line(g, x - q, y - q, x - q, y + h + q, 'rgba(255,240,205,.7)', px);
    }
    g.save();
    rr(g, x, y, w, h, F.inlay ? 0 : r); g.clip();
    if (field.wood) {                     // two leaves of veneer opened like a book
      for (const s of [0, 1]) {
        g.save(); if (s) { g.translate(2 * x + w, 0); g.scale(-1, 1); }
        g.beginPath(); g.rect(x, y, w / 2 + px, h); fill(g, field, x, y, true, 60, 40 + n * 20); g.restore();
      }
    } else {
      g.beginPath(); g.rect(x, y, w, h);
      if (field.slab) fill(g, field, 0, 0, false); else fill(g, field, x, y, false, [40, 300, 90, 210][n], [20, 170, 60, 330][n]);
    }
    if (!flat) {
      if (q.tray) { g.fillStyle = css(blend(B.field.colour || F.lo, '#000000', 0.75), field.slab ? 0.16 : 0.34); g.fillRect(x, y, w, h); }
      if (!field.slab) {                  // slow unevenness, so no stretch of cloth or hide looks printed
        g.save(); g.globalAlpha = 0.5; g.translate(x, y); g.scale(w / 100, h / 160); g.drawImage(clouds(), n * 40, n * 24, 100, 160, 0, 0, 100, 160); g.restore();
      }
      if (B.stitch) {                     // hide darkens where hands and frame touch it
        const e = cw * 0.7, dark = blend(B.field.colour, '#000000', 0.7);
        fade(g, x, 0, x + e, 0, dark, 0.34, [x, y, e, h]); fade(g, x + w, 0, x + w - e, 0, dark, 0.34, [x + w - e, y, e, h]);
        fade(g, 0, y, 0, y + e, dark, 0.34, [x, y, w, e]); fade(g, 0, y + h, 0, y + h - e, dark, 0.34, [x, y + h - e, w, e]);
      }
    }
    if (!q.tray) {
      geo.points.forEach((p, i) => { if ((p.x > geo.cx ? 1 : 0) === q.points) point(g, geo, B, p, i, px); });
      if (B.stitch) { const m = cw * 0.045 + 1.4; sew(g, [[x + m, y, x + m, y + h], [x + w - m, y, x + w - m, y + h]], B.stitch, clamp(cw / 62, 0.55, 1.25), 1 / px, 0.85); }
    } else if (q.split) {                 // a bridge between the two players' halves
      const b = Math.max(3, cw * 0.1), my = y + h / 2;
      if (!flat) fade(g, 0, my + b / 2, 0, my + b / 2 + 7, '#000000', 0.45, [x, my + b / 2, w, 7]);
      g.beginPath(); g.rect(x, my - b / 2, w, b); fill(g, material(F.mat), x, my, false, 30, 200);
      if (!flat) { fade(g, 0, my - b / 2, 0, my + b / 2, F.hi, 0.5, [x, my - b / 2, w, b / 2], 1); fade(g, 0, my + b / 2, 0, my - b / 2, F.lo, 0.5, [x, my, w, b / 2], 1); }
    }
    if (!flat) {                          // shadows cast by the raised frame, long from the top and left
      const d = (q.tray ? 1.35 : 1) * clamp(fy * 0.8, 9, 22), k = field.slab ? 0.75 : 1, dusk = '#050208';
      fade(g, 0, y, 0, y + d, dusk, 0.6 * k, [x, y, w, d], 2.2); fade(g, x, 0, x + d * 0.8, 0, dusk, 0.52 * k, [x, y, d * 0.8, h], 2.2);
      fade(g, 0, y + h, 0, y + h - 4, dusk, 0.3 * k, [x, y + h - 4, w, 4]); fade(g, x + w, 0, x + w - 4, 0, dusk, 0.3 * k, [x + w - 4, y, 4, h]);
    }
    g.restore();
  }
  const clouds = () => once('clouds', () => {
    const m = mottle(), c = make(256, 256), g = c.getContext('2d'), im = g.createImageData(256, 256), d = im.data;
    for (let i = 0, k = 0; i < m.length; i++, k += 4) { const v = m[i]; d[k] = d[k + 1] = v > 0 ? 255 : 0; d[k + 2] = v > 0 ? 235 : 0; d[k + 3] = Math.min(90, Math.abs(v) * (v > 0 ? 34 : 80)); }
    g.putImageData(im, 0, 0);
    return c;
  });

  function point(g, geo, B, p, i, px) {
    const { cw } = geo, s = B.shape, mat = material(B.points[i % 2]), dir = p.top ? 1 : -1, r = rng(i + 500), tip = p.y + dir * geo.ph;
    const outlines = [() => pointPath(g, geo, p, s)];
    if (s.dot) outlines.push(() => { g.beginPath(); g.arc(p.x, tip - dir * cw * s.dot * 0.85, cw * s.dot * 0.72, 0, TAU); });
    if (s.star) outlines.push(() => starPath(g, p.x, tip - dir * cw * s.star, cw * s.star, 8, 0.6));
    for (const path of outlines) {
      if (s.raise) for (const [o, a] of [[0.5, 0.22], [1.1, 0.16], [1.9, 0.1], [2.8, 0.06]]) { g.save(); g.translate(o * 0.7, o); path(); g.restore(); g.fillStyle = `rgba(0,0,0,${a})`; g.fill(); }
      if (B.edge) { path(); g.lineJoin = 'round'; g.lineWidth = B.edge.w * 2; g.strokeStyle = css(B.edge.colour); g.stroke(); }
      path(); fill(g, mat, p.x, p.y, true, (r() * 300) | 0, (r() * 300) | 0);
      if (B.flat) continue;
      const v = r() - 0.5;                // no two pieces quite the same tone
      path(); g.fillStyle = v > 0 ? `rgba(255,245,225,${v * 0.1})` : `rgba(20,8,0,${-v * 0.1})`; g.fill();
      if (mat.leaf) {                     // metal answers the light: a gleam that sits a little differently on each point
        const q = cw * s.base * 0.5, t = 0.25 + r() * 0.3, gl = g.createLinearGradient(p.x - q, p.y, p.x + q, p.y + dir * geo.ph * 0.5);
        gl.addColorStop(0, 'rgba(255,240,190,.12)'); gl.addColorStop(t, 'rgba(255,247,214,.42)'); gl.addColorStop(t + 0.22, 'rgba(255,240,190,.04)'); gl.addColorStop(1, 'rgba(70,34,0,.26)');
        path(); g.fillStyle = gl; g.fill();
      }
      g.save(); path(); g.clip(); g.translate(0.6, 0.8); path(); g.lineWidth = 2.4 * Math.max(px, 0.6); g.strokeStyle = s.raise ? 'rgba(255,250,235,.28)' : 'rgba(0,0,0,.3)'; g.stroke(); g.restore();
      if (B.edge && B.edge.metal) { g.save(); g.translate(-0.4, -0.5); path(); g.restore(); g.lineWidth = px; g.strokeStyle = 'rgba(255,238,200,.7)'; g.stroke(); }
    }
    if (s.stitch) {
      const half = (cw * s.base) / 2, k = clamp(cw / 62, 0.5, 1.2) * 0.86, m = 3.1 * k, end = p.y + dir * geo.ph * (1 - (m * 1.45) / half);
      sew(g, [[p.x - half + m, p.y, p.x, end], [p.x + half - m, p.y, p.x, end]], s.stitch[i % 2], k, 1 / px, 0.8);
    }
  }

  // ---------------------------------------------------------------- turned and cut pieces, lit per pixel
  const specks = () => once('specks', () => { const r = rng(97); return noise(256, 256, 128, 128, 1, 96).map((v) => (v > 0.55 && r() > 0.45 ? 1 : 0)); });
  const cloudB = () => once('cloudB', () => noise(256, 256, 4, 4, 4, 95));
  function at(a, u, v) {                  // smooth lookup in a seamless 256 noise tile, u and v in tiles
    u = (u - Math.floor(u)) * 256; v = (v - Math.floor(v)) * 256;
    const x = u | 0, y = v | 0, f = u - x, h = v - y, x0 = x & 255, x1 = (x + 1) & 255, y0 = (y & 255) << 8, y1 = ((y + 1) & 255) << 8;
    return (a[y0 + x0] * (1 - f) + a[y0 + x1] * f) * (1 - h) + (a[y1 + x0] * (1 - f) + a[y1 + x1] * f) * h;
  }
  // Each pattern returns 0..1 at (u, v), where the piece spans about -1..1.
  const PATTERN = {
    ivory: (u, v) => 0.56 + Math.sin((u * 0.94 + v * 0.34) * 34 + at(cloudB(), u * 0.2, v * 0.2) * 9) * 0.06 + at(mottle(), u * 0.3 + 0.3, v * 0.3) * 0.3,
    swirl: (u, v) => { const a = at(cloudB(), u * 0.13 + 0.1, v * 0.13), b = at(mottle(), u * 0.18 + a * 0.35, v * 0.18 + a * 0.2); return 0.5 + 0.34 * Math.sin(b * 7 + a * 3) + b * 0.12; },
    pearl: (u, v) => { const a = at(cloudB(), u * 0.16 + 0.4, v * 0.16), b = at(mottle(), u * 0.22 + a * 0.4, v * 0.3 + a * 0.3); return 0.5 + 0.46 * Math.sin(b * 8 + u * 1.5 - v * 2); },
    stone: (u, v) => { const a = at(cloudB(), u * 0.2, v * 0.2 + 0.5), b = at(mottle(), u * 0.35 + a * 0.3, v * 0.35 + 0.2); return 0.5 + a * 0.34 + b * 0.4; },
    fine: (u, v) => 0.5 + at(mottle(), u * 0.4 + 0.6, v * 0.4) * 0.3,
    shell: (u, v) => { const a = at(cloudB(), u * 0.16 + 0.2, v * 0.16 + 0.7); return 0.42 + smooth(0.05, 0.75, at(mottle(), u * 0.3 + a * 0.4, v * 0.3 + 0.35)) * 0.5 + a * 0.1; },
    feather: (u, v) => { const w = at(cloudB(), u * 0.2 + 0.3, v * 0.2) * 0.9, b = Math.sin((v * 1.6 + Math.abs(u) * 0.5) * 8 + w * 3); return 0.66 - smooth(0.5, 0.95, b) * 0.34 * (0.55 + w * 0.6) + at(mottle(), u * 0.5, v * 0.5) * 0.12; },
    leaf: (u, v) => { const a = at(mottle(), u * 0.35 + 0.2, v * 0.35 + 0.1), b = at(cloudB(), u * 0.5 + 0.4, v * 0.5); return 0.52 + a * 0.3 + b * 0.1 - Math.pow(Math.max(0, 1 - Math.abs(b) * 9), 3) * 0.16; },
    dust: (u, v) => { const n = at(specks(), u * 0.32 + 0.5, v * 0.32 + 0.5); return 0.42 + at(mottle(), u * 0.25 + 0.4, v * 0.25) * 0.3 + (n > 0.62 ? n * 0.55 : 0); },
  };
  const PIECES = {                        // name, light side, dark side
    ivory: ['Ivory & ebony',
      { stops: even('#dccba4', '#ede1c3', '#f6eed8', '#fbf6e8', '#fffcf2'), pattern: 'ivory', gloss: 0.5, sheen: 0.2, ring: '#5b3a1c', edge: '#4a3419', pip: '#2b1a10' },
      { stops: even('#060505', '#0e0c0a', '#171310', '#231d18', '#332a23'), pattern: 'ivory', gloss: 0.62, sheen: 0.2, ring: '#dcc391', edge: '#000000', pip: '#f4e8cc' }],
    cream: ['Cream & oxblood',
      { stops: even('#d8bd86', '#e8d3a2', '#f0e0b8', '#f6ebcd', '#fdf6e2'), pattern: 'swirl', gloss: 0.85, sheen: 0.24, ring: '#6a1c1c', edge: '#5a3a18', pip: '#5e1416', cut: 'flat' },
      { stops: even('#2a0507', '#440a0d', '#5c1114', '#751b1c', '#94302b'), pattern: 'swirl', gloss: 0.9, sheen: 0.3, ring: '#ecd5a4', edge: '#160203', pip: '#f3e2bb', cut: 'flat' }],
    cherry: ['White & cherry red',
      { stops: even('#e6e4e0', '#f0eeea', '#f7f6f3', '#fbfaf8', '#ffffff'), pattern: 'fine', gloss: 0.9, sheen: 0.18, ring: '#a01320', edge: '#4c4a52', pip: '#a30f1f' },
      { stops: even('#6d0610', '#8a0a17', '#a31020', '#b91a2a', '#cf3040'), pattern: 'fine', gloss: 0.95, sheen: 0.34, ring: '#fff1e6', edge: '#30020a', pip: '#fff6ee' }],
    pearl: ['Pearl & navy',
      { stops: even('#ddd3e0', '#e9eef4', '#f7f2ea', '#e4f0ec', '#fdf3f1'), pattern: 'pearl', gloss: 0.8, sheen: 0.3, ring: '#20345e', edge: '#46506a', pip: '#16264c', cut: 'flat' },
      { stops: even('#050a1c', '#0a1430', '#0f1d42', '#162a57', '#26427a'), pattern: 'pearl', gloss: 0.85, sheen: 0.26, ring: '#d7dfe8', edge: '#01030c', pip: '#eef3f8', cut: 'flat' }],
    box: ['Boxwood & rosewood',
      { wood: 'box', gloss: 0.22, sheen: 0.2, ring: '#4b2411', edge: '#4d3110', pip: '#3a1c0c', cut: 'turned' },
      { wood: 'rose', gloss: 0.3, sheen: 0.26, ring: '#e9c98c', edge: '#0e0202', pip: '#f0d9a8', cut: 'turned' }],
    brass: ['Brass & steel',
      { stops: even('#a87a2c', '#c39743', '#d6ae5c', '#e5c57f', '#f3dca6'), pattern: 'fine', gloss: 0.5, sheen: 0.2, metal: 0.9, warm: 0.65, ring: '#4c3208', edge: '#241503', pip: '#2f1f06', cut: 'metal' },
      { stops: even('#12161c', '#1b2129', '#262e38', '#35404d', '#4a5766'), pattern: 'fine', gloss: 0.5, sheen: 0.2, metal: 0.9, warm: 0.01, ring: '#e6ecf2', edge: '#030507', pip: '#eef3f7', cut: 'metal' }],
    amber: ['Amber & jade',
      { stops: even('#b0610c', '#d4861b', '#eaa433', '#f6c25a', '#ffe095'), pattern: 'stone', gloss: 0.95, sheen: 0.25, glow: 0.5, ring: '#5a2b05', edge: '#2a1202', pip: '#4a2003', cut: 'dome' },
      { stops: even('#052a1e', '#0a3d2b', '#10523a', '#1c6a4c', '#3b8a67'), pattern: 'stone', gloss: 0.95, sheen: 0.3, glow: 0.3, ring: '#e9dca6', edge: '#01110b', pip: '#f2ecc6', cut: 'dome' }],
    contrast: ['High contrast', { flat: '#ffffff', ring: '#000000', edge: '#000000', pip: '#000000' }, { flat: '#0a0a0a', ring: '#ffffff', edge: '#ffffff', pip: '#ffffff' }],
  };
  // Won from the opponents: each pair in its owner's colours, with the owner's emblem let into the centre.
  const PRIZE = {
    bibi: ['Bibi', 'chick',
      { stops: even('#e3c667', '#f2da8b', '#f8e6a6', '#fcefc0', '#fff8dc'), pattern: 'swirl', gloss: 0.85, sheen: 0.2, ring: '#1d5a78', edge: '#4b3a10', pip: '#174b66' },
      { stops: even('#04212e', '#08303f', '#0c3d50', '#124c62', '#1f647c'), pattern: 'swirl', gloss: 0.85, sheen: 0.26, ring: '#ffe08a', edge: '#010d13', pip: '#ffe9ad' }],
    rosa: ['Rosa', 'hare',
      { stops: even('#e6bfc0', '#f1d5d4', '#f8e3e0', '#fbeeea', '#fff9f6'), pattern: 'stone', gloss: 0.85, sheen: 0.22, ring: '#7c1f3f', edge: '#4d1526', pip: '#741b3a' },
      { stops: even('#2a0413', '#40081f', '#560e2b', '#6d1739', '#8c2b50'), pattern: 'stone', gloss: 0.9, sheen: 0.28, ring: '#fbdcd8', edge: '#120108', pip: '#fdeae6' }],
    otto: ['Otto', 'bee',
      { stops: even('#c8891c', '#e2aa3a', '#f1c25c', '#f8d684', '#ffeab4'), pattern: 'stone', gloss: 0.9, sheen: 0.24, glow: 0.35, ring: '#3b1f08', edge: '#2e1604', pip: '#2e1606' },
      { stops: even('#0f0703', '#1c0e06', '#2a160a', '#3a2010', '#4d2d18'), pattern: 'ivory', gloss: 0.6, sheen: 0.22, ring: '#f7c454', edge: '#040100', pip: '#fbd67e' }],
    mei: ['Mei', 'tortoise',
      { stops: even('#b9cba2', '#cfdcbc', '#dee8cf', '#e9f0de', '#f7faf0'), pattern: 'stone', gloss: 0.85, sheen: 0.22, ring: '#27502f', edge: '#20341c', pip: '#224a2b' },
      { stops: [[0, '#120804'], [0.5, '#241107'], [0.68, '#4a260d'], [0.84, '#8b4f18'], [1, '#c8842f']], pattern: 'shell', gloss: 0.95, sheen: 0.24, glow: 0.2, ring: '#e4eccf', edge: '#060200', pip: '#eef3dd' }],
    felix: ['Felix', 'cat',
      { stops: even('#e9b9a2', '#f4d0bd', '#fae0d1', '#fdece2', '#fff8f3'), pattern: 'swirl', gloss: 0.95, sheen: 0.22, ring: '#b23b22', edge: '#4f1c10', pip: '#a8351d' },
      { stops: even('#070508', '#0f0b10', '#19131a', '#251c26', '#372b38'), pattern: 'swirl', gloss: 0.95, sheen: 0.24, ring: '#ffb79b', edge: '#000000', pip: '#ffcab4' }],
    zara: ['Zara', 'hawk',
      { stops: [[0, '#a9794a'], [0.3, '#d9bd95'], [0.55, '#eddcbf'], [1, '#fbf3e2']], pattern: 'feather', gloss: 0.5, sheen: 0.2, ring: '#1f3b66', edge: '#3a2412', pip: '#1c365e' },
      { stops: even('#060e1d', '#0c1a33', '#132748', '#1c365f', '#2f5080'), pattern: 'feather', gloss: 0.6, sheen: 0.26, ring: '#f0dcb6', edge: '#010409', pip: '#f6e8cc' }],
    idris: ['Idris', 'fox',
      { stops: even('#dda36c', '#ecbf90', '#f5d3ae', '#fae4ca', '#fff4e6'), pattern: 'ivory', gloss: 0.7, sheen: 0.22, ring: '#1c5140', edge: '#4c260c', pip: '#184839' },
      { stops: even('#03180f', '#07261a', '#0b3426', '#114434', '#205c48'), pattern: 'stone', gloss: 0.85, sheen: 0.26, ring: '#ffc08a', edge: '#000a06', pip: '#ffd0a6' }],
    vera: ['Vera', 'owl',
      { stops: even('#cfc3e2', '#ded5ec', '#ebe4f3', '#f3eef8', '#fdfaff'), pattern: 'pearl', gloss: 0.8, sheen: 0.26, ring: '#3f2c80', edge: '#2c2148', pip: '#372672' },
      { stops: even('#0e0828', '#180f3c', '#231751', '#302167', '#4a3888'), pattern: 'pearl', gloss: 0.85, sheen: 0.28, ring: '#f3cf77', edge: '#040112', pip: '#f8dd9b' }],
    caspian: ['Caspian', 'lion',
      { stops: even('#a8741d', '#d2a03a', '#ebc25f', '#f6d988', '#fff2c4'), pattern: 'leaf', gloss: 0.7, sheen: 0.3, ring: '#6a0d1c', ring2: '#6a0d1c', edge: '#331803', pip: '#5e0a18', strong: 0.3 },
      { stops: [[0, '#1d0206'], [0.45, '#33060d'], [0.7, '#4d0b15'], [0.86, '#64131d'], [0.93, '#c9952f'], [1, '#ffe39a']], pattern: 'dust', gloss: 1, sheen: 0.3, ring: '#f6d37a', ring2: '#dcae4c', edge: '#0b0002', pip: '#f8da8d', strong: 0.46 }],
  };
  const SETS = Object.keys(PIECES).map((key) => ({ key, name: PIECES[key][0] }));
  const PRIZES = Object.keys(PRIZE).map((from) => {
    const [name, mark, ...pair] = PRIZE[from], key = 'prize-' + from;
    PIECES[key] = [`${name}'s checkers`, ...pair.map((m) => ({ ...m, mark }))];
    return { key, name: PIECES[key][0], from };
  });
  const piece = (key, side) => (PIECES[key] || PIECES.ivory)[side ? 2 : 1];

  const WARM = [0.2, 0, -0.28];
  const C = [0, 0, 0];                    // the colour being lit; surface() writes it, light() reads it
  function surface(m) {
    if (m.wood) {
      const t = once('data-' + m.wood, () => { const c = wood(WOODS[m.wood]); return c.getContext('2d').getImageData(0, 0, c.width, c.height); }), d = t.data, W = t.width, H = t.height;
      return (u, v) => {
        const x = clamp((u * 0.2 + 0.5) * W, 0, W - 2), y = clamp((v * 0.42 + 0.5) * H, 0, H - 2), i = x | 0, j = y | 0, f = x - i, h = y - j, k = (j * W + i) * 4, n = W * 4;
        for (let c = 0; c < 3; c++) C[c] = (d[k + c] * (1 - f) + d[k + 4 + c] * f) * (1 - h) + (d[k + n + c] * (1 - f) + d[k + n + 4 + c] * f) * h;
      };
    }
    const lut = once('ramp-' + m.stops.map((s) => s[1]).join(), () => ramp(m.stops)), fn = PATTERN[m.pattern];
    return (u, v) => { const j = ((clamp(fn(u, v)) * 1023) | 0) * 3; C[0] = lut[j]; C[1] = lut[j + 1]; C[2] = lut[j + 2]; };
  }
  // Lights the colour in C at (x, y) on a surface of slope (sx, sy) and writes pixel k. cone: alignment with the light, for lathe-turned metal.
  function light(d, k, m, x, y, sx, sy, a, cone) {
    const q = 1 / Math.sqrt(sx * sx + sy * sy + 1), nx = -sx * q, ny = -sy * q, nz = q;
    let lx = -0.5 - x * 0.34, ly = -0.66 - y * 0.34, lz = 0.86;
    const l = 1 / Math.sqrt(lx * lx + ly * ly + lz * lz); lx *= l; ly *= l; lz *= l;
    const dif = Math.max(0, nx * lx + ny * ly + nz * lz), rl = 2 * nz * (nx * lx + ny * ly) + (2 * nz * nz - 1) * lz;
    let s = 0.27 + 0.98 * dif, spec = m.gloss * 0.85 * smooth(0.93, 0.995, rl) + m.sheen * Math.pow(Math.max(0, rl), 5) * 0.8;
    if (m.metal) { const c = Math.pow(cone * cone, 4); s = 0.3 + 0.5 * dif + 0.42 * smooth(-0.3, 1, rl) + (c * 0.8 - 0.14) * m.metal; spec *= 0.8; }
    if (m.glow) { const t = clamp((x + y) * 0.5 + 0.42); s += m.glow * t * t * 0.6; }
    if (spec > 1) spec = 1;
    const top = Math.max(C[0], C[1], C[2]) * s;
    if (top > 208) s *= (208 + 46 * (1 - Math.exp((208 - top) / 46))) / top;   // a soft shoulder, so pale pieces keep their form and hue
    for (let c = 0; c < 3; c++) { const v = C[c] * (s + (1 - s) * WARM[c] * (m.warm || 0.25)); d[k + c] = v + (255 - v) * spec; }   // shade runs a little warm
    d[k + 3] = a * 255;
  }

  // Checker cross-section: slope of the surface by radius (0 centre, 1 rim).
  const profile = (cut) => once('cut-' + cut, () => new Float32Array(1025).map((_, i) => {
    const r = i / 1024, groove = (c, w, dep) => { const q = (r - c) / w; return dep * 2 * q * Math.exp(-q * q); }, step = (c, w, k) => { const q = (r - c) / w; return k * Math.exp(-q * q); };
    const e = Math.max(0, (r - 0.9) / 0.1), over = (-1.5 * e) / Math.sqrt(1.03 - e * e);
    if (cut === 'turned') return over + groove(0.71, 0.022, 0.5) + groove(0.63, 0.018, 0.4) + step(0.5, 0.05, 0.35) + groove(0.2, 0.02, 0.28) + (r < 0.5 ? r * 0.18 : 0);
    if (cut === 'metal') return over + groove(0.72, 0.022, 0.5) + step(0.66, 0.03, 0.55) + groove(0.16, 0.02, 0.3);
    if (cut === 'flat') return over + groove(0.7, 0.02, 0.45) + groove(0.64, 0.016, 0.35) + step(0.34, 0.03, 0.3) + (r < 0.34 ? r * 0.25 : 0);
    if (cut === 'dome') return over + step(0.76, 0.03, 0.6) - (r < 0.76 ? r * r * 0.75 : 0);
    return over + step(0.7, 0.05, 0.7) + (r < 0.7 ? r * 0.42 : 0);
  }));

  const sprites = new Map();              // recently used pieces; sizes change with the window, so old ones are dropped
  function sprite(key, fn) {
    let c = sprites.get(key);
    if (c) sprites.delete(key); else c = fn();
    sprites.set(key, c);
    if (sprites.size > 400) sprites.delete(sprites.keys().next().value);
    return c;
  }
  // Runs shader(data, k, x, y, scale) over a W x H canvas, at double size for small pieces so fine lines stay clean.
  function render(W, H, shader) {
    const s = Math.max(W, H) < 110 ? 2 : 1, c = make(W * s, H * s), g = c.getContext('2d'), im = g.createImageData(c.width, c.height);
    for (let y = 0, k = 0; y < c.height; y++) for (let x = 0; x < c.width; x++, k += 4) shader(im.data, k, (x + 0.5) / s, (y + 0.5) / s, s);
    g.putImageData(im, 0, 0);
    if (s === 1) return c;
    const o = make(W, H), q = o.getContext('2d'); q.imageSmoothingQuality = 'high'; q.drawImage(c, 0, 0, o.width, o.height);
    return o;
  }

  function checker(setKey, side, diameter, { dpr = 2 } = {}) {
    const N = Math.max(4, Math.round(diameter * dpr));
    return sprite(`c|${setKey}|${side}|${N}|${dpr}`, () => {
      const m = piece(setKey, side), R = N / 2, one = dpr / R, ringW = Math.max(0.024, 0.62 * one), edgeW = side ? Math.max(0.03, 0.8 * one) : Math.max(0.052, 1.15 * one);
      if (m.flat) {
        const c = make(N, N), g = c.getContext('2d'), lw = Math.max(1.6 * dpr, R * 0.11), disc = (r, f) => { g.beginPath(); g.arc(R, R, r, 0, TAU); g.fillStyle = f; g.fill(); };
        disc(R, '#000000'); if (side) disc(R - 0.8 * dpr, '#ffffff'); disc(R - lw - (side ? 0.4 * dpr : 0), m.flat);
        g.beginPath(); g.arc(R, R, R * 0.5, 0, TAU); g.strokeStyle = side ? 'rgba(255,255,255,.55)' : 'rgba(0,0,0,.45)'; g.lineWidth = Math.max(dpr, R * 0.05); g.stroke();
        return c;
      }
      const colour = surface(m), slope = profile(m.cut || 'dished'), ring = rgb(m.ring), ring2 = rgb(m.ring2 || m.ring), edge = rgb(m.edge), ct = Math.cos(side ? 0.7 : -0.5), st = Math.sin(side ? 0.7 : -0.5);
      const disc = render(N, N, (d, k, px, py, ss) => {
        const x = (px - R) / R, y = (py - R) / R, r = Math.sqrt(x * x + y * y) + 1e-6, a = clamp((1 - r) * R * ss + 0.5);
        if (a <= 0) return;
        colour(x * ct + y * st, y * ct - x * st);
        const i = (1 - smooth(ringW * 0.8, ringW * 0.8 + 0.7 / R, Math.abs(r - 0.835))) * 0.92, e = smooth(1 - edgeW - 0.5 / R, 1 - edgeW * 0.35, r) * 0.85;
        const i2 = m.ring2 ? (1 - smooth(ringW * 0.5, ringW * 0.5 + 0.7 / R, Math.abs(r - 0.64))) * 0.7 : 0;
        for (let c = 0; c < 3; c++) C[c] = mix(mix(mix(C[c], ring[c], i), ring2[c], i2), edge[c], e);
        const q = slope[Math.min(1024, (r * 1024) | 0)] / r;
        light(d, k, m, x, y, x * q, y * q, a, (x * 0.604 + y * 0.797) / r);
      });
      if (m.mark) inlay(disc, m, R, dpr);
      return disc;
    });
  }
  // Lets the owner's emblem into the middle of a prize checker: a shallow cut filled with the ring colour, quieter on small pieces.
  function inlay(disc, m, R, dpr) {
    const g = disc.getContext('2d'), n = Math.max(6, Math.round(R * (m.ring2 ? 1.08 : 1.24))), o = R - n / 2, draw = (colour, a, q) => { g.globalAlpha = a; g.drawImage(tint(emblem(EMBLEMS[m.mark], n, true), colour), o + q * dpr, o + q * dpr); };
    const pale = lum(m.ring) < 0.3, a = (m.strong || (pale ? 0.3 : 0.25)) * smooth(5, 18, R / dpr);
    draw('#000000', a * 0.4, -0.45); draw('#ffffff', a * (pale ? 0.75 : 0.25), 0.5); draw(m.ring, a, 0);
    g.globalAlpha = 1;
  }

  function checkerEdge(setKey, side, w, h, { dpr = 2 } = {}) {
    const W = Math.max(2, Math.round(w * dpr)), H = Math.max(2, Math.round(h * dpr));
    return sprite(`e|${setKey}|${side}|${W}|${H}`, () => {
      const m = piece(setKey, side);
      if (m.flat) {
        const c = make(W, H), g = c.getContext('2d'), b = Math.max(1, 1.2 * dpr);
        g.fillStyle = m.edge; g.fillRect(0, 0, W, H); g.fillStyle = m.flat; g.fillRect(b, b, W - 2 * b, H - 2 * b);
        return c;
      }
      const colour = surface(m), ring = rgb(m.ring), edge = rgb(m.edge), rad = H * 0.3;
      return render(W, H, (d, k, px, py, ss) => {
        const x = (px / W) * 2 - 1, y = (py / H) * 2 - 1, sd = Math.hypot(Math.max(0, Math.abs(px - W / 2) - W / 2 + rad), Math.max(0, Math.abs(py - H / 2) - H / 2 + rad)) - rad, a = clamp(-sd * ss + 0.5);
        if (a <= 0) return;
        colour(x * 0.9, y * 0.3 + 0.3);
        const band = (1 - smooth(0.07, 0.07 + 1.5 / H, Math.abs(y))) * 0.75, rim = smooth(-1.1 * dpr, 0, sd) * 0.75;
        for (let c = 0; c < 3; c++) C[c] = mix(mix(C[c], ring[c], band), edge[c], rim);
        light(d, k, m, x * 0.6, y * 0.4, (-0.75 * x) / Math.sqrt(1.12 - x * x) * -1, Math.pow(Math.abs(y), 6) * Math.sign(y) * -1.5, a, m.metal ? Math.cos(x * 2.4 + 0.9) : 0);
      });
    });
  }

  // One face of a rounded cube, with `pips` drilled into it. Shared by the dice and the doubling cube.
  function face(N, dpr, m, pips, pipR) {
    const H = N / 2, rad = 0.36, colour = surface(m), pip = rgb(m.pip), edge = rgb(m.edge);
    return render(N, N, (d, k, px, py, ss) => {
      const x = (px - H) / H, y = (py - H) / H, ax = Math.max(0, Math.abs(x) - 1 + rad), ay = Math.max(0, Math.abs(y) - 1 + rad), q = Math.hypot(ax, ay) + 1e-6, a = clamp((rad - q) * H * ss + 0.5);
      if (a <= 0) return;
      const e = clamp((q - 0.06) / 0.3), roll = (-e * e * 1.25) / Math.sqrt(1.12 - e * e) / q, out = smooth(rad - (0.9 * dpr) / H, rad, q) * 0.7;
      let sx = Math.sign(x) * ax * roll, sy = Math.sign(y) * ay * roll;
      colour(x * 0.8, y * 0.8);
      for (let c = 0; c < 3; c++) C[c] = mix(C[c], edge[c], out);
      for (let i = 0; i < pips.length; i += 2) {
        const dx = x - pips[i], dy = y - pips[i + 1], u = Math.hypot(dx, dy) / pipR;
        if (u > 1.4) continue;
        const soft = 1 / (H * ss * pipR), hole = 1 - smooth(1 - soft, 1 + soft, u), lip = (1 - smooth(1, 1.35, u)) * 0.4, ao = 1 - 0.32 * smooth(-0.2, 1.1, (-dx - dy) / pipR);
        sx = mix(sx - (dx / pipR) * lip, (dx / pipR) * 1.1, hole); sy = mix(sy - (dy / pipR) * lip, (dy / pipR) * 1.1, hole);
        for (let c = 0; c < 3; c++) C[c] = mix(C[c], pip[c] * ao, hole);
        break;
      }
      light(d, k, m, x * 0.8, y * 0.8, sx, sy, a, m.metal ? Math.cos((x + y) * 1.4) * 0.8 : 0);
    });
  }
  const P = 0.52, PIPS = { 1: [0, 0], 2: [P, -P, -P, P], 3: [P, -P, 0, 0, -P, P], 4: [-P, -P, P, -P, -P, P, P, P], 5: [-P, -P, P, -P, 0, 0, -P, P, P, P], 6: [-P, -P, -P, 0, -P, P, P, -P, P, 0, P, P] };
  function die(setKey, side, value, size, { dpr = 2 } = {}) {
    const N = Math.max(6, Math.round(size * dpr));
    return sprite(`d|${setKey}|${side}|${value}|${N}`, () => {
      const m = piece(setKey, side);
      if (!m.flat) return face(N, dpr, m, PIPS[value], 0.185);
      const c = make(N, N), g = c.getContext('2d'), b = 1.4 * dpr;
      rr(g, 0, 0, N, N, N * 0.18); g.fillStyle = m.edge; g.fill();
      rr(g, b, b, N - 2 * b, N - 2 * b, N * 0.18 - b); g.fillStyle = m.flat; g.fill();
      g.fillStyle = m.pip;
      for (let i = 0; i < PIPS[value].length; i += 2) { g.beginPath(); g.arc(((1 + PIPS[value][i]) * N) / 2, ((1 + PIPS[value][i + 1]) * N) / 2, N * 0.1, 0, TAU); g.fill(); }
      return c;
    });
  }

  const NUMERAL = '"Bodoni 72","Didot","Playfair Display","Bodoni MT","Times New Roman","Liberation Serif",serif';
  // The doubling cube shows the number passed; { start: true } shows 64 while the value is still 1, as on a real cube.
  function cube(value, size, { dpr = 2, start = false } = {}) {
    const N = Math.max(8, Math.round(size * dpr)), text = String(start && value === 1 ? 64 : value);
    return sprite(`q|${text}|${N}`, () => {
      const c = face(N, dpr, piece('ivory', 0), [], 0), g = c.getContext('2d'), fs = N * [0.8, 0.66, 0.47, 0.37][Math.min(text.length, 4) - 1];
      g.font = `700 ${fs}px ${NUMERAL}`; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
      const t = g.measureText(text), x = N / 2 + ((t.actualBoundingBoxLeft || 0) - (t.actualBoundingBoxRight || 0)) / 2, y = N / 2 + ((t.actualBoundingBoxAscent || fs * 0.68) - (t.actualBoundingBoxDescent || 0)) / 2, o = Math.max(0.6, N * 0.014);
      g.fillStyle = 'rgba(255,255,255,.9)'; g.fillText(text, x + o * 0.8, y + o);
      g.fillStyle = 'rgba(30,10,0,.45)'; g.fillText(text, x - o * 0.5, y - o * 0.6);
      g.fillStyle = '#5a1015'; g.fillText(text, x, y);
      return c;
    });
  }

  // ---------------------------------------------------------------- medallions
  // Emblems live in a 100 x 100 box. Each layer is [colour, path, {w: stroke width, m: mirrored too, t: text, s: text size}].
  // Colours: a main, b second, c the dark detail (also cut out of the unearned version), d a small accent.
  const O = (x, y, r, q = r) => `M${x - r} ${y}a${r} ${q} 0 1 0 ${2 * r} 0a${r} ${q} 0 1 0 ${-2 * r} 0Z`;
  const petals = (n, inner, outer, cy = 50, point = 0.99, lean = 0.5) => {   // a ring of locks: point 1 is round, less is sharper
    let d = '';
    for (let i = 0; i < n; i++) {
      const at = (k, r) => { const a = ((i + k) / n) * TAU - Math.PI / 2; return `${(50 + Math.cos(a) * r).toFixed(1)} ${(cy + Math.sin(a) * r).toFixed(1)}`; };
      d += `${i ? 'L' : 'M'}${at(0, inner)}Q${at(lean * 0.24, outer * point)} ${at(lean, outer)}Q${at(1 - (1 - lean) * 0.24, outer * point)} ${at(1, inner)}`;
    }
    return d + 'Z';
  };
  const BONE = '#f6ead0', GILT = '#f0bd4f', INK = '#20140f';
  const EMBLEMS = {
    // The nine opponents.
    chick: { g: '#2c86a6', a: '#ffd34f', b: BONE, c: INK, d: '#ef7d2c', layers: [
      ['a', 'M50 24C48 19 44 16 39 16C43 18 44 21 45 24ZM50 24C50 18 53 13 58 12C56 16 56 20 55 25Z'],
      ['a', O(50, 46, 24)], ['a', 'M27 48C20 46 16 49 14 54C19 57 24 57 29 54Z', { m: 1 }],
      ['c', O(40.5, 43, 3.6), { m: 1 }], ['d', 'M50 46L57 51L50 57L43 51Z'],
      ['b', 'M23 58L31 64L38 57L45 65L52 58L59 65L66 57L72 64L77 58C78 74 66 86 50 86C34 86 22 74 23 58Z'] ] },
    hare: { z: 0.94, g: '#a34463', a: '#f6e9d3', b: '#e39a94', c: '#3a1620', d: '#ffffff', layers: [
      ['a', 'M47 50C32 42 20 24 24 6C38 10 49 28 52 46ZM52 47C50 29 58 11 73 6C79 24 70 42 56 51Z'],
      ['b', 'M43 41C35 34 29 24 29 14C37 19 44 29 47 40ZM56 41C56 30 61 20 70 14C71 25 66 35 58 42Z'],
      ['a', 'M50 39C62 39 70 46 72 56C78 60 79 69 74 75C69 84 60 89 50 89C40 89 31 84 26 75C21 69 22 60 28 56C30 46 38 39 50 39Z'],
      ['b', O(32.5, 71, 5, 4), { m: 1 }], ['c', O(38, 58.5, 5, 6), { m: 1 }], ['d', O(39.6, 56.2, 1.7) + O(63.6, 56.2, 1.7)],
      ['c', 'M44.5 68.5C47 67 53 67 55.5 68.5C55.5 71.5 52.5 74 50 75C47.5 74 44.5 71.5 44.5 68.5Z'], ['c', 'M50 74V77C48 81 44 81.5 41 79.5M50 77C52 81 56 81.5 59 79.5', { w: 2 }] ] },
    bee: { g: '#2f7f74', a: '#f9b62f', b: '#f3f4e6', c: '#2a180d', layers: [
      ['b', 'M46 43C38 26 20 16 13 24C7 34 26 48 45 47Z', { m: 1 }], ['b', 'M45 48C31 47 18 55 21 63C26 70 40 61 47 52Z', { m: 1 }],
      ['c', 'M47 26C46 20 42 16 37 15M53 26C54 20 58 16 63 15', { w: 2.6 }], ['c', O(50, 30, 8.5, 7.5)],
      ['a', 'M50 36C59 36 63 41 62 47C67 51 67 62 63 70C60 77 54 83 50 88C46 83 40 77 37 70C33 62 33 51 38 47C37 41 41 36 50 36Z'],
      ['c', 'M36.5 50C45 54.5 55 54.5 63.5 50C65 53 65.5 55 65.4 57.5C55 62.5 45 62.5 34.6 57.5C34.5 55 35 53 36.5 50ZM35.6 65C45 70 55 70 64.4 65C64 68 63 71 61 74C54 77.5 46 77.5 39 74C37 71 36 68 35.6 65Z'] ] },
    tortoise: { g: '#c08a35', a: '#2f6b4a', b: '#8fb866', c: '#173a28', layers: [
      ['b', 'M70 60C74 58 74 50 75 44C76 36 83 33 88 37C93 42 91 50 85 52C83 60 80 66 72 69Z'],
      ['b', 'M24 62H40L39 77C39 80 27 80 27 77ZM58 62H74L72 77C72 80 60 80 60 77Z'], ['b', 'M20 62C14 62 11 66 9 70C15 71 20 70 24 67Z'],
      ['a', 'M16 63C16 40 31 26 47 26C63 26 78 40 78 63C78 67 74 69 70 69H24C20 69 16 67 16 63Z'],
      ['b', 'M47 32L58 39V50L47 57L36 50V39Z'], ['b', 'M31 41V52L21 57C22 50 25 45 31 41ZM63 41V52L73 57C72 50 69 45 63 41ZM45 61L34 54.5L24 60V63H45ZM49 61L60 54.5L70 60V63H49Z'],
      ['c', O(84, 42, 2)] ] },
    cat: { g: '#e06a4c', a: '#241c26', b: '#c9566b', c: '#f8c93f', d: BONE, light: true, layers: [
      ['a', 'M20 18C28 21 35 26 40 32C46 30 54 30 60 32C65 26 72 21 80 18C83 30 83 42 80 54C77 71 65 82 50 82C35 82 23 71 20 54C17 42 17 30 20 18Z'],
      ['b', 'M25 25C29 27 33 30 35 34C31 36 28 39 26 43C24 37 24 31 25 25Z', { m: 1 }],
      ['c', 'M27 51C32 43 42 44 45 54C39 59 31 59 27 51Z'], ['a', 'M36.5 46C39 49 39 55 36.8 57.5C34.4 55 34.2 49 36.5 46Z'],
      ['c', 'M56 53C61 58 69 57 73 50', { w: 3.4 }], ['b', 'M45.5 63H54.5C54.5 66 52 68 50 69C48 68 45.5 66 45.5 63Z'],
      ['d', 'M50 68V71C48 75 44 75 41 73M50 71C52 75 56 75 59 73', { w: 1.7 }], ['d', 'M33 66L15 62M33 70L16 72M67 66L85 62M67 70L84 72', { w: 1.6 }] ] },
    hawk: { g: '#28497c', a: '#f2e4c8', b: '#8a4c26', c: '#1b1210', d: GILT, layers: [
      ['a', 'M18 82C15 58 20 33 38 22C52 14 67 19 73 32L70 52C64 54 61 59 63 66C65 73 68 78 73 83L63 79L57 87L49 80L40 87L32 80L24 86Z'],
      ['b', 'M18 82C15 58 20 33 38 22C50 15 63 18 70 27C58 26 50 32 46 41C41 52 42 66 32 80L24 86Z'],
      ['d', 'M69 31C82 29 92 41 86 60C83 54 78 51 70 52C63 51 62 34 69 31Z'], ['c', 'M80 35C89 41 91 50 86 60C84.5 57 83 55 81 53.5C83 47 83 41 80 35Z'],
      ['b', 'M59 47C61 57 58 66 51 72C50 63 51 54 54 46Z'], ['c', O(60, 38.5, 5.4)], ['d', O(61, 38, 2)], ['c', 'M47 30C55 28 64 31 70 36', { w: 4 }] ] },
    fox: { z: 0.9, g: '#1f5e4d', a: '#ee7a2c', b: '#fbeed6', c: '#25130d', d: '#ffffff', layers: [
      ['a', 'M13 13C26 17 36 25 41 33C47 31 53 31 59 33C64 25 74 17 87 13C90 30 88 45 82 56C74 68 59 75 50 89C41 75 26 68 18 56C12 45 10 30 13 13Z'],
      ['c', 'M18.5 20C27 24 33 29 36 35C31 38 26 43 23 49C19 41 17 30 18.5 20Z', { m: 1 }],
      ['b', 'M18 56C30 51 42 57 46 70L50 89C41 75 26 68 18 56Z', { m: 1 }],
      ['c', 'M29 48C34 45 42 47 45 55.5C39 58.5 31 56 29 48Z', { m: 1 }], ['d', O(39, 50.5, 1.5) + O(62.4, 50.5, 1.5)], ['c', 'M42.5 80C45 76.5 55 76.5 57.5 80C57 85.5 53 90 50 91C47 90 43 85.5 42.5 80Z'] ] },
    owl: { g: '#4b3a86', a: '#a9723c', b: '#f7e6c0', c: '#1f130c', d: GILT, layers: [
      ['a', 'M22 15C30 22 39 25 50 25C61 25 70 22 78 15C83 28 82 42 81 54C80 74 67 87 50 87C33 87 20 74 19 54C18 42 17 28 22 15Z'],
      ['b', 'M50 58C62 58 69 64 68 71C66 80 59 87 50 87C41 87 34 80 32 71C31 64 38 58 50 58Z'],
      ['c', 'M40 69L43 72L46 69M47 75L50 78L53 75M54 69L57 72L60 69', { w: 2.2 }],
      ['b', O(35, 44, 14.5), { m: 1 }], ['d', O(35, 44, 14.5), { m: 1, w: 3.4 }], ['c', O(36.5, 44, 7), { m: 1 }], ['b', O(39, 41.5, 2.2)], ['b', O(66, 41.5, 2.2)],
      ['d', 'M50 47C53 50 55 53 55 57L50 66L45 57C45 53 47 50 50 47Z'] ] },
    lion: { z: 0.96, g: '#8e1f31', a: '#f7c757', b: '#8f4212', c: '#3a1408', d: '#fff1d2', e: '#cf7a22', layers: [
      ['b', petals(17, 30, 46, 50, 0.84, 0.62)], ['e', petals(15, 25, 39, 50, 0.86, 0.6)], ['a', 'M33 37C25 37 22 31 24 26C30 23 37 26 39 31Z', { m: 1 }], ['b', 'M33 34C29 34 27.5 31 28 29C31 28 34.5 29.5 35.5 32Z', { m: 1 }],
      ['a', 'M50 25C60 25 68 31 70 42C71 51 66 57 65 64C64 74 57 81 50 81C43 81 36 74 35 64C34 57 29 51 30 42C32 31 40 25 50 25Z'],
      ['e', 'M50 26C53 32 53 42 54 55H46C47 42 47 32 50 26Z'], ['d', 'M50 60C58 58 64 63 64 69C63 77 56 81 50 81C44 81 37 77 36 69C36 63 42 58 50 60Z'],
      ['c', 'M33.5 47C37 43 43.5 44 46 50C41 52.5 36 51.5 33.5 47Z', { m: 1 }], ['d', O(41, 47.4, 1.6) + O(60.6, 47.4, 1.6)], ['c', 'M32.5 42.5C37 38.5 42.5 39.5 46.5 44', { m: 1, w: 2.4 }],
      ['c', 'M40.5 57C46 55 54 55 59.5 57C59.5 62 54.5 66.5 50 68C45.5 66.5 40.5 62 40.5 57Z'], ['c', 'M50 67V71C47 75.5 42.5 75 39.5 73M50 71C53 75.5 57.5 75 60.5 73', { w: 2.3 }], ['b', 'M44.5 80C47 81.5 53 81.5 55.5 80L50 90Z'] ] },
    // Achievements.
    first: { g: '#1f6d5a', a: BONE, b: GILT, c: INK, layers: [
      ['b', 'M30 74C20 66 16 52 20 38', { w: 2.4, m: 1 }],
      ['b', 'M20 40C14 37 13 31 15 27C20 29 22 34 20 40ZM19 51C12 50 10 45 10 40C16 41 19 45 19 51ZM22 62C15 63 11 59 10 55C16 54 20 57 22 62ZM28 72C22 75 17 73 15 69C20 67 25 68 28 72ZM22 46C27 42 27 37 25 33C21 36 20 41 22 46ZM22 57C28 54 29 49 28 44C23 47 21 52 22 57ZM27 67C33 65 34 60 34 55C28 57 26 62 27 67Z', { m: 1 }],
      ['a', 'M55 22V68H62V75H40V68H46V36L38 40V32C44 30 47 27 49 22Z'] ] },
    gammon: { g: '#2f5a8f', a: BONE, b: '#b3283a', c: INK, d: BONE, layers: [
      ['a', O(40, 41, 22)], ['c', O(40, 41, 14.5), { w: 2.2 }], ['b', O(60, 60, 22)], ['d', O(60, 60, 14.5), { w: 2.2 }] ] },
    backgammon: { g: '#5b2f72', a: BONE, b: '#b3283a', c: INK, d: GILT, layers: [
      ['a', O(50, 34, 18.5)], ['c', O(50, 34, 12), { w: 2 }], ['b', O(33, 61, 18.5)], ['a', O(33, 61, 12), { w: 2 }], ['d', O(67, 61, 18.5)], ['c', O(67, 61, 12), { w: 2 }] ] },
    prime: { g: '#35618a', a: '#d9764a', b: BONE, c: '#4a1d10', layers: [
      ['a', 'M18 30H30V38H40V30H60V38H70V30H82V78H18Z'], ['b', 'M16 78H84V84H16Z'],
      ['c', 'M18 48H82M18 58H82M18 68H82M34 48V58M50 38V48M66 48V58M26 58V68M42 58V68M58 58V68M74 58V68M34 68V78M50 68V78M66 68V78', { w: 2.2 }] ] },
    closeout: { g: '#6a3f1f', a: GILT, b: '#e6e9ec', c: INK, layers: [
      ['b', 'M33 50V37C33 27 40 20 50 20C60 20 67 27 67 37V50', { w: 7.5 }], ['a', 'M26 46H74C77 46 78 48 78 50V77C78 80 76 82 73 82H27C24 82 22 80 22 77V50C22 48 23 46 26 46Z'],
      ['c', 'M50 55A6 6 0 0 1 53.5 66L55.5 75H44.5L46.5 66A6 6 0 0 1 50 55Z'] ] },
    comeback: { g: '#7b2447', a: BONE, b: GILT, c: INK, layers: [
      ['a', 'M17 30L38 66L50 52L74 30', { w: 8.5 }], ['b', 'M60 19L86 17L84 43L76 35L69 27Z'], ['b', 'M20 80H80', { w: 4.5 }] ] },
    shield: { g: '#274d8c', a: BONE, b: '#c23a3a', c: INK, layers: [
      ['a', 'M50 15C59 21 69 24 80 24C81 49 74 74 50 87C26 74 19 49 20 24C31 24 41 21 50 15Z'], ['b', 'M50 24C57 28 64 31 72 32C72.4 39 72 46 70.5 52H50ZM29.5 52H50V77C39 70 32 62 29.5 52Z'] ] },
    target: { z: 0.94, g: '#1f6b72', a: BONE, b: '#c8323c', c: '#4b2a14', d: GILT, layers: [
      ['a', O(46, 54, 31)], ['b', O(46, 54, 24)], ['a', O(46, 54, 16.5)], ['b', O(46, 54, 9)], ['c', 'M46 54L76 24', { w: 3.8 }], ['d', 'M70 30L71 18L81 9L82 18L91 19L82 29Z'] ] },
    star: { g: '#2b3f8f', a: GILT, b: '#fbe3a0', c: INK, layers: [
      ['a', 'M50 11L61.5 36.5L89 39.5L68.5 58L74.5 85.5L50 71.5L25.5 85.5L31.5 58L11 39.5L38.5 36.5Z'], ['b', 'M50 11L50 52L38.5 36.5ZM89 39.5L50 52L61.5 36.5ZM74.5 85.5L50 52L68.5 58ZM25.5 85.5L50 52L50 71.5ZM11 39.5L50 52L31.5 58Z'] ] },
    cube: { g: '#8a2130', a: BONE, b: '#cdb68a', c: '#4a0f14', layers: [
      ['b', 'M27 27H73C77 27 79 29 79 33V77C79 81 77 83 73 83H27C23 83 21 81 21 77V33C21 29 23 27 27 27Z'], ['a', 'M27 18H73C77 18 79 20 79 24V70C79 74 77 76 73 76H27C23 76 21 74 21 70V24C21 20 23 18 27 18Z'], ['c', '', { t: '64', s: 44, y: 47 }] ] },
    coins: { g: '#24644a', a: GILT, b: '#fbe09a', c: '#7a4a10', layers: [
      ['a', 'M22 62V73C22 79 34 84 50 84C66 84 78 79 78 73V62ZM22 46V58C22 64 34 69 50 69C66 69 78 64 78 58V46ZM22 30V42C22 48 34 53 50 53C66 53 78 48 78 42V30Z'],
      ['c', 'M22 44C24 50 36 54 50 54C64 54 76 50 78 44M22 60C24 66 36 70 50 70C64 70 76 66 78 60', { w: 2.4 }], ['b', O(50, 29, 28, 12)], ['a', O(50, 29, 19, 7)] ] },
    dice: { g: '#3b7046', a: BONE, b: '#b22a36', c: INK, d: BONE, layers: [
      ['b', 'M55 14L84 24C87 25 88 28 87 30L78 57C77 60 74 61 72 60L47 51Z'], ['d', O(72, 30, 3.6) + O(68, 47, 3.6)],
      ['a', 'M22 35L51 31C54 31 57 33 57 36L61 68C61 71 59 74 56 74L25 78C22 78 19 76 19 73L15 42C15 39 18 36 22 35Z'],
      ['c', O(27, 45, 3.7) + O(47, 42.5, 3.7) + O(38, 54.5, 3.7) + O(29.5, 66.5, 3.7) + O(49.5, 64, 3.7)] ] },
    streak: { g: '#35285f', a: '#f0672b', b: '#ffcf4d', c: INK, layers: [
      ['a', 'M52 10C56 24 74 34 77 54C80 74 67 88 50 88C33 88 21 75 23 57C24 47 30 41 33 32C38 36 41 41 41 46C49 38 53 25 52 10Z'], ['b', 'M52 45C54 54 64 58 64 70C64 80 58 86 50 86C42 86 36 80 36 71C36 64 40 61 42 55C45 58 46 61 47 63C50 58 52 52 52 45Z'] ] },
    hundred: { g: '#a3582a', a: BONE, b: GILT, c: INK, layers: [
      ['a', '', { t: '100', s: 46, y: 50 }], ['b', 'M22 72H78M32 80H68', { w: 4 }], ['b', 'M50 11L52.9 18.5L61 19L54.7 24.2L56.8 32L50 27.6L43.2 32L45.3 24.2L39 19L47.1 18.5Z'] ] },
    book: { g: '#7d2635', a: BONE, b: '#d9b98a', c: '#5a3a22', d: GILT, layers: [
      ['d', 'M13 30H87V76C74 74 60 76 50 81C40 76 26 74 13 76Z'], ['a', 'M50 33C42 26 30 24 18 25V70C30 69 42 71 50 77Z', { m: 1 }], ['b', 'M50 33C47 30 44 28.5 41 27.5V71.8C44 73 47 74.6 50 77Z'],
      ['c', 'M24 36C30 36 34 37 38 39M24 46C30 46 34 47 38 49M24 56C30 56 34 57 38 59', { m: 1, w: 2.4 }] ] },
    seal: { g: '#2d5f7e', a: '#c22f3b', b: GILT, c: BONE, light: true, layers: [
      ['b', 'M36 56L25 88L38 82L46 91L52 62ZM64 56L75 88L62 82L54 91L48 62Z'], ['a', petals(12, 25, 32, 42)], ['a', O(50, 42, 26)], ['b', O(50, 42, 20), { w: 2 }], ['c', 'M39 42L47 50L62 34', { w: 5.6 }] ] },
    compass: { g: '#23506b', a: BONE, b: '#e0483f', c: INK, d: GILT, layers: [
      ['d', O(50, 50, 32), { w: 4 }], ['d', 'M50 12V22M50 78V88M12 50H22M78 50H88', { w: 4 }], ['b', 'M69 26L57 57L43 43Z'], ['a', 'M31 74L43 43L57 57Z'], ['c', O(50, 50, 4)] ] },
    crown: { z: 0.9, g: '#5d2a7a', a: GILT, b: '#c8323c', c: '#6d3f0c', d: BONE, layers: [
      ['a', 'M18 68L12 32L32 47L50 20L68 47L88 32L82 68Z'], ['a', 'M20 72H80V81H20Z'], ['a', O(12, 29, 5) + O(50, 17, 5.5) + O(88, 29, 5)], ['b', 'M50 50L57 58L50 66L43 58Z'], ['d', O(31, 60, 3.6), { m: 1 }] ] },
    scales: { g: '#3f6b3a', a: GILT, b: BONE, c: INK, layers: [
      ['a', 'M50 18V78M22 30H78', { w: 4.6 }], ['a', O(50, 18, 5.5) + 'M34 84C34 78 42 76 50 76C58 76 66 78 66 84Z'], ['a', 'M24 31L13 56M24 31L35 56', { m: 1, w: 2 }], ['b', 'M10 55H38C38 64 32 69 24 69C16 69 10 64 10 55Z', { m: 1 }] ] },
    // Tournaments.
    trophy: { g: '#1b5a73', a: GILT, b: '#fbe3a0', c: '#6d3f0c', d: BONE, layers: [
      ['a', 'M31 25H19C18 41 25 50 37 51', { w: 5, m: 1 }], ['a', 'M29 17H71C72 41 67 56 55 60V69H45V60C33 56 28 41 29 17Z'], ['b', 'M29 17H42C41 38 43 52 50 61C35 58 28 42 29 17Z'], ['a', 'M36 69H64V76H36Z'], ['d', 'M31 76H69V85H31Z'] ] },
    podium: { z: 0.88, g: '#7a4a1e', a: GILT, b: BONE, c: '#4a2a10', d: '#c8323c', layers: [
      ['a', 'M35 46H65V83H35Z'], ['b', 'M10 59H33V83H10ZM67 66H90V83H67Z'], ['c', '', { t: '1', s: 27, y: 64 }], ['d', O(50, 32, 10)], ['b', O(21.5, 47, 9) + O(78.5, 54, 9)], ['b', O(50, 32, 5), { w: 1.8 }], ['d', O(21.5, 47, 4.500) + O(78.5, 54, 4.500), { w: 1.8 }] ] },
    plate: { g: '#3c4f78', a: '#dfe5ea', b: '#aeb8c4', c: '#39424e', d: GILT, layers: [
      ['d', 'M24 84H76L69 70H31Z'], ['a', petals(16, 35, 38, 46)], ['b', O(50, 46, 28)], ['a', O(50, 46, 21)], ['c', O(50, 46, 21), { w: 1.8 }], ['c', 'M50 31L54.700 41.600L66 42.800L57.500 50.300L60 61.500L50 55.700L40 61.500L42.500 50.300L34 42.800L45.300 41.600Z'] ] },
    laurel: { g: '#22603f', a: GILT, b: '#fbe3a0', c: INK, d: BONE, layers: [
      ['a', 'M46 84C27 80 16 63 20 40', { w: 2.600, m: 1 }],
      ['a', 'M20 41C14 37 13 30 16 24C22 27 24 35 20 41ZM19 54C12 52 9 46 9 40C16 41 20 47 19 54ZM23 66C15 66 10 61 9 55C16 54 22 59 23 66ZM31 76C24 79 17 75 14 70C21 67 28 69 31 76ZM43 84C37 89 29 87 25 83C31 78 38 79 43 84Z', { m: 1 }],
      ['b', 'M21 47C27 44 29 38 27 32C21 36 19 41 21 47ZM22 59C29 58 32 52 32 46C25 48 22 53 22 59ZM28 70C35 70 39 65 39 59C32 60 28 64 28 70ZM38 80C45 81 50 77 51 71C44 70 39 74 38 80Z', { m: 1 }],
      ['d', 'M50 20L54.700 30.600L66 31.800L57.500 39.300L60 50.500L50 44.700L40 50.500L42.500 39.300L34 31.800L45.300 30.600Z'] ] },
    hourglass: { g: '#8a5426', a: BONE, b: GILT, c: INK, layers: [
      ['a', 'M31 22H69C69 38 62 44 55 50C62 56 69 62 69 78H31C31 62 38 56 45 50C38 44 31 38 31 22Z'], ['b', 'M36 34H64C61 41 55 45 50 50C45 45 39 41 36 34ZM50 58C56 61 63 67 64 77H36C37 67 44 61 50 58Z'], ['b', 'M50 50V62', { w: 2.4 }],
      ['b', 'M26 14H74C76 14 77 16 77 18C77 21 76 23 74 23H26C24 23 23 21 23 18C23 16 24 14 26 14ZM26 77H74C76 77 77 79 77 82C77 84 76 86 74 86H26C24 86 23 84 23 82C23 79 24 77 26 77Z'] ] },
  };
  const TIERS = { bronze: ['#7a3d1c', '#a85c30', '#c67a47', '#e0a074', '#f3c9a6'], silver: ['#7d858e', '#a5adb6', '#c6ccd3', '#dfe4e9', '#f8fafc'], gold: ['#9a6714', '#c98f27', '#e6b545', '#f5d079', '#fdebb8'] };

  // The emblem alone on a clear canvas. mono draws it as a plain cut-out, for the unearned socket and for engraving.
  function emblem(E, N, mono) {
    const c = make(N, N), g = c.getContext('2d'), k = N / 100, line = Math.max(0.6, 1.1 / k);
    g.scale(k, k); g.lineCap = 'round'; g.lineJoin = 'round';
    if (E.z) { g.translate(50, 50); g.scale(E.z, E.z); g.translate(-50, -50); }
    const lay = (d, o, style) => {
      g.fillStyle = g.strokeStyle = style;
      if (o.t) { g.font = `700 ${o.s}px ${NUMERAL}`; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillText(o.t, 50, o.y + o.s * 0.33); return; }
      const p = once('path|' + d, () => new Path2D(d));
      for (let i = 0; i <= (o.m ? 1 : 0); i++) {
        g.save(); if (i) { g.translate(100, 0); g.scale(-1, 1); }
        if (o.w) { g.lineWidth = Math.max(o.w, line * 1.1); g.stroke(p); } else g.fill(p);
        g.restore();
      }
    };
    for (const [role, d, o = {}] of E.layers) {
      if (mono) { g.globalCompositeOperation = role === 'c' ? 'destination-out' : 'source-over'; lay(d, o, role === 'b' ? 'rgba(255,255,255,.75)' : '#ffffff'); continue; }
      if (role !== 'c' && !o.w) {          // each piece is let into the ground: dark on the near edge, a glint on the far one
        const e = Math.min(1.1, line);
        g.save(); g.translate(-e * 0.6, -e * 0.8); lay(d, o, 'rgba(0,0,0,.42)'); g.restore();
        g.save(); g.translate(e * 0.5, e * 0.7); lay(d, o, 'rgba(255,255,255,.3)'); g.restore();
      }
      lay(d, o, E[role]);
    }
    if (!mono) {
      g.globalCompositeOperation = 'source-atop';
      const gr = g.createLinearGradient(18, 12, 82, 90);
      gr.addColorStop(0, 'rgba(255,250,235,.26)'); gr.addColorStop(0.45, 'rgba(255,250,235,0)'); gr.addColorStop(1, 'rgba(30,8,0,.26)');
      g.fillStyle = gr; g.fillRect(-10, -10, 120, 120);
    }
    return c;
  }
  function tint(c, colour) { const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = css(colour); g.fillRect(0, 0, c.width, c.height); return c; }
  // The turned disc under an emblem, without its ground colour: opaque where there is metal or bone, elsewhere only light and
  // shade, so one disc per size and tier serves every colour. Rims differ in shape as well as metal: plain has a bone line,
  // bronze is smooth, silver is reeded, gold wears laurel.
  function blank(N, dpr, tier) {
    const R = N / 2, metal = TIERS[tier], lut = metal && ramp(even(...metal)), bone = rgb('#f0dfb8'), edge = metal && blend(metal[0], '#000000', 0.55), one = [0, 0, 0, 0], two = [0, 0, 0, 0];
    const enamel = { gloss: 0.7, sheen: 0.22 }, turned = { gloss: 0.8, sheen: 0.2, metal: 0.8, warm: tier === 'silver' ? 0.01 : 0.6 };
    const ringW = Math.max(0.014, (0.55 * dpr) / R), edgeW = Math.max(0.03, dpr / R), inner = 0.8, bump = (r, c, w, k) => { const q = (r - c) / w; return k * q * Math.exp(-q * q); };
    const c = render(N, N, (d, k, px, py, ss) => {
      const x = (px - R) / R, y = (py - R) / R, r = Math.sqrt(x * x + y * y) + 1e-6, a = clamp((1 - r) * R * ss + 0.5);
      if (a <= 0) return;
      const over = Math.max(0, (r - 0.93) / 0.07), wall = (r - inner + 0.012) / 0.028, e = smooth(1 - edgeW, 1 - edgeW * 0.3, r) * 0.8, solid = metal ? smooth(inner - 0.6 / R, inner + 0.6 / R, r) : 1 - smooth(ringW, ringW + 0.8 / R, Math.abs(r - 0.885));
      let s = (-1.4 * over) / Math.sqrt(1.03 - over * over) + 1.1 * Math.exp(-wall * wall) + (r < inner ? r * 0.12 : 0), tone = 1;
      if (metal && tier !== 'silver') { s += bump(r, tier === 'gold' ? 0.83 : 0.9, 0.012, 0.5); if (tier === 'gold' && r > 0.83 && r < 0.965) tone = 0.62; }
      if (tier === 'silver' && r > 0.88) tone = 0.8 + 0.34 * Math.cos(Math.atan2(y, x) * 40);
      const sx = (x * s) / r, sy = (y * s) / r;
      C[0] = C[1] = C[2] = 0; light(one, 0, enamel, x, y, sx, sy, 1, 0);
      C[0] = C[1] = C[2] = 100; light(two, 0, enamel, x, y, sx, sy, 1, 0);
      const spec = one[1], shade = Math.max(0, 1 - ((two[1] - spec) / 100) * (metal ? 1 : 1 - e));    // light added and light lost
      let alpha = shade * (1 - solid) + solid;
      if (solid > 0) {
        const j = metal ? ((0.35 + 0.3 * PATTERN.stone(x * 0.7, y * 0.7)) * 1023 | 0) * 3 : 0;
        for (let i = 0; i < 3; i++) C[i] = metal ? mix(lut[j + i] * tone, edge[i], e) : bone[i];
        light(two, 0, metal ? turned : enamel, x, y, sx, sy, 1, (x * 0.604 + y * 0.797) / r);
      }
      alpha = Math.max(alpha, 0.004);
      for (let i = 0; i < 3; i++) d[k + i] = (Math.min(spec, shade * 255) * (1 - solid) + (solid > 0 ? two[i] * solid : 0)) / alpha;
      d[k + 3] = alpha * a * 255;
    });
    if (tier === 'gold') {                 // two laurel branches rising from a knot at the foot
      const g = c.getContext('2d'), leaf = once('leaf', () => new Path2D('M-0.085 0Q-0.02 -0.05 0.085 0Q-0.02 0.05 -0.085 0Z'));
      g.setTransform(R, 0, 0, R, R, R);
      for (const m of [1, -1]) for (let i = 0; i < 11; i++) for (const q of [-1, 1]) {
        g.save(); g.rotate(Math.PI / 2 - m * (0.17 + i * 0.262)); g.translate(0.898 + q * 0.026, 0); g.rotate(-m * (Math.PI / 2 - q * 0.42));
        g.save(); g.translate(0.008, 0.012); g.fillStyle = 'rgba(70,36,0,.55)'; g.fill(leaf); g.restore();
        g.fillStyle = q < 0 ? '#f0c45a' : '#ffe9ad'; g.fill(leaf); g.restore();
      }
      g.beginPath(); g.arc(0, 0.898, 0.042, 0, TAU); g.fillStyle = '#fff0c0'; g.fill(); g.strokeStyle = 'rgba(80,42,0,.7)'; g.lineWidth = 0.012; g.stroke();
      g.setTransform(1, 0, 0, 1, 0, 0);
    }
    return c;
  }
  function medal(kind, size, { dpr = 2, tier = 'plain', dim = false } = {}) {
    const N = Math.max(12, Math.round(size * dpr)), E = EMBLEMS[kind] || EMBLEMS.star;
    return sprite(`m|${kind}|${N}|${dpr}|${dim ? 'dim' : tier}`, () => {
      const c = make(N, N), g = c.getContext('2d'), n = Math.round(N * 0.85), o = (N - n) / 2;
      const R = N / 2, w = Math.max(dpr * 0.8, N * 0.016), disc = (r, style) => { g.beginPath(); g.arc(R, R, r, 0, TAU); g.fillStyle = style; g.fill(); };
      if (!dim) {
        if (tier === 'plain') disc(R - 0.5, css(blend(E.g, '#000000', 0.5)));
        disc(R * 0.8, E.g);
        g.globalCompositeOperation = 'source-atop'; g.globalAlpha = 0.45; g.drawImage(clouds(), 30, 60, 90, 90, 0, 0, N, N);
        g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
        g.drawImage(sprite(`b|${tier}|${N}|${dpr}`, () => blank(N, dpr, tier)), 0, 0); g.drawImage(emblem(E, n), o, o);
        return c;
      }
      const hole = g.createRadialGradient(R * 1.12, R * 1.18, R * 0.55, R, R, R);
      hole.addColorStop(0, 'rgba(0,0,0,.2)'); hole.addColorStop(0.8, 'rgba(0,0,0,.3)'); hole.addColorStop(1, 'rgba(0,0,0,.52)');
      disc(R - w, hole);
      const lip = g.createLinearGradient(R * 0.4, R * 0.3, R * 1.6, R * 1.7);
      lip.addColorStop(0, 'rgba(0,0,0,.45)'); lip.addColorStop(0.5, 'rgba(128,128,128,.12)'); lip.addColorStop(1, 'rgba(255,255,255,.34)');
      g.beginPath(); g.arc(R, R, R - w / 2, 0, TAU); g.strokeStyle = lip; g.lineWidth = w; g.stroke();
      g.globalAlpha = 0.2; g.drawImage(emblem(E, n, true), o, o);
      return c;
    });
  }

  // ---------------------------------------------------------------- canvases the page asks for
  function fit(canvas, w, h, dpr, style) {
    canvas.width = Math.max(1, Math.round(w * dpr)); canvas.height = Math.max(1, Math.round(h * dpr));
    if (style && canvas.style) { canvas.style.width = w + 'px'; canvas.style.height = h + 'px'; }
    const g = canvas.getContext('2d');
    g.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0); g.imageSmoothingQuality = 'high';
    return g;
  }

  function drawBoard(canvas, geo, boardKey, { dpr = 2, numbers = true, numbersFor = 'bottom' } = {}) {
    const g = fit(canvas, geo.w, geo.h, dpr, true);
    g.imageSmoothingQuality = 'low';     // the textures are painted near final size, so the quick filter is enough
    paintBoard(g, geo, board(boardKey), dpr, { numbers, numbersFor });
    return canvas;
  }

  function table(canvas, boardKey, w, h, { dpr = 1 } = {}) {
    const B = board(boardKey), U = B.ui, g = fit(canvas, w, h, dpr, false);
    g.fillStyle = U.table; g.fillRect(0, 0, w, h);
    if (B.flat) return canvas;
    if (B.cloth === 'malachite') { g.beginPath(); g.rect(0, 0, w, h); const k = Math.max(1.3, w / 1100); g.save(); g.scale(k, k); g.fillStyle = g.createPattern(once('malachite', malachite), 'repeat'); g.fill(); g.restore(); }
    const [kind, depth] = { malachite: [], felt: ['baize', 0.3], velvet: ['baize', 0.2], linen: ['linen', 0.22], girih: ['baize', 0.18] }[B.cloth];
    if (kind) { g.beginPath(); g.rect(0, 0, w, h); fill(g, material({ kind, colour: U.table, depth }), 0, 0, false); }
    if (B.cloth === 'girih') girih(g, w, h, U);
    g.globalAlpha = 0.4; g.drawImage(clouds(), 0, 0, w, h); g.globalAlpha = 1;
    const pool = (colour, r, alpha) => {    // a round wash of colour, eased so no edge shows
      const gr = g.createRadialGradient(w * 0.4, h * 0.2, 0, w * 0.4, h * 0.2, Math.hypot(w, h) * r);
      for (let i = 0; i <= 12; i++) gr.addColorStop(i / 12, css(colour, alpha(smooth(0, 1, i / 12))));
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    };
    pool(rgb(U.table).map((v) => Math.min(255, v * 1.5 + 8)), 0.62, (t) => 0.42 * (1 - t));
    pool(U.table2, 0.92, (t) => 0.94 * t);
    return canvas;
  }
  function malachite() {                  // banded green stone, the bands closing around a few eyes
    const n = 512, a = noise(n, n, 3, 3, 4, 371, 0.42), b = noise(n, n, 9, 9, 3, 372);
    return paint(n, n, even('#063a2d', '#084837', '#0a5442', '#0d614c', '#12705a'), (x, y, i) => { const p = a[i] * 9 + b[i] * 0.35; return 0.5 + Math.sin(p * TAU) * 0.2 + Math.sin(p * TAU * 2.7 + 1) * 0.1 + b[i] * 0.05; });
  }
  function girih(g, w, h, U) {            // eight-point stars and the crosses between them, tone on tone
    const s = 84, r = s / 2, all = (fn) => { g.beginPath(); for (let y = 0; y < h + s; y += s) for (let x = 0; x < w + s; x += s) fn(x, y); };
    const star = (x, y, r1, o) => { for (let i = 0; i <= 16; i++) { const a = (i * Math.PI) / 8, q = i % 2 ? r1 * 0.765 : r1; g[i ? 'lineTo' : 'moveTo'](x + o + Math.cos(a) * q, y + o + Math.sin(a) * q); } };
    all((x, y) => star(x, y, r, 0)); g.fillStyle = css(U.table2, 0.2); g.fill();
    for (const [o, c, k] of [[0.9, css(U.table2, 0.55), 1.4], [0, css(rgb(U.table).map((v) => Math.min(255, v * 1.5 + 22)), 0.55), 1]]) {
      g.strokeStyle = c; g.lineWidth = k;
      all((x, y) => { star(x, y, r, o); star(x, y, r * 0.8, o); star(x + r, y + r, r * 0.3, o); }); g.stroke();
    }
  }

  // The lower left corner of a board with a few checkers on it.
  function thumb(canvas, boardKey, setKey, w, h, { dpr = 2 } = {}) {
    const g = fit(canvas, w, h, dpr, true), geo = root.BG.Geo.layout(700, 520, { tall: true }), k = w / (geo.left.x + geo.cw * 4.75), res = dpr * k;
    g.setTransform(res, 0, 0, res, 0, (h / k - geo.h) * res);
    paintBoard(g, geo, board(boardKey), res, { numbers: false });
    for (const [i, side, n] of [[11, 1, 2], [10, 0, 3], [9, 1, 1], [8, 0, 1]]) for (let j = 0; j < n; j++) {
      const p = geo.points[i], r = geo.d / 2;
      g.save(); g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 5 * res; g.shadowOffsetX = 1.8 * res; g.shadowOffsetY = 2.8 * res;
      g.drawImage(checker(setKey, side, geo.d * k, { dpr }), p.x - r, p.y - (j + 1) * geo.d, geo.d, geo.d); g.restore();
    }
    return canvas;
  }

  // The back of a trophy cabinet: cloth in the board's own colour behind `rows` evenly spaced shelves in the board's frame material.
  function cabinet(canvas, boardKey, w, h, { rows = 3, dpr = 2 } = {}) {
    const B = board(boardKey), U = B.ui, F = B.frame, g = fit(canvas, w, h, dpr, true), px = 1 / dpr, mat = material(F.mat), row = h / rows, lip = clamp(row * 0.1, 7, 14), side = clamp(w * 0.016, 5, 11);
    const back = blend(U.panel, U.table, 0.35);
    g.imageSmoothingQuality = 'low';
    g.fillStyle = css(back); g.fillRect(0, 0, w, h);
    if (!B.flat) { g.beginPath(); g.rect(0, 0, w, h); fill(g, material({ kind: 'baize', colour: `#${back.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`, depth: 0.2 }), 0, 0, false); }
    const slab = (n) => (mat.wood ? [(n * 37) % 100, 10 + (n * 61) % 440] : [n * 83, n * 57]);
    for (let i = 0; i < rows; i++) {
      const y = i * row, s = y + row - lip;
      if (!B.flat) {
        const pool = g.createRadialGradient(w * 0.4, y + row * 0.3, 0, w * 0.4, y + row * 0.3, Math.max(w * 0.55, row));
        pool.addColorStop(0, css(U.panel2, 0.55)); pool.addColorStop(1, css(U.panel2, 0)); g.fillStyle = pool; g.fillRect(0, y, w, row - lip);
        fade(g, 0, y, 0, y + row * 0.34, '#000000', 0.55, [0, y, w, row * 0.34], 1.8);       // the shelf above keeps the light off
        fade(g, 0, s, 0, s - row * 0.12, '#000000', 0.32, [0, s - row * 0.12, w, row * 0.12]);
      }
      g.beginPath(); g.rect(0, s, w, lip); fill(g, mat, 0, s, false, ...slab(i));
      if (!B.flat) {
        fade(g, 0, s, 0, s + lip * 0.6, F.hi, 0.45 * F.gloss, [0, s, w, lip * 0.6], 1.4); fade(g, 0, s + lip, 0, s + lip * 0.35, F.lo, 0.5, [0, s + lip * 0.35, w, lip * 0.65], 1.2);
        line(g, 0, s + px / 2, w, s + px / 2, css(F.hi, 0.6), px);
        if (F.inlay || F.khatam) { g.fillStyle = css(F.inlay || B.metal); g.fillRect(0, s + lip * 0.42, w, Math.max(1, lip * 0.1)); }
      } else line(g, 0, s, w, s, css(U.line), 1.5);
    }
    for (const x of [0, w - side]) {      // the cabinet's sides
      g.beginPath(); g.rect(x, 0, side, h); fill(g, mat, x, 0, true, ...slab(x ? 5 : 7));
      if (B.flat) continue;
      fade(g, x, 0, x + side, 0, F.hi, 0.3 * F.gloss, [x, 0, side, h]); fade(g, x + side, 0, x, 0, F.lo, 0.45, [x, 0, side, h]);
      if (x) fade(g, x, 0, x - 6, 0, '#000000', 0.25, [x - 6, 0, 6, h]); else fade(g, side, 0, side + 14, 0, '#000000', 0.45, [side, 0, 14, h]);
    }
    return canvas;
  }

  const api = { BOARDS: BOARDS.map(({ key, name, blurb, set, ui, prize }) => ({ key, name, blurb, set, ui, ...(prize && { prize }) })), SETS, drawBoard, checker, checkerEdge, die, cube, table, thumb, medal, cabinet, PRIZES };
  // The same colours, grain, stitching and patterns without the painted light, for the 3D board, which has a light of its own.
  api.parts = { board, material, fill, point, sew, band, hinge, clouds, fade, paintBoard, piece, surface, profile, inlay, PIPS, colour: C, rgb, css, blend, lum, clamp, mix, smooth, make, FACE, NUMERAL };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else (root.BG = root.BG || {}).Art = api;
})(typeof self !== 'undefined' ? self : globalThis);
