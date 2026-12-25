// The computer player's judgement: a neural network, a move search on top of it,
// and the doubling cube. Pure and synchronous; runs in a Worker and under Node.
//
// The network sees a position with one player about to roll and estimates five
// chances for that player: win, win a gammon, win a backgammon, lose a gammon,
// lose a backgammon. Everything else here is arithmetic on those five numbers.
//
// It is only ever told the position, the dice on the table and the score.
(function (root) {
  const R = typeof module !== 'undefined' && module.exports ? require('./rules.js') : root.BG.Rules;

  // ---- lookup tables --------------------------------------------------------
  // The 21 rolls are bits of a mask. A "window" describes the board ahead of a
  // checker: bit k-1 is set if the point k pips ahead is held by the opponent.
  const HIT = new Int32Array(13 * 2048), ESC = new Float64Array(4096), MOB = new Float64Array(4096);
  const ROLLS = [], ROLL_BIT = new Int32Array(49), WITH = new Int32Array(7), POP = new Uint8Array(2048);
  let DOUBLES = 0;
  for (let a = 1; a <= 6; a++) {
    for (let b = a; b <= 6; b++) {
      const bit = 1 << ROLLS.length;
      ROLL_BIT[a * 7 + b] = ROLL_BIT[b * 7 + a] = bit;
      WITH[a] |= bit; WITH[b] |= bit;
      if (a === b) DOUBLES |= bit;
      ROLLS.push([a, b, a === b ? 1 / 36 : 2 / 36]);
    }
  }
  for (let i = 1; i < 2048; i++) POP[i] = POP[i >> 1] + (i & 1);
  const pop = (m) => POP[m & 2047] + POP[m >>> 11];
  const waysOf = (m) => 2 * pop(m) - pop(m & DOUBLES); // out of 36
  function farHits(d, w) { // rolls that carry one checker exactly d pips
    const open = (k) => !((w >> (k - 1)) & 1);
    let m = d <= 6 ? WITH[d] : 0;
    for (let a = 1; a < 6; a++) { const b = d - a; if (b > a && b <= 6 && (open(a) || open(b))) m |= ROLL_BIT[a * 7 + b]; }
    for (let a = 1; a <= 6; a++) for (let k = 2; k <= 4; k++) if (a * k === d) {
      let ok = true;
      for (let j = 1; j < k; j++) if (!open(a * j)) ok = false;
      if (ok) m |= ROLL_BIT[a * 8];
    }
    return m;
  }
  for (let d = 1; d <= 12; d++) for (let w = 0; w < 1 << (d - 1); w++) HIT[d * 2048 + w] = farHits(d, w);
  for (let w = 0; w < 4096; w++) {
    const open = (k) => !((w >> (k - 1)) & 1);
    let block = 0, esc = 0, mob = 0;
    for (let k = 1; k <= 7; k++) if (!open(k)) block = k;
    for (let a = 1; a <= 6; a++) for (let b = a; b <= 6; b++) {
      let far = 0;
      const ways = a === b ? 1 : 2;
      if (a === b) for (let k = 1; k <= 4 && a * k <= 12 && open(a * k); k++) far = a * k;
      else { if (open(a)) far = a; if (open(b)) far = b; if (far && open(a + b)) far = a + b; }
      if (far > block) esc += ways;
      mob += ways * far;
    }
    ESC[w] = esc / 36; MOB[w] = mob / 294;
  }

  // ---- weights --------------------------------------------------------------
  // Input layout (see training/bg.h): per side 24 points x 4, bar 3, off 3; then
  // 8 global numbers; then, while there is contact, 8 tactical ones per side.
  const SIDE_IN = 102, NBASE = 212, NX = 8;
  // Rows of the unpacked first layer: every (cell, count) pair has its own row, so
  // a move only touches the rows of the cells it changed. Cells 0..49 are the
  // board as the network sees it (opponent first), 50 and 51 the checkers off.
  const ROW_PIPS = 52 * 16, ROW_MADE = ROW_PIPS + 2, ROW_BACK = ROW_PIPS + 4, ROW_TACT = ROW_PIPS + 6, NROWS = ROW_TACT + 2 * NX;
  let contactNet = null, raceNet = null, pruner = null;

  function bytesOf(text) {
    if (typeof atob === 'function') { const s = atob(text), u = new Uint8Array(s.length); for (let i = 0; i < u.length; i++) u[i] = s.charCodeAt(i); return u; }
    return Uint8Array.from(Buffer.from(text, 'base64'));
  }
  function load(text) {
    const view = new DataView(bytesOf(text).buffer);
    let at = 0;
    const i32 = () => { at += 4; return view.getInt32(at - 4, true); };
    const f32 = () => { at += 4; return view.getFloat32(at - 4, true); };
    const floats = (n) => { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = f32(); return a; };
    const packed = (rows, cols) => { // int16 with one scale per row
      const a = new Float32Array(rows * cols);
      for (let r = 0; r < rows; r++) { const s = f32(); for (let c = 0; c < cols; c++, at += 2) a[r * cols + c] = s * view.getInt16(at, true); }
      return a;
    };
    const unpackRows = (nin, H, w1, b1) => {
      const rows = new Float32Array(NROWS * H);
      const add = (row, input, v) => { if (v && input < nin) for (let j = 0; j < H; j++) rows[row * H + j] += v * w1[input * H + j]; };
      for (let side = 0; side < 2; side++) {
        const base = side * SIDE_IN;
        for (let n = 1; n < 16; n++) {
          for (let i = 0; i < 24; i++) {
            const row = (side * 25 + i) * 16 + n, k = base + i * 4;
            if (n < 3) add(row, k + n - 1, 1);
            else { add(row, k + 2, 1); add(row, k + 3, (n - 3) / 2); }
          }
          const bar = (side * 25 + 24) * 16 + n, off = (50 + side) * 16 + n;
          add(bar, base + 96, 1); add(bar, base + 97, n > 1 ? 1 : 0); add(bar, base + 98, n > 2 ? (n - 2) / 2 : 0);
          for (let t = 0; t < 3; t++) add(off, base + 99 + t, Math.max(0, Math.min(5, n - 5 * t)) / 5);
        }
        // Global inputs come "player on roll first", cells "opponent first".
        const g = 2 * SIDE_IN + 1 - side;
        add(ROW_PIPS + side, g, 1 / 100); add(ROW_PIPS + side, 2 * SIDE_IN + 2, side ? 1 / 50 : -1 / 50);
        add(ROW_MADE + side, g + 3, 1 / 6); add(ROW_BACK + side, g + 5, 1 / 24);
        for (let t = 0; t < NX; t++) add(ROW_TACT + side * NX + t, NBASE + side * NX + t, 1);
      }
      for (let j = 0; j < H; j++) b1[j] += w1[(2 * SIDE_IN + 7) * H + j]; // the constant input
      return rows;
    };
    const readNet = () => {
      const nin = i32(), H = i32(), M = i32();
      const w1 = packed(nin, H), b1 = floats(H), wm = packed(H, M), bm = floats(M), w2 = packed(5, M), b2 = floats(5);
      return { H, M, rows: unpackRows(nin, H, w1, b1), b1, wm, bm, w2, b2, tactics: nin > NBASE };
    };
    contactNet = readNet(); raceNet = readNet();
    const nin = i32(), H = i32(); i32();
    const w1 = packed(nin, H), b1 = floats(H), w2 = packed(3, H), b2 = floats(3);
    pruner = { H, rows: unpackRows(nin, H, w1, b1), b1, w2, b2 };
    return true;
  }

  // ---- network evaluation ---------------------------------------------------
  // A frame holds one position to be searched from: the first-layer sums for it,
  // which its successors adjust, and room for those successors.
  const MAXM = 3000, MAXH = 1024;
  const newFrame = () => ({
    net: null, acc: new Float32Array(MAXH), pacc: new Float32Array(64), guess: new Float64Array(MAXM), cells: new Int8Array(52), num: new Float64Array(6 + 2 * NX),
    boards: new Int8Array(MAXM * 50), keys: new Float64Array(MAXM), n: 0, out: new Float64Array(6),
  });
  const frames = [newFrame(), newFrame(), newFrame(), newFrame()], scratch = newFrame();
  const opRow = new Int32Array(128), opVal = new Float64Array(128), hid = new Float32Array(MAXH), mid = new Float64Array(MAXH), live = new Int32Array(MAXH);
  const cells = new Int8Array(52), num = new Float64Array(6 + 2 * NX);

  // Shots, escapes and mobility for the player at `me` against `op`.
  function tactics(b, me, op, bk, x, at) {
    let made = 0, blots = 0, all = 0, home = 0, risk = 0;
    for (let k = 0; k < 24; k++) { const n = b[op + k]; if (n >= 2) { made |= 1 << k; if (k < 6) home++; } else if (n === 1) blots |= 1 << k; }
    const bar = b[me + 24];
    if (blots && !bar) {
      for (let t = blots; t; t &= t - 1) {
        const j = 31 - Math.clz32(t & -t);
        let m = 0;
        for (let f = bk; f > 23 - j; f--) if (b[me + f]) {
          const d = f + j - 23, w = made >>> (24 - f);
          m |= d <= 12 ? HIT[d * 2048 + (w & ((1 << (d - 1)) - 1))] : farHits(d, w);
        }
        risk += waysOf(m) * (24 - j); all |= m;
      }
      risk /= 864;
    } else if (blots) {
      let direct = 0;
      const nearest = 24 - (31 - Math.clz32(blots & -blots));
      for (let f = 23; f > 0; f--) if (b[me + f]) direct |= (blots >>> (24 - f)) & 63;
      for (let r = 0; r < 21; r++) {
        const p = ROLLS[r][0], q = ROLLS[r][1], P = 1 << (p - 1), Q = 1 << (q - 1), sum = 1 << (p + q - 1);
        let hit = blots & P || blots & Q;
        if (p === q) { if (!(made & P) && bar < 4 && (direct & P || (bar === 1 && blots & sum))) hit = 1; }
        else if (bar === 1 && ((!(made & P) && (direct & Q || blots & sum)) || (!(made & Q) && (direct & P || blots & sum)))) hit = 1;
        if (hit) all |= 1 << r;
      }
      risk = waysOf(all) * nearest / 864;
    }
    x[at] = waysOf(all) / 36; x[at + 1] = risk;
    const w = (made >>> (24 - bk)) & 4095;
    x[at + 2] = ESC[w]; x[at + 3] = MOB[w];
    let least = 1;
    for (let f = 15; f <= 24; f++) { const e = ESC[(made >>> (24 - f)) & 4095]; if (e < least) least = e; }
    x[at + 4] = least;
    let mob = 0;
    for (let f = 6; f < 25; f++) { const n = b[me + f]; if (n) mob += n * MOB[(made >>> (24 - f)) & 4095]; }
    x[at + 5] = mob / 15; x[at + 6] = home * home / 36;
    let second = bk - 1;
    while (second > 0 && !b[me + second]) second--;
    x[at + 7] = b[me + bk] > 1 || second < 0 ? x[at + 2] : ESC[(made >>> (24 - second)) & 4095];
  }

  const top = (b, me) => { let i = 24; while (i >= 0 && !b[me + i]) i--; return i; };
  // Fill `cells` and `num` for board b (at offset o) with player r on roll.
  function look(b, o, r, tact, bk0, bk1) {
    for (let side = 0; side < 2; side++) {
      const from = o + (side ? r : 1 - r) * 25, to = side * 25;
      let tot = 0, pips = 0, made = 0;
      for (let i = 0; i < 25; i++) {
        const n = b[from + i];
        cells[to + i] = n;
        if (n) { tot += n; pips += n * (i + 1); if (n >= 2 && i < 6) made++; }
      }
      cells[50 + side] = 15 - tot;
      num[side] = pips; num[2 + side] = made;
    }
    num[4] = bk0; num[5] = bk1;
    if (tact) { tactics(cells, 0, 25, bk0, num, 6); tactics(cells, 25, 0, bk1, num, 6 + NX); }
  }
  // dst = src + sum of opVal[k] * rows[opRow[k]], four rows at a time.
  function addRows(net, src, dst, n) {
    const H = net.H, W = net.rows;
    let k = 0;
    if (n < 4) { for (let j = 0; j < H; j++) dst[j] = src[j]; }
    for (; k + 3 < n; k += 4) {
      const a = opRow[k] * H, b = opRow[k + 1] * H, c = opRow[k + 2] * H, d = opRow[k + 3] * H;
      const va = opVal[k], vb = opVal[k + 1], vc = opVal[k + 2], vd = opVal[k + 3];
      const from = k ? dst : src;
      for (let j = 0; j < H; j++) dst[j] = from[j] + va * W[a + j] + vb * W[b + j] + vc * W[c + j] + vd * W[d + j];
    }
    for (; k < n; k++) { const a = opRow[k] * H, v = opVal[k]; for (let j = 0; j < H; j++) dst[j] += v * W[a + j]; }
  }
  // Everything after the first layer: src holds its raw sums.
  function finish(net, src, out) {
    const H = net.H, M = net.M, W = net.wm;
    let n = 0;
    for (let j = 0; j < H; j++) if (src[j] > 0) live[n++] = j;
    for (let m = 0; m < M; m++) mid[m] = net.bm[m];
    let k = 0;
    for (; k + 3 < n; k += 4) {
      const a = live[k], b = live[k + 1], c = live[k + 2], d = live[k + 3];
      const va = src[a], vb = src[b], vc = src[c], vd = src[d], oa = a * M, ob = b * M, oc = c * M, od = d * M;
      for (let m = 0; m < M; m++) mid[m] += va * W[oa + m] + vb * W[ob + m] + vc * W[oc + m] + vd * W[od + m];
    }
    for (; k < n; k++) { const v = src[live[k]], o = live[k] * M; for (let m = 0; m < M; m++) mid[m] += v * W[o + m]; }
    for (let q = 0; q < 5; q++) {
      let s = net.b2[q];
      for (let m = 0, o = q * M; m < M; m++) if (mid[m] > 0) s += mid[m] * net.w2[o + m];
      out[q] = 1 / (1 + Math.exp(-s));
    }
  }
  // Load a frame with a position, r being the player who will be on roll after the next move.
  function setBase(fr, b, o, r) {
    const me = o + r * 25, op = o + (1 - r) * 25, b1 = top(b, me), b0 = top(b, op), net = b0 + b1 < 23 ? raceNet : contactNet;
    fr.net = net;
    look(b, o, r, net.tactics, b0, b1);
    let n = 0;
    for (let c = 0; c < 52; c++) if (cells[c]) { opRow[n] = c * 16 + cells[c]; opVal[n++] = 1; }
    for (let i = 0, m = net.tactics ? num.length : 6; i < m; i++) if (num[i]) { opRow[n] = ROW_PIPS + i; opVal[n++] = num[i]; }
    addRows(net, net.b1, fr.acc, n);
    fr.cells.set(cells); fr.num.set(num);
  }
  // Before the full network looks at the plays in a frame, a tiny one throws out the hopeless
  // ones. Fills fr.guess (low is good for the mover) and returns the value above which to skip.
  const low = new Float64Array(256), ph = new Float64Array(64);
  function prune(fr, r, q, w) {
    const keep = 5 + (fr.n >> 4), P = pruner, H = P.H, W = P.rows, B = fr.boards, fc = fr.cells, fnum = fr.num, base = fr.pacc;
    if (fr.net !== contactNet || fr.n <= keep + 2) return Infinity;
    let n = 0, m = 0;
    for (let c = 0; c < 52; c++) if (fc[c]) { opRow[n] = c * 16 + fc[c]; opVal[n++] = 1; }
    for (let i = 0; i < 6; i++) if (fnum[i]) { opRow[n] = ROW_PIPS + i; opVal[n++] = fnum[i]; }
    addRows(P, P.b1, base, n);
    for (let i = 0; i < fr.n; i++) {
      const o = i * 50, b1 = top(B, o + r * 25), b0 = top(B, o + q * 25);
      let g = -Infinity;
      if (b0 >= 0) {
        look(B, o, r, false, b0, b1);
        for (let j = 0; j < H; j++) ph[j] = base[j];
        for (let c = 0; c < 52; c++) if (cells[c] !== fc[c]) { const x = (c * 16 + cells[c]) * H, y = (c * 16 + fc[c]) * H; for (let j = 0; j < H; j++) ph[j] += W[x + j] - W[y + j]; }
        for (let k = 0; k < 6; k++) { const d = num[k] - fnum[k]; if (d) { const x = (ROW_PIPS + k) * H; for (let j = 0; j < H; j++) ph[j] += d * W[x + j]; } }
        let s0 = 0, s1 = 0, s2 = 0;
        for (let j = 0; j < H; j++) { const v = ph[j]; if (v > 0) { s0 += v * P.w2[j]; s1 += v * P.w2[H + j]; s2 += v * P.w2[2 * H + j]; } }
        g = w[0] * (s0 + P.b2[0]) + w[1] * (s1 + P.b2[1]) + w[3] * (s2 + P.b2[2]);
      }
      fr.guess[i] = g;
      if (m < keep || g < low[m - 1]) { let k = m < keep ? m++ : m - 1; while (k > 0 && low[k - 1] > g) { low[k] = low[k - 1]; k--; } low[k] = g; }
    }
    return low[m - 1];
  }
  // Evaluate board b (at offset o) with player r on roll, as a successor of frame fr if one is given.
  // out[5] is not a chance: it says how live the cube is here (see LIVE below).
  function evalInto(fr, b, o, r, out) {
    const me = o + r * 25, op = o + (1 - r) * 25, b1 = top(b, me), b0 = top(b, op);
    if (b0 < 0) { // the player who just moved has finished
      let left = 0;
      for (let i = 0; i < 25; i++) left += b[me + i];
      out[0] = out[1] = out[2] = 0; out[3] = left === 15 ? 1 : 0; out[4] = left === 15 && b1 >= 18 ? 1 : 0;
      return;
    }
    const race = b0 + b1 < 23, net = race ? raceNet : contactNet;
    if (!fr || fr.net !== net) { setBase(scratch, b, o, r); finish(net, scratch.acc, out); }
    else {
      look(b, o, r, net.tactics, b0, b1);
      const fc = fr.cells, fnum = fr.num;
      let n = 0;
      for (let c = 0; c < 52; c++) if (cells[c] !== fc[c]) {
        if (fc[c]) { opRow[n] = c * 16 + fc[c]; opVal[n++] = -1; }
        if (cells[c]) { opRow[n] = c * 16 + cells[c]; opVal[n++] = 1; }
      }
      for (let i = 0, m = net.tactics ? num.length : 6; i < m; i++) { const d = num[i] - fnum[i]; if (d) { opRow[n] = ROW_PIPS + i; opVal[n++] = d; } }
      addRows(net, fr.acc, hid, n);
      finish(net, hid, out);
    }
    out[5] = race ? Math.min(0.75, 0.57 + 0.00175 * (num[0] + num[1])) : 0.72;
    if (race && b0 < 6 && b1 < 6) { const w = bearWin(b, me, op); if (w >= 0) out[0] = w; }
    if (cells[50]) out[1] = out[2] = 0; // no gammon against someone who has borne off
    if (cells[51]) out[3] = out[4] = 0;
    if (out[1] > out[0]) out[1] = out[0];
    if (out[2] > out[1]) out[2] = out[1];
    if (out[3] > 1 - out[0]) out[3] = 1 - out[0];
    if (out[4] > out[3]) out[4] = out[3];
  }

  // ---- exact bear-off -------------------------------------------------------
  // For up to BEAR_MAX checkers in the home board, the exact distribution of how
  // many rolls it takes to clear them, worked out on first use, fewest first.
  const BEAR_MAX = 15, BROLLS = 24, CH = [];
  for (let n = 0; n < 24; n++) { CH.push(new Int32Array(8)); CH[n][0] = 1; for (let k = 1; k < 8; k++) CH[n][k] = n ? CH[n - 1][k - 1] + CH[n - 1][k] : 0; }
  let bearP = null, bearE = null, bearReady = 0;
  function bearIndex(b, me) {
    let sum = 0, r = 0;
    for (let i = 0; i < 5; i++) { sum += b[me + i]; r += CH[sum + i][i + 1]; }
    return CH[sum + b[me + 5] + 5][6] + r;
  }
  const bw = new Int8Array(6);
  function bearStep(d1, d2, left, two, start) { // cheapest successor of bw: `left` more dice of d1, or d1 then d2 if two
    let t = 5, best = -1;
    while (t >= 0 && !bw[t]) t--;
    if (t < 0) return 0;
    for (let f = Math.min(t, start); f >= 0; f--) {
      if (!bw[f]) continue;
      const to = f - d1;
      if (to < -1 && f !== t) continue;
      bw[f]--; if (to >= 0) bw[to]++;
      const i = two ? bearStep(d2, 0, 1, false, 5) : left > 1 ? bearStep(d1, 0, left - 1, false, f) : bearIndex(bw, 0);
      bw[f]++; if (to >= 0) bw[to]--;
      if (best < 0 || bearE[i] < bearE[best]) best = i;
    }
    return best < 0 ? bearIndex(bw, 0) : best;
  }
  function bearFill(n) {
    if (!bearP) { bearP = new Float32Array(CH[BEAR_MAX + 6][6] * BROLLS); bearE = new Float32Array(CH[BEAR_MAX + 6][6]); bearP[0] = 1; }
    const all = (i, left) => {
      if (i) { for (let k = 0; k <= left; k++) { bw[i] = k; all(i - 1, left - k); } return; }
      bw[0] = left;
      const me = bearIndex(bw, 0);
      let e = 0;
      for (const [a, b, w] of ROLLS) {
        let s = bearStep(b, a, a === b ? 4 : 1, a !== b, 5);
        if (a !== b) { const t = bearStep(a, b, 1, true, 5); if (bearE[t] < bearE[s]) s = t; }
        e += w * (1 + bearE[s]);
        for (let k = 1; k < BROLLS; k++) bearP[me * BROLLS + k] += w * bearP[s * BROLLS + k - 1];
      }
      bearE[me] = e;
    };
    for (; bearReady < n; ) { bw.fill(0); all(5, ++bearReady); }
  }
  // Exact winning chance for the player on roll, or -1 if a side has too many checkers for the table.
  function bearWin(b, me, op) {
    let n = 0, m = 0;
    for (let i = 0; i < 6; i++) { n += b[me + i]; m += b[op + i]; }
    if (n > BEAR_MAX || m > BEAR_MAX) return -1;
    if (Math.max(n, m) > bearReady) bearFill(Math.max(n, m));
    const p = bearIndex(b, me) * BROLLS, q = bearIndex(b, op) * BROLLS;
    let left = 1, w = 0;
    for (let k = 1; k < BROLLS; k++) { left -= bearP[q + k - 1]; w += bearP[p + k] * left; }
    return w < 0 ? 0 : w > 1 ? 1 : w;
  }

  // ---- fast move generator --------------------------------------------------
  // Same results as Rules.turns (the tests check it) without the bookkeeping.
  const KEY = new Float64Array(50);
  { let s = 0x2545f491; for (let i = 0; i < 50; i++) { let v = 0; for (let k = 0; k < 2; k++) { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; v = v * 8388608 + (s >>> 9); } KEY[i] = v; } }
  const W = new Int8Array(50);
  let gFrame = null, gMe = 0, gOp = 0, gKey = 0, gBest = 0, gDie = 0;
  function landing(f, d) { // -2 illegal, -1 off
    const to = f - d;
    if (to >= 0) return W[gOp + 23 - to] >= 2 ? -2 : to;
    const t = top(W, gMe);
    return t >= 6 || (to < -1 && t > f) ? -2 : -1;
  }
  function doMove(f, to) { // returns 1 on a hit
    W[gMe + f]--; gKey -= KEY[gMe + f];
    if (to < 0) return 0;
    W[gMe + to]++; gKey += KEY[gMe + to];
    const o = gOp + 23 - to;
    if (W[o] !== 1) return 0;
    W[o] = 0; W[gOp + 24]++; gKey += KEY[gOp + 24] - KEY[o];
    return 1;
  }
  function undoMove(f, to, hit, key) {
    W[gMe + f]++; gKey = key;
    if (to < 0) return;
    W[gMe + to]--;
    if (hit) { W[gOp + 23 - to] = 1; W[gOp + 24]--; }
  }
  function push() {
    const fr = gFrame, keys = fr.keys, n = fr.n;
    for (let i = 0; i < n; i++) if (keys[i] === gKey) return;
    if (n >= MAXM) return;
    const o = n * 50, B = fr.boards;
    for (let i = 0; i < 50; i++) B[o + i] = W[i];
    keys[n] = gKey; fr.n = n + 1;
  }
  function pair(x, y) {
    let any = false;
    for (let f = 24, lo = W[gMe + 24] ? 24 : 0; f >= lo; f--) {
      if (!W[gMe + f]) continue;
      const to = landing(f, x);
      if (to < -1) continue;
      const k1 = gKey, h1 = doMove(f, to);
      for (let g = 24, lo2 = W[gMe + 24] ? 24 : 0; g >= lo2; g--) {
        if (!W[gMe + g]) continue;
        const t2 = landing(g, y);
        if (t2 < -1) continue;
        const k2 = gKey, h2 = doMove(g, t2);
        any = true; push();
        undoMove(g, t2, h2, k2);
      }
      undoMove(f, to, h1, k1);
    }
    return any;
  }
  function single(d) {
    for (let f = 24, lo = W[gMe + 24] ? 24 : 0; f >= lo; f--) {
      if (!W[gMe + f]) continue;
      const to = landing(f, d);
      if (to < -1) continue;
      const k = gKey, h = doMove(f, to);
      push();
      undoMove(f, to, h, k);
    }
  }
  function four(start, used) {
    let any = false;
    if (used < 4) for (let onBar = W[gMe + 24] > 0, f = onBar ? 24 : start, lo = onBar ? 24 : 0; f >= lo; f--) {
      if (!W[gMe + f]) continue;
      const to = landing(f, gDie);
      if (to < -1) continue;
      const k = gKey, h = doMove(f, to);
      any = true; four(f, used + 1);
      undoMove(f, to, h, k);
    }
    if (any || used < gBest) return;
    if (used > gBest) { gBest = used; gFrame.n = 0; }
    push();
  }
  // All distinct results of player q rolling d1 d2 on board b (at offset o), into the frame.
  function generate(fr, b, o, q, d1, d2) {
    for (let i = 0; i < 50; i++) W[i] = b[o + i];
    gFrame = fr; fr.n = 0; gMe = q * 25; gOp = 25 - gMe; gKey = 0; gBest = 0;
    if (d1 === d2) { gDie = d1; four(24, 0); return; }
    const hi = Math.max(d1, d2), lo = d1 + d2 - hi;
    const any = pair(hi, lo);
    if (pair(lo, hi) || any) return;
    single(hi);
    if (!fr.n) single(lo);
    if (!fr.n) push();
  }

  // ---- match equity ---------------------------------------------------------
  // Chance to win the match when a and b points are still needed, before a game
  // starts, in hundredths of a percent. Worked out by this same engine from the
  // opening rolls, smallest scores first (training/met.js). MET[a][b] with a <= b;
  // the first row is the Crawford game, POST is for the games after it.
  const METN = 25;
  const POST = '5113 6826 6939 8146 8230 8887 8947 9338 9378 9605 9631 9764 9781 9860 9870 9916 9923 9950 9954 9970 9973 9982 9984 9989'.split(' ').map((x) => x / 1e4);
  const PRE = '6821 7519 8181 8447 8909 9099 9354 9463 9616 9682 9772 9811 9864 9888 9919 9933 9952 9960 9971 9976 9983 9986 9990 9992/6046 6769 7485 8045 8454 8788 9044 9259 9415 9547 9642 9724 9782 9832 9867 9898 9919 9938 9951 9962 9970 9977 9982/5774 6531 7167 7670 8099 8449 8753 8984 9186 9338 9473 9572 9661 9725 9783 9824 9862 9888 9913 9929 9945 9955/5774 6438 6999 7475 7897 8259 8558 8812 9021 9199 9343 9465 9563 9646 9712 9768 9812 9849 9878 9902 9921/5677 6276 6800 7276 7693 8050 8360 8623 8851 9040 9203 9338 9454 9549 9630 9695 9751 9795 9834 9864/5622 6171 6683 7139 7543 7897 8207 8477 8710 8911 9083 9232 9357 9464 9553 9629 9692 9746 9790/5560 6094 6577 7015 7406 7755 8065 8337 8577 8785 8967 9124 9259 9375 9475 9559 9631 9691/5541 6039 6500 6918 7299 7641 7947 8220 8462 8676 8863 9027 9170 9294 9400 9492 9571/5506 5982 6421 6827 7197 7533 7836 8109 8354 8571 8764 8933 9082 9213 9326 9425/5484 5936 6359 6750 7111 7440 7740 8012 8257 8476 8672 8847 9001 9137 9256/5458 5893 6300 6679 7030 7354 7651 7921 8166 8387 8586 8764 8922 9063/5440 5857 6250 6618 6961 7278 7571 7839 8083 8305 8506 8686 8848/5422 5824 6204 6562 6897 7208 7496 7762 8006 8228 8430 8612/5406 5794 6163 6512 6839 7145 7429 7692 7934 8156 8359/5392 5768 6126 6466 6786 7086 7366 7626 7867 8088/5380 5744 6093 6424 6737 7032 7308 7565 7804/5368 5722 6062 6385 6692 6982 7254 7508/5357 5702 6034 6350 6651 6935 7203/5347 5684 6007 6317 6612 6892/5339 5667 5983 6286 6576/5330 5651 5960 6258/5323 5636 5939/5315 5622/5309'.split('/').map((r) => r.split(' ').map((x) => x / 1e4));
  function met(a, b, post) {
    if (a <= 0) return 1;
    if (b <= 0) return 0;
    a = Math.min(a, METN); b = Math.min(b, METN);
    if (a === b) return 0.5;
    if (a > b) return 1 - met(b, a, post);
    return a === 1 && post ? POST[b - 2] : PRE[a - 1][b - a - 1];
  }

  // ---- cube -----------------------------------------------------------------
  // Janowski's model: the truth lies between a cube nobody will ever turn (dead)
  // and one always turned at the perfect moment (live), about two thirds of the
  // way up. Values are for player 0: points for money, match winning chance in a match.
  // How far up was measured by comparing it with our own two-roll search: 0.72 while there
  // is contact, and in a race less and less as the end nears and single rolls decide more.
  let LIVE = 0.72;
  function table(ctx) {
    const c = ctx || {}, len = c.length || 0, away = c.away || [0, 0];
    const post = len && !c.crawford && (away[0] === 1 || away[1] === 1);
    const U = { len, money: !len, a0: len ? away[0] : 1e9, a1: len ? away[1] : 1e9, cubeOn: c.cubeOn !== false && !(len && c.crawford), jacoby: !len && !!c.jacoby && c.cubeOn !== false, post };
    U.win = len ? (k) => met(U.a0 - k, U.a1, post || c.crawford) : (k) => k;
    U.lose = len ? (k) => 1 - met(U.a1 - k, U.a0, post || c.crawford) : (k) => -k;
    return U;
  }
  const mayDouble = (U, c, owner, q) => U.cubeOn && owner !== 1 - q && (q ? U.a1 : U.a0) > c;
  const freeCube = (U, c, q) => !U.money && (q ? U.a0 : U.a1) <= c;
  // Average value of a win and of a loss at cube c, given how often each is a gammon.
  let gw = 0, bgw = 0, gl = 0, bgl = 0;
  const tune = { PRE, POST, gammons: 1 }; // only training/met.js touches these
  function setRates(o, r) { // o: outputs for the player on roll r
    LIVE = o[5] || 0.72;
    const w = o[0], l = 1 - o[0];
    let a = w > 1e-6 ? o[1] / w : 0, b = w > 1e-6 ? o[2] / w : 0, c = l > 1e-6 ? o[3] / l : 0, d = l > 1e-6 ? o[4] / l : 0;
    a = Math.min(1, a * tune.gammons); c = Math.min(1, c * tune.gammons); b = Math.min(a, b); d = Math.min(c, d);
    if (r === 0) { gw = a; bgw = b; gl = c; bgl = d; } else { gw = c; bgw = d; gl = a; bgl = b; }
    return r === 0 ? w : l;
  }
  const wonAt = (U, c) => (1 - gw) * U.win(c) + (gw - bgw) * U.win(2 * c) + bgw * U.win(3 * c);
  const lostAt = (U, c) => (1 - gl) * U.lose(c) + (gl - bgl) * U.lose(2 * c) + bgl * U.lose(3 * c);
  // With a perfectly live cube: the winning chance for player 0 at which `who` is just
  // indifferent between taking and dropping a cube turned from c to 2c.
  function takePoint(U, c, who) {
    if (U.money) { const w = 1 + gw + bgw, l = 1 + gl + bgl; return who === 0 ? (l - 0.5) / (w + l + 0.5) : (l + 1) / (w + l + 0.5); }
    const lo = lostAt(U, 2 * c), hi = wonAt(U, 2 * c);
    if (who === 0) { // player 0 would own the cube at 2c
      const drop = U.lose(c);
      if (drop <= lo) return 0;
      if (mayDouble(U, 2 * c, 0, 0)) { const cp = takePoint(U, 2 * c, 1), cash = U.win(2 * c); return cash > lo ? Math.min(1, cp * (drop - lo) / (cash - lo)) : 0; }
      return hi > lo ? Math.min(1, (drop - lo) / (hi - lo)) : 0;
    }
    const cash = U.win(c);
    if (cash >= hi) return 1;
    if (mayDouble(U, 2 * c, 1, 1)) { const tp = takePoint(U, 2 * c, 0), pass = U.lose(2 * c); return hi > pass ? Math.max(0, tp + (1 - tp) * (cash - pass) / (hi - pass)) : 1; }
    return hi > lo ? Math.max(0, (cash - lo) / (hi - lo)) : 1;
  }
  // Value to player 0 with the cube at c, before anyone decides to turn it. p: chance player 0 wins.
  function held(U, c, owner, p) {
    if (U.jacoby && owner < 0 && c === 1) {
      const tp = takePoint(U, 1, 0), cp = takePoint(U, 1, 1), lv = p <= tp ? -1 : p >= cp ? 1 : -1 + 2 * (p - tp) / (cp - tp);
      return (1 - LIVE) * (2 * p - 1) + LIVE * lv;
    }
    const lo = lostAt(U, c), hi = wonAt(U, c);
    let dead = lo + p * (hi - lo);
    const can0 = mayDouble(U, c, owner, 0), can1 = mayDouble(U, c, owner, 1);
    if (!can0 && !can1) return dead;
    if (!U.money) { // turning the cube is free for someone who loses the match anyway
      if (can0 && U.a1 <= c) dead = Math.max(dead, Math.min(U.win(c), lostAt(U, 2 * c) + p * (wonAt(U, 2 * c) - lostAt(U, 2 * c))));
      if (can1 && U.a0 <= c) dead = Math.min(dead, Math.max(U.lose(c), lostAt(U, 2 * c) + p * (wonAt(U, 2 * c) - lostAt(U, 2 * c))));
    }
    let x0 = 0, y0 = lo, x1 = 1, y1 = hi;
    if (can1) { const tp = takePoint(U, c, 0), v = U.lose(c); if (p >= tp) { x0 = tp; y0 = v; } else { x1 = tp; y1 = v; } }
    if (can0 && x1 === 1) { const cp = takePoint(U, c, 1), v = U.win(c); if (p <= cp) { x1 = cp; y1 = v; } else { x0 = cp; y0 = v; } }
    const lv = x1 > x0 ? y0 + (y1 - y0) * (p - x0) / (x1 - x0) : y0;
    return (1 - LIVE) * dead + LIVE * lv;
  }
  // The same when player r is on roll and may first turn the cube.
  function onRollValue(U, c, owner, o, r) {
    const p = setRates(o, r), nd = held(U, c, owner, p);
    if (!mayDouble(U, c, owner, r)) return nd;
    const dt = held(U, 2 * c, 1 - r, p);
    return r === 0 ? Math.max(nd, Math.min(dt, U.win(c))) : Math.min(nd, Math.max(dt, U.lose(c)));
  }
  // Points or match chance for player 0 -> equity for q, where 1 is one current cube.
  const norm = (U, c, u, q) => { const hi = U.win(c), lo = U.lose(c), e = hi > lo ? 2 * (u - lo) / (hi - lo) - 1 : 0; return q ? -e : e; };
  // Linear worth of the five outputs for player r at this score, used to pick replies inside the search.
  function worth(U, c, r, jac) {
    if (jac) return [2, 0, 0, 0, 0];
    const f = r ? (k) => 1 - U.lose(k) : U.win, g = r ? (k) => 1 - U.win(k) : U.lose;
    const w = U.money ? [1, 2, 3] : [f(c), f(2 * c), f(3 * c)], l = U.money ? [-1, -2, -3] : [g(c), g(2 * c), g(3 * c)];
    const s = 2 / Math.max(1e-9, w[0] - l[0]);
    return [2, s * (w[1] - w[0]), s * (w[2] - w[1]), s * (l[1] - l[0]), s * (l[2] - l[1])];
  }

  // ---- search ---------------------------------------------------------------
  const score = (w, o) => w[0] * o[0] + w[1] * o[1] + w[2] * o[2] + w[3] * o[3] + w[4] * o[4];
  // Player q is about to roll on board b. Average over the 21 rolls of the best reply,
  // looking `depth` rolls ahead. sum gets the five outputs for q; vals the value to
  // player 0 of each cube state [cube, owner] in `states` if q does not double now.
  function ahead(depth, b, o, q, U, ws, states, sum, vals) {
    const fr = frames[depth], r = 1 - q, w = ws[r], tmp = fr.out, best = [0, 0, 0, 0, 0, 0];
    setBase(fr, b, o, r);
    sum.fill(0); vals.fill(0);
    let subStates = null, subVals = null;
    if (depth > 1) {
      subStates = [];
      for (const [c, owner] of states) { subStates.push([c, owner]); subStates.push([2 * c, q]); }
      subVals = new Float64Array(subStates.length);
    }
    for (let k = 0; k < 21; k++) {
      const roll = ROLLS[k], p = roll[2];
      generate(fr, b, o, q, roll[0], roll[1]);
      const cut = prune(fr, r, q, w);
      let bs = Infinity, bi = 0;
      for (let i = 0; i < fr.n; i++) {
        if (cut < Infinity && fr.guess[i] > cut) continue;
        evalInto(fr, fr.boards, i * 50, r, tmp);
        const s = score(w, tmp);
        if (s < bs) { bs = s; bi = i; for (let j = 0; j < 6; j++) best[j] = tmp[j]; }
      }
      if (depth > 1 && best[0] > 0 && top(fr.boards, bi * 50 + q * 25) >= 0) {
        ahead(depth - 1, fr.boards, bi * 50, r, U, ws, subStates, best, subVals);
        setRates(best, r);
        for (let s = 0; s < states.length; s++) {
          const [c, owner] = states[s];
          let v = subVals[2 * s];
          if (mayDouble(U, c, owner, r)) v = r === 0 ? Math.max(v, Math.min(subVals[2 * s + 1], U.win(c))) : Math.min(v, Math.max(subVals[2 * s + 1], U.lose(c)));
          vals[s] += p * v;
        }
      } else for (let s = 0; s < states.length; s++) vals[s] += p * onRollValue(U, states[s][0], states[s][1], best, r);
      sum[0] += p * (1 - best[0]); sum[1] += p * best[3]; sum[2] += p * best[4]; sum[3] += p * best[1]; sum[4] += p * best[2];
    }
  }
  const flip = (o) => [1 - o[0], o[3], o[4], o[1], o[2]];
  const asBoard = (b) => (b instanceof Int8Array ? b : Int8Array.from(b));
  const same = (a, b) => { for (let i = 0; i < 50; i++) if (a[i] !== b[i]) return false; return true; };
  const weights = (U, ctx) => { const c = (ctx && ctx.cube) || 1, j = U.jacoby && c === 1 && !(ctx.owner >= 0); return [worth(U, c, 0, j), worth(U, c, 1, j)]; };
  const cubeState = (ctx) => [(ctx && ctx.cube) || 1, ctx && ctx.owner != null ? ctx.owner : -1];

  function evaluate(board, onRoll) {
    const o = new Float64Array(6);
    evalInto(null, asBoard(board), 0, onRoll, o);
    return Array.from(o.subarray(0, 5));
  }

  const five = new Float64Array(6);
  function deepen(e, depth, p, U, ws, state) { // re-evaluate a candidate looking `depth` rolls further
    e.plies = depth;
    if (e.over) return;
    const [c, owner] = state, turn = mayDouble(U, c, owner, 1 - p), v = new Float64Array(2);
    ahead(depth, e.board, 0, 1 - p, U, ws, turn ? [state, [2 * c, p]] : [state], five, v);
    // The opponent may double before rolling, and then we take or pass.
    const u = !turn ? v[0] : p === 1 ? Math.max(v[0], Math.min(v[1], U.win(c))) : Math.min(v[0], Math.max(v[1], U.lose(c)));
    e.out = flip(five); e.eq = norm(U, c, u, p);
  }
  const byEq = (a, b) => b.eq - a.eq;

  // Every way to play d1 d2, best first. The `keep` most promising get the full
  // search; the rest are ranked behind them by the network's first impression.
  // Returns those `keep`, plus `include` if given. `plies` says how deep each was looked at.
  function rank(board, p, d1, d2, ctx, opts) {
    const { plies = 1, keep = 8, include = null } = opts || {}, U = table(ctx), ws = weights(U, ctx), state = cubeState(ctx), b = asBoard(board), inc = include && asBoard(include);
    const fr = frames[0], o = new Float64Array(6);
    setBase(fr, b, 0, 1 - p);
    const all = R.turns(b, p, d1, d2).map((t) => {
      evalInto(fr, t.board, 0, 1 - p, o);
      return { board: t.board, steps: t.steps, out: flip(o), eq: norm(U, state[0], onRollValue(U, state[0], state[1], o, 1 - p), p), plies: 0, over: top(t.board, p * 25) < 0, must: !!inc && same(t.board, inc) };
    }).sort(byEq);
    const stages = plies < 1 ? [] : plies < 2 ? [[1, keep, 0.2]] : [[1, Math.min(keep, 8), 0.16], [2, 5, 0.08]];
    for (const [depth, most, margin] of stages) {
      // A play that ends the game needs no search, so it counts as studied at any depth.
      const best = all[0].eq, pick = all.filter((e, i) => e.must || (i < most && e.eq >= best - margin && (e.over || e.plies === depth - 1)));
      const rest = all.filter((e) => !pick.includes(e));
      const before = pick.map((e) => e.eq);
      for (const e of pick) deepen(e, depth, p, U, ws, state);
      // Shift the others by the average correction, and never above the ones that were studied.
      const shift = pick.reduce((s, e, i) => s + e.eq - before[i], 0) / pick.length;
      pick.sort(byEq);
      const cap = pick.length > 1 && pick[pick.length - 1].must ? pick[pick.length - 2].eq : pick[pick.length - 1].eq;
      for (const e of rest) e.eq = Math.min(e.eq + shift, cap - 1e-6);
      all.splice(0, all.length, ...pick.concat(rest).sort(byEq));
    }
    return all.filter((e, i) => i < keep || e.must).map((e) => ({ board: Array.from(e.board), steps: e.steps, out: e.out, eq: e.eq, plies: e.plies }));
  }

  function cube(board, p, ctx, opts) {
    const { plies = 1 } = opts || {}, U = table(ctx), [c, owner] = cubeState(ctx), b = asBoard(board);
    const o = new Float64Array(6), canDouble = mayDouble(U, c, owner, p), v = new Float64Array(2);
    if (plies < 1) { evalInto(null, b, 0, p, o); const q = setRates(o, p); v[0] = held(U, c, owner, q); v[1] = held(U, 2 * c, 1 - p, q); }
    else ahead(plies, b, 0, p, U, weights(U, ctx), [[c, owner], [2 * c, 1 - p]], o, v);
    const nd = norm(U, c, v[0], p), dt = norm(U, c, v[1], p), dp = 1;
    // Turning the cube is free for someone who loses the match with this game anyway. The model then rates
    // waiting a little too highly (it assumes you can always cash at the perfect moment), hence the slack.
    const slack = freeCube(U, c, p) ? 0.03 : 1e-6, take = dt <= dp;
    // Level with cashing counts as a double (claim the point); clearly better than cashing is too good.
    const tooGood = canDouble && !take && nd > dp + slack;
    return { out: Array.from(o.subarray(0, 5)), nd, dt, dp, canDouble, take, double: canDouble && !tooGood && (!take || dt > nd || (slack > 1e-3 && dt > nd - slack)), tooGood };
  }

  function rollEquity(board, p, ctx) {
    const U = table(ctx), state = cubeState(ctx), v = new Float64Array(1);
    ahead(2, asBoard(board), 0, p, U, weights(U, ctx), [state], five, v);
    return norm(U, state[0], v[0], p);
  }

  // ---- opponents ------------------------------------------------------------
  // Each is the same sound judgement with a temperament on top: a play is picked by
  // its equity, plus what this player likes or fears about the resulting position
  // (`likes`, in equity), plus a slip of the hand (`noise`). `cap` is the most equity
  // they will knowingly give up for style. `cube`: how early they double, how much
  // they overrate a take, and their unsteadiness, again in equity.
  // pr: measured checker-play error (500 x average equity lost, marked by gnubg two rolls ahead). rating: from
  // measured match results, on the scale training/README.md explains. Players' saved games refer to the keys.
  const LEVELS = [
    { key: 'bibi', name: 'Bibi', title: 'The Newcomer', style: 'timid', blurb: 'Plays it safe and simple, and misses a lot of chances.', pr: 26, rating: 830,
      plies: 0, noise: 0.17, cap: 0.4, likes: { hit: -0.08, shots: -0.2, blots: -0.03, points: -0.02, stack: 0.015, anchor: -0.06 }, cube: { eager: -0.25, brave: -0.1, noise: 0.25 } },
    { key: 'rosa', name: 'Rosa', title: 'The Runner', style: 'runner', blurb: 'Gets the back checkers out early and races for home.', pr: 14, rating: 1360,
      plies: 0, noise: 0.085, cap: 0.18, likes: { back: -0.06, anchor: -0.06, race: 0.12, lead: 0.15 }, cube: { eager: 0, brave: 0, noise: 0.1 } },
    { key: 'otto', name: 'Otto', title: 'The Builder', style: 'builder', blurb: 'Stacks up builders and turns them into long walls.', pr: 11, rating: 1430,
      plies: 0, noise: 0.07, cap: 0.3, likes: { wall: 0.22, points: 0.06, slots: 0.04 }, cube: { eager: 0.04, brave: 0.05, noise: 0.15 } },
    { key: 'mei', name: 'Mei', title: 'The Careful One', style: 'careful', blurb: 'Hates to leave a blot and drops a double too quickly.', pr: 7.4, rating: 1490,
      plies: 0, noise: 0.033, cap: 0.12, likes: { shots: -0.4, blots: -0.04, anchor: 0.01 }, cube: { eager: -0.16, brave: -0.2, noise: 0.04 } },
    { key: 'felix', name: 'Felix', title: 'The Gambler', style: 'gambler', blurb: 'Doubles early, takes almost anything, plays it loose.', pr: 5.4, rating: 1590,
      plies: 0, noise: 0.02, cap: 0.09, likes: { blots: 0.03, slots: 0.03 }, cube: { eager: 0.18, brave: 0.28, noise: 0.05 } },
    { key: 'zara', name: 'Zara', title: 'The Attacker', style: 'attacker', blurb: 'Hits at every chance and goes all out for gammons.', pr: 5.0, rating: 1640,
      plies: 0, noise: 0.018, cap: 0.14, likes: { hit: 0.2, zone: 0.015, gammon: 1, anchor: -0.06, back: -0.02 }, cube: { eager: 0.05, brave: 0.05, noise: 0.02 } },
    { key: 'idris', name: 'Idris', title: 'The Trapper', style: 'trapper', blurb: 'Holds an anchor, waits for a shot, then shuts the door.', pr: 3.2, rating: 1710,
      plies: 0, noise: 0.003, cap: 0.083, likes: { anchor: 0.18, back: 0.03, trapped: 0.02 }, cube: { eager: 0, brave: 0.02, noise: 0.01 } },
    { key: 'vera', name: 'Vera', title: 'The Professor', style: 'balanced', blurb: 'Balanced and accurate, with no bad habits to exploit.', pr: 2.1, rating: 1760,
      plies: 0, noise: 0, cap: 0, likes: null, cube: { eager: 0, brave: 0, noise: 0 } },
    { key: 'caspian', name: 'Caspian', title: 'The Master', style: 'master', blurb: 'Looks two rolls ahead and gives nothing away.', pr: 0.5, rating: 1850,
      plies: 2, noise: 0, cap: 0, likes: null, cube: { eager: 0, brave: 0, noise: 0 } },
  ];
  const levelOf = (key) => LEVELS.find((l) => l.key === key) || LEVELS[LEVELS.length - 1];
  const gauss = (random) => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());

  // What a player might notice about a position they are about to leave.
  const shotNum = new Float64Array(NX);
  function traits(board, p, steps, out) {
    const b = asBoard(board), me = p * 25, op = 25 - me, far = top(b, op), t = { hit: 0, shots: 0, blots: 0, points: 0, prime: 0, wall: 0, slots: 0, anchor: 0, back: b[me + 24], zone: 0, trapped: b[op + 24], stack: 0, race: 0, lead: 0, gammon: out ? out[1] - out[3] : 0 };
    for (const s of steps || []) if (s.hit) t.hit++;
    let run = 0, pips = 0;
    for (let i = 0; i < 25; i++) pips += (b[op + i] - b[me + i]) * (i + 1);
    for (let i = 0; i < 24; i++) {
      const n = b[me + i];
      run = n > 1 && i > 23 - far ? run + 1 : 0; // a wall only counts in front of somebody
      if (run > t.prime) t.prime = run;
      if (i >= 18) { t.back += n; if (n > 1) t.anchor = 1; t.trapped += b[op + i]; }
      if (i < 11) t.zone += n;
      if (n > 1 && i > 1 && i < 11) t.points++;
      if (n > 3) t.stack += n - 3;
      if (n === 1 && far > 23 - i) { t.blots++; if (i > 2 && i < 8) t.slots++; }
    }
    if (far >= 0 && top(b, me) >= 0) {
      tactics(b, op, me, far, shotNum, 0); t.shots = shotNum[0];
      t.race = far + top(b, me) < 23 ? 1 : 0;
    }
    t.wall = t.prime * t.prime / 6; // the fifth and sixth points are the prize
    t.lead = Math.max(-1, Math.min(1, pips / 50));
    return t;
  }
  function chooseMove(board, p, d1, d2, ctx, levelKey, random = Math.random) {
    const L = levelOf(levelKey), human = L.noise > 0 || L.likes, list = rank(board, p, d1, d2, ctx, { plies: L.plies, keep: human ? 60 : 8 });
    if (!human || list.length < 2) return list[0];
    const b = asBoard(board), race = R.isRace(b), noise = race ? L.noise / 4 : L.noise, near = list.filter((e) => e.eq >= list[0].eq - L.cap - 1.5 * noise);
    const taste = (e) => { if (race || !L.likes) return 0; const t = traits(e.board, p, e.steps, e.out); let v = 0; for (const k in L.likes) v += L.likes[k] * t[k]; return v; };
    const base = taste(near[0]);
    let best = near[0], high = -Infinity;
    for (const e of near) {
      const s = e.eq + Math.max(-L.cap, Math.min(L.cap, taste(e) - base)) + noise * gauss(random);
      if (s > high) { high = s; best = e; }
    }
    // Everyone knows to take checkers off when there is nothing left to fight about.
    if (race && R.allHome(b, p)) { const off = R.offCount(best.board, p), more = near.find((e) => R.offCount(e.board, p) > off); if (more) best = more; }
    return best;
  }
  const isFree = (p, ctx) => !!ctx.length && ctx.away[1 - p] <= (ctx.cube || 1); // losing this game loses the match anyway
  const quick = (L, board, p, ctx) => { // a full look only when the decision is anywhere near close
    const c = cube(board, p, ctx, { plies: 0 }), gap = 0.25 + 3 * L.cube.noise + Math.abs(L.cube.eager);
    if (!c.canDouble || (!isFree(p, ctx) && (c.nd < -0.2 || Math.min(c.dt, c.dp) - c.nd < -gap))) return null;
    return cube(board, p, ctx, { plies: Math.max(1, L.plies) });
  };
  function chooseDouble(board, p, ctx, levelKey, random = Math.random) {
    const L = levelOf(levelKey), c = quick(L, board, p, ctx), { eager, noise } = L.cube;
    if (!c) return false;
    if ((!eager && !noise) || (isFree(p, ctx) && noise < 0.2)) return c.double; // all but a newcomer know a free double
    if ((c.nd < 0.1 && !c.double) || (c.tooGood && c.nd > c.dp + 0.05)) return false;
    return Math.min(c.dt, c.dp) + eager + noise * gauss(random) > c.nd;
  }
  function chooseTake(board, p, ctx, levelKey, random = Math.random) {
    const L = levelOf(levelKey), c = cube(board, 1 - p, ctx, { plies: Math.max(1, L.plies) });
    return c.dt - L.cube.brave + L.cube.noise * gauss(random) <= c.dp;
  }

  const api = { load, warm: (n) => { if (n > bearReady) bearFill(Math.min(n, BEAR_MAX)); }, evaluate, rank, cube, rollEquity, met: (a, b, post) => met(a, b, post), LEVELS, chooseMove, chooseDouble, chooseTake, _traits: traits, _met: tune, _generate: (b, q, d1, d2) => { const fr = frames[0]; generate(fr, asBoard(b), 0, q, d1, d2); const out = []; for (let i = 0; i < fr.n; i++) out.push(fr.boards.slice(i * 50, i * 50 + 50)); return out; } };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; try { load(require('./brain.js')); } catch (e) { /* the caller can load() weights itself */ } }
  else { (root.BG = root.BG || {}).Net = api; if (root.BG.BRAIN) load(root.BG.BRAIN); }
})(typeof self !== 'undefined' ? self : globalThis);
