// Gives a real page (Playwright) the database of fakedb.js in place of the platform's.
// The page sees window.claude.use('db' | 'user'); every read, write and listener goes to a
// Client in node, so two pages with different ids share one World under its access rules.
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const { Client } = require('./fakedb.js');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };
const serve = (root, port = 0) => new Promise((ok) => {
  const s = http.createServer((q, r) => { let f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html'; fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); r.end(e ? '' : d); }); });
  s.listen(port, '127.0.0.1', () => ok(s));
});

function inPage({ uid, names, none, slow }) { // runs before the page's own scripts. none: 'local' no platform at all, 'db' no database, 'user' signed out
  if (none === 'local') return;
  const heard = {}; let n = 0;
  window.__heard = (id, ok, v) => { const l = heard[id]; if (l) (ok ? l[0](snap(v)) : l[1] && l[1](Object.assign(new Error(v), { code: v }))); };
  const freeze = (x) => { if (x && typeof x === 'object') { Object.freeze(x); Object.values(x).forEach(freeze); } return x; };
  const one = (d) => ({ id: d.id, exists: d.exists, data: () => freeze(d.data), metadata: d.metadata }), snap = (v) => (v.docs ? { ...v, docs: v.docs.map(one) } : one(v));
  const call = async (...a) => { const r = await window.__db(...a); if (r && r.error) throw Object.assign(new Error(r.error), { code: r.error }); return r; };
  const listen = (q, next, error) => { const id = `${++n}`; heard[id] = [next, error]; window.__listen(id, q); return () => { delete heard[id]; window.__unlisten(id); }; };
  const query = (q) => ({ where: (...w) => query({ ...q, where: [...q.where, w] }), orderBy: (k, d = 'asc') => query({ ...q, order: [k, d] }), limit: (m) => query({ ...q, n: m }), get: async () => snap(await call('get', q)), onSnapshot: (f, e) => listen(q, f, e) });
  const strict = (d) => JSON.parse(JSON.stringify(d, (k, v) => { if (v === undefined) throw new Error(`undefined at ${k}`); return v; }));
  const db = {
    doc: (p) => ({ id: p.split('/').pop(), path: p, get: async () => snap(await call('get', { doc: p })), set: async (d) => { await call('set', { doc: p }, strict(d)); }, update: async (d) => { await call('update', { doc: p }, strict(d)); }, delete: async () => { await call('delete', { doc: p }); }, onSnapshot: (f, e) => listen({ doc: p }, f, e) }),
    collection: (p) => query({ col: p, where: [], order: null, n: 0 }),
  };
  const user = { id: async () => uid, profiles: async (ids) => Object.fromEntries(ids.map((i) => [i, { name: names[i] || null }])) };
  window.claude = { use: async (what) => { if (slow) await new Promise((r) => setTimeout(r, slow)); return none === what ? null : what === 'db' ? db : what === 'user' ? user : null; } };
}

// One person's browser. o: {world, uid (null: the platform gives no id), names, client: options for Client, none, slow, context, init}
async function visitor(browser, o) {
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, ...o.context }), me = { ctx, uid: o.uid, errors: [] };
  const client = me.client = new Client(o.world, o.uid, o.client);
  const plain = (s) => (s.docs ? { empty: s.empty, size: s.size, metadata: s.metadata, docs: s.docs.map(plain) } : { id: s.id, exists: s.exists, data: s.exists ? s.data() : null, metadata: s.metadata });
  const ref = (q) => { if (q.doc) return client.db.doc(q.doc); let c = client.db.collection(q.col); for (const w of q.where) c = c.where(...w); if (q.order) c = c.orderBy(...q.order); return q.n ? c.limit(q.n) : c; };
  me.open = async (page) => {
    page = page || await ctx.newPage(); me.page = page;
    let offs = new Map(), age = 0;
    page.on('pageerror', (e) => me.errors.push(`${e.message} ${(e.stack || '').split('\n').slice(1, 3).join(' ')}`));
    page.on('console', (m) => { if (m.type() === 'error') me.errors.push(m.text()); });
    page.on('framenavigated', (f) => { if (f === page.mainFrame()) { age++; for (const off of offs.values()) off(); offs = new Map(); } }); // what the last page listened to is gone with it
    page.on('close', () => { for (const off of offs.values()) off(); });
    await page.exposeFunction('__db', async (what, q, d) => { try { const r = ref(q); if (what === 'get') return plain(await r.get()); await (what === 'delete' ? r.delete() : r[what](d)); return null; } catch (e) { return { error: e.code || e.message }; } });
    await page.exposeFunction('__listen', (id, q) => { const mine = age, tell = (ok, v) => { if (mine === age) page.evaluate(([i, k, x]) => window.__heard && window.__heard(i, k, x), [id, ok, v]).catch(() => {}); }; offs.set(id, ref(q).onSnapshot((s) => tell(true, plain(s)), (e) => tell(false, e.code))); });
    await page.exposeFunction('__unlisten', (id) => { const f = offs.get(id); if (f) f(); offs.delete(id); });
    await page.addInitScript(inPage, { uid: o.uid, names: o.names || {}, none: o.none, slow: o.slow });
    if (o.init) await page.addInitScript(o.init);
    return page;
  };
  await me.open();
  return me;
}
module.exports = { serve, visitor };
