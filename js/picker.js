// Choosing an opponent: all nine side by side, weakest first, each with the
// share of matches this player would win against them (js/odds.js).
(function (root) {
  const { Odds, Store, Trophies: T } = root.BG;
  const { $, esc } = root.BG.util;

  const Picker = {
    // The choice to start from: the last opponent, unless there is a reason to suggest another.
    start(levels, last) {
      const g = Store.stats.games, len = last.length, f = this.f = Odds.form(g, Store.book, levels);
      this.levels = levels; this.tip = Odds.suggest(f, g, levels, len);
      if (!g.length && !last.chosen) return Odds.good(f, levels, len).key;
      if (this.tip && last.level === this.tip.bot && last.chosen !== this.tip.bot + this.tip.won) return this.tip.to.key;
      return last.level;
    },
    // Someone who keeps an opponent in spite of the suggestion has made up their mind: remembered until the run ends.
    chosen(key) { return this.tip && key === this.tip.bot ? key + this.tip.won : key; },

    html(levels, last, medal) {
      const now = this.start(levels, last), won = Store.book.bots;
      return `<fieldset id="foes"><legend>Opponents and your chances</legend><div class="foes">${levels.map((x) => `<label><input type="radio" name="level" value="${x.key}" ${x.key === now ? 'checked' : ''}><span>${medal(x.key, 44, ['plain', ...T.TIERS][won[x.key] || 0])}<b>${esc(x.name)}</b><i class="odds"><i></i></i><small></small><em hidden>Good match</em></span></label>`).join('')}</div>
        <div id="foe" aria-live="polite"></div></fieldset>`;
    },
    // Fill in the chances for the length chosen, and the words about whoever is chosen.
    fill(form) {
      const d = new FormData(form), len = +d.get('length'), key = d.get('level'), good = Odds.good(this.f, this.levels, len);
      for (const x of this.levels) {
        const box = form.querySelector(`[name=level][value=${x.key}]`), c = Odds.chance(this.f, x, len), at = box.nextElementSibling;
        at.querySelector('.odds i').style.width = `${Math.round(c * 100)}%`;
        at.querySelector('small').textContent = Odds.short(c);
        at.querySelector('em').hidden = x !== good;
        box.setAttribute('aria-label', `${x.name}, ${x.title}. ${Odds.sentence(c, len)}${x === good ? ' A good match for you.' : ''}`);
      }
      const x = this.levels.find((l) => l.key === key) || good, run = Odds.suggest(this.f, Store.stats.games, this.levels, len);
      const why = run && (x === run.foe || x === run.to) ? run.say : this.f.guess ? `The numbers are a guess until you have finished a few games.${x === good && this.levels.indexOf(x) > 0 && !this.f.games ? ` If backgammon is new to you, start with ${this.levels[0].name}.` : ''}` : '';
      $('foe').innerHTML = `<p><b>${esc(x.name)}, ${esc(x.title.replace(/^The/, 'the'))}</b>${x === good ? ' <strong>A good match for you</strong>' : ''}</p><p>${esc(x.blurb)} ${Odds.sentence(Odds.chance(this.f, x, len), len)}</p>${why ? `<p class="dim">${esc(why)}</p>` : ''}`;
      form.closest('dialog').querySelector('[data-go=begin]').textContent = `Play ${x.name}, ${len > 1 ? `match to ${len}` : len ? 'one game' : 'unlimited'}`;
    },
  };
  root.BG.Picker = Picker;
})(self);
