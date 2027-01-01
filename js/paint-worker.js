// Paints boards, checkers, dice and medals off the main thread. Talks only to painter.js.
/* global importScripts, FileReaderSync */
importScripts('geo.js', 'art.js');
const sheet = (w, h) => new OffscreenCanvas(w, h);
const KIND = {
  board: ([g, key, o]) => BG.Art.drawBoard(sheet(1, 1), g, key, o),
  table: (a) => BG.Art.table(sheet(1, 1), ...a),
  thumb: (a) => BG.Art.thumb(sheet(1, 1), ...a),
};
self.onmessage = async ({ data: { id, kind, args, url } }) => {
  try {
    const own = KIND[kind], c = own ? own(args) : BG.Art[kind](...args);
    if (url) { self.postMessage({ id, value: new FileReaderSync().readAsDataURL(await c.convertToBlob()) }); return; }
    let out = c;
    if (!own) { out = sheet(c.width, c.height); out.getContext('2d').drawImage(c, 0, 0); } // the original stays here, in Art's own store
    const value = out.transferToImageBitmap();
    self.postMessage({ id, value }, [value]);
  } catch (e) { self.postMessage({ id, error: String((e && e.stack) || e) }); }
};
if (typeof OffscreenCanvas !== 'undefined' && sheet(2, 2).getContext('2d')) self.postMessage({ ready: true }); // silence sends painter.js back to the page
else self.postMessage({ no: true });
