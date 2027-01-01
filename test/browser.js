// Plays whole games through the real page, by clicking and dragging like a
// person, at several screen sizes. Not part of `npm test` because it needs
// Playwright:  npm i -g playwright && npx playwright install chromium
//              node test/browser.js [games per size]
// VIEW=3d plays them on the 3D board.
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
let pw;
for (const p of ['playwright', process.env.PLAYWRIGHT || '', path.join(process.execPath, '../../lib/node_modules/playwright')]) { try { pw = pw || require(p); } catch (_) { /* try the next place */ } }
if (!pw) { console.error('Playwright is not installed.'); process.exit(2); }
const ROOT = path.join(__dirname, '..'), GAMES = +process.argv[2] || 1, VIEW = process.env.VIEW || '2d';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const pick = (a) => a[Math.floor(Math.random() * a.length)];

const look = () => { // runs in the page
  const p = BG.App.play, s = p.m && p.m.s, on = (id) => { const e = document.getElementById(id); return !e.hidden && getComputedStyle(e).visibility !== 'hidden' ? e.textContent : ''; }, sheet = document.getElementById('sheet');
  const act = p.active(), spots = act ? p.m.legal().map((m) => { const v = p.view, t = s.turn, r = v.host.getBoundingClientRect(), a = v.key(m.from), z = v.key(m.to), n = v.stacks[t][a].length, k = v.stacks[t][z].length, A = v.slot(t, a, n - 1, n), Z = v.slot(t, z, k, k + 1); return [r.left + A.x, r.top + A.y, r.left + Z.x, r.top + Z.y]; }) : [];
  // The picture must always agree with the position.
  const drift = !p.busy && s ? [0, 1].some((q) => p.view.stacks[q].some((st, i) => st.length !== (i < 25 ? p.m.board[q * 25 + i] : 15 - [...p.m.board.slice(q * 25, q * 25 + 25)].reduce((x, y) => x + y, 0)))) : false;
  return { spots, drift, busy: p.busy, main: on('c-main'), undo: on('c-undo'), alt: on('c-alt'), over: sheet.open, card: [...document.querySelectorAll('#card [data-do]')].map((b) => b.dataset.do), phase: s && s.phase, key: JSON.stringify([s && s.board, s && s.phase, s && s.turn, s && s.left, p.busy]) };
};

async function play(base, w, h, touch) {
  const browser = await pw.chromium.launch(), ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch }), page = await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((view) => { if (!localStorage.getItem('backgammon.v2.settings')) localStorage.setItem('backgammon.v2.settings', JSON.stringify({ speed: 'instant', coach: 'off', view, last: { mode: 'bot', level: 'bibi', length: 0, cube: true, side: 'light' } })); }, VIEW);
  await page.goto(base);
  await page.click('[data-go=bot]');
  await page.click('[data-go=begin]');
  await page.waitForTimeout(1000);
  let games = 0, moves = 0, same = 0, last = '';
  const until = Date.now() + (VIEW === '3d' ? 400000 : 90000) * GAMES; // without a graphics card, 3D is drawn slowly
  while (games < GAMES && Date.now() < until) {
    const s = await page.evaluate(look);
    if (s.drift) { errors.push('the board on screen differs from the position'); break; }
    same = s.key === last ? same + 1 : 0; last = s.key;
    if (same > 250) { errors.push(`stuck: ${JSON.stringify(s)}`); break; }
    if (s.over) { games++; if (games < GAMES) await page.click('[data-go=next]'); } else if (s.card.includes('resign-ok')) await page.click('[data-do=resign-ok]');
    else if (s.spots.length) {
      const [x, y, x2, y2] = pick(s.spots);
      if (Math.random() < 0.35) { await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move((x + x2) / 2, (y + y2) / 2, { steps: 3 }); await page.mouse.move(x2, y2, { steps: 3 }); await page.mouse.up(); } else { await page.mouse.click(x, y); if (await page.evaluate(() => BG.App.play.sel !== null)) await page.mouse.click(x2, y2); }
      moves++;
    } else if (s.undo && Math.random() < 0.08) await page.click('#c-undo');
    else if (s.alt === 'Sure?' || (s.alt === 'Double' && Math.random() < 0.05)) await page.click('#c-alt'); // asked once more before a double is offered
    else if (s.main && !s.busy) await page.click(s.main.trim() === 'Take' && Math.random() < 0.3 ? '#c-alt' : '#c-main', { timeout: 2000 }).catch(() => {});
    await page.waitForTimeout(20);
  }
  if (games < GAMES && !errors.length) errors.push('ran out of time');
  if (!errors.length) errors.push(...await review(page));
  if (!errors.length) errors.push(...await retry(page));
  await browser.close();
  return { size: `${w}x${h}`, games, moves, errors };
}

// Opens the review of the game just played, steps to its end, and goes back.
async function review(page) {
  const bad = [];
  await page.click('[data-go=review]');
  await page.waitForSelector('.rp-mo', { timeout: 60000 });
  await page.click('.rp-go [data-a=start]');
  const n = await page.evaluate(() => BG.App.play.rev.rep.events.length);
  for (let i = 1; i < n; i++) await page.click('#rv-nav [data-a=next]');
  await page.waitForTimeout(200);
  const at = await page.evaluate(() => { const v = BG.App.play.rev, p = BG.App.play; return { at: v.at, words: document.getElementById('rv-say').innerText, same: [0, 1].every((q) => p.view.stacks[q].slice(0, 25).every((s, i) => s.length === v.board[q * 25 + i])) }; });
  if (at.at !== n - 1 || !at.words || !at.same) bad.push(`review ended wrongly: ${JSON.stringify(at)}`);
  await page.click('.rv-top [data-a=exit]');
  await page.waitForSelector('[data-go=next]', { timeout: 5000 }).catch(() => bad.push('leaving the review did not return to the result'));
  return bad;
}

// Opens a review from a fresh page, with no game played since, and tries a move again.
async function retry(page) {
  const bad = [];
  await page.evaluate(() => sessionStorage.clear()); // or the page would go back to the match
  await page.reload();
  await page.evaluate(() => { const g = BG.Store.games().pop(); BG.App.play.review(g, () => BG.App.home()); });
  await page.waitForSelector('.rp-mo', { timeout: 60000 });
  await page.click('.rp-go [data-a=start]');
  const mistake = await page.evaluate(async () => { const v = BG.App.play.rev, i = v.mine()[0]; if (i === undefined) return false; await v.go(i, false); v.action('retry'); return true; });
  if (!mistake) { console.log('     (no mistake to try again in this game)'); return bad; }
  await page.waitForFunction(() => BG.App.play.active(), null, { timeout: 5000 }).catch(() => bad.push('trying a move again did not start'));
  if (!bad.length) await page.evaluate(async () => { const p = BG.App.play; for (let l; p.active() && (l = p.m.legal()).length;) await p.go(l[0].from, l[0].to); }).catch((e) => bad.push(`trying a move again: ${e.message}`));
  return bad;
}

// Closing the page while the computer is moving must not spoil the match.
async function interrupted(base) {
  const browser = await pw.chromium.launch(), page = await browser.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base);
  await page.evaluate(() => { localStorage.setItem('backgammon.v2.settings', JSON.stringify({ speed: 'slow' })); });
  await page.reload();
  await page.evaluate(() => {
    const m = new BG.Match({ mode: 'bot', level: 'mei', length: 5 });
    m.s.log = [{ t: 'open', p: 1, tries: [[1, 2]] }]; m.s.phase = 'roll'; m.s.turn = 1; m.setDice([6, 3]);
    BG.App.enter(m);
  });
  await page.waitForFunction(() => BG.App.play.s.steps.length === 1, null, { timeout: 15000 });
  await page.reload();
  await page.waitForFunction(() => BG.App.play.m && BG.App.play.s.turn === 0, null, { timeout: 15000 }).catch(() => errors.push('the computer never finished its turn'));
  await browser.close();
  return { size: 'reload during the computer’s move', games: 1, moves: 1, errors };
}

const server = http.createServer((q, r) => fs.readFile(path.join(ROOT, q.url === '/' ? 'index.html' : decodeURIComponent(q.url.split('?')[0])), (e, d) => { r.writeHead(e ? 404 : 200, { 'Content-Type': TYPES[path.extname(q.url)] || 'text/html' }); r.end(d); }));
server.listen(0, async () => {
  const base = `http://localhost:${server.address().port}/`, out = await Promise.all([...[[844, 390, false], [390, 844, true], [1280, 800, false]].map((a) => play(base, ...a)), interrupted(base)]);
  server.close();
  for (const r of out) console.log(`${r.errors.length ? 'FAIL' : 'ok  '} ${r.size}: ${r.games} game(s), ${r.moves} moves`, ...r.errors);
  process.exit(out.some((r) => r.errors.length) ? 1 : 0);
});
