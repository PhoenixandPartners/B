// The other tables of a tournament. While the person plays, or looks at the
// bracket, the computer players really play their matches here: one turn at a
// time, by Cup.turn(), through the engine's low-priority queue, at a pace a
// person could follow. Nobody's play is shortened or made weaker for it.
(function (root) {
  const { Cup: C, Engine } = root.BG;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), never = new Promise(() => {});

  class Hall {
    // allow(heavy): may the engine be asked now? on(what, table): something happened.
    // gap(): milliseconds between two turns at one table.
    constructor({ allow, gap, on }) { Object.assign(this, { allow, gap, on, gen: 0, c: null, tables: new Map(), deep: new Set(['caspian']), all: false, watched: null }); }

    // Seat everybody who has a match in this round and is not waiting for the person.
    open(c) {
      this.close();
      this.c = c;
      if (!c || c.over) return;
      for (const mt of C.inRound(c)) if (!C.has(mt, 0) && mt.won === null) {
        const t = { mt, m: C.replay(c, mt).m, levels: C.seats(mt).map((i) => c.players[i].k), turns: 0, next: Date.now() + 600 + Math.random() * 1500, want: false };
        this.tables.set(mt.id, t);
        this.play(t, this.gen);
      }
    }
    close() { this.gen++; this.tables.clear(); this.all = false; this.watched = null; }
    table(id) { return this.tables.get(id); }
    get left() { return [...this.tables.values()].filter((t) => t.mt.won === null).length; }

    // May this table play its next turn? A table being watched moves when its viewer is ready for more.
    due(t) {
      if (!this.allow(false)) return false;
      if (this.watched === t.mt.id) return t.want;
      return this.all || Date.now() >= t.next;
    }
    async play(t, gen) {
      const live = () => gen === this.gen;
      while (live() && t.mt.won === null) {
        if (!this.due(t)) { await wait(this.all || t.want ? 25 : 90); continue; }
        try { await C.turn(t.m, t.levels, (fn, level, ...a) => this.ask(live, fn, level, a)); } catch (e) { if (live()) await wait(1500); continue; } // the engine failed: the same turn is tried again
        if (!live()) return;
        t.turns++; t.want = false; t.next = Date.now() + this.gap() * (0.6 + 0.8 * Math.random());
        if (t.m.s.phase !== 'over') { this.on('turn', t); continue; }
        t.m.s.result.at = Date.now();
        C.record(this.c, t.mt.id, t.m.s);
        if (t.mt.won === null) t.m.newGame();
        this.on('game', t);
      }
    }
    async ask(live, fn, level, a) {
      const heavy = this.deep.has(level);
      while (!this.allow(heavy)) { await wait(60); if (!live()) return never; }
      const x = await Engine.call(fn, ...a);
      return live() ? x : never;
    }

    // Each half-played game is written down as it stands, so a reload goes on from there.
    note() { for (const t of this.tables.values()) if (t.mt.won === null) t.mt.live = C.encode(t.m.s); }

    // How far the round has come, for a progress bar: never goes backwards.
    progress() {
      let done = 0, all = 0;
      for (const mt of C.inRound(this.c)) {
        if (C.has(mt, 0)) continue;
        const t = this.tables.get(mt.id), share = mt.won !== null ? 1 : Math.min(0.96, Math.max(Math.max(...mt.score) / mt.n, t ? 1 - Math.exp(-t.turns / (28 * mt.n)) : 0));
        all++; done += share;
      }
      return all ? done / all : 1;
    }
  }
  root.BG.Hall = Hall;
})(self);
