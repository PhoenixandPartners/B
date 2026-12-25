// node table.js results.jsonl [...] : adds up arena.js lines and prints one row per bot, match length and opponent
const fs = require('fs'), rows = {};
for (const file of process.argv.slice(2)) for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
  if (!line) continue;
  const r = JSON.parse(line), q = rows[`${r.bot} ${r.length} ${r.against}`] ||= { bot: r.bot, length: r.length, against: r.against, sum: 0, vari: 0 };
  q.sum += r.mean * r.count; q.vari += (r.se * r.count) ** 2;
  for (const k in r) if (typeof r[k] === 'number' && !['mean', 'se', 'length'].includes(k)) q[k] = (q[k] || 0) + r[k];
}
const COLUMNS = { // heading: [value, decimals]
  'hits/game': [(r) => r.hits / r.games, 2], 'blots/turn': [(r) => r.blots / r.turns, 2], 'shot risk': [(r) => 100 * r.shots / r.turns, 0], 'longest wall': [(r) => r.prime / r.games, 2],
  'turns with 4+ wall': [(r) => r.walled / r.games, 1], 'turns with anchor': [(r) => r.anchorTurns / r.games, 1], 'back checkers gone by turn': [(r) => r.escapeTurn / r.escaped, 1],
  'doubles/game': [(r) => r.doubles / r.games, 2], 'take %': [(r) => 100 * r.takes / r.offered, 0], 'win %': [(r) => 100 * r.wins / r.games, 1], 'gammon %': [(r) => 100 * r.gammons / r.wins, 1],
};
console.log(['bot', 'length', 'games', ...Object.keys(COLUMNS), 'result', 'against'].join(' | '));
for (const r of Object.values(rows)) {
  const cells = Object.values(COLUMNS).map(([f, d]) => (Number.isFinite(f(r)) ? f(r).toFixed(d) : '-'));
  console.log([r.bot, r.length, r.games, ...cells, `${(r.sum / r.count).toFixed(3)} +/- ${(Math.sqrt(r.vari) / r.count).toFixed(3)}`, r.against].join(' | '));
}
