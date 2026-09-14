# Backgammon

A mobile-first backgammon game: a full official rules engine, match play with
a doubling cube and the Crawford rule, four tiers of AI opponent, and
cryptographically fair dice. No build step, no dependencies — open
`index.html` in a browser or run the tiny static server.

## Play it

```
npm run serve   # serves the app at http://localhost:8080
```

Or just open `index.html` directly in a browser. It's designed for a phone
screen (portrait, safe-area aware, touch targets sized for fingers) but works
fine on desktop too.

## Rules implemented

Sourced against the U.S. Backgammon Federation's tournament rules and the
standard reference rules used across the backgammon community (see
citations below); this is match play, not money play, so the Jacoby rule
and automatic doubles/beavers (money-game-only conventions) are intentionally
not implemented.

- **Setup**: 2 checkers on the 24-point, 5 on the 13-point, 3 on the 8-point,
  5 on the 6-point, per side (30 checkers, 15 each).
- **Movement**: a full legal-turn generator that enforces the official rule
  that you must use both dice if any legal way exists to do so, and if only
  one of two different dice can be played, you must play the higher one.
- **Bar**: a checker on the bar must re-enter (in the opponent's home board)
  before any other checker may move; a closed six-prime forfeits the roll.
- **Bearing off**: only once all 15 checkers are in the home board; a die
  bears off the matching point exactly, or the highest remaining point with
  an oversized die once no checker sits on a higher point.
- **Doubling cube**: starts centered at 1; either player may double before
  rolling (not before the very first roll of a game, since that roll is also
  what decides who moves first); the opponent accepts (and takes ownership of
  the cube) or concedes the game at the pre-double value. No doubling twice
  in a row.
- **Crawford rule**: the game immediately after a player first reaches one
  point from winning the match is played with no doubling allowed; normal
  cube use resumes in every game after that.
- **Scoring**: 1x for a normal win, 2x for a gammon (loser bore off nothing),
  3x for a backgammon (loser bore off nothing and still has a checker on the
  bar or in the winner's home board) — all multiplied by the cube's value.
- **Opening roll**: each side rolls one die; the higher goes first and plays
  both numbers as their first move; ties are re-rolled.

## Fair dice

Every roll goes through `js/dice.js`, which uses the platform's
cryptographically secure RNG:

- In the browser: `crypto.getRandomValues()` with manual rejection sampling
  (`byte % 6` would slightly favor low faces, since 256 isn't a multiple of
  6 — this discards out-of-range bytes so all six faces are exactly equally
  likely).
- In Node (tests, and any server-side use): `crypto.randomInt(1, 7)`, which
  applies the same kind of rejection sampling internally.

`test/dice.test.js` verifies this with a chi-square goodness-of-fit test over
60,000 rolls, in addition to range/shape checks.

## AI difficulty tiers

All four tiers only ever play strictly legal moves (from the same
`Rules.generateTurns` the human plays against) — difficulty comes from move
*quality*, not from bending any rules:

| Level | Approach |
|---|---|
| Beginner | Picks a uniformly random legal turn. |
| Intermediate | 1-ply heuristic (pip count, made points, blot exposure via a standard "shot count" table), sampling among its better options so it stays beatable. |
| Advanced | The same heuristic, always playing its single best-scoring option. |
| Expert | Shortlists its best few candidates by the 1-ply heuristic, then runs a shallow expectimax over all 21 possible dice rolls to estimate the opponent's best reply to each, and picks the move that comes out ahead after that. |

Cube decisions (offering/accepting a double) use a simple heuristic-score
threshold per level — a deliberate simplification, not a real cube-equity
rollout engine, but it makes sensible, difficulty-appropriate decisions.

`test/ai.test.js` includes a simulated-games check that Advanced and Expert
win a clear majority of games against Beginner, so the tiers are verified to
actually differ in strength, not just in name.

## Architecture

Framework-free, dependency-free JavaScript, split so the rules/AI can be unit
tested in Node and reused as-is in the browser:

- `js/rules.js` — board representation, legal move generation, move
  application. Pure functions, no randomness, no UI.
- `js/dice.js` — fair dice rolling.
- `js/match.js` — score, doubling cube, and Crawford-rule state machine.
- `js/ai.js` — the four difficulty tiers.
- `js/game.js` — the turn state machine tying the above together
  (framework-agnostic; drives itself via `setTimeout` for AI pacing, which is
  configurable so it can also run instantly in tests).
- `js/ui.js` — DOM rendering and touch/click interaction for the mobile UI.
- `index.html` / `styles.css` — the mobile-first page and styling.

## Tests

```
npm test
```

31 tests across the rules engine, dice fairness, match/cube/Crawford logic,
the AI tiers, and full state-machine integration (simulated AI-vs-AI matches
that exercise doubling, Crawford, and match completion end-to-end).

## Sources consulted for the rules

- U.S. Backgammon Federation tournament rules
- Standard backgammon reference rules (bearing off, the doubling cube,
  Crawford rule, entering from the bar, and gammon/backgammon scoring) as
  described across usbgf.org, bkgm.com, and other widely-used backgammon
  reference sites.
