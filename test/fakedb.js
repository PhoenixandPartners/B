// A stand-in for the platform's shared database, for tests only. It keeps the access rules the
// page relies on (everyone reads players/, each writes only below players/<own id>/ unless they are an Editor, and
// data/users/<id>/ belongs to that person alone), answers late, and can be told to misbehave.
const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
const freeze = (x) => { if (x && typeof x === 'object') { Object.freeze(x); Object.values(x).forEach(freeze); } return x; };
const fail = (code, message = code) => Object.assign(new Error(message), { code });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function check(x, inList = false) { // what the real one would not store
  if (x === undefined || typeof x === 'function' || (typeof x === 'number' && !Number.isFinite(x))) throw fail('bad_value', 'This value cannot be stored.');
  if (Array.isArray(x)) { if (inList) throw fail('bad_value', 'A list inside a list cannot be stored.'); x.forEach((y) => check(y, true)); } else if (x && typeof x === 'object') Object.values(x).forEach((y) => check(y));
}

class World {
  constructor() { this.docs = new Map(); this.clients = new Set(); this.writes = []; this.n = 0; }
  get(path) { return clone(this.docs.get(path)); }
  // Put something there without asking anybody: what a tampering client would do with its own documents.
  force(path, data) { if (data === null) this.docs.delete(path); else this.docs.set(path, clone(data)); this.tell(path); }
  commit(uid, path, data) {
    this.writes.push({ uid, path, json: data === null ? null : JSON.stringify(data) });
    if (data === null) this.docs.delete(path); else this.docs.set(path, clone(data));
    this.tell(path);
  }
  tell(path) { for (const c of this.clients) c.notice(path); }
  query(q) {
    let out = [...this.docs].filter(([p]) => p.startsWith(q.path + '/') && !p.slice(q.path.length + 1).includes('/')).map(([p, d]) => ({ id: p.split('/').pop(), d }));
    for (const [k, op, v] of q.where) out = out.filter((x) => ({ '==': x.d[k] === v, '<': x.d[k] < v, '>': x.d[k] > v })[op]);
    if (q.order) out = out.filter((x) => x.d[q.order[0]] !== undefined).sort((a, b) => (a.d[q.order[0]] < b.d[q.order[0]] ? -1 : 1) * (q.order[1] === 'desc' ? -1 : 1));
    return clone(q.n ? out.slice(0, q.n) : out);
  }
}

class Client {
  // delay() gives milliseconds. admin: an Editor. uid null: somebody the platform gives no id. offline, refuse (writes), hang (share of writes never answered), stale (an old copy comes first), mute (no live updates).
  constructor(world, uid, o = {}) { Object.assign(this, { world, uid, delay: () => 1, offline: false, refuse: false, hang: 0, stale: false, mute: false }, o); this.listeners = new Set(); this.cache = new Map(); world.clients.add(this); this.db = this.make(); }
  close() { this.dead = true; this.listeners.clear(); this.world.clients.delete(this); }
  wait() { return sleep(this.delay()); }
  mayRead(path) { const [a, b, c] = path.split('/'); return a === 'players' || (a === 'data' && b === 'users' && c === this.uid); }
  mayWrite(path) { const [a, b, c] = path.split('/'); return (a === 'players' && (b === this.uid || !!this.admin)) || (a === 'data' && b === 'users' && c === this.uid); }
  one(path, cached) { const d = cached ? clone(this.cache.get(path)) : this.world.get(path); if (!cached) this.cache.set(path, clone(d)); return { id: path.split('/').pop(), exists: d !== undefined, data: () => freeze(d), metadata: { fromCache: !!cached, hasPendingWrites: false } }; }
  many(q, cached) { const list = cached ? clone(this.cache.get(q.key)) || [] : this.world.query(q); if (!cached) this.cache.set(q.key, clone(list)); return { empty: !list.length, size: list.length, docs: list.map((x) => ({ id: x.id, exists: true, data: () => freeze(x.d) })), metadata: { fromCache: !!cached, hasPendingWrites: false } }; }
  read(path, f) { return this.wait().then(() => { if (this.offline) throw fail('unavailable'); if (!this.mayRead(path)) throw fail('permission_denied'); return f(); }); }
  async put(path, data) {
    if (data !== null) { check(data); if (JSON.stringify(data).length > 256 * 1024) throw fail('bad_value', 'Too large.'); }
    await this.wait();
    if (this.dead) throw fail('unavailable');
    if (this.offline) { if (this.offline === 'hang') return new Promise(() => {}); throw fail('unavailable'); }
    if (this.refuse || !this.mayWrite(path)) throw fail('invalid_argument', 'Writing here is not allowed.');
    if (this.hang && Math.random() < this.hang) { if (Math.random() < 0.5) this.world.commit(this.uid, path, data); throw fail('unavailable', 'The answer was lost.'); }
    this.world.commit(this.uid, path, data);
    await this.wait();
    return undefined;
  }
  // Every listener gets its news in order, but each at its own pace.
  listen(key, covers, make, next, error) {
    const l = { covers, next, error, queue: Promise.resolve(), make };
    l.send = (cached) => { l.queue = l.queue.then(async () => { const s = this.mute && !cached ? null : make(cached); await this.wait(); if (this.listeners.has(l) && s && (!this.offline || cached)) next(s); }); };
    this.listeners.add(l);
    if (!this.mayRead(key)) { this.wait().then(() => { if (this.listeners.delete(l) && error) error(fail('permission_denied')); }); return () => {}; }
    if (this.stale) l.send(true);
    l.send(false);
    return () => this.listeners.delete(l);
  }
  notice(path) { if (this.offline || this.mute) return; for (const l of this.listeners) if (l.covers(path)) l.send(false); }
  online() { this.offline = false; for (const l of this.listeners) l.send(false); }
  breakListeners() { for (const l of [...this.listeners]) { this.listeners.delete(l); if (l.error) l.error(fail('unavailable')); } } // an error ends a listener for good
  make() {
    const parts = (p) => p.split('/').filter(Boolean).length, me = this;
    const query = (q) => ({
      where: (k, op, v) => query({ ...q, where: [...q.where, [k, op, v]] }), orderBy: (k, d = 'asc') => query({ ...q, order: [k, d] }), limit: (n) => query({ ...q, n }),
      get: () => me.read(q.path, () => me.many({ ...q, key: JSON.stringify(q) }, false)),
      onSnapshot: (next, error) => me.listen(q.path, (p) => p.startsWith(q.path + '/'), (cached) => me.many({ ...q, key: JSON.stringify(q) }, cached), next, error),
    });
    return {
      doc: (p) => {
        if (parts(p) % 2) throw fail('bad_path', `Not a document: ${p}`);
        return { id: p.split('/').pop(), path: p, get: () => me.read(p, () => me.one(p, false)), set: (d) => me.put(p, clone2(d)), update: (d) => me.put(p, { ...me.world.get(p), ...d }), delete: () => me.put(p, null), onSnapshot: (next, error) => me.listen(p, (q) => q === p, (cached) => me.one(p, cached), next, error) };
      },
      collection: (p) => { if (!(parts(p) % 2)) throw fail('bad_path', `Not a collection: ${p}`); return query({ path: p, where: [], order: null, n: 0 }); },
    };
  }
}
function clone2(d) { check(d); return clone(d); } // as it was at the moment of writing

module.exports = { World, Client, sleep };
