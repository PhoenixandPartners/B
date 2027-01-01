const test = require('node:test');
const assert = require('node:assert/strict');
const O = require('../js/odds.js'), T = require('../js/trophies.js'), { LEVELS } = require('../js/net.js');

const by = (k) => LEVELS.find((l) => l.key === k), book = (o) => ({ ...T.blank(), ...o });
const play = (lvl, won, n = 1, o = {}) => Array.from({ length: n }, () => ({ lvl, won, len: 5, ...o }));

test('chances fall from the weakest opponent to the strongest, and a longer match favours the stronger side', () => {
  const f = O.form([], book(), LEVELS);
  for (const len of [0, 1, 5, 11]) { const c = LEVELS.map((l) => O.chance(f, l, len)); c.reduce((a, b) => { assert.ok(a > b); return b; }); }
  assert.ok(O.chance(f, by('caspian'), 11) < O.chance(f, by('caspian'), 1));
  assert.ok(O.chance(f, by('bibi'), 11) > O.chance(f, by('bibi'), 1));
  assert.equal(O.chance(f, by('mei'), 0), O.chance(f, by('mei'), 1));
});

test('a new player is offered a fair match, and told it is a guess', () => {
  const f = O.form([], book(), LEVELS);
  assert.equal(O.good(f, LEVELS, 5).key, 'rosa');
  assert.ok(f.guess);
  assert.ok(!O.form(play('rosa', true, 5), book(), LEVELS).guess);
});

test('results and accuracy both move the estimate; games with hints do not', () => {
  const at = (g, b) => O.chance(O.form(g, b || book(), LEVELS), by('otto'), 5), fresh = at([]);
  assert.ok(at(play('otto', false, 4)) < fresh - 0.03 && at(play('otto', true, 4)) > fresh + 0.03);
  assert.ok(at(play('otto', false, 4, { acc: 92, n: 25 })) > at(play('otto', false, 4, { acc: 75, n: 25 })) + 0.1);
  assert.equal(at(play('otto', false, 4, { help: 1 })), fresh);
  assert.ok(Math.abs(at(play('otto', true, 9, { acc: 90, n: 25 })) - at(play('otto', true, 9, { acc: 90, n: 25, pr: 10.4 }))) < 0.06, 'older records without an error rate come out about the same');
});

test('someone who loses four in a row to Otto and plays about as well as the measured player wins about a third', () => {
  const p = O.chance(O.form(play('otto', false, 4, { acc: 83, n: 25 }), book({ rating: 1480, rated: 5 }), LEVELS), by('otto'), 5);
  assert.ok(p > 0.28 && p < 0.4, String(p));
});

test('a settled rating counts even when the statistics were cleared', () => {
  assert.ok(['idris', 'vera', 'caspian'].includes(O.good(O.form([], book({ rating: 1820, rated: 900 }), LEVELS), LEVELS, 5).key));
});

test('a clear run brings a suggestion in the right direction, and nothing else does', () => {
  const say = (g, b) => O.suggest(O.form(g, b || book(), LEVELS), g, LEVELS, 5);
  assert.equal(say([]), null);
  assert.equal(say(play('otto', false, 3)), null);
  const lost = say(play('otto', false, 4));
  assert.equal(lost.to.key, 'rosa'); assert.match(lost.say, /lost the last 4 games to Otto\. Rosa/);
  assert.equal(say([...play('otto', false, 4), ...play('mei', true)]), null);
  const won = say(play('rosa', true, 9), book({ rating: 1600, rated: 100 }));
  assert.ok(won.won && won.to.rating > by('rosa').rating);
  assert.equal(say(play('bibi', false, 6)), null, 'nobody is easier than Bibi');
  const m = [0, 1, 2].flatMap(() => [...play('otto', true), ...play('otto', false, 1), ...play('otto', false, 1, { match: true })]);
  assert.equal(O.streak(m).of, 'matches'); assert.equal(O.streak(m).n, 3);
});

test('the words match the numbers', () => {
  assert.equal(O.short(0.43), '4 in 10'); assert.equal(O.short(0.05), '1 in 20'); assert.equal(O.short(0.02), 'rarely'); assert.equal(O.short(0.95), '19 in 20');
  assert.equal(O.sentence(0.38, 5), 'You would win about 4 matches in\u00a010.');
  assert.equal(O.sentence(0.12, 0), 'You would win about 1 game in\u00a010.');
  assert.equal(O.sentence(0.51, 3), 'You would win about half the matches.');
  for (let p = 0; p <= 1; p += 0.01) for (const len of [0, 7]) assert.ok(!/undefined|NaN|10 in 10|\b0 in/.test(O.sentence(p, len) + O.short(p)), `${p}`);
});
