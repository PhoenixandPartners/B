// node cube.js cube.jsonl [plies] : our cube decisions against gnubg's, and what our disagreements cost by its numbers.
const fs = require('fs'), N = require('../js/net.js'), plies = +(process.argv[3] || 1);
const rows = fs.readFileSync(process.argv[2], 'utf8').trim().split('\n').map((l) => JSON.parse(l)), G = {};
const best = (nd, dt, dp) => Math.max(nd, Math.min(dt, dp));
for (const r of rows) {
  const b = Int8Array.from([...r.op, ...r.me]), c = N.cube(b, 1, r.ctx, { plies });
  const k = r.ctx.length ? 'match' : 'money', g = G[k] = G[k] || { n: 0, dbl: 0, take: 0, tn: 0, costD: 0, costT: 0, nd: 0, dt: 0, and: 0, adt: 0, wrong: [] };
  const gd = Math.min(r.dt, r.dp) > r.nd, gt = r.dt <= r.dp, od = c.canDouble ? c.double : false;
  const costD = Math.max(0, best(r.nd, r.dt, r.dp) - (od ? Math.min(r.dt, r.dp) : r.nd)); // our double/no double, then their best reply
  const costT = c.take === gt ? 0 : Math.abs(r.dt - r.dp);
  g.n++; g.dbl += od === gd; g.costD += costD; g.take += c.take === gt; g.costT += costT;
  g.nd += c.nd - r.nd; g.dt += c.dt - r.dt; g.and += Math.abs(c.nd - r.nd); g.adt += Math.abs(c.dt - r.dt);
  if (costD > 0.04 || costT > 0.06) g.wrong.push({ costD, costT, r, c });
}
for (const k in G) {
  const g = G[k], f = (x) => (x / g.n).toFixed(4);
  console.log(`${k}: ${g.n} positions; double/no double agree ${(100 * g.dbl / g.n).toFixed(1)}% (cost ${f(g.costD)}), take/pass agree ${(100 * g.take / g.n).toFixed(1)}% (cost ${f(g.costT)}); bias nd ${f(g.nd)} dt ${f(g.dt)}, mean abs diff nd ${f(g.and)} dt ${f(g.adt)}`);
  if (process.argv[4]) for (const w of g.wrong.slice(0, +process.argv[4])) console.log('  ', w.costD.toFixed(3), w.costT.toFixed(3), JSON.stringify(w.r.ctx), 'theirs', w.r.nd.toFixed(3), w.r.dt.toFixed(3), 'ours', w.c.nd.toFixed(3), w.c.dt.toFixed(3), w.r.out.map((x) => x.toFixed(3)).join(), '|', w.c.out.map((x) => x.toFixed(3)).join());
}
