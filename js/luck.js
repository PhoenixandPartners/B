// Luck in perspective: what the dice have done over all games, next to what
// fair dice usually do. Pure functions; panel() returns the HTML for Stats.
(function (root) {
  const node = typeof module !== 'undefined' && module.exports;
  const R = node ? require('./rules.js') : root.BG.Rules;
  const unpack = node ? require('./match.js').unpack : root.BG.unpack;

  // Net luck of one game, in points: zero on average, with this standard deviation (145 simulated games).
  const SD = 1.36;
  // The chance that a normal value lies further out than z on one side (Zelen and Severo).
  function beyond(z) {
    const t = 1 / (1 + 0.2316419 * z);
    return 0.3989423 * Math.exp((-z * z) / 2) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  }
  // Total luck over `n` games, and how ordinary that is. `usual`: 19 players in 20 stay within it.
  function weigh(total, n) {
    const sd = SD * Math.sqrt(n), z = Math.abs(total) / sd, one = Math.min(1e4, Math.round(1 / beyond(z)));
    return { total, n, usual: 1.96 * sd, z, one: one > 100 ? Math.round(one / 50) * 50 : one };
  }

  // Checkers on the bar: how many tries brought one in, and how many average dice would have.
  function bar(games) {
    const out = { you: { n: 0, in: 0, due: 0 }, them: { n: 0, in: 0, due: 0 } };
    for (const s of games) {
      if (s.mode !== 'bot') continue;
      for (const e of s.log) {
        if (e.t !== 'move') continue;
        const b = unpack(e.b), foe = (1 - e.p) * 25, shut = (die) => b[foe + die - 1] >= 2; // coming in with a die lands on that point of the other home board
        if (!b[e.p * 25 + R.BAR]) continue;
        const k = [1, 2, 3, 4, 5, 6].filter(shut).length, o = out[e.p === s.you ? 'you' : 'them'];
        if (k === 6 || !e.d) continue; // shut out: no roll could have helped
        o.n++; o.due += 1 - (k / 6) ** 2; if (!shut(e.d[0]) || !shut(e.d[1])) o.in++;
      }
    }
    return out;
  }

  const num = (x) => (Math.abs(x) >= 9.95 ? Math.abs(x).toFixed(0) : Math.abs(x).toFixed(1)), games = (n) => (n === 1 ? 'one game' : `${n} games`);
  function words(w) {
    const down = w.total < 0, side = down ? 'down' : 'up', of = `after ${games(w.n)}`;
    const head = w.z < 0.35 ? 'About even' : `${w.z < 1 ? 'A little luck' : w.z < 1.96 ? 'Luck' : 'Unusual luck'} ${down ? 'against you' : 'on your side'}`;
    const what = w.z < 0.35 ? `Over ${games(w.n)} your good and bad rolls have all but cancelled out.` : `Over ${games(w.n)} the dice have ${down ? 'cost you' : 'given you'} ${num(w.total)} points more than they ${down ? 'gave' : 'took'}.`;
    const span = `With fair dice, 19 players in 20 are between ${num(w.usual)} down and ${num(w.usual)} up ${of}`;
    const so = w.z < 1 ? `${span}, so this is perfectly ordinary.` : w.z < 1.96 ? `${span}. About 1 in ${w.one} is this far ${side}, so it is nothing strange.` : `${span}. ${w.one < 1e4 ? `Only about 1 in ${w.one} is this far ${side}: rare, but fair dice do that too.` : `Fewer than 1 in 10,000 are this far ${side}.`} After a game you can check every roll of it yourself, under Dice record in the menu.`;
    return { head, what, so };
  }
  // With so few tries a share would mislead, so this gives the counts and what average dice would have made of them.
  function fromBar(kept) {
    const b = bar(kept), n = kept.filter((s) => s.mode === 'bot').length, one = (o, who) => `${who} came in ${o.in} ${o.in === 1 ? 'time' : 'times'} in ${o.n} ${o.n === 1 ? 'try' : 'tries'} (fair dice: about ${Math.round(o.due)})`;
    const both = [b.you.n && one(b.you, 'you'), b.them.n && one(b.them, 'the computer')].filter(Boolean);
    return both.length ? ` From the bar, in ${n === 1 ? 'your last game' : `your last ${n} games`}, ${both.join(' and ')}.` : '';
  }
  function panel(stats, kept) {
    const rated = stats.games.filter((g) => g.luck !== undefined), d = stats.dice, out = [];
    if (rated.length) {
      const w = weigh(rated.reduce((t, g) => t + g.luck, 0), rated.length), t = words(w), end = Math.max(w.usual * 1.3, Math.abs(w.total) * 1.12), at = (x) => `${(50 + (x / end) * 50).toFixed(1)}%`;
      out.push(`<div><span class="lab">Your luck</span><p class="luck-h">${t.head}</p>
        <div class="luck" role="img" aria-label="Luck ${w.total < 0 ? 'minus' : 'plus'} ${num(w.total)} points, on a scale where fair dice usually stay within ${num(w.usual)} either way"><i class="band" style="left:${at(-w.usual)};right:${at(-w.usual)}"></i><i class="band in" style="left:${at(-w.usual / 1.96)};right:${at(-w.usual / 1.96)}"></i><i class="zero"></i><i class="you" style="left:${at(w.total)}"></i>
        <span style="left:${at(-w.usual)}">−${num(w.usual)}</span><span style="left:50%">0</span><span style="left:${at(w.usual)}">+${num(w.usual)}</span></div>
        <p>${t.what} ${t.so}</p></div>`);
    }
    const sum = (x) => x.reduce((a, b) => a + b, 0), mean = (x) => (sum(x) ? (x.reduce((q, v, i) => q + v * (i + 1), 0) / sum(x)).toFixed(2) : '–'), pc = (a, n) => (n ? `${Math.round((100 * a) / n)}%` : '–');
    const row = (...c) => `<tr><th scope="row">${c[0]}</th>${c.slice(1).map((x) => `<td class="r">${x}</td>`).join('')}</tr>`;
    out.push(`<div><span class="lab">The dice themselves</span><table class="plain"><tr><th></th><th class="r">You</th><th class="r">Computer</th><th class="r">Fair dice</th></tr>
      ${row('Average die', mean(d.you), mean(d.them), '3.50')}${row('Doubles', pc(d.youDoubles, d.youRolls), pc(d.themDoubles, d.themRolls), '17%')}</table>
      <p class="dim">${d.youRolls} rolls by you, ${d.themRolls} by the computer.${fromBar(kept)}</p></div>`);
    return out.join('');
  }

  const api = { SD, weigh, words, bar, fromBar, panel, beyond };
  if (node) module.exports = api;
  else (root.BG = root.BG || {}).Luck = api;
})(typeof self !== 'undefined' ? self : globalThis);
