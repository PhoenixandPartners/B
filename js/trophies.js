// Trophies: a medal for each opponent and achievements for things worth doing.
// Pure functions over plain data. `facts` describes one finished game, `book`
// is what has been collected so far; `award` returns what is new.
(function (root) {
  const node = typeof module !== 'undefined' && module.exports;
  const R = node ? require('./rules.js') : root.BG.Rules;
  const unpack = node ? require('./match.js').unpack : root.BG.unpack;
  const TIERS = ['bronze', 'silver', 'gold'];

  // goals: one number per tier. A single number means a one-off, shown in gold.
  // value(f, b) is progress: compared with the goals, best ever kept.
  const LIST = [
    { key: 'first', group: 'Milestones', name: 'First win', how: ['Win a game'], goals: [1], value: (f, b) => b.wins },
    { key: 'star', group: 'Milestones', name: 'Match winner', how: ['Win a match to 3', 'Win a match to 5', 'Win a match to 7 or longer'], goals: [3, 5, 7], unit: 'points', value: (f) => (f.won && f.matchOver ? f.length : 0) },
    { key: 'hundred', group: 'Milestones', name: 'Winner', how: ['Win 10 games', 'Win 50 games', 'Win 100 games'], goals: [10, 50, 100], value: (f, b) => b.wins },
    { key: 'hourglass', group: 'Milestones', name: 'Old friends', how: ['Finish 10 games', 'Finish 50 games', 'Finish 200 games'], goals: [10, 50, 200], value: (f, b) => b.games },
    { key: 'streak', group: 'Milestones', name: 'On a roll', how: ['Win 3 games in a row', 'Win 5 in a row', 'Win 8 in a row'], goals: [3, 5, 8], value: (f, b) => b.streak },
    { key: 'gammon', group: 'On the board', name: 'Gammon', how: ['Win a gammon', 'Win 10 gammons', 'Win 30 gammons'], goals: [1, 10, 30], value: (f, b) => b.gammons },
    { key: 'backgammon', group: 'On the board', name: 'The full backgammon', how: ['Win a backgammon'], goals: [1], value: (f) => +(f.won && f.kind === 3) },
    { key: 'prime', group: 'On the board', name: 'The wall', how: ['Hold six points in a row'], goals: [1], value: (f) => +f.prime },
    { key: 'closeout', group: 'On the board', name: 'Shut out', how: ['Close your home board with an opposing checker on the bar'], goals: [1], value: (f) => +f.closeout },
    { key: 'target', group: 'On the board', name: 'Straight back', how: ['Hit a checker as you come in from the bar', 'Do it 10 times', 'Do it 50 times'], goals: [1, 10, 50], value: (f, b) => b.barHits },
    { key: 'shield', group: 'On the board', name: 'Untouchable', how: ['Win a game without being hit'], goals: [1], value: (f) => +(f.won && f.how === 'off' && !f.wasHit) },
    { key: 'coins', group: 'On the board', name: 'Persuasive', how: ['Double, and see it dropped', 'Do it 10 times', 'Do it 30 times'], goals: [1, 10, 30], value: (f, b) => b.cashes },
    { key: 'cube', group: 'On the board', name: 'High stakes', how: ['Win with the cube at 4', 'Win with the cube at 8', 'Win with the cube at 16'], goals: [4, 8, 16], unit: 'cube', value: (f) => (f.won && f.cube >= 4 ? f.cube : 0) },
    { key: 'comeback', group: 'Skill and nerve', name: 'Never say never', how: ['Win from under a 20% chance', 'Win from under 10%', 'Win from under 3%'], goals: [80, 90, 97], unit: 'low', value: (f) => (f.won && f.low !== null ? 100 - f.low * 100 : 0) },
    { key: 'scales', group: 'Skill and nerve', name: 'Against the dice', how: ['Win with luck half a point against you', 'Win with luck a full point against you'], goals: [0.5, 1], unit: 'luck', value: (f) => (f.won && f.luck !== null ? -f.luck : 0) },
    { key: 'seal', group: 'Skill and nerve', name: 'Fine play', how: ['Play a game with 85% accuracy', 'Play a game with 90% accuracy', 'Play a game with 95% accuracy'], goals: [85, 90, 95], unit: 'acc', value: (f) => (f.acc && f.n >= 12 && !f.helped ? f.acc : 0) },
    { key: 'compass', group: 'Skill and nerve', name: 'Grand tour', how: ['Beat three different opponents', 'Beat six', 'Beat all nine'], goals: [3, 6, 9], value: (f, b) => Object.keys(b.bots).length },
    { key: 'crown', group: 'Skill and nerve', name: 'Giant slayer', how: ['Win a game against Caspian', 'Win a match to 3 or longer against Caspian', 'Win a match to 7 or longer against Caspian'], goals: [1, 2, 3], unit: 'tier', value: (f, b) => b.bots.caspian || 0 },
    { key: 'podium', group: 'Tournaments', name: 'On the podium', how: ['Finish a tournament in the top three', 'Do it 3 times', 'Do it 10 times'], goals: [1, 3, 10], value: (f, b) => clean(b).filter((x) => x.place <= 3).length },
    { key: 'trophy', group: 'Tournaments', name: 'Cup winner', how: ['Win a tournament', 'Win three different tournaments', 'Win all six'], goals: [1, 3, 6], value: (f, b) => new Set(clean(b).filter((x) => x.place === 1).map((x) => x.e)).size },
    { key: 'plate', group: 'Tournaments', name: 'Second chance', how: ['Lose your first match in a cup, and win the Plate'], goals: [1], value: (f, b) => clean(b).filter((x) => x.f === 'cup' && x.place === 5).length },
    { key: 'laurel', group: 'Tournaments', name: 'Unbeaten', how: ['Win a league without losing a match'], goals: [1], value: (f, b) => clean(b).filter((x) => x.f === 'league' && x.won === x.of).length },
    { key: 'book', group: 'Curiosity', name: 'Scholar', how: ['Finish a lesson', 'Finish four lessons', 'Finish all the lessons'], goals: [1, 4, 8], value: (f, b) => b.lessons },
    { key: 'dice', group: 'Curiosity', name: 'Trust, but verify', how: ['Check the dice after a game'], goals: [1], value: (f, b) => b.checked },
  ];

  const blank = () => ({ got: {}, best: {}, bots: {}, wins: 0, games: 0, streak: 0, gammons: 0, barHits: 0, cashes: 0, lessons: 0, checked: 0, rating: 1500, rated: 0, history: [], cups: [] });
  const clean = (b) => (b.cups || []).filter((x) => !x.helped); // with hints a tournament earns nothing


  // What happened in a finished game, from the point of view of player `me`.
  function factsOf(s, me, grade) {
    const r = s.result, f = {
      won: r.winner === me, kind: r.kind, how: r.how, cube: r.cube, points: r.points, matchOver: r.matchOver, length: s.length, bot: s.level, helped: !!s.helped,
      prime: false, closeout: false, wasHit: false, barHits: 0, cashed: r.how === 'drop' && r.winner === me, low: null, acc: null, n: 0, luck: null,
    };
    for (const e of s.log) {
      if (e.t !== 'move') continue;
      if (e.p !== me) { if (e.steps.some((x) => x.hit)) f.wasHit = true; continue; }
      f.barHits += e.steps.filter((x) => x.from === R.BAR && x.hit).length;
      const b = unpack(e.e);
      let run = 0;
      for (let i = 0; i < 24; i++) { run = b[me * 25 + i] >= 2 ? run + 1 : 0; if (run >= 6) f.prime = true; }
      if (b[(1 - me) * 25 + R.BAR]) { let shut = true; for (let i = 0; i < 6; i++) if (b[me * 25 + i] < 2) shut = false; if (shut) f.closeout = true; }
    }
    if (grade) Object.assign(f, { acc: grade.acc, n: grade.n, luck: grade.luck, low: lowest(s, me) });
    return f;
  }
  // The player's worst winning chance at any point (known once the review is done).
  function lowest(s, me) {
    let low = 1;
    for (const e of s.log) if (e.t === 'move' && e.a) low = Math.min(low, e.p === me ? e.a.w : 1 - e.a.w);
    return low;
  }

  // Rating as on the old FIBS server: a win against a stronger opponent, or in a
  // longer match, moves it more. New players move faster until 400 points of play.
  function chance(mine, theirs, n) { return 1 / (1 + 10 ** (-(mine - theirs) * Math.sqrt(n) / 2000)); }
  function rate(book, theirs, n, won) {
    const k = Math.max(1, 5 - book.rated / 100), d = 4 * k * Math.sqrt(n) * ((won ? 1 : 0) - chance(book.rating, theirs, n));
    book.rating += d; book.rated += n;
    book.history.push(Math.round(book.rating * 10) / 10); if (book.history.length > 200) book.history.shift();
    return d;
  }

  function settle(book, f) { // which goals are now met; returns [{key, tier, name}]
    const fresh = [];
    for (const a of LIST) {
      const v = a.value(f, book), best = book.best[a.key] = Math.max(book.best[a.key] || 0, v);
      let t = 0;
      a.goals.forEach((g, i) => { if (best >= g) t = i + 1; });
      if (t > (book.got[a.key] || 0)) { book.got[a.key] = t; fresh.push({ key: a.key, name: a.name, tier: tierOf(a, t), how: a.how[t - 1] }); }
    }
    return fresh;
  }
  const NONE = { won: false, kind: 0, how: '', cube: 1, length: 0, prime: false, closeout: false, wasHit: true, low: null, acc: null, n: 0, luck: null };
  const tierOf = (a, t) => (!t ? null : a.goals.length === 1 ? 'gold' : TIERS[t - 1 + (a.goals.length === 2 ? 1 : 0)]);

  // Count one finished game. Call once per game, straight away.
  function finish(book, f, bot) {
    const out = { fresh: [], medal: null, rating: null };
    book.games++;
    if (f.won) { book.wins++; book.streak++; if (f.kind > 1) book.gammons++; if (f.cashed) book.cashes++; } else book.streak = 0;
    book.barHits += f.barHits;
    if (f.won && f.bot) { // opponents: a game, a match to 3+, a match to 7+; the last two without hints
      const had = book.bots[f.bot] || 0, t = f.helped || !f.matchOver || f.length < 3 ? 1 : f.length >= 7 ? 3 : 2;
      if (t > had) { book.bots[f.bot] = t; out.medal = { bot: f.bot, tier: TIERS[t - 1], prize: had < 2 && t >= 2 }; }
    }
    if (bot && bot.rating && !f.helped && (f.matchOver || !f.length)) out.rating = rate(book, bot.rating, f.length || 1, f.won);
    out.fresh = settle(book, f);
    return out;
  }
  // A finished tournament goes in the book, whoever won it. The newest hundred are
  // kept, and older ones only if they earned a prize.
  function cup(book, entry) {
    book.cups = joinCups(book.cups, [entry]);
    return settle(book, NONE);
  }
  function joinCups(a, b) {
    // One tournament counts once, however many devices it was finished on: the first finish stands.
    const all = new Map(); for (const x of [...(a || []), ...(b || [])]) if (x && x.at) { const k = x.id || `${x.at}|${x.e}`, y = all.get(k); if (!y || x.at < y.at) all.set(k, x); }
    return [...all.values()].sort((x, y) => x.at - y.at).filter((x, i, l) => i >= l.length - 100 || (x.place <= 5 && !x.helped));
  }
  // Later, when the review has judged every move, some achievements can follow.
  const reviewed = (book, f) => settle(book, f);
  const note = (book, what, n) => { if (what === 'lessons') book.lessons = Math.max(book.lessons, n); else if (what === 'checked') book.checked++; return settle(book, NONE); };

  function progress(book, a) { // for the cabinet
    const t = book.got[a.key] || 0, next = a.goals[t], v = book.best[a.key] || 0;
    const count = !a.unit && next > 1;
    return { tier: tierOf(a, t), done: t === a.goals.length, how: a.how[Math.min(t, a.how.length - 1)], frac: next ? (count ? Math.min(1, v / next) : 0) : 1, text: next && count ? `${Math.min(v, next)} of ${next}` : '' };
  }

  const api = { LIST, TIERS, blank, factsOf, finish, reviewed, note, cup, joinCups, progress, chance, rate };
  if (node) module.exports = api;
  else (root.BG = root.BG || {}).Trophies = api;
})(typeof self !== 'undefined' ? self : globalThis);
