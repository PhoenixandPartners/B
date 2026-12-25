const test = require('node:test');
const assert = require('node:assert');
const R = require('../js/rules.js');
const N = require('../js/net.js');

const money = { length: 0, away: [0, 0], cube: 1, owner: -1, crawford: false, cubeOn: true, jacoby: false };
const match = (a, b, more) => ({ length: Math.max(a, b), away: [a, b], cube: 1, owner: -1, crawford: false, cubeOn: true, jacoby: false, ...more });
function rng(a) { return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// place({6: 5, 8: 3}, {1: 2}) : points (25 = bar) for player 0 and player 1, each from their own side
function place(a, b) { const x = new Int8Array(50); for (const k in a) x[k - 1] = a[k]; for (const k in b) x[25 + +k - 1] = b[k]; return x; }
const swap = (b) => Int8Array.from([...b.slice(25), ...b.slice(0, 25)]);
function* selfPlay(seed, plies) { // positions from loose self-play, with the player about to roll
  const rnd = rng(seed), die = () => 1 + Math.floor(rnd() * 6);
  let b = R.startBoard(), p = 0;
  for (let i = 0; i < plies; i++) {
    const d1 = die(), d2 = die();
    yield { b, p, d1, d2 };
    const t = R.turns(b, p, d1, d2);
    b = t[Math.floor(rnd() * t.length)].board; p = 1 - p;
    if (R.wonBy(b, 1 - p)) b = R.startBoard();
  }
}

test('outputs are consistent probabilities, whichever seat is asked', () => {
  for (const { b, p } of selfPlay(1, 400)) {
    const [w, wg, wb, lg, lb] = N.evaluate(b, p);
    assert.ok(w >= 0 && w <= 1 && wg <= w && wb <= wg && lg <= 1 - w + 1e-9 && lb <= lg);
    if (R.offCount(b, 1 - p)) assert.strictEqual(wg, 0);
    if (R.offCount(b, p)) assert.strictEqual(lg, 0);
    N.evaluate(swap(b), 1 - p).forEach((x, i) => assert.ok(Math.abs(x - [w, wg, wb, lg, lb][i]) < 1e-9));
  }
});

test('the fast move generator agrees with the rules', () => {
  const name = (b) => Array.from(b).join();
  for (const { b, p, d1, d2 } of selfPlay(2, 1500)) {
    assert.deepStrictEqual(N._generate(b, p, d1, d2).map(name).sort(), R.turns(b, p, d1, d2).map((t) => name(t.board)).sort());
  }
});

test('opening rolls with one accepted answer', () => {
  const book = { 31: '8/5 6/5', 42: '8/4 6/4', 61: '13/7 8/7', 53: '8/3 6/3', 65: '24/13' };
  for (const k in book) for (const plies of [0, 1]) {
    assert.strictEqual(R.notation(N.rank(R.startBoard(), 0, +k[0], +k[1], money, { plies })[0].steps), book[k], `${k} at ${plies}`);
  }
});

test('the start is close to even with roughly a quarter gammons', () => {
  const [w, wg, , lg] = N.evaluate(R.startBoard(), 0);
  assert.ok(w > 0.5 && w < 0.55); // being on roll is worth a little
  assert.ok(wg + lg > 0.2 && wg + lg < 0.33);
});

test('rank: legal, sorted, plain data, and always includes the play asked about', () => {
  let n = 0;
  for (const { b, p, d1, d2 } of selfPlay(3, 60)) {
    const all = R.turns(b, p, d1, d2), worst = all[all.length - 1].board;
    const list = N.rank(b, p, d1, d2, money, { plies: 1, keep: 4, include: Array.from(worst) });
    assert.ok(list.length <= 5 && list.some((e) => e.board.every((x, i) => x === worst[i])));
    for (let i = 1; i < list.length; i++) assert.ok(list[i - 1].eq >= list[i].eq);
    for (const e of list) {
      assert.ok(all.some((t) => t.board.every((x, i) => x === e.board[i])));
      const c = b.slice(); for (const s of e.steps) R.applyTo(c, p, s.from, s.to);
      assert.deepStrictEqual(Array.from(c), e.board);
    }
    assert.deepStrictEqual(JSON.parse(JSON.stringify(list)), list);
    n++;
  }
  assert.strictEqual(n, 60);
});

test('rank copes with every depth: wins at once, no play, one play, and a play it would have ignored', () => {
  const cases = [
    [place({ 1: 1, 2: 1 }, { 1: 5, 2: 5, 3: 5 }), 2, 1, 1], // wins on the spot
    [place({ 25: 1, 6: 5 }, { 1: 2, 2: 2, 3: 2, 4: 2, 5: 2, 6: 2 }), 6, 5, 0], // shut out
    [place({ 25: 1, 6: 2 }, { 1: 2, 2: 2, 3: 2, 4: 2, 5: 2, 8: 2 }), 6, 6, 3], // enters, then free
    [place({ 1: 1 }, { 1: 5 }), 3, 2, 1],
  ];
  for (const [b, d1, d2] of cases) for (const plies of [0, 1, 2]) for (const p of [0, 1]) for (const ctx of [money, match(3, 2)]) {
    const at = p ? swap(b) : b, all = R.turns(at, p, d1, d2), list = N.rank(at, p, d1, d2, ctx, { plies, keep: 3 });
    assert.ok(list.length >= 1 && list.length <= Math.max(3, all.length) && list.every((e) => Number.isFinite(e.eq)));
    if (R.wonBy(Int8Array.from(list[0].board), p)) assert.strictEqual(list[0].out[0], 1);
  }
  const wins = N.rank(cases[0][0], 0, 2, 1, money, { plies: 2, keep: 3 });
  assert.strictEqual(R.offCount(Int8Array.from(wins[0].board), 0), 15);
  for (const { b, p, d1, d2 } of selfPlay(6, 12)) { // the worst play asked for at full depth
    const all = N.rank(b, p, d1, d2, money, { plies: 0, keep: 999 }), worst = all[all.length - 1].board;
    const list = N.rank(b, p, d1, d2, money, { plies: 2, keep: 3, include: worst }), e = list.find((x) => x.board.join() === worst.join());
    assert.ok(e && e.plies === 2 && list[0].plies === 2);
    for (let i = 1; i < list.length; i++) assert.ok(list[i - 1].eq >= list[i].eq);
  }
});

test('last-roll positions are exact', () => {
  const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-6, `${x} is not ${y}`);
  near(N.evaluate(place({ 6: 1 }, { 1: 1 }), 0)[0], 27 / 36);
  near(N.evaluate(place({ 5: 1, 2: 1 }, { 1: 1 }), 0)[0], 19 / 36);
  near(N.evaluate(place({ 1: 2 }, { 1: 15 }), 0)[0], 1);
});

test('won and lost races, and the cube in them', () => {
  const ahead = place({ 1: 2, 2: 2, 3: 1 }, { 6: 5, 5: 5, 4: 4 });
  assert.ok(N.evaluate(ahead, 0)[0] > 0.99);
  const c = N.cube(ahead, 0, money);
  assert.ok(c.double && !c.take && c.canDouble);
  const last = N.cube(place({ 5: 1, 2: 1 }, { 1: 1 }), 0, money); // 19 rolls in 36 win: double and take
  assert.ok(last.double && last.take && Math.abs(last.dt - 4 / 36) < 1e-6 && Math.abs(last.nd - 2 / 36) < 1e-6);
  const even = N.cube(R.startBoard(), 0, money);
  assert.ok(!even.double && even.take);
});

test('nobody turns a dead cube, a cube they do not hold, or one in the Crawford game', () => {
  const b = place({ 6: 5, 5: 4, 4: 3, 3: 2 }, { 6: 6, 5: 5, 4: 4 }), more = (o) => N.cube(b, 0, o);
  assert.strictEqual(more(match(2, 5, { cube: 2, owner: 0 })).canDouble, false);
  assert.strictEqual(more(match(5, 5, { cube: 2, owner: 1 })).canDouble, false);
  assert.strictEqual(more(match(5, 1, { crawford: true })).canDouble, false);
  assert.strictEqual(more({ ...money, cubeOn: false }).canDouble, false);
  for (const L of N.LEVELS) assert.strictEqual(N.chooseDouble(b, 0, match(5, 1, { crawford: true }), L.key, rng(4)), false);
});

test('after Crawford the trailer doubles at once', () => {
  for (const away of [2, 3, 4, 5, 6, 7]) for (const plies of [0, 1, 2]) {
    assert.ok(N.cube(R.startBoard(), 0, match(away, 1), { plies }).double, `${away}-away at ${plies}`);
  }
  // Even from well behind: a lost game loses the match whatever the cube says.
  const behind = place({ 24: 3, 13: 4, 8: 3, 6: 5 }, { 13: 3, 8: 3, 6: 4, 5: 3, 4: 2 });
  for (const L of N.LEVELS) if (L.key !== 'bibi') assert.ok(N.chooseDouble(behind, 0, match(4, 1), L.key, rng(3)), L.key);
});

test('a beaten position that wins only by a gammon is played on, not cashed', () => {
  // Closed out with two on the bar and nothing borne off: far too good to double for money.
  const b = place({ 6: 3, 5: 3, 4: 3, 3: 2, 2: 2, 1: 2 }, { 25: 3, 6: 5, 8: 3, 13: 4 });
  const c = N.cube(b, 0, money);
  assert.ok(c.tooGood && !c.double && !c.take);
  // With Jacoby and a centred cube gammons do not count, so cash it.
  assert.ok(N.cube(b, 0, { ...money, jacoby: true }).double);
  // At double match point a gammon is worth nothing: the value is just the winning chance.
  const d = N.rank(b, 0, 6, 5, match(1, 1), { plies: 0 })[0];
  assert.ok(Math.abs(d.eq - (2 * d.out[0] - 1)) < 1e-9);
});

test('match equity table: symmetric, and more is always better', () => {
  assert.strictEqual(N.met(1, 1), 0.5);
  for (let a = 1; a <= 25; a++) for (let b = 1; b <= 25; b++) {
    assert.ok(Math.abs(N.met(a, b) + N.met(b, a) - 1) < 1e-9);
    if (a > 1) assert.ok(N.met(a - 1, b) > N.met(a, b), `${a} ${b}`);
  }
  assert.ok(N.met(2, 1) > 0.29 && N.met(2, 1) < 0.34);
  assert.ok(N.met(3, 1, true) < N.met(2, 1, true));
});

test('rollEquity matches the average of the rolls', () => {
  const b = N.rank(R.startBoard(), 0, 3, 1, money, { plies: 0 })[0].board;
  let sum = 0;
  for (let a = 1; a <= 6; a++) for (let c = 1; c <= 6; c++) sum += N.rank(b, 1, a, c, money, { plies: 1 })[0].eq / 36;
  assert.ok(Math.abs(sum - N.rollEquity(b, 1, money)) < 0.02);
});

test('every opponent plays legally, and bears off when that is all there is to do', () => {
  const mind = rng(9);
  for (const L of N.LEVELS) {
    if (L.plies > 1) continue;
    for (const { b, p, d1, d2 } of selfPlay(5, 40)) {
      const e = N.chooseMove(b, p, d1, d2, money, L.key, mind);
      assert.ok(R.turns(b, p, d1, d2).some((t) => t.board.every((x, i) => x === e.board[i])));
    }
    const home = place({ 6: 2, 4: 2, 1: 3 }, { 6: 2, 3: 2 }), e = N.chooseMove(home, 0, 6, 4, money, L.key, mind);
    assert.strictEqual(R.offCount(e.board, 0) - R.offCount(home, 0), 2);
  }
  assert.strictEqual(R.notation(N.chooseMove(R.startBoard(), 0, 3, 1, money, 'caspian').steps), '8/5 6/5');
});
