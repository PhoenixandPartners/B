const test = require('node:test');
const assert = require('node:assert/strict');
const Dice = require('../js/dice.js');

test('rollDie always returns an integer 1-6', () => {
  for (let i = 0; i < 2000; i++) {
    const d = Dice.rollDie();
    assert.ok(Number.isInteger(d) && d >= 1 && d <= 6);
  }
});

test('rollDice returns two values and expands doubles to four dice', () => {
  for (let i = 0; i < 2000; i++) {
    const r = Dice.rollDice();
    assert.equal(r.values.length, 2);
    if (r.values[0] === r.values[1]) {
      assert.equal(r.isDouble, true);
      assert.deepEqual(r.dice, [r.values[0], r.values[0], r.values[0], r.values[0]]);
    } else {
      assert.equal(r.isDouble, false);
      assert.deepEqual(r.dice, r.values);
    }
  }
});

test('distribution is statistically uniform (chi-square goodness of fit)', () => {
  const n = 60000;
  const counts = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < n; i++) counts[Dice.rollDie() - 1]++;
  const expected = n / 6;
  let chiSquare = 0;
  for (const c of counts) chiSquare += Math.pow(c - expected, 2) / expected;
  // 5 degrees of freedom; critical value at p=0.001 is ~20.5, so this only
  // fails if the RNG is meaningfully biased, not from ordinary sampling noise.
  assert.ok(chiSquare < 20.5, `chi-square too high: ${chiSquare} (counts: ${counts})`);
});
