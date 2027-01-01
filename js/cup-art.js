// The cups. Each is a turned shape (a profile spun round its axis) in gold,
// silver or bronze, lit by one soft window and a strip light, with a band of
// backgammon points let into the metal in the colour of its event.
(function (root) {
  const TAU = Math.PI * 2, W = 100, H = 136, TILT = 0.15; // the picture in its own units; TILT: how far we look down on it
  const METAL = {
    gold: ['#3b1d02', '#8a560c', '#cf9227', '#f4cb69', '#fffae6'], silver: ['#1f242b', '#66707b', '#a7b0ba', '#dfe5ea', '#ffffff'],
    bronze: ['#2b0f04', '#7a3a18', '#b9683a', '#e5a57a', '#fff0e2'],
  };
  const SHAPES = {
    bowl: { top: 42, p: [[42, 36], [44, 34.6], [52, 34.4], [62, 29], [70, 19], [76, 8], [79, 4.6], [82, 6.4], [85, 4.4], [92, 5.4], [99, 11], [104, 17], [108, 18.5], [112, 18.5]], band: [47, 68, 11], ear: [[33, 50], [48, 44], [49, 62], [27, 64]], w: 1.9 },
    cup: { top: 15, p: [[15, 28], [17, 26.4], [24, 24.6], [40, 24.6], [54, 20.5], [64, 12], [70, 5.4], [75, 3.6], [79, 6.2], [83, 3.6], [91, 4.4], [99, 10], [104, 16.5], [108, 18], [112, 18]], band: [25, 54, 10], ear: [[24, 24], [50, 12], [47, 56], [17, 58]], w: 2.2 },
    goblet: { top: 10, p: [[10, 23], [12, 21.6], [20, 20.6], [36, 22.6], [50, 20.4], [60, 11], [66, 5], [71, 3.1], [75, 5.2], [79, 3.2], [92, 3.6], [100, 9], [105, 16], [108, 17.4], [112, 17.4]], band: [22, 51, 9], ear: [[21, 28], [38, 20], [42, 54], [15, 55]], w: 1.8 },
    urn: { top: null, p: [[2, 0.1], [3, 2.4], [6, 3.3], [9, 2.3], [11, 1.5], [13, 2.6], [17, 9], [22, 19], [24.5, 22.6], [26, 23.4], [27.6, 20.6], [33, 19.4], [44, 24], [54, 22], [64, 12], [70, 5.4], [74, 3.7], [78, 6.2], [82, 3.7], [91, 4.6], [99, 10.5], [104, 17], [108, 18.6], [112, 18.6]], band: [33, 56, 10], ear: [[20, 33], [45, 16], [50, 56], [18, 60]], w: 2.2 },
  };
  const STYLE = { // one shape and one enamel for each event
    garden: ['bowl', '#2f8a4c'], lantern: ['cup', '#bf2b38'], harbour: ['bowl', '#1b76a6'], city: ['goblet', '#77389a'], masters: ['urn', '#1d3f9a'], grand: ['urn', '#17141f'],
  };
  const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const ramps = {};
  const ramp = (m) => ramps[m] || (ramps[m] = (() => { const s = METAL[m].map(rgb), out = []; for (let i = 0; i < 256; i++) { const f = (i / 255) * 4, k = Math.min(3, f | 0), t = f - k; out.push(s[k].map((v, j) => v + (s[k + 1][j] - v) * t)); } return out; })());

  // The profile as a table, smoothed, so a pixel costs one lookup.
  function lathe(p) {
    const y0 = p[0][0], y1 = p[p.length - 1][0], n = Math.ceil((y1 - y0) * 10) + 1, r = new Float32Array(n);
    for (let i = 0, k = 0; i < n; i++) {
      const y = y0 + i / 10;
      while (k < p.length - 2 && y > p[k + 1][0]) k++;
      const a = p[Math.max(0, k - 1)], b = p[k], c = p[k + 1], d = p[Math.min(p.length - 1, k + 2)], t = (y - b[0]) / (c[0] - b[0]), h = c[0] - b[0];
      const m0 = k ? ((c[1] - a[1]) / (c[0] - a[0])) * h : c[1] - b[1], m1 = k < p.length - 2 ? ((d[1] - b[1]) / (d[0] - b[0])) * h : c[1] - b[1], q = t * t, u = q * t;
      r[i] = Math.max(0.05, (2 * u - 3 * q + 1) * b[1] + (u - 2 * q + t) * m0 + (3 * q - 2 * u) * c[1] + (u - q) * m1);
    }
    return { y0, y1, at: (y) => r[clamp(Math.round((y - y0) * 10), 0, n - 1)], slope: (y) => { const i = clamp(Math.round((y - y0) * 10), 2, n - 3); return (r[i + 2] - r[i - 2]) / 0.4; } };
  }
  const PLINTH = lathe([[112, 21], [113.5, 22], [125, 22], [126.5, 23.4], [129.4, 23.4]]);
  // What a mirror turned this way would show, from 0 (dark room) to 1 (the window).
  function room(x, y, z) {
    const rx = 2 * z * x, ry = 2 * z * y, rz = 2 * z * z - 1, up = -ry;
    let v = 0.36 + 0.24 * up - 0.24 * Math.exp(-(((up + 0.08) / 0.2) ** 2)) + 0.16 * Math.max(0, ry);
    v += 0.72 * smooth(0.62, 0.93, rx * -0.58 + ry * -0.5 + rz * 0.64) + 0.36 * smooth(0.78, 0.97, rx * 0.9 + ry * -0.2 + rz * 0.38);
    return clamp(v * (0.72 + 0.28 * z));
  }
  const curve = (c) => Array.from({ length: 33 }, (_, i) => { const t = i / 32, u = 1 - t; return [0, 1].map((k) => u * u * u * c[0][k] + 3 * u * u * t * c[1][k] + 3 * u * t * t * c[2][k] + t * t * t * c[3][k]); });

  function paint(ctx, N, M, style, metal) {
    const [shape, colour] = STYLE[style] || STYLE.lantern, S = SHAPES[shape], body = lathe(S.p), lut = ramp(metal), ink = rgb(colour), ear = curve(S.ear), k = W / N;
    const img = ctx.createImageData(N, M), d = img.data, out = [0, 0, 0, 0], tones = (v, c = 1) => { const q = lut[(v * 255) | 0]; out[0] = q[0] * c; out[1] = q[1] * c; out[2] = q[2] * c; out[3] = 1; };
    const turned = (L, x, Y) => { // height on the axis of the point we see at (x, Y), or NaN beside it
      let y = Y;
      for (let i = 0; i < 6; i++) { const r = L.at(clamp(y, L.y0, L.y1)), q = r * r - x * x; y = Y - TILT * Math.sqrt(Math.max(0, q)); }
      return y >= L.y0 && y <= L.y1 && Math.abs(x) < L.at(y) ? y : NaN;
    };
    const facing = (L, x, y) => { const r = L.at(y), s = L.slope(y), q = Math.sqrt(1 + s * s), nx = x / r; return [nx / q, -s / q, Math.sqrt(Math.max(0, 1 - nx * nx)) / q]; };
    const see = (x, Y) => {
      out[3] = 0;
      if (S.top !== null) { // looking into the bowl
        const R0 = body.at(S.top), a = (x / R0) ** 2 + ((Y - S.top) / (TILT * R0)) ** 2;
        if (a < 1) { const b = Math.sqrt(a); if (b > 0.93) tones(clamp(0.72 - 0.3 * (x / R0))); else tones(clamp(0.1 + 0.3 * smooth(0.1, 1, (Y - S.top) / (TILT * R0) + 0.5) + 0.34 * smooth(0.25, 0.85, x / R0))); return; }
      }
      let y = turned(body, x, Y);
      if (y === y) {
        const [a, b, c] = facing(body, x, y), v = room(a, b, c), [b0, b1, n] = S.band;
        tones(v);
        if (y > b0 - 2 && y < b1 + 2) { // the points, alternately enamel and metal, as on a board
          const u = (Math.asin(clamp(x / body.at(y), -1, 1)) / TAU) * 2 * n + 50.5, f = Math.abs(u - Math.floor(u) - 0.5) * 2, len = (y - b0) / (b1 - b0), edge = 1 - len - f, aa = 0.1;
          if (len > 0) {
            const inside = smooth(0, aa, edge), odd = Math.floor(u) & 1, lit = 0.34 + 0.66 * clamp(-a * 0.45 - b * 0.35 + c * 0.8), gloss = smooth(0.72, 1, v);
            const line = smooth(aa * 2.6, aa * 1.2, Math.abs(edge - aa)) * smooth(1, 0.9, len);
            if (odd) for (let i = 0; i < 3; i++) out[i] += (ink[i] * lit + 190 * gloss - out[i]) * inside;
            else for (let i = 0; i < 3; i++) out[i] *= 1 - 0.16 * inside;
            for (let i = 0; i < 3; i++) out[i] *= 1 - 0.5 * line * (edge > -aa ? 1 : 0);
          }
          if (Math.abs(y - b0) < 0.5) for (let i = 0; i < 3; i++) out[i] *= 0.5;
        }
        return;
      }
      y = turned(PLINTH, x, Y);
      if (y === y) { const [a, b, c] = facing(PLINTH, x, y), v = room(a, b * 0.5, c); for (let i = 0; i < 3; i++) out[i] = [26, 20, 20][i] + 150 * smooth(0.42, 1, v) * [1, 0.96, 0.9][i]; if (y > 123.2 && y < 124.2) tones(clamp(v + 0.2)); out[3] = 1; return; }
      const R1 = 21; if ((x / R1) ** 2 + ((Y - 112) / (TILT * R1)) ** 2 < 1) { out[0] = 62; out[1] = 52; out[2] = 50; out[3] = 1; return; } // top of the plinth
      const ax = Math.abs(x); let best = 1e9, bx = 0, by = 0;
      if (ax > 12 && Y < 74) { for (let i = 1; i < ear.length; i++) { const [px, py] = ear[i - 1], ux = ear[i][0] - px, uy = ear[i][1] - py, t = clamp(((ax - px) * ux + (Y - py) * uy) / (ux * ux + uy * uy)), qx = ax - px - ux * t, qy = Y - py - uy * t, q = qx * qx + qy * qy; if (q < best) { best = q; bx = qx; by = qy; } } const r = S.w; best = Math.sqrt(best); if (best < r) tones(room(((x < 0 ? -1 : 1) * bx) / r, by / r, Math.sqrt(1 - (best / r) ** 2))); }
    };
    for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (const [sx, sy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) { see((i + sx) * k - 50, (j + sy) * k); if (out[3]) { r += out[0]; g += out[1]; b += out[2]; a++; } }
      if (!a) continue;
      const q = (j * N + i) * 4; d[q] = r / a; d[q + 1] = g / a; d[q + 2] = b / a; d[q + 3] = a * 63.75;
    }
    ctx.putImageData(img, 0, 0);
  }

  // The Plate: a silver dish on a stand, for the best of those who lost their first match.
  function dish(ctx, N, M, style, metal) {
    const ink = rgb((STYLE[style] || STYLE.lantern)[1]), lut = ramp(metal), k = W / N, img = ctx.createImageData(N, M), d = img.data, cy = 66, R0 = 45;
    for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) {
      const x = ((i + 0.5) * k - 50) / R0, y = ((j + 0.5) * k - cy) / R0, t = Math.atan2(y, x), wave = 1 + 0.018 * Math.cos(t * 24), r = Math.sqrt(x * x + y * y) / wave, a = clamp((1 - r) * (R0 / k) + 0.5);
      if (a <= 0) continue;
      const s = (r > 0.93 ? ((r - 0.965) / 0.035) * 0.9 : r > 0.66 ? 0.16 : r > 0.6 ? -1.1 * Math.sin(((r - 0.6) / 0.06) * Math.PI) : 0.05 * r), fl = r > 0.93 ? 0.24 * Math.sin(t * 24) : 0, q = Math.sqrt(1 + s * s + fl * fl);
      let v = room((x / (r + 1e-6)) * (s / q) - y * fl, (y / (r + 1e-6)) * (s / q) + x * fl, 1 / q);
      v = clamp(v + 0.18 * (-x - y) + (r < 0.6 ? 0.1 + 0.16 * smooth(0.02, 0, Math.abs(((x + y * 0.55 + 2) % 0.9) - 0.45) - 0.05) : 0.05)); // a soft streak of light across the middle
      let c = lut[(v * 255) | 0];
      if (r > 0.69 && r < 0.905) { const u = ((t + Math.PI) / TAU) * 24, f = Math.abs(u - Math.floor(u) - 0.5) * 2, e = (r - 0.69) / 0.215 - f, n = smooth(0, 0.08, e); if (Math.floor(u) & 1) c = c.map((z, h) => z + (ink[h] * (0.62 + 0.5 * v) - z) * n); else c = c.map((z) => z * (1 - 0.13 * n)); c = c.map((z) => z * (1 - 0.42 * smooth(0.1, 0.02, Math.abs(e)))); }
      const p = (j * N + i) * 4; d[p] = c[0]; d[p + 1] = c[1]; d[p + 2] = c[2]; d[p + 3] = a * 255;
    }
    const metalwork = root.document.createElement('canvas'); metalwork.width = N; metalwork.height = M; metalwork.getContext('2d').putImageData(img, 0, 0);
    ctx.save(); ctx.scale(1 / k, 1 / k);
    const g = ctx.createLinearGradient(0, 104, 0, 131); g.addColorStop(0, '#3a2a24'); g.addColorStop(0.5, '#1d1413'); g.addColorStop(1, '#0d0808');
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(24, 131); ctx.quadraticCurveTo(28, 116, 20, 104); ctx.lineTo(27, 102); ctx.quadraticCurveTo(50, 124, 73, 102); ctx.lineTo(80, 104); ctx.quadraticCurveTo(72, 116, 76, 131); ctx.closePath(); ctx.fill();
    ctx.restore(); ctx.drawImage(metalwork, 0, 0);
  }

  const kept = new Map();
  // metal: 'gold' | 'silver' | 'bronze' | 'plate' (a silver dish) | 'dish' (the same in bronze), or null for one not won yet: only its shape, pressed into the cloth.
  function trophy(style, metal, h, { dpr = 2 } = {}) {
    const id = `${style}|${metal}|${h}|${dpr}`;
    if (kept.has(id)) return kept.get(id);
    const M = Math.round(h * dpr), N = Math.round((M * W) / H), c = root.document.createElement('canvas'); c.width = N; c.height = M;
    const g = c.getContext('2d'), k = N / W;
    if (metal) {
      const t = root.document.createElement('canvas'); t.width = N; t.height = M;
      if (metal === 'plate' || metal === 'dish') dish(t.getContext('2d'), N, M, style, metal === 'plate' ? 'silver' : 'bronze'); else paint(t.getContext('2d'), N, M, style, metal);
      g.save(); g.translate(52 * k, 131 * k); g.scale(1, 0.14); const s = g.createRadialGradient(0, 0, 8 * k, 0, 0, 32 * k); s.addColorStop(0, 'rgba(0,0,0,.6)'); s.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = s; g.beginPath(); g.arc(0, 0, 32 * k, 0, TAU); g.fill(); g.restore();
      g.drawImage(t, 0, 0);
    } else {
      const won = trophy(style, 'silver', h, { dpr }), flat = (colour) => { const t = root.document.createElement('canvas'); t.width = N; t.height = M; const q = t.getContext('2d'); q.drawImage(won, 0, 0); q.globalCompositeOperation = 'source-in'; q.fillStyle = colour; q.fillRect(0, 0, N, M); return t; };
      g.globalAlpha = 0.3; g.drawImage(flat('#ffffff'), dpr * 0.5, dpr * 0.6); g.globalAlpha = 1; g.globalCompositeOperation = 'destination-out'; g.drawImage(flat('#000'), 0, 0); g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 0.3; g.drawImage(flat('#000000'), 0, 0);
    }
    if (kept.size > 60) kept.clear();
    kept.set(id, c);
    return c;
  }
  Object.assign(root.BG.Art, { trophy, trophyColour: (k) => (STYLE[k] || STYLE.lantern)[1] });
})(self);
