const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/luck.js'), { Match, unpack } = require('../js/match.js'), R = require('../js/rules.js');

const near = (a, b, e) => assert.ok(Math.abs(a - b) < e, `${a} is not near ${b}`);

test('the range that fair dice usually give grows with the square root of the games', () => {
  near(L.beyond(1.96), 0.025, 0.0003); near(L.beyond(0), 0.5, 0.0003); near(L.beyond(1), 0.1587, 0.0003);
  near(L.weigh(0, 1).usual, 1.96 * 1.36, 1e-9); near(L.weigh(0, 100).usual, 19.6 * 1.36, 1e-9);
  assert.equal(L.weigh(-1.96 * 1.36 * 4, 16).one, 40);
});

test('the words fit the size of the luck and never blame fair dice', () => {
  const say = (t, n) => { const w = L.words(L.weigh(t, n)); return `${w.head}. ${w.what} ${w.so}`; };
  assert.match(say(0.1, 20), /^About even/);
  assert.match(say(-4, 16), /^A little luck against you.*cost you 4\.0 points.*perfectly ordinary/);
  assert.match(say(-8, 16), /^Luck against you.*About 1 in 14 is this far down/);
  assert.match(say(15, 16), /^Unusual luck on your side.*given you 15 points.*fair dice do that too/);
  assert.match(say(-40, 4), /Fewer than 1 in 10,000 are this far down\. After a game you can check every roll/);
  assert.match(say(-0.9, 1), /Over one game .*after one game/);
  for (let t = -40; t <= 40; t += 0.7) for (const n of [1, 3, 50, 900]) assert.ok(!/NaN|undefined|Infinity|\de\+/.test(say(t, n)), say(t, n));
});

test('tries from the bar are counted from real games, and come out as fair dice would', () => {
  let n = 0, got = 0, due = 0;
  for (let g = 0; g < 60; g++) {
    const m = new Match({ length: 0, secret: g.toString(16).padStart(64, '7') });
    m.open();
    for (let k = 0; m.s.phase !== 'over' && k < 400; k++) { if (m.s.phase === 'roll') m.roll(); const t = R.turns(m.board, m.s.turn, ...m.s.dice); for (const s of t[(k * 7) % Math.max(1, t.length)]?.steps || []) m.play(s.from, s.to); m.endTurn(); }
    const b = L.bar([m.s]);
    assert.ok(!/NaN|undefined|, \./.test(L.fromBar([m.s])), L.fromBar([m.s]));
    for (const w of ['you', 'them']) { n += b[w].n; got += b[w].in; due += b[w].due; assert.ok(b[w].in <= b[w].n); }
  }
  assert.ok(n > 300); near(got / n, due / n, 0.06);
});

test('the panel copes with no luck known yet, and with two-player games among those kept', () => {
  const d = { you: [1, 0, 0, 0, 0, 1], them: [0, 0, 0, 0, 0, 0], youRolls: 1, themRolls: 0, youDoubles: 0, themDoubles: 0 };
  assert.ok(!/NaN|undefined/.test(L.panel({ games: [{ won: true }], dice: d }, [{ mode: 'two', log: [] }])));
  assert.match(L.panel({ games: [{ luck: -2 }], dice: d }, []), /cost you 2\.0 points/);
});
