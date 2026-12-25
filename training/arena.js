// node arena.js <bot> <opponent> <count> <length> <seed> : plays <count> matches of <length> points (0 = single
// money games, -1 = the same without a cube) and prints one JSON line of results and habits for <bot>. Every match is played twice with the same
// dice and the seats swapped, which removes much of the luck. Seats never see each other's rolls or a future roll.
const N = require('../js/net.js'), R = require('../js/rules.js');
const [A, B, count, length, seed0] = [process.argv[2], process.argv[3], +process.argv[4], +process.argv[5], +process.argv[6] || 1];
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const S = { games: 0, turns: 0, hits: 0, shots: 0, blots: 0, prime: 0, anchorTurns: 0, escapeTurn: 0, escaped: 0, doubles: 0, offered: 0, takes: 0, wins: 0, gammons: 0, points: 0, made: 0, walled: 0, raceTurn: 0 };
function game(seat, ctx, dice, mind) { // returns points for player 0
  const bot = [seat === 0 ? A : B, seat === 0 ? B : A], me = seat; let b = R.startBoard(), cube = 1, owner = -1, d1, d2, turn = 0, long = 0, escaped = 0, raced = 0;
  const die = () => 1 + Math.floor(dice() * 6);
  do { d1 = die(); d2 = die(); } while (d1 === d2);
  let p = d1 > d2 ? 0 : 1; S.games++;
  const done = (pts) => { S.prime += long; S.raceTurn += raced || turn; if (escaped) { S.escaped++; S.escapeTurn += escaped; } if ((pts > 0) === (me === 0)) { S.wins++; if (Math.abs(pts) > cube) S.gammons++; } S.points += me === 0 ? pts : -pts; return pts; };
  for (let ply = 0; ; ply++, p = 1 - p) {
    const c = { ...ctx, cube, owner };
    if (ply) {
      if (ctx.cubeOn && !ctx.crawford && owner !== 1 - p && (!ctx.length || ctx.away[p] > cube) && N.chooseDouble(b, p, c, bot[p], mind)) {
        const yes = N.chooseTake(b, 1 - p, c, bot[1 - p], mind);
        if (p === me) S.doubles++; else { S.offered++; S.takes += yes; }
        if (!yes) return done(p === 0 ? cube : -cube);
        cube *= 2; owner = 1 - p;
      }
      d1 = die(); d2 = die();
    }
    const e = N.chooseMove(b, p, d1, d2, { ...ctx, cube, owner }, bot[p], mind);
    b = Int8Array.from(e.board);
    if (p === me) {
      const t = N._traits(b, p, e.steps); turn++; S.turns++; S.hits += t.hit; S.shots += t.shots; S.blots += t.blots; S.anchorTurns += t.anchor; S.made += t.points; S.walled += t.prime > 3; long = Math.max(long, t.prime); if (!raced && t.race) raced = turn;
      if (!escaped && !t.back) escaped = turn;
    }
    const w = R.wonBy(b, p);
    if (w) return done((p === 0 ? 1 : -1) * w * cube);
  }
}
let mw = 0, sum = 0, sq = 0; const t0 = Date.now();
for (let m = 0; m < count; m++) {
  let pair = 0;
  for (const seat of [0, 1]) {
    const dice = rng(seed0 * 7919 + m * 104729 + 13), mind = rng(seed0 * 31 + m * 17 + seat + 5);
    let r;
    if (length <= 0) { r = game(seat, { length: 0, away: [0, 0], cubeOn: !length, crawford: false, jacoby: false }, dice, mind); r = (seat === 0 ? r : -r); }
    else {
      const away = [length, length]; let craw = false, seen = false;
      while (away[0] > 0 && away[1] > 0) {
        const pts = game(seat, { length, away: away.slice(), cubeOn: true, crawford: craw, jacoby: false }, dice, mind);
        if (craw) { craw = false; seen = true; }
        away[pts > 0 ? 0 : 1] -= Math.abs(pts);
        if (!seen && Math.min(...away) === 1) { craw = true; seen = true; }
      }
      r = (away[0] <= 0) === (seat === 0) ? 1 : 0;
    }
    pair += r / 2;
  }
  mw += pair; sq += pair * pair;
}
const mean = mw / count, se = Math.sqrt(Math.max(0, sq / count - mean * mean) / count);
console.log(JSON.stringify({ bot: A, against: B, length, count: 2 * count, mean, se, secs: (Date.now() - t0) / 1000, ...S }));
