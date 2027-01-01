const test = require('node:test'), assert = require('node:assert');
const S = require('../js/solid.js');

const near = (a, b, e = 1e-6, m = '') => assert.ok(Math.abs(a - b) <= e, `${m} ${a} is not ${b}`);
const seeded = (a) => () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
const SIZES = [[574, 374], [370, 459], [306, 240], [300, 252], [370, 406], [901, 709]];

test('what is drawn at a spot is what is touched there', () => {
  for (const [w, h] of SIZES) for (const turn of [0, -0.4]) {
    const { g, cam, size } = S.seat(w, h), c = { ...cam, turn };
    for (const y of [0, size.thick, size.rail]) for (const fx of [-0.45, 0, 0.3]) for (const fz of [-0.45, 0.1, 0.45]) {
      const q = S.project(c, fx * g.w, y, fz * g.h), b = S.unproject(c, q.x, q.y, y);
      near(b.x, fx * g.w, 1e-6); near(b.z, fz * g.h, 1e-6);
    }
  }
});

test('page elements laid on the board follow the same view', () => {
  const { g, cam, size } = S.seat(574, 374), m = S.plane(cam, g, size.rail);
  for (const [x, y] of [[0, 0], [g.w, 0], [g.w * 0.3, g.h], [g.cx, g.cy]]) {
    const n = m[3] * x + m[7] * y + m[15], q = S.project(cam, x - g.w / 2, size.rail, y - g.h / 2);
    near((m[0] * x + m[4] * y + m[12]) / n, q.x, 1e-6); near((m[1] * x + m[5] * y + m[13]) / n, q.y, 1e-6);
  }
});

test('the board fits its space at every size, and the far side is not much smaller', () => {
  for (const [w, h] of SIZES) for (const homeRight of [true, false]) {
    const { g, cam, size } = S.seat(w, h, { homeRight });
    const top = S.project(cam, -g.w / 2, size.rail, -g.h / 2), foot = S.project(cam, g.w / 2, size.rail, g.h / 2), under = S.project(cam, 0, -size.base, g.h / 2);
    assert.ok(top.y > -0.5 && under.y < h + 0.5 && foot.x < w + 0.5, `${w}x${h} spills over`);
    assert.ok(foot.x - (w - foot.x) > w * 0.9 || under.y - top.y > h * 0.9, `${w}x${h} leaves too much space`);
    assert.ok(foot.deep / top.deep > 0.84, `${w}x${h}: far side too small`);
  }
});

test('fifteen checkers on one point never share a place, and each rests on two below', () => {
  for (const cap of [5, 6]) {
    const at = Array.from({ length: 15 }, (_, k) => S.heap(k, cap));
    assert.equal(new Set(at.map((p) => `${p.row},${p.along}`)).size, 15);
    for (const p of at) if (p.row) for (const s of [-0.5, 0.5]) assert.ok(at.some((q) => q.row === p.row - 1 && q.along === p.along + s), `${cap}: nothing under row ${p.row}`);
  }
});

test('checkers stay inside their point, the bar and the tray', () => {
  for (const [w, h] of SIZES) {
    const { g, size } = S.seat(w, h), half = g.left.h / 2;
    for (const mine of [true, false]) for (const where of [0, 11, 12, 23, 24, 25]) for (let k = 0; k < 15; k++) {
      const s = S.rest(g, size, mine, where, k), r = s.edge ? size.thick / 2 : g.d / 2;
      assert.ok(Math.abs(s.z) + r <= half + 0.01, `${w}x${h} ${where} ${k} over the rail`);
      assert.ok(Math.abs(s.z) - r > -size.thick - 0.01 && Math.sign(s.z) === Math.sign(S.rest(g, size, mine, where, 0).z), `${w}x${h} ${where} ${k} crosses the middle`);
    }
  }
});

test('opposite faces of a die make seven, and it turns the western way', () => {
  for (const a of [1, 2, 3]) S.FACES[a].forEach((v, i) => near(v, -S.FACES[7 - a][i]));
  const [a, b, c] = [1, 2, 3].map((v) => S.FACES[v]), det = a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  assert.equal(det, 1); // 1, 2, 3 anticlockwise round their corner
});

test('a throw always shows the numbers it was given, lying flat and apart', () => {
  const rnd = seeded(11), { g, size } = S.seat(574, 374), box = { x0: g.right.x - g.w / 2, x1: g.right.x + g.right.w - g.w / 2, z0: -g.left.h / 2, z1: g.left.h / 2 };
  const posts = [[0, 4], [5, 5], [18, 2]].flatMap(([l, n]) => Array.from({ length: n }, (_, k) => { const s = S.rest(g, size, true, l, k); return { x: s.x, z: s.z, r: g.d / 2, top: s.y + size.thick }; }));
  for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) {
    const vals = a === b ? [a, a, a, a] : [a, b], t = S.toss({ vals, s: size.die, box, posts, unit: g.cw, rnd });
    assert.ok(t, `${a}-${b} could not be thrown`);
    t.paths.forEach((p, i) => {
      const end = p.at[p.at.length - 1];
      assert.equal(p.v, vals[i]); assert.equal(S.reads(end.q), vals[i]);
      const up = S.spin(end.q, S.FACES[vals[i]]); near(up[1], 1, 1e-6, 'tilted');
      near(end.p[1], size.die / 2, 1e-6, 'not on the board'); near(end.p[0], t.spots[i].x, 1e-6); near(end.p[2], t.spots[i].z, 1e-6);
      // one die all the way: between two pictures it only ever turns a little
      for (let k = 1; k < p.at.length; k++) { const q = S.qmul(S.qinv(p.at[k - 1].q), p.at[k].q); assert.ok(Math.abs(q[3]) > 0.9, 'a face was swapped on the way'); }
    });
    assert.ok(t.spots[0].x <= t.spots[1].x, 'the first number belongs on the left');
    t.spots.forEach((p, i) => t.spots.forEach((q, j) => { if (i < j) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) > size.die * 1.29, 'dice touch'); }));
    for (const p of t.spots) for (const c of posts) assert.ok(Math.hypot(p.x - c.x, p.z - c.z) > c.r + size.die * 0.6, 'a die lies on a checker');
  }
});

test('dice keep out from under the buttons', () => {
  const s = 26, box = { x0: 10, x1: 220, z0: -150, z1: 150 }, keep = [{ x0: -60, x1: 90, z0: -30, z1: 30 }];
  for (const p of S.places([{ x: 60, z: 0 }, { x: 70, z: 5 }], { s, box, keep })) assert.ok(p.x - s / 2 > 90 || Math.abs(p.z) - s / 2 > 30);
});
