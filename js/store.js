// What is remembered between visits: choices, the match in progress, results.
// Storage can be missing or refuse (private windows); the game works without it.
(function (root) {
  const KEY = 'backgammon.v2.';
  const DEFAULTS = {
    board: 'walnut', set: null, moves: 'choose', confirm: true, speed: 'normal', autoRoll: false, forced: true,
    coach: 'off', numbers: true, homeRight: true, glow: true, sound: true, volume: 0.7, buzz: true, flip: false,
    last: { mode: 'bot', level: null, length: 5, cube: true, side: 'light' },
  };
  const get = (k) => { try { return JSON.parse(localStorage.getItem(KEY + k)); } catch (_) { return null; } };
  const put = (k, v) => { try { if (v === null) localStorage.removeItem(KEY + k); else localStorage.setItem(KEY + k, JSON.stringify(v)); return true; } catch (_) { return false; } };

  const saved = get('settings');
  const settings = { ...DEFAULTS, ...saved, last: { ...DEFAULTS.last, ...(saved && saved.last) } };
  if (!saved) { try { const old = localStorage.getItem('backgammon.boardStyle'); if (old) settings.board = old; } catch (_) { /* first version's choice */ } }

  const blank = () => ({ games: [], dice: { you: [0, 0, 0, 0, 0, 0], them: [0, 0, 0, 0, 0, 0], youRolls: 0, themRolls: 0, youDoubles: 0, themDoubles: 0 } });
  const stats = { ...blank(), ...get('stats') };

  const Store = {
    settings, stats,
    set(k, v) { settings[k] = v; put('settings', settings); },
    saveMatch(s) { put('match', s); },
    loadMatch() { const s = get('match'); return s && s.v === 1 && s.phase ? s : null; },
    // One finished game against the computer. `perf` arrives later, when the review is done.
    addGame(g, rolls, you) {
      stats.games.push(g);
      if (stats.games.length > 1000) stats.games.shift();
      for (const [p, a, b] of rolls) {
        const w = p === you ? 'you' : 'them', d = stats.dice;
        d[w][a - 1]++; d[w][b - 1]++; d[w + 'Rolls']++; if (a === b) d[w + 'Doubles']++;
      }
      put('stats', stats);
    },
    saveStats() { put('stats', stats); },
    clearStats() { Object.assign(stats, blank()); put('stats', stats); },
  };
  (root.BG = root.BG || {}).Store = Store;
})(self);
