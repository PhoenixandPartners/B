// Runs the computer player off the main thread. Talks only to engine.js.
/* global importScripts */
importScripts('rules.js', 'brain.js', 'net.js');
self.onmessage = ({ data: { id, method, args } }) => {
  try {
    const f = BG.Net[method];
    self.postMessage({ id, value: typeof f === 'function' ? f(...args) : f });
  } catch (e) {
    self.postMessage({ id, error: String((e && e.stack) || e) });
  }
};
self.postMessage({ ready: true });
// Work out the bear-off table in small bites while nobody is asking for anything.
let known = 0;
const warm = () => { BG.Net.warm(++known); if (known < 15) setTimeout(warm, 60); };
setTimeout(warm, 1500);
