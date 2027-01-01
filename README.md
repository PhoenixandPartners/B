# Backgammon

A complete backgammon game for phone, tablet and desktop. No build step, nothing
to install, no accounts, no ads.

```
npm run serve     # http://localhost:8080
npm test          # rules, dice, matches, engine, lessons, trophies, review, 3D, online play
npm run test:browser   # plays whole games, tournaments and online matches through the real page (needs Playwright)
VIEW=3d npm run test:browser   # the same on the 3D board
```

Opening `index.html` straight from disk also works.

## What is in it

- **Nine opponents with different styles**, from Bibi, who is new to the game,
  to Caspian, the Master. All of them play by the same rules and see only what
  you see: the position, the dice on the table and the score.
- **Tournaments**: three knockout cups and three leagues in which the computer
  players compete as well. See below.
- **Play and follow one friend** online, when the game is published as a Claude
  artifact. See below.
- **Two players** on one screen, with an option to turn the board around.
- **Single games, matches to 1, 3, 5, 7 or 11, and unlimited play**, with or
  without the doubling cube.
- **Dice you can check.** See below.
- **Tap or drag**, any legal order, one checker with both dice in one go, undo
  one step at a time, confirm at the end of the turn.
- **Hints and a coach** who speaks up before a serious mistake, if you want one.
- **A full game review.** See below.
- **A fair match**: every opponent shows your own chance of beating them, worked
  out from your results, and one is marked as a good match for you.
- **Luck in perspective**: Stats shows your luck over all games next to the range
  that fair dice usually give.
- **Trophies**: a medal for each opponent, achievements, a rating, and prizes to
  play with.
- **Eight short lessons** on the real board, from which way to move to when to
  double.
- **Boards and checkers** chosen separately, including a high-contrast board.
- **Flat or 3D**, switched at any moment from the menu, Boards or Settings. See below.
- A match is saved after every action and picks up exactly where it stopped.
- Works with keyboard and screen readers, and respects reduced motion.

## Tournaments

Six events of rising strength. A cup has eight players: quarter-finals, semi-finals
and a final two points longer; the four who lose first play on for the Plate, and the
losers of the semi-finals for third place. A league has six players who all meet
once; matches won, then points difference, then the matches between those level,
then points won decide the order. Matches are to 1, 3, 5 or 7 points with the cube
and the Crawford rule.

- **The other matches are really played**: the same engine, levels and sealed dice as
  a game against you, one turn at a time, in the gaps of your own game. No result is
  ever made up. Any match, running or finished, can be watched on the board, and a
  finished game can be reviewed. The tables wait when you leave the tournament.
- A finished game is kept as its secret and its choices, about 250 letters. The dice
  follow from the secret, so playing a record back also checks it.
- A tournament has its own place in storage beside the friendly match.
- Hints are allowed, but then the tournament gives no trophy.

`js/cup.js` holds the rules and the records (no screen), `js/cup-hall.js` plays the
other tables, `js/cup-watch.js` shows a match on the board, `js/cup-ui.js` and
`css/cup.css` are the screens, and `js/cup-art.js` paints the cups.

## Playing and following a friend

Two people open the same link. Each has their own game: settings, trophies, rating,
tournaments and matches against the computer stay separate. **Play a friend** on the
home screen adds the other person:

- **Follow**: rating, trophies, cups, accuracy and results against each computer player
  side by side, your games against each other, and their latest games. Any of those can
  be watched on the board, with pause, step and speed, or reviewed.
- **Play**: one match at a time, to 1, 3, 5, 7 or 11 points or unlimited, with or without the
  cube. Both can close the page at any moment and go on later. There is no clock. Hints and
  the coach are off; the review afterwards is there for both. Online games count between the
  two of you, not for the rating or the trophies.
- **One friend only.** No lobby and no chat. Once a friend is chosen, everybody else is
  ignored.
- **Sharing is off until you turn it on**, and turning it off deletes what was shared. What
  is shared can be read by anyone the page is shared with. It never includes settings,
  a game still going on, or anything that gives away a coming roll.

Neither side can choose or foresee a roll. Each client fixes a chain of 4096 numbers at
the start, in which every number is the SHA-256 of the next one, and shows only the
first. For every roll both show their next number; anyone can check that it belongs to
the chain, and the dice follow from both. Someone who could still double must say that
they roll before the other number is given. **Menu, Dice record** checks every roll of
the match again. Each client plays the other's moves through its own rules, and stops
the match with a clear message if anything does not fit.

`js/online.js` has the whole protocol at the top, and no screens; `js/online-play.js` is
the board during an online match; `js/friend-ui.js` and `css/friend.css` are the pages.

Each person writes only below `players/<own id>/` and reads the friend's:

| Document | Content |
|---|---|
| `players/<id>` | Nickname, rating, trophies, cups, results, accuracy, last seen |
| `players/<id>/games/<game>` | One finished game, dice and moves only; the latest 40 are kept |
| `players/<id>/matches/<match>` | This player's own side of an online match, a list that only grows |
| `data/users/<id>/online` | Private: the friend, the seed of the match going on, results |

The artifact therefore needs these rules: `players` read interact, write admin;
`players/{self}` read interact, write interact. A friend from outside the owner's
organisation has to be invited as an Editor, or nothing they do can be saved. Such a
guest may be given no id: then they get one of their own, and the seed and their results
stay in their browser. That is why Editors may write below `players`; what they could
change there of somebody else's, the other page would notice and stop the match.

## The game review

After a game, or later from Stats, the review goes over every move by both sides:

- One line on who won and why, an accuracy score each and the strength that play
  corresponds to, and a graph of your winning chances with the moments that decided
  the game on it: the best find, the costliest mistake and the luckiest roll of each side.
- What to work on: the one or two habits that cost you the most, counted, not guessed.
- How much of the result came from the dice and how much from the moves, in points.
- Every move gets a class, from *brilliant* (right, and bold: it takes a real risk
  that the safer moves were clearly worse than) through *best*, *good*,
  *inaccuracy* and *mistake* to *blunder*, plus *missed chance* for a hit passed up
  in a move that cost dearly. Doubles, takes and drops are judged too.
- Step through the game on the board, with a comment on each move. The comments
  are built from things counted in the position: how many of the 36 rolls hit, which
  points were made or broken, how long the wall is.
- For a mistake, your move and the better one are drawn together, a broken arrow and a
  solid one. Tap either, or any other good move, to see it played.
- Try your own mistakes again as a set of puzzles, with three tries, hints and a score.
  Any move that costs less than 0.008 counts as right.
- Keys: left and right, space for the next move, N for the next mistake, B for the best
  move, R to try again, P to play on by itself, Esc for the report.

The scale is points lost against the best move at the current stake: under 0.02 is
fine, 0.04 a mistake, 0.08 a blunder. Accuracy is the average of
`100 × e^(−7.5 × loss)` over the moves that were not forced.

## The 3D board

The same board as a solid object under a lamp, with every board and checker set
carried over from the flat artwork. Flat is the default. The 3D parts (about
600 KB) are fetched the first time 3D is switched on, and if they cannot be
loaded or the browser has no WebGL 2, the game says so and stays flat.

It only draws. The position, the turn and the dice come from the same code as on
the flat board. A throw is worked out as two tumbling cubes, and the numbers, which
were fixed before the throw began, are put on the cubes so that the right ones
finish on top. No face changes on the way; `test/solid.test.js` checks that for
all 36 rolls.

Nothing is drawn while nothing moves, and a device that cannot keep up gets a
slightly softer picture instead of a slower one.

## The dice

Before the first roll of a game, 32 random bytes are drawn from the device's
cryptographic generator. Every roll of that game follows from them, and their
SHA-256 fingerprint is shown in **Menu, Dice record** from the start. When the
game is over the 32 bytes are shown too, so anyone can confirm that no roll was
chosen along the way:

```
fingerprint = SHA-256(secret)
roll n      = bytes of SHA-256(secret + ":" + n), skipping bytes over 251;
              the first two left give the dice as  byte % 6 + 1
```

Skipping the bytes over 251 is what makes all six numbers exactly equally
likely. The computer player runs separately and is never sent the secret; a test
checks that.

## The rules

The usual tournament rules, tested against an independent reading of them in
`test/rules.test.js`:

- Both dice must be played if any order allows it. If only one can be, it is the
  higher where there is a choice. The game only ever offers moves that keep to
  this, in whichever order you like.
- Opening: one die each, higher starts and plays both numbers, ties roll again.
- Cube: before your roll, only if it is centred or yours. Dropping loses the
  current stake. It is not offered in a 1-point match, in the Crawford game, or
  when it could only help the opponent.
- Crawford: the first game after someone reaches one point from winning is played
  without the cube.
- A gammon counts double, a backgammon triple. In unlimited play the Jacoby rule
  applies: they count once until the cube has been turned.

These follow the commonly published tournament rules. The federation sites
themselves could not be opened from the environment this was written in, so if
you need the letter of a particular federation's rulebook, check it there.

## The computer player

A small neural network, trained for this project by playing against itself. It
starts from nothing but the rules. `training/` has the code and the measured
results, including how it compares with GNU Backgammon, which was used only as a
referee and contributes no data to this repository.

The network estimates the chances of winning, winning a gammon and so on. On top
of it sit a search over the coming rolls and cube decisions that take the match
score into account. It runs on your device, in a background worker.

Accuracy, luck and the hints are this engine's opinion. It is strong, but it is
not an oracle.

## Layout

| File | Purpose |
|---|---|
| `js/rules.js` | Moves, legality, scoring of a finished game |
| `js/dice.js` | Sealed dice |
| `js/match.js` | One match as plain data and the only ways it may change |
| `js/net.js`, `js/brain.js` | The engine and its weights |
| `js/engine.js`, `js/worker.js` | Runs the engine off the main thread |
| `js/geo.js`, `js/art.js` | Where everything sits, and painting it |
| `js/painter.js`, `js/paint-worker.js` | Keeps the painting off the main thread, and keeps what is painted |
| `js/board.js` | The board on screen: checkers, dice, cube, touch, keyboard |
| `js/board3d.js`, `board3d.css` | The same board in 3D, loaded when it is first wanted |
| `js/solid.js`, `js/craft3d.js` | For 3D: camera, stacking and tumbling dice; shapes and surfaces |
| `js/vendor/three.min.js` | The parts of three.js the 3D board uses |
| `js/play.js` | Runs a match: turns, undo, hints, coach |
| `js/review.js`, `js/reviewer.js` | The game review: judgement and words, then the screens (styled in `css/review.css`) |
| `js/learn.js`, `js/trophies.js`, `js/store.js`, `js/sound.js` | Lessons, trophies, saving, sound |
| `js/odds.js`, `js/picker.js`, `js/luck.js` | Your chances against each opponent, choosing one, luck over many games |
| `js/finale.js` | The moment after a win |
| `js/online.js`, `js/online-play.js`, `js/friend-ui.js` | Playing and following one friend |
| `js/app.js`, `app.css`, `sheets.css` | Screens around the board |
| `training/` | How the network was made and measured |

Everything you do is kept in this browser's local storage. When the game is
published as a Claude artifact, it also keeps a copy in your own private part of
that page's database, so trophies and the match in progress survive a cleared
browser and follow you between devices. If you turn on sharing with a friend, what is
listed under *Playing and following a friend* is kept there too, where they can read it.
Nothing is sent anywhere else.

## Licences

The fonts in `fonts/` (Rozha One and Hanken Grotesk) are under the SIL Open Font
License; the licence texts are beside them.

`js/vendor/three.min.js` is three.js 0.188.0 under the MIT License
(`js/vendor/three.LICENSE.txt`), cut down to what `js/board3d.js` and
`js/craft3d.js` use. To make it again: install `three` and `esbuild` from npm in an
empty folder, write an entry file with `export { ... } from 'three'` naming the
classes and constants those two files mention as `T.`, and run

```
esbuild entry.js --bundle --minify --format=iife --global-name=THREE --target=es2020 --outfile=three.min.js
```

The copy here was also given an empty stand-in for the headset code
(`WebXRManager`) and had comments and spare spaces removed from the shader texts,
which only makes it smaller.
