const test = require('node:test');
const assert = require('node:assert/strict');
const Match = require('../js/match.js');
const Rules = require('../js/rules.js');

function boardWithWinner(winner, { loserOff = 0, loserOnBar = false, loserInWinnerHome = false } = {}) {
  const b = { points: new Array(24).fill(0), bar: { white: 0, black: 0 }, off: { white: 0, black: 0 } };
  b.off[winner] = 15;
  const loser = winner === 'white' ? 'black' : 'white';
  b.off[loser] = loserOff;
  if (loserOnBar) b.bar[loser] = 1;
  if (loserInWinnerHome) {
    const [start] = Rules.homeRange(winner);
    b.points[start] = winner === 'white' ? -1 : 1;
  } else if (loserOff === 0 && !loserOnBar) {
    b.points[10] = winner === 'white' ? -1 : 1; // outside winner's home -> gammon, not backgammon
  }
  return b;
}

test('normal win awards 1 point times the cube', () => {
  let m = Match.createMatch(7, 'white');
  const board = boardWithWinner('white', { loserOff: 3 });
  m = Match.applyGameResultFromBoard(m, 'white', board);
  assert.equal(m.score.white, 1);
  assert.equal(m.score.black, 0);
});

test('gammon awards 2 points, backgammon awards 3', () => {
  let m = Match.createMatch(11, 'white');
  const gammonBoard = boardWithWinner('white', { loserOff: 0 });
  const afterGammon = Match.applyGameResultFromBoard(m, 'white', gammonBoard);
  assert.equal(afterGammon.score.white, 2);

  const bgBoard = boardWithWinner('white', { loserOff: 0, loserOnBar: true });
  const afterBg = Match.applyGameResultFromBoard(m, 'white', bgBoard);
  assert.equal(afterBg.score.white, 3);
});

test('doubling cube multiplies the score, and resets after each game', () => {
  let m = Match.createMatch(15, 'white');
  m = Match.offerDouble(m, 'white');
  m = Match.acceptDouble(m);
  assert.equal(m.cube.value, 2);
  assert.equal(m.cube.owner, 'black');

  const board = boardWithWinner('white', { loserOff: 3 });
  m = Match.applyGameResultFromBoard(m, 'white', board);
  assert.equal(m.score.white, 2); // 1 point * cube value 2
  assert.equal(m.cube.value, 1); // cube resets to center for the next game
  assert.equal(m.cube.owner, null);
});

test('declining a double ends the game at the pre-double value with no gammon multiplier', () => {
  let m = Match.createMatch(7, 'white');
  m = Match.offerDouble(m, 'white'); // cube was 1, would become 2
  m = Match.declineDouble(m);
  assert.equal(m.score.white, 1); // wins at the OLD value (1), not the offered value
  assert.equal(m.score.black, 0);
});

test('cannot double twice in a row without the opponent owning the cube in between', () => {
  let m = Match.createMatch(7, 'white');
  m = Match.offerDouble(m, 'white');
  m = Match.acceptDouble(m); // black now owns the cube
  assert.equal(Match.canDouble(m, 'white'), false);
  assert.equal(Match.canDouble(m, 'black'), true);
});

test('Crawford rule: cube disabled the game right after a player reaches one-away', () => {
  let m = Match.createMatch(5, 'white');
  m.score.white = 3; // one away from a 5-point match
  const board = boardWithWinner('white', { loserOff: 3 });
  const after = Match.applyGameResultFromBoard(m, 'white', board);
  assert.equal(after.score.white, 4);
  assert.equal(after.matchOver, false);
  assert.equal(after.crawfordGame, true);
  assert.equal(Match.canDouble(after, 'white'), false);
  assert.equal(Match.canDouble(after, 'black'), false);
});

test('post-Crawford: cube use resumes normally the game after Crawford', () => {
  let m = Match.createMatch(5, 'white');
  m.score.white = 4; // already one-away; this game IS the Crawford game
  m.crawfordGame = true;
  assert.equal(Match.canDouble(m, 'white'), false);

  const board = boardWithWinner('black', { loserOff: 3 });
  m = Match.applyGameResultFromBoard(m, 'black', board); // black wins the Crawford game itself
  assert.equal(m.crawfordGame, false);
  assert.equal(m.crawfordPlayed, true);
  assert.equal(Match.canDouble(m, 'white'), true);
  assert.equal(Match.canDouble(m, 'black'), true);
});

test('match ends when a player reaches the match length', () => {
  let m = Match.createMatch(3, 'white');
  m.score.white = 2;
  const board = boardWithWinner('white', { loserOff: 3 });
  m = Match.applyGameResultFromBoard(m, 'white', board);
  assert.equal(m.matchOver, true);
  assert.equal(m.winner, 'white');
});

test('pointsToWin counts down correctly', () => {
  let m = Match.createMatch(7, 'white');
  m.score.white = 4;
  assert.equal(Match.pointsToWin(m, 'white'), 3);
  assert.equal(Match.pointsToWin(m, 'black'), 7);
});
