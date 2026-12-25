# Run inside GNU Backgammon:  BRAIN=x.bin LIB=./lib.so gnubg -t -q -p bench.py
# 1) head to head, cubeless money, against gnubg 0-ply with duplicated dice
# 2) average error of our choices as judged by gnubg 2-ply
import ctypes, os, random, time
L = ctypes.CDLL(os.environ['LIB']); assert L.load(os.environ['BRAIN'].encode())
PL = int(os.environ.get('PLIES', 0)); NG = int(os.environ.get('GAMES', 100)); NE = int(os.environ.get('ERRS', 400)); SEED = int(os.environ.get('SEED', 1))
OPP = int(os.environ.get('OPP', 0))
ci = gnubg.cubeinfo(1, -1, 1, 0, (0, 0), 0); ci['jacoby'] = 0
ec = lambda p: dict(cubeful=0, plies=p, deterministic=1, prune=1, noise=0.0)
START = ((0,0,0,0,0,5,0,3,0,0,0,0,5,0,0,0,0,0,0,0,0,0,0,2,0),) * 2
pack = lambda b: (ctypes.c_int8 * 50)(*b[0], *b[1])
unpack = lambda a: (tuple(a[:25]), tuple(a[25:50]))
flip = lambda b: (b[1], b[0])
def ours(b, d, plies=PL):
    out = (ctypes.c_int8 * 50)(); n = ctypes.c_int(); L.choose(pack(b), d[0], d[1], plies, out, ctypes.byref(n)); return unpack(out), n.value
def apply(b, mv):
    op, me = list(b[0]), list(b[1])
    for k in range(0, len(mv), 2):
        f, t = mv[k], mv[k + 1]
        if f == 0: break
        me[f - 1] -= 1
        if t > 0:
            if op[24 - t] == 1: op[24 - t] = 0; op[24] += 1
            me[t - 1] += 1
    return (tuple(op), tuple(me))
def gnu(b, d, p): return apply(b, gnubg.findbestmove(b, ci, ec(p), (d[0], d[1])))
def over(b): return L.lost(pack(b))
def play(rng, seat):
    b = START; t = 0; roll = lambda: (rng.randint(1, 6), rng.randint(1, 6)); d = roll()
    while d[0] == d[1]: d = roll()
    while True:
        b = flip(ours(b, d)[0] if t % 2 == seat else gnu(b, d, OPP)); l = over(b)
        if l: return l if t % 2 == seat else -l
        t += 1; d = roll()
t0 = time.time(); res = []
for g in range(NG):
    res.append(sum(play(random.Random(SEED * 1000003 + g), s) for s in (0, 1)) / 2)
if res:
    m = sum(res) / len(res); se = (sum((x - m) ** 2 for x in res) / len(res) / len(res)) ** .5
    print('RESULT vs gnubg %d-ply: %+.3f ppg +/- %.3f over %d games (%.0fs)' % (OPP, m, se, 2 * NG, time.time() - t0), flush=True)
rng = random.Random(SEED); tot = {'ours': 0, 'gnu0': 0}; n = same = 0; b = START
ev = lambda b: -gnubg.evaluate(flip(b), ci, ec(2))[5] if not over(flip(b)) else over(flip(b))
while n < NE:
    d = (rng.randint(1, 6), rng.randint(1, 6)); mine, k = ours(b, d)
    if k > 1:
        best = gnu(b, d, 2); g0 = gnu(b, d, 0); eb = ev(best); n += 1; same += mine == best
        for key, m in (('ours', mine), ('gnu0', g0)):
            if m != best: tot[key] += max(0, eb - ev(m))
    b = flip(mine)
    if over(b): b = START
if NE: print('RESULT error/decision x500 (PR scale): ours %.2f, gnubg 0-ply %.2f, exact agreement %.0f%% over %d decisions' % (500 * tot['ours'] / n, 500 * tot['gnu0'] / n, 100 * same / n, n), flush=True)
