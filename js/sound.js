// All sound is synthesised, so there is nothing to download. A checker is a
// short knock: a click of noise plus two or three damped wooden resonances.
(function (root) {
  let ac = null, out = null, noise = null;
  const S = { on: true, volume: 0.7 };

  function ready() {
    if (!S.on) return false;
    if (!ac) {
      const C = root.AudioContext || root.webkitAudioContext;
      if (!C) return false;
      try { ac = new C(); } catch (_) { return false; }
      const comp = ac.createDynamicsCompressor();
      out = ac.createGain(); out.connect(comp); comp.connect(ac.destination);
      noise = ac.createBuffer(1, ac.sampleRate * 0.5, ac.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ac.state === 'suspended') ac.resume().catch(() => {});
    out.gain.value = S.volume * 2.6;
    return true;
  }
  function burst(t, dur, freq, q, gain) {
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = noise; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random() * 0.3, dur + 0.02);
  }
  function ring(t, freq, dur, gain, type = 'sine') {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(freq * 1.03, t); o.frequency.exponentialRampToValueAtTime(freq, t + 0.03);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0006, t + dur);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.03);
  }
  const knock = (t, v = 1, pitch = 1) => {
    burst(t, 0.018, 3400 * pitch, 0.8, 0.5 * v);
    burst(t, 0.05, 900 * pitch, 1.6, 0.42 * v);
    ring(t, 410 * pitch, 0.075, 0.22 * v); ring(t, 197 * pitch, 0.11, 0.26 * v);
  };
  const SOUNDS = {
    place: (t, v) => knock(t, 0.8 * v, 0.94 + Math.random() * 0.14),
    hit: (t, v) => { knock(t, 1.25 * v, 0.82); knock(t + 0.055, 0.6 * v, 1.25); },
    off: (t, v) => { knock(t, 0.6 * v, 1.3); ring(t, 1180, 0.09, 0.05 * v); },
    shake: (t, v) => { // dice in the cup, then out across the board
      for (let i = 0; i < 6; i++) burst(t + i * 0.045 + Math.random() * 0.015, 0.022, 2300 + Math.random() * 1500, 2.2, 0.2 * v);
      for (const [d, g] of [[0.36, 0.55], [0.43, 0.5], [0.53, 0.36], [0.59, 0.3], [0.69, 0.18]]) { burst(t + d, 0.03, 1900 + Math.random() * 700, 1.4, g * v); ring(t + d, 640 + Math.random() * 160, 0.04, 0.09 * v); }
    },
    rattle: (t, v) => { for (let i = 0; i < 4; i++) burst(t + i * 0.04 + Math.random() * 0.015, 0.02, 2300 + Math.random() * 1500, 2.2, 0.16 * v); }, // leaving the cup; the 3D board then plays one `die` for each real knock
    die: (t, v) => { burst(t, 0.03, 1900 + Math.random() * 900, 1.4, 0.55 * v); ring(t, 620 + Math.random() * 220, 0.04, 0.1 * v); },
    cube: (t, v) => { knock(t, v, 0.62); knock(t + 0.12, 0.5 * v, 0.7); },
    tick: (t, v) => burst(t, 0.014, 2600, 1.2, 0.4 * v),
    win: (t, v) => [523.3, 659.3, 784, 1046.5].forEach((f, i) => { ring(t + i * 0.1, f, 0.7, 0.12 * v, 'triangle'); ring(t + i * 0.1, f * 2, 0.4, 0.03 * v); }),
    lose: (t, v) => [392, 349.2, 293.7].forEach((f, i) => ring(t + i * 0.16, f, 0.6, 0.1 * v, 'triangle')),
  };
  S.play = (name, v = 1) => { if (SOUNDS[name] && ready()) SOUNDS[name](ac.currentTime + 0.005, v); };
  S.wake = ready; // browsers only allow sound after a touch or key press
  S.sounds = SOUNDS;
  (root.BG = root.BG || {}).Sound = S;
})(self);
