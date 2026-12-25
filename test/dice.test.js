const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const D = require('../js/dice.js');

test('our SHA-256 matches the platform one', () => {
  for (let n = 0; n < 200; n++) {
    const t = crypto.randomBytes(n).toString('latin1');
    assert.equal(D.fingerprint(t), crypto.createHash('sha256').update(t).digest('hex'));
  }
});

test('a sealed game always replays to the same rolls, and secrets differ', () => {
  const s = D.newSecret();
  assert.match(s, /^[0-9a-f]{64}$/);
  assert.notEqual(s, D.newSecret());
  assert.deepEqual([0, 1, 2, 3].map((n) => D.roll(s, n)), [0, 1, 2, 3].map((n) => D.roll(s, n)));
});

test('the published recipe can be followed by hand', () => {
  const s = 'a'.repeat(64);
  for (let n = 0; n < 50; n++) {
    const bytes = [...crypto.createHash('sha256').update(`${s}:${n}`).digest()].filter((x) => x < 252);
    assert.deepEqual(D.roll(s, n), [bytes[0] % 6 + 1, bytes[1] % 6 + 1]);
  }
});

test('all 36 rolls are equally likely, and rolls do not depend on the one before', () => {
  const s = '0123456789abcdef'.repeat(4), N = 72000, seen = new Array(36).fill(0), pairs = new Array(36).fill(0);
  let prev = null;
  for (let n = 0; n < N; n++) {
    const [a, b] = D.roll(s, n);
    seen[(a - 1) * 6 + b - 1]++;
    if (prev) pairs[(prev - 1) * 6 + a - 1]++;
    prev = a;
  }
  const chi = (c, tot) => c.reduce((x, o) => x + (o - tot / 36) ** 2 / (tot / 36), 0);
  // 35 degrees of freedom: 66.6 is the 0.1% point. The secret is fixed, so this never flakes.
  assert.ok(chi(seen, N) < 66.6, `rolls ${chi(seen, N)}`);
  assert.ok(chi(pairs, N - 1) < 66.6, `independence ${chi(pairs, N - 1)}`);
});
