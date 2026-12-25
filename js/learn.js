// Eight short lessons on the real board, for someone who has never played.
// The first half is plain data plus the few pure functions needed to check it
// (test/learn.test.js does); the second half plays it, on the game's own board.
(function (root) {
  const node = typeof module !== 'undefined' && module.exports;
  const R = node ? require('./rules.js') : root.BG.Rules;

  // ---- the lessons
  // Positions are [yours, dark's], each as {point: checkers} from that side's own
  // point 1; 25 is the bar and `off` completes the fifteen. A step without `pos`
  // carries on from where the last one ended. Kinds of step:
  //   demo      plays a move for you to watch
  //   goal      your move: 'any', or the one turn we want (written as in a game log)
  //   ask       a question; `centre` puts the answers on the buttons in the middle
  //   pick      tap the point that answers the question
  //   otherwise something to read
  const START = { 24: 2, 13: 5, 8: 3, 6: 5 };
  const HOME = { 8: 1, 7: 1, 6: 5, 5: 3, 4: 3, 3: 2 };              // 78 pips
  const FAR = { 10: 2, 8: 2, 6: 5, 5: 3, 4: 3 };                    // 93 pips
  const opening = [START, START];
  const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven'];
  const alone = (x) => (x.alone.length === 1 ? `one checker alone, on ${x.alone[0]}` : `${WORDS[x.alone.length]} checkers alone`);
  const leap = (x) => (x.alone.length ? `That works, but it leaves ${alone(x)}.` : 'That works, but your back checkers are still stuck behind.');
  const meet = (x) => (x.alone.length ? `That works, but it leaves ${alone(x)}. Tap Undo and look for two checkers that can meet on one point.` : 'That is safe, but there is something stronger. Tap Undo and look for two checkers that can meet on one point.');

  const LESSONS = [
    {
      key: 'board', title: 'The board', blurb: 'Where home is, and which way you move',
      steps: [
        { pos: opening, glow: true, say: 'You have the fifteen light checkers. Your opponent has the fifteen dark ones. Every game starts exactly like this.' },
        { pos: opening, zone: 0, say: 'The triangles are called points. Points 1 to 6, lit up here, are your home. Bring all your checkers there, then take them off. First to finish wins.' },
        { pos: opening, route: 0, demo: { p: 0, dice: [6, 5], play: '24/13' }, say: 'Your checkers travel this way round, from point 24 down to point 1.' },
        {
          pos: opening, dice: [3], goal: 'any', show: '8/5',
          say: 'This die shows 3, so one checker moves three points. Tap a glowing checker, then tap where it goes. You can also drag it.',
          good: 'That is all a move is. Count the points, always toward home.',
        },
        { pos: opening, zone: 1, route: 1, demo: { p: 1, dice: [6, 4], play: '24/14' }, say: 'Dark travels the other way, to the lit corner. So the two of you have to get past each other, and that is the game.' },
      ],
      end: 'You know the board now. Next, two dice at once.',
    },
    {
      key: 'dice', title: 'Two dice', blurb: 'One checker or two, and what doubles do',
      steps: [
        {
          pos: opening, dice: [5, 3], roll: true, done: true, goal: 'two', show: '13/10 13/8',
          say: 'Each turn you throw two dice. The next thing to do is always in the middle of the board. Tap Roll.',
          then: 'Move one checker five points and a different one three. Then tap Done. Undo takes a move back.',
          nudge: () => 'You moved one checker twice. That is allowed, and it comes next. For now, tap Undo and use two different checkers.',
          good: 'That is a whole turn. Nothing counts until you tap Done, so feel free to try things out.',
        },
        {
          pos: opening, dice: [4, 3], goal: '13/6', show: '13/6',
          say: 'One checker can also use both dice. Take one from 13 all the way to 6.',
          nudge: () => 'Legal, but here we want one checker to go the whole way. Tap Undo, then take one from 13 to 6.',
          good: 'Seven points in one go. It touches down on the way, so at least one of the two stops must be open.',
        },
        {
          pos: opening, dice: [2, 2], roll: true, goal: 'any', show: '13/11(2) 6/4(2)',
          say: 'Now try another roll.',
          then: 'Two the same is a double, and you play it four times. Move four 2s, with any checkers you like.',
          good: 'Four moves instead of two. A double at the right moment can turn a game around.',
        },
        {
          pos: opening, dice: [5, 5], say: 'You roll double 5. How many points do you move in all?',
          ask: [{ t: '10', say: 'That would be two 5s. A double is played four times, not twice.' }, { t: '20', ok: true }, { t: '25', say: 'Close. That is five 5s, and a double gives you four.' }],
          good: 'Four 5s make 20. One more rule: if you can play both dice, you must. If nothing can move, your turn passes.',
        },
      ],
      end: 'Two dice: two checkers, or one going further. Doubles are played four times.',
    },
    {
      key: 'safe', title: 'Safe and alone', blurb: 'Where you can land, and what to protect',
      steps: [
        {
          pos: opening, dice: [5], aim: [24, 19], say: 'Two or more checkers hold a point, and the other side cannot land there. Can your checker on 24 move five?',
          ask: [{ t: 'Yes', say: 'Look at point 19. Dark has more than one checker there, so the point is taken.' }, { t: 'No', ok: true }],
          good: 'Right. Dark holds point 19, so it is blocked. It works for you too: any point where you have two is safe.',
        },
        {
          pos: [{ 24: 2, 13: 4, 9: 1, 8: 3, 6: 5 }, START], pick: 9, say: 'A checker on its own is called a blot, and it can be hit. One of yours is alone. Tap it.',
          nudge: (x) => (x.n ? `You have ${WORDS[x.n]} checkers there, so they are safe. Look for the one with no partner.` : 'Not that one. Look for a light checker with no partner.'),
          good: 'That is your blot. If dark lands on it, it has to go all the way back and start again.',
        },
        {
          dice: [4, 1], goal: '9/5 6/5', show: '9/5 6/5', wait: true,
          say: 'You rolled 4 and 1. Play them so that no checker of yours is left alone.',
          nudge: (x) => `That works, but it leaves ${alone(x)}. Tap Undo and try to bring two together on one point.`,
          good: 'Two checkers met on point 5. They protect each other, and now dark cannot land there.',
        },
        {
          pos: [{ 24: 1, 13: 3, 8: 4, 6: 4, 5: 3 }, { 7: 2, 6: 3, 5: 3, 4: 3, 3: 2, 2: 2 }], say: 'Dark has a wall of six points ahead of your checker on 24. Which roll gets it out?',
          ask: [{ t: '6 and 5', say: 'Both landing spots are held. A checker has to touch down after each die, and here it cannot.' }, { t: 'Double 6', say: 'Even the first 6 lands on a point dark holds, so it cannot start.' }, { t: 'No roll', ok: true }],
          good: 'A wall of six cannot be passed. Even four in a row is hard to escape, so try to build one in front of dark.',
        },
      ],
      end: 'Two together are safe. One alone is a blot. Points in a row make a wall.',
    },
    {
      key: 'hit', title: 'Hitting', blurb: 'Send a checker back, and come in from the bar',
      steps: [
        {
          pos: [START, { 24: 2, 13: 4, 9: 1, 8: 3, 6: 4, 5: 1 }], dice: [4, 2], goal: '24/20* 13/11', show: '24/20* 13/11',
          say: 'Dark’s checker on 20 is alone. Hit it with the 4, from 24. Then play the 2 from 13 to 11.',
          nudge: (x) => (x.hits ? 'Good hit. For this lesson, tap Undo and play the 2 from 13 to 11.' : 'Legal, but the chance slips away. Tap Undo and use the 4 to land on point 20.'),
          good: 'Hit. Dark’s checker waits on the bar, in the middle, and has lost 20 points of travel.',
        },
        { demo: { p: 1, dice: [4, 1], play: 'bar/21 6/5*' }, say: 'Dark must bring it back in before moving anything else. A 4 brings it in on your point 4. Then the 1 hits you.' },
        {
          dice: [6, 4], roll: true, goal: 'any', show: 'bar/21 11/5',
          say: 'Now you are on the bar. You come in on the far side: a 1 is point 24, a 2 is point 23, and so on. Tap Roll.',
          then: 'The 6 would be point 19, which dark holds. Bring your checker in with the 4, then play the 6 anywhere.',
          good: 'You are back in the game. If both numbers had been blocked, you would have lost your turn.',
        },
        {
          pos: [{ 25: 1, 13: 5, 8: 3, 6: 6 }, { 8: 2, 6: 3, 5: 3, 4: 3, 2: 2, 1: 2 }], say: 'You are on the bar, and dark holds five of the six points. Which number lets you in?',
          ask: [{ t: '3', ok: true }, { t: '4', say: 'A 4 is point 21, and dark holds it. Count in from 24 to the open point.' }, { t: '6', say: 'A 6 is point 19, and dark holds it. Count in from 24 to the open point.' }],
          good: 'Point 22 is open, and that is a 3. Without one you miss your turn. The more points a home holds, the more a hit hurts.',
        },
        {
          pos: [START, { 24: 1, 20: 1, 13: 5, 8: 3, 6: 5 }], dice: [3, 1], goal: '8/5* 6/5', show: '8/5* 6/5',
          say: 'A dark checker is alone on your point 5. Land two checkers on it, so it cannot hit you back there.',
          nudge: (x) => (x.hits && x.at(5) === 1 ? 'You hit it, but now yours is alone, and dark can hit it on the way in. Tap Undo and bring two there.' : 'Legal, but dark keeps your best point. Tap Undo and find two checkers that can both reach 5.'),
          good: 'Hit and covered. This is one of the best things a roll can do.',
        },
      ],
      end: 'Land on a blot to send it to the bar. From the bar, come in first.',
    },
    {
      key: 'off', title: 'Taking checkers off', blurb: 'How a game finishes',
      steps: [
        {
          pos: [{ 6: 3, 5: 3, 4: 3, 3: 2, 2: 2, 1: 2 }, { 6: 4, 5: 3, 4: 3, 3: 2, 2: 2, 1: 1 }], dice: [5, 3], goal: '5/off 3/off', show: '5/off 3/off',
          say: 'All fifteen are home, so now they can leave. A 5 takes one off point 5, a 3 takes one off point 3. Tap one, then the tray at the side.',
          nudge: () => 'That is legal, but it only moves a checker inside your home. Tap Undo and take one off with each die.',
          good: 'Two off, thirteen to go. The first side to take off all fifteen wins.',
        },
        {
          pos: [{ 8: 1, 6: 4, 5: 3, 4: 3, 3: 2, 2: 2 }, { 6: 4, 5: 3, 4: 3, 3: 2, 2: 1, off: 2 }], dice: [6, 3], goal: '8/5 6/off', show: '8/5 6/off',
          say: 'One checker is still outside, on 8. Nothing may leave until it is home. Bring it in with the 3, then use the 6.',
          nudge: (x) => (x.at(2) > 2 ? 'It is home, but the small number was enough for that. Tap Undo and save the 6 for taking one off point 6.' : 'Legal, but the 6 can take a checker off point 6. Tap Undo and try the 3 from 8 first.'),
          good: 'Small number to come in, big number to take off. Not a step wasted.',
        },
        {
          pos: [{ 4: 2, 3: 2, 2: 2, 1: 1, off: 8 }, { 6: 1, 5: 2, 3: 2, 2: 2, off: 8 }], dice: [6, 5], goal: 'any', show: '4/off(2)',
          say: 'You rolled 6 and 5, but your highest point is 4. A number that is too big takes a checker from the highest point. Try it.',
          good: 'Both came off. Near the end, big numbers always do the job.',
        },
        {
          pos: [{ 6: 2, 5: 1, 3: 2, 2: 2, 1: 1, off: 7 }, { 6: 1, 5: 2, 3: 2, 2: 2, off: 8 }], dice: [4], say: 'This time point 4 is empty, but you have checkers higher up. What does a 4 do?',
          ask: [{ t: 'Takes one off 3', say: 'Not yet. While anything stands above 4, the 4 has to be played as a normal move.' }, { t: 'Moves one down', ok: true }],
          good: 'Right, one from 5 or 6. A number takes from a lower point only when nothing is left above it.',
        },
      ],
      end: 'First bring everyone home. Then take one off with each die whenever you can.',
    },
    {
      key: 'race', title: 'Winning the race', blurb: 'Pip count, gammons and backgammons',
      steps: [
        {
          pos: [HOME, FAR], say: 'The big number by each name is the pip count: all the steps that side still has to go. Who is ahead?',
          ask: [{ t: 'You', ok: true }, { t: 'Dark', say: 'Dark has the bigger number, so dark has further to go.' }],
          good: 'You need {you}, dark needs {dark}. Lower is better. Once you are past each other and ahead, just hurry home.',
        },
        {
          pos: [{ 20: 2, 13: 3, 8: 3, 6: 4, 5: 3 }, { 13: 3, 8: 3, 6: 5, 4: 2, 3: 2 }], say: 'Now you are 35 behind. Dark still has to pass your two checkers on 20. What is the plan?',
          ask: [{ t: 'Run for home', say: 'You would most likely lose that race. You need dark to slip up first.' }, { t: 'Wait for a chance to hit', ok: true }],
          good: 'A hit is your way back. Keep those two back as a pair, build your home, and pounce if dark leaves a blot.',
        },
        {
          pos: [{ 2: 1, 1: 1, off: 13 }, { 13: 2, 8: 4, 6: 5, 5: 2, 4: 2 }], dice: [3, 2], goal: 'any', show: '2/off 1/off', won: 2,
          say: 'Two checkers left, and dark has not taken any off yet. Finish the game.',
          good: 'You win, and it is a gammon. It counts double, because dark had taken nothing off.',
        },
        {
          pos: [{ off: 15 }, { 24: 1, 13: 2, 8: 3, 6: 5, 5: 2, 4: 2 }], won: 3, say: 'A plain win is 1 point, a gammon 2. Here dark also has a checker stuck in your home: a backgammon. What is it worth?',
          ask: [{ t: '2 points', say: 'That is a gammon. A backgammon goes one better.' }, { t: '3 points', ok: true }],
          good: 'Three points. It counts the same if the checker is on the bar. It is rare, so enjoy it when it comes.',
        },
      ],
      end: 'The lower pip count leads the race. Win before dark takes one off and it counts double.',
    },
    {
      key: 'cube', title: 'The doubling cube', blurb: 'When to raise the stakes, and when to say no',
      steps: [
        {
          pos: [HOME, FAR], cube: { value: 1, owner: -1 }, centre: true, offer: 2, win: 0.85, say: 'The cube doubles what a game is worth. It rests on 64, which stands for 1. You win about 85 games in 100 from here, so offer it. Tap Double.',
          ask: [{ t: 'Roll', say: 'You could, but then dark plays on for no extra cost. You are far ahead, so tap Double.' }, { t: 'Double', ok: true }],
          good: 'Dark would lose more by playing on, so it gives up, and you win right there. You can only double before you roll.',
        },
        {
          pos: [{ 8: 3, 6: 5, 5: 3, 4: 3, 3: 1 }, HOME], cube: { value: 2, owner: -1, offer: true }, after: { value: 2, owner: 0 }, centre: true, win: 0.29, say: 'Now dark doubles. Take, and you play for 2 points. Drop, and you lose 1 now. You win about 3 games in 10 from here.',
          ask: [{ t: 'Take', ok: true }, { t: 'Drop', say: 'Dropping costs 1 point every time. With 3 wins in 10, playing on costs a little less than that. Tap Take.' }],
          good: 'Right. The cube is yours now, so only you may double next.',
        },
        {
          sums: [4, 1, 2, 4], say: 'Here is why. Over four games, dropping costs 4 points. Take them all and win just one: 2 points up, 6 down. What does that cost?',
          ask: [{ t: 'Also 4', ok: true }, { t: '8', say: 'Take the 2 you won away from the 6 you lost.' }],
          good: 'The same. So with one win in four, taking is as good as dropping. With more than that, take.',
        },
        {
          pos: [FAR, HOME], cube: { value: 2, owner: -1, offer: true }, after: { value: 1, owner: -1 }, centre: true, win: 0.15, say: 'Dark doubles again, in another game. This time you win about 15 games in 100. What do you do?',
          ask: [{ t: 'Take', say: 'Brave, but 15 in 100 is less than one in four. Over time that costs more than 1 point a game.' }, { t: 'Drop', ok: true }],
          good: 'Less than one in four, so let it go. Lose 1 point and start again.',
        },
        {
          pos: [HOME, { 9: 1, 8: 1, 6: 5, 5: 3, 4: 3, 3: 2 }], cube: { value: 1, owner: -1 }, centre: true, win: 0.63, say: 'You are just in front, winning about 6 games in 10. Double now, or roll?',
          ask: [{ t: 'Roll', ok: true }, { t: 'Double', say: 'Too soon. Dark would happily take, and then only dark could double. Tap Roll.' }],
          good: 'Right, it is early. A good rule: offer the cube when you win about 7 games in 10.',
        },
      ],
      end: 'Offer at about 7 wins in 10. Take with better than 1 in 4.',
    },
    {
      key: 'open', title: 'Good first moves', blurb: 'Four opening rolls worth knowing',
      steps: [
        {
          pos: opening, dice: [3, 1], best: true, goal: '8/5 6/5', show: '8/5 6/5', nudge: meet,
          say: 'You start with 3 and 1. Two checkers can meet on point 5, the most useful point to hold. Find them.',
          good: 'The best opening roll of all. It blocks dark and makes your home stronger.',
        },
        {
          pos: opening, dice: [4, 2], best: true, goal: '8/4 6/4', show: '8/4 6/4', nudge: meet,
          say: 'A 4 and a 2. Same idea: bring two checkers together inside your home.',
          good: 'Point 4 is yours. Each point you hold at home makes a hit hurt more.',
        },
        {
          pos: opening, dice: [6, 1], best: true, goal: '13/7 8/7', show: '13/7 8/7', nudge: meet,
          say: 'A 6 and a 1. This time make a point just outside your home.',
          good: 'You hold 6, 7 and 8 in a row. Dark’s two back checkers will find it harder to get out.',
        },
        {
          pos: opening, dice: [6, 5], best: true, goal: '24/13', show: '24/13',
          say: 'A 6 and a 5 cannot make a point. But they can take one of your back checkers all the way to safety.',
          nudge: (x) => `${leap(x)} Tap Undo and use both dice on one checker from 24.`,
          good: 'From 24 to 13. It is called lover’s leap, and it leaves one less checker to worry about at the back.',
        },
      ],
      end: 'Make points early, and get your back checkers moving. You are ready for a real game.',
    },
  ];

  // ---- checking and playing the data
  const board = (pos) => {
    const b = new Int8Array(50);
    pos.forEach((side, p) => { for (const k of Object.keys(side)) if (k !== 'off') b[p * 25 + (k - 1)] = side[k]; });
    return b;
  };
  const dice = (d) => (d.length === 2 ? R.diceList(...d).sort((x, y) => y - x) : d.slice());
  // Play a turn written as in a game log. Throws if any part of it is illegal.
  function play(b, p, d, text) {
    const spot = (t) => (t === 'bar' ? R.BAR : t === 'off' ? R.OFF : t - 1), at = R.clone(b), steps = [];
    let left = dice(d);
    for (const leg of text.split(' ')) {
      const [, from, to, , n] = leg.match(/^(\w+)\/(\w+)(\*?)(?:\((\d)\))?$/);
      for (let k = 0; k < (n || 1); k++) {
        const go = R.destinations(at, p, left, spot(from)).find((x) => x.to === spot(to));
        if (!go) throw new Error(`${text} is not legal with ${d}`);
        for (const m of go.steps) { R.applyTo(at, p, m.from, m.to); left = R.without(left, m.die); steps.push(m); }
      }
    }
    return { board: at, steps, left };
  }
  // Every position a turn can finish in from here, as [{board, steps}].
  function ends(b, p, left) {
    const out = [], seen = new Set();
    (function walk(at, rest, steps) {
      const next = R.legalSteps(at, p, rest), k = R.key(at) + rest;
      if (seen.has(k)) return;
      seen.add(k);
      if (!next.length) { out.push({ board: at, steps }); return; }
      for (const m of next) { const c = R.clone(at); R.applyTo(c, p, m.from, m.to); walk(c, R.without(rest, m.die), steps.concat(m)); }
    })(b, left, []);
    return out;
  }
  // Has the player done what this step asks? `steps` is the finished turn.
  function met(step, start, b, steps) {
    if (step.goal === 'any') return true;
    if (step.goal === 'two') { const [x, y] = steps; return x.to !== y.from || start[x.to] > 0; } // not one checker twice
    return R.key(b) === R.key(play(start, 0, step.dice, step.goal).board);
  }
  // What a nudge may talk about.
  const facts = (b, steps) => ({ alone: [...Array(24).keys()].filter((i) => b[i] === 1).map((i) => i + 1).reverse(), hits: steps.filter((m) => m.hit).length, at: (n) => b[n - 1] });

  const api = { LESSONS, board, dice, play, ends, met, facts };
  if (node) { module.exports = api; return; }

  // ---- on screen
  const { Match, pack, Store, Sound } = root.BG, { $, esc, wait } = root.BG.util, S = Store.settings, KEY = 'backgammon.v2.lessons';
  const TEXT = 172;                                                 // height of the card on an upright screen
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (_) { return {}; } };
  const passed = read();
  let fresh = false;                                                // passed just now, trophy not looked at yet
  const pass = (k) => { fresh = fresh || !passed[k]; passed[k] = 1; try { localStorage.setItem(KEY, JSON.stringify(passed)); } catch (_) { /* remembered until the page closes */ } };
  const award = () => { // once the last card (or the list) is up, so a trophy has the stage to itself
    if (fresh && root.BG.App && root.BG.App.earn) root.BG.App.earn('lessons', LESSONS.filter((l) => passed[l.key]).length);
    fresh = false;
  };
  const upNext = () => LESSONS.find((l) => !passed[l.key]);

  const CSS = `
.lessons { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 270px), 1fr)); gap: 8px; }
.lessons button { display: grid; grid-template-columns: 34px 1fr; align-items: center; gap: 0 12px; min-height: 62px; padding: 9px 14px 9px 10px; border: 0; border-radius: 12px; background: var(--panel2); text-align: left; font-weight: 700; line-height: 1.25; }
.lessons i { width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; font: 400 20px/1 var(--show); font-variant-numeric: lining-nums; box-shadow: inset 0 0 0 2px var(--line); }
.lessons .ok i { background: var(--accent); color: var(--accentInk); box-shadow: none; }
.lessons svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 3; stroke-linecap: round; stroke-linejoin: round; }
.lessons small { display: block; font-weight: 500; font-size: 13.5px; color: var(--dim); }
.tall.lesson #card { height: var(--text); }
.lesson ~ #toast { pointer-events: none; }
.lhead { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 8px; line-height: 1.2; }
.wide .lhead b { display: none; }
.lhead span { display: flex; gap: 5px; }
.lhead i { width: 8px; height: 8px; border-radius: 50%; box-shadow: inset 0 0 0 1.5px var(--dim); }
.lhead i.f { background: var(--accent); box-shadow: none; }
.lask { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
.lask .btn { flex: 1 1 auto; min-height: 44px; padding: 6px 12px; font-size: 15px; line-height: 1.2; }
.lhead ~ p { text-wrap: pretty; }
#card .btn[disabled] { text-decoration: line-through; }
.lzone { position: absolute; border-radius: 6px; background: color-mix(in srgb, var(--glow) 17%, transparent); box-shadow: inset 0 0 0 3px var(--glow), inset 0 0 26px var(--glow); animation: pop .25s ease-out; }`;

  const Learn = {
    active: null,

    list(app) {
      this.app = app;
      if (!$('learn-css')) {
        const st = document.createElement('style'); st.id = 'learn-css'; st.textContent = CSS; document.head.append(st);
        document.addEventListener('click', (e) => { const b = e.target.closest('[data-lesson]'); if (b) this.start(b.dataset.lesson); });
      }
      const next = upNext(), some = LESSONS.some((l) => passed[l.key]);
      const tick = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 13l4.500 4.500L19 7"/></svg><b class="sr">Done</b>';
      app.open('Learn to play', `<div class="lessons">${LESSONS.map((l, i) => `<button data-lesson="${l.key}" class="${passed[l.key] ? 'ok' : ''}"><i>${passed[l.key] ? tick : i + 1}</i><span>${esc(l.title)}<small>${esc(l.blurb)}</small></span></button>`).join('')}</div>`,
        next ? `<button class="btn pri fill" data-lesson="${next.key}">${some ? `Go on with lesson ${LESSONS.indexOf(next) + 1}` : 'Start with lesson 1'}</button>` : '<button class="btn pri fill" data-go="bot">Play the computer</button>', true);
    },

    // ---- borrow the game's board, and give it back exactly as it was
    start(key) {
      const L = LESSONS.find((l) => l.key === key);
      if (this.active) { Object.assign(this.active, { L }); return this.step(0); }
      const app = this.app, play = app.play, v = this.view = play.view;
      play.stop();                                                  // also saves a game in progress
      clearInterval(play.count); play.count = null;
      const a = this.active = { L, run: 0, i: 0, listen: new AbortController(), kept: { m: play.m, on: v.on, repaint: v.repaint, viewer: v.viewer, sides: v.sides, main: $('c-main').onclick, undo: $('c-undo').onclick, alt: $('c-alt').onclick } };
      play.m = null; play.rev = null; play.sel = null; play.hinted = null; play.auto = false; // with no match there is nothing a lesson could save
      app.screen = 'play'; $('app').dataset.screen = 'play';
      app.close();
      v.on = { lift: (i) => this.lift(i), tap: (i) => this.tap(i), drop: (x, y) => this.go(x, y), cancel: () => this.marks(), dice: () => this.tapDice() };
      v.repaint = () => this.marks();
      $('c-main').onclick = () => this.main(); $('c-undo').onclick = () => this.undo(); $('c-alt').onclick = () => this.alt();
      v.viewer = 0; v.speed = play.speed;
      v.clearDice(); v.clearArrows(); v.clearMarks();
      this.dress([0, 1], true);                                     // you are always light, and points need their numbers
      app.tools();
      const menu = $('tools').querySelector('[data-go=menu]');
      if (menu) menu.lastChild.textContent = 'Lessons';
      const o = { signal: a.listen.signal };
      $('app').classList.add('lesson'); $('card').classList.remove('over');
      a.sizer = new ResizeObserver(() => this.fit()); a.sizer.observe($('app')); // runs after the app's own
      $('card').addEventListener('click', (e) => { const b = e.target.closest('[data-l]'); if (b) this.press(b.dataset.l); }, o);
      document.addEventListener('keydown', (e) => this.key(e), o);
      this.step(0);
    },
    leave() {
      const a = this.active, k = a.kept, app = this.app, play = app.play, v = this.view;
      a.run++; a.listen.abort(); a.sizer.disconnect();
      this.active = null;
      v.on = k.on; v.repaint = k.repaint; v.viewer = k.viewer;
      $('c-main').onclick = k.main; $('c-undo').onclick = k.undo; $('c-alt').onclick = k.alt;
      play.m = k.m;
      v.clearDice(); v.clearArrows(); v.clearMarks(); v.hot.classList.remove('live');
      v.setCube({ offer: false });
      this.dress(k.sides, S.numbers);
      for (const id of ['c-main', 'c-undo', 'c-alt']) $(id).hidden = true;
      for (const id of ['plate0', 'plate1']) $(id).dataset.h = '';
      $('card').innerHTML = ''; $('match').innerHTML = ''; $('tools').innerHTML = '';
      app.tools();
      $('app').classList.remove('lesson');
      app.fit();
    },
    // Lessons need more room for words than a game does. Give the card a fixed
    // share, so the board stays put while the text changes.
    fit() {
      if (!this.active) return;
      const el = $('app'), v = this.view, cs = getComputedStyle($('play')), sum = (x, y) => parseFloat(cs[x]) + parseFloat(cs[y]);
      const pw = innerWidth - sum('paddingLeft', 'paddingRight'), ph = innerHeight - sum('paddingTop', 'paddingBottom');
      if (el.classList.contains('wide')) {
        const at = (k) => parseFloat(el.style.getPropertyValue(k)), l = at('--lw'), r = at('--rw'), want = Math.min(240, Math.max(150, innerWidth * 0.2));
        if (!(r < want)) return;
        const lw = Math.max(104, Math.min(l, l + r - want)), w = Math.min(v.w, pw - 20 - lw - want);
        el.style.setProperty('--lw', lw + 'px'); el.style.setProperty('--rw', want + 'px');
        v.resize(Math.floor(w), Math.floor(Math.min(v.h, w / 1.27)));
      } else {
        const room = ph - $('plate1').offsetHeight - $('plate0').offsetHeight - 30, h = Math.floor(Math.min(v.h, Math.max(room - TEXT, pw * 0.94)));
        el.style.setProperty('--text', Math.min(TEXT, room - h) + 'px');
        v.resize(Math.floor(Math.min(v.w, h / 1.04)), h);
      }
    },
    dress(sides, numbers) { // repainting is slow, so only when something differs
      const v = this.view;
      if (v.sides[0] === sides[0] && v.look.numbers === numbers) return;
      v.sides = sides; v.setLook({ numbers });
    },
    exit() {
      if (!this.active) return;
      this.leave();
      this.app.home();
      this.list(this.app);
      award();
    },

    // ---- one step
    get s() { return this.active.L.steps[this.active.i]; },
    async step(i) {
      const a = this.active, v = this.view, run = ++a.run, s = a.L.steps[i];
      Object.assign(a, { i, phase: 'read', busy: false, m: null, sel: null, queued: null, hint: false, bad: false, tried: new Set(), text: s.say });
      if (s.pos) a.start = board(s.pos); else if (i) a.start = a.end;
      a.end = a.start;
      v.speed = this.app.play.speed; v.sound = this.app.play.noise; // the demo behind the menu may have changed both
      if (!s.sums) v.setCube({ show: !!s.cube, value: 1, owner: -1, offer: false, ...s.cube });
      v.clearDice(); v.clearArrows(); v.clearMarks();
      v.show(a.start, { glide: true });
      if (s.dice && !s.roll) v.setDice(0, dice(s.dice));
      if (s.roll) a.phase = 'roll';
      else if (s.goal) this.begin();
      else if (s.ask) a.phase = 'ask';
      else if (s.pick) a.phase = 'pick';
      else if (s.demo) { a.busy = true; this.draw(); return this.watch(run); }
      this.draw();
    },
    begin() { // hand the turn to the same rules object the game uses, unsaved
      const a = this.active, b = pack(a.start);
      a.phase = 'move';
      a.m = new Match({ saved: { phase: 'move', turn: 0, board: b, start: b, dice: this.s.dice, left: dice(this.s.dice), steps: [] } });
    },
    async watch(run) {
      const a = this.active, v = this.view, d = this.s.demo, on = () => run === a.run;
      const t = play(a.start, d.p, d.dice, d.play);
      await wait(this.s.route === undefined ? 1700 : 1300); if (!on()) return;
      if (this.s.route === undefined) { await v.setDice(d.p, dice(d.dice), { roll: true }); if (!on()) return; await wait(700); if (!on()) return; }
      let left = dice(d.dice);
      for (const m of t.steps) {
        await v.move(d.p, m); if (!on()) return;
        left = R.without(left, m.die);
        if (this.s.route === undefined) v.useDice(d.p, left);
        this.plates();
        await wait(450); if (!on()) return;
      }
      a.end = t.board; a.busy = false; a.phase = 'read';
      this.draw();
    },
    async roll() {
      const a = this.active, v = this.view, run = a.run, d = dice(this.s.dice);
      a.busy = true; this.draw();
      await v.setDice(0, d, { roll: true }); if (run !== a.run) return;
      a.busy = false; a.text = this.s.then;
      this.begin(); this.draw();
    },
    right() {
      const a = this.active, v = this.view, s = this.s;
      if (a.m) a.end = a.m.board;
      if (s.after) v.setCube({ offer: false, ...s.after });
      if (v.g.tall) v.clearDice(0); else if (a.m) v.dimDice(0);     // upright, the button would sit on them
      a.phase = 'good'; a.text = s.good; a.sel = null; a.hint = false;
      if (a.i === a.L.steps.length - 1) pass(a.L.key);
      this.draw();
    },
    next() {
      const a = this.active;
      if (a.i < a.L.steps.length - 1) return this.step(a.i + 1);
      pass(a.L.key);
      a.run++; a.phase = 'end'; a.text = a.L.end;
      this.view.clearDice(); this.view.setCube({ show: false, offer: false });
      this.draw();
      award();
    },
    after() { return LESSONS[LESSONS.indexOf(this.active.L) + 1]; },

    // ---- what the player touches; the same rules of thumb as in Play
    live() { const a = this.active; return !!a && a.phase === 'move' && !a.busy; },
    lift(i) {
      if (!this.live()) return null;
      const from = this.view.loc(0, i);
      this.view.clearArrows();
      return { p: 0, from, dests: from === R.OFF ? [] : this.active.m.destinations(from) };
    },
    tap(i) {
      const a = this.active, loc = this.view.loc(0, i);
      if (a.phase === 'pick') return this.pick(loc);
      if (!this.live()) { if (a.busy) a.queued = i; return; }
      if (a.sel !== null) {
        if (loc === a.sel) return this.quick(loc);
        if (a.m.destinations(a.sel).some((d) => d.to === loc)) return this.go(a.sel, loc);
      }
      if (loc !== R.OFF && a.m.legal().some((x) => x.from === loc)) {
        if (S.moves === 'onetap') return this.quick(loc);
        a.sel = loc; Sound.play('tick');
      } else a.sel = null;
      this.marks();
    },
    quick(loc) {
      const left = this.active.m.s.left, opts = this.active.m.legal().filter((x) => x.from === loc);
      opts.sort((x, y) => left.indexOf(x.die) - left.indexOf(y.die));
      if (opts[0]) this.go(loc, opts[0].to);
    },
    async go(from, to) {
      const a = this.active, v = this.view, run = a.run;
      if (!this.live()) return this.marks();
      const steps = a.m.play(from, to);
      Object.assign(a, { sel: null, busy: true, queued: null, hint: false });
      v.clearMarks(); v.clearArrows(); this.centre();
      for (const [i, x] of steps.entries()) { await v.move(0, x, { from: i === 0 }); if (run !== a.run) return; }
      v.useDice(0, a.m.s.left);
      a.busy = false;
      this.judge();
      const q = a.queued; a.queued = null;
      if (q !== null && this.live() && a.m.legal().length) this.tap(q);
    },
    judge() {
      const a = this.active, m = a.m, s = this.s, over = m.canFinishTurn(), was = m.s.steps;
      const ok = over ? met(s, a.start, m.board, was) : s.wait || s.goal === 'any' || s.goal === 'two' || ends(m.board, 0, m.s.left).some((t) => met(s, a.start, t.board, was.concat(t.steps)));
      if (ok && over && !s.done) return this.right();
      a.bad = !ok;
      a.text = ok ? s.then || s.say : s.nudge(facts(m.board, was));
      this.draw();
    },
    undo() {
      const a = this.active, v = this.view;
      if (!this.live() || !a.m.undo()) return;
      a.sel = null; a.bad = false; a.text = this.s.then || this.s.say;
      v.show(a.m.board, { glide: true }); v.useDice(0, a.m.s.left); v.clearArrows();
      Sound.play('tick');
      if (a.m.s.steps.length) this.judge(); else this.draw();
    },
    showMe() {
      const a = this.active;
      if (!this.live()) return;
      while (a.m.undo());
      this.view.show(a.m.board, { glide: true }); this.view.useDice(0, a.m.s.left);
      a.sel = null; a.bad = false; a.hint = true; a.text = this.s.then || this.s.say;
      this.draw();
    },
    tapDice() {
      const a = this.active;
      if (!this.live()) return;
      if (a.m.canFinishTurn()) return this.main();
      if (a.m.swapDice()) { this.view.useDice(0, a.m.s.left); Sound.play('tick'); this.marks(); }
    },
    pick(loc) {
      const a = this.active, s = this.s;
      if (loc === s.pick - 1) return this.right();
      Sound.play('tick');
      a.text = s.nudge({ n: loc >= 0 && loc < 24 ? a.start[loc] : 0 });
      this.draw();
    },
    async answer(i) {
      const a = this.active, s = this.s, o = s.ask[i], run = a.run;
      if (a.phase !== 'ask' || a.busy || a.tried.has(i)) return;
      if (!o.ok) { Sound.play('tick'); a.tried.add(i); a.text = o.say; return this.draw(); }
      if (s.centre) Sound.play('cube');
      if (s.offer) { // you double, the other side thinks for a moment
        a.busy = true; a.text = `You offer to play for ${s.offer}. Dark thinks it over.`; this.draw();
        this.view.setCube({ value: s.offer, owner: -1, offer: true });
        await wait(1200); if (run !== a.run) return;
        this.view.setCube({ value: 1, owner: -1, offer: false });
        a.busy = false;
      }
      this.right();
    },
    press(what) {
      if (what === 'show') this.showMe();
      else if (what === 'list') this.exit();
      else this.answer(+what);
    },
    main() {
      const a = this.active, s = this.s;
      if (a.busy) return;
      if (a.phase === 'roll') this.roll();
      else if (a.phase === 'ask' && s.centre) this.answer(0);
      else if (a.phase === 'move') { if (!a.bad && a.m.canFinishTurn()) this.right(); }
      else if (a.phase === 'read' || a.phase === 'good') this.next();
      else if (a.phase === 'end') {
        const n = this.after();
        if (n) return this.start(n.key);
        this.leave(); this.app.home(); this.app.newMatch('bot');
      }
    },
    alt() {
      const a = this.active;
      if (a.busy) return;
      if (a.phase === 'ask' && this.s.centre) this.answer(1); else if (a.phase === 'read' && this.s.demo) this.step(a.i);
    },
    key(e) {
      if (!this.active || e.ctrlKey || e.metaKey || e.altKey || $('sheet').open) return;
      const k = e.key.toLowerCase(), a = this.active;
      if (k === ' ' || k === 'enter') { const b = e.target.closest && e.target.closest('button'); if ((b && !b.closest('.hot')) || $('c-main').hidden) return; this.main(); } // a point keeps the focus after a click
      else if (k === 'u' || k === 'backspace') this.undo();
      else if (k === 's') this.tapDice();
      else if (k === 'escape' && a.sel !== null) { a.sel = null; this.marks(); }
      else return;
      e.preventDefault();
    },

    // ---- drawing
    draw() { this.plates(); this.card(); this.centre(); this.marks(); },
    now() { const a = this.active; return a.m ? a.m.board : a.busy ? this.view.board : a.end; },
    plates() {
      const a = this.active, b = this.now(), mine = !a.busy || !this.s.demo;
      for (const p of [0, 1]) {
        const off = R.offCount(b, p), el = $('plate' + p), on = a.phase !== 'end' && (p === 0) === mine;
        const html = `<i class="chip" style="--chip:var(--face${p})"></i><div class="who">${p ? 'Dark' : 'You'}<small>${off ? `${off} off` : ''}</small></div><div class="pip"><b>${R.pips(b, p)}</b><span>pips</span></div><div class="score"></div>`;
        if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; }
        el.classList.toggle('on', on);
        el.setAttribute('aria-label', `${p ? 'Dark' : 'You'}: ${R.pips(b, p)} pips to go`);
      }
      $('match').innerHTML = `<b>${esc(a.L.title)}</b>Lesson ${LESSONS.indexOf(a.L) + 1} of ${LESSONS.length}`;
    },
    card() {
      const a = this.active, s = this.s, n = a.L.steps.length, b = this.now(), done = a.phase === 'end', btn = (k, t, c = '') => `<button class="btn slim ${c}" data-l="${k}">${t}</button>`;
      const text = esc(a.text.replace('{you}', R.pips(b, 0)).replace('{dark}', R.pips(b, 1)));
      let more = '';
      if (a.phase === 'ask' && !s.centre) more = s.ask.map((o, i) => `<button class="btn" data-l="${i}" ${a.tried.has(i) ? 'disabled' : ''}>${esc(o.t)}</button>`).join('');
      else if (a.phase === 'move' && a.bad) more = btn('show', 'Show me');
      else if (done) more = btn('list', 'All lessons');
      const html = `<div class="lhead"><b>${esc(a.L.title)}</b><span role="img" aria-label="Step ${Math.min(a.i + 1, n)} of ${n}">${a.L.steps.map((_, i) => `<i class="${done || i <= a.i ? 'f' : ''}"></i>`).join('')}</span></div>${done ? `<h3>Lesson ${LESSONS.indexOf(a.L) + 1} done</h3>` : ''}<p>${text}</p>${more ? `<div class="lask">${more}</div>` : ''}`;
      const c = $('card');
      if (c.innerHTML !== html) { c.innerHTML = html; c.scrollTop = 0; }
    },
    centre() {
      const a = this.active, s = this.s, main = $('c-main'), un = $('c-undo'), alt = $('c-alt'), ask = a.phase === 'ask' && s.centre;
      const moved = a.phase === 'move' && a.m.s.steps.length;
      let text = '', other = '';
      if (a.busy) { /* nothing to press */ }
      else if (ask) { text = s.ask[0].t; other = s.ask[1].t; }
      else if (a.phase === 'roll') text = 'Roll';
      else if (a.phase === 'move') { if (moved && !a.bad && a.m.canFinishTurn()) text = 'Done'; }
      else if (a.phase === 'read') { text = 'Next'; if (s.demo) other = 'Again'; }
      else if (a.phase === 'good') text = 'Next';
      else if (a.phase === 'end') text = this.after() ? 'Next lesson' : 'Play a game';
      main.hidden = !text; if (text) main.textContent = text;
      main.classList.toggle('ready', a.phase === 'roll');
      alt.hidden = !other; if (other) alt.textContent = other;
      un.hidden = !(moved && !a.busy);
      $('center').classList.remove('flip');
      $('center').classList.toggle('solo', !un.hidden && !text);
    },
    marks() {
      const a = this.active, v = this.view;
      if (!v.g || !a || !a.phase) return;
      const s = this.s;
      v.clearMarks(); v.clearArrows();
      v.hot.classList.toggle('live', this.live() || a.phase === 'pick');
      if (a.phase === 'end') return v.focusable(0, []);
      if (s.glow) v.movable(0, [...Array(24).keys()].filter((i) => a.start[i]));
      if (s.zone !== undefined) this.zone(s.zone);
      if (s.route !== undefined) this.route(s.route);
      if (s.aim && a.phase === 'ask') v.arrows(0, a.start, [{ from: s.aim[0] - 1, to: s.aim[1] - 1 }], 'yours');
      if (a.phase === 'pick') return v.focusable(0, [...Array(24).keys()].filter((i) => a.start[i]));
      if (!this.live()) return v.focusable(0, []);
      const locs = [...new Set(a.m.legal().map((x) => x.from))];
      if (a.sel !== null && locs.includes(a.sel)) { const ds = a.m.destinations(a.sel); v.select(0, a.sel, ds); v.focusable(0, [a.sel, ...ds.map((d) => d.to)]); }
      else { v.movable(0, locs); v.focusable(0, locs); }
      if (a.hint) v.arrows(0, a.start, play(a.start, 0, s.dice, s.show).steps);
    },
    zone(p) { // light up one side's home
      const v = this.view, g = v.g, x = Math.min(g.points[0].x, g.points[5].x) - g.cw / 2, e = document.createElement('i');
      e.className = 'lzone';
      Object.assign(e.style, { left: x + 'px', width: 6 * g.cw + 'px', top: (p ? g.left.y : g.cy) + 'px', height: g.left.h / 2 + 'px' });
      v.marks.append(e);
    },
    route(p) { // the way round: along one side, back along the other
      const v = this.view, g = v.g, y = [g.fy + g.ph, g.fy + g.left.h - g.ph], far = g.points[12].x, near = g.points[23].x;
      const out = Math.sign(far - near), y0 = y[p], y1 = y[1 - p], turn = far + out * g.cw * 0.2, bulge = turn + out * g.cw * 0.55, end = near - out * g.cw * 0.25, h = Math.max(8, g.d * 0.36);
      v.ink.setAttribute('viewBox', `0 0 ${g.w} ${g.h}`);
      const paths = [['shaft', `M${near} ${y0}L${turn} ${y0}C${bulge} ${y0} ${bulge} ${y1} ${turn} ${y1}L${end} ${y1}`], ['head', `M${end - out * h * 1.2} ${y1}L${end + out * h * 0.5} ${y1 - h * 0.9}L${end + out * h * 0.5} ${y1 + h * 0.9}Z`]];
      const grp = document.createElementNS('http://www.w3.org/2000/svg', 'g'); grp.setAttribute('class', p ? 'yours' : 'best');
      for (const c of ['halo', 'line']) for (const [kind, d] of paths) {
        const q = document.createElementNS('http://www.w3.org/2000/svg', 'path'); q.setAttribute('d', d); q.setAttribute('class', `${c} ${kind}`); q.style.setProperty('--sw', Math.max(3, g.d * 0.13) + 'px'); grp.append(q);
      }
      v.ink.append(grp);
    },
  };
  root.BG.Learn = Learn;
})(typeof self !== 'undefined' ? self : globalThis);
