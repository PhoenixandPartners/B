// Sealed dice.
//
// Before the first roll, 32 random bytes are drawn from the device's
// cryptographic generator. Every roll of that game follows from them, so the
// whole sequence is fixed before anyone moves. The SHA-256 fingerprint of the
// secret is shown up front and the secret itself afterwards, so anybody can
// check that no roll was changed along the way. The computer player is never
// given the secret or any future roll.
//
//   roll n  =  bytes of SHA-256(secret + ":" + n), skipping any byte over 251,
//              first two that remain, each  byte % 6 + 1
(function (root) {
  const K = new Uint32Array(64), H0 = new Uint32Array(8);
  (function () { // first 32 fraction bits of cube/square roots of the primes
    let n = 0;
    for (let c = 2; n < 64; c++) {
      let prime = true;
      for (let i = 2; i * i <= c; i++) if (c % i === 0) { prime = false; break; }
      if (!prime) continue;
      if (n < 8) H0[n] = (Math.sqrt(c) % 1) * 4294967296;
      K[n++] = (Math.cbrt(c) % 1) * 4294967296;
    }
  })();

  function sha256(text) {
    const src = new TextEncoder().encode(text), len = src.length, blocks = ((len + 8) >> 6) + 1;
    const buf = new Uint8Array(blocks * 64), view = new DataView(buf.buffer), h = H0.slice(), w = new Uint32Array(64);
    buf.set(src);
    buf[len] = 128;
    view.setUint32(buf.length - 4, len * 8);
    const rot = (x, n) => (x >>> n) | (x << (32 - n));
    for (let o = 0; o < buf.length; o += 64) {
      for (let i = 0; i < 16; i++) w[i] = view.getUint32(o + i * 4);
      for (let i = 16; i < 64; i++) {
        const a = w[i - 15], b = w[i - 2];
        w[i] = w[i - 16] + (rot(a, 7) ^ rot(a, 18) ^ (a >>> 3)) + w[i - 7] + (rot(b, 17) ^ rot(b, 19) ^ (b >>> 10));
      }
      let [a, b, c, d, e, f, g, k] = h;
      for (let i = 0; i < 64; i++) {
        const t1 = (k + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
        const t2 = ((rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        k = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      [a, b, c, d, e, f, g, k].forEach((x, i) => { h[i] += x; });
    }
    const out = new Uint8Array(32), ov = new DataView(out.buffer);
    h.forEach((x, i) => ov.setUint32(i * 4, x));
    return out;
  }
  const hex = (bytes) => Array.from(bytes, (x) => x.toString(16).padStart(2, '0')).join('');

  function newSecret() {
    const c = root.crypto || (typeof require === 'function' ? require('crypto').webcrypto : null);
    if (!c || !c.getRandomValues) throw new Error('This browser has no secure random generator, so fair dice are not possible here.');
    return hex(c.getRandomValues(new Uint8Array(32)));
  }
  const fingerprint = (secret) => hex(sha256(secret));

  function roll(secret, n) {
    const out = [];
    for (let extra = 0; out.length < 2; extra++) {
      for (const byte of sha256(`${secret}:${n}${extra ? '.' + extra : ''}`)) {
        if (byte < 252 && out.length < 2) out.push((byte % 6) + 1);
      }
    }
    return out;
  }

  const api = { sha256, hex, newSecret, fingerprint, roll };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else (root.BG = root.BG || {}).Dice = api;
})(typeof self !== 'undefined' ? self : globalThis);
