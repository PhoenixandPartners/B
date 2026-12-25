const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../js/rules.js');
const N = require('../js/net.js');
const { LESSONS, board, dice, play, ends, met, facts } = require('../js/learn.js');

// Walk every lesson the way a player does, with the position each step starts from.
const each = (fn) => {
  for (const l of LESSONS) {
    let b = null;
    l.steps.forEach((s, i) => {
      if (s.pos) b = board(s.pos);
      const name = `${l.key} ${i + 1}`;
      fn(s, b, name, l, i);
      if (s.demo) b = play(b, s.demo.p, s.demo.dice, s.demo.play).board;
      else if (s.goal) b = play(b, 0, s.dice, s.show).board;
    });
  }
};
const finals = (s, b) => (s.dice.length === 2 ? R.turns(b, 0, ...s.dice) : ends(b, 0, s.dice));
const money = { length: 0, away: [0, 0], cube: 1, owner: -1, crawford: false, cubeOn: true, jacoby: false };

test('eight lessons of two to five steps, each with a name and a last word', () => {
  assert.equal(LESSONS.length, 8);
  assert.equal(new Set(LESSONS.map((l) => l.key)).size, 8);
  for (const l of LESSONS) { assert.ok(l.title && l.blurb && l.end); assert.ok(l.steps.length >= 2 && l.steps.length <= 5, l.key); }
});

test('every position has fifteen checkers a side and no point held by both', () => {
  each((s, b, name) => {
    if (s.pos) for (const side of s.pos) assert.equal(Object.values(side).reduce((t, n) => t + n, 0), 15, name);
    for (let i = 0; i < 24; i++) assert.ok(!(b[i] && b[25 + 23 - i]), `${name}: both on ${i + 1}`);
    for (const p of [0, 1]) assert.ok(!R.offCount(b, p) || R.allHome(b, p), `${name}: side ${p} has taken off too early`);
  });
});

test('every move shown or asked for is a complete, legal turn, written in standard notation', () => {
  let n = 0;
  each((s, b, name) => {
    for (const [p, d, text] of [s.demo && [s.demo.p, s.demo.dice, s.demo.play], s.goal && [0, s.dice, s.show], s.goal && s.goal.includes('/') && [0, s.dice, s.goal]].filter(Boolean)) {
      const t = play(b, p, d, text), all = d.length === 2 ? R.turns(b, p, ...d) : ends(b, p, d);
      assert.equal(R.notation(t.steps), text, name);
      assert.ok(all.some((x) => R.key(x.board) === R.key(t.board)), `${name}: ${text}`);
      n++;
    }
  });
  assert.ok(n > 20);
});

test('each exercise accepts what it shows; everything else legal gets a sensible nudge', () => {
  each((s, b, name) => {
    if (!s.goal) return;
    assert.ok(met(s, b, play(b, 0, s.dice, s.show).board, play(b, 0, s.dice, s.show).steps), name);
    const wrong = finals(s, b).filter((t) => !met(s, b, t.board, t.steps));
    if (s.goal === 'any') return assert.equal(wrong.length, 0, name);
    assert.ok(wrong.length, `${name} cannot be got wrong`);
    // also after the first checker only, when it already leads somewhere else
    const half = R.legalSteps(b, 0, dice(s.dice)).map((m) => { const c = R.clone(b); R.applyTo(c, 0, m.from, m.to); return { board: c, steps: [m] }; })
      .filter((h) => !s.wait && s.goal !== 'two' && !ends(h.board, 0, R.without(dice(s.dice), h.steps[0].die)).some((t) => met(s, b, t.board, h.steps.concat(t.steps))));
    for (const t of wrong.concat(half)) {
      const text = s.nudge(facts(t.board, t.steps));
      words(text, `${name} after ${R.notation(t.steps)}`);
      assert.ok(/Undo/.test(text), name);
    }
  });
});

test('only one position counts as right when a single move is asked for', () => {
  each((s, b, name) => {
    if (s.goal && s.goal.includes('/')) assert.equal(new Set(finals(s, b).filter((t) => met(s, b, t.board, t.steps)).map((t) => R.key(t.board))).size, 1, name);
  });
});

test('questions have two or three answers and exactly one is right', () => {
  each((s, b, name) => {
    if (s.ask) {
      assert.ok(s.ask.length === 2 || (s.ask.length === 3 && !s.centre), name);
      assert.equal(s.ask.filter((o) => o.ok).length, 1, name);
      for (const o of s.ask) assert.equal(!!o.ok, !o.say, `${name}: a wrong answer needs an explanation`);
    }
    if (s.pick) assert.deepEqual(facts(b, []).alone, [s.pick], name);
  });
});

function words(text, name) {
  assert.ok(text.split(/\s+/).length <= 35, `${name}: ${text.split(/\s+/).length} words: ${text}`);
  assert.ok(!/[!—–]|undefined|NaN|'|\p{Extended_Pictographic}/u.test(text), `${name}: ${text}`);
}
test('texts are short and plain', () => {
  for (const l of LESSONS) words(l.end, l.key);
  each((s, b, name) => { for (const t of [s.say, s.then, s.good, ...(s.ask || []).flatMap((o) => [o.t, o.say])]) if (t) words(t, name); });
});

test('what the lessons say about the rules is true', () => {
  const at = (key, i) => { let out; each((s, b, name) => { if (name === `${key} ${i}`) out = { s, b }; }); return out; };
  const from = (b, p, d) => R.legalSteps(b, p, d).map((m) => R.notation([m]));
  let x = at('safe', 1);
  assert.equal(R.target(x.b, 0, 23, 5), null);                                    // point 19 is blocked
  assert.equal(x.b[25 + 5], 5);
  x = at('safe', 4);
  for (let a = 1; a < 7; a++) for (let c = 1; c <= a; c++) assert.ok(!R.turns(x.b, 0, a, c).some((t) => t.steps.some((m) => m.from === 23))); // no roll escapes
  x = at('hit', 1);
  assert.equal(R.pips(play(x.b, 0, [4, 2], '24/20* 13/11').board, 1) - R.pips(x.b, 1), 20);
  x = at('hit', 3);
  assert.deepEqual(from(x.b, 0, [6, 4]), ['bar/21']);                             // the 6 is blocked, the 4 is not
  x = at('hit', 4);
  assert.deepEqual([1, 2, 3, 4, 5, 6].filter((d) => R.legalSteps(x.b, 0, [d]).length), [3]);
  x = at('off', 3);
  assert.equal(R.turns(x.b, 0, 6, 5).length, 1);                                  // forced: two from the highest point
  x = at('off', 4);
  assert.deepEqual(from(x.b, 0, [4]), ['6/2', '5/1']);
  each((s, b, name) => { if (s.won) assert.equal(R.wonBy(s.goal ? play(b, 0, s.dice, s.show).board : b, 0), s.won, name); });
});

test('the pip counts in the race lesson are as stated', () => {
  const race = LESSONS.find((l) => l.key === 'race').steps;
  assert.ok(R.pips(board(race[0].pos), 0) < R.pips(board(race[0].pos), 1));
  assert.ok(R.isRace(board(race[0].pos)));
  assert.equal(R.pips(board(race[1].pos), 0) - R.pips(board(race[1].pos), 1), 35);
});

test('the strategy agrees with the strong player', () => {
  const same = (a, b) => R.key(Int8Array.from(a)) === R.key(b);
  each((s, b, name) => {
    if (s.goal && s.goal.includes('/') && s.goal !== '13/6') assert.ok(same(N.rank(b, 0, s.dice[0], s.dice[1], money, { plies: 1, keep: 1 })[0].board, play(b, 0, s.dice, s.goal).board), `${name}: ${s.goal} is not the best move`);
    if (s.demo && s.demo.play.startsWith('bar')) assert.ok(same(N.rank(b, 1, ...s.demo.dice, money, { plies: 1, keep: 1 })[0].board, play(b, 1, s.demo.dice, s.demo.play).board), name);
    if (!s.win) return;
    const mine = !s.cube.offer, c = N.cube(b, mine ? 0 : 1, money, { plies: 1 }), w = mine ? c.out[0] : 1 - c.out[0], pick = s.ask.find((o) => o.ok).t;
    assert.ok(Math.abs(w - s.win) < 0.02, `${name}: wins ${w}`);
    assert.equal(mine ? (c.double ? 'Double' : 'Roll') : c.take ? 'Take' : 'Drop', pick, name);
    if (s.offer) assert.ok(!c.take, `${name}: dark should drop`);
    if (!mine) assert.ok(c.double, `${name}: dark should double`);
  });
});

test('far behind, the two back checkers stay back as a pair whatever is rolled', () => {
  const b = board(LESSONS.find((l) => l.key === 'race').steps[1].pos);
  for (let a = 1; a < 7; a++) for (let c = 1; c <= a; c++) {
    // On 20, or with 2-2 a step up on 18: still behind the checkers dark has to bring home.
    const list = N.rank(b, 0, a, c, money, { plies: 1, keep: 99 }), pair = list.find((t) => t.board[19] === 2 || t.board[17] === 2);
    assert.ok(pair && list[0].eq - pair.eq < 0.005, `${a}-${c}: breaking up is better`);
  }
});

test('one win in four is where taking and dropping cost the same', () => {
  const [games, won, up, same] = LESSONS.find((l) => l.key === 'cube').steps.find((s) => s.sums).sums;
  assert.equal(won * up - (games - won) * 2, -same);
  assert.equal(games, same);
});
