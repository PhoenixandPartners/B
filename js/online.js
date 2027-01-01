// Playing and following one friend. No screens here: the rules of an online match, the dice
// that two people throw together, what is shared, and how both copies are kept in step.
// Runs in node too (test/online.test.js).
//
// WHO WRITES WHAT
// Each player writes only below players/<own id>/ and reads below players/<friend's id>/.
//   players/<id>                 the profile: rating, trophies, results, last seen
//   players/<id>/games/<gid>     one finished game
//   players/<id>/matches/<mid>   this player's own side of an online match
// A side of a match is a list of actions that only ever grows. Both clients merge the two
// lists with the same code (Replay) and so always hold the same match. Nothing is taken on
// trust: every action goes through the rules, and the first one that does not fit stops the
// match. The seed of a player's dice is kept in data/users/<id>/online, which only they can read
// (or, for a guest whom the platform gives no id, in their browser alone).
//
// ACTIONS, one short string each
//   o  my link for the opening roll      r  I roll (with my link)      a  my link for your roll
//   m  my move: m, then for each checker the point it leaves (a = 1 point ... x = 24, y = bar)
//      and the die it uses, as in mx6r5. A lone m: nothing could be moved.
//   d  double    t  take    x  drop      s  no roll is possible, and I do not double
//   g1 g2 g3  I offer to resign a single game, gammon, backgammon      y  accept      n  play on
//   q  I stop the match here. It counts only once nothing else is left to play.
// Merging: at any moment the position says who may do what, so the next action that fits is the
// next action, whichever list it is in. Two can fit at once only where their order does not
// matter (each side's link for one roll). Shut-out turns pass by themselves.
//
// DICE. Neither side can choose or foresee a roll.
//   1. Each side draws a random seed S and works out a chain c0 ... cN, where cN = S and each
//      c(k-1) = SHA-256(ck). It publishes c0 before anything else. That fixes its whole chain.
//   2. For every roll each side gives its next link: c1, then c2, and so on. Anyone can check
//      it, because its SHA-256 must be the link before. Later links cannot be worked out.
//   3. Roll n follows from both links: bytes of SHA-256(link of the inviter : link of the
//      invited : n), skipping bytes over 251; the first two left give the dice as byte % 6 + 1.
//      This is js/dice.js with the two links as the secret, and all 36 rolls are equally likely.
//   4. Order. Whoever gives the second link knows the roll a moment early. It can no longer be
//      changed, but it must not be known to someone who still has a choice to make. So:
//      - If the roller could double instead, they say r first. That is their decision, and only
//        then does the other client add a. This needs the other page to be open.
//      - If there is nothing to decide (no cube, Crawford, the cube is the other side's) the
//        other client gives a ahead of time, with the end of its own move, and the roller can
//        take the whole turn while the other person is away. Only if that turn shuts the other
//        side out is their page needed again: the same player rolls twice in a row, and two links
//        ahead would show the second roll before the first was played.
//   5. The opening roll uses one pair of links, given by both as soon as they can. A tie is
//      thrown again from the same pair, as n-1, n-2 and so on. Every new game begins the same way.
//   6. A link that was given ahead for a roll that never came (the game was given up first) is
//      simply spent. Each side's links are counted separately, so nothing gets out of step.
//   7. A chain has 4096 links, more than any match needs. Unlimited play stops between games
//      when fewer than 600 are left.
//   Someone can still walk away instead of giving a link. No protocol between two people can
//   stop that, but it wins nothing: the match simply stays unfinished.
(function (root) {
  const node = typeof module !== 'undefined' && module.exports;
  const R = node ? require('./rules.js') : root.BG.Rules;
  const D = node ? require('./dice.js') : root.BG.Dice;
  const { Match } = node ? require('./match.js') : root.BG;

  const CHAIN = 4096, SPARE = 600, LENGTHS = [0, 1, 3, 5, 7, 11];
  const ACT = /^(?:[oradtxsqyn]|g[123]|m(?:[a-y][1-6]){0,4})$/, LINKED = /^[ora]$/, HEX = /^[0-9a-f]{64}$/;
  const hash = (hex) => D.hex(D.sha256(hex));

  // ---------------------------------------------------------------- dice
  // c[0] is published first; c[k] is the link for the k-th roll; the last one is the seed.
  function chain(seed, n = CHAIN) { const c = [seed]; for (let i = 0; i < n; i++) c.push(hash(c[i])); return c.reverse(); }
  // `links` are known to be good. Returns those up to number `k`, of which `link` is the last, or null if it does not lead back.
  function follow(links, k, link) {
    const have = links.length - 1, out = [];
    let x = link;
    for (let i = k; i > have; i--) { out[i - have - 1] = x; x = hash(x); }
    return x === links[have] ? out : null;
  }
  const pair = (a, b, n, again = 0) => D.roll(`${a}:${b}`, again ? `${n}-${again}` : n);

  // ---------------------------------------------------------------- the match, from both lists
  const write = (steps) => 'm' + steps.map((s) => String.fromCharCode(97 + s.from) + s.die).join('');
  // Play one checker by the die it uses. False if the rules do not allow it.
  function hop(m, from, die) {
    const s = m.s, x = m.legal().find((q) => q.from === from && q.die === die);
    if (!x) return false;
    const b = R.clone(m.board), g = s.steps.length ? s.steps[s.steps.length - 1].g + 1 : 0;
    R.applyTo(b, s.turn, x.from, x.to);
    s.steps.push({ ...x, g, was: s.left.slice() });
    s.left = R.without(s.left, die);
    m.setBoard(b);
    return true;
  }
  function hops(m, act) { // a whole turn; on failure the position is as it was
    while (m.undo());
    for (let i = 1; i < act.length; i += 2) if (!hop(m, act.charCodeAt(i) - 97, +act[i + 1])) { while (m.undo()); return false; }
    if (m.canFinishTurn()) return true;
    while (m.undo());
    return false;
  }
  function endTurn(m) {
    const s = m.s, passed = s.passed;
    m.endTurn();
    const rec = s.log[s.log.length - 1];
    if (passed) { rec.nc = 1; s.passed = false; } // they could have doubled and did not: the review looks at that too
    return rec;
  }

  // o: {length, cube, you, acts: [list, list], links: [list, list], chain}. Player 0 is the inviter.
  // The lists may grow while this exists. step() plays the next thing that happened and says what it was.
  class Replay {
    constructor(o) {
      Object.assign(this, { acts: o.acts, links: o.links, cap: o.chain || CHAIN, at: [0, 0], used: [0, 0], given: [null, null], n: 0, count: 0, offer: null, refused: -1, ended: null, fault: null });
      const m = this.m = new Match({ mode: 'friend', level: 'friend', length: o.length, cubeOn: o.cube, you: o.you || 0, secret: '' });
      m.s.print = '';
      m.nextRoll = () => pair(this.pair[0], this.pair[1], this.n, this.again++);
    }
    get s() { return this.m.s; }
    get over() { return this.s.phase === 'over' && this.s.result.matchOver; }
    get done() { return this.over || !!this.ended || !!this.fault; }

    step() {
      if (this.done) return null;
      const e = this.next();
      if (e) this.count++;
      return e;
    }
    next() {
      const m = this.m, s = m.s;
      if (s.phase === 'over') { m.newGame(''); s.print = ''; this.given = [null, null]; this.offer = null; this.refused = -1; return { k: 'game', n: s.gameNo }; }
      if (this.dry()) { this.ended = { by: -1 }; return { k: 'end', p: -1 }; }
      if (!this.offer && m.stuck() && !this.choice()) return this.skip();
      for (const p of [0, 1]) {
        const a = this.acts[p][this.at[p]];
        if (a === undefined || !this.can(p, a)) continue;
        this.at[p]++;
        return this.apply(p, a);
      }
      for (const p of [0, 1]) if (this.acts[p][this.at[p]] === 'q') { this.at[p]++; this.ended = { by: p }; return { k: 'end', p }; }
      return null;
    }
    dry() { const s = this.s, most = Math.max(...this.used); return most >= this.cap - 1 && (s.phase === 'opening' || s.phase === 'roll') || (s.phase === 'opening' && !s.length && most > this.cap - SPARE); }
    // Shut out, but with enough checkers off that the cube is worth a thought (js/play.js asks the same).
    choice() { return this.m.canDouble() && R.offCount(this.m.board, this.s.turn) >= 8; }
    skip() { const p = this.s.turn; this.m.skip(); this.refused = -1; return { k: 'skip', p }; }

    // Is this kind of action player p's to take now? (Whether a move is legal shows when it is played.)
    can(p, a) {
      const s = this.s, k = a[0], g = this.given, t = s.turn;
      if (this.done) return false;
      if (this.offer) return p !== this.offer.p && (k === 'y' || k === 'n');
      if (s.phase === 'opening') return k === 'o' && !g[p];
      if (s.phase === 'double') return p !== t && (k === 't' || k === 'x');
      if (k === 'g') return p === t && !g[p] && (s.phase === 'move' || !!g[1 - p] || this.m.canDouble()) && this.mayResign(p, +a[1]); // a link due ahead comes first, or it would be left over in the next game
      if (s.phase === 'move') return p === t && k === 'm';
      if (this.m.stuck()) return p === t && (k === 's' || (k === 'd' && this.m.canDouble()));
      if (p === t) return !g[p] && (k === 'r' || (k === 'd' && this.m.canDouble()));
      return k === 'a' && !g[p] && (!!g[t] || !this.m.canDouble());
    }
    apply(p, a) {
      const m = this.m, s = m.s, k = a[0], bad = (why) => { this.fault = { p, why }; return null; };
      if (LINKED.test(k)) {
        this.given[p] = this.links[p][++this.used[p]];
        if (!this.given[p]) return bad('link');
        if (!this.given[0] || !this.given[1]) return { k: 'link', p };
        this.pair = this.given; this.given = [null, null]; this.again = 0;
        if (s.phase === 'opening') { const tries = m.open(); this.n++; return { k: 'open', p: s.turn, tries }; }
        const could = m.canDouble();
        m.roll(); this.n++; s.passed = could;
        return { k: 'roll', p: s.turn, d: s.dice };
      }
      if (k === 'm') { if (!hops(m, a)) return bad('move'); const rec = endTurn(m); this.refused = -1; return { k: 'move', p, rec }; }
      if (k === 'd') { m.double(); return { k: 'double', p }; }
      if (k === 't') { m.take(); return { k: 'take', p }; }
      if (k === 'x') { m.drop(); return { k: 'drop', p }; }
      if (k === 's') return this.skip();
      if (k === 'g') { const kind = +a[1]; if (this.settled(p, kind)) return this.resign(p, kind); this.offer = { p, kind }; return { k: 'offer', p, kind }; }
      const o = this.offer; this.offer = null;
      if (k === 'y') return this.resign(o.p, o.kind);
      this.refused = o.p;
      return { k: 'refuse', p };
    }
    resign(p, kind) { this.m.resign(p, kind); return { k: 'resign', p, kind }; }
    // One offer a turn, and no more than can still be lost.
    mayResign(p, kind) { return this.refused !== p && (kind === 1 || !R.offCount(this.m.board, p)); }
    worth(p, kind) { const s = this.s, n = (s.length || !s.jacoby || s.cube > 1 ? kind : 1) * s.cube; return s.length ? Math.min(n, this.m.away(1 - p)) : n; }
    // Nothing worse could happen to p, so there is nothing to ask.
    settled(p, kind) { return this.worth(p, kind) >= this.worth(p, R.offCount(this.m.board, p) ? 1 : 3); }

    run() { const out = []; for (let e; (e = this.step());) out.push(e); return out; }
    // Links this player's client gives without asking anyone.
    owes(p) { return this.can(p, 'o') ? 'o' : this.can(p, 'a') ? 'a' : null; }
    // What the match is waiting for: {p, what}, p being -1 when it is both.
    waits() {
      const s = this.s, g = this.given, t = s.turn;
      if (this.done) return { p: -1, what: 'nothing' };
      if (this.offer) return { p: 1 - this.offer.p, what: 'offer' };
      if (s.phase === 'over') return { p: -1, what: 'game' };
      if (s.phase === 'opening') return { p: g[0] ? 1 : g[1] ? 0 : -1, what: 'open' };
      if (s.phase === 'double') return { p: 1 - t, what: 'double' };
      if (s.phase === 'roll') return g[t] ? { p: 1 - t, what: 'link' } : { p: t, what: 'roll' };
      return { p: t, what: 'move' };
    }
    unread() { return [0, 1].filter((p) => this.at[p] < this.acts[p].length); }
  }

  // ---------------------------------------------------------------- finished games, in short
  // Dice and moves only: the reader plays them through the rules again, so a record can be wrong
  // only by not being readable. Neither the secret nor the fingerprint is ever part of it.
  function packGame(s, more = {}) {
    const acts = [], score = [0, 0], old = (s.games || []).slice(0, -1);
    for (const g of old) score[g.winner] = s.length ? Math.min(s.length, score[g.winner] + g.points) : score[g.winner] + g.points;
    for (const r of s.log) {
      if (r.t === 'open') acts.push('o' + r.tries.flat().join(''));
      else if (r.t === 'move') acts.push('m' + r.d.join('') + write(r.steps).slice(1));
      else if (r.t === 'resign') acts.push(`g${r.p}${r.kind}`);
      else acts.push({ double: 'd', take: 't', drop: 'x', skip: 's' }[r.t]);
    }
    return { v: 1, at: s.result.at || 0, level: s.level || '', you: s.you || 0, dark: s.side === 'dark', length: s.length, cube: !!s.cubeOn, jacoby: !!s.jacoby, crawford: !!s.crawford, no: s.gameNo || 1, score, acts, ...more };
  }
  const int = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi;
  const NOTE = /^(?:o(?:[1-6]{2}){1,40}|m[1-6]{2}(?:[a-y][1-6]){0,4}|g[01][123]|[dtxs])$/;
  // The whole game again as js/match.js would have kept it, or null if it does not hold together.
  function unpackGame(d) {
    try {
      if (!d || d.v !== 1 || !int(d.length, 0, 25) || !int(d.you, 0, 1) || !int(d.at, 0, 1e14) || !int(d.no, 1, 9999) || typeof d.level !== 'string' || d.level.length > 20) return null;
      if (!Array.isArray(d.score) || d.score.length !== 2 || !d.score.every((x) => int(x, 0, d.length ? d.length - 1 : 1e6))) return null;
      if (!Array.isArray(d.acts) || d.acts.length > 2000 || !d.acts.every((a) => typeof a === 'string' && NOTE.test(a))) return null;
      const m = new Match({ mode: 'bots', length: d.length, cubeOn: d.cube === true, jacoby: d.jacoby === true, you: d.you, secret: '' }), s = m.s;
      let dice = [];
      m.nextRoll = () => { if (!dice.length) throw new Error('No dice left.'); return dice.shift(); };
      s.score = d.score.slice(); s.was = d.score.slice(); s.print = ''; s.gameNo = d.no; s.level = d.level; s.side = d.dark === true ? 'dark' : 'light';
      s.crawford = d.crawford === true && s.length > 1 && s.score.includes(s.length - 1); s.crawfordDone = true;
      for (const a of d.acts) {
        const k = a[0];
        if (k === 'o') { dice = a.slice(1).match(/../g).map((x) => [+x[0], +x[1]]); m.open(); if (dice.length) return null; } else if (k === 'm') {
          if (s.phase === 'roll') { const could = m.canDouble(); dice = [[+a[1], +a[2]]]; m.roll(); s.passed = could; }
          if (s.phase !== 'move' || s.dice.slice().sort().join() !== [+a[1], +a[2]].sort().join() || !hops(m, 'm' + a.slice(3))) return null;
          endTurn(m);
        } else if (k === 'g') m.resign(+a[1], +a[2]);
        else ({ d: () => m.double(), t: () => m.take(), x: () => m.drop(), s: () => m.skip() })[k]();
      }
      if (s.phase !== 'over') return null;
      Object.assign(s.result, { at: d.at, saved: 1 });
      return s;
    } catch (_) { return null; }
  }

  // ---------------------------------------------------------------- reading what the other side wrote
  // Names and nicknames are somebody else's words: short, one line, nothing that means anything in a page.
  const clean = (t, max = 20) => (typeof t === 'string' ? Array.from(t.replace(/'/g, '’').replace(/[<>&"`\\]/g, '').replace(/[\p{C}\p{Z}]+/gu, ' ').trim()).slice(0, max).join('').trim() : '');
  const num = (x, lo, hi, or = 0) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : or);
  const time = (x) => num(x, 0, 1e14);
  function readSide(d) {
    if (!d || d.v !== 1 || typeof d.mid !== 'string' || !/^[\w-]{6,40}$/.test(d.mid) || typeof d.to !== 'string' || (d.role !== 0 && d.role !== 1)) return null;
    if (!LENGTHS.includes(d.length) || typeof d.cube !== 'boolean') return null;
    if (d.no === 1) return { mid: d.mid, to: d.to, role: d.role, no: 1, acts: [] };
    if (!Array.isArray(d.acts) || d.acts.length > 12000 || !d.acts.every((a) => typeof a === 'string' && ACT.test(a)) || !HEX.test(d.tip) || (d.link !== '' && !HEX.test(d.link))) return null;
    return { mid: d.mid, to: d.to, role: d.role, length: d.length, cube: d.cube, tip: d.tip, acts: d.acts.slice(), link: d.link, at: time(d.at), upd: time(d.upd) };
  }
  // The profile, as the Friend page shows it. `levels` and `trophies` are the keys this version knows.
  function profile(book, stats, nick, now, seen) {
    const g = stats.games, rated = g.filter((x) => x.acc !== undefined).slice(-20), n = rated.reduce((t, x) => t + x.n, 0), by = {}, cups = {};
    for (const x of book.cups || []) { const c = cups[x.e] = cups[x.e] || [0, 0]; c[1]++; if (x.place === 1 && !x.helped) c[0]++; } // won, and played
    for (const x of g) { const b = by[x.lvl] = by[x.lvl] || [0, 0]; b[x.won ? 0 : 1]++; }
    return {
      v: 1, at: now, seen, nick: clean(nick), rating: Math.round(book.rating), rated: book.rated, curve: book.history.slice(-30).map(Math.round),
      games: Math.max(g.length, book.games), wins: Math.max(g.filter((x) => x.won).length, book.wins), medals: { ...book.bots }, got: { ...book.got }, by, cups,
      acc: n ? +(rated.reduce((t, x) => t + x.acc * x.n, 0) / n).toFixed(1) : null, accs: rated.map((x) => x.acc),
    };
  }
  function readProfile(d, levels, trophies, events = []) {
    if (!d || d.v !== 1) return null;
    const some = (o, keys, f) => { const out = {}; if (o && typeof o === 'object') for (const k of keys) if (Object.hasOwn(o, k)) out[k] = f(o[k]); return out; };
    const two = (x) => (Array.isArray(x) ? [num(x[0], 0, 1e6), num(x[1], 0, 1e6)] : [0, 0]);
    const list = (a, n, lo, hi) => (Array.isArray(a) ? a.slice(-n).map((x) => num(x, lo, hi)) : []);
    return {
      at: time(d.at), seen: time(d.seen), nick: clean(d.nick), rating: num(d.rating, 0, 9999, 1500), rated: num(d.rated, 0, 1e6), curve: list(d.curve, 30, 0, 9999), games: num(d.games, 0, 1e6), wins: num(d.wins, 0, 1e6),
      medals: some(d.medals, levels, (x) => num(Math.floor(num(x, 0, 3)), 0, 3)), got: some(d.got, trophies, (x) => num(x, 0, 3)), by: some(d.by, levels, two), cups: some(d.cups, events, two),
      acc: typeof d.acc === 'number' ? num(d.acc, 0, 100) : null, accs: list(d.accs, 20, 0, 100),
    };
  }
  // Results of online games: [{id, at, won, pts, kind, how, len, over}]
  function headToHead(list) {
    const t = { games: [0, 0], matches: [0, 0], points: [0, 0] };
    for (const x of list) { const k = x.won ? 0 : 1; t.games[k]++; t.points[k] += x.pts; if (x.over && x.len > 1) t.matches[k]++; }
    return t;
  }

  // ---------------------------------------------------------------- keeping in step
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const inTime = (p, ms) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error('No answer.')), ms); })]).finally(() => clearTimeout(t)); };
  const refusal = (e) => !!e && e.code === 'invalid_argument';
  // A listener that an error has ended is started again, more and more patiently.
  function listen(ref, next, lost = () => {}) {
    let off = null, dead = false, timer = null, pause = 1000;
    const go = () => {
      if (dead) return;
      const mine = off = ref.onSnapshot((s) => { if (!dead) { pause = 1000; next(s); } }, (e) => { if (dead) return; lost(e); off = null; timer = setTimeout(go, pause); pause = Math.min(30000, pause * 2); });
      if (dead && mine) mine();
    };
    go();
    return () => { dead = true; clearTimeout(timer); if (off) off(); };
  }
  const old = (snap) => !!(snap.metadata && snap.metadata.fromCache);

  // Somebody invited from outside the owner's organisation may be allowed to save here and still be given
  // no id, and so no private place. They get a name of their own making, kept in this browser.
  const GUEST = /^guest-[0-9a-f]{24}$/, guest = () => `guest-${D.newSecret().slice(0, 24)}`;

  // What belongs to this player alone: the friend they chose, whether they share, the seed of the
  // match going on, results. In this browser and in data/users/<id>/online. The newer one counts;
  // results are united. A guest without an id has this browser only: a seed never goes to a shared place.
  class Private {
    // disk: {get() -> object or null, set(object)}
    constructor(db, me, disk) {
      this.me = me; this.disk = disk; if (db) this.attach(db);
      const d = disk.get(), mine = d && d.me === me ? d : {}; // somebody else may have used this browser
      this.d = { stamp: 0, on: false, friend: null, nick: '', cur: null, past: [], results: [], due: [], ...mine, me }; // due: finished games not shared yet, kept in this browser only
    }
    get alone() { return GUEST.test(this.me); }
    attach(db) { this.ref = this.alone ? null : db.doc(`data/users/${this.me}/online`); }
    async load() {
      if (this.alone) return this.ok = true;
      let snap;
      try { snap = await inTime(this.ref.get(), 20000); } catch (_) { return false; }
      if (old(snap)) return false;
      let far = null;
      try { far = snap.exists ? JSON.parse(snap.data().json) : null; } catch (_) { /* not ours to read: this browser's copy stands */ }
      this.ok = true;
      if (!far) { if (this.d.stamp) this.push().catch(() => {}); return true; }
      const a = this.d, local = a.cur, results = new Map([...(far.results || []), ...a.results].map((x) => [x.id, x]));
      const newer = (far.stamp || 0) > a.stamp;
      if (newer) { Object.assign(a, { stamp: far.stamp, on: !!far.on, friend: far.friend || null, nick: far.nick || '', cur: far.cur || null, past: far.past || [] }); if (local && a.cur && local.mid === a.cur.mid) { const { mine, theirs, link, draft, shown } = local; Object.assign(a.cur, { mine, theirs, link, draft, shown }); } }
      const more = results.size > (far.results || []).length;
      a.results = [...results.values()].sort((x, y) => x.at - y.at).slice(-400);
      this.keep();
      if (more || a.stamp > (far.stamp || 0)) this.push().catch(() => {});
      return true;
    }
    keep() { this.disk.set(this.d); }
    // Something worth keeping elsewhere has changed. Resolves when it is there.
    save(patch = {}) { Object.assign(this.d, patch); this.d.stamp = Math.max(Date.now(), this.d.stamp + 1); this.keep(); return this.push(); }
    async push() {
      if (this.alone) return undefined;
      if (this.pushing) { this.again = true; return this.pushing; }
      this.pushing = (async () => {
        do {
          this.again = false;
          const { cur, due, ...rest } = this.d, send = () => inTime(this.ref.set({ at: this.d.stamp, json: JSON.stringify({ ...rest, cur: cur && { ...cur, mine: undefined, theirs: undefined, draft: undefined, shown: undefined } }) }), 20000);
          await send().catch((e) => { if (refusal(e)) throw e; return sleep(400).then(send); });
        } while (this.again);
      })().finally(() => { this.pushing = null; });
      return this.pushing;
    }
  }

  const sideRef = (db, who, mid) => db.doc(`players/${who}/matches/${mid}`);

  // The online match with one friend: invitation, both lists, and everything that can go wrong on the way.
  class Room {
    // o: {db, me, friend, priv, changed(), finished(state, id), chain, retry}
    constructor(o) {
      Object.assign(this, { changed: () => {}, finished: () => {}, chain: CHAIN, retry: 1500 }, o);
      Object.assign(this, { inv: null, core: null, fault: null, synced: false, refused: false, trouble: false, writing: null, acked: 0, epoch: 0, notice: null, heard: 0, offs: {} });
    }
    get cur() { return this.priv.d.cur; }
    get you() { return this.cur ? this.cur.role : 0; }
    get status() {
      const c = this.cur;
      return !c || !this.core ? 'none' : c.left ? 'ended' : this.fault ? 'fault' : !c.accepted ? 'invited' : this.core.over ? 'over' : this.core.ended ? 'ended' : 'play';
    }
    get live() { const s = this.status; return s === 'invited' || s === 'play' || s === 'fault'; }
    // Mine to act on, in the match itself?
    get turn() { if (this.status !== 'play') return false; const w = this.core.waits(); return w.p === this.you && ['offer', 'double', 'roll', 'move'].includes(w.what); }

    async start() {
      this.on = true;
      if (this.cur && !(this.core && this.made === this.cur)) this.build(); // it may be on the screen already
      await this.sync();
    }
    stop() { this.on = false; for (const k of Object.keys(this.offs)) this.drop(k); clearTimeout(this.timer); }
    drop(k) { if (this.offs[k]) this.offs[k](); delete this.offs[k]; }
    // My own side as the server has it, before anything is added to it.
    async sync() {
      const c = this.cur;
      if (!this.on) return;
      if (c) {
        let snap = null;
        try { snap = await inTime(sideRef(this.db, this.me, c.mid).get(), 15000); } catch (_) { /* below */ }
        if (!this.on || this.cur !== c) return;
        if (!snap || old(snap)) { this.trouble = true; this.changed(); this.timer = setTimeout(() => this.sync(), this.retry * Math.min(6, this.tries = (this.tries || 0) + 1)); this.watch(); return; }
        this.trouble = false; this.tries = 0; this.adopt(snap);
      }
      this.synced = true;
      this.watch(); this.tick();
    }
    // Everything in memory from what is kept: the chain from the seed, the friend's links from their last one.
    build() {
      const c = this.made = this.cur, me = c.role, foe = 1 - me;
      if (!this.own || this.own[this.own.length - 1] !== c.seed) this.own = chain(c.seed, this.chain);
      c.mine = c.mine || []; c.theirs = c.theirs || [];
      this.acts = [null, null]; this.links = [null, null];
      this.acts[me] = c.mine; this.links[me] = this.own;
      this.acts[foe] = c.theirs; this.links[foe] = [c.tips[foe]];
      const k = c.theirs.filter((a) => LINKED.test(a)).length;
      if (k) { const more = follow(this.links[foe], k, c.link); if (more) this.links[foe].push(...more); else { c.theirs.length = 0; c.link = ''; } } // spoiled on disk: read again
      this.epoch++;
      this.remake();
    }
    replay() { const c = this.cur; return new Replay({ length: c.length, cube: c.cube, you: c.role, acts: this.acts, links: this.links, chain: this.chain }); }
    remake() { this.core = this.replay(); }

    watch() {
      const c = this.cur, st = this.status, busy = c && (st === 'invited' || st === 'play' || st === 'fault');
      if (busy) {
        if (this.at !== c.mid) { this.drop('theirs'); this.drop('mine'); this.at = c.mid; }
        if (!this.offs.theirs) this.offs.theirs = listen(sideRef(this.db, this.friend, c.mid), (s) => this.onTheirs(s), () => this.lost());
        if (!this.offs.mine) this.offs.mine = listen(sideRef(this.db, this.me, c.mid), (s) => { if (this.cur === c && s.exists && this.synced) { this.adopt(s); this.tick(); } });
      } else { this.drop('theirs'); this.drop('mine'); this.at = null; }
      if (st === 'play' || st === 'fault') { this.drop('inv'); this.inv = this.asked = null; } else if (!this.offs.inv) this.offs.inv = listen(this.db.collection(`players/${this.friend}/matches`).orderBy('at', 'desc').limit(1), (q) => this.onInvite(q), () => this.lost());
    }
    lost() { this.trouble = true; this.changed(); }

    // ---- invitations
    onInvite(q) {
      if (old(q) && !q.docs.length) return;
      const d = q.docs[0] && readSide(q.docs[0].data());
      this.asked = d && q.docs[0].id === d.mid ? d : null;
      this.consider();
    }
    consider() { // is what they wrote last an invitation I can still answer?
      const d = this.asked, c = this.cur, was = this.inv && this.inv.mid;
      const good = d && d.role === 0 && d.to === this.me && !d.acts.length && !d.no && !this.priv.d.past.includes(d.mid) && !(c && c.mid === d.mid);
      if (good && this.status === 'invited' && c.mid < d.mid) return; // both asked at once: the earlier invitation stays, and the other client takes its own back
      this.inv = good ? d : null;
      if (good && this.status === 'invited') this.leave();
      if ((this.inv && this.inv.mid) !== was) this.changed();
    }
    async invite({ length, cube }) {
      if (this.live || this.starting) throw new Error('There is a match already.');
      await this.close();
      const seed = D.newSecret(), own = chain(seed, this.chain), now = Date.now();
      const mid = `${now.toString(36)}-${D.newSecret().slice(0, 8)}`;
      await this.begin({ mid, role: 0, length, cube, seed, at: now, tips: [own[0], ''], accepted: false }, own);
    }
    async accept() {
      const v = this.inv;
      if (!v || this.status === 'play' || this.starting) return;
      await this.close();
      const seed = D.newSecret(), own = chain(seed, this.chain);
      await this.begin({ mid: v.mid, role: 1, length: v.length, cube: v.cube, seed, at: Date.now(), tips: [v.tip, own[0]], accepted: true }, own);
    }
    async begin(cur, own) {
      const before = this.priv.d.cur;
      this.starting = true;
      try { await this.priv.save({ cur: { ...cur, mine: [], theirs: [], link: '', shown: 0 } }); } catch (e) { this.priv.d.cur = before; this.priv.keep(); if (refusal(e)) this.refused = true; this.changed(); throw e; } finally { this.starting = false; } // the seed is safe before anything is promised with it
      this.own = own; this.fault = null; this.notice = null; this.inv = null; this.acked = -1; this.synced = true;
      this.build(); this.watch(); this.tick();
      if (this.status === 'invited') this.consider(); // theirs may have come in the meantime
    }
    async decline() {
      const v = this.inv;
      if (!v) return;
      this.inv = null;
      this.priv.save({ past: [...this.priv.d.past, v.mid].slice(-20) }).catch(() => {});
      this.changed();
      await this.put(sideRef(this.db, this.me, v.mid), { v: 1, mid: v.mid, to: this.friend, role: 1, length: v.length, cube: v.cube, no: 1, at: Date.now(), upd: Date.now() });
    }
    async put(ref, doc) {
      try { await inTime(ref.set(doc), 15000); } catch (e) { if (refusal(e)) this.refused = true; this.changed(); throw e; }
    }

    // ---- my actions
    // True if it was taken. What the screen shows is played from the same lists.
    act(a) {
      if (!this.synced || this.status !== 'play' || this.core.unread().length || !this.core.can(this.you, a)) return false;
      if (a[0] === 'm' && !this.fits(a)) return false;
      this.acts[this.you].push(a);
      this.tick();
      return true;
    }
    fits(a) { const m = this.core.m, ok = hops(m, a); while (m.undo()); return ok; }
    leave() { // take back an invitation, or stop the match
      const c = this.cur;
      if (!c || this.status === 'over' || this.status === 'ended') return;
      if (!this.acts[this.you].includes('q')) this.acts[this.you].push('q');
      if (this.fault || !c.accepted) c.left = 1; // there is nothing left to wait for
      this.tick();
    }
    // Done with a finished match: make room for the next. Waits until my last word is out.
    async close() {
      const c = this.cur;
      if (!c) return;
      if (this.live) throw new Error('The match is still going on.');
      await this.flush();
      if (this.acked < c.mine.length && !this.refused) throw new Error('Not sent yet.');
      if (this.cur !== c) return;
      this.priv.save({ cur: null, past: [...this.priv.d.past, c.mid].slice(-20) }).catch(() => {});
      this.core = null; this.fault = null; this.acked = 0; this.epoch++;
      this.watch(); this.changed(); this.prune();
    }
    async prune() { // my sides of matches long over
      try { const q = await this.db.collection(`players/${this.me}/matches`).orderBy('at', 'desc').get(); if (!old(q)) for (const d of q.docs.slice(5)) await sideRef(this.db, this.me, d.id).delete(); } catch (_) { /* another time */ }
    }

    // ---- what arrives
    onTheirs(snap, sure = false) {
      const c = this.cur, foe = 1 - this.you;
      if (!c || this.fault || this.at !== c.mid) return;
      if (!old(snap)) this.trouble = false;
      if (!snap.exists) { if (!old(snap) && c.accepted && c.theirs.length) this.doubt('gone', sure); return; }
      const d = readSide(snap.data());
      if (!d || d.mid !== c.mid || d.to !== this.me || d.role !== foe) return this.doubt('broken', sure);
      if (!c.accepted) {
        if (d.no) { this.notice = { k: 'declined' }; this.priv.save({ cur: null, past: [...this.priv.d.past, c.mid].slice(-20) }).catch(() => {}); this.core = null; this.epoch++; this.watch(); return this.changed(); }
        if (d.length !== c.length || d.cube !== c.cube) return this.doubt('terms', sure);
        if (d.tip === c.tips[this.you]) return this.doubt('link', sure);
        c.tips[foe] = d.tip; c.accepted = true;
        this.links[foe][0] = d.tip;
        this.priv.save().catch(() => {});
        this.watch();
      }
      if (d.no || d.length !== c.length || d.cube !== c.cube || d.tip !== c.tips[foe]) return this.doubt('terms', sure);
      const have = this.acts[foe], n = Math.min(have.length, d.acts.length);
      for (let i = 0; i < n; i++) if (have[i] !== d.acts[i]) return this.doubt('rewrite', sure);
      if (d.acts.length < have.length) return this.changed(); // an older copy: what is known stands
      const k = d.acts.filter((a) => LINKED.test(a)).length, L = this.links[foe];
      const more = k >= this.chain ? null : k ? follow(L, k, d.link) : [];
      if (!more) return this.doubt('link', sure);
      if (!old(snap)) this.heard = Math.max(this.heard, d.upd);
      if (d.acts.length === have.length) return this.changed();
      L.push(...more); have.push(...d.acts.slice(have.length)); c.link = d.link || c.link;
      this.tick();
    }
    // Before calling something wrong, read it again from the server. Listeners may be behind, each in its own way.
    doubt(why, sure) {
      if (sure) return this.stopFor(why);
      if (this.checking) return undefined;
      this.checking = (async () => {
        const c = this.cur, go = () => this.on && this.cur === c && !this.fault;
        for (let pause = 300; go(); pause = Math.min(8000, pause * 2)) {
          try {
            const mine = await inTime(sideRef(this.db, this.me, c.mid).get(), 12000), theirs = await inTime(sideRef(this.db, this.friend, c.mid).get(), 12000);
            if (!go()) return;
            if (!old(mine) && !old(theirs)) {
              if (mine.exists) this.adopt(mine);
              this.strict = true;
              try { this.onTheirs(theirs, true); if (go()) this.tick(); } finally { this.strict = false; }
              return;
            }
          } catch (_) { /* no connection: keep asking */ }
          await sleep(pause);
        }
      })().finally(() => { this.checking = null; });
      return undefined;
    }
    stopFor(why) { if (this.fault) return; this.fault = { why }; this.changed(); }
    // My side as it is on the server. Another device of mine may have added to it.
    adopt(snap) {
      const c = this.cur, d = snap.exists ? readSide(snap.data()) : null, mine = this.acts && this.acts[this.you];
      if (!d || d.mid !== c.mid || !mine) { if (!snap.exists && !old(snap)) this.acked = -1; return; }
      const n = Math.min(d.acts.length, mine.length);
      let same = true;
      for (let i = 0; i < n; i++) if (d.acts[i] !== mine[i]) same = false;
      if (!same) { if (old(snap)) return; c.mine = d.acts.slice(); this.acked = d.acts.length; this.build(); return; } // two devices at once: what was sent counts
      if (d.acts.length > mine.length) mine.push(...d.acts.slice(mine.length));
      if (!old(snap)) this.acked = d.acts.length;
    }

    // Play on as far as both lists go, give the links that are due, keep and send.
    tick() {
      const c = this.cur;
      if (!c) return;
      const core = this.core;
      if (!this.fault && !c.left && c.accepted && !core.done) {
        for (;;) {
          for (let e; (e = core.step());) if (core.s.phase === 'over' && e.k !== 'game') this.record(core.s);
          if (core.fault) { const f = core.fault; if (f.p === this.you) this.stopFor('own'); else this.stopFor(f.why); break; }
          const odd = core.done ? [] : core.unread(); // something does not fit, or not yet
          if (odd.length) { if (this.strict) this.stopFor(odd.includes(1 - this.you) ? 'turn' : 'own'); else if (this.synced) this.doubt('turn'); break; }
          const a = this.synced && !core.done && core.owes(this.you);
          if (!a) break;
          c.mine.push(a);
        }
      }
      this.priv.keep();
      if (!this.live) this.watch();
      this.flush();
      this.changed();
    }
    record(s) {
      const c = this.cur, id = `${c.mid}-${s.gameNo}`, list = this.priv.d.results;
      if (list.some((x) => x.id === id)) return;
      const r = s.result;
      list.push({ id, at: Date.now(), won: +(r.winner === c.role), pts: r.points, kind: r.kind, how: r.how, len: s.length, over: +r.matchOver });
      this.priv.save().catch(() => {});
      this.finished(s, list[list.length - 1]);
    }
    side() {
      const c = this.cur, k = c.mine.filter((a) => LINKED.test(a)).length;
      return { v: 1, mid: c.mid, to: this.friend, role: c.role, length: c.length, cube: c.cube, tip: c.tips[c.role], acts: c.mine.slice(), link: k ? this.own[k] : '', at: c.at, upd: Date.now() };
    }
    // Send my whole list. One write at a time; a failed one is repeated until it is through.
    flush() {
      const c = this.cur;
      if (this.writing) return this.writing;
      if (!this.on || !c || !this.synced || this.refused || this.acked >= c.mine.length) return Promise.resolve();
      clearTimeout(this.timer);
      const doc = this.side();
      this.writing = inTime(sideRef(this.db, this.me, c.mid).set(doc), 15000).then(() => {
        this.writing = null; if (this.cur === c) this.acked = Math.max(this.acked, doc.acts.length);
        const was = this.trouble; this.trouble = false; this.tries = 0;
        if (was) this.changed();
        return this.cur === c ? this.flush() : undefined;
      }, (e) => {
        this.writing = null;
        if (!this.on) return;
        if (refusal(e)) this.refused = true; else { this.trouble = true; this.timer = setTimeout(() => this.flush(), Math.min(12000, this.retry * 2 ** Math.min(3, this.tries = (this.tries || 0) + 1))); }
        this.changed();
      });
      return this.writing;
    }
    // Back from sleep or from no connection: do not wait for the next try.
    nudge() {
      if (!this.on) return;
      this.tries = 0;
      if (!this.synced) { clearTimeout(this.timer); this.sync(); return; }
      this.flush();
      const c = this.cur;
      if (c && this.status === 'play') sideRef(this.db, this.friend, c.mid).get().then((s) => { if (this.cur === c) this.onTheirs(s); }).catch(() => this.lost());
    }
    // A copy of the match for the screen, which plays the same lists at its own pace. It starts where the
    // screen last was, and never before this player's own last action.
    display() {
      const c = this.cur, all = this.replay(), me = c.role;
      let n = 0, last = 0;
      for (let e, a = 0; (e = all.step());) { n++; if (all.at[me] > a) { a = all.at[me]; if (!/^[oa]$/.test(this.acts[me][a - 1])) last = n; } }
      const L = this.replay(), to = Math.max(last, Math.min(n, c.shown || 0));
      while (L.count < to) L.step();
      if (c.draft && c.draft.n === this.acts[me].length && L.at[me] === c.draft.n && L.s.phase === 'move' && L.s.turn === me) for (let i = 1; i < c.draft.a.length; i += 2) if (!hop(L.m, c.draft.a.charCodeAt(i) - 97, +c.draft.a[i + 1])) { while (L.m.undo()); break; }
      return L;
    }
    // Remember how far the screen is, and checkers moved but not confirmed.
    shown(L) {
      const c = this.cur, s = L.s;
      if (!c || L.acts !== this.acts) return;
      c.shown = L.count;
      c.draft = s.phase === 'move' && s.turn === c.role && s.steps.length ? { n: this.acts[c.role].length, a: write(s.steps) } : undefined;
      this.priv.keep();
    }
  }

  // The shared profile and the shared games: mine to write, the friend's to read.
  class Shelf {
    constructor(db, me) { this.db = db; this.me = me; this.last = ''; this.refused = false; this.flying = new Set(); }
    games(who) { return this.db.collection(`players/${who}/games`); }
    async write(ref, doc) {
      if (this.closed) return false;
      const p = inTime(ref.set(doc), 20000); this.flying.add(p);
      try { await p; this.refused = false; return true; } catch (e) { if (refusal(e)) this.refused = true; return false; } finally { this.flying.delete(p); }
    }
    async publish(p, seenToo) { // only if there is something new to say
      const { at, seen, ...rest } = p, key = JSON.stringify(rest);
      if ((key === this.last && !seenToo) || this.publishing) { this.later = key !== this.last; return true; }
      this.publishing = true;
      const ok = await this.write(this.db.doc(`players/${this.me}`), p);
      this.publishing = false;
      if (ok) this.last = key;
      return ok;
    }
    async share(id, rec) { return this.write(this.db.doc(`players/${this.me}/games/${id}`), rec); }
    // Finished games wait in `priv` until they are really there: the page may be closed the moment a game ends.
    async send(priv, id, rec) {
      const d = priv.d, drop = (i) => { d.due = d.due.filter((x) => x.id !== i); priv.keep(); };
      if (id) { d.due = [...(d.due || []).filter((x) => x.id !== id), { id, rec }].slice(-12); priv.keep(); }
      if (this.sending) return;
      this.sending = true;
      try { for (let x; (x = (d.due || [])[0]) && d.on && !this.closed;) if (await this.share(x.id, x.rec)) drop(x.id); else break; } finally { this.sending = false; }
    }
    async list(who, n = 60) { const q = await inTime(this.games(who).orderBy('at', 'desc').limit(n).get(), 20000); return q.docs.map((d) => ({ id: d.id, d: d.data(), old: old(q) })); }
    async prune(keep = 80) { try { const q = await this.games(this.me).orderBy('at', 'desc').get(); if (!old(q)) for (const d of q.docs.slice(keep)) await this.db.doc(`players/${this.me}/games/${d.id}`).delete(); } catch (_) { /* another time */ } }
    async others() { const q = await inTime(this.db.collection('players').get(), 20000); return { old: old(q), list: q.docs.filter((d) => d.id !== this.me).map((d) => ({ id: d.id, d: d.data() })) }; }
    // Take everything back. Nothing may be written behind its back.
    async wipe() {
      this.closed = true; await Promise.allSettled([...this.flying]);
      try { await this.clear(); } catch (e) { this.closed = false; throw e; }
    }
    async clear() {
      for (const c of ['games', 'matches']) { const q = await inTime(this.db.collection(`players/${this.me}/${c}`).get(), 20000); for (const d of q.docs) await inTime(this.db.doc(`players/${this.me}/${c}/${d.id}`).delete(), 20000); }
      await inTime(this.db.doc(`players/${this.me}`).delete(), 20000);
      this.last = '';
    }
  }

  const api = { CHAIN, LENGTHS, GUEST, guest, chain, follow, pair, write, hop, hops, Replay, packGame, unpackGame, clean, readSide, profile, readProfile, headToHead, listen, Private, Room, Shelf };
  if (node) module.exports = api;
  else (root.BG = root.BG || {}).Online = api;
})(typeof self !== 'undefined' ? self : globalThis);
