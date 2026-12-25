// Game review: turns a finished, judged game into a report. Every move gets a
// class from brilliant to blunder, both sides get an accuracy, and the coach
// says why in words. The words come only from things counted on the board
// (exact shots, points made and broken, walls, anchors), never from guesswork.
// Pure functions; the drawing is in reviewer.js.
(function (root) {
  const node = typeof module !== 'undefined' && module.exports;
  const R = node ? require('./rules.js') : root.BG.Rules;
  const unpack = node ? require('./match.js').unpack : root.BG.unpack;

  // Best first. `bad` classes are the ones worth another try.
  const CLASSES = {
    brilliant: { name: 'Brilliant', mark: '!!', color: '#17b3a3' },
    great: { name: 'Great', mark: '!', color: '#4f8fe6' },
    best: { name: 'Best', mark: '★', color: '#5fae45' },
    excellent: { name: 'Excellent', mark: '✓', color: '#7dba58' },
    good: { name: 'Good', mark: '•', color: '#93a97b' },
    book: { name: 'Book', mark: '≡', color: '#b98d5f' },
    inaccuracy: { name: 'Inaccuracy', mark: '?!', color: '#e9bb2d', bad: 1 },
    mistake: { name: 'Mistake', mark: '?', color: '#ee8b3a', bad: 2 },
    miss: { name: 'Missed chance', mark: '✕', color: '#ee6f86', bad: 3 },
    blunder: { name: 'Blunder', mark: '??', color: '#dd3f38', bad: 3 },
    forced: { name: 'Forced', mark: '→', color: '#8d98a3' },
  };
  // Points lost, on the scale backgammon players use: 0.08 and up is a blunder.
  const LIMITS = { best: 0.0015, excellent: 0.008, good: 0.02, inaccuracy: 0.04, mistake: 0.08 };
  const byLoss = (e) => (e < LIMITS.best ? 'best' : e < LIMITS.excellent ? 'excellent' : e < LIMITS.good ? 'good' : e < LIMITS.inaccuracy ? 'inaccuracy' : e < LIMITS.mistake ? 'mistake' : 'blunder');

  // ---- counting things on the board
  const ROLLS = [];
  for (let a = 1; a <= 6; a++) for (let b = a; b <= 6; b++) ROLLS.push([a, b, a === b ? 1 : 2]);
  // Of the 36 rolls, how many let player p hit something next turn.
  function shots(b, p) {
    if (R.isRace(b)) return 0;
    let n = 0;
    for (const [x, y, w] of ROLLS) if (R.turns(b, p, x, y).some((t) => t.steps.some((s) => s.hit))) n += w;
    return n;
  }
  const mine = (b, p, i) => b[p * 25 + i];
  const held = (b, p) => { const out = []; for (let i = 0; i < 24; i++) if (mine(b, p, i) >= 2) out.push(i); return out; };
  function wall(b, p) { let best = 0, run = 0; for (let i = 0; i < 24; i++) { run = mine(b, p, i) >= 2 ? run + 1 : 0; if (run > best) best = run; } return best; }
  function look(b, p) {
    const o = 1 - p, blots = [];
    for (let i = 0; i < 24; i++) if (mine(b, p, i) === 1) blots.push(i);
    return { shots: shots(b, o), blots, held: held(b, p), wall: wall(b, p), out: b[o * 25 + R.BAR], back: [18, 19, 20, 21, 22, 23, 24].reduce((n, i) => n + mine(b, p, i), 0), off: R.offCount(b, p), stack: Math.max(...Array.from({ length: 24 }, (_, i) => mine(b, p, i))) };
  }
  const after = (b, p, steps) => { const x = R.clone(b); for (const s of steps) R.applyTo(x, p, s.from, s.to); return x; };
  const hits = (steps) => steps.filter((s) => s.hit);
  const same = (a, b) => R.key(Int8Array.from(a)) === R.key(Int8Array.from(b));

  // ---- the list of decisions
  // Each: {i, kind:'move'|'double'|'nodouble'|'take'|'drop', p, rec, err, cls, w, forced}
  // w = chance of player `me` to win after it.
  function events(s, me) {
    const out = [], moves = s.log.filter((r) => r.t === 'move');
    for (const r of s.log) {
      if (!['move', 'double', 'take', 'drop'].includes(r.t)) continue;
      const a = r.a, w = a ? (r.p === me ? a.w : 1 - a.w) : null;
      if (r.t === 'move' && a && a.nc >= LIMITS.good) out.push({ kind: 'nodouble', p: r.p, rec: r, err: a.nc, cls: byLoss(a.nc), w: r.p === me ? a.cw : 1 - a.cw });
      const e = { kind: r.t, p: r.p, rec: r, err: a ? a.err || 0 : 0, cls: null, w, forced: !!(a && a.forced) };
      if (a) e.cls = r.t === 'move' ? classify(r, moves.indexOf(r)) : byLoss(e.err);
      out.push(e);
    }
    out.forEach((e, i) => { e.i = i; });
    return out;
  }
  function classify(r, n) {
    const a = r.a;
    if (a.forced || !r.steps.length) return 'forced';
    const c = byLoss(a.err), best = a.top[0], next = a.top[1];
    if (n < 2 && a.err < LIMITS.good) return 'book';
    if ((c === 'mistake' || c === 'blunder') && hits(best.s).length && !hits(r.steps).length) return 'miss';
    if (c !== 'best' || !next || R.isRace(unpack(r.e))) return c;
    const gap = best.q - next.q;
    if (gap >= 0.08) { // bold and right: it takes a real risk, and the safer moves were clearly worse
      const b = unpack(r.b), risk = held(b, 1 - r.p).filter((i) => i < 6).length >= 3 ? shots(unpack(r.e), 1 - r.p) : 0; // against an open board being hit costs little, so it is no sacrifice
      if (risk >= 14 && a.top.slice(1).some((t) => shots(after(b, r.p, t.s), 1 - r.p) <= risk - 10)) return 'brilliant';
    }
    return gap >= 0.16 && R.turns(unpack(r.b), r.p, ...r.d).length >= 8 ? 'great' : c;
  }

  // ---- scores
  const worth = (err) => 100 * Math.exp(-7.5 * err); // one decision
  const counted = (e) => e.cls && e.cls !== 'forced';
  function accuracy(list) { const d = list.filter(counted); return d.length ? d.reduce((t, e) => t + worth(e.err), 0) / d.length : null; }
  function phaseOf(e, order) {
    const b = unpack(e.rec.b);
    if (R.isRace(b)) return 'race';
    return order < 10 ? 'opening' : 'middle';
  }
  function report(s, me, levels = []) {
    const ev = events(s, me), you = ev.filter((e) => e.p === me), them = ev.filter((e) => e.p !== me);
    const side = (list, p) => {
      const d = list.filter(counted), loss = d.reduce((t, e) => t + e.err, 0), counts = {};
      for (const k of Object.keys(CLASSES)) counts[k] = list.filter((e) => e.cls === k).length;
      const pr = d.length ? (loss / d.length) * 500 : null;
      return { acc: accuracy(list), pr, loss, n: d.length, counts, luck: s.log.reduce((t, r) => t + (r.t === 'move' && r.p === p && r.a && r.a.luck ? r.a.luck : 0), 0), like: like(pr, levels) };
    };
    let k = 0;
    const phases = { opening: [], middle: [], race: [] };
    for (const e of ev) { if (e.rec.b) phases[phaseOf(e, k)].push(e); if (e.kind === 'move') k++; }
    const ph = Object.entries(phases).map(([key, l]) => ({ key, you: accuracy(l.filter((e) => e.p === me)), them: accuracy(l.filter((e) => e.p !== me)) })).filter((x) => x.you !== null || x.them !== null);
    const moments = ev.filter((e) => (e.p === me && ['brilliant', 'great', 'miss', 'mistake', 'blunder'].includes(e.cls)) || (e.p !== me && e.cls === 'blunder') || (e.kind === 'move' && e.rec.a && Math.abs(e.rec.a.luck || 0) >= 0.45));
    // Where the game turned: the biggest single change in the player's chances.
    let turn = null, last = 0.5;
    for (const e of ev) { if (e.w === null) continue; const d = e.w - last; if (!turn || Math.abs(d) > Math.abs(turn.d)) turn = { i: e.i, d }; last = e.w; }
    return { events: ev, you: side(you, me), them: side(them, 1 - me), phases: ph, moments: moments.map((e) => e.i), turn, me };
  }
  // The opponent whose usual error rate is closest: "you played like Mei".
  function like(pr, levels) {
    if (pr === null || !levels.length) return null;
    const l = [...levels].sort((a, b) => a.pr - b.pr); // strongest first
    const near = l.reduce((x, y) => (Math.abs(Math.log((y.pr + 1) / (pr + 1))) < Math.abs(Math.log((x.pr + 1) / (pr + 1))) ? y : x));
    let rating;
    if (pr <= l[0].pr) rating = l[0].rating;
    else if (pr >= l[l.length - 1].pr) rating = Math.max(600, l[l.length - 1].rating - (pr - l[l.length - 1].pr) * 8);
    else { const j = l.findIndex((x) => x.pr >= pr), a = l[j - 1], b = l[j]; rating = a.rating + ((b.rating - a.rating) * (pr - a.pr)) / (b.pr - a.pr || 1); }
    return { key: near.key, name: near.name, rating: Math.round(rating / 10) * 10 };
  }

  // ---- the coach's words
  // Always as the player at the bottom sees the board: their own points are
  // "your", the opponent's are "their", whoever is moving.
  function point(i, me) {
    if (i === R.BAR) return 'the bar';
    if (i < 6) return `${me ? 'your' : 'their'} ${i + 1} point`;
    if (i === 6) return `${me ? 'your' : 'their'} bar point`;
    if (i === 17) return `${me ? 'their' : 'your'} bar point`;
    if (i >= 18) return `${me ? 'their' : 'your'} ${24 - i} point`;
    return i === 12 && me ? 'your midpoint' : `the ${me ? i + 1 : 24 - i} point`;
  }
  const PRIZE = [4, 19, 3, 6, 5, 20, 2, 17, 18, 7, 8, 1, 0, 9, 10, 11, 21, 12, 22, 23, 13, 14, 15, 16]; // which new point to mention first
  function why(i, me) {
    const own = me ? 'you' : 'they', foe = me ? 'they' : 'you';
    if (i === 19 || i === 20) return `an anchor there means ${own} can never be shut out`;
    if (i === 18 || i === 17) return 'a safe place to escape from';
    if (i === 6) return `blocking ${me ? 'their' : 'your'} sixes`;
    if (i === 4 || i === 3) return 'one of the best points on the board';
    return i < 6 ? `one more point ${foe} cannot come in on` : 'a safe landing spot';
  }
  const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
  const pc = (x) => `${Math.round(x * 100)}%`;

  // Things a move does, as phrases that follow "it": strongest first.
  function deeds(b, p, steps, L, me) {
    const was = look0(b, p), out = [], hit = hits(steps);
    const made = PRIZE.filter((i) => L.held.includes(i) && !was.held.includes(i)), on = hit.length === 1 && hit[0].to === made[0];
    if (hit.length && !on) out.push({ k: 'hit' + hit.length, t: hit.length > 1 ? `hits ${hit.length} checkers` : `hits on ${point(hit[0].to, me)}` });
    if (made.length && !R.isRace(b)) out.push({ k: 'make' + made[0], i: made[0], t: `makes ${point(made[0], me)}${on ? ' with a hit' : ''}` });
    if (L.wall >= 4 && L.wall > was.wall) out.push({ k: 'wall' + L.wall, t: `builds a wall of ${L.wall} points` });
    if (L.off > R.offCount(b, p)) out.push({ k: 'off' + L.off, t: `takes ${plural(L.off - R.offCount(b, p), 'checker')} off` });
    if (!R.isRace(b) && L.back < was.back && steps.some((s) => s.from >= 18 && s.from !== R.BAR)) out.push({ k: 'run' + L.back, t: 'gets a back checker out' });
    return out;
  }
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const look0 = (b, p) => ({ held: held(b, p), wall: wall(b, p), back: [18, 19, 20, 21, 22, 23, 24].reduce((n, i) => n + mine(b, p, i), 0) });

  // Two or three short sentences about one decision. `name(p)` gives "You" or a name.
  function explain(e, name) {
    const r = e.rec, p = e.p, a = r.a, who = name(p), you = who === 'You', out = [];
    if (!a) return 'Not judged yet.';
    if (e.kind === 'nodouble') return `${you ? 'You were' : `${who} was`} ${pc(a.cw)} to win here. ${you ? 'Doubling first' : 'A double'} was right: it raises the stakes while ${you ? 'you are' : 'they are'} well ahead and the opponent still has a hard choice.`;
    if (e.kind === 'double') {
      out.push(`${you ? 'You were' : `${who} was`} ${pc(a.w)} to win, ${pc(a.g)} with a gammon.`);
      out.push(e.err < LIMITS.good ? (a.take ? 'A good moment to double, and still a take.' : 'Strong enough that the opponent should drop.') : a.nd > a.dp ? 'Too good to double: playing on for a gammon was worth more than one stake.' : 'Too early. The lead is not big enough to hand over the cube.');
      return out.join(' ');
    }
    if (e.kind === 'take' || e.kind === 'drop') {
      out.push(`${you ? 'You had' : `${who} had`} about ${pc(a.w)} left.`);
      const right = e.err < LIMITS.good;
      out.push(e.kind === 'take' ? (right ? 'That is enough: playing on costs less than giving up a stake.' : 'That is not enough. Dropping loses less in the long run.') : right ? 'Not enough to play on for double.' : 'That was worth a take. About one win in four is usually enough.');
      return out.join(' ');
    }
    if (!r.steps.length) return `${you ? 'Your' : `${who}’s`} roll could not be played.`;
    if (a.forced) return 'The only legal move.';
    const b = unpack(r.b), L = look(unpack(r.e), p), did = deeds(b, p, r.steps, L, you), best = a.top[0], move = R.notation(best.s), race = R.isRace(b);
    const say = (d) => list(d.slice(0, 2).sort((x, y) => (x.i !== undefined) - (y.i !== undefined)).map((x) => x.t)), // the point made comes last, next to its reason
      cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
    const reason = (d) => { const m = d.slice(0, 2).find((x) => x.i !== undefined); return m ? `, ${why(m.i, you)}` : ''; };
    if (e.err < LIMITS.good) {
      if (did.length) out.push(`${cap(say(did))}${reason(did)}.`);
      if (e.cls === 'brilliant') out.push(`It leaves ${L.shots} of 36 rolls that hit, and it is still clearly the best move.`);
      else if (e.cls === 'book') out.push(did.length ? 'A standard way to play it.' : 'A standard opening play.');
      else if (!race && L.shots) {
        const weak = held(b, 1 - p).filter((i) => i < 6).length < 3;
        out.push(L.shots <= 8 ? `Only ${L.shots} of 36 rolls hit back.` : L.shots < 17 ? `${L.shots} of 36 rolls hit back, a fair price here.` : weak ? `Being hit costs little while ${you ? 'their' : 'your'} home board is open.` : `${L.shots} of 36 rolls hit back, but every other move was worse.`);
      } else if (!race && a.top.slice(1).some((t) => shots(after(b, p, t.s), 1 - p) >= 6)) out.push('It leaves nothing to hit, where other moves would.');
      if (e.cls === 'great') out.push('Nothing else came close.');
      if ((e.cls === 'excellent' || e.cls === 'good') && best) out.push(`${move} was a touch better.`);
      return out.join(' ') || (race ? 'Nothing wasted in the race.' : 'The best way to play this roll.');
    }
    const T = look(after(b, p, best.s), p), extra = deeds(b, p, best.s, T, you).filter((d) => !did.some((m) => m.k === d.k)), lead = extra.length > 0;
    if (lead) out.push(`${move} ${say(extra)}${reason(extra)}.`);
    const broke = held(b, p).filter((i) => !L.held.includes(i) && T.held.includes(i) && (i < 7 || i >= 18));
    const it = lead ? (you ? 'Yours' : 'The move played') : 'This';
    if (L.shots - T.shots >= 4) out.push(`${it} leaves ${L.shots} of 36 rolls that hit, against ${T.shots}${lead ? '' : ` after ${move}`}.`);
    else if (broke.length) out.push(`${it} gives up ${point(broke[0], you)}.`);
    else if (T.shots - L.shots >= 5) out.push(`${it} is safer, but ${lead ? 'the risk is worth taking' : `${move} is worth the risk`} here.`);
    else if (L.stack >= 6 && L.stack > T.stack) out.push(`${it} piles ${L.stack} checkers on one point, where they do little.`);
    if (out.length < 2) {
      const g = best.g - gammon(a, r), w = best.w - a.w;
      if (Math.round(best.w * 100) > Math.round(a.w * 100)) out.push(`${lead ? 'It' : move} wins ${pc(best.w)} of the time, this ${pc(a.w)}.`);
      else if (g >= 0.02) out.push(`${lead ? 'It' : move} wins a gammon ${pc(best.g)} of the time, this ${pc(best.g - g)}.`);
      else if (!out.length) out.push(`${move} is worth ${e.err.toFixed(2)} points more${w < 0 ? ', mostly by losing fewer gammons' : ''}.`);
    }
    return out.join(' ');
  }
  function gammon(a, r) { if (a.g !== undefined) return a.g; const x = unpack(r.e), t = a.top.find((q) => same(after(unpack(r.b), r.p, q.s), x)); return t ? t.g : 1; }
  // One line on how the game went, for the top of the report.
  function verdict(s, rep, name) {
    const won = s.result.winner === rep.me, y = rep.you, t = rep.them, luck = y.luck - t.luck, skill = t.loss - y.loss, foe = name(1 - rep.me);
    const played = y.acc === null ? '' : y.acc >= 95 ? 'You played superbly' : y.acc >= 90 ? 'You played very well' : y.acc >= 83 ? 'You played solidly' : y.acc >= 74 ? 'You played some good moves and some costly ones' : 'This was a rough one';
    const second = won
      ? skill > 0.15 && luck < 0.1 ? ' and earned this win without help from the dice.' : luck > 0.5 && skill < 0 ? ', and the dice were kind to you.' : luck < -0.4 ? ' and won against the dice.' : `, and it was enough to beat ${foe}.`
      : luck < -0.5 && skill > -0.1 ? '. The dice decided this one, not your moves.' : y.counts.blunder + y.counts.miss > 2 ? `, and ${foe} made you pay for it.` : `, but ${foe} came out ahead.`;
    return played ? played + second : '';
  }

  const api = { CLASSES, LIMITS, events, report, accuracy, worth, explain, verdict, shots, look, byLoss, like };
  if (node) module.exports = api;
  else (root.BG = root.BG || {}).Review = api;
})(typeof self !== 'undefined' ? self : globalThis);
