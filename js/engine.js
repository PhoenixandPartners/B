// Browser front door to BG.Net: Engine.call('rank', board, ...) -> Promise.
// Work happens in a Worker; where none can start (opened from disk, say) the
// same code runs on the page in small gaps between frames.
(function (root) {
  const here = typeof document !== 'undefined' && document.currentScript ? document.currentScript.src : '';
  const file = (name) => (here ? new URL(name, here).href : name);
  const queue = [];
  let worker = null, onPage = false, busy = null, nextId = 1, started, failed;
  const ready = new Promise((resolve, reject) => { started = resolve; failed = reject; });

  function send(method, args, urgent) {
    return new Promise((resolve, reject) => {
      const job = { id: nextId++, method, args, urgent, resolve, reject };
      // Urgent jobs go ahead of background ones but keep their own order.
      let at = queue.length;
      if (urgent) { at = queue.findIndex((q) => !q.urgent); if (at < 0) at = queue.length; }
      queue.splice(at, 0, job);
      pump();
    });
  }
  function pump() {
    if (busy || !queue.length || !(worker || onPage)) return;
    busy = queue.shift();
    if (worker) { worker.postMessage({ id: busy.id, method: busy.method, args: busy.args }); return; }
    setTimeout(() => {
      const f = root.BG.Net[busy.method];
      let value, error;
      try { value = typeof f === 'function' ? f(...busy.args) : f; } catch (e) { error = String((e && e.stack) || e); }
      settle(value, error);
    }, 0);
  }
  function settle(value, error) {
    const job = busy;
    busy = null;
    if (job) { if (error) job.reject(new Error(error)); else job.resolve(value); }
    pump();
  }

  const script = (name) => new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = file(name); s.onload = resolve; s.onerror = () => reject(new Error('could not load ' + name));
    document.head.appendChild(s);
  });
  let fell = false;
  async function fallBack() {
    if (fell) return;
    fell = true;
    if (worker) worker.terminate();
    worker = null;
    if (busy) { queue.unshift(busy); busy = null; }
    try {
      const BG = root.BG = root.BG || {};
      if (!BG.Rules) await script('rules.js');
      if (!BG.BRAIN) await script('brain.js');
      if (!BG.Net) await script('net.js');
      else BG.Net.load(BG.BRAIN);
      onPage = true; started('page'); pump();
      let known = 0; // the bear-off table, in bites, as js/worker.js does
      const warm = () => { root.BG.Net.warm(++known); if (known < 15) setTimeout(warm, 200); };
      setTimeout(warm, 2500);
    } catch (e) {
      const waiting = queue.splice(0);
      waiting.forEach((j) => j.reject(e));
      failed(e); // so the page can say that the computer player is missing
    }
  }

  function start() {
    let w;
    try { w = new Worker(file('worker.js')); } catch (e) { fallBack(); return; }
    const timer = setTimeout(fallBack, 20000);
    w.onmessage = ({ data }) => {
      if (fell) return;
      if (data.ready) { clearTimeout(timer); worker = w; started('worker'); pump(); return; }
      if (busy && data.id === busy.id) settle(data.value, data.error);
    };
    w.onerror = (e) => { if (e.preventDefault) e.preventDefault(); clearTimeout(timer); w.terminate(); fallBack(); };
  }
  start();

  (root.BG = root.BG || {}).Engine = {
    ready,
    call: (method, ...args) => send(method, args, false),
    urgent: (method, ...args) => send(method, args, true),
    get idle() { return !busy && !queue.length; },
    get where() { return worker ? 'worker' : onPage ? 'page' : null; },
  };
})(typeof self !== 'undefined' ? self : globalThis);
