// node met.js build <1.13>     : work out the match equity table and write it into ../js/net.js
//   The number says how many more gammons whole games of self-play produce (rates.c) than the
//   network expects from the opening, where it has the most to foresee.
// node met.js compare <x.json> : how far it is from gnubg's own table (a sanity check; nothing is copied)
const fs = require('fs'), path = require('path'), file = path.join(__dirname, '../js/net.js'), N = require(file), R = require('../js/rules.js');
const [what, arg] = process.argv.slice(2), { PRE, POST } = N._met, M = 25;
if (what === 'build' && arg) N._met.gammons = +arg;
// Average over both players' fifteen opening rolls, looking one roll past each opening play with the cube in use.
function start(away, crawford) {
  const ctx = { length: M, away, cube: 1, owner: -1, crawford, cubeOn: true, jacoby: false }, b = R.startBoard(), post = !crawford && Math.min(...away) === 1 || crawford;
  const hi = N.met(away[0] - 1, away[1], post), lo = 1 - N.met(away[1] - 1, away[0], post);
  let sum = 0;
  for (const p of [0, 1]) for (let x = 2; x <= 6; x++) for (let y = 1; y < x; y++) { const e = N.rank(b, p, x, y, ctx, { plies: 1 })[0].eq; sum += (p ? -e : e) / 30; }
  return lo + (hi - lo) * (sum + 1) / 2;
}
if (what === 'build') {
  for (let b = 2; b <= M; b++) POST[b - 2] = start([1, b], false);
  for (let b = 2; b <= M; b++) PRE[0][b - 2] = start([1, b], true);
  for (let s = 5; s < 2 * M; s++) for (let a = Math.max(2, s - M); 2 * a < s; a++) PRE[a - 1][s - 2 * a - 1] = start([a, s - a], false);
  const text = (r) => r.map((x) => Math.round(1e4 * x)).join(' ');
  let s = fs.readFileSync(file, 'utf8');
  s = s.replace(/const POST = '[^']*'/, `const POST = '${text(POST)}'`).replace(/const PRE = '[^']*'/, `const PRE = '${PRE.map(text).join('/')}'`);
  fs.writeFileSync(file, s);
}
if (what === 'compare') {
  const [pre, post] = JSON.parse(fs.readFileSync(arg)), d = [];
  for (let a = 1; a <= M; a++) for (let b = a + 1; b <= M; b++) d.push([N.met(a, b) - pre[a - 1][b - 1], `${a}-away against ${b}-away`]);
  for (let b = 2; b <= M; b++) d.push([N.met(1, b, true) - 1 + post[b - 1], `1-away against ${b}-away after Crawford`]);
  d.sort((x, y) => Math.abs(y[0]) - Math.abs(x[0]));
  console.log('largest differences:', d.slice(0, 5).map(([x, s]) => `${s} ${(100 * x).toFixed(2)}%`).join(', '));
  console.log('mean absolute difference', (100 * d.reduce((s, x) => s + Math.abs(x[0]), 0) / d.length).toFixed(2) + '%');
  for (let a = 1; a <= 7; a++) console.log(Array.from({ length: 7 }, (_, b) => `${(100 * N.met(a, b + 1)).toFixed(1)}/${(100 * pre[a - 1][b]).toFixed(1)}`).join('  '));
}
