// One match, as plain data plus the only ways it may change. No UI, no timers.
// Everything in `this.s` is JSON, so a match can be saved and resumed anywhere.
(function (root) {
  const node = typeof module !== 'undefined' && module.exports;
  const R = node ? require('./rules.js') : root.BG.Rules;
  const D = node ? require('./dice.js') : root.BG.Dice;

  const pack = (b) => Array.from(b, (x) => x.toString(16)).join('');
  const unpack = (t) => Int8Array.from(t, (c) => parseInt(c, 16));

  class Match {
    // opts: length (0 = unlimited), cubeOn, jacoby, mode 'bot'|'two', level, you
    constructor(opts = {}) {
      if (opts.saved) { this.s = opts.saved; this.board = unpack(this.s.board); return; }
      this.s = {
        v: 1, mode: opts.mode || 'bot', level: opts.level || null, you: opts.you || 0,
        length: opts.length ?? 5, cubeOn: opts.cubeOn !== false, jacoby: opts.jacoby !== false,
        score: [0, 0], crawford: false, crawfordDone: false, gameNo: 0, games: [],
      };
      this.newGame(opts.secret);
    }

    toJSON() { return this.s; }
    away(p) { return this.s.length ? Math.max(0, this.s.length - this.s.score[p]) : 0; }

    newGame(secret = D.newSecret()) {
      const s = this.s;
      if (s.phase && s.phase !== 'over') throw new Error('This game is not finished.');
      s.gameNo++;
      s.crawford = s.length > 1 && !s.crawfordDone && (this.away(0) === 1 || this.away(1) === 1);
      if (s.crawford) s.crawfordDone = true;
      Object.assign(s, {
        phase: 'opening', turn: -1, cube: 1, owner: -1, secret, print: D.fingerprint(secret), rollNo: 0,
        dice: null, left: [], steps: [], log: [], result: null, rolls: [], passed: false, noResign: 0,
      });
      if (!s.length) s.helped = 0; // in unlimited play every game counts on its own
      this.setBoard(R.startBoard());
      s.start = s.board;
    }

    setBoard(b) { this.board = b; this.s.board = pack(b); }
    nextRoll() { return D.roll(this.s.secret, this.s.rollNo++); }

    // Each side rolls one die; higher starts and plays both numbers. Ties roll again.
    open() {
      const s = this.s, tries = [];
      if (s.phase !== 'opening') throw new Error('The game has already started.');
      let r;
      do { r = this.nextRoll(); tries.push(r); } while (r[0] === r[1]);
      s.turn = r[0] > r[1] ? 0 : 1;
      s.log.push({ t: 'open', tries, p: s.turn });
      this.setDice(r[0] > r[1] ? r : [r[1], r[0]]);
      return tries;
    }

    setDice(r) {
      const s = this.s;
      s.dice = r;
      s.left = R.diceList(r[0], r[1]).sort((a, b) => b - a);
      s.steps = [];
      s.start = s.board;
      s.rolls.push([s.turn, r[0], r[1]]);
      s.phase = 'move';
    }

    roll() {
      if (this.s.phase !== 'roll') throw new Error('It is not time to roll.');
      this.setDice(this.nextRoll());
      return this.s.dice;
    }

    // No roll at all could be played: on the bar against six closed points, most often.
    // Then nothing is rolled and the turn passes. A roll needs one of its numbers to be
    // playable on its own first, so the six numbers say it all.
    stuck() {
      const s = this.s;
      return s.phase === 'roll' && [1, 2, 3, 4, 5, 6].every((d) => !R.legalSteps(this.board, s.turn, [d]).length);
    }
    skip() {
      const s = this.s;
      if (!this.stuck()) throw new Error('There may be a move to play.');
      s.log.push({ t: 'skip', p: s.turn, b: s.board, c: this.ctx() }); // no dice are drawn, so the sealed order of the rolls is untouched
      s.turn = 1 - s.turn;
      s.dice = null; s.left = []; s.steps = []; s.start = s.board;
    }

    // --- cube
    // A player who already wins the match at the current stake has a dead cube:
    // doubling could only help the opponent, so it is not offered.
    canDouble(p = this.s.turn) {
      const s = this.s;
      return s.phase === 'roll' && s.turn === p && s.cubeOn && !s.crawford && s.length !== 1 && s.cube < 512 &&
        (s.owner === -1 || s.owner === p) && (!s.length || this.away(p) > s.cube);
    }
    double() {
      if (!this.canDouble()) throw new Error('Doubling is not allowed now.');
      this.s.phase = 'double';
      this.s.log.push({ t: 'double', p: this.s.turn, v: this.s.cube * 2, b: this.s.board, c: this.ctx() });
    }
    take() {
      const s = this.s;
      if (s.phase !== 'double') throw new Error('There is no double to answer.');
      s.cube *= 2;
      s.owner = 1 - s.turn;
      s.log.push({ t: 'take', p: 1 - s.turn });
      s.phase = 'roll';
    }
    drop() {
      const s = this.s;
      if (s.phase !== 'double') throw new Error('There is no double to answer.');
      s.log.push({ t: 'drop', p: 1 - s.turn });
      this.finish(s.turn, 1, 'drop');
    }

    // --- moving
    legal() { return this.s.phase === 'move' ? R.legalSteps(this.board, this.s.turn, this.s.left) : []; }
    destinations(from) { return this.s.phase === 'move' ? R.destinations(this.board, this.s.turn, this.s.left, from) : []; }

    // Move the checker on `from` to `to`, using one die or several. Returns the steps played.
    play(from, to) {
      const d = this.destinations(from).find((x) => x.to === to);
      if (!d) throw new Error('That move is not legal.');
      const s = this.s, was = s.left.slice(), b = R.clone(this.board), g = s.steps.length ? s.steps[s.steps.length - 1].g + 1 : 0;
      for (const m of d.steps) {
        R.applyTo(b, s.turn, m.from, m.to);
        s.left = R.without(s.left, m.die);
        s.steps.push({ ...m, g, was });
      }
      this.setBoard(b);
      return d.steps;
    }

    // Take back the last thing the player did (one tap or drag, even if it used two dice).
    undo() {
      const s = this.s;
      if (s.phase !== 'move' || !s.steps.length) return false;
      const g = s.steps[s.steps.length - 1].g, keep = s.steps.filter((m) => m.g !== g), gone = s.steps.filter((m) => m.g === g);
      const b = unpack(s.start);
      for (const m of keep) R.applyTo(b, s.turn, m.from, m.to);
      s.steps = keep;
      s.left = gone[0].was || gone.map((m) => m.die).concat(s.left); // the dice as they lay before
      this.setBoard(b);
      return true;
    }
    swapDice() {
      const s = this.s;
      if (s.phase !== 'move' || s.left.length !== 2 || s.left[0] === s.left[1]) return false;
      s.left.reverse();
      return true;
    }
    canFinishTurn() { return this.s.phase === 'move' && !this.legal().length; }

    endTurn() {
      const s = this.s;
      if (!this.canFinishTurn()) throw new Error('There is still a move to play.');
      s.log.push({ t: 'move', p: s.turn, d: s.dice, steps: s.steps.map(({ from, to, die, hit }) => ({ from, to, die, hit })), b: s.start, e: s.board, c: this.ctx() });
      const kind = R.wonBy(this.board, s.turn);
      if (kind) return this.finish(s.turn, kind, 'off');
      s.turn = 1 - s.turn;
      s.dice = null; s.left = []; s.steps = []; s.start = s.board;
      s.phase = 'roll';
    }

    // What giving up is worth: a plain loss once anything is off, otherwise the caller says.
    resign(p, kind = 1) {
      const s = this.s;
      if (s.phase === 'over') throw new Error('The game is over.');
      s.log.push({ t: 'resign', p, kind });
      this.finish(1 - p, kind, 'resign');
    }

    finish(winner, kind, how) {
      const s = this.s;
      const counts = s.length || !s.jacoby || s.cube > 1 || how === 'drop' ? kind : 1; // Jacoby: no gammons on an unturned cube in unlimited play
      const points = counts * s.cube;
      s.score[winner] = s.length ? Math.min(s.length, s.score[winner] + points) : s.score[winner] + points; // points beyond the match length do not count
      s.phase = 'over';
      s.result = { winner, kind, how, points, cube: s.cube, jacobyCut: counts !== kind, matchOver: !!s.length && s.score[winner] >= s.length };
      s.games.push({ winner, kind, how, points, cube: s.cube });
    }

    // What the computer player is allowed to know.
    ctx() {
      const s = this.s;
      return { length: s.length, away: [this.away(0), this.away(1)], cube: s.cube, owner: s.owner, crawford: s.crawford, cubeOn: s.cubeOn && s.length !== 1, jacoby: s.jacoby && !s.length };
    }
  }

  const api = { Match, pack, unpack };
  if (node) module.exports = api;
  else Object.assign((root.BG = root.BG || {}), api);
})(typeof self !== 'undefined' ? self : globalThis);
