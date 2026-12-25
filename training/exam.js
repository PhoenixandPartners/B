// node exam.js <how> <max decisions> ref1.bin [...] : marks js/net.js on the exam from refset.py.
// <how> is a search depth (0, 1, 2) or a level key. Cubeless money play. Score = 500 x average equity lost.
const fs = require('fs'), N = require('../js/net.js'), R = require('../js/rules.js');
const [how, max, ...files] = process.argv.slice(2), ctx = { length: 0, away: [0, 0], cube: 1, owner: -1, crawford: false, cubeOn: false, jacoby: false };
let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const loss = [], ms = []; let race = 0, bad = 0;
for (const fn of files) {
  const f = fs.readFileSync(fn); let at = 0;
  while (at + 56 <= f.length && loss.length < +max) {
    const n = f.readInt32LE(at + 52), b = new Int8Array(f.subarray(at, at + 50)), d1 = f[at + 50], d2 = f[at + 51], e = new Map(); at += 56;
    if (at + 54 * n > f.length) break;
    let top = -9;
    for (let i = 0; i < n; i++, at += 54) { const v = f.readFloatLE(at + 50); e.set(f.toString('latin1', at, at + 50), v); top = Math.max(top, v); }
    const t = performance.now(), m = /^\d/.test(how) ? N.rank(b, 1, d1, d2, ctx, { plies: +how })[0] : N.chooseMove(b, 1, d1, d2, ctx, how, rnd);
    ms.push(performance.now() - t); const v = e.get(Buffer.from(Int8Array.from(m.board).buffer).toString('latin1'));
    loss.push(500 * (top - v)); if (R.isRace(b)) race += 500 * (top - v); bad += top - v > 0.1;
  }
}
const n = loss.length, m = loss.reduce((a, b) => a + b, 0) / n, sd = Math.sqrt(loss.reduce((a, b) => a + (b - m) ** 2, 0) / n); ms.sort((a, b) => a - b);
console.log(`${how}: ${m.toFixed(2)} +/- ${(sd / Math.sqrt(n)).toFixed(2)} over ${n} decisions, blunders over 0.1: ${(100 * bad / n).toFixed(1)}%, share from races ${(100 * race / n / m).toFixed(0)}%; time median ${ms[n >> 1].toFixed(0)} ms, 95% ${ms[Math.floor(n * 0.95)].toFixed(0)}, worst ${ms[n - 1].toFixed(0)}`);
