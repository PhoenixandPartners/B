const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../js/rules.js');

const make = (a, b) => { // {point: n} per player in own numbering, 25 = bar
  const x = new Int8Array(50);
  for (const [k, n] of Object.entries(a)) x[k - 1] = n;
  for (const [k, n] of Object.entries(b)) x[25 + (k - 1)] = n;
  return x;
};
const names = (steps) => steps.map((s) => R.notation([s])).sort();
const rnd = (() => { let s = 12345; return (n) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % n; }; })();

test('starting position: 15 checkers, 167 pips each, the official layout', () => {
  const b = R.startBoard();
  for (const p of [0, 1]) {
    assert.equal(R.count(b, p), 15);
    assert.equal(R.pips(b, p), 167);
    assert.deepEqual([24, 13, 8, 6].map((n) => b[p * 25 + n - 1]), [2, 5, 3, 5]);
  }
});

test('either die may be played first, by any checker that can', () => {
  assert.deepEqual(names(R.legalSteps(R.startBoard(), 0, [3, 1])), ['13/10', '24/21', '24/23', '6/3', '6/5', '8/5', '8/7'].sort());
});

test('one checker can be sent straight to where both dice take it', () => {
  const d = R.destinations(R.startBoard(), 0, [6, 5], 23);
  assert.deepEqual(d.map((x) => R.notation(x.steps)).sort(), ['24/13', '24/18']);
});

test('the dice are played in the order shown when two routes reach the same point', () => {
  const b = make({ 13: 1, 20: 1 }, { 14: 1, 24: 2 }); // blot on our 11
  assert.equal(R.destinations(b, 0, [2, 3], 12).find((x) => x.to === 7).steps[0].hit, true);
  assert.equal(R.destinations(b, 0, [3, 2], 12).find((x) => x.to === 7).steps[0].hit, false);
});

test('both dice must be used if any order allows it', () => {
  // 8/2 with the 6 kills the 5; 8/3 then leaves no 6 either; 14/8/3 uses both.
  const b = make({ 14: 1, 3: 1 }, { 16: 2 });          // our 9 is blocked, so the 5 cannot go first from 14
  const s = R.legalSteps(b, 0, [6, 5]);
  assert.deepEqual(names(s), ['14/8']);
});

test('if only one die can be used, it must be the higher', () => {
  const b = make({ 11: 1, 21: 1 }, { 21: 2, 6: 2, 9: 2 }); // blocks our 4, 19 and 16
  assert.deepEqual(names(R.legalSteps(b, 0, [5, 2])), ['11/6']);
  assert.deepEqual(R.turns(b, 0, 5, 2).map((t) => R.notation(t.steps)), ['11/6']);
});

test('from the bar: enter first, and dance on a closed board', () => {
  const b = make({ 25: 1, 6: 5 }, { 6: 2 }); // our 19 is blocked: no entering with a 6
  assert.deepEqual(names(R.legalSteps(b, 0, [6, 3])), ['bar/22']);
  const shut = make({ 25: 2, 6: 5 }, { 1: 2, 2: 2, 3: 2, 4: 2, 5: 2, 6: 2 });
  assert.deepEqual(R.legalSteps(shut, 0, [6, 3]), []);
  assert.equal(R.turns(shut, 0, 6, 3)[0].steps.length, 0);
});

test('hitting puts the blot on the bar', () => {
  const b = make({ 8: 1 }, { 20: 1 }); // opponent blot on our 5
  assert.equal(R.applyTo(b, 0, 7, 4), true);
  assert.equal(b[25 + R.BAR], 1);
  assert.equal(b[25 + 19], 0);
});

test('bearing off: exact, from the highest point if too big, only when all are home', () => {
  assert.equal(R.target(make({ 6: 1, 4: 1 }, {}), 0, 5, 6), R.OFF);
  assert.equal(R.target(make({ 4: 1, 2: 1 }, {}), 0, 3, 6), R.OFF);
  assert.equal(R.target(make({ 4: 1, 2: 1 }, {}), 0, 1, 6), null, 'a 6 may not skip the checker on the 4');
  assert.equal(R.target(make({ 7: 1, 6: 1 }, {}), 0, 5, 6), null);
  assert.equal(R.target(make({ 25: 1, 6: 1 }, {}), 0, 5, 6), null);
});

test('single, gammon, backgammon', () => {
  assert.equal(R.wonBy(make({}, { 1: 3 }), 0), 1);
  assert.equal(R.wonBy(make({}, { 1: 15 }), 0), 2);
  assert.equal(R.wonBy(make({}, { 1: 14, 19: 1 }), 0), 3);
  assert.equal(R.wonBy(make({}, { 1: 14, 25: 1 }), 0), 3);
  assert.equal(R.wonBy(make({}, { 1: 14, 18: 1 }), 0), 2);
  assert.equal(R.wonBy(make({ 1: 1 }, { 1: 15 }), 0), 0);
});

test('notation', () => {
  assert.equal(R.notation([{ from: 12, to: 6 }, { from: 6, to: 1, hit: true }]), '13/2*');
  assert.equal(R.notation([{ from: 7, to: 4 }, { from: 7, to: 4 }, { from: 5, to: 2 }, { from: 5, to: 2 }]), '8/5(2) 6/3(2)');
  assert.equal(R.notation([{ from: 24, to: 19, hit: true }, { from: 19, to: 13 }]), 'bar/20* 20/14');
  assert.equal(R.notation([{ from: 5, to: -1 }]), '6/off');
});

// An independent, deliberately naive reading of the rules, to check the fast one.
function naive(b, p, dice) {
  let best = [];
  (function go(x, left, path) {
    let moved = false;
    left.forEach((die, k) => {
      if (left.indexOf(die) !== k) return;
      for (let f = 0; f < 25; f++) {
        const t = R.target(x, p, f, die);
        if (t === null) continue;
        moved = true;
        const c = R.clone(x); R.applyTo(c, p, f, t);
        go(c, left.filter((_, j) => j !== k), path.concat(die));
      }
    });
    if (!moved) best.push({ k: R.key(x), path });
  })(b, dice, []);
  const most = Math.max(...best.map((e) => e.path.length));
  best = best.filter((e) => e.path.length === most);
  if (most === 1 && dice.length === 2) { const hi = Math.max(...best.map((e) => e.path[0])); best = best.filter((e) => e.path[0] === hi); }
  return new Set(best.map((e) => e.k));
}

test('over random games: turns(), step-by-step play and a naive reading all agree', () => {
  let checked = 0;
  for (let g = 0; g < 25; g++) {
    let b = R.startBoard(), p = g % 2;
    for (let ply = 0; ply < 200; ply++) {
      const d1 = 1 + rnd(6), d2 = 1 + rnd(6), list = R.diceList(d1, d2), all = R.turns(b, p, d1, d2);
      const ends = new Set(all.map((t) => R.key(t.board)));
      assert.equal(ends.size, all.length);
      if (d1 !== d2 || rnd(8) === 0) assert.deepEqual([...ends].sort(), [...naive(b, p, list)].sort());
      // Play a random legal step at a time, as a person would: must land on a legal end position.
      let x = R.clone(b), left = list, s;
      while ((s = R.legalSteps(x, p, left)).length) { const m = s[rnd(s.length)]; R.applyTo(x, p, m.from, m.to); left = R.without(left, m.die); }
      assert.ok(ends.has(R.key(x)));
      for (const q of [0, 1]) assert.ok(R.count(x, q) <= 15);
      checked++;
      b = x;
      if (R.wonBy(b, p)) break;
      p = 1 - p;
    }
  }
  assert.ok(checked > 1000);
});
