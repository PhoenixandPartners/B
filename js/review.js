// Game review: turns a finished, judged game into a report. Every move gets a
// class from brilliant to blunder, both sides get an accuracy, and the coach
// says why in words. The words come only from things counted on the board
// (exact shots, points made and broken, walls, anchors), never from guesswork.
// Pure functions; the drawing is in reviewer.js.
(function (root) {
  const node = typeof module !== 'undefined' && module.exports;
  const R = node ? require('./rules.js') : root.BG.Rules;
  const unpack = node ? require('./match.js').unpack : root.BG.unpack;

  // Best first. `bad` classes are the ones worth another try. `mark` is what is written on
  // the badge; where a plain letter will not do, `icon` is a small drawing (24 x 24).
  const CLASSES = {
    brilliant: { name: 'Brilliant', mark: '!!', color: '#2cc9b5' },
    great: { name: 'Great', mark: '!', color: '#74adf8' },
    best: { name: 'Best', mark: '✓', color: '#74c458', icon: 'M5 12.5 10 17.5 19 7' },
    excellent: { name: 'Excellent', mark: '+', color: '#8fcf72', icon: 'M12 5.5v13M5.5 12h13' },
    good: { name: 'Good', mark: '·', color: '#a9bb93', icon: 'M8 12h8' },
    book: { name: 'Book', mark: '=', color: '#cfa274', icon: 'M6 8h12M6 12h12M6 16h7' },
    inaccuracy: { name: 'Inaccuracy', mark: '?!', color: '#f2c53d', bad: 1 },
    mistake: { name: 'Mistake', mark: '?', color: '#f5954a', bad: 2 },
    miss: { name: 'Missed chance', mark: '×', color: '#f78fa6', bad: 3, icon: 'M7 7l10 10M17 7 7 17' },
    blunder: { name: 'Blunder', mark: '??', color: '#f4625a', bad: 3 },
    forced: { name: 'Forced', mark: '→', color: '#a7b1ba', icon: 'M5 12h13M12.5 6.5 18 12l-5.5 5.5' },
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
    const o = 1 - p, blots = [], n = Array.from({ length: 24 }, (_, i) => mine(b, p, i));
    n.forEach((k, i) => { if (k === 1) blots.push(i); });
    let hitters; // counted only if somebody asks: it is the slow part
    return { get shots() { return hitters === undefined ? (hitters = shots(b, o)) : hitters; }, blots, held: held(b, p), wall: wall(b, p), out: b[o * 25 + R.BAR], back: behind(b, p), off: R.offCount(b, p), stack: Math.max(...n), deep: n[0] + n[1], away: n.slice(6).reduce((t, k) => t + k, b[p * 25 + R.BAR]), lead: R.pips(b, o) - R.pips(b, p) };
  }
  const behind = (b, p) => [18, 19, 20, 21, 22, 23, 24].reduce((n, i) => n + mine(b, p, i), 0); // checkers still in the other home board, or on the bar
  const after = (b, p, steps) => { const x = R.clone(b); for (const s of steps) R.applyTo(x, p, s.from, s.to); return x; };
  const hits = (steps) => steps.filter((s) => s.hit);
  const same = (a, b) => R.key(Int8Array.from(a)) === R.key(Int8Array.from(b));
  const JUDGED = ['move', 'double', 'take', 'drop'];

  // ---- the list of decisions
  // Each: {i, kind:'move'|'double'|'nodouble'|'take'|'drop', p, rec, err, cls, w, forced}
  // w = chance of player `me` to win after it. `of` = the double a take or drop answers.
  // A turn nobody could roll for (shut out on the bar) is no decision: the move after it says so (`shut`).
  function events(s, me) {
    const out = [], moves = s.log.filter((r) => r.t === 'move');
    let of = null, shut = false;
    for (const r of s.log) {
      if (r.t === 'skip') { shut = true; continue; }
      if (!JUDGED.includes(r.t)) continue;
      const a = r.a, w = a ? (r.p === me ? a.w : 1 - a.w) : null;
      if (r.t === 'move' && a && a.nc >= LIMITS.good) out.push({ kind: 'nodouble', p: r.p, rec: r, err: a.nc, cls: byLoss(a.nc), w: r.p === me ? a.cw : 1 - a.cw });
      const e = { kind: r.t, p: r.p, rec: r, err: a ? a.err || 0 : 0, cls: null, w, forced: !!(a && a.forced) };
      if (r.t === 'double') of = r; else if (r.t !== 'move') e.of = of;
      if (shut) { e.shut = true; shut = false; }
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
    // Where the game turned: the biggest single change in the player's chances.
    let turn = null, last = 0.5;
    for (const e of ev) { if (e.w === null) continue; const d = e.w - last; if (!turn || Math.abs(d) > Math.abs(turn.d)) turn = { i: e.i, d, from: last }; last = e.w; }
    const top = [you, them].map((l) => highlights(l, ev, l === you)), marks = new Set(top.flatMap((h) => [h.find, h.slip, h.roll]).filter((i) => i !== null));
    for (const e of ev) if ((e.p === me && e.err >= LIMITS.mistake) || e.cls === 'brilliant') marks.add(e.i);
    if (turn && Math.abs(turn.d) >= 0.12) marks.add(turn.i);
    return { events: ev, you: side(you, me), them: side(them, 1 - me), phases: ph, moments: [...marks].sort((a, b) => a - b), top, turn, me, ...balance(s, me) };
  }
  // The three things worth showing for one side, as event numbers or null: the best find (right,
  // with plenty to choose from, where the next best play was clearly worse), the costliest decision,
  // and the luckiest roll, counting above all those that changed who was going to win.
  function highlights(list, ev, mine) {
    const pick = (score, least) => { let best = null, top = least; for (const e of list) { const v = score(e); if (v > top) { top = v; best = e.i; } } return best; };
    const before = (e) => { for (let i = e.i - 1; i >= 0; i--) if (ev[i].w !== null) return ev[i].w; return 0.5; }, best = (e) => (mine ? e.rec.a.top[0].w : 1 - e.rec.a.top[0].w); // what the roll allowed, whatever was then played
    return {
      find: pick((e) => {
        const a = e.rec.a, t = a && a.top;
        if (e.kind !== 'move' || !['brilliant', 'great', 'best'].includes(e.cls) || !t[1] || R.isRace(unpack(e.rec.b)) || R.turns(unpack(e.rec.b), e.p, ...e.rec.d).length < 8) return -1;
        return Math.min(0.6, t[0].q - t[1].q) + (e.cls === 'brilliant' ? 1 : 0);
      }, 0.04),
      slip: pick((e) => (e.cls ? e.err : -1), LIMITS.good),
      roll: pick((e) => { const l = (e.kind === 'move' && e.rec.a && e.rec.a.luck) || 0; return l > 0.1 ? l * (Math.abs(best(e) - before(e)) < 0.05 ? 0.25 : 1) : -1; }, 0.1),
    };
  }
  // Where the points came from, seen from player `me`: what the dice brought (each
  // roll against the average roll) and what the moves brought (the other side's
  // losses less one's own), both at the stake of the moment. The two together come
  // out close to the points the game really ended with.
  function balance(s, me) {
    let dice = 0, play = 0, cube = 1;
    for (const r of s.log) {
      if (r.c) cube = r.c.cube;
      const a = r.a, sign = r.p === me ? 1 : -1;
      if (!a) continue;
      if (r.t === 'move') dice += sign * (a.luck || 0) * cube;
      play -= sign * ((a.err || 0) + (a.nc >= LIMITS.good ? a.nc : 0)) * cube;
    }
    return { dice, play };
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
  // `name(p)` gives "You" or a name. The mover's own points are "your" or "their";
  // the other side's are "their", "your" or "Zara’s", whichever leaves no doubt.
  const poss = (n) => `${n}’${n.endsWith('s') ? '' : 's'}`;
  function voice(p, name) {
    const me = name(p), foe = name(1 - p), you = me === 'You', two = !you && foe !== 'You';
    return {
      you, me, own: you ? 'your' : 'their', I: you ? 'You' : me,
      foes: you ? 'their' : two ? poss(foe) : 'your', they: you ? 'they' : two ? foe : 'you', them: you ? 'them' : two ? foe : 'you', one: two, // `one`: "they" is a name, so its verb ends in s
      v: (a, b) => (you ? a : b), f: (a, b) => (two ? b : a),
    };
  }
  function point(i, V) {
    if (i === R.BAR) return 'the bar';
    if (i < 6) return `${V.own} ${i + 1} point`;
    if (i === 6) return `${V.own} bar point`;
    if (i === 17) return `${V.foes} bar point`;
    if (i >= 18) return `${V.foes} ${24 - i} point`;
    if (i === 12) return `${V.own} midpoint`;
    return V.you ? `the ${i + 1} point` : i < 12 ? `${V.own} ${i + 1} point` : `${V.foes} ${24 - i} point`; // as written in the move, or as numbered on the board, whichever the reader has in front of them
  }
  const PRIZE = [4, 19, 3, 6, 5, 20, 2, 17, 18, 7, 8, 1, 0, 9, 10, 11, 21, 12, 22, 23, 13, 14, 15, 16]; // which new point to mention first
  function why(i, V) {
    if (i === 19 || i === 20) return `an anchor there means ${V.v('you', 'they')} can never be shut out`;
    if (i === 18 || i === 17) return 'a safe place to escape from';
    if (i > 20) return `so ${V.v('you', 'they')} can always come in there`;
    if (i === 6) return `blocking ${V.foes} sixes`;
    if (i === 4 || i === 3) return 'one of the best points on the board';
    return i < 6 ? `one more point ${V.they} cannot come in on` : 'a safe landing spot';
  }
  const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
  const pc = (x) => `${Math.round(x * 100)}%`;
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const some = (n) => (n === 1 ? 'a checker' : `${num(n)} checkers`);
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  const NUM = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'], num = (n) => NUM[n] || String(n);

  // Things a move does, as phrases that follow "it": strongest first.
  function deeds(b, p, steps, L, V) {
    const was = look(b, p), out = [], hit = hits(steps), race = R.isRace(b);
    const made = PRIZE.filter((i) => L.held.includes(i) && !was.held.includes(i)), on = hit.length === 1 && hit[0].to === made[0];
    const sent = hit.reduce((n, s) => n + s.to + 1, 0), price = sent >= 12 ? `, which costs ${V.them} ${sent} pips` : ''; // what the checkers hit had already travelled
    if (hit.length && !on) out.push({ k: 'hit' + hit.length, t: hit.length > 1 ? `hits ${num(hit.length)} checkers` : `hits on ${point(hit[0].to, V)}`, x: price });
    if (made.length && !race) out.push({ k: 'make' + made[0], i: made[0], t: `makes ${point(made[0], V)}${on ? ' with a hit' : ''}` });
    if (!race && L.wall >= 4 && L.wall > was.wall) out.push({ k: 'wall' + L.wall, t: `builds a wall of ${num(L.wall)} points` });
    if (L.off > was.off) out.push({ k: 'off' + L.off, t: `takes ${some(L.off - was.off)} off` });
    const ran = steps.some((s) => s.from >= 18 && s.from !== R.BAR);
    if (!race && L.back < was.back && ran) out.push({ k: 'run' + L.back, t: 'gets a back checker out' });
    if (out.length || race) { if (race && !out.length && L.away < was.away) out.push({ k: 'home' + L.away, t: `brings ${some(was.away - L.away)} home` }); return out; }
    const slot = steps.map((s) => s.to).find((i) => i >= 2 && i <= 6 && L.blots.includes(i) && !was.blots.includes(i) && !was.held.includes(i));
    const next = slot === undefined ? 0 : covers(after(b, p, steps), p, slot);
    if (next >= 8) out.push({ k: 'slot' + slot, next, t: `puts a checker on ${point(slot, V)} to make the point next` });
    const up = steps.find((s) => s.from >= 18 && s.from !== R.BAR && s.to >= 18);
    if (up && !out.length) out.push({ k: 'up', t: `moves a back checker up to ${point(steps.reduce((to, s) => (s.from === to ? s.to : to), up.to), V)}` });
    const down = !steps.some((s) => s.to === 12) && steps.find((s) => s.from === 12 && s.to >= 7 && s.to <= 11);
    if (down && out.length < 2) out.push({ k: 'down', t: `brings a checker down from ${V.you ? 'your' : 'their'} midpoint` });
    if (!out.length && steps.some((s) => s.from === R.BAR)) out.push({ k: 'in', t: 'comes in from the bar' });
    return out;
  }
  // Of 36 rolls, how many make point i next turn, if the other side leaves it alone.
  function covers(b, p, i) { let n = 0; for (const [x, y, w] of ROLLS) if (R.turns(b, p, x, y).some((t) => mine(t.board, p, i) >= 2)) n += w; return n; }

  // Of 36 rolls, how many make a new point at home or on the bar point next turn, likewise left alone.
  function builds(b, p) { const was = held(b, p); let n = 0; for (const [x, y, w] of ROLLS) if (R.turns(b, p, x, y).some((t) => [2, 3, 4, 5, 6].some((i) => mine(t.board, p, i) >= 2 && !was.includes(i)) && [3, 4, 5, 6].every((i) => !was.includes(i) || mine(t.board, p, i) >= 2))) n += w; return n; }

  // What the position after a move is like: [key, weight, sentence], for `used` to choose among.
  function facts(e, b, L, did, V) {
    const r = e.rec, p = e.p, a = r.a, x = unpack(r.e), o = 1 - p, race = R.isRace(x), F = [], next = a.top[1], alt = next && R.notation(next.s), gap = next ? a.top[0].q - next.q : 0;
    const closed = L.held.filter((i) => i < 6).length, over = R.offCount(x, p) === 15;
    if (over) return F;
    if (race) {
      const left = 15 - L.off, theirs = 15 - R.offCount(x, o);
      if (L.off) F.push(['left', 3, `${cap(num(left))} left to take off, against ${num(theirs)}.`]);
      else if (L.away) F.push(['outside', 3, `${cap(num(L.away))} ${L.away === 1 ? 'checker' : 'checkers'} still to bring home.`]); else if (!R.allHome(b, p)) F.push(['outside', 4, `Everything is home now, so ${V.v('you', 'they')} can start taking off.`]);
      if (Math.abs(L.lead) >= 4) F.push(['lead', 2.5, `${V.I} ${V.v('are', 'is')} ${Math.abs(L.lead)} pips ${L.lead > 0 ? 'ahead' : 'behind'} after this roll.`]);
      return F;
    }
    if (L.out && closed) F.push(['enter', closed > 2 ? 6 : 3.5, closed === 6 ? `${cap(V.they)} cannot come in at all: every point is closed.` : `${cap(V.they)} ${V.f('have', 'has')} to come in first, and ${36 - closed * closed} of 36 rolls do.`]);
    else if (L.shots) {
      const weak = held(b, o).filter((i) => i < 6).length < 3, n = L.shots, other = next && e.err < LIMITS.best ? shots(after(b, p, next.s), o) : n;
      if (other - n >= 5) F.push(['shots', 5, `${n > 17 ? '' : 'Only '}${n} of 36 rolls hit ${V.v('you', V.me)}. After ${alt} it would be ${other}.`]);
      else if (n >= 17 && weak) F.push(['open', 2.6, `${cap(V.foes)} home board is still open, so being hit costs little.`]);
      else F.push(['shots', n < 17 ? 4.2 : 3, a.forced ? `${n} of 36 rolls hit ${V.v('you', V.me)}.` : n <= 8 ? `Only ${n} of 36 rolls hit ${V.v('you', V.me)}.` : n < 17 ? `${n} of 36 rolls hit ${V.v('you', V.me)}, a fair price here.` : n < 30 ? `${n} of 36 rolls hit ${V.v('you', V.me)}, and every other play was worse.` : `There was no safe way to play it: ${n} of 36 rolls hit.`]);
    } else if (next) { const n = shots(after(b, p, next.s), o); if (n >= 6) F.push(['safe', 5, `It leaves nothing to hit. ${alt} would leave ${n} of 36 rolls.`]); else F.push(['quiet', 1, 'It leaves nothing to hit.']); }
    const slot = did.find((d) => d.next);
    if (slot) F.push(['cover', 4.5, `Left alone, ${slot.next} of 36 rolls make the point.`]);
    if (L.wall >= 4) {
      let from = -1, run = 0;
      for (let i = 0; i < 24; i++) { run = mine(x, p, i) >= 2 ? run + 1 : 0; if (run === L.wall) from = i - run + 1; }
      let caught = x[o * 25 + R.BAR]; for (let i = 0; i < from; i++) caught += x[o * 25 + 23 - i];
      if (caught) F.push(['caught', L.wall > 4 ? 5.5 : 3.2, `${cap(num(caught))} of ${V.foes} checkers ${caught > 1 ? 'are' : 'is'} behind a wall of ${num(L.wall)}${L.wall > 5 ? ', and no roll gets past it' : ''}.`]);
    }
    if (L.deep >= 3 && !R.allHome(b, p)) F.push(['deep', 1.5, `${cap(num(L.deep))} of ${V.own} checkers are out of play on the 1 and 2 points.`]);
    if (next && gap < 0.004 && e.cls !== 'excellent' && e.cls !== 'good') F.push(['equal', 3, `${alt} was just as good.`]);
    else if (next && gap >= 0.02 && e.err < LIMITS.best) F.push(['next', gap >= 0.08 ? 3.4 : 1.8, `The next best, ${alt}, costs ${gap.toFixed(2)}.`]);
    if (gammon(a, r) >= 0.3 && counts(r, p)) F.push(['gammon', 3, `It wins a gammon ${pc(gammon(a, r))} of the time.`]);
    if (Math.abs(L.lead) >= 10) F.push(['lead', 2, `${V.I} ${V.v('are', 'is')} now ${Math.abs(L.lead)} pips ${L.lead > 0 ? 'ahead' : 'behind'} in the race.`]);
    return F;
  }

  // The played move set against the best one: what each leaves, and the main thing that went wrong.
  function compare(e) {
    const r = e.rec, p = e.p, b = unpack(r.b), best = r.a.top[0], L = look(unpack(r.e), p), T = look(after(b, p, best.s), p), race = R.isRace(b);
    const broke = race ? [] : held(b, p).filter((i) => !L.held.includes(i) && T.held.includes(i) && (i < 7 || i >= 18));
    const gain = PRIZE.filter((i) => T.held.includes(i) && !L.held.includes(i) && !held(b, p).includes(i) && (i < 8 || i >= 17));
    const deep = L.deep > T.deep && !R.allHome(b, p) && r.steps.some((s) => s.to === 0 || s.to === 1) ? r.steps.find((s) => s.to === 0 || s.to === 1).to : -1; // taking off is no time to talk of buried checkers
    const moved = (steps) => steps.some((s) => s.from >= 18 && s.from !== R.BAR);
    const k = race ? (R.allHome(b, p) ? 'bearoff' : 'race') : hits(best.s).length > hits(r.steps).length ? 'hit' : L.shots - T.shots >= 4 ? 'loose' : broke.length ? 'broke' : gain.length ? 'point' : deep >= 0 ? 'deep' : T.shots - L.shots >= 5 ? 'timid' : moved(best.s) && !moved(r.steps) ? 'back' : 'other';
    return { b, L, T, race, broke, deep, k };
  }

  // Two or three short sentences about one decision. `used(key)` tells whether a kind
  // of remark was made a moment ago, so that a walk through a game does not repeat itself.
  const explain = (e, name) => sentences(e, name).join(' ');
  function sentences(e, name, used = () => false, note = () => {}) {
    const r = e.rec, p = e.p, a = r.a, V = voice(p, name), out = [];
    if (!a) return [r.fail ? 'This one could not be judged.' : 'Still looking at this one.'];
    const right = e.err < LIMITS.good, gone = e.err.toFixed(2);
    if (e.kind === 'nodouble') return [`${V.I} ${V.v('were', 'was')} ${pc(a.cw)} to win, and that is the moment to double.`, `Rolling on without it cost ${gone}: the game should have counted twice as much from here.`];
    if (e.kind === 'double') {
      out.push(`${V.I} ${V.v('were', 'was')} ${pc(a.w)} to win, ${pc(a.g)} with a gammon.`);
      if (right) out.push(a.take ? `Well ahead, but not so far that ${V.they} should drop.` : `Strong enough to end it: ${V.they} should drop.`);
      else if (a.nd > a.dp) out.push('Playing on for the gammon was worth more than the one point a dropped double brings.');
      else out.push('The lead is not big enough to hand over the cube. Better to roll on and double later.');
      return out;
    }
    if (e.kind === 'take' || e.kind === 'drop') {
      out.push(`${V.I} had about ${pc(a.w)} left.`);
      out.push(e.kind === 'take' ? (right ? 'That is enough: playing on loses less than giving up the point.' : 'That is not enough: giving up one point loses less.') : right ? 'Playing on would have lost more than the one point.' : 'That was worth playing on: about one win in four is usually enough.');
      return out;
    }
    if (!r.steps.length) {
      const b = unpack(r.b), k = held(b, 1 - p).filter((i) => i < 6).length;
      if (!b[p * 25 + R.BAR]) return ['Nothing to play: every landing spot is blocked.'];
      if (used('stuck')) { note('stuck'); return ['Still on the bar.', `${36 - k * k} of 36 rolls would have come in.`]; }
      note('stuck');
      return [`${V.I} ${V.v('are', 'is')} on the bar and ${num(k)} of the six points ${k === 1 ? 'is' : 'are'} closed.`, `${36 - k * k} of 36 rolls come in, and this is not one of them.`];
    }
    const b = unpack(r.b), L = look(unpack(r.e), p), did = deeds(b, p, r.steps, L, V), best = a.top[0], move = R.notation(best.s), race = R.isRace(b);
    const say = (d) => { const two = d.slice(0, 2).sort((x, y) => (x.i !== undefined) - (y.i !== undefined)); return list(two.map((x) => x.t)) + (two.length === 1 && two[0].x ? two[0].x : ''); }; // the point made comes last, next to its reason
    const reason = (d) => { const m = d.slice(0, 2).find((x) => x.i !== undefined); if (!m || used('why' + why(m.i, V), true)) return ''; note('why' + why(m.i, V)); return `, ${why(m.i, V)}`; };
    const pick = (F, n) => { for (const f of F.map(([k, w, t]) => [k, w - (used(k) ? 4 : 0), t]).sort((x, y) => y[1] - x[1]).slice(0, n)) if (f[1] > 0) { note(f[0]); out.push(f[2]); } };
    if (a.forced) {
      out.push(used('only') ? 'Nothing to choose here.' : 'The only legal move.'); note('only');
      pick(facts(e, b, L, [], V).filter((f) => f[1] >= 2.5), 1);
      return out;
    }
    if (right) {
      const gap = a.top[1] ? best.q - a.top[1].q : 0;
      if (did.length) out.push(`${cap(say(did))}${reason(did)}.`);
      if (e.cls === 'brilliant') out.push(`It leaves ${L.shots} of 36 rolls that hit, and it is still clearly the best move: the next best, ${R.notation(a.top[1].s)}, costs ${gap.toFixed(2)}.`);
      else if (e.cls === 'great') { out.push(`Nothing else came close: the next best, ${R.notation(a.top[1].s)}, costs ${gap.toFixed(2)}.`); pick(facts(e, b, L, did, V).filter((f) => f[0] !== 'next'), 1); } else {
        if (e.cls === 'excellent' || e.cls === 'good') out.push(`${move} was a touch better.`);
        else if (e.cls === 'book' && !did.length) out.push('A standard opening play.');
        pick(facts(e, b, L, did, V), did.length ? 1 : 2);
      }
      return out.length ? out : [race ? 'Nothing wasted in the race.' : 'The best way to play this roll.'];
    }
    const { T, broke, deep } = compare(e), extra = deeds(b, p, best.s, T, V).filter((d) => !did.some((m) => m.k === d.k)), lead = extra.length > 0;
    if (lead) out.push(`${move} ${say(extra)}${reason(extra)}.`);
    const it = lead ? V.v('Yours', 'The move played') : 'This', F = [], alone = lead ? '' : ` after ${move}`;
    if (race) {
      if (T.off > L.off && !lead) F.push([6, `${it} takes ${num(L.off - R.offCount(b, p))} off, ${move} takes ${num(T.off - R.offCount(b, p))}.`]);
      if (L.away > T.away) F.push([5, `${it} leaves ${some(L.away)} outside home, against ${num(T.away)}${alone}.`]);
      const gaps = (x) => [1, 2, 3, 4, 5].filter((i) => !mine(x, p, i) && R.back(x, p) > i).length, g = gaps(unpack(r.e)), h = gaps(after(b, p, best.s));
      if (g > h) F.push([4, `${it} leaves ${plural(g, 'empty point')} at home, against ${h}${alone}. Empty points waste pips when taking off.`]);
      if (L.stack > T.stack) F.push([3, `${it} stacks ${L.stack} checkers on one point; ${move} spreads them, so fewer rolls are wasted.`]);
    } else {
      if (L.shots - T.shots >= 4) F.push([6, `${it} leaves ${L.shots} of 36 rolls that hit, against ${T.shots}${alone}.`]);
      if (broke.length) F.push([5, `${it} gives up ${point(broke[0], V)}.`]);
      if (T.wall >= 4 && T.wall > L.wall && !extra.some((d) => d.k.startsWith('wall'))) F.push([4.6, `The wall stays ${num(T.wall)} points long; this cuts it to ${num(L.wall)}.`]);
      if (deep >= 0) F.push([4.4, `${it} puts a checker deep on ${point(deep, V)}, where it does no more work.`]);
      if (T.off > L.off) F.push([3.8, `${it} takes ${L.off > R.offCount(b, p) ? `only ${num(L.off - R.offCount(b, p))}` : 'none'} off${alone ? `, ${move} takes ${num(T.off - R.offCount(b, p))}` : ''}.`]);
      if (T.shots - L.shots >= 5) F.push([4, `${it} is safer, with ${plural(L.shots, 'roll')} that hit against ${T.shots}, but ${lead ? 'the risk is worth taking' : `${move} is worth the risk`} here.`]);
      if (L.stack >= 6 && L.stack > T.stack) F.push([3, `${it} piles ${L.stack} checkers on one point, where they do little.`]);
    }
    const g = best.g - gammon(a, r), it2 = lead ? 'It' : move;
    if (g >= 0.04 && counts(r, p)) F.push([3.5, `${it2} wins a gammon ${pc(best.g)} of the time, this ${pc(best.g - g)}.`]);
    const lost = a.lg !== undefined ? a.lg : (played(a, r) || {}).lg, risk = counts(r, 1 - p), saved = !risk || best.lg === undefined || lost === undefined ? 0 : lost - best.lg, mostly = 2 * (best.w - a.w) + Math.max(0, g) < e.err / 2; // little of the cost is in games won: it is in gammons lost
    if (saved >= 0.04) F.push([mostly ? 7 : 3.4, `${it2} loses a gammon ${pc(best.lg)} of the time, this ${pc(lost)}.`]);
    else if (risk && mostly && saved === 0 && e.err >= LIMITS.good && best.lg === undefined) F.push([6.5, `${it2} loses fewer gammons, and that is where most of the difference is.`]);
    if (Math.round(best.w * 100) > Math.round(a.w * 100)) F.push([2, `${it2} wins ${pc(best.w)} of the time, this ${pc(a.w)}.`]);
    if (!race && (!F.length || F[0][0] < 3)) { // nothing plain to point at: see which play leaves more to work with
      const n = builds(unpack(r.e), p), m = builds(after(b, p, best.s), p);
      if (m - n >= 5) F.push([3.2, `${it2} leaves ${m} of 36 rolls that make a new point next turn, this ${n}.`]);
    }
    F.sort((x, y) => y[0] - x[0]);
    F.slice(0, lead ? 1 : 2).forEach((f, k) => out.push(k && f[1].startsWith(`${it} `) ? `It also ${f[1].slice(it.length + 1)}` : k && f[1].startsWith(`${move} `) && out[out.length - 1].startsWith(`${move} `) ? `It also ${f[1].slice(move.length + 1)}` : f[1]));
    if (!out.length) out.push(`${move} is worth ${gone} points more${best.w < a.w && risk ? ', mostly by losing fewer gammons' : ''}.`);
    return out;
  }
  // Whether a gammon would bring side `q` anything: not if a plain win already ends the match, nor in unlimited play before the cube is turned.
  const counts = (r, q) => { const c = r.c; return !c || !c.away || (c.length ? c.away[q] > c.cube : !(c.jacoby && c.owner < 0 && c.cube === 1)); };
  function played(a, r) { const x = unpack(r.e); return a.top.find((q) => same(after(unpack(r.b), r.p, q.s), x)); } // the move played, if it is among the best few
  function gammon(a, r) { if (a.g !== undefined) return a.g; const t = played(a, r); return t ? t.g : 1; }

  // The comments of one game, each a list of sentences, the most telling first. Each is made when it is asked for and then kept, and
  // knows what the few before it said.
  function narrator(rep, name) {
    const text = [], said = [], reasons = new Map();
    return (i) => {
      const e = rep.events[i];
      if (text[i] === undefined || !e.rec.a) {
        const now = said[i] = new Set();
        text[i] = sentences(e, name, (k, ever) => (ever ? reasons.has(k) && reasons.get(k) !== i : [1, 2, 3, 4].some((d) => said[i - d] && said[i - d].has(k))), (k) => { now.add(k); if (k.startsWith('why') && !reasons.has(k)) reasons.set(k, i); });
        if (e.shut) text[i].unshift(`${name(1 - e.p)} ${name(1 - e.p) === 'You' ? 'were' : 'was'} shut out: no roll could be played.`);
      }
      return text[i];
    };
  }

  // What a loss means: this many such choices cost one whole game, a win turned into a
  // loss. (Winning instead of losing is worth 2 points, +1 rather than -1.)
  const perGame = (err) => Math.max(1, Math.round(2 / err));

  const SAME = 0.005; // two choices that read the same in hundredths are equally good, so the one chosen was right
  // The options of a cube decision, best first, in points for whoever decides.
  function choices(e) {
    const a = e.rec.a, d = e.kind === 'double' ? a : e.of && e.of.a;
    let o = [];
    if (e.kind === 'nodouble') o = [{ t: 'Double', d: e.err, best: true }, { t: 'Roll on', d: 0, played: true }];
    else if (!d) return [];
    else if (e.kind === 'double') o = [{ t: 'Double', q: Math.min(d.dt, d.dp), take: d.take, played: true }, { t: 'Roll on', q: d.nd }];
    else o = [{ t: 'Take', q: -d.dt, played: e.kind === 'take' }, { t: 'Drop', q: -d.dp, played: e.kind === 'drop' }];
    if (e.kind !== 'nodouble') { o.sort((x, y) => (Math.abs(x.q - y.q) < SAME ? !!y.played - !!x.played : y.q - x.q)); o[0].best = true; o.forEach((x) => { x.d = x.q - o[0].q; }); }
    return o;
  }

  // What to call a cube decision.
  const verdictOn = (e) => { const ok = e.err < LIMITS.good, a = e.rec.a; if (ok && e.err >= SAME) return 'A close call'; return e.kind === 'nodouble' ? 'Missed double' : e.kind === 'double' ? (ok ? 'Right to double' : a && a.nd > a.dp ? 'Too good to double' : 'Too early') : e.kind === 'take' ? (ok ? 'Right to take' : 'Better to drop') : ok ? 'Right to drop' : 'Better to take'; };

  // A hint for a second try: first what to look for, then which checker.
  function nudge(e, level) {
    const r = e.rec, p = e.p, { b, L, T, k, broke } = compare(e), V = voice(p, () => 'You'), best = r.a.top[0].s, did = deeds(b, p, r.steps, L, V), d = deeds(b, p, best, T, V).find((x) => !did.some((m) => m.k === x.k));
    if (level > 1) { const from = [...new Set(best.map((s) => s.from))].filter((f) => !best.some((s) => s.to === f)); return `Start with ${list(from.slice(0, 3).map((f) => (f === R.BAR ? 'the checker on the bar' : `the ${f + 1} point`)))}.`; }
    if (k === 'hit') return 'There is something to hit.';
    if (k === 'loose') return 'There is a safer way, with fewer rolls that hit you.';
    if (k === 'broke') return `Keep ${point(broke[0], V)}.`;
    if (k === 'timid') return 'The safest play is not the best one here. Be bolder.';
    if (k === 'bearoff') return T.off > L.off ? 'You can take more off.' : 'Think about which points will be empty afterwards.';
    if (k === 'race') return 'Bring the far checkers home without wasting pips.';
    if (d && d.i !== undefined) return 'There is a point to make.';
    if (d && d.k.startsWith('run')) return 'One of your back checkers can get away.';
    if (d && d.k === 'up') return 'Look at your back checkers.';
    return k === 'deep' ? 'Keep your checkers where they still do some work.' : 'Look for a play with more good rolls to follow.';
  }

  // ---- what to work on
  const THEMES = {
    hit: ['Hits passed up', (V, n) => `${n} hitting was best and ${V.v('you', 'they')} played something else.`],
    loose: ['Too many shots', (V, n) => `${n} ${V.v('you', 'they')} left at least four more rolls that hit than the best play did.`],
    timid: ['Too careful', (V, n) => `${n} the best play took a risk and ${V.v('you', 'they')} played it safe.`],
    broke: ['Points given up', (V, n) => `${n} ${V.v('you', 'they')} broke a point that was worth keeping.`],
    point: ['Points not made', (V, n) => `${n} a strong point could be made and was not.`],
    deep: ['Checkers buried', (V, n) => `${n} ${V.v('you', 'they')} put a checker deep at home, where it does no more work.`],
    back: ['Back checkers left behind', (V, n) => `${n} it was time to move a back checker and ${V.v('you', 'they')} did not.`],
    race: ['The race', (V, n) => `${n} ${V.v('you', 'they')} wasted pips bringing checkers home.`],
    bearoff: ['Taking off', (V, n) => `${n} there was a better way to take checkers off.`],
    early: ['Doubles that were not right', (V, n) => `${n} ${V.v('you', 'they')} doubled when rolling on was worth more.`],
    late: ['Doubles missed', (V, n) => `${n} ${V.v('you', 'they')} rolled on when it was time to double.`],
    take: ['Takes that should be drops', (V, n) => `${n} ${V.v('you', 'they')} played on in a game that was better given up.`],
    drop: ['Drops that should be takes', (V, n) => `${n} ${V.v('you', 'they')} gave up a game that was worth playing on.`],
  };
  const times = (n) => (n === 1 ? 'Once' : n === 2 ? 'Twice' : `${cap(num(n))} times`);
  // The one or two habits that cost player p the most, if they cost enough to matter.
  function lessons(rep, p, name) {
    const V = voice(p, name), by = {}, all = rep.events.filter((e) => e.p === p && counted(e)), loss = all.reduce((t, e) => t + e.err, 0);
    for (const e of all) {
      if (e.err < LIMITS.good) continue;
      const k = e.kind === 'move' ? compare(e).k : { double: 'early', nodouble: 'late' }[e.kind] || e.kind, t = by[k] = by[k] || { k, n: 0, cost: 0, worst: e };
      t.n++; t.cost += e.err; if (e.err > t.worst.err) t.worst = e;
    }
    return { loss, n: all.filter((e) => e.err >= LIMITS.good).length, worst: all.reduce((w, e) => (!w || e.err > w.err ? e : w), null), list: Object.values(by).filter((t) => THEMES[t.k] && t.cost >= 0.05 && t.cost >= loss * 0.2).sort((x, y) => y.cost - x.cost).slice(0, 2).map((t) => ({ k: t.k, n: t.n, cost: t.cost, i: t.worst.i, title: THEMES[t.k][0], text: THEMES[t.k][1](V, times(t.n)) })) };
  }

  // ---- how the game went
  // The headline: who won, and what decided it.
  function verdict(s, rep, name) {
    const w = s.result.winner, W = name(w), L = name(1 - w), lost = L === 'You', won = W === 'You', sign = w === rep.me ? 1 : -1;
    const u = Math.max(1, s.result.cube || 1), D = (rep.dice * sign) / u, P = (rep.play * sign) / u, known = rep.you.acc !== null || rep.them.acc !== null;
    if (!known) return won ? `You beat ${L}` : lost ? `${W} won this one` : `${W} beat ${L}`;
    if (P >= 0.15 && D <= -0.15) return `${W} beat ${lost ? 'you' : L} against the dice`;
    if (P >= 0.15 && P > D) return `${W} outplayed ${lost ? 'you' : L}`;
    if (P <= -0.15 && D > 0) return won ? 'The dice won this one for you' : lost ? 'You lost, with the better moves' : `The dice won this one for ${W}`;
    if (P >= 0.15) return `${W} won on moves and dice`;
    if (D >= 0.5) return `${W} won, with help from the dice`;
    return won ? `You beat ${L}` : lost ? `${W} came out ahead` : `${W} beat ${L}`;
  }
  // How it ended and what it was worth.
  function ending(s, name) {
    const r = s.result, L = name(1 - r.winner), you = L === 'You', W = name(r.winner), pts = plural(r.points, 'point'), a = s.score ? s.score[r.winner] : 0, b = s.score ? s.score[1 - r.winner] : 0, at = s.length && s.score ? `${Math.max(a, b)}–${Math.min(a, b)}` : '';
    const lead = a > b ? ` ${at} to ${W === 'You' ? 'you' : you ? 'them' : W}` : a < b ? ` ${L} ${you ? 'lead' : 'leads'} ${at}` : ` ${at}`;
    const how = s.length === 1 ? (r.how === 'resign' ? `${L} resigned.` : r.kind > 1 ? `It ended with a ${r.kind === 2 ? 'gammon' : 'backgammon'}.` : 'One game, to one point.') : r.how === 'drop' ? `${L} dropped the double: ${pts}.` : r.how === 'resign' ? `${L} resigned: ${pts}.` : `${cap(pts)}${r.kind === 2 ? ', with a gammon' : r.kind === 3 ? ', with a backgammon' : ''}.`;
    return `${how}${!at ? '' : r.matchOver ? ` ${W} ${W === 'You' ? 'win' : 'wins'} the match ${at}.` : `${lead} in a match to ${s.length}.`}`;
  }
  // How much the side that gave up still had, if it was worth telling: null or a chance.
  function left(s, rep) { const e = s.result.how === 'resign' && [...rep.events].reverse().find((x) => x.w !== null), w = e ? (s.result.winner === rep.me ? 1 - e.w : e.w) : 0; return w >= 0.1 ? w : null; }
  // One honest sentence on dice and moves, from the winner's side.
  function shares(s, rep, name) {
    const w = s.result.winner, sign = w === rep.me ? 1 : -1, D = rep.dice * sign, P = rep.play * sign, W = name(w), L = name(1 - w), to = W === 'You' ? 'you' : W, n = (x) => Math.abs(x).toFixed(1), five = (x) => Math.round(x * 20) * 5;
    if (Math.abs(D) < 0.05 && Math.abs(P) < 0.05) return 'Too little happened for either the dice or the moves to matter.';
    if (D >= 0.05 && P >= 0.05) return `About ${five(D / (D + P))}% of this win came from the dice, the rest from better moves.`;
    if (D >= 0.05) return P > -0.05 ? `The moves were about level. The dice made the difference.` : `The dice were worth ${n(D)} points to ${to}. ${L === 'You' ? 'Your' : poss(L)} moves were better, and won ${n(P)} of that back.`;
    if (P >= 0.05) return D > -0.05 ? 'The dice were about level. The moves made the difference.' : `Better moves were worth ${n(P)} points to ${to}, while the dice took ${n(D)} away.`;
    return `Neither the dice nor the moves were on ${W === 'You' ? 'your' : `${poss(W)}`} side: the game was given up early.`;
  }

  const api = { CLASSES, LIMITS, counts, events, report, accuracy, worth, explain, narrator, compare, lessons, nudge, choices, verdictOn, perGame, verdict, ending, shares, left, shots, covers, look, byLoss, like };
  if (node) module.exports = api;
  else (root.BG = root.BG || {}).Review = api;
})(typeof self !== 'undefined' ? self : globalThis);
