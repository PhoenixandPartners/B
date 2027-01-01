// The one place the page asks for pictures. They are painted in a Worker
// (js/paint-worker.js), so turning the phone or opening Boards never makes the
// page wait; whatever was there stays, stretched, until the new picture is
// ready. Where no Worker can start (opened from disk, an old browser) the same
// pictures are painted on the page, one at a time, while nothing else is going on.
(function (root) {
  const { Art } = root.BG;
  const here = typeof document !== 'undefined' && document.currentScript ? document.currentScript.src : '';
  const queue = [], flying = new Map();
  let worker = null, onPage = false, nextId = 1, idle = false;

  // ---- pictures kept: every small one, and the last few boards (one for each way up, and then some)
  const kept = new Map(), LIMIT = { url: 260, small: 120, big: 5 };
  const sort = (j) => (j.url ? 'url' : j.kind === 'board' || j.kind === 'table' ? 'big' : 'small');
  function keep(j, v) {
    const s = sort(j), same = [...kept].filter(([, x]) => x.s === s);
    if (same.length >= LIMIT[s]) { const [k, x] = same[0]; kept.delete(k); if (s === 'big' && x.v.close) x.v.close(); } // the big ones are megabytes: do not wait for the garbage collector
    kept.set(j.key, { s, v });
  }

  // Ask for a picture. `use(picture)` is called at once if it is there already, otherwise when it has been
  // painted, unless `live()` has become false by then. Pictures come as an address for CSS (url) or to draw.
  function want(kind, args, use, { url = false, live = () => true, soon = true } = {}) {
    const key = kind + (url ? '@' : ':') + JSON.stringify(args), have = kept.get(key);
    if (have) { kept.delete(key); kept.set(key, have); use(have.v); return; }
    const same = queue.concat([...flying.values()]).find((j) => j.key === key);
    if (same) { same.uses.push({ use, live }); if (soon) same.soon = true; return; }
    queue.push({ key, kind, args, url, soon, uses: [{ use, live }] });
    pump();
  }
  function next() {
    while (queue.length) {
      const i = Math.max(0, queue.findIndex((j) => j.soon)), [j] = queue.splice(i, 1);
      if (j.uses.some((u) => u.live())) return j;
    }
    return null;
  }
  function pump() {
    if (worker) {
      while (flying.size < 2) { const j = next(); if (!j) return; j.id = nextId++; flying.set(j.id, j); worker.postMessage({ id: j.id, kind: j.kind, args: j.args, url: j.url }); }
    } else if (onPage && !idle && queue.length) {
      idle = true;
      const go = () => { idle = false; const j = next(); if (j) { done(j, paint(j)); pump(); } };
      if (root.requestIdleCallback) root.requestIdleCallback(go, { timeout: 400 }); else setTimeout(go, 16);
    }
  }
  function paint({ kind, args, url }) {
    const c = kind === 'board' ? Art.drawBoard(document.createElement('canvas'), ...args) : kind === 'table' || kind === 'thumb' ? Art[kind](document.createElement('canvas'), ...args) : Art[kind](...args);
    return url ? c.toDataURL() : c;
  }
  function done(j, v) {
    keep(j, v);
    for (const u of j.uses) if (u.live()) u.use(v);
  }

  function alone() { // no worker: the page paints for itself
    if (onPage) return;
    onPage = true;
    if (worker) { worker.terminate(); worker = null; }
    queue.unshift(...flying.values()); flying.clear();
    pump();
  }
  function start() {
    let w;
    try { w = new Worker(here ? new URL('paint-worker.js', here).href : 'paint-worker.js'); } catch (_) { alone(); return; }
    const late = setTimeout(alone, 8000);
    w.onmessage = ({ data }) => {
      if (onPage) return;
      if (data.ready) { clearTimeout(late); worker = w; pump(); return; }
      if (data.no) { clearTimeout(late); alone(); return; }
      const j = flying.get(data.id);
      flying.delete(data.id);
      if (j) { if (data.error) done(j, paint(j)); else done(j, data.value); }
      pump();
    };
    w.onerror = (e) => { if (e.preventDefault) e.preventDefault(); clearTimeout(late); w.terminate(); worker = null; alone(); };
  }

  // ---- what the page does with them
  const ready = (src, then) => { const im = new Image(); im.src = src; (im.decode ? im.decode() : Promise.resolve()).then(then, then); }; // decoded first, or the old picture would blink out before the new one is in
  const Painter = {
    want,
    get waiting() { return queue.length + flying.size; },
    get where() { return worker ? 'worker' : onPage ? 'page' : 'starting'; },
    // A CSS variable or property of `e` that shows a picture.
    style(e, name, kind, args, live = () => true) {
      const mine = (e.coats = e.coats || {}), job = (mine[name] = {}), now = () => mine[name] === job && live();
      want(kind, args, (src) => ready(src, () => { if (now()) e.style.setProperty(name, `url(${src})`); }), { url: true, live: now });
    },
    // A whole canvas. Its size on the page is the caller's business.
    canvas(c, kind, args, { live = () => true, soon = true } = {}) {
      const job = (c.coat = {}), now = () => c.coat === job && live();
      want(kind, args, (p) => { c.width = p.width; c.height = p.height; c.getContext('2d').drawImage(p, 0, 0); c.classList.add('painted'); }, { live: now, soon });
    },
    // Everything the board view shows, for its present size and look.
    dress(v, g, dpr) {
      const A = Painter, st = v.host, d = Math.round(g.d), e = document.documentElement;
      A.canvas(v.surface, 'board', [g, v.look.board, { dpr, numbers: v.look.numbers }]);
      for (const p of [0, 1]) {
        const s = v.sides[p];
        e.style.setProperty(`--bare${p}`, s ? '#20242f' : '#ece7dc'); // a plain disc, for the moment before the first picture
        A.style(e, `--face${p}`, 'checker', [v.set, s, d, { dpr }]); // on the root: the name plates show it too
        A.style(st, `--edge${p}`, 'checkerEdge', [v.set, s, v.ew, Math.ceil(v.et), { dpr }]);
        for (let n = 1; n <= 6; n++) A.style(st, `--die${p}${n}`, 'die', [v.set, s, n, v.ds, { dpr }]);
      }
    },
  };
  start();
  root.BG.Painter = Painter;
})(self);
