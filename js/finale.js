// The moment after a win: fifteen checkers of the winner's colour rise from the
// tray and form an arch over the board, with the result under it. It takes under
// two seconds at normal speed, a tap skips it, and there is none of it with
// reduced motion or instant speed.
(function (root) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const Finale = {
    async win(view, p, text) {
      if (!view.speed || matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden) return;
      const stage = view.host.closest('#play'), S = stage.getBoundingClientRect(), B = view.host.getBoundingClientRect(), T = view.keys[25].getBoundingClientRect(); // keys[25] lies over the tray
      const box = document.createElement('div'), cx = B.left + B.width / 2 - S.left, cy = B.top + B.height / 2 - S.top, r = Math.min(B.width * 0.37, B.height * 0.37), d = Math.min(view.g.d, (Math.PI * r) / 15);
      box.className = 'finale'; box.setAttribute('aria-hidden', 'true'); // the result sheet says it to screen readers
      Object.assign(box.style, { left: B.left - S.left + 'px', top: B.top - S.top + 'px', width: B.width + 'px', height: B.height + 'px' });
      const say = document.createElement('b'); say.textContent = text; say.style.maxWidth = r * 1.66 + 'px'; say.style.fontSize = `calc(${Math.max(24, r * 0.31)}px / var(--tz, 1))`; box.append(say);
      const k = Math.min(1.2, view.speed), from = { x: T.left + T.width / 2 - S.left - cx, y: (view.viewer === p ? T.bottom - T.height * 0.25 : T.top + T.height * 0.25) - S.top - cy };
      for (let i = 0; i < 15; i++) {
        const e = document.createElement('i'), a = Math.PI * (1 - i / 14), x = Math.cos(a) * r, y = r * 0.36 - Math.sin(a) * r, at = (x, y, s) => `translate(${x}px,${y}px) scale(${s})`;
        Object.assign(e.style, { width: d + 'px', height: d + 'px', margin: `${-d / 2}px`, backgroundImage: `var(--face${p})`, transform: at(x, y, 1) });
        box.append(e);
        e.animate([{ transform: at(from.x, from.y, 0.7), opacity: 0 }, { opacity: 1, offset: 0.15 }, { transform: at((from.x + x) / 2, Math.min(from.y, y) - r * 0.5, 1.25), offset: 0.55 }, { transform: at(x, y, 1) }], { duration: 620 * k, delay: (14 - i) * 26 * k, easing: 'cubic-bezier(.3,.1,.3,1)', fill: 'backwards' });
      }
      say.animate([{ opacity: 0, transform: 'translate(-50%,-50%) translateY(14px) scale(.94)' }, { opacity: 1, transform: 'translate(-50%,-50%)' }], { duration: 380 * k, delay: 420 * k, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
      stage.append(box);
      let skip; const tapped = new Promise((ok) => { skip = ok; addEventListener('pointerdown', ok, { once: true }); addEventListener('keydown', ok, { once: true }); });
      await Promise.race([wait(1000 * k + 850), tapped]);
      removeEventListener('pointerdown', skip); removeEventListener('keydown', skip);
      box.classList.add('gone'); setTimeout(() => box.remove(), 260); // it fades while the sheet rises
    },
  };
  root.BG.Finale = Finale;
})(self);
