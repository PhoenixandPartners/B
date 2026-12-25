// node check.js <file from check.c> : rules.js, net.js and the C code must agree.
const fs = require('fs'), R = require('../js/rules.js'), N = require('../js/net.js');
const f = fs.readFileSync(process.argv[2]), key = (b) => Buffer.from(b.buffer, b.byteOffset, 50).toString('latin1');
let at = 0, n = 0, worst = 0, sum = 0, badRules = 0, badFast = 0, results = 0, bar = 0, off = 0, race = 0, tRules = 0, tFast = 0, stepsBad = 0, legalBad = 0;
const abs = (o) => { const b = new Int8Array(50); b.set(f.subarray(o + 25, o + 50), 0); b.set(f.subarray(o, o + 25), 25); return b; }; // mover becomes player 0
while (at < f.length) {
  let b = abs(at), d1 = f[at + 50], d2 = f[at + 51], p = n & 1;
  if (p) { const s = new Int8Array(50); s.set(b.subarray(25), 0); s.set(b.subarray(0, 25), 25); b = s; }
  const o = N.evaluate(b, p); let e = 0;
  for (let k = 0; k < 5; k++) e = Math.max(e, Math.abs(o[k] - f.readFloatLE(at + 52 + 4 * k)));
  worst = Math.max(worst, e); sum += e;
  const m = f.readInt32LE(at + 72), want = new Set();
  for (let i = 0; i < m; i++) { let x = abs(at + 76 + 50 * i); if (p) { const s = new Int8Array(50); s.set(x.subarray(25), 0); s.set(x.subarray(0, 25), 25); x = s; } want.add(key(x)); }
  let t = performance.now(); const turns = R.turns(b, p, d1, d2); tRules += performance.now() - t;
  t = performance.now(); const fast = N._generate(b, p, d1, d2); tFast += performance.now() - t;
  const eq = (list) => list.length === want.size && list.every((x) => want.has(key(x)));
  if (!eq(turns.map((x) => x.board))) { if (badRules++ < 5) console.log('rules differ', Array.from(b).join(), 'p', p, d1, d2, turns.length, m); }
  if (!eq(fast)) { if (badFast++ < 5) console.log('fast generator differs', Array.from(b).join(), 'p', p, d1, d2, fast.length, m); }
  if (n % 10 === 0) { // steps really lead to the board, one legal step at a time
    const x = turns[(n / 10) % turns.length], c = b.slice(); let left = R.diceList(d1, d2);
    for (const s of x.steps) { if (!R.legalSteps(c, p, left).some((q) => q.from === s.from && q.to === s.to && q.die === s.die && q.hit === s.hit)) legalBad++; R.applyTo(c, p, s.from, s.to); left = R.without(left, s.die); }
    if (key(c) !== key(x.board) || R.legalSteps(c, p, left).length) stepsBad++;
  }
  results += m; bar += b[p * 25 + 24] > 0; off += R.allHome(b, p); race += R.isRace(b); at += 76 + 50 * m; n++;
}
console.log(`${n} positions (${bar} on the bar, ${off} bearing off, ${race} races), ${results} results; rules.js mismatches ${badRules}, fast generator mismatches ${badFast}, illegal steps ${legalBad}, wrong step lists ${stepsBad}`);
console.log(`largest output difference ${worst.toFixed(5)}, mean of per-position largest ${(sum / n).toFixed(6)}; ${(1000 * tRules / n).toFixed(1)} us per turns(), ${(1000 * tFast / n).toFixed(1)} us per fast generation`);
process.exit(badRules || badFast || stepsBad || legalBad || worst > 0.003 ? 1 : 0);
