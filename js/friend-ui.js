// The friend: turning it on, their page, inviting, and everything around an online match that is
// not the board itself (js/online-play.js). The rules and the sharing are in js/online.js.
// Names and nicknames are other people's words. They are cleaned on the way in (Online.clean),
// and on these pages they are only ever set as text, never as markup.
(function (root) {
  const { Online: O, Store, Sound, Cup, Trophies: T, Dice } = root.BG;
  const { $, plural } = root.BG.util;
  const S = Store.settings, KEY = 'backgammon.v2.online', KEEP = 40, BEAT = 60000, FRESH = 4 * 60000; // "here just now" holds for FRESH and two beats
  const KIND = { 1: 'a single game', 2: 'a gammon', 3: 'a backgammon' };
  const drawer = (key) => ({
    get() { try { return JSON.parse(localStorage.getItem(key)); } catch (_) { return null; } },
    set(v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (_) { /* kept in memory */ } },
  });
  const MINE = drawer(KEY), GUESTS = drawer(`${KEY}.guest`); // apart: an account that is slow to answer must not be taken for a guest
  function guestId() { // null where this browser keeps nothing: every visit would be somebody new
    const was = GUESTS.get();
    if (was && O.GUEST.test(was.me)) return was.me;
    const me = O.guest(); GUESTS.set({ me }); const now = GUESTS.get();
    return now && now.me === me ? me : null;
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const day = (at) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

  // el('p.dim', 'text') or el('div', [child, child], {attribute: value}). Text is text, whoever wrote it.
  function el(tag, inside, attrs) {
    const [name, ...cls] = tag.split('.'), e = document.createElement(name || 'div');
    if (cls.length) e.className = cls.join(' ');
    for (const x of Array.isArray(inside) ? inside : [inside]) if (x !== undefined && x !== null && x !== false && x !== '') e.append(x);
    for (const [k, v] of Object.entries(attrs || {})) if (v !== undefined && v !== false && v !== null) e.setAttribute(k, v === true ? '' : v);
    return e;
  }
  const btn = (text, go, cls = '', attrs = {}) => el(`button.btn${cls && '.' + cls.replace(/ /g, '.')}`, text, { type: 'button', 'data-go': go, ...attrs });

  const Friend = {
    REFUSED: 'You can look, but this account cannot save here. Ask the owner to make you an Editor.',
    state: 'local', priv: null, room: null, shelf: null, him: null, people: null, games: null, names: {}, known: new Map(), told: '', alive: 0,
    get app() { return root.BG.App; },
    get d() { return this.priv ? this.priv.d : {}; },
    get on() { return !!this.d.on; },
    get refused() { return !!(this.cannot || (this.room && this.room.refused) || (this.shelf && this.shelf.refused)); },
    get name() { return (this.him && this.him.nick) || this.names[this.d.friend] || 'Your friend'; },
    called(id, d) { return O.clean(d && d.nick) || this.names[id] || 'Somebody'; },

    // ---- starting
    // Called once, before the first screen. What this browser remembers is enough to draw the board again;
    // the connection follows.
    init() {
      const c = root.claude, mine = MINE.get(), other = GUESTS.get(), kept = !(mine && mine.on) && other && other.on ? other : mine;
      this.disk = kept && kept === other ? GUESTS : MINE;
      this.state = c && c.use ? 'connecting' : 'local';
      if (this.state === 'connecting' && kept && kept.me && kept.on) { this.priv = new O.Private(null, kept.me, this.disk); if (this.d.friend) this.makeRoom(null); if (this.room && this.d.cur) { try { this.room.build(); } catch (_) { this.room = null; } } }
      this.ready = this.boot();
      for (const e of ['pointerdown', 'keydown']) document.addEventListener(e, () => { this.acted = true; }, { passive: true, capture: true });
      document.addEventListener('visibilitychange', () => { if (!document.hidden) this.wake(); });
      addEventListener('online', () => this.wake()); addEventListener('offline', () => { if (this.room && this.room.live) this.room.lost(); });
      setInterval(() => this.beat(), BEAT);
    },
    async boot() {
      const c = root.claude;
      if (this.state === 'local') return;
      let db = null, user = null, id = null;
      try { [db, user] = await Promise.all([c.use('db'), c.use('user')]); id = user && await user.id(); } catch (_) { /* as if there were none */ }
      const held = MINE.get();
      if (db && !id && !(held && held.on)) id = guestId();
      if (id) this.disk = O.GUEST.test(id) ? GUESTS : MINE;
      if (!db || !id) { this.state = db ? 'signed out' : 'no database'; if (this.room) { this.room.trouble = true; } return this.changed(); }
      if (this.priv && this.priv.me !== id) { this.priv = null; this.room = null; } // somebody else used this browser last
      this.db = db; this.user = user; this.me = id;
      if (!this.priv) this.priv = new O.Private(db, id, this.disk); else this.priv.attach(db);
      for (let pause = 2000; !await this.priv.load(); pause = Math.min(30000, pause * 2)) { if (this.on) break; this.state = 'no answer'; this.changed(); await sleep(pause); }
      this.state = 'ready';
      if (this.priv.alone) this.fresh = true; // nothing is on its way from another device
      if (this.on) await this.begin();
      this.changed();
    },
    makeRoom(db) {
      this.room = new O.Room({ db, me: this.priv.me, friend: this.d.friend, priv: this.priv, changed: () => this.changed(), finished: (s, r) => this.finished(s, r), chain: this.chain });
      return this.room;
    },
    // Sharing is on: publish, and look for the friend.
    async begin() {
      if (!this.shelf) this.shelf = new O.Shelf(this.db, this.me);
      this.ship(); // what was left when the page was closed
      if (this.fresh) this.publish(true); // on a new device the player's own progress comes first, or an empty profile would go out
      if (!this.d.friend) { if (!this.offPeople) this.offPeople = O.listen(this.db.collection('players'), (q) => this.found(q)); return; }
      if (this.offPeople) { this.offPeople(); this.offPeople = null; }
      this.call([this.me, this.d.friend]);
      if (!this.offHim) this.offHim = O.listen(this.db.doc(`players/${this.d.friend}`), (s) => this.heard(s));
      const r = this.room || this.makeRoom(this.db);
      r.db = this.db;
      await r.start();
      if (!r.cur) r.changed();
    },
    found(q) {
      if (q.metadata && q.metadata.fromCache && !q.docs.length) return;
      this.people = q.docs.filter((d) => d.id !== this.me).map((d) => ({ id: d.id, d: d.data() }));
      this.changed();
      this.call(this.people.map((x) => x.id));
    },
    async call(ids) { // real names, asked for and never stored
      const ask = ids.filter((i) => i && !this.names[i]);
      if (!ask.length || !this.user || !this.user.profiles) return;
      try { const p = await this.user.profiles(ask); for (const i of ask) { const n = O.clean(p && p[i] && p[i].name, 24); if (n) this.names[i] = n; } this.changed(); } catch (_) { /* a nickname or "Your friend" will do */ }
    },
    heard(snap) { // the friend's profile
      const cached = snap.metadata && snap.metadata.fromCache;
      if (!snap.exists) { if (!cached) { this.him = null; this.gone = true; this.changed(); } return; }
      const was = this.him, h = O.readProfile(snap.data(), this.app.levels().map((l) => l.key), T.LIST.map((a) => a.key), Cup.EVENTS.map((e) => e.key));
      if (!h) return;
      this.gone = false; this.him = h;
      if (was && !cached && h.seen > was.seen) this.alive = Date.now(); // their clock may be wrong: this one is not
      if (!was || h.games !== was.games) this.fetched = 0;
      this.changed();
    },
    raw() { return O.profile(Store.book, Store.stats, this.d.nick, Date.now(), Date.now()); },
    synced() { this.fresh = true; if (this.state === 'ready') this.publish(true); }, // store.js has brought the progress up to date
    publish(seenToo) { if (seenToo) { this.stamped = Date.now(); this.acted = false; } if (this.on && this.shelf && !this.cannot) this.shelf.publish(this.raw(), seenToo).then(() => { if (this.shelf && this.shelf.refused !== this.saidNo) { this.saidNo = this.shelf.refused; this.changed(); } }); },
    // Once a minute, and on coming back to the page. "Last here" is written only if the player has done something.
    beat(back) {
      if (document.hidden) return;
      if (this.state === 'ready') { const late = Date.now() - (this.stamped || 0) > FRESH; this.fresh = true; this.publish(late && (this.acted || back)); if (this.on && this.shelf && !this.cannot) this.ship(); }
      const p = this.app.play; if (p && p.far && !p.showing && p.busy) p.info(); // "last here" grows older
      this.tile();
    },
    wake() { if (this.room && this.room.db) this.room.nudge(); this.beat(true); },

    // ---- my own games, for the friend to watch
    id(at) { return `g${at.toString(36)}`; },
    played(g) { if (!this.on || !this.shelf || this.cannot) return; this.ship(this.id(g.result.at), O.packGame(g)); this.publish(); },
    ship(id, rec) { const s = this.shelf; s.send(this.priv, id, rec).then(() => { if (id && s === this.shelf) s.prune(KEEP); }); },
    judged() { clearTimeout(this.soon); this.soon = setTimeout(() => this.publish(), 3000); }, // the accuracy has come in
    finished(s, r) { // a game of the online match, seen from here; the time is the one in the results
      if (this.shelf) this.ship(r.id, O.packGame({ ...s, result: { ...s.result, at: r.at }, side: 'light' }));
    },

    // ---- something happened
    changed() {
      const a = this.app, p = a && a.play;
      if (!p) return;
      const r = this.room, st = r ? r.status : 'none', was = this.was;
      this.was = st;
      if (p.far) p.news();
      if (was === 'invited' && st === 'play' && a.sheetIs('fr')) return this.board(); // they were waiting for exactly this
      this.tile(); this.paint(); this.tell();
    },
    // A word about the match while the player is busy elsewhere. Each thing is said once.
    tell() {
      const r = this.room, a = this.app;
      if (!r || this.state !== 'ready' || !r.synced) return;
      const st = r.status, c = r.cur, n = this.name, key = r.inv ? `i${r.inv.mid}` : r.notice ? `n${r.notice.k}` : st === 'play' ? (r.turn ? `t${c.mid}:${r.acts[1 - r.you].length}` : '') : st === 'ended' && r.core.ended && r.core.ended.by === 1 - r.you ? `e${c.mid}` : '';
      if (!key || key === this.told) return;
      this.told = key;
      if (a.screen === 'home' || a.play.far || a.sheetIs('fr')) return; // it can be seen there
      const games = st === 'play' && !r.acts[1 - r.you].some((x) => x !== 'o');
      this.banner(key[0] === 'i' ? `${n} asks you for a match.` : key[0] === 'n' ? `${n} can’t play just now.` : key[0] === 'e' ? `${n} has ended the match.` : games ? `Your match with ${n} has begun. It is your turn.` : `${n} has played. It is your turn.`, key[0] === 't' ? 'friend-board' : 'friend');
    },
    banner(text, go) {
      const old = $('fr-say'); if (old) old.remove();
      clearTimeout(this.hush);
      if (!text) return;
      const s = $('sheet'), e = el('div', [el('p', text), btn(go === 'friend-board' ? 'Play' : 'See', go, 'slim pri'), el('button', '', { type: 'button', 'data-go': 'friend-hush', 'aria-label': 'Close' })], { id: 'fr-say', role: 'status' });
      e.lastChild.innerHTML = this.app.icon('x');
      (s.open ? s : document.body).append(e);
      Sound.play('tick');
      this.hush = setTimeout(() => e.remove(), 9000);
    },

    // ---- words
    seen(short) { // short: for the home screen, where there is room for two words
      if (this.gone) return short ? 'Stopped sharing' : `${this.name} no longer shares anything.`;
      if (!this.him) return '';
      const r = this.room, at = Math.max(Math.min(this.him.seen, Date.now()), Math.min(Date.now(), r ? r.heard : 0), this.alive), m = (Date.now() - at) / 60000;
      const text = m < 6 ? 'Here just now' : `Last here ${m < 90 ? `${Math.round(m)} minutes ago` : m < 36 * 60 ? `${plural(Math.round(m / 60), 'hour')} ago` : m < 21 * 1440 ? `${plural(Math.round(m / 1440), 'day')} ago` : `on ${day(at)}`}`;
      return !short || m < 6 ? text : m < 90 ? `${Math.round(m)} min ago` : text.replace(/^Last here (?:on )?/, '');
    },
    terms(c) { return `${c.length === 0 ? 'unlimited play' : c.length === 1 ? 'a single game' : `a match to ${c.length}`}${c.length === 1 ? '' : c.cube ? ', with the doubling cube' : ', without the doubling cube'}`; },
    score(s) { return `${s.score[s.you]}–${s.score[1 - s.you]}`; },
    scoreLine(s) { return s.length === 1 ? '' : `The score was ${this.score(s)}.`; },
    fault(f, short) {
      const n = this.name, t = {
        link: `A roll could not be checked: what ${n}’s page sent does not fit the dice it sealed at the start.`, rewrite: `${n}’s earlier moves were changed after they had been sent.`,
        terms: `${n}’s page has changed what this match is played to.`, broken: `What arrived from ${n} cannot be read.`, turn: `${n}’s page played out of turn.`, move: `${n}’s page sent a move the rules do not allow.`,
        gone: `${n} has removed this match.`, own: 'Your own moves no longer fit together. The match may have been open on two of your devices at once.',
      };
      return short ? t[f && f.why] || t.broken : `${t[f && f.why] || t.broken} The match stops here. Games already finished still count.`;
    },

    // ---- the home screen
    tile() {
      const e = $('fr-go');
      if (!e) return;
      const r = this.room, st = r ? r.status : 'none', known = this.on && this.d.friend;
      let big = 'Play a friend', small = 'Online or here', hot = false;
      if (known) {
        big = this.name; small = this.state === 'ready' ? this.seen(true) || 'Follow and play' : 'Connecting…';
        if (r && r.inv) { small = 'Wants to play'; hot = true; } else if (st === 'invited') small = 'Invited'; else if (st === 'fault') small = 'Match stopped';
        else if (st === 'play') { const s = r.core.s, mine = r.turn || r.core.waits().p === r.you; hot = r.turn; small = `${mine ? 'Your turn' : 'Their turn'}${s.length === 1 ? '' : `, ${this.score(s)}`}`; }
      } else if (this.on && this.people && this.people.length === 1) { small = `${this.called(this.people[0].id, this.people[0].d)} is here`; hot = true; }
      const key = `${big}|${small}|${hot}`;
      if (e.dataset.k === key) return;
      e.dataset.k = key; e.classList.toggle('call', hot);
      e.replaceChildren(el('span', big), el('small', small));
    },

    // ---- the page
    page() {
      const a = this.app;
      a.open(this.on && this.d.friend ? this.name : 'Play a friend', '<div id="fr"></div>', '<div id="fr-foot"></div>', this.on && !!this.d.friend);
      this.sig = ''; this.say = ''; this.more = 0;
      this.paint();
      if (this.on && this.d.friend) this.fetch();
    },
    // Draw again what has changed, if anything has, and leave the player where they were reading.
    paint() {
      const a = this.app, box = $('fr');
      if (!box || !a.sheetIs('fr')) return;
      const r = this.room, c = r && r.cur, s = r && r.core && r.core.s;
      const sig = JSON.stringify([this.state, this.on, this.d.friend, this.d.nick, this.name, this.names, this.people, this.him, this.gone, this.seen(), r && [r.status, r.inv, r.notice, r.turn, r.trouble, r.synced, c && c.mid, s && [s.score, s.gameNo, s.phase], r.fault], this.games && this.games.map((g) => g.id), this.fetching, this.more, this.refused, this.d.results && this.d.results.length, this.say, Store.stats.games.length]);
      if (sig === this.sig) return;
      const again = !!this.sig, scroll = $('sheet').querySelector('.body'), top = scroll.scrollTop, field = $('fr-nick'), typed = field && field.value, at = document.activeElement, writing = at === field && field, had = at && box.parentElement.parentElement.contains(at) && at.dataset.go, k = had && at.dataset.k;
      this.sig = sig;
      const [body, foot] = this.state !== 'ready' && !(this.on && this.d.friend && r && r.core) ? this.away() : !this.on ? this.offer() : !this.d.friend ? this.search() : this.both();
      box.replaceChildren(...body.filter(Boolean)); $('fr-foot').replaceChildren(...foot.filter(Boolean));
      if (typed !== undefined && typed !== null && $('fr-nick')) { $('fr-nick').value = typed; if (writing) $('fr-nick').focus(); }
      a.paintMedals(box);
      if (again) { scroll.scrollTop = top; if (had) { const to = [...$('sheet').querySelectorAll(`[data-go="${had}"]`)].find((x) => x.dataset.k === k); if (to) to.focus({ preventScroll: true }); } }
      a.more();
    },
    note() { return this.refused ? el('p.fr-no', this.REFUSED) : this.say ? el('p.fr-no', this.say, { role: 'status' }) : null; },
    here() { return btn('Two players on this screen', 'two', 'fill'); },

    away() { // why it cannot be used
      const t = {
        local: ['Playing online needs the published page, opened while you are signed in. This copy runs on its own, so it cannot reach anybody else.'],
        connecting: ['Connecting. This can take up to a minute.'],
        'no answer': ['There is no answer yet. The page keeps trying. Everything else works as usual.'],
        'signed out': ['To play online you need to be signed in to your Claude account. Sign in, then open this page again.'],
        'no database': ['This page cannot save anything for you to share, so playing online is not possible here. Open it from its own link while signed in to your Claude account.'],
      }[this.state];
      return [[...t.map((x) => el('p', x)), el('p.dim', 'Two people can always play on the same screen.')], [btn('Two players on this screen', 'two', 'pri fill')]];
    },
    offer() {
      return [[
        el('p', 'You and one friend can play matches online, see how the other is getting on, and watch each other’s games. You both open this same page, each with your own account, and each keeps their own game.'),
        el('.fr-two', [
          el('div', [el('h3', 'What your friend will see'), el('p', 'Your name or nickname, rating, trophies, cups, results and accuracy, the games you finish, and when you were last here.')]),
          el('div', [el('h3', 'What stays with you'), el('p', 'Your settings, and any game that is still going on.')]),
        ]),
        el('p.dim', 'Anybody else this page is shared with could see the same. You can stop at any time, and that deletes what was shared.'),
        this.nick(), this.note()],
      [this.here(), btn(this.busy ? 'Turning it on…' : 'Turn it on', 'friend-on', 'pri fill', { disabled: this.busy })]];
    },
    nick() { return el('label.fr-nick', [el('span', 'Nickname (optional)'), el('input', '', { id: 'fr-nick', type: 'text', maxlength: 20, autocomplete: 'off', value: this.d.nick || '', placeholder: this.names[this.me] || 'Your own name is used' })]); },
    search() {
      const l = this.people || [], one = l.length === 1 ? l[0] : null;
      const body = one ? [el('p', `${this.called(one.id, one.d)} has turned this on too. Is this your friend?`), el('p.dim', 'From then on you follow each other, and anybody else is ignored.')]
        : l.length ? [el('p', 'More than one person has turned this on. Choose your friend. Everybody else is ignored from then on.'), el('.fr-pick', l.slice(0, 30).map((x) => btn(this.called(x.id, x.d), 'friend-take', '', { 'data-k': x.id })))]
          : [el('p', 'Your friend is not here yet.'), el('p', 'They open the same link, signed in to their own account, go to “Play a friend” and turn it on. They then show up here by themselves.'), el('p.dim', 'If the page is yours, invite them as an Editor. Anybody else can look, but not play.')];
      return [[...body, this.note(), el('button.fr-link', 'Nickname and sharing', { type: 'button', 'data-go': 'friend-share' })],
        [this.here(), one && btn(`Follow ${this.called(one.id, one.d)}`, 'friend-take', 'pri fill', { 'data-k': one.id })]];
    },

    // Both of us, side by side.
    both() {
      const me = O.readProfile(this.raw(), this.app.levels().map((l) => l.key), T.LIST.map((a) => a.key), Cup.EVENTS.map((e) => e.key)), h = this.him, n = this.name, t = O.headToHead(this.d.results || []);
      const body = [this.note(), this.now(), el('.fr-cols', [
        el('section', [
          el('.fr-vs', [el('b', 'You'), el('strong', `${t.games[0]}–${t.games[1]}`, { 'aria-label': `Games between you: you ${t.games[0]}, ${n} ${t.games[1]}` }), el('b', n), el('small', t.games[0] + t.games[1] ? `in games between you${t.matches[0] + t.matches[1] ? `, ${t.matches[0]}–${t.matches[1]} in matches` : ''}` : 'No game between you yet')]),
          h ? this.ledger(me, h) : el('p.dim', this.gone ? `${n} no longer shares anything. What you have played together stays in your own record.` : 'Loading…'),
        ]),
        h && el('section', [el('h3', `${n}’s games`), this.list()]),
      ]), el('.fr-links', [el('button.fr-link', 'Nickname and sharing', { type: 'button', 'data-go': 'friend-share' }), el('button.fr-link', 'Two players on this screen', { type: 'button', 'data-go': 'two' })])];
      const r = this.room, st = r ? r.status : 'none', free = this.state === 'ready' && !this.refused && !this.gone && !(r && r.inv) && ['none', 'over', 'ended'].includes(st);
      return [body, [free && btn(st === 'over' ? 'Play again' : `Play ${n}`, 'friend-ask', 'pri fill')]];
    },
    now() { // one line on where things stand, and what can be done about it
      const r = this.room, st = r ? r.status : 'none', n = this.name, c = r && r.cur, line = (text, ...b) => el('.fr-now', [el('p', text), el('div', b)]);
      if (this.state !== 'ready') return line(r && r.trouble ? 'No connection. Everything here may be out of date.' : 'Connecting…');
      if (!r) return null;
      if (r.inv) return line(`${n} asks you for ${this.terms(r.inv)}.`, btn('Not now', 'friend-no', 'slim'), btn('Accept', 'friend-yes', 'slim pri', { disabled: this.busy }));
      if (st === 'invited') return line(`You asked ${n} for ${this.terms(c)}. Waiting for an answer.`, btn('Take it back', 'friend-back', 'slim'));
      if (st === 'play') { const s = r.core.s, k = s.length === 1 ? 'A single game' : s.length ? `Match to ${s.length}, ${this.score(s)}` : `Unlimited play, ${this.score(s)}`; return line(`${k}. ${r.turn ? 'It is your turn.' : `Waiting for ${n}.`}`, btn('To the board', 'friend-board', 'slim pri')); }
      if (st === 'fault') return line(this.fault(r.fault), btn('End the match', 'friend-quit', 'slim pri'));
      if (r.notice) return line(`${n} can’t play just now.`);
      if (st === 'over') { const s = r.core.s, won = s.result.winner === s.you; return line(`${won ? 'You' : n} won the last ${s.length === 1 ? 'game' : `match, ${this.score(s)}`}.`); }
      if (st === 'ended') return line(r.core.ended && r.core.ended.by === 1 - r.you ? `${n} ended the last match.` : 'You ended the last match.');
      const t = this.seen(); return t ? line(`${t}.`) : null;
    },
    ledger(a, b) {
      const row = (label, x, y, cls = '') => el(`.fr-row${cls}`, [el('span', x), el('i', label), el('span', y)]), medal = (k, t) => this.medal(k, t ? T.TIERS[t - 1] : 'plain', 30, !t);
      const spark = (v) => { if (v.length < 2) return ''; const lo = Math.min(...v), hi = Math.max(...v), s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), l = document.createElementNS(s.namespaceURI, 'polyline'); s.setAttribute('viewBox', '0 0 100 24'); s.setAttribute('preserveAspectRatio', 'none'); s.setAttribute('class', 'spark'); s.setAttribute('aria-hidden', 'true'); l.setAttribute('points', v.map((q, i) => `${((i * 100) / (v.length - 1)).toFixed(1)},${(22 - (20 * (q - lo)) / (hi - lo || 1)).toFixed(1)}`).join(' ')); s.append(l); return s; };
      const sum = (o) => Object.values(o).reduce((t, x) => t + x, 0), tiers = T.LIST.reduce((t, x) => t + x.goals.length, 0), won = (o) => Object.values(o).reduce((t, x) => t + x[0], 0), acc = (p) => (p.acc === null ? '–' : p.acc.toFixed(1));
      const rows = [
        row('Rating', [el('b', String(Math.round(a.rating))), spark(a.curve)], [el('b', String(Math.round(b.rating))), spark(b.curve)], '.top'),
        row('Recent accuracy', acc(a), acc(b)),
        row('Trophies', `${sum(a.got)} of ${tiers}`, `${sum(b.got)} of ${tiers}`),
        row('Cups won', String(won(a.cups)), String(won(b.cups))),
        row('Games won', a.games ? `${a.wins} of ${a.games}` : '–', b.games ? `${b.wins} of ${b.games}` : '–'),
      ];
      for (const l of this.app.levels()) {
        const x = a.by[l.key], y = b.by[l.key];
        if (x || y) rows.push(row(l.name, [medal(l.key, a.medals[l.key]), x ? `${x[0]}–${x[1]}` : '–'], [y ? `${y[0]}–${y[1]}` : '–', medal(l.key, b.medals[l.key])], '.foe'));
      }
      return el('.fr-led', rows);
    },
    medal(k, tier, px, dim) { return el('canvas', '', { 'data-medal': k, 'data-tier': tier, 'data-px': px, 'data-dim': dim && '1', style: `width:${px}px;height:${px}px`, 'aria-hidden': 'true' }); },

    // ---- the friend's games
    async fetch() {
      if (!this.shelf || this.fetching || (this.games && Date.now() - (this.fetched || 0) < 15000)) return;
      this.fetching = true; this.paint();
      try {
        const l = await this.shelf.list(this.d.friend, KEEP);
        this.games = l.map((x) => { const was = this.known.get(x.id); if (was && was.at === (x.d && x.d.at)) return was; const g = O.unpackGame(x.d), o = { id: x.id, at: x.d && x.d.at, g }; if (g) this.known.set(x.id, o); return o; }).filter((x) => x.g);
        this.fetched = Date.now();
      } catch (_) { this.games = this.games || []; this.noGames = true; }
      this.fetching = false; this.paint();
    },
    // Who sat where in one of the friend's games.
    seats(g) { const foe = g.level === 'friend' ? 'You' : this.app.level(g.level).name; return g.you === 0 ? [this.name, foe] : [foe, this.name]; },
    list() {
      const l = this.games;
      if (!l) return el('p.dim', this.fetching ? 'Loading…' : 'No games yet.');
      if (!l.length) return el('p.dim', this.noGames ? 'They could not be loaded.' : 'No finished games yet.');
      const n = this.more ? l.length : 6;
      return el('div', [el('ul.fr-games', l.slice(0, n).map(({ id, g }) => {
        const r = g.result, won = r.winner === g.you, foe = g.level === 'friend' ? 'you' : this.app.level(g.level).name;
        return el('li', [g.level === 'friend' ? el('i.fr-us') : this.medal(g.level, 'plain', 34), el('span', [el('b', `${won ? 'Won' : 'Lost'} against ${foe}`), el('small', `${plural(r.points, 'point')}${g.length > 1 ? `, match to ${g.length}` : ''}, ${day(r.at).replace(' ', '\u00a0')}`)]),
          btn('Watch', 'friend-watch', 'slim', { 'data-k': id, 'aria-label': `Watch: ${won ? 'won' : 'lost'} against ${foe}, ${day(r.at)}` }), btn('Review', 'friend-review', 'slim', { 'data-k': id, 'aria-label': `Review: ${won ? 'won' : 'lost'} against ${foe}, ${day(r.at)}` })]);
      })), l.length > n && el('button.fr-link', `Show all ${l.length}`, { type: 'button', 'data-go': 'friend-more' })]);
    },
    back() { this.app.home(); this.page(); },
    watch(id) {
      const x = this.known.get(id), a = this.app;
      if (!x) return;
      a.home(); a.close();
      root.BG.CupUI.watching = new root.BG.GameWatch(a, x.g, this.seats(x.g), `${this.name}’s game`, () => { root.BG.CupUI.watching = null; this.back(); });
      a.tools();
    },
    review(id) {
      const x = this.known.get(id), a = this.app;
      if (!x) return;
      a.home(); a.close();
      if (!x.r) x.r = { ...x.g, mode: 'bots', names: this.seats(x.g) };
      a.play.review(x.r, () => this.back());
    },

    // ---- the board
    table() { // the match as it stands, for the screen
      const L = this.room.display(), dark = S.last.side === 'dark';
      L.m.s.side = (L.m.s.you === 0) === dark ? 'dark' : 'light'; // each of us sees their own checkers in the colour they like
      return L;
    },
    board() {
      const r = this.room;
      if (!r || !r.cur || !r.core || !['play', 'fault', 'ended', 'over'].includes(r.status)) return this.page();
      this.banner('');
      this.app.enter(this.table().m);
    },
    resume() { // after a reload
      if (!this.room || !this.room.cur || !this.room.core || this.room.status === 'invited') return false;
      this.board(); return true;
    },
    result() { // the sheet after a game, with what is between the two of us
      const s = this.app.play.s, t = O.headToHead(this.d.results || []), box = $('sheet').querySelector('.tally');
      if (box) box.parentElement.append(el('p.dim', `Between you and ${this.name}: ${t.games[0]}–${t.games[1]} in games${t.matches[0] + t.matches[1] ? `, ${t.matches[0]}–${t.matches[1]} in matches` : ''}.`));
      const b = $('sheet').querySelector('[data-go=next]');
      if (b && s.result.matchOver) b.textContent = this.room && this.room.inv ? 'Accept the rematch' : 'Ask for a rematch';
    },
    next() {
      const p = this.app.play, s = p.s, r = this.room;
      if (!s.result.matchOver) return p.next();
      if (r.inv) return this.accept();
      return this.send({ length: s.length, cube: s.cubeOn });
    },

    // ---- what the buttons do
    async send(o) {
      const r = this.room, sheet = $('fr-form');
      if (!r || this.busy) return undefined;
      this.busy = true; this.app.home(); this.page();
      try { await r.invite(o); this.say = ''; } catch (_) { this.say = r.refused ? '' : 'That could not be sent. Check the connection and try again.'; }
      this.busy = false; this.sig = ''; this.paint();
      return sheet;
    },
    async accept() {
      const r = this.room;
      if (!r || this.busy) return;
      this.busy = true;
      try { await r.accept(); this.busy = false; if (r.status === 'play') return void this.board(); } catch (_) { this.say = r.refused ? '' : 'That could not be sent. Check the connection and try again.'; }
      this.busy = false;
      if (this.app.sheetIs('fr')) { this.sig = ''; this.paint(); } else this.page();
    },
    ask() {
      const l = S.last, pick = [[1, '1'], [3, '3'], [5, '5'], [7, '7'], [11, '11'], [0, 'Unlimited']], n = O.LENGTHS.includes(+l.length) ? +l.length : 5;
      this.app.open('Play online', `<form id="fr-form"><p id="fr-who"></p><fieldset><legend>Play to</legend><div class="pick" role="radiogroup">${pick.map(([v, t]) => `<label><input type="radio" name="length" value="${v}" ${v === n ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div></fieldset>
        <label class="sw"><div>Doubling cube<small>When you could double, a roll needs both pages open. Without the cube you can each play your turn whenever you like.</small></div><input type="checkbox" name="cube" ${l.cube ? 'checked' : ''}></label>
        <p class="dim">There is no clock. Hints and the coach are off for both of you. Your match against the computer stays where it is.</p></form>`, '<button class="btn fill" data-go="friend">Back</button><button class="btn pri fill" data-go="friend-send">Send the invitation</button>');
      $('fr-who').textContent = `${this.name} is asked as soon as they open this page.`;
    },
    menu() {
      const p = this.app.play, r = this.room, full = document.fullscreenEnabled, live = r.status === 'play', may = live && p.mine() && r.core.can(r.you, 'g1');
      this.app.open('Menu', `<div class="opts"><button class="btn" data-go="view">${S.view === '3d' ? 'Switch to the flat board' : 'Switch to the 3D board'}</button><button class="btn" data-go="dice">Dice record</button><button class="btn" data-go="boards">Boards and checkers</button><button class="btn" data-go="settings">Settings</button><button class="btn" data-go="rules">Rules</button>${full ? `<button class="btn" data-go="full">${document.fullscreenElement ? 'Leave full screen' : 'Full screen'}</button>` : ''}
        ${live ? `<button class="btn" data-go="friend-resign" ${may ? '' : 'disabled'}>Resign this game</button><button class="btn" data-go="friend-end">End this match</button>` : ''}<button class="btn" data-go="friend" id="fr-page"></button></div>${live && !may ? '<p class="dim">You can resign when it is your turn.</p>' : ''}`, '<button class="btn fill" data-go="home">Leave for now</button><button class="btn pri fill" data-go="close">Back to the game</button>');
      $('fr-page').textContent = `See ${this.name}’s page`;
    },
    resign(kind) {
      const p = this.app.play, r = this.room, L = r.core, me = r.you;
      if (kind) { this.app.close(); return p.far && p.mine() ? p.act(`g${kind}`) : undefined; }
      const list = [1, 2, 3].filter((k) => L.mayResign(me, k) && (k === 1 || L.worth(me, k) > L.worth(me, k - 1)));
      this.app.open('Resign this game?', '<div id="fr-res"></div>', '<button class="btn pri fill" data-go="close">Keep playing</button>');
      $('fr-res').replaceChildren(el('p', L.settled(me, list[0]) ? `${this.name} gets ${plural(L.worth(me, list[0]), 'point')}.` : `Choose what you offer. ${this.name} can accept it, or play on.`), el('.opts', list.map((k) => btn(`${list.length === 1 ? 'Resign' : KIND[k][0].toUpperCase() + KIND[k].slice(1)}, ${plural(L.worth(me, k), 'point')}`, 'friend-give', '', { 'data-k': k }))));
      return undefined;
    },
    end() {
      this.app.open('End this match?', '<p>It stays unfinished and nobody wins it. Games already finished still count.</p>', '<button class="btn fill" data-go="friend-quit">End it</button><button class="btn pri fill" data-go="close">Keep playing</button>');
    },
    quit() { if (this.room) this.room.leave(); this.app.home(); this.page(); },

    // The dice of an online match: nobody held them, so there is no secret to show, but all of it can be checked.
    dice() {
      const p = this.app.play, s = p.s, r = this.room, d = { you: [0, 0, 0, 0, 0, 0], them: [0, 0, 0, 0, 0, 0], youRolls: 0, themRolls: 0, youDoubles: 0, themDoubles: 0 };
      for (const [q, a, b] of s.rolls) { const w = q === s.you ? 'you' : 'them'; d[w][a - 1]++; d[w][b - 1]++; d[w + 'Rolls']++; if (a === b) d[w + 'Doubles']++; }
      this.app.open('Dice record', `<p>Each of you sealed a long chain of numbers before the first roll. Every roll is made from the next number of both chains together, so neither of you, and nobody else, could choose it or see it coming.</p>
        <div><span class="lab">Your seal</span><p class="code" id="fr-t0"></p></div><div><span class="lab" id="fr-tn"></span><p class="code" id="fr-t1"></p></div>
        <div id="proof"><button class="btn" data-go="friend-check">Check every roll</button></div>${this.app.diceTable(d, p.name(s.you), p.name(1 - s.you))}`, '<button class="btn pri fill" data-go="close">Done</button>');
      const c = r.cur; $('fr-tn').textContent = `${this.name}’s seal`;
      $('fr-t0').textContent = c.tips[r.you]; $('fr-t1').textContent = c.tips[1 - r.you];
    },
    check() { // from the seals up, without believing anything that was worked out before
      const r = this.room, L = r.replay(), hash = (x) => Dice.hex(Dice.sha256(x)), used = [0, 1].map((q) => r.acts[q].filter((a) => /^[ora]$/.test(a)).length), box = $('proof');
      let ok = true, n = 0, rolls = 0;
      for (const q of [0, 1]) for (let i = 1; i <= used[q]; i++) { n++; if (hash(r.links[q][i]) !== r.links[q][i - 1]) ok = false; }
      for (let e, k = [0, 0]; (e = L.step());) {
        for (const q of [0, 1]) k[q] = L.used[q];
        if (e.k !== 'open' && e.k !== 'roll') continue;
        const pair = (again) => Dice.roll(`${r.links[0][k[0]]}:${r.links[1][k[1]]}`, again ? `${L.n - 1}-${again}` : L.n - 1).join();
        for (const [i, x] of (e.k === 'open' ? e.tries : [e.d]).entries()) { rolls++; if (pair(i) !== x.join()) ok = false; }
      }
      if (L.fault) ok = false;
      box.replaceChildren(el('p', ok ? `All ${plural(rolls, 'roll')} of this match follow from the ${n} numbers the two of you gave, and every number fits its seal.` : 'Something does not fit. Do not trust this match.', { role: 'status' }));
    },

    // ---- turning it on and off
    async turnOn() {
      if (this.busy || this.state !== 'ready') return;
      const nick = O.clean($('fr-nick') && $('fr-nick').value);
      this.busy = true; this.fresh = true; this.sig = ''; this.paint();
      try { await this.priv.save({ on: true, nick }); } catch (e) { if (e && e.code === 'invalid_argument') this.cannot = true; } // it is on in this browser; the copy elsewhere follows
      this.shelf = new O.Shelf(this.db, this.me);
      await this.begin();
      if (!this.cannot) (async () => { for (const g of Store.games().filter((x) => x.mode === 'bot' && x.level !== 'friend').slice(-20)) if (!await this.shelf.share(this.id(g.result.at), O.packGame(g))) break; })();
      this.busy = false; this.page();
    },
    async take(id) {
      this.priv.save({ friend: id }).catch((e) => { if (e && e.code === 'invalid_argument') this.cannot = true; });
      this.him = null; this.games = null; this.known.clear();
      await this.begin(); this.page();
    },
    share() {
      const a = this.app;
      a.open('Nickname and sharing', '<div id="fr-set"></div>', '<button class="btn pri fill" data-go="friend-save">Done</button>');
      const live = this.room && this.room.live;
      $('fr-set').replaceChildren(...[this.nick(), el('p.dim', 'Your friend sees your name or nickname, rating, trophies, cups, results and accuracy, the games you finish, and when you were last here. Never your settings, and never a game that is still going on.'),
        el('.fr-off', [el('div', [el('b', 'Stop sharing'), el('small', `Deletes everything you have shared${live ? ' and ends the online match' : ''}. Your own trophies and games stay.`)]), btn('Stop', 'friend-stop', 'slim')]),
        this.d.friend && el('.fr-off', [el('div', [el('b', 'Choose somebody else'), el('small', `You stop following ${this.name}${live ? ', and the online match ends' : ''}.`)]), btn('Change', 'friend-forget', 'slim')]), el('p.fr-no', '', { id: 'fr-err', role: 'status' })].filter(Boolean));
    },
    saveNick() {
      const nick = O.clean($('fr-nick').value);
      if (nick !== this.d.nick) { this.priv.save({ nick }).catch(() => {}); this.publish(true); }
      this.page();
    },
    async leaveMatch() { // my last word goes out before the list it is in is taken away
      const r = this.room; if (!r) return;
      if (r.live) r.leave();
      if (r.cur) { await r.flush(); if (r.trouble) throw new Error('No connection.'); }
      r.stop();
    },
    drop() { for (const k of ['offHim', 'offPeople']) if (this[k]) { this[k](); this[k] = null; } this.room = null; this.him = null; this.people = null; this.games = null; this.known.clear(); this.gone = false; this.was = 'none'; },
    sure(b, text) { if (b.dataset.sure) return true; b.dataset.sure = 1; b.textContent = text; return false; },
    async stopSharing(b) {
      if (!this.sure(b, 'Really stop?')) return;
      b.disabled = true;
      try {
        await this.leaveMatch();
        if (!this.cannot) await this.shelf.wipe();
        await this.priv.save({ on: false, friend: null, cur: null, due: [] }).catch((e) => { if (!this.cannot) throw e; });
      } catch (_) { if (this.room) this.room.on = true; b.disabled = false; b.textContent = 'Stop'; delete b.dataset.sure; $('fr-err').textContent = 'Not everything could be deleted. Check the connection and try again.'; return; }
      this.drop(); this.shelf = null; this.cannot = false; this.page();
    },
    async forget(b) {
      if (!this.sure(b, 'Really change?')) return;
      try { await this.leaveMatch(); } catch (_) { if (this.room) this.room.on = true; $('fr-err').textContent = 'The match could not be ended. Check the connection and try again.'; return; }
      this.drop(); this.priv.save({ friend: null, cur: null }).catch(() => {});
      await this.begin(); this.page();
    },

    go(a, b) {
      const k = b && b.dataset.k, f = {
        friend: () => { if (this.app.play.far || this.app.screen !== 'home') this.app.home(); this.banner(''); this.page(); }, 'friend-on': () => this.turnOn(), 'friend-take': () => this.take(k), 'friend-share': () => this.share(), 'friend-save': () => this.saveNick(),
        'friend-stop': () => this.stopSharing(b), 'friend-forget': () => this.forget(b), 'friend-ask': () => this.ask(), 'friend-send': () => { const d = new FormData($('fr-form')); this.send({ length: +d.get('length'), cube: !!d.get('cube') && +d.get('length') !== 1 }); },
        'friend-yes': () => this.accept(), 'friend-no': () => { this.room.decline().catch(() => {}); this.paint(); }, 'friend-back': () => this.room.leave(), 'friend-board': () => this.board(), 'friend-more': () => { this.more = 1; this.paint(); },
        'friend-watch': () => this.watch(k), 'friend-review': () => this.review(k), 'friend-resign': () => this.resign(), 'friend-give': () => this.resign(+k), 'friend-end': () => this.end(), 'friend-quit': () => this.quit(), 'friend-check': () => this.check(), 'friend-hush': () => this.banner(''),
      }[a];
      if (f) f();
    },
  };
  root.BG.Friend = Friend;
})(self);
