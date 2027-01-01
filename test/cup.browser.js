// Plays whole tournaments through the real page: a cup and a league, the
// person's seat played by script, once to win and once to lose, with reloads in
// the middle and a friendly match on the side. Needs Playwright, like browser.js:
//   node test/cup.browser.js [event:length:level ...]
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
let pw;
for (const p of ['playwright', process.env.PLAYWRIGHT || '', path.join(process.execPath, '../../lib/node_modules/playwright')]) { try { pw = pw || require(p); } catch (_) { /* try the next place */ } }
if (!pw) { console.error('Playwright is not installed.'); process.exit(2); }
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };
const RUNS = (process.argv.length > 2 ? process.argv.slice(2) : ['garden:1:vera', 'lantern:1:vera', 'lantern:1:none']).map((x) => x.split(':'));

const setup = () => { // runs before the page's own scripts
  if (!localStorage.getItem('backgammon.v2.settings')) localStorage.setItem('backgammon.v2.settings', JSON.stringify({ speed: 'instant', coach: 'off', sound: false, last: { mode: 'bot', level: 'bibi', length: 5, cube: true, side: 'light' } }));
  addEventListener('DOMContentLoaded', () => { BG.Play.prototype.pause = () => new Promise((r) => setTimeout(r, 0)); BG.CupUI.gap = () => 20; });
  // The person's seat: rolls, moves and answers through the same methods the buttons call.
  window.seat = async (level, turns) => {
    const p = BG.App.play, t0 = p.run;
    while (turns-- > 0) {
      const s = p.m && p.m.s;
      if (!s || p.rev || BG.App.screen !== 'play' || document.getElementById('sheet').open) return 'away';
      if (p.busy || p.early) { await new Promise((r) => setTimeout(r, 15)); continue; }
      const c = document.getElementById('card'); if (c.querySelector('[data-do=resign-ok]')) { c.querySelector('[data-do=resign-ok]').click(); continue; }
      const mine = s.turn >= 0 && p.human(s.phase === 'double' ? 1 - s.turn : s.turn);
      if (!mine || s.phase === 'over' || s.phase === 'opening') { await new Promise((r) => setTimeout(r, 15)); continue; }
      if (s.phase === 'double') { p.answer(level !== 'none' ? await BG.Engine.urgent('chooseTake', p.m.board, 1 - s.turn, s.log[s.log.length - 1].c, level) : true); continue; }
      if (s.phase === 'roll') { p.main(); continue; }
      if (p.m.canFinishTurn()) { p.main(); continue; }
      if (level === 'none') { const l = p.m.legal(), x = l[Math.floor(Math.random() * l.length)]; await p.go(x.from, x.to); continue; } // anything legal, which loses
      const run = p.run, m = await BG.Engine.urgent('chooseMove', p.m.board, s.turn, s.dice[0], s.dice[1], p.m.ctx(), level);
      for (const x of m.steps) if (p.run === run && p.active()) await p.go(x.from, x.to);
    }
    return 'more';
  };
};
const look = () => { const c = BG.CupUI.c, s = document.getElementById('sheet'), p = BG.App.play; return { screen: BG.App.screen, view: BG.CupUI.view, sheet: s.open && s.querySelector('h2').textContent, foot: s.open && [...s.querySelectorAll('footer [data-go]')].map((b) => b.dataset.go), act: [...document.querySelectorAll('#cu-act [data-go]')].map((b) => b.dataset.go), round: c && c.round, over: c && c.over, phase: p.m && p.m.s.phase, cup: !!(p.m && p.m.s.cup), score: p.m && p.m.s.score.join() }; };
const ok = (errors, c, t) => { if (!c) errors.push(t); };

async function tournament(base, [event, length, level], n) {
  const browser = await pw.chromium.launch(), ctx = await browser.newContext({ viewport: n % 2 ? { width: 390, height: 844 } : { width: 844, height: 390 } }), page = await ctx.newPage(), errors = [], notes = [];
  page.on('pageerror', (e) => errors.push(`${e.message} ${(e.stack || '').split('\n').slice(1, 4).join(' ')}`)); page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errors.push(m.text()); });
  await page.addInitScript(setup); await page.goto(base);
  await page.waitForFunction(() => BG.App.levels().length > 0);
  // A friendly match first: it has to be there, untouched, when the tournament is over.
  await page.click('[data-go=bot]'); await page.click('[data-go=begin]'); await page.evaluate((l) => seat(l, 60), 'bibi');
  await page.evaluate(() => BG.App.home());
  const saved = () => page.evaluate(() => { const s = BG.Store.loadMatch(); return s && [s.secret, s.level, s.length, s.log.length].join(); });
  let friendly = await saved();
  ok(errors, friendly, 'the friendly match was not saved');
  const rating = await page.evaluate(() => BG.Store.book.rated);

  await page.click('[data-go=cup-list]'); await page.click(`[data-e=${event}]`);
  await page.click(`label:has([name=cu-len][value="${length}"])`); await page.click('[data-go=cup-start]');
  const id = await page.evaluate(() => BG.CupUI.c.id);
  let reloads = 0, same = 0, last = '', watched = false, side = false, rushes = 0;
  const until = Date.now() + 240000;
  for (let step = 0; Date.now() < until; step++) {
    const s = await page.evaluate(look), key = JSON.stringify(s);
    same = key === last ? same + 1 : 0; last = key;
    if (process.env.VERBOSE && step % 20 === 0) console.log(step, key);
    if (same > 400) { errors.push(`stuck: ${key}`); break; }
    if (s.view === 'end' && s.screen === 'cup') break;
    if (s.screen === 'play') {
      if (s.sheet) { await page.click('#sheet footer .pri'); continue; }
      await page.evaluate((l) => seat(l, 40), level);
      if (step % 9 === 4 && reloads < 6) { // close the page at any moment: in the middle of a move, a roll, the other side's turn
        const was = await page.evaluate(() => { const p = BG.App.play, c = BG.CupUI.c, m = BG.Cup.mineIn(c); return { secret: p.m && p.m.s.secret, games: m.games.length, done: c.matches.filter((x) => x.won !== null).length, over: !!document.getElementById('sheet').open }; });
        await page.reload(); await page.waitForFunction(() => BG.App.levels().length > 0); reloads++;
        const now = await page.evaluate(() => ({ screen: BG.App.screen, secret: BG.App.play.m && BG.App.play.m.s.secret, id: BG.CupUI.c && BG.CupUI.c.id, done: BG.CupUI.c.matches.filter((x) => x.won !== null).length }));
        ok(errors, now.id === id, 'a reload lost the tournament'); ok(errors, now.done >= was.done, 'a reload lost a result');
        if (now.screen === 'play') ok(errors, now.secret === was.secret, 'a reload changed the dice of the game'); else ok(errors, was.over, `a reload left the game: ${JSON.stringify([was, now])}`);
      }
      continue;
    }
    if (s.screen !== 'cup') { errors.push(`unexpected screen: ${key}`); break; }
    if (s.sheet) { await page.click('#sheet footer .pri'); continue; }
    if (!side && s.act.includes('cup-play') && s.round === 1) { // in the middle of it, go and play a friendly game
      side = true;
      await page.evaluate(() => BG.App.home()); const menu = await page.textContent('#menu');
      ok(errors, /Continue/.test(menu) && await page.$('#menu [data-go=cup]'), `home does not offer both: ${menu}`);
      const cup = await page.evaluate(() => JSON.stringify(BG.CupUI.c.matches.map((m) => [m.score, m.won])));
      await page.click('[data-go=resume]'); ok(errors, await page.evaluate((f) => { const s = BG.App.play.s; return !s.cup && [s.secret, s.level, s.length].join() === f; }, friendly.replace(/,\d+$/, '')), 'the friendly match changed during the tournament'); await page.evaluate((l) => seat(l, 12), 'bibi');
      await page.waitForTimeout(400); ok(errors, cup === await page.evaluate(() => JSON.stringify(BG.CupUI.c.matches.map((m) => [m.score, m.won]))), 'the tables went on without the person');
      await page.evaluate(() => BG.App.home()); friendly = await saved(); await page.click('#menu [data-go=cup]'); continue;
    }
    if (!watched && await page.$('.cu-m.now:not(.mine) .cu-on')) { // watch a live table for a while, then leave
      watched = true;
      await page.evaluate(() => { const b = [...document.querySelectorAll('.cu-m.now:not(.mine)')].find((x) => x.querySelector('.cu-on')); b.click(); });
      await page.waitForTimeout(200); if (await page.evaluate(() => !BG.CupUI.watching)) { notes.push('the table was over before it could be watched'); continue; }
      await page.click('[data-a=speed]'); await page.click('[data-a=speed]'); await page.waitForFunction(() => !BG.CupUI.watching || BG.CupUI.watching.i > 4 || BG.CupUI.watching.k > 0, null, { timeout: 20000 }).catch(() => errors.push('the watched match did not move'));
      for (const a of ['play', 'prev', 'prev', 'next', 'play', 'skip']) await page.click(`[data-a=${a}]`);
      await page.waitForTimeout(600); const drift = await page.evaluate(() => { const w = BG.CupUI.watching, v = BG.App.play.view; return !!w && [0, 1].some((q) => v.stacks[q].slice(0, 25).reduce((n, x) => n + x.length, 0) > 15); }); ok(errors, !drift, 'the board of a watched match is wrong');
      await page.evaluate(() => BG.CupUI.watching && BG.CupUI.watching.exit()); continue;
    }
    const go = ['cup-play', 'cup-sum', 'cup-rush'].find((a) => s.act.includes(a));
    if (go === 'cup-rush') rushes++;
    if (go) await page.click(`#cu-act [data-go=${go}]`, { timeout: 3000 }).catch(() => {}); else await page.waitForTimeout(40);
  }
  const end = await page.evaluate(() => { const c = BG.CupUI.c, S = BG.Store; return c && c.over ? { sum: c.sum, cups: S.book.cups.length, rated: S.book.rated, size: JSON.stringify(c).length, games: c.matches.reduce((n, m) => n + m.games.length, 0), bad: c.matches.filter((m) => m.games.some((_, k) => { const r = BG.Cup.replay(c, m, k); return !r || BG.Cup.seats(m)[r.m.s.result.winner] !== m.games[k].w; })).length } : null; });
  ok(errors, end, 'the tournament never ended');
  if (end) {
    ok(errors, end.cups === 1, `the book has ${end.cups} tournaments`); ok(errors, !end.bad, 'a recorded game does not stand up to its dice'); ok(errors, end.rated > rating, 'the rating did not move');
    if (level === 'none') ok(errors, end.sum.place > 4, 'random moves did well?');
    await page.reload(); await page.waitForTimeout(500); ok(errors, await page.evaluate(() => BG.Store.book.cups.length === 1 && BG.CupUI.view === 'end'), 'a reload at the prize-giving went wrong');
    await page.click('[data-go=cup-done]'); ok(errors, await page.evaluate(() => BG.App.screen === 'home' && !BG.CupUI.c && !BG.Store.loadCup()), 'the tournament did not close');
    ok(errors, await saved() === friendly, 'the friendly match did not survive the tournament');
  }
  await browser.close();
  return { name: `${event} to ${length}, ${level === 'none' ? 'random moves' : level}`, line: end ? `finished ${end.sum.place}, ${end.games} games, ${reloads} reloads, ${rushes} rounds hurried, ${end.size} letters saved` : '', errors, notes };
}

const server = http.createServer((q, r) => fs.readFile(path.join(ROOT, q.url === '/' ? 'index.html' : decodeURIComponent(q.url.split('?')[0])), (e, d) => { r.writeHead(e ? 404 : 200, { 'Content-Type': TYPES[path.extname(q.url)] || 'text/html' }); r.end(d); }));
server.listen(+process.env.PORT || 0, async () => {
  const base = `http://localhost:${server.address().port}/`; let bad = 0;
  for (const [i, run] of RUNS.entries()) { const r = await tournament(base, run, i); if (r.errors.length) bad++; console.log(`${r.errors.length ? 'FAIL' : 'ok  '} ${r.name}: ${r.line}`, ...r.notes, ...r.errors); }
  server.close(); process.exit(bad ? 1 : 0);
});
