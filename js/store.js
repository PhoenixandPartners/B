// What is remembered between visits: choices, the match in progress, results.
// Storage can be missing or refuse (private windows); the game works without it.
// Published as a Claude artifact, the same things are also kept in the player's
// own private corner of the page's database, so they outlive a cleared browser
// and follow the player from phone to computer.
(function (root) {
  const KEY = 'backgammon.v2.';
  const DEFAULTS = {
    board: 'walnut', set: null, view: '2d', moves: 'choose', confirm: true, speed: 'normal', autoRoll: false, forced: true,
    coach: 'off', numbers: true, homeRight: true, glow: true, sound: true, volume: 0.7, buzz: true, flip: false,
    last: { mode: 'bot', level: null, length: 5, cube: false, side: 'light' },
  };
  const get = (k) => { try { return JSON.parse(localStorage.getItem(KEY + k)); } catch (_) { return null; } };
  const put = (k, v) => { try { if (v === null) localStorage.removeItem(KEY + k); else localStorage.setItem(KEY + k, JSON.stringify(v)); return true; } catch (_) { return false; } };

  const stamps = { progress: 0, match: 0, cup: 0, ...get('stamps') };
  const touch = (doc) => { stamps[doc] = Date.now(); put('stamps', stamps); push(doc); };

  const saved = get('settings');
  const settings = { ...DEFAULTS, ...saved, last: { ...DEFAULTS.last, ...(saved && saved.last) } };
  if (!saved) { try { const old = localStorage.getItem('backgammon.boardStyle'); if (old) settings.board = old; } catch (_) { /* first version's choice */ } }

  const blank = () => ({ games: [], dice: { you: [0, 0, 0, 0, 0, 0], them: [0, 0, 0, 0, 0, 0], youRolls: 0, themRolls: 0, youDoubles: 0, themDoubles: 0 } });
  const stats = { ...blank(), ...get('stats') };

  const T = root.BG.Trophies, book = { ...T.blank(), ...get('trophies') };

  const Store = {
    settings, stats, book,
    saveBook() { put('trophies', book); touch('progress'); },
    onSync: null, // called when something newer arrived from another device
    set(k, v) { settings[k] = v; put('settings', settings); touch('progress'); },
    saveMatch(s) { put('match', s); match = s; touch('match'); },
    loadMatch() { const s = get('match'); return s && s.v === 1 && s.phase ? s : null; },
    // The tournament in progress has a place of its own, so it and a friendly match never touch
    // each other. `soft` is for the small steps of the other tables: kept here, not sent anywhere.
    saveCup(c, soft) { cup.c = c; put('cup', c); if (!c) { cup.m = null; put('cupmatch', null); } if (!soft) touch('cup'); },
    saveCupMatch(s) { cup.m = s; put('cupmatch', s); touch('cup'); },
    loadCup() { return cup.c; },
    loadCupMatch() { const s = cup.m; return s && s.v === 1 && s.phase ? s : null; },
    onCup: null, // called when a newer tournament arrived from another device
    // The last twenty finished games, kept whole so they can be reviewed later.
    archive(s) {
      const all = get('games') || [], at = s.result.at, k = all.findIndex((x) => x.result.at === at);
      if (k >= 0) all[k] = s; else all.push(s);
      while (all.length > 20) all.shift();
      while (all.length && !put('games', all)) all.shift(); // storage full: let the oldest go
    },
    games() { return get('games') || []; },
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
    saveStats() { put('stats', stats); touch('progress'); },
    clearStats() { Object.assign(stats, blank()); put('stats', stats); stats.cleared = Date.now(); touch('progress'); },
  };

  // ---- the private copy (artifact only)
  let refs = null, match = get('match'), cup = { c: get('cup'), m: get('cupmatch') };
  const busy = {}, again = {}, timer = {};
  const content = { progress: () => ({ settings, stats, book, lessons: get('lessons') }), match: () => match, cup: () => cup };
  function push(doc) {
    if (!refs) return;
    clearTimeout(timer[doc]);
    timer[doc] = setTimeout(async () => {
      if (busy[doc]) { again[doc] = true; return; }
      busy[doc] = true;
      try { await refs[doc].set({ at: stamps[doc], json: JSON.stringify(content[doc]()) }); } catch (_) { /* offline or refused: this browser still has it */ }
      busy[doc] = false;
      if (again[doc]) { again[doc] = false; push(doc); }
    }, doc === 'progress' ? 900 : 2500);
  }
  // Never lose anything: trophies are united, longer histories win, and the
  // newer of two saved matches is the one to continue.
  const most = (a = {}, b = {}) => { const o = { ...a }; for (const k of Object.keys(b)) o[k] = Math.max(o[k] || 0, b[k] || 0); return o; };
  function merge(theirs, at) {
    const b = { ...T.blank(), ...theirs.book }, newer = b.games > book.games || (b.games === book.games && at > stamps.progress);
    const united = { got: most(book.got, b.got), best: most(book.best, b.best), bots: most(book.bots, b.bots), lessons: Math.max(book.lessons, b.lessons), checked: Math.max(book.checked, b.checked), wins: Math.max(book.wins, b.wins), gammons: Math.max(book.gammons, b.gammons), barHits: Math.max(book.barHits, b.barHits), cashes: Math.max(book.cashes, b.cashes) };
    united.cups = T.joinCups(book.cups, b.cups);
    Object.assign(book, newer ? b : {}, united);
    if (theirs.stats && (theirs.stats.games.length > stats.games.length || (theirs.stats.cleared || 0) > (stats.cleared || 0))) Object.assign(stats, blank(), theirs.stats);
    if (theirs.settings && (!saved || at > stamps.progress)) Object.assign(settings, theirs.settings, { last: { ...settings.last, ...theirs.settings.last } });
    if (theirs.lessons) put('lessons', most(get('lessons') || {}, theirs.lessons));
    put('trophies', book); put('stats', stats); put('settings', settings);
  }
  async function connect() {
    const c = root.claude;
    if (!c || !c.use) return;
    try {
      const [db, user] = await Promise.all([c.use('db'), c.use('user')]), id = db && user && await user.id();
      if (!id) return;
      const at = { progress: db.doc(`data/users/${id}/progress`), match: db.doc(`data/users/${id}/match`), cup: db.doc(`data/users/${id}/cup`) }, found = {};
      for (const k of ['progress', 'match', 'cup']) {
        const snap = await at[k].get();
        if (snap.metadata && snap.metadata.fromCache) return; // not a real answer: do not risk writing over newer data
        if (snap.exists) { const d = snap.data(); found[k] = { at: d.at || 0, value: JSON.parse(d.json) }; }
      }
      refs = at;
      if (found.progress) merge(found.progress.value, found.progress.at);
      if (found.match && found.match.at > stamps.match) { match = found.match.value; put('match', match); stamps.match = found.match.at; put('stamps', stamps); } else if (match || found.match) push('match');
      if (found.cup && found.cup.at > stamps.cup) { cup = found.cup.value || { c: null, m: null }; put('cup', cup.c); put('cupmatch', cup.m); stamps.cup = found.cup.at; put('stamps', stamps); if (Store.onCup) Store.onCup(); } else if (cup.c || found.cup) push('cup');
      if (cup.c && !cup.c.sum && (book.cups || []).some((x) => x.id === cup.c.id)) { Store.saveCup(null); if (Store.onCup) Store.onCup(); } // finished on another device already
      push('progress');
      if (Store.onSync) Store.onSync();
    } catch (_) { refs = null; /* keep to this browser */ }
  }
  connect();
  (root.BG = root.BG || {}).Store = Store;
})(self);
