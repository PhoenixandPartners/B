// How a player's results compare with what should be expected: their chances
// against each opponent, who would make a good match, and whether their dice
// have been out of the ordinary. Pure functions over plain data.
(function (root) {
  const node = typeof module !== 'undefined' && module.exports;
  const T = node ? require('./trophies.js') : root.BG.Trophies;
  const V = node ? require('./review.js') : root.BG.Review;

  // Before anything is known a player is taken to be somewhere between Bibi and
  // Otto. The rating in the trophy cabinet starts everyone at 1500 and moves
  // slowly, so it counts here only as far as it has been played for.
  const NEW = 1250, GRID = Array.from({ length: 41 }, (_, i) => 400 + i * 45);
  const prOf = (g) => (g.pr !== undefined ? g.pr : Math.pow(Math.max(0, 100 - g.acc) / 1.28, 1 / 0.88)); // older records kept only the accuracy

  // What the last games say about a player's strength, as a weight for each rating in GRID.
  // Three witnesses: the rating, every result, and how accurately they played.
  function form(games, book, levels) {
    const own = games.filter((g) => !g.help).slice(-50), known = book.rated / (book.rated + 60);
    const at = NEW + (book.rating - NEW) * known, wide = 250 - 90 * known, log = GRID.map((r) => -(((r - at) / wide) ** 2) / 2);
    for (const g of own) {
      const foe = levels.find((l) => l.key === g.lvl);
      if (foe) GRID.forEach((r, i) => { const c = T.chance(r, foe.rating, 1); log[i] += Math.log(g.won ? c : 1 - c); });
    }
    const seen = own.filter((g) => g.acc !== undefined && g.n).slice(-20), n = seen.reduce((t, g) => t + g.n, 0);
    if (n) {
      const like = V.like(seen.reduce((t, g) => t + prOf(g) * g.n, 0) / n, levels), sd = Math.hypot(160, 1200 / Math.sqrt(n));
      if (like) GRID.forEach((r, i) => { log[i] -= (((r - like.rating) / sd) ** 2) / 2; });
    }
    const top = Math.max(...log), w = log.map((x) => Math.exp(x - top)), sum = w.reduce((t, x) => t + x, 0);
    return { w: w.map((x) => x / sum), games: own.length, guess: own.length < 5 };
  }
  // Winning chance in a match to `len` (0: a single game of unlimited play).
  const chance = (f, foe, len) => f.w.reduce((t, w, i) => t + w * T.chance(GRID[i], foe.rating, len || 1), 0);

  // "4 in 10", and the whole sentence.
  const short = (p) => (p < 0.03 ? 'rarely' : p < 0.075 ? '1 in 20' : p > 0.97 ? 'nearly all' : p > 0.925 ? '19 in 20' : `${Math.round(p * 10)} in 10`);
  function sentence(p, len) {
    const what = len ? 'match' : 'game', s = short(p), many = what === 'match' ? 'matches' : 'games';
    if (p < 0.03) return `You would hardly ever win a ${what}.`;
    if (p > 0.97) return `You would win nearly every ${what}.`;
    if (s === '5 in 10') return `You would win about half the ${many}.`;
    const [a, b] = s.split(' in ');
    return `You would win about ${a} ${a === '1' ? what : many} in\u00a0${b}.`;
  }

  // The opponent with whom it is nearest to even.
  const good = (f, levels, len) => levels.reduce((a, b) => (Math.abs(chance(f, b, len) - 0.5) < Math.abs(chance(f, a, len) - 0.5) - 1e-9 ? b : a));

  // The run a player is on against the last opponent. Clear means four games or three matches the same way.
  function streak(games) {
    const last = games[games.length - 1];
    if (!last) return null;
    let n = 0;
    while (n < games.length && games[games.length - 1 - n].lvl === last.lvl && !!games[games.length - 1 - n].won === !!last.won) n++;
    const ends = games.filter((g) => g.match), end = ends[ends.length - 1];
    let m = 0;
    if (end && end.lvl === last.lvl && !!end.won === !!last.won) while (m < ends.length && ends[ends.length - 1 - m].lvl === last.lvl && !!ends[ends.length - 1 - m].won === !!last.won) m++;
    return n >= 4 ? { bot: last.lvl, won: !!last.won, n, of: 'games' } : m >= 3 ? { bot: last.lvl, won: !!last.won, n: m, of: 'matches' } : null;
  }
  // After a clear run: somebody who would make it closer. null when there is nobody, or no need.
  function suggest(f, games, levels, len) {
    const run = streak(games), foe = run && levels.find((l) => l.key === run.bot), to = foe && good(f, levels, len);
    if (!to || to === foe || (to.rating > foe.rating) !== run.won) return null;
    return { ...run, foe, to, say: `You have ${run.won ? 'won' : 'lost'} the last ${run.n} ${run.of} ${run.won ? 'against' : 'to'} ${foe.name}. ${to.name} would be a closer match.` };
  }

  const api = { form, chance, short, sentence, good, streak, suggest };
  if (node) module.exports = api;
  else (root.BG = root.BG || {}).Odds = api;
})(typeof self !== 'undefined' ? self : globalThis);
