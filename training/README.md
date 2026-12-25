# How the computer players were made

Everything the game ships was learned from self-play or computed here. GNU Backgammon was used only as an
examiner: none of its weights, tables or evaluations are in the shipped files or in any training target.

## The network

One net for positions in contact (228 inputs, hidden layers of 448 and 32) and one for races (212, 64, 16), each giving the
chance to win, win a gammon, win a backgammon, lose a gammon and lose a backgammon. A third, tiny one (212, 32) throws out hopeless
plays during the search. Weights are stored as int16 with one scale per row in `js/brain.js` (378 KB). Bear-offs with every
checker home use an exact table worked out in the browser.

1. `td.c`: 15 minutes of TD(0) self-play from random weights (1.7 million games).
2. `gen.c`: positions from self-play. About one game in eight starts from scattered checkers and most of the others open with noisy
   play. Each position is labelled with the average best reply over the 21 rolls, plus the corrections found later in
   the same game (a TD(lambda) return with the luck of the dice removed). `relabel.c` changes lambda without replaying.
3. `fit.py` for the main nets, `prune.py` for the tiny one, then back to 2 with the better net. Three rounds, on 1.5, 1.5 and
   3 million contact positions and 0.5 and 0.6 million race positions. About an hour in all on four shared cores.

These are the steps that made the shipped weights, tidied up. The commands have been run in this order at toy size, but the
full run has not been repeated, and with several threads it will not give the same bytes twice.

```
S=/path/to/repo; F="-O3 -march=native -ffast-math -mprefer-vector-width=512"      # work in a scratch directory
for p in td gen relabel rates duel check; do gcc $F $S/training/$p.c -o $p -lm -lpthread; done
gcc $F -shared -fPIC $S/training/lib.c -o lib.so -lm; export LIB=./lib.so; fit() { python3 $S/training/fit.py "$@"; }
./td td.bin 900 128 3
./gen td.bin d1.dat 1500000 3 101 0.9;  SHAPE=256,32,64,16 ONLY=contact fit g1.bin 6 td.bin d1.dat
RACE=1 ./gen g1.bin r1.dat 500000 3 201 1;  ./gen g1.bin d2.dat 1500000 3 112 0.9
SHAPE=256,32,64,16 ONLY=race fit g2r.bin 30 g1.bin r1.dat;  SHAPE=256,32,64,16 ONLY=contact fit g2a.bin 8 g2r.bin d1.dat d2.dat
SIB=d2.dat ./gen g2a.bin s2.dat 3000000 1 5;  python3 $S/training/prune.py g2a.bin s2.dat g2.bin 6
RACE=1 ./gen g2.bin r2.dat 600000 3 301 1;  ./gen g2.bin d3.dat 3000000 3 302 0.9
./relabel g1.bin d2.dat d2w.dat 0.9 0.97;  ./relabel g2.bin d3.dat d3w.dat 0.9 0.97
SHAPE=448,32,64,16 ONLY=race LR=0.003 fit g3r.bin 25 g2.bin r2.dat;  SHAPE=448,32,64,16 ONLY=contact fit g3a.bin 8 g3r.bin d2w.dat d3w.dat
SIB=d3.dat ./gen g3a.bin s3.dat 4000000 1 5;  python3 $S/training/prune.py g3a.bin s3.dat g3.bin 6
python3 $S/training/pack.py g3.bin $S/js/brain.js;  node $S/training/met.js build 1.13
```

## How strong it is

The exam (`refset.py`, `mark.py`, `exam.js`) is 3,000 decisions from self-play, every play priced by gnubg looking two rolls
ahead, cubeless. The score is 500 x average equity lost, the usual error-rate scale. +/- is one standard error throughout.
The judge is a gnubg evaluation, not a rollout, so it has errors of its own and is likely to favour gnubg's row.

| Player | Error rate |
| --- | --- |
| Our net, no search (Vera) | 2.10 +/- 0.11 |
| Our net, one roll ahead | 1.29 +/- 0.08 |
| Our net, two rolls ahead (Caspian) | 0.51 +/- 0.04 |
| gnubg 0-ply, for comparison (`refgnu.py`) | 1.28 +/- 0.08 |

Head to head, cubeless money play, luck of the dice subtracted (`bench.py`, `duel.c`; both use the C search, not the browser code):

| Match-up | Points a game | Games |
| --- | --- | --- |
| No search against gnubg 0-ply | -0.039 +/- 0.008 | 800 |
| One roll ahead against gnubg 0-ply | +0.008 +/- 0.008, level | 800 |
| One roll ahead against no search | +0.043 +/- 0.003 | 4,954 |
| Two rolls ahead against no search | +0.077 +/- 0.007 | 1,305 |

Two rolls ahead has not been played against gnubg, and nothing here has been played against gnubg's stronger settings.

**Rules.** `check.c` and `check.js`: on 230,000 random positions and rolls (76,919 with a checker on the bar, 28,200 bearing off)
`js/rules.js`, the fast generator in `js/net.js` and the C generator allowed exactly the same plays. JavaScript and C evaluations
differed by at most 0.0022. `legal.py`: gnubg allowed exactly the same plays on 7,500 more (2,070 with a checker on the bar).

**Match equity table.** Computed by `met.js` with our own engine from the opening rolls, smallest scores first. Self-play ends in 27%
gammons where the net expects 24% from the opening, so gammon chances are raised by 1.13 there. Against gnubg's
table: largest difference 0.82 percentage points (2-away against 4-away), average 0.09.

**Cube.** Janowski's model on top of the search. On 1,500 positions (646 money, 854 match) against gnubg 2-ply (`refcube.py`, `cube.js`):

| | Doubles agree, money | Takes agree, money | Doubles agree, match | Takes agree, match |
| --- | --- | --- | --- | --- |
| One roll ahead (all but Caspian) | 93.3% | 97.7% | 89.9% | 97.8% |
| Two rolls ahead (Caspian) | 94.9% | 98.0% | 93.1% | 98.0% |

The average cost of our choices, by gnubg's reckoning, was between 0.0006 and 0.0026 of the cube.

## The nine opponents

All nine share the net. Style is a bonus on features of the position a play leaves, added to its equity and capped, plus shifted
cube thresholds and some noise. Everybody but Caspian picks checker plays without search. Habits below come from `arena.js` against
Vera: 1,000 games each without a cube, and 1,000 money games for doubles and takes (Caspian 320 and 300).

| Player | Hits a game | Blots a turn | Chance of being hit | Longest wall | Turns with a 4+ wall | Turns holding an anchor | Back checkers gone by turn | Gammons, % of wins | Doubles a game | Takes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Bibi | 2.5 | 0.66 | 22% | 2.6 | 1.3 | 10.6 | 15.5 | 17% | 0.30 | 54% |
| Rosa | 4.2 | 0.93 | 28% | 3.2 | 3.1 | 5.9 | 12.2 | 22% | 0.58 | 65% |
| Otto | 4.3 | 0.91 | 27% | 4.1 | 6.4 | 9.5 | 15.8 | 22% | 0.66 | 68% |
| Mei | 3.4 | 0.58 | 17% | 3.4 | 3.4 | 10.1 | 14.4 | 27% | 0.22 | 47% |
| Felix | 5.4 | 1.24 | 29% | 3.9 | 5.9 | 8.4 | 16.5 | 34% | 0.85 | 84% |
| Zara | 6.5 | 1.11 | 27% | 3.7 | 4.8 | 8.6 | 15.9 | 35% | 0.67 | 70% |
| Idris | 4.0 | 0.79 | 22% | 3.9 | 5.1 | 10.9 | 16.1 | 31% | 0.64 | 70% |
| Vera | 4.2 | 0.85 | 24% | 3.9 | 4.9 | 6.5 | 13.4 | 27% | 0.67 | 67% |
| Caspian | 4.0 | 0.85 | 23% | 3.9 | 5.0 | 6.4 | 13.5 | 28% | 0.66 | 68% |

The tables show the intended habits, some more clearly than others. Zara's hits, Mei's caution, Felix's loose blots and cubes and Rosa's
early exit stand out. Otto's walls are only a little longer than the rest. Idris holds anchors far longer than Vera, but so do Bibi and
Mei, so that measure alone does not set Idris apart.

| Player | Error rate | 5-point matches won | Points a game, no cube | Rating |
| --- | --- | --- | --- | --- |
| Bibi, The Newcomer | 26.30 +/- 0.75 | 8.5% +/- 0.7 | -0.89 +/- 0.04 | 830 |
| Rosa, The Runner | 14.43 +/- 0.45 | 26.7% +/- 1.1 | -0.45 +/- 0.04 | 1360 |
| Otto, The Builder | 11.15 +/- 0.41 | 30.0% +/- 1.1 | -0.35 +/- 0.04 | 1430 |
| Mei, The Careful One | 7.37 +/- 0.27 | 33.4% +/- 1.1 | -0.23 +/- 0.04 | 1490 |
| Felix, The Gambler | 5.39 +/- 0.22 | 39.4% +/- 1.2 | -0.09 +/- 0.04 | 1590 |
| Zara, The Attacker | 5.03 +/- 0.23 | 42.6% +/- 1.2 | -0.13 +/- 0.04 | 1640 |
| Idris, The Trapper | 3.21 +/- 0.15 | 47.4% +/- 1.2 | -0.13 +/- 0.04 | 1710 |
| Vera, The Professor | 2.10 +/- 0.11 | - | - | 1760 |
| Caspian, The Master | 0.51 +/- 0.04 | - | +0.04 +/- 0.07 | 1850 |

Error rate covers checker play only, not cube mistakes. Matches are 1,600 each against Vera. The bots were tuned on this same exam and
the same dice, so these figures flatter them slightly.

Neighbours against each other on dice not used for tuning, 1,000 five-point matches a pair, as a check on the tuning:
Otto beat Rosa 53.6% +/- 1.6; Mei beat Otto 58.2% +/- 1.6; Felix beat Mei 55.7% +/- 1.5; Zara beat Felix 56.7% +/- 1.6; Idris beat Zara 53.0% +/- 1.5; Vera beat Idris 53.1% +/- 1.5.

**Rating.** The FIBS formula, win chance = 1 / (1 + 10^(-D sqrt(n) / 2000)) for an n-point match, solved for D from the 5-point results against
Vera, then shifted so that Otto, Mei and Felix, taken as club level, average 1500. Sampling error is about 20 points (35 for Bibi). Caspian
is too slow for long series, so that rating comes from the luck-adjusted 52.6% +/- 0.2% of single cubeless games two rolls ahead wins
against no search: D = 91. That leaves out the better cube. The numbers compare the nine with each other. "Club level is 1500" is an assumption; nobody
has checked them against people.

## Speed

On one core of a shared cloud machine, in Node, over the exam's 1,500 second-half decisions, with some light work on the other cores (nothing has been timed on a phone):

| | Median | 95% | Slowest |
| --- | --- | --- | --- |
| Rank plays, one roll ahead | 8 ms | 24 ms | 43 ms |
| Rank plays, two rolls ahead | 104 ms | 302 ms | 515 ms |
| Cube decision, one roll ahead | 2 ms | 4 ms | 6 ms |
| Cube decision, two rolls ahead | 46 ms | 71 ms | 127 ms |

The bear-off table takes about 0.9 s once per visit. It is built in bites of up to 0.27 s while nobody is waiting; a search that needs
it sooner pays for what is missing.

## Known weak spots

- The net expects too few gammons early in the game (24% against 27% in self-play).
- Error rates come from positions of ordinary self-play. Back games and other rare structures are thinly tested.
- Felix, Zara and Idris cannot be told apart by points a game without a cube; only the error rate and the matches separate them.
- Caspian's results against Vera in the browser code alone (320 games) are too few to show an edge, and were played just before
  the search was widened from 4 plays to 5. The exam mark is from the final version.
