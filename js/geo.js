// Board geometry: where everything sits, in CSS pixels, for a given size.
// Shared by the artwork (which paints it) and the board view (which plays on it).
// Points are numbered from the viewer's side: index 0..23 = points 1..24.
(function (root) {
  function layout(w, h, { homeRight = true, tall = h > w, rail = 1 } = {}) {
    const fy = Math.round(rail * Math.min(26, Math.max(15, Math.min(w, h) * 0.042)));   // top/bottom rail, holds the point numbers
    const fx = tall ? 8 : Math.round(fy * 0.8);
    const barU = tall ? 0.9 : 1.15, trayU = tall ? 1.05 : 1.3, gutU = tall ? 0.12 : 0.22; // in column widths; gut = wood between field and tray
    const sides = tall ? 1 : 2;
    const cw = (w - 2 * fx) / (12 + barU + sides * (trayU + gutU));
    const ih = h - 2 * fy;
    const d = Math.min(cw * 0.95, ih / 10.6);
    const ph = Math.min(d * (tall ? 6.4 : 5.35), (ih - d * (tall ? 2.7 : 1.75)) / 2);
    const tray = { w: trayU * cw, h: ih }, gut = gutU * cw;
    const homeTrayX = homeRight ? w - fx - tray.w : fx;
    const cubeTrayX = homeRight ? fx : w - fx - tray.w;
    const hasCubeTray = sides === 2;
    let x = fx;
    if (homeRight ? hasCubeTray : true) x += tray.w + gut;
    const left = { x, y: fy, w: 6 * cw, h: ih };
    const bar = { x: left.x + left.w, y: fy, w: barU * cw, h: ih };
    const right = { x: bar.x + bar.w, y: fy, w: 6 * cw, h: ih };
    const points = [];
    for (let i = 0; i < 24; i++) {
      const top = i >= 12;
      let col = top ? i - 12 : 11 - i;                    // counted from the left with home on the right
      if (!homeRight) col = 11 - col;
      points.push({ x: (col < 6 ? left.x : right.x - 6 * cw) + (col + 0.5) * cw, top, y: top ? fy : fy + ih });
    }
    return {
      w, h, tall, homeRight, fx, fy, cw, d, ph, left, right, bar, points,
      tray: { x: homeTrayX, y: fy, w: tray.w, h: ih },    // borne-off checkers: viewer's in the bottom half
      cubeTray: hasCubeTray ? { x: cubeTrayX, y: fy, w: tray.w, h: ih } : null,
      cx: bar.x + bar.w / 2, cy: h / 2,
    };
  }
  const api = { layout };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else (root.BG = root.BG || {}).Geo = api;
})(typeof self !== 'undefined' ? self : globalThis);
