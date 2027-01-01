// Two people, two browsers, one match: plays the online game through the real pages against a
// shared fake database that enforces the access rules (fakedb.js, fakepage.js). Needs Playwright:
// VIEW=3d plays on the 3D board, which is slow without a graphics card; VIEW=mix gives Anna the flat board and Ben the 3D one.
//   node test/online.browser.js [match | away | trouble | tamper | look | words | guest | none ...]   (all of them by default)
const path = require('node:path');
const { World } = require('./fakedb.js'), { serve, visitor } = require('./fakepage.js'), O = require('../js/online.js');
let pw;
for (const p of ['playwright', process.env.PLAYWRIGHT || '', path.join(process.execPath, '../../lib/node_modules/playwright')]) { try { pw = pw || require(p); } catch (_) { /* try the next place */ } }
if (!pw) { console.error('Playwright is not installed.'); process.exit(2); }
const ROOT = process.env.SITE || path.join(__dirname, '..'), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const NAMES = { ann: 'Anna', bob: 'Ben <b>x</b>' }, FAST = { delay: () => 2 + Math.random() * 12 };
let seed = +(process.env.SEED || 7); const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

const VIEW = process.env.VIEW || '2d', SLOW = VIEW === '2d' ? 1 : 9;
const hands = (view) => { // before the page's own scripts: no waiting, and a hand that plays
  if (location.protocol === 'about:') return;
  if (!localStorage.getItem('backgammon.v2.settings')) localStorage.setItem('backgammon.v2.settings', JSON.stringify({ speed: 'instant', coach: 'off', view, sound: false, last: { mode: 'bot', level: 'bibi', length: 3, cube: true, side: 'light' } }));
  const later = setTimeout; window.setTimeout = (f, ms, ...a) => later(f, ms > 30 && ms < 2000 ? 15 : ms, ...a);
  window.look = () => {
    const F = BG.Friend, r = F.room, p = BG.App.play, s = p.m && p.m.s, c = r && r.cur, t = r && r.core && r.core.s, sh = document.getElementById('sheet');
    return {
      screen: BG.App.screen, far: p.far, solid: p.view.solid, sheet: sh.open ? sh.querySelector('h2').textContent : '', status: r ? r.status : 'none', fault: r && r.fault && r.fault.why, synced: !!r && r.synced, trouble: !!r && r.trouble, mine: p.far && !p.busy && !p.showing && p.mine(), busy: p.busy, hold: !!p.hold, showing: !!p.showing,
      phase: s && s.phase, turn: s && s.turn, you: s && s.you, draft: s ? s.steps.map((x) => [x.from, x.to]) : [], offer: !!(p.L && p.L.offer), what: r && r.core ? r.core.waits() : null, board: s && s.board,
      acts: c && r.core && r.acts ? r.acts.map((x) => x.length) : null, truth: t && JSON.stringify([t.board, t.score, t.cube, t.owner, t.turn, t.phase, t.dice, t.gameNo, t.crawford, t.games.length, r.core.n]), score: t && t.score, over: !!(t && t.result && t.result.matchOver), mid: c && c.mid,
      shut: !!(s && s.log.length && s.log[s.log.length - 1].t === 'skip'), card: document.getElementById('card').innerText.replace(/\s+/g, ' '), tile: (document.getElementById('fr-go') || { innerText: '' }).innerText.replace(/\s+/g, ' '), shown: c && c.shown,
    };
  };
  // One thing the person to play does. `half` leaves the turn with one checker moved.
  window.hand = async ({ x, half, calm, resign, turn, hold }) => { // turn: double at the first chance; hold: refuse, so that there is more to see
    const p = BG.App.play, s = p.m.s, r = BG.Friend.room;
    if (p.busy || p.showing || !p.mine()) return 'no';
    if (p.early) { await new Promise((ok) => later(ok, 420)); if (p.busy || !p.mine()) return 'no'; }
    if (p.L.offer) { document.querySelector(`#card [data-do=far-${!hold && (x < 0.6 || calm) ? 'y' : 'n'}]`).click(); return 'answered the offer'; }
    if (resign && !s.steps.length && r.core.can(r.you, 'g1')) { const k = 1; BG.Friend.resign(k); return `offered ${k}`; }
    if (s.phase === 'double') { if (hold || x < (calm ? 1 : 0.75)) { p.main(); return 'took'; } p.alt(); return 'dropped'; }
    if (s.phase === 'roll') { if (p.m.canDouble() && !calm && ((turn && s.cube === 1) || x < (s.cube === 1 ? 0.12 : 0.02))) { p.alt(); p.ended = 0; p.alt(); return 'doubled'; } p.main(); return 'rolled'; }
    if (p.m.canFinishTurn()) { p.main(); return 'done'; }
    if (half) { const l = p.m.legal()[0]; await p.go(l.from, l.to); return 'half'; }
    const run = p.run, m = (await BG.Engine.urgent('rank', p.m.board, s.turn, s.dice[0], s.dice[1], p.m.ctx(), { plies: 0, keep: 1 }))[0];
    if (s.steps.length) { const l = p.m.legal()[0]; await p.go(l.from, l.to); return 'moved'; }
    for (const q of m.steps) if (p.run === run && p.active()) await p.go(q.from, q.to);
    return 'moved';
  };
};
const setup = (i) => `(${hands})('${VIEW === 'mix' ? ['2d', '3d'][i] : VIEW}')`;

class Table {
  constructor(name, o = {}) { Object.assign(this, { name, bad: [], did: {}, want: new Set(), world: new World() }, o); Table.last = this; }
  ok(c, t) { if (!c) this.bad.push(t); return !!c; }
  async open(browser, base, more = {}) {
    this.base = base;
    this.p = await Promise.all(['ann', 'bob'].map((uid, i) => visitor(browser, { world: this.world, uid, names: NAMES, client: { ...FAST, ...(more[uid] || {}) }, init: setup(i), context: { viewport: i ? { width: 390, height: 844 } : { width: 844, height: 390 } } })));
    await Promise.all(this.p.map((v) => this.load(v)));
    return this;
  }
  async load(v) { await v.page.goto(this.base); await v.page.waitForFunction(() => BG.Friend.state === 'ready' || BG.Friend.state === 'local', null, { timeout: 8000 }).catch(() => {}); }
  look(i) { return this.p[i].page.evaluate(() => look()); }
  both() { return Promise.all([this.look(0), this.look(1)]); }
  async until(f, t, ms = 9000) { const end = Date.now() + ms * SLOW; let l; for (;;) { l = await this.both(); if (f(...l)) return l; if (Date.now() > end) { this.bad.push(`waited in vain: ${t}: ${JSON.stringify(l.map((x) => ({ ...x, truth: undefined, board: undefined })))}`); return null; } await sleep(25); } }
  async friends() { // through the buttons, as a person would
    const [a, b] = this.p.map((v) => v.page);
    for (const p of [a, b]) { await p.click('#fr-go'); await p.click('[data-go=friend-on]'); }
    for (const p of [a, b]) await p.click('#sheet footer [data-go=friend-take]', { timeout: 6000 });
    for (const p of [a, b]) await p.waitForSelector('.fr-led', { timeout: 6000 });
  }
  async begin({ length, cube, apart }) {
    const [a, b] = this.p.map((v) => v.page);
    await a.click('[data-go=friend-ask]'); await a.click(`#fr-form label:has([value="${length}"])`);
    if (await a.isChecked('#fr-form [name=cube]') !== cube) await a.click('#fr-form [name=cube]');
    await a.click('[data-go=friend-send]');
    await b.waitForSelector('[data-go=friend-yes]', { timeout: 6000 });
    if (apart) { this.p[0].client.offline = true; await b.click('[data-go=friend-yes]'); return; }
    await b.click('[data-go=friend-yes]');
    await this.until((x, y) => x.far && y.far, 'both at the board');
  }
  // Reload one page or both. Everything must be where it was: the match, the board on the screen, checkers half moved.
  async reload(who, why) {
    const before = await this.both();
    await Promise.all(who.map(async (i) => { if (this.stale) this.p[i].client.stale = true; await this.p[i].page.reload(); await this.p[i].page.waitForFunction(() => window.look && BG.Friend.room && BG.Friend.room.synced, null, { timeout: 8000 }); }));
    this.did[why] = (this.did[why] || 0) + 1;
    for (const i of who) {
      const now = await this.look(i), was = before[i];
      this.ok(now.screen === 'play' && now.far, `${why}: not back at the board after a reload`);
      this.ok(now.mid === was.mid && now.acts[0] >= was.acts[0] && now.acts[1] >= was.acts[1], `${why}: actions lost after a reload ${was.acts} ${now.acts}`);
      if (was.mine && was.draft.length && now.acts.join() === was.acts.join()) this.ok(JSON.stringify(now.draft) === JSON.stringify(was.draft) && now.board === was.board, `${why}: half a move lost`);
    }
  }
  // Play until the match is over. `reloads`: try one on each side, and on both, in every phase there is.
  async play({ reloads, calm, resigns, limit = 20000, ms = 100000, during, enough = () => false } = {}) {
    const end = Date.now() + ms * SLOW, want = this.want, tried = (k) => { if (want.has(k)) return false; want.add(k); return true; };
    let quiet = Date.now(), last = '';
    for (let n = 0; n < limit && Date.now() < end; n++) {
      const l = await this.both(), now = JSON.stringify([l[0].acts, l[1].acts, l.map((x) => [x.phase, x.hold, x.busy, x.draft.length, x.sheet, x.shown])]);
      if (l[0].acts && l[1].acts && l[0].acts.join() === l[1].acts.join()) this.ok(l[0].truth === l[1].truth, `the two copies differ: ${l[0].truth} | ${l[1].truth}`);
      if (l.some((x) => x.status === 'fault')) { this.ok(false, `fault: ${l.map((x) => x.fault)}`); return l; }
      if (enough()) return l;
      if (during && await during(n, l)) continue;
      if (l.every((x) => x.status === 'over' && x.hold && x.sheet)) return l;
      let did = '';
      for (const i of [0, 1]) {
        const x = l[i], phase = x.hold ? 'over' : x.offer ? 'offer' : x.phase === 'roll' && x.what && x.what.what === 'link' ? 'link' : x.phase === 'move' && x.draft.length ? 'half a move' : x.phase;
        if (reloads && !x.showing && x.phase && (phase === 'double' || phase === 'offer' || rnd() < 0.5)) { // those two are rare: none is let go by
          const k = `${phase}, ${x.mine ? 'mine' : 'theirs'}`;
          if (tried(`${i}:${k}`)) { await this.reload([i], k); did = 'reload'; break; }
          if (tried(`both:${k}`)) { await this.reload([0, 1], `both at once, ${k}`); did = 'reload'; break; }
        }
        if (x.hold && x.sheet && x.status !== 'over') { if (!x.over) { await this.p[i].page.click('[data-go=next]').catch(() => {}); did = 'next'; } } else if (x.mine) { const r = await this.p[i].page.evaluate((o) => hand(o), { x: rnd(), half: !!reloads && rnd() < 0.15, calm, turn: reloads && !['0:double, theirs', '1:double, theirs', '0:double, mine', '1:double, mine', 'both:double, mine', 'both:double, theirs'].every((k) => want.has(k)), hold: reloads && [...want].filter((k) => k.includes('offer')).length < 6, resign: resigns && x.acts[i] > 9 && rnd() < ([...want].filter((k) => k.includes('offer')).length < 6 ? 0.5 : 0.02) }); if (r !== 'no') { did = r; this.did[r] = (this.did[r] || 0) + 1; } }
      }
      if (now === last && !did) { if (Date.now() - quiet > 15000 * SLOW) { this.bad.push(`stuck: ${now} ${JSON.stringify(l.map((x) => ({ ...x, truth: undefined, board: undefined })))}`); return l; } await sleep(12); } else quiet = Date.now();
      last = now;
    }
    this.bad.push('not finished in time'); return this.both();
  }
  // Nothing either person wrote where the other can read may give away a seed or a link that is not due.
  secrets(guest) { // guest: {id, cur} of somebody without an id, whose seed was never written anywhere
    const seeds = new Map(guest ? [[guest.cur.seed, { uid: guest.id, chain: O.chain(guest.cur.seed), mid: guest.cur.mid }]] : []), by = (w) => w.uid || (guest && guest.id);
    for (const w of this.world.writes) { const m = /^data\/users\/(\w+)\/online$/.exec(w.path), c = m && w.json && JSON.parse(JSON.parse(w.json).json).cur; if (c) seeds.set(c.seed, { uid: m[1], chain: O.chain(c.seed), mid: c.mid }); }
    this.ok(seeds.size > 0, 'no seed was ever kept');
    for (const w of this.world.writes) {
      const [a, b, c] = w.path.split('/');
      this.ok((a === 'players' && b === by(w)) || (a === 'data' && c === w.uid), `${by(w)} wrote to ${w.path}`);
      if (a !== 'players' || !w.json) continue;
      const hex = w.json.match(/[0-9a-f]{64}/g) || [], d = JSON.parse(w.json);
      this.ok(!/"(secret|print|seed)"/.test(w.json), `a secret field in ${w.path}`);
      for (const h of hex) for (const [seed, s] of seeds) { const k = s.chain.indexOf(h); if (h === seed) this.ok(false, `a seed in ${w.path}`); else if (k >= 0) this.ok(s.uid === by(w) && c === 'matches' && (k === 0 || k === d.acts.filter((q) => /^[ora]$/.test(q)).length), `link ${k} given too early in ${w.path}`); }
    }
  }
  async close() { const e = this.p.flatMap((v) => v.errors); this.ok(!e.length, `page errors: ${[...new Set(e)].slice(0, 3).join(' ; ')}`); for (const v of this.p) await v.ctx.close(); }
}

const RUNS = {
  // With the cube and resigning, reloading in every phase on either side and on both.
  async match(browser, base) {
    const t = await new Table('a match to 5 with the cube, and reloads', { stale: true }).open(browser, base); await t.friends();
    await t.begin({ length: 5, cube: true, apart: true }); // Anna's connection is gone just as Ben accepts, so he waits for the opening roll
    const alone = await t.until((x, y) => y.far && y.phase === 'opening' && !y.showing, 'waiting for the opening roll');
    if (alone) { t.ok(/Rolling|Waiting for Anna/.test(alone[1].card), `while waiting: "${alone[1].card}"`); await t.reload([1], 'opening, theirs'); await t.until((x, y) => y.phase === 'opening' && /Waiting for Anna/.test(y.card), 'told who is awaited', 9000); }
    t.p[0].client.online(); await t.until((x, y) => x.far && y.far && x.phase === 'move' && y.phase === 'move', 'the opening roll');
    const l = await t.play({ reloads: true, resigns: true });
    if (!t.ok(l.every((x) => x.status === 'over'), 'the match is not over')) { await t.close(); return t; }
    t.ok(l[0].score.join() === l[1].score.join() && Math.max(...l[0].score) === 5, `score ${l[0].score}`);
    t.secrets();
    // what is left behind: results on both sides, mirrored, and the same games to watch
    const got = await Promise.all(t.p.map((v) => v.page.evaluate(() => ({ r: BG.Friend.d.results.map((x) => [x.id, x.won, x.pts]), games: BG.Store.games().length, rated: BG.Store.stats.games.length, book: BG.Store.book.games, secret: JSON.stringify(BG.Store.games()).includes('"secret"') }))));
    t.ok(got[0].r.length > 0 && got[0].r.every(([id, w, n], i) => got[1].r[i] && got[1].r[i][0] === id && got[1].r[i][1] === 1 - w && got[1].r[i][2] === n), `results differ ${JSON.stringify(got.map((g) => g.r))}`);
    t.ok(got.every((g) => g.rated === 0 && g.book === 0 && g.games === got[0].r.length && !g.secret), `online games counted against the computer ${JSON.stringify(got)}`);
    for (const uid of ['ann', 'bob']) for (const [id] of got[0].r) t.ok(O.unpackGame(t.world.get(`players/${uid}/games/${id}`)), `the game ${id} of ${uid} cannot be replayed`);
    // the review of an online game, and back to the result
    const [a, b] = t.p.map((v) => v.page);
    await a.click('[data-go=review]'); await a.waitForFunction(() => BG.App.play.rev && BG.App.play.rev.rep, null, { timeout: 6000 }); t.ok(await a.evaluate(() => BG.App.play.rev.name(0) + BG.App.play.rev.name(1)) === 'YouBen bx/b', 'names in the review');
    await sleep(300); await a.keyboard.press('Escape'); await a.waitForFunction(() => !BG.App.play.rev && document.getElementById('sheet').open && document.querySelector('#sheet [data-go=next]'), null, { timeout: 6000 }).catch(() => t.ok(false, 'the review did not lead back to the result'));
    // a rematch, asked from the result
    await a.click('[data-go=next]'); await b.waitForSelector('#fr-say', { timeout: 6000 }).catch(() => {});
    await b.click('#sheet [data-go=next]'); const again = await t.until((x, y) => x.far && y.far && x.status === 'play' && x.mid !== l[0].mid, 'the rematch');
    t.ok(again && again[0].mid === again[1].mid, 'two different rematches');
    t.ok(again && again.every((x, i) => x.solid === (VIEW === '3d' || (VIEW === 'mix' && i === 1))), 'not the boards that were chosen');
    // some matches have no double or no offer in them: then the rematch goes on until everything was reloaded in
    const places = ['opening, theirs', ...['roll', 'move', 'half a move', 'double', 'offer'].map((x) => `${x}, mine`), ...['roll', 'link', 'move', 'double', 'offer', 'over'].map((x) => `${x}, theirs`)], missing = () => places.filter((k) => !t.did[k] || (!k.startsWith('opening') && !t.did[`both at once, ${k}`]));
    if (again && missing().length) { t.did['needed the rematch for'] = missing().join('; '); await t.play({ reloads: true, resigns: true, enough: () => !missing().length }); }
    for (const k of missing()) t.ok(false, `no reload was tried in “${k}”`);
    t.secrets(); await t.close(); return t;
  },
  // Without the cube every turn can be played while the other person is away: only one page is ever open.
  async away(browser, base) {
    const t = await new Table('a game without the cube, one page open at a time').open(browser, base); await t.friends(); await t.begin({ length: 1, cube: false });
    await t.until((x, y) => x.phase === 'move' && y.phase === 'move' && !x.showing && !y.showing, 'the opening roll');
    let now = (await t.look(0)).mine ? 0 : 1, turns = 0;
    const end = Date.now() + 50000 * SLOW;
    await t.p[1 - now].page.goto('about:blank');
    for (; Date.now() < end; turns++) {
      const pg = t.p[now].page; let x;
      for (let i = 0; i < 400; i++) { x = await t.look(now); if (x.status === 'over' || (!x.mine && !x.showing && x.what.p === 1 - now && t.world.get(`players/${t.p[now].uid}/matches/${x.mid}`).acts.length === x.acts[now === 0 ? 0 : 1])) break; if (x.mine) await pg.evaluate((o) => hand(o), { x: 0.9, calm: true }); else await sleep(10); }
      t.ok(x.status === 'over' || x.what.what !== 'link' || x.shut, `turn ${turns} had to wait for the other page in the middle`);
      if (!t.ok(x.status === 'over' || !x.mine, `turn ${turns} got stuck: ${JSON.stringify({ ...x, truth: 0, board: 0 })}`) || x.status === 'over') break;
      await pg.goto('about:blank'); now = 1 - now; // the other one comes by later, in a fresh page
      await t.load(t.p[now]); await t.p[now].page.waitForFunction(() => BG.App.play.far && BG.Friend.room.synced, null, { timeout: 8000 }).catch(() => t.ok(false, 'not back at the board'));
    }
    t.did.turns = turns; t.ok((await t.look(now)).status === 'over', 'not finished in time'); t.ok(turns > 15, `only ${turns} turns`);
    t.secrets(); await t.close(); return t;
  },
  // The connection fails again and again, in the middle of everything.
  async trouble(browser, base) {
    const t = await new Table('a game with a bad connection', { stale: true }).open(browser, base, { ann: { delay: () => 5 + Math.random() * 60 } }); await t.friends(); await t.begin({ length: 1, cube: false });
    t.p[0].client.hang = 0.15; // one answer in seven is lost, half of them after the write went through
    let off = -1, until = 0, seen = 0;
    const l = await t.play({ calm: true, during: async (n, x) => {
      if (off < 0 && n % 40 === 17) { off = (n / 40 | 0) % 2; t.p[off].client.offline = true; until = Date.now() + 700; t.did.offline = (t.did.offline || 0) + 1; await t.p[off].page.evaluate(() => dispatchEvent(new Event('offline'))); } else if (off >= 0) {
        if (/No connection/.test(x[off].card)) seen++;
        if (Date.now() > until) { t.p[off].client.online(); await t.p[off].page.evaluate(() => dispatchEvent(new Event('online'))); off = -1; }
      }
    } });
    t.ok(l[0].status === 'over', 'not over'); t.ok(seen > 0, 'nobody was told that the connection was gone');
    t.did.told = seen; t.secrets(); await t.close(); return t;
  },
  // The other page cheats. Each time the match stops with a reason, and the board stays as it was.
  async tamper(browser, base) {
    const t = await new Table('an opponent who cheats').open(browser, base); await t.friends();
    const H = (x) => require('../js/dice.js').hex(require('../js/dice.js').sha256(x));
    const ways = {
      link: (d, L) => { d.acts.push('a'); d.link = H(L.toString()); }, turn: (d) => { d.acts.push('mx1'); }, move: (d) => { d.acts.push('ma6a6'); }, rewrite: (d) => { d.acts[d.acts.findIndex((a) => a[0] === 'm')] = 'mx6'; },
      broken: (d) => { d.acts.push('<img src=x onerror=alert(1)>'); }, terms: (d) => { d.length = 7; }, gone: () => null,
    };
    let first = true;
    for (const [why, cheat] of Object.entries(ways)) {
      if (!first) { await t.p[0].page.click('#sheet .x').catch(() => {}); for (const v of t.p) { await v.page.evaluate(() => { BG.Friend.room.leave(); BG.App.home(); BG.Friend.page(); }); } await t.until((x, y) => !['play', 'fault'].includes(x.status) && !['play', 'fault'].includes(y.status), 'both are free again'); }
      first = false; await t.begin({ length: 5, cube: false });
      // play on until Ben has moved at least once and it stands where this cheat makes sense
      const ready = (x) => x[0].phase && x.every((q) => !q.showing) && x[0].acts.join() === x[1].acts.join() && x[0].acts[1] > 3 && (why === 'move' ? x[0].what.p === 1 && x[0].what.what === 'move' : why === 'turn' ? x[0].mine && x[0].phase === 'move' : x[0].mine);
      let l = await t.both();
      for (let i = 0; i < 400 && !ready(l); i++) { for (const k of [0, 1]) if (l[k].mine && !(ready(l))) await t.p[k].page.evaluate((o) => hand(o), { x: 0.9, calm: true }); await sleep(10); l = await t.both(); }
      if (!t.ok(ready(l), `${why}: never ready`)) break;
      const at = `players/bob/matches/${l[0].mid}`, d = t.world.get(at);
      const keep = t.p[1].client; keep.offline = true; // Ben's own page is not the one writing now
      if (why === 'gone') t.world.force(at, null); else { cheat(d, d.link); t.world.force(at, d); }
      const x = await (async () => { for (let i = 0; i < 300; i++) { const q = await t.look(0); if (q.status === 'fault') return q; await sleep(20); } return t.look(0); })();
      t.ok(x.status === 'fault' && x.fault === why, `${why}: ${x.status} ${x.fault}`);
      t.ok(x.board === l[0].board && x.truth === l[0].truth, `${why}: the position changed`);
      t.ok(/can.t go on/.test(x.card) && /Ben bxx\/b|Ben bx/.test(x.card), `${why}: the board says "${x.card}"`);
      t.did[`${why}: ${x.card.slice(26, 110)}`] = 1;
      if (why !== 'gone') t.world.force(at, { ...t.world.get(at), ...JSON.parse(t.world.writes.filter((w) => w.path === at).pop().json) }); keep.offline = false; keep.online();
      await t.p[0].page.click('[data-do=far-quit]'); await t.p[0].page.waitForSelector('#fr', { timeout: 4000 });
    }
    await t.close(); return t;
  },
  // Following each other: games against the computer, watching, reviewing, names as plain text, a look-only account, stopping.
  async look(browser, base) {
    const t = await new Table('following, watching, stopping').open(browser, base), [a, b] = t.p.map((v) => v.page);
    const games = (pg, n) => pg.evaluate(async (k) => { // whole games against the computer, played by the engine on both sides, through the real end of a game
      for (let i = 0; i < k; i++) {
        const m = new BG.Match({ mode: 'bot', level: i % 2 ? 'rosa' : 'bibi', length: 0, cubeOn: true, you: 0 }); m.s.side = 'light';
        while (m.s.phase !== 'over') { if (m.s.phase === 'opening') m.open(); else if (m.s.phase === 'roll') { if (m.stuck()) { m.skip(); continue; } if (m.canDouble() && m.s.log.length === 9) { m.double(); m.take(); } m.roll(); } else { const s = m.s, x = (await BG.Engine.urgent('rank', m.board, s.turn, s.dice[0], s.dice[1], m.ctx(), { plies: 0, keep: 1 }))[0]; for (const q of x.steps) m.play(q.from, q.to); m.endTurn(); } }
        BG.App.enter(m); await new Promise((ok) => setTimeout(ok, 2100)); const p = BG.App.play; await p.studyRest(p.last); BG.App.home();
      }
    }, n);
    await games(a, 1); await t.friends(); // one before sharing began, two after
    await games(a, 2); await sleep(200);
    const shared = [...t.world.docs].filter(([p]) => p.startsWith('players/ann/games/'));
    t.ok(shared.length === 3, `${shared.length} games shared instead of 3`);
    t.ok(!shared.some(([, d]) => /[0-9a-f]{32}/.test(JSON.stringify(d))), 'something like a secret in a shared game');
    await b.reload(); await b.waitForFunction(() => BG.Friend.him && BG.App.levels().length); await b.click('#fr-go'); await b.waitForSelector('.fr-games li'); t.ok(await b.locator('.fr-games li').count() === 3, 'not all games listed');
    const sig = await b.evaluate(() => ({ text: document.getElementById('fr').innerText, bold: document.querySelectorAll('#fr b b, #fr img').length })); t.ok(/Rosa/.test(sig.text) && !sig.bold, 'the ledger');
    // watch one to the end
    await b.click('[data-go=friend-watch]'); await b.waitForFunction(() => BG.App.play.rev && /rolled/.test(document.getElementById('card').innerText)); const w1 = await b.evaluate(() => ({ names: [...document.querySelectorAll('.plate .who')].map((x) => x.firstChild.textContent), i: BG.App.play.rev.i }));
    t.ok(w1.names.includes('Anna'), `names while watching: ${w1.names}`);
    await b.click('[data-a=play]'); await b.click('[data-a=next]'); await sleep(300); await b.click('[data-a=prev]'); await b.click('[data-a=speed]'); await b.click('[data-a=skip]'); await b.waitForFunction(() => /win/.test(document.getElementById('card').innerText), null, { timeout: 6000 }).catch(() => t.ok(false, 'the watched game never ended'));
    await b.click('#tools [data-go=cup-unwatch]'); await b.waitForSelector('.fr-games'); await b.click('[data-go=friend-review]'); await b.waitForFunction(() => BG.App.play.rev, null, { timeout: 5000 });
    t.ok(await b.evaluate(() => BG.App.play.rev.name(0)) === 'Anna', 'the name in the review'); t.ok((await b.evaluate(() => BG.Store.games().length)) === 0, 'the friend’s game was filed as my own');
    await b.evaluate(() => { const r = BG.App.play.rev; r.exit ? r.exit() : BG.Friend.back(); }); await b.waitForSelector('#fr', { timeout: 5000 });
    // a name that is markup stays text
    t.ok(await a.evaluate(() => { BG.App.home(); BG.Friend.page(); return document.querySelectorAll('#sheet b b').length === 0 && !/</.test(BG.Friend.name) && /^Ben/.test(BG.Friend.name); }), 'a name was taken as markup');
    // a game that ends without a connection is shared once the page is opened again
    const mine = () => [...t.world.docs.keys()].filter((p) => p.startsWith('players/ann/games/')).length, had = mine(); t.p[0].client.offline = true; await games(a, 1); await sleep(150); t.ok(mine() === had, 'shared without a connection?');
    t.p[0].client.online(); await t.load(t.p[0]); for (let i = 0; i < 100 && mine() === had; i++) await sleep(30); t.ok(mine() === had + 1, 'a game that could not be shared at once was never shared'); await a.click('#fr-go');
    // Ben can only look
    t.p[1].client.refuse = true; await b.evaluate(() => { BG.Friend.shelf.last = ''; BG.Friend.publish(true); }); await b.waitForFunction(() => /You can look, but this account cannot save here\. Ask the owner to make you an Editor\./.test(document.getElementById('fr').innerText), null, { timeout: 4000 }).catch(() => t.ok(false, 'nobody said that saving is refused'));
    t.ok(!(await b.$('[data-go=friend-ask]')) && await b.$('.fr-games li'), 'read-only: an invitation is offered, or the games are gone'); t.p[1].client.refuse = false;
    // Anna stops: nothing of hers is left
    await a.click('[data-go=friend-share]'); await a.click('[data-go=friend-stop]'); await a.click('[data-go=friend-stop]'); await a.waitForSelector('[data-go=friend-on]', { timeout: 6000 }).catch(() => t.ok(false, 'stopping did not finish'));
    const left = [...t.world.docs.keys()].filter((p) => p.startsWith('players/ann')); t.ok(!left.length, `left behind: ${left}`);
    await b.waitForFunction(() => BG.Friend.gone, null, { timeout: 4000 }).catch(() => t.ok(false, 'Ben was not told'));
    await t.close(); return t;
  },
  // Declining, a word from the match during a game against the computer, every roll checked, ending the match.
  async words(browser, base) {
    const t = await new Table('declining, being told, checking, ending').open(browser, base); await t.friends();
    const [a, b] = t.p.map((v) => v.page), says = (p, sel, re, what) => p.waitForFunction(([q, x]) => { const e = document.querySelector(q); return e && new RegExp(x).test(e.innerText); }, [sel, re.source], { timeout: 6000 }).catch(async () => t.ok(false, `${what}: "${await p.evaluate((q) => (document.querySelector(q) || { innerText: 'nothing' }).innerText, sel)}"`));
    const ask = async () => { await a.click('[data-go=friend-ask]'); await a.click('[data-go=friend-send]'); };
    await ask(); await b.evaluate(() => { BG.App.close(); BG.App.begin({ mode: 'bot', level: 'bibi', length: 3, cube: true }); BG.Friend.told = ''; BG.Friend.tell(); });
    await says(b, '#fr-say', /Anna asks you for a match/, 'the invitation during another game'); await b.click('#fr-say [data-go=friend]');
    await b.click('[data-go=friend-no]'); await says(a, '#fr', /can.t play just now/, 'the answer no'); t.ok((await t.both()).every((x) => x.status === 'none'), 'something is left of the invitation');
    await ask(); await b.click('[data-go=friend-yes]'); await t.until((x, y) => x.far && y.far && x.phase === 'move' && !x.showing && !y.showing, 'the board');
    for (let n = 0, l = await t.both(); n < 300 && (!l[0].mine || l[0].acts[1] < 4); n++) { for (const i of [0, 1]) if (l[i].mine) await t.p[i].page.evaluate((o) => hand(o), { x: 0.9, calm: true }); await sleep(15); l = await t.both(); }
    // Ben goes to a game against the computer; Anna moves; Ben hears of it there, and both matches are kept apart
    await b.evaluate(() => { BG.App.home(); BG.App.begin({ mode: 'bot', level: 'bibi', length: 3, cube: true }); });
    const due = async () => { const w = (await t.look(1)).what; return w.p === 1 && /roll|move|double/.test(w.what); };
    for (let n = 0; n < 300 && !await due(); n++) { await a.evaluate((o) => hand(o), { x: 0.9, calm: true }); await sleep(20); }
    await says(b, '#fr-say', /Anna has played. It is your turn./, 'the turn during another game'); t.ok(await b.evaluate(() => BG.App.play.s.mode === 'bot' && BG.Store.loadMatch().level === 'bibi'), 'the game against the computer is gone');
    await b.click('#fr-say [data-go=friend-board]'); t.ok((await t.until((x, y) => y.far && y.mine, 'back at the board'))[1].status === 'play', 'not playing');
    await b.evaluate(() => BG.Friend.dice()); await b.click('[data-go=friend-check]'); await says(b, '#sheet', /All [0-9]+ rolls of this match follow from/, 'checking the dice'); t.did[(await b.evaluate(() => document.getElementById('sheet').innerText)).replace(/\s+/g, ' ').slice(0, 400)] = 1; await b.click('#sheet .x');
    await a.evaluate(() => BG.Friend.end()); await a.click('[data-go=friend-quit]'); await says(b, '#card', /Anna ended it here/, 'the end'); t.ok((await t.both()).every((x) => x.status === 'ended'), 'not ended on both sides'); t.ok(!/to play|your turn/.test(await b.evaluate(() => document.getElementById('plate0').innerText + document.getElementById('plate1').innerText)), 'somebody is still said to be to play');
    await b.evaluate(() => BG.App.home()); t.ok(await b.evaluate(() => BG.Store.loadMatch().level === 'bibi' && !/online match|your turn/i.test(document.getElementById('fr-go').innerText)), 'the home screen still calls'); t.secrets(); await t.close(); return t;
  },
  // Ben comes from outside the owner's organisation: he may save, but is given no id. He plays all the same, and
  // his seed stays in his browser.
  async guest(browser, base) {
    const t = new Table('a guest without an id'); t.base = base;
    t.p = await Promise.all([visitor(browser, { world: t.world, uid: 'ann', names: NAMES, client: FAST, init: setup(0) }), visitor(browser, { world: t.world, uid: null, names: NAMES, client: { ...FAST, admin: true }, init: setup(1), context: { viewport: { width: 390, height: 844 } } })]);
    await Promise.all(t.p.map((v) => t.load(v)));
    const [a, b] = t.p.map((v) => v.page);
    await b.click('#fr-go'); await b.fill('#fr-nick', 'Benno'); await b.click('[data-go=friend-on]'); await b.waitForFunction(() => /not here yet/.test(document.getElementById('fr').innerText), null, { timeout: 6000 }); await b.click('#sheet .x');
    await a.click('#fr-go'); await a.click('[data-go=friend-on]'); await a.click('#sheet footer [data-go=friend-take]', { timeout: 6000 });
    await b.reload(); await b.click('#fr-go'); await b.click('#sheet footer [data-go=friend-take]', { timeout: 6000 }); // he is still the same person after a reload
    for (const p of [a, b]) await p.waitForSelector('.fr-led', { timeout: 6000 });
    t.ok(await a.evaluate(() => BG.Friend.name) === 'Benno', 'his nickname'); t.ok(await b.evaluate(() => BG.Friend.name) === 'Anna', 'her name');
    await t.begin({ length: 3, cube: true }); const l = await t.play({ reloads: true }); t.ok(l[0].status === 'over' && l[1].status === 'over' && l[0].truth === l[1].truth, 'the match did not end the same for both');
    const ids = new Set([...t.world.docs.keys()].filter((p) => p.startsWith('players/')).map((p) => p.split('/')[1])), me = await b.evaluate(() => BG.Friend.me); t.ok(ids.size === 2 && ids.has('ann') && ids.has(me) && /^guest-/.test(me), `who is there: ${[...ids]}`);
    t.ok(![...t.world.docs.keys()].some((p) => p.startsWith('data/users/') && !p.startsWith('data/users/ann/')), 'something private of his was written'); t.secrets(await b.evaluate(() => ({ id: BG.Friend.me, cur: JSON.parse(localStorage.getItem('backgammon.v2.online.guest')).cur }))); await t.close(); return t;
  },
  // No database, signed out, a plain copy, and an answer that takes long: the game works, and the page says why there is no friend.
  async none(browser, base) {
    const t = new Table('without the platform'); t.p = [];
    for (const [none, slow, say] of [['local', 0, /needs the published page/], ['db', 0, /cannot save anything/], ['user', 0, /can play matches online/], ['', 2500, /Connecting/]]) {
      const v = await visitor(browser, { world: t.world, uid: 'ann', none, slow, init: none || !slow ? setup(0) : undefined }); t.p.push(v);
      await v.page.goto(base); await v.page.waitForFunction(() => BG.App.levels().length); await sleep(100); await v.page.click('#fr-go');
      const text = await v.page.evaluate(() => document.getElementById('fr').innerText); t.ok(say.test(text), `${none || 'slow'}: "${text}"`);
      if (slow) { await v.page.waitForSelector('[data-go=friend-on]', { timeout: 6000 }).catch(() => t.ok(false, 'it never connected')); continue; }
      await v.page.click('#sheet [data-go=two]'); await v.page.click('[data-go=begin]'); t.ok(await v.page.evaluate(() => BG.App.screen === 'play' && BG.App.play.s.mode === 'two'), `${none}: two players on one screen`);
    }
    t.ok(!t.world.writes.some((w) => w.path.startsWith('players')), 'something was shared without asking');
    await t.close(); return t;
  },
};

(async () => {
  const list = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(RUNS), s = await serve(ROOT, +(process.env.PORT || 0)), base = `http://127.0.0.1:${s.address().port}/`, browser = await pw.chromium.launch();
  let bad = 0;
  for (const k of list) {
    const t0 = Date.now(); let t;
    try { t = await RUNS[k](browser, base); } catch (e) { t = Table.last; t.bad.push(e.stack || e.message); for (const v of t.p || []) await v.ctx.close().catch(() => {}); }
    bad += t.bad.length; console.log(`${t.bad.length ? 'FAIL' : 'ok  '} ${t.name} (${((Date.now() - t0) / 1000).toFixed(0)} s)\n       ${JSON.stringify(t.did)}`);
    for (const x of [...new Set(t.bad)].slice(0, 8)) console.log(`       ${x}`);
  }
  await browser.close(); s.close(); process.exit(bad ? 1 : 0);
})();
