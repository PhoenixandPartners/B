// The arithmetic behind the 3D board: where the camera sits, how checkers pile up,
// and how a throw of the dice tumbles. Pure functions in board units (one unit is
// about one CSS pixel), no drawing, so all of it can be tested.
//
// Space: x to the right, y up from the playing surface, z towards the viewer, with
// the origin in the middle of the board. Flat board coordinates (js/geo.js) become
// x - w/2 and y - h/2.
(function (root) {
  const node = typeof module !== 'undefined' && module.exports;
  const Geo = node ? require('./geo.js') : root.BG.Geo;
  const { sin, cos, sqrt, abs, min, max, hypot, PI } = Math;
  const clamp = (v, a, b) => min(b, max(a, v));

  // ---------------------------------------------------------------- the camera
  // A pose is {tilt: from straight above, turn: about the vertical, dist, f: pixels at distance 1,
  // ox, oy: where its aim lands on the screen, tx, tz: what it aims at}.
  function project(c, x, y, z) {
    const a = x - c.tx, b = z - c.tz, X = a * cos(c.turn) - b * sin(c.turn), Z = a * sin(c.turn) + b * cos(c.turn), s = sin(c.tilt), k = cos(c.tilt);
    const deep = c.dist - y * k - Z * s;
    return { x: c.ox + (c.f * X) / deep, y: c.oy - (c.f * (y * s - Z * k)) / deep, deep };
  }
  // The point at height y that is seen at (sx, sy).
  function unproject(c, sx, sy, y = 0) {
    const u = (sx - c.ox) / c.f, v = (c.oy - sy) / c.f, s = sin(c.tilt), k = cos(c.tilt);
    const Z = (y * s - v * (c.dist - y * k)) / (k - v * s), X = u * (c.dist - y * k - Z * s);
    return { x: X * cos(c.turn) + Z * sin(c.turn) + c.tx, z: -X * sin(c.turn) + Z * cos(c.turn) + c.tz };
  }
  // The same view as a CSS matrix: flat board coordinates at height y to screen pixels.
  // Anything laid out on the flat board can then be drawn in the page, in perspective.
  function plane(c, g, y = 0) {
    const s = sin(c.tilt), k = cos(c.tilt), ct = cos(c.turn), st = sin(c.turn), x0 = -g.w / 2 - c.tx, z0 = -g.h / 2 - c.tz;
    const X = [ct, -st, x0 * ct - z0 * st], Z = [st, ct, x0 * st + z0 * ct], D = [-Z[0] * s, -Z[1] * s, c.dist - y * k - Z[2] * s];
    const U = X.map((v, i) => c.ox * D[i] + c.f * v), V = Z.map((v, i) => c.oy * D[i] + c.f * k * v - (i === 2 ? c.f * y * s : 0)), n = D[2];
    return [U[0], V[0], 0, D[0], U[1], V[1], 0, D[1], 0, 0, n, 0, U[2], V[2], 0, n].map((v) => v / n);
  }

  // Sizes that only exist in depth, from the flat layout.
  function depths(g) {
    return { thick: g.d * 0.3, rail: g.cw * (g.tall ? 0.42 : 0.46), base: g.cw * (g.tall ? 0.5 : 0.62), die: clamp(max(g.d * 0.9, min(26, (g.left.h - 2 * g.ph) * 0.28)), 19, 56), cube: g.cubeTray ? g.cubeTray.w * 0.64 : g.bar.w * 0.84 };
  }

  // Find the board and the view that fill w x h. The board is laid out deeper than the
  // space is high, because a tilted board looks shorter than it is.
  function seat(w, h, { homeRight = true } = {}) {
    const tall = h > w, tilt = (tall ? 24 : 37) * PI / 180, lo = tall ? 1 : 0.66, hi = tall ? 1.55 : 0.9;
    const look = (ratio) => {
      const g = Geo.layout(w, w * ratio, { homeRight, tall, rail: tall ? 1.3 : 1.2 }), q = depths(g), c = { tilt, turn: 0, dist: w * 4.2, f: w * 4.2, ox: 0, oy: 0, tx: 0, tz: 0 };
      const at = [project(c, g.w / 2, q.rail, g.h / 2), project(c, g.w / 2, -q.base, g.h / 2), project(c, g.w / 2, q.rail, -g.h / 2)];
      const wide = 2 * max(...at.map((p) => p.x)), top = min(...at.map((p) => p.y)), foot = max(...at.map((p) => p.y));
      const k = min(w / wide, h / (foot - top));
      c.f *= k; c.ox = w / 2; c.oy = h / 2 - (k * (top + foot)) / 2;
      return { g, cam: c, size: q, fills: (foot - top) / wide };
    };
    let a = lo, b = hi;
    for (let i = 0; i < 18; i++) { const m = (a + b) / 2; if (look(m).fills < h / w) a = m; else b = m; }
    return look((a + b) / 2);
  }

  // ---------------------------------------------------------------- where a checker rests
  // Rows of `cap` checkers; a second row sits in the dips of the first, a third on that. Five, four,
  // three, two and one make fifteen, so even a full point can be counted at a glance.
  function heap(k, cap) {
    let row = 0;
    while (k >= cap - row && row < cap - 1) { k -= cap - row; row++; }
    return { row, along: k + row / 2 };
  }
  // edge: standing on its rim in the tray. mine: it belongs to the player sitting at the near side.
  function rest(g, q, mine, where, k) {
    const X = (x) => x - g.w / 2, Z = (y) => y - g.h / 2, ih = g.left.h, side = mine ? 1 : -1;
    if (where === 25) return { x: X(g.tray.x + g.tray.w / 2), y: g.d / 2, z: side * (ih / 2 - 1.5 - q.thick * 1.015 * (k + 0.5)), edge: 1 };
    if (where === 24) { // on the bar, from the middle outwards, on the side it must enter from
      const gap = ih / 2 - g.ph, step = g.d * 1.01, cap = max(3, Math.floor((g.ph - g.d * 0.1) / step)), { row, along } = heap(k, cap);
      return { x: X(g.cx), y: q.rail + q.thick * row, z: -side * (gap + g.d * 0.5 + along * step), edge: 0 };
    }
    const pt = g.points[mine ? where : 23 - where], step = g.d * 1.01, { row, along } = heap(k, Math.round(g.ph / g.d - 0.35)), off = g.d * 0.5 + q.rail * 0.1 + 1 + along * step;
    return { x: X(pt.x), y: q.thick * row, z: pt.top ? Z(pt.y) + off : Z(pt.y) - off, edge: 0 };
  }

  // ---------------------------------------------------------------- turning things
  const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
  const qinv = (q) => [-q[0], -q[1], -q[2], q[3]];
  const qaxis = (x, y, z, a) => { const s = sin(a / 2); return [x * s, y * s, z * s, cos(a / 2)]; };
  const spin = (q, v) => { const [x, y, z, w] = q, [a, b, c] = v, p = 2 * (y * c - z * b), r = 2 * (z * a - x * c), t = 2 * (x * b - y * a); return [a + w * p + y * t - z * r, b + w * r + z * p - x * t, c + w * t + x * r - y * p]; };
  const qunit = (q) => { const n = 1 / (hypot(...q) || 1); return q.map((v) => v * n); };
  function slerp(a, b, t) {
    let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], s = 1;
    if (d < 0) { d = -d; s = -1; }
    if (d > 0.9995) return qunit(a.map((v, i) => v + (b[i] * s - v) * t));
    const o = Math.acos(d), k = sin(o), p = sin((1 - t) * o) / k, r = (sin(t * o) / k) * s;
    return a.map((v, i) => v * p + b[i] * r);
  }
  // The turn that carries one unit vector onto another.
  function between(a, b) {
    const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    if (d < -0.9999) { const t = abs(a[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0], c = [a[1] * t[2] - a[2] * t[1], a[2] * t[0] - a[0] * t[2], a[0] * t[1] - a[1] * t[0]], n = hypot(...c); return [c[0] / n, c[1] / n, c[2] / n, 0]; }
    return qunit([a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0], 1 + d]);
  }

  // ---------------------------------------------------------------- dice
  // A western die: opposite faces make seven, and 1, 2, 3 run anticlockwise round their corner.
  const FACES = { 1: [0, 1, 0], 6: [0, -1, 0], 2: [0, 0, 1], 5: [0, 0, -1], 3: [1, 0, 0], 4: [-1, 0, 0] };
  const UP = [0, 1, 0];
  const square = (v) => { const i = v.map(abs).indexOf(max(...v.map(abs))); return [0, 1, 2].map((j) => (j === i ? Math.sign(v[j]) : 0)); };
  const upward = (q) => square(spin(qinv(q), UP));           // which way through the body is up
  const reads = (q) => { const u = upward(q); return +Object.keys(FACES).find((v) => FACES[v].every((n, i) => n === u[i])); };
  // How the faces must sit on a body that will end up as `q`, so that it shows v.
  const wear = (q, v, quarter = 0) => { const u = upward(q); return qmul(qaxis(...u, (quarter * PI) / 2), between(FACES[v], u)); };
  const lying = (v, yaw = 0) => qmul(qaxis(0, 1, 0, yaw), between(FACES[v], UP));

  // Two (or one) rigid cubes thrown into a walled field. box: {x0, x1, z0, z1}; posts: {x, z, r, top}
  // are the checkers in the way. Returns every frame, the knocks on the way, and how they came to rest.
  const HZ = 240;
  function tumble({ dice, s, box, posts = [], gravity, rnd = Math.random, longest = 1.9 }) {
    const rr = s * 0.13, h = s / 2 - rr, half = s / 2, inv = 6 / (s * s), dt = 1 / HZ, E = 0.36, MU = 0.34, rough = gravity * dt * 3;
    const B = dice.map((d) => ({ p: d.p.slice(), q: qunit(d.q || [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5, rnd() - 0.5]), v: d.v.slice(), w: d.w.slice(), in: false, calm: 0 }));
    const frames = [], knocks = [], most = Math.round(longest * HZ);
    const arm = (b, r) => [b.v[0] + b.w[1] * r[2] - b.w[2] * r[1], b.v[1] + b.w[2] * r[0] - b.w[0] * r[2], b.v[2] + b.w[0] * r[1] - b.w[1] * r[0]];
    const push = (b, r, j) => { b.v[0] += j[0]; b.v[1] += j[1]; b.v[2] += j[2]; b.w[0] += inv * (r[1] * j[2] - r[2] * j[1]); b.w[1] += inv * (r[2] * j[0] - r[0] * j[2]); b.w[2] += inv * (r[0] * j[1] - r[1] * j[0]); };
    const heavy = (r, n) => { const c = [r[1] * n[2] - r[2] * n[1], r[2] * n[0] - r[0] * n[2], r[0] * n[1] - r[1] * n[0]]; return 1 + inv * (c[0] * c[0] + c[1] * c[1] + c[2] * c[2]); };
    let n = 0, calm = false;
    for (; n < most && !calm; n++) {
      const hits = [];
      for (const b of B) {
        b.v[1] -= gravity * dt;
        if (!b.in && b.p[0] > box.x0 + half && b.p[0] < box.x1 - half && b.p[2] > box.z0 + half && b.p[2] < box.z1 - half) b.in = true; // thrown in from outside: the walls count once it is over the field
        b.corners = [];
        for (let i = 0; i < 8; i++) {
          const r = spin(b.q, [i & 1 ? h : -h, i & 2 ? h : -h, i & 4 ? h : -h]), x = b.p[0] + r[0], y = b.p[1] + r[1], z = b.p[2] + r[2];
          b.corners.push([x, y, z]);
          const hit = (nx, ny, nz, deep) => hits.push({ b, n: [nx, ny, nz], r: [r[0] - nx * rr, r[1] - ny * rr, r[2] - nz * rr], deep, j: 0 });
          if (y < rr) hit(0, 1, 0, rr - y);
          if (b.in) {
            if (x < box.x0 + rr) hit(1, 0, 0, box.x0 + rr - x); else if (x > box.x1 - rr) hit(-1, 0, 0, x - box.x1 + rr);
            if (z < box.z0 + rr) hit(0, 0, 1, box.z0 + rr - z); else if (z > box.z1 - rr) hit(0, 0, -1, z - box.z1 + rr);
          }
          for (const c of posts) {
            if (y - rr > c.top) continue;
            const dx = x - c.x, dz = z - c.z, d = hypot(dx, dz);
            if (d > c.r + rr) continue;
            if (c.top + rr - y < c.r + rr - d) hit(0, 1, 0, c.top + rr - y); else hit(dx / (d || 1), 0, dz / (d || 1), c.r + rr - d);
          }
        }
      }
      if (B.length > 1 && hypot(B[0].p[0] - B[1].p[0], B[0].p[1] - B[1].p[1], B[0].p[2] - B[1].p[2]) < s * 1.75) {
        for (const [a, o] of [[B[0], B[1]], [B[1], B[0]]]) for (const c of a.corners) { // a corner of one inside the other
          const l = spin(qinv(o.q), [c[0] - o.p[0], c[1] - o.p[1], c[2] - o.p[2]]), deep = l.map((v) => half + rr - abs(v)), i = deep.indexOf(min(...deep));
          if (deep[i] <= 0) continue;
          const nn = spin(o.q, [0, 1, 2].map((j) => (j === i ? Math.sign(l[j]) : 0))), at = [c[0] - nn[0] * rr, c[1] - nn[1] * rr, c[2] - nn[2] * rr];
          hits.push({ b: a, o, n: nn, r: at.map((v, j) => v - a.p[j]), ro: at.map((v, j) => v - o.p[j]), deep: deep[i], j: 0 });
        }
      }
      for (const c of hits) {
        const v = arm(c.b, c.r), u = c.o ? arm(c.o, c.ro) : [0, 0, 0], vn = (v[0] - u[0]) * c.n[0] + (v[1] - u[1]) * c.n[1] + (v[2] - u[2]) * c.n[2];
        c.back = vn < -rough ? -E * vn : 0; c.k = heavy(c.r, c.n) + (c.o ? heavy(c.ro, c.n) : 0);
        if (vn < -rough * 3 && n * dt > 0.08) { const l = knocks[knocks.length - 1]; if (!l || n * dt - l.t > 0.03) knocks.push({ t: n * dt, v: -vn, dice: !!c.o }); else l.v = max(l.v, -vn); }
      }
      for (let it = 0; it < 7; it++) for (const c of hits) {
        const v = arm(c.b, c.r), u = c.o ? arm(c.o, c.ro) : [0, 0, 0], d = [v[0] - u[0], v[1] - u[1], v[2] - u[2]], vn = d[0] * c.n[0] + d[1] * c.n[1] + d[2] * c.n[2];
        const j = max(-c.j, (c.back - vn) / c.k), t = d.map((x, i) => x - vn * c.n[i]), vt = hypot(...t); c.j += j;
        const f = vt > 1e-6 ? min(MU * c.j, vt / c.k) * 0.6 : 0, J = c.n.map((x, i) => x * j - (vt > 1e-6 ? (t[i] / vt) * f : 0));
        push(c.b, c.r, J); if (c.o) push(c.o, c.ro, J.map((x) => -x));
      }
      for (const c of hits) { const e = max(0, c.deep - s * 0.006) * (c.o ? 0.1 : 0.16); for (let i = 0; i < 3; i++) { c.b.p[i] += c.n[i] * e; if (c.o) c.o.p[i] -= c.n[i] * e; } }
      calm = true;
      for (const b of B) {
        const air = 1 - dt * 0.35, turn = 1 - dt * (b.p[1] < half * 1.5 ? 2.4 : 0.5);
        for (let i = 0; i < 3; i++) { b.v[i] *= air; b.w[i] *= turn; b.p[i] += b.v[i] * dt; }
        const a = hypot(...b.w) * dt;
        if (a > 1e-7) b.q = qunit(qmul(qaxis(...b.w.map((x) => (x * dt) / a), a), b.q));
        const flat = max(...[[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((x) => abs(spin(b.q, x)[1])));
        b.calm = flat > 0.999 && hypot(...b.v) < s * 0.8 && hypot(...b.w) < 1.2 ? b.calm + 1 : 0;
        if (b.calm < 5) calm = false;
      }
      if (n % 2 === 0 || calm) frames.push(B.map((b) => [...b.p, ...b.q]));
    }
    return { frames, step: 2 / HZ, time: (frames.length - 1) * (2 / HZ), knocks, calm, level: B.every((b) => abs(b.p[1] - half) < s * 0.06), end: B.map((b) => ({ x: b.p[0], z: b.p[2], q: b.q })) };
  }

  // The nearest places to `want` where dice can lie flat: inside the field, off the checkers, clear of
  // the buttons (`keep`: rectangles to stay out of) and of each other. Seen from the near side a die
  // hides what lies just behind it, so it first looks for room well in front of any checker.
  function places(want, { s, box, posts = [], keep = [], near = 1.3 }) {
    const out = [], m = s * 0.74;
    const free = (x, z, show) => x > box.x0 + m && x < box.x1 - m && z > box.z0 + m && z < box.z1 - m && !keep.some((r) => x > r.x0 - m && x < r.x1 + m && z > r.z0 - m && z < r.z1 + m)
      && !posts.some((c) => hypot(c.x - x, c.z - z) < c.r + s * 0.66 || (show && c.z < z && abs(c.x - x) < c.r + s * 0.5 && z - c.z < c.r + s * 1.15)) && !out.some((o) => o && hypot(o.x - x, o.z - z) < s * near);
    for (const w of want) {
      let best = null;
      for (const show of [true, false]) for (let r = 0; r < (show ? 24 : 60) && !best; r++) for (let i = 0, k = r ? r * 7 : 1; i < k; i++) {
        const a = (i / k) * 2 * PI + r, x = w.x + cos(a) * r * s * 0.13, z = w.z + sin(a) * r * s * 0.13;
        if (free(x, z, show)) { best = { x, z, far: r * 0.13 + (show ? 0 : 0.6) }; break; }
      }
      out.push(best);
    }
    return out;
  }

  // A throw that shows `vals`. The numbers are given; only the tumbling is made up, and the faces are put on
  // the cubes before they leave the hand so that the right ones end on top.
  // from: -1 or 1, the side (left or right) the dice come from. Returns {paths, rest, knocks, time}.
  function toss({ vals, s, box, posts = [], keep = [], from = 1, side = 1, unit, rnd = Math.random, tries = 24, limit = Infinity }) {
    const g = unit * 118, two = vals.slice(0, 2), mid = { x: (box.x0 + box.x1) / 2, z: (box.z0 + box.z1) / 2 }, span = box.x1 - box.x0;
    let best = null;
    const t0 = limit < Infinity ? performance.now() : 0;
    for (let n = 0; n < tries; n++) {
      if (best && limit < Infinity && performance.now() - t0 > limit) break; // a slow phone takes the best so far rather than keep the player waiting
      const land = mid.x + from * span * (0.3 - rnd() * 0.22), high = unit * (2.7 + rnd() * 0.9), t = 0.2 + rnd() * 0.05;
      const dice = two.map((_, i) => {
        const x0 = (from > 0 ? box.x1 : box.x0) + from * unit * (2.2 + rnd() + i * 1.1), z0 = mid.z + side * unit * (2.3 + rnd() * 0.8 + i * 0.5), y0 = high + i * s * 0.5, x1 = land + (i ? -1 : 1) * from * s * 0.5, z1 = mid.z + (i ? 1 : -1) * s * (0.4 + rnd() * 0.5);
        return { p: [x0, y0, z0], v: [(x1 - x0) / t, (s / 2 - y0) / t + (g * t) / 2, (z1 - z0) / t], w: [(rnd() - 0.5) * 26, (rnd() - 0.5) * 22, from * (14 + rnd() * 16)] };
      });
      const r = tumble({ dice, s, box, posts: posts.filter((c) => c.x > box.x0 && c.x < box.x1), gravity: g, rnd });
      if (!r.calm || !r.level) continue;
      const spots = places(vals.length > 2 ? [...r.end, ...r.end.map((e) => ({ x: e.x + (e.x < mid.x ? 1.5 : -1.5) * s, z: e.z }))] : r.end, { s, box, posts, keep });
      if (spots.some((p) => !p)) continue;
      const cost = spots.slice(0, 2).reduce((a, p) => a + p.far, 0) + abs(r.time - 0.95) * 1.3 + (r.time > 1.4 ? 2 : 0);
      if (!best || cost < best.cost) best = { ...r, spots, cost };
      if (cost < 0.55) break;
    }
    if (!best) return null;
    const order = two.length > 1 && best.spots[0].x > best.spots[1].x ? [1, 0] : [0, 1]; // the first number ends on the left, as on the flat board: it is the one played first
    best.spots = best.spots.map((q, i) => (i < two.length ? best.spots[order[i]] : q)); best.end = best.end.map((_, i) => best.end[order[i]]);
    const paths = two.map((v, i) => {
      const e = best.end[i], flat = qmul(between(spin(e.q, upward(e.q)), UP), e.q), fix = qmul(flat, qinv(e.q)), on = wear(e.q, v, (rnd() * 4) | 0), dx = best.spots[i].x - e.x, dz = best.spots[i].z - e.z, N = best.frames.length - 1;
      return { v, at: best.frames.map((f, k) => { const u = N ? k / N : 1, w = u * u * (3 - 2 * u), a = f[order[i]], q = slerp([0, 0, 0, 1], fix, clamp((u - 0.8) / 0.2, 0, 1)); return { p: [a[0] + dx * w, a[1] + (s / 2 - a[1]) * clamp((u - 0.9) / 0.1, 0, 1), a[2] + dz * w], q: qmul(qmul(q, a.slice(3)), on) }; }) };
    });
    return { paths, step: best.step, time: best.time, knocks: best.knocks, spots: best.spots, gravity: g };
  }

  const api = { project, unproject, plane, seat, depths, heap, rest, qmul, qinv, qaxis, qunit, spin, slerp, between, FACES, reads, wear, lying, tumble, places, toss };
  if (node) module.exports = api; else root.BG.Solid = api;
})(typeof self !== 'undefined' ? self : globalThis);
