// Tournaments, as plain data and the only ways it may change. No screen, no
// timers. Everything in a tournament is JSON, so it can be saved at any moment.
//
// Matches between computer players are really played, one decision at a time, by
// turn(): the same engine, levels and sealed dice as a game against a person.
// Nothing in this file decides a match any other way.
(function (root) {
  const node = typeof module !== 'undefined' && module.exports;
  const R = node ? require('./rules.js') : root.BG.Rules;
  const D = node ? require('./dice.js') : root.BG.Dice;
  const { Match } = node ? require('./match.js') : root.BG;

  // The fields are fixed, from the weakest opponents to the strongest.
  const EVENTS = [
    { key: 'garden', name: 'Garden League', format: 'league', step: 1, field: ['bibi', 'rosa', 'otto', 'mei', 'felix'], blurb: 'The friendliest field there is. A good first tournament.' },
    { key: 'lantern', name: 'Lantern Cup', format: 'cup', step: 1, field: ['bibi', 'rosa', 'otto', 'mei', 'felix', 'zara', 'idris'], blurb: 'Three rounds of knockout, without the two strongest players.' },
    { key: 'harbour', name: 'Harbour League', format: 'league', step: 2, field: ['otto', 'mei', 'felix', 'zara', 'idris'], blurb: 'Five different styles, and no easy match among them.' },
    { key: 'city', name: 'City Cup', format: 'cup', step: 2, field: ['rosa', 'otto', 'mei', 'felix', 'zara', 'idris', 'vera'], blurb: 'Vera comes to play, and she makes few mistakes.' },
    { key: 'masters', name: 'Masters League', format: 'league', step: 3, field: ['felix', 'zara', 'idris', 'vera', 'caspian'], blurb: 'The five strongest players, one after another.' },
    { key: 'grand', name: 'Grand Cup', format: 'cup', step: 3, field: ['otto', 'mei', 'felix', 'zara', 'idris', 'vera', 'caspian'], blurb: 'The hardest one to win. Caspian is in the draw.' },
  ];
  const eventOf = (key) => EVENTS.find((e) => e.key === key);
  const LENGTHS = [1, 3, 5, 7];
  const finalOf = (n) => n + 2; // knockouts end with a longer match

  // Who goes where: winner and loser of each match, as [match, side].
  const FEED = {
    qf0: [['sf0', 0], ['ps0', 0]], qf1: [['sf0', 1], ['ps0', 1]], qf2: [['sf1', 0], ['ps1', 0]], qf3: [['sf1', 1], ['ps1', 1]],
    sf0: [['final', 0], ['third', 0]], sf1: [['final', 1], ['third', 1]], ps0: [['pf', 0], null], ps1: [['pf', 1], null],
  };
  const KINDS = { qf: 'Quarter-final', sf: 'Semi-final', final: 'Final', third: 'Third place', ps: 'Plate semi-final', pf: 'Plate final', lg: 'League match' };

  // ---- the draw: an even shuffle from sealed bytes, like the dice
  function drawer(secret) {
    let bytes = [], n = 0;
    return (k) => { // 0..k-1, each equally likely
      for (const top = 256 - (256 % k); ;) { if (!bytes.length) bytes = [...D.sha256(`${secret}:draw:${n++}`)]; const b = bytes.shift(); if (b < top) return b % k; }
    };
  }
  const shuffle = (a, pick) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = pick(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  // Knockout: the two highest rated start in opposite halves, everyone else is drawn.
  function seed(players, pick) {
    const order = players.map((_, i) => i).sort((a, b) => players[b].r - players[a].r || a - b), slots = Array(8).fill(null), half = pick(2);
    slots[half * 4 + pick(4)] = order[0]; slots[(1 - half) * 4 + pick(4)] = order[1];
    const rest = shuffle(order.slice(2), pick);
    return slots.map((x) => (x === null ? rest.shift() : x));
  }
  // League: everyone meets everyone once, by turning the circle.
  function rounds(ids) {
    const n = ids.length, out = [], ring = ids.slice();
    for (let r = 0; r < n - 1; r++) {
      out.push(Array.from({ length: n / 2 }, (_, i) => ((r + i) % 2 ? [ring[n - 1 - i], ring[i]] : [ring[i], ring[n - 1 - i]])));
      ring.splice(1, 0, ring.pop());
    }
    return out;
  }

  // players[0] is always the person; the others are {k: level key, r: rating}.
  function create({ event, length = 5, levels, rating = 1500, secret = D.newSecret(), at = Date.now() }) {
    const e = eventOf(event);
    if (!e) throw new Error('There is no such tournament.');
    const rated = (k) => { const l = (levels || []).find((x) => x.key === k); return l ? l.rating : 1500; };
    const players = [{ k: 'you', r: Math.round(rating) }, ...e.field.map((k) => ({ k, r: rated(k) }))], pick = drawer(secret);
    const c = { v: 1, id: secret.slice(0, 12), event, format: e.format, length, at, draw: secret, round: 0, told: -1, helped: 0, over: 0, players, matches: [] };
    const add = (id, k, r, p, n = length) => c.matches.push({ id, k, r, n, p, score: [0, 0], games: [], won: null });
    if (e.format === 'cup') {
      const s = seed(players, pick);
      for (let i = 0; i < 4; i++) add('qf' + i, 'qf', 0, [s[2 * i], s[2 * i + 1]]);
      for (let i = 0; i < 2; i++) add('sf' + i, 'sf', 1, [null, null]);
      for (let i = 0; i < 2; i++) add('ps' + i, 'ps', 1, [null, null]);
      add('final', 'final', 2, [null, null], finalOf(length)); add('third', 'third', 2, [null, null]); add('pf', 'pf', 2, [null, null]);
    } else {
      c.order = shuffle(players.map((_, i) => i), pick);
      rounds(c.order).forEach((ms, r) => ms.forEach((p, i) => add(`r${r}m${i}`, 'lg', r, p)));
    }
    return c;
  }

  // ---- looking things up
  const roundsOf = (c) => (c.format === 'cup' ? 3 : c.players.length - 1);
  const inRound = (c, r = c.round) => c.matches.filter((m) => m.r === r);
  const byId = (c, id) => c.matches.find((m) => m.id === id);
  const has = (m, i) => m.p[0] === i || m.p[1] === i;
  const mineIn = (c, r = c.round) => inRound(c, r).find((m) => has(m, 0)) || null;
  const roundDone = (c) => inRound(c).every((m) => m.won !== null);
  const roundName = (c, r) => (c.format === 'cup' ? ['Quarter-finals', 'Semi-finals', 'Finals'][r] : `Round ${r + 1}`);
  const other = (m, i) => (m.p[0] === i ? m.p[1] : m.p[0]);
  // Inside a match the person is always player 0, whichever side of the draw they are on.
  const seats = (m) => (m.p[1] === 0 ? [0, m.p[0]] : m.p.slice());
  const dueOut = (c) => !c.over && !c.matches.some((m) => m.won === null && has(m, 0)); // no match left for the person

  // ---- results
  function settle(c, m, winner) {
    m.won = winner; delete m.live;
    const f = FEED[m.id];
    if (!f) return;
    for (const [to, who] of [[f[0], winner], [f[1], other(m, winner)]]) if (to) byId(c, to[0]).p[to[1]] = who;
  }
  // One finished game, from the state of the Match it was played in.
  function record(c, id, s) {
    const m = byId(c, id), r = s.result, at = seats(m);
    if (!m || !r || s.phase !== 'over') throw new Error('That game is not finished.');
    if (m.won !== null || s.gameNo !== m.games.length + 1) return false; // already written down
    m.games.push({ w: at[r.winner], pts: r.points, kind: r.kind, how: r.how, cube: r.cube, at: r.at || 0, x: encode(s) });
    for (const q of [0, 1]) m.score[m.p.indexOf(at[q])] = s.score[q];
    delete m.live;
    if (r.matchOver) settle(c, m, at[r.winner]);
    if (m.p.includes(0) && s.helped) c.helped = 1;
    trim(c);
    return true;
  }
  function forfeit(c, id, who = 0) { // giving up a match loses it, whatever the score
    const m = byId(c, id), w = other(m, who);
    if (!m || m.won !== null || w === null) return false;
    m.ff = 1; m.score[m.p.indexOf(w)] = m.n;
    settle(c, m, w);
    return true;
  }
  function advance(c) { // on to the next round once every table is finished
    if (c.over || !roundDone(c)) return false;
    if (c.round + 1 < roundsOf(c)) c.round++; else c.over = 1;
    return true;
  }

  // ---- league table
  // Matches won, then points difference, then the matches between those still
  // level, then points scored, and last the order of the draw.
  function table(c) {
    const rows = c.players.map((_, i) => ({ i, played: 0, won: 0, lost: 0, pf: 0, pa: 0, form: [] }));
    for (const m of c.matches) if (m.won !== null) for (const q of [0, 1]) {
      const t = rows[m.p[q]]; t.played++; t.pf += m.score[q]; t.pa += m.score[1 - q];
      if (m.won === m.p[q]) t.won++; else t.lost++;
      t.form[m.r] = m.won === m.p[q] ? 1 : 0;
    }
    for (const t of rows) t.diff = t.pf - t.pa;
    for (const t of rows) {
      const level = rows.filter((u) => u !== t && u.won === t.won && u.diff === t.diff).map((u) => u.i);
      t.h2h = c.matches.filter((m) => m.won === t.i && level.includes(other(m, t.i))).length;
    }
    return rows.sort((a, b) => b.won - a.won || b.diff - a.diff || b.h2h - a.h2h || b.pf - a.pf || c.order.indexOf(a.i) - c.order.indexOf(b.i));
  }
  // Everybody in order of finishing, best first.
  function places(c) {
    if (c.format === 'league') return table(c).map((t) => t.i);
    const out = [];
    for (const id of ['final', 'third', 'pf']) { const m = byId(c, id); out.push(m.won, m.won === null ? null : other(m, m.won)); }
    for (const id of ['ps0', 'ps1']) { const m = byId(c, id); out.push(m.won === null ? null : other(m, m.won)); }
    return out;
  }
  // What a finishing place is called and what it earns.
  const PRIZES = {
    cup: [['Winner', 'gold'], ['Runner-up', 'silver'], ['Third place', 'bronze'], ['Semi-finalist', 'dish'], ['Plate winner', 'plate'], ['Plate finalist', null], ['Quarter-finalist', null], ['Quarter-finalist', null]],
    league: [['Winner', 'gold'], ['Runner-up', 'silver'], ['Third place', 'bronze'], ['Fourth', null], ['Fifth', null], ['Sixth', null]],
  };
  const prize = (format, place) => { const [name, metal] = PRIZES[format][place - 1] || ['', null]; return { name, metal }; };
  // The line that goes in the book when it is all over.
  function summary(c, at = Date.now()) {
    const order = places(c), mine = c.matches.filter((m) => m.won !== null && has(m, 0));
    return { id: c.id, e: c.event, f: c.format, at, n: c.length, place: order.indexOf(0) + 1, champ: c.players[order[0]].k, second: c.players[order[1]].k, helped: c.helped ? 1 : 0, won: mine.filter((m) => m.won === 0).length, of: mine.length };
  }

  // ---- a whole game in a few hundred letters
  // The dice follow from the secret, so a game is its secret and its choices. Each
  // checker moved is one letter for where it came from: small when it used the
  // higher die, capital for the lower. A full stop ends a turn; + is a double
  // taken, - one dropped, * one never answered, ~ a turn nobody could have played
  // whatever the roll, and !pk means player p gave up a game worth k.
  function encode(s) {
    let t = '';
    const log = s.log;
    log.forEach((e, i) => {
      if (e.t === 'move') { const hi = Math.max(...e.d); t += e.steps.map((x) => String.fromCharCode((x.die === hi ? 97 : 65) + x.from)).join('') + '.'; } else if (e.t === 'skip') t += '~';
      else if (e.t === 'double') { const a = log[i + 1]; if (a) t += a.t === 'take' ? '+' : a.t === 'drop' ? '-' : '*'; } else if (e.t === 'resign') t += `!${e.p}${e.kind}`;
    });
    return `${s.secret}:${t}`;
  }
  // Plays a record into a Match that stands ready for its first roll. Every step
  // has to be legal with the dice its secret gives, so a record cannot lie.
  function replayGame(m, x) {
    const t = x.slice(x.indexOf(':') + 1), s = m.s;
    if (s.phase === 'opening' && t) m.open();
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (c === '+') { m.double(); m.take(); continue; }
      if (c === '-') { m.double(); m.drop(); continue; }
      if (c === '*') { m.double(); continue; }
      if (c === '~') { m.skip(); continue; }
      if (c === '!') { m.resign(+t[i + 1], +t[i + 2]); return; }
      if (s.phase === 'roll') m.roll();
      for (; t[i] !== '.'; i++) {
        if (i >= t.length) throw new Error('The record stops in the middle of a turn.');
        const code = t.charCodeAt(i), low = code < 97, from = code - (low ? 65 : 97), die = low ? Math.min(...s.dice) : Math.max(...s.dice);
        step(m, from, die);
      }
      m.endTurn();
    }
  }
  function step(m, from, die) { // one checker, one die
    const s = m.s, q = R.legalSteps(m.board, s.turn, s.left).find((x) => x.from === from && x.die === die);
    if (!q) throw new Error('The record holds a move that is not legal.');
    const b = R.clone(m.board), was = s.left.slice();
    R.applyTo(b, s.turn, q.from, q.to);
    s.left = R.without(s.left, die);
    s.steps.push({ from: q.from, to: q.to, die, hit: q.hit, g: s.steps.length, was });
    m.setBoard(b);
  }
  // A tournament match as a Match again: all the games before number `k`
  // counted, and game k itself played out as far as it was recorded.
  // k = games.length is the game now in progress. `before` is the score at its start.
  function replay(c, m, k = m.games.length) {
    const at = seats(m), side = (i) => at.indexOf(i), secret = (x) => x.slice(0, x.indexOf(':')), live = k === m.games.length, x = live ? m.live : m.games[k].x;
    if (!live && !x) return null; // its moves were let go to save room
    const first = k ? 'skipped' : x ? secret(x) : undefined;
    const mt = new Match({ mode: 'two', length: m.n, cubeOn: true, jacoby: false, secret: first });
    for (let g = 0; g < k; g++) {
      if (g) mt.newGame('skipped');
      const q = m.games[g]; mt.s.cube = q.cube; mt.s.turn = 0; // earlier games only count
      mt.finish(side(q.w), q.how === 'drop' ? 1 : q.kind, q.how);
    }
    if (k) mt.newGame(x ? secret(x) : undefined);
    const before = mt.s.score.slice();
    if (x) replayGame(mt, x);
    const s = mt.s;
    if (at[0] === 0) Object.assign(s, { mode: 'bot', level: c.players[at[1]].k, you: 0 }); else s.levels = at.map((i) => c.players[i].k);
    s.cup = { id: c.id, m: m.id };
    if (!live && s.result) s.result.at = m.games[k].at;
    return { m: mt, before };
  }

  // ---- one turn at a table between computer players
  // `ask(method, level, ...args)` is the engine. It is given the position, the
  // dice on the table and the score, exactly as in a game against a person.
  async function turn(m, levels, ask) {
    const s = m.s;
    if (s.phase === 'opening') m.open();
    if (s.phase === 'roll') {
      const p = s.turn;
      if (m.canDouble() && await ask('chooseDouble', levels[p], m.board, p, m.ctx(), levels[p])) m.double();
    }
    if (s.phase === 'double') {
      const q = 1 - s.turn;
      if (!await ask('chooseTake', levels[q], m.board, q, s.log[s.log.length - 1].c, levels[q])) { m.drop(); return; }
      m.take();
    }
    if (s.phase === 'roll') { if (m.stuck && m.stuck()) { m.skip(); return; } m.roll(); }
    if (s.phase === 'move') {
      if (m.legal().length) { const t = await ask('chooseMove', levels[s.turn], m.board, s.turn, s.dice[0], s.dice[1], m.ctx(), levels[s.turn]); for (const x of t.steps) m.play(x.from, x.to); }
      m.endTurn();
    }
  }

  // ---- keeping it small, and bringing it back
  const CAP = 48000; // letters of recorded games in one tournament
  function trim(c) { // when a tournament runs very long, the oldest games between others lose their moves, never their result
    let size = c.matches.reduce((n, m) => n + m.games.reduce((k, g) => k + (g.x ? g.x.length : 0), 0), 0);
    for (const mine of [false, true]) for (const m of c.matches) for (const g of m.games) {
      if (size <= CAP) return;
      if (g.x && has(m, 0) === mine) { size -= g.x.length; g.x = ''; }
    }
  }
  function restore(c) { // null unless it is whole
    try {
      if (!c || c.v !== 1 || !eventOf(c.event) || !Array.isArray(c.matches) || !Array.isArray(c.players) || c.players[0].k !== 'you') return null;
      if (c.matches.some((m) => !Array.isArray(m.games) || !Array.isArray(m.p) || !Array.isArray(m.score))) return null;
      for (const m of c.matches) if (m.live) { try { replay(c, m); } catch (_) { delete m.live; } } // a spoiled record of a half-played game: that game starts again
      return c;
    } catch (_) { return null; }
  }

  const api = { EVENTS, LENGTHS, KINDS, FEED, CAP, eventOf, finalOf, drawer, seed, rounds, create, roundsOf, roundName, inRound, byId, has, other, seats, mineIn, roundDone, dueOut, record, forfeit, advance, table, places, prize, summary, encode, replay, replayGame, turn, trim, restore };
  if (node) module.exports = api;
  else (root.BG = root.BG || {}).Cup = api;
})(typeof self !== 'undefined' ? self : globalThis);
