// Backgammon rules. Pure functions, no randomness, no UI.
//
// A position is an Int8Array(50). Player p's checkers live at p*25 + i, where
// i = 0..23 are that player's own points 1..24 (point 1 is the last before
// home) and i = 24 is the bar. Both players count from their own side, so the
// same code serves both. Checkers borne off are whatever is missing from 15.
(function (root) {
  const BAR = 24, OFF = -1;
  const START = [0, 0, 0, 0, 0, 5, 0, 3, 0, 0, 0, 0, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0];

  const startBoard = () => Int8Array.from([...START, ...START]);
  const clone = (b) => b.slice();
  const count = (b, p) => { let n = 0; for (let i = 0; i < 25; i++) n += b[p * 25 + i]; return n; };
  const offCount = (b, p) => 15 - count(b, p);
  const pips = (b, p) => { let n = 0; for (let i = 0; i < 25; i++) n += b[p * 25 + i] * (i + 1); return n; };
  const back = (b, p) => { for (let i = 24; i >= 0; i--) if (b[p * 25 + i]) return i; return -1; };
  // True once the two sides can no longer block or hit each other.
  const isRace = (b) => back(b, 0) + back(b, 1) < 23;
  const allHome = (b, p) => back(b, p) < 6;
  const diceList = (d1, d2) => (d1 === d2 ? [d1, d1, d1, d1] : [d1, d2]);

  // Where a checker on `from` lands with `die`, or null if that is illegal.
  function target(b, p, from, die) {
    const me = p * 25, op = (1 - p) * 25;
    if (!b[me + from] || (from !== BAR && b[me + BAR])) return null;
    const to = from - die;
    if (to >= 0) return b[op + 23 - to] >= 2 ? null : to;
    if (back(b, p) >= 6) return null;
    if (to < -1) for (let i = from + 1; i < 6; i++) if (b[me + i]) return null;
    return OFF;
  }

  // Apply one checker move in place. Returns true if it hit a blot.
  function applyTo(b, p, from, to) {
    const me = p * 25, op = (1 - p) * 25;
    b[me + from]--;
    if (to === OFF) return false;
    b[me + to]++;
    const o = op + 23 - to;
    if (b[o] !== 1) return false;
    b[o] = 0;
    b[op + BAR]++;
    return true;
  }

  // The most dice that can be played from here, with `dice` left in any order.
  function maxPlayable(b, p, dice, cap = dice.length) {
    if (!dice.length || !cap) return 0;
    let best = 0;
    for (let k = 0; k < dice.length; k++) {
      if (dice.indexOf(dice[k]) !== k) continue;
      const rest = dice.slice(0, k).concat(dice.slice(k + 1));
      for (let f = 24; f >= 0; f--) {
        const to = target(b, p, f, dice[k]);
        if (to === null) continue;
        const c = clone(b);
        applyTo(c, p, f, to);
        best = Math.max(best, 1 + maxPlayable(c, p, rest, cap - 1));
        if (best === cap) return best;
      }
    }
    return best;
  }

  // Every single-checker move the rules allow next, in any order the player
  // likes. The rules: use as many dice as possible, and if only one of two
  // different dice can be used, it must be the higher one if that is playable.
  function legalSteps(b, p, dice) {
    const most = maxPlayable(b, p, dice);
    if (!most) return [];
    let out = [];
    for (let k = 0; k < dice.length; k++) {
      if (dice.indexOf(dice[k]) !== k) continue;
      const die = dice[k], rest = dice.slice(0, k).concat(dice.slice(k + 1));
      for (let from = 24; from >= 0; from--) {
        const to = target(b, p, from, die);
        if (to === null) continue;
        const c = clone(b), hit = applyTo(c, p, from, to);
        if (1 + maxPlayable(c, p, rest) === most) out.push({ from, to, die, hit });
      }
    }
    if (most === 1 && dice.length === 2 && dice[0] !== dice[1]) {
      const hi = Math.max(dice[0], dice[1]);
      if (out.some((m) => m.die === hi)) out = out.filter((m) => m.die === hi);
    }
    return out;
  }

  function without(dice, die) {
    const k = dice.indexOf(die);
    return dice.slice(0, k).concat(dice.slice(k + 1));
  }

  // Everywhere the checker on `from` can go this turn, including by using
  // several dice in one go. Returns [{to, steps:[...]}]. When two routes reach
  // the same point, the one that plays the dice in the order shown wins.
  function destinations(b, p, dice, from) {
    const found = new Map();
    (function walk(board, left, at, steps) {
      const next = legalSteps(board, p, left).filter((m) => m.from === at);
      next.sort((x, y) => left.indexOf(x.die) - left.indexOf(y.die));
      for (const m of next) {
        const path = steps.concat(m), old = found.get(m.to);
        if (!old || path.length < old.length) found.set(m.to, path);
        if (m.to === OFF) continue;
        const c = clone(board);
        applyTo(c, p, m.from, m.to);
        walk(c, without(left, m.die), m.to, path);
      }
    })(b, dice, from, []);
    return [...found].map(([to, steps]) => ({ to, steps }));
  }

  const key = (b) => String.fromCharCode.apply(null, b);

  // All distinct positions a complete turn can end in: [{board, steps}].
  // If nothing can move, that is one entry with no steps.
  function turns(b, p, d1, d2) {
    const out = [], seen = new Map();
    let most = 0;
    const add = (board, steps) => {
      if (steps.length < most) return;
      if (steps.length > most) { most = steps.length; out.length = 0; seen.clear(); }
      const k = key(board);
      if (seen.has(k)) return;
      seen.set(k, 1);
      out.push({ board, steps });
    };
    if (d1 === d2) {
      (function rec(board, start, steps) {
        let any = false;
        if (steps.length < 4) {
          for (let f = board[p * 25 + BAR] ? BAR : start; f >= 0; f--) {
            const to = target(board, p, f, d1);
            if (to === null) continue;
            any = true;
            const c = clone(board), hit = applyTo(c, p, f, to);
            rec(c, f, steps.concat({ from: f, to, die: d1, hit }));
          }
        }
        if (!any) add(board, steps);
      })(b, 24, []);
      return out;
    }
    const hi = Math.max(d1, d2), lo = Math.min(d1, d2);
    for (const [x, y] of [[hi, lo], [lo, hi]]) {
      for (let f = 24; f >= 0; f--) {
        const to = target(b, p, f, x);
        if (to === null) continue;
        const c = clone(b), s1 = { from: f, to, die: x, hit: applyTo(c, p, f, to) };
        let any = false;
        for (let g = 24; g >= 0; g--) {
          const t2 = target(c, p, g, y);
          if (t2 === null) continue;
          any = true;
          const e = clone(c), hit = applyTo(e, p, g, t2);
          add(e, [s1, { from: g, to: t2, die: y, hit }]);
        }
        if (!any) add(c, [s1]);
      }
    }
    if (!out.length) return [{ board: clone(b), steps: [] }];
    if (most === 1 && out.some((t) => t.steps[0].die === hi)) return out.filter((t) => t.steps[0].die === hi);
    return out;
  }

  // 0 while the game is on; otherwise 1 single, 2 gammon, 3 backgammon.
  function wonBy(b, p) {
    if (count(b, p)) return 0;
    const o = 1 - p;
    if (count(b, o) < 15) return 1;
    for (let i = 18; i <= BAR; i++) if (b[o * 25 + i]) return 3;
    return 2;
  }

  // Standard notation: 24/18*, bar/22, 6/off, 13/11(2), merging one checker's hops.
  function notation(steps) {
    if (!steps.length) return 'no move';
    const legs = [];
    for (const s of steps) {
      const prev = legs.find((l) => l.to === s.from && !l.hit && s.from !== BAR);
      if (prev) { prev.to = s.to; prev.hit = s.hit; } else legs.push({ from: s.from, to: s.to, hit: s.hit });
    }
    legs.sort((x, y) => y.from - x.from || y.to - x.to);
    const name = (i) => (i === BAR ? 'bar' : i === OFF ? 'off' : i + 1), out = [];
    for (const l of legs) {
      const t = `${name(l.from)}/${name(l.to)}`, last = out[out.length - 1];
      if (last && last.t === t) { last.n++; last.hit = last.hit || l.hit; } else out.push({ t, n: 1, hit: l.hit });
    }
    return out.map((o) => o.t + (o.hit ? '*' : '') + (o.n > 1 ? `(${o.n})` : '')).join(' ');
  }

  const api = { BAR, OFF, startBoard, clone, count, offCount, pips, back, isRace, allHome, diceList, target, applyTo, maxPlayable, legalSteps, without, destinations, turns, wonBy, notation, key };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else (root.BG = root.BG || {}).Rules = api;
})(typeof self !== 'undefined' ? self : globalThis);
