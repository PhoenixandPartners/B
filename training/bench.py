# Run inside GNU Backgammon:  BRAIN=x.bin LIB=./lib.so PLIES=0 OPP=0 GAMES=100 SEED=1 gnubg -t -q -p bench.py
# Head to head against gnubg, cubeless money, every game played twice with the same dice and the seats swapped.
# The luck of each roll, by our own net's reckoning, is subtracted; that cannot favour either side on average.
import ctypes, os, random, time
L = ctypes.CDLL(os.environ['LIB']); assert L.load(os.environ['BRAIN'].encode()); L.bear(); L.luck.restype = ctypes.c_float
PL = int(os.environ.get('PLIES', 0)); NG = int(os.environ.get('GAMES', 100)); SEED = int(os.environ.get('SEED', 1)); OPP = int(os.environ.get('OPP', 0))
ci = gnubg.cubeinfo(1, -1, 1, 0, (0, 0), 0); ci['jacoby'] = 0
START = ((0,0,0,0,0,5,0,3,0,0,0,0,5,0,0,0,0,0,0,0,0,0,0,2,0),) * 2
pack = lambda b: (ctypes.c_int8 * 50)(*b[0], *b[1]); unpack = lambda a: (tuple(a[:25]), tuple(a[25:50])); flip = lambda b: (b[1], b[0])
def ours(b, d):
    out = (ctypes.c_int8 * 50)(); n = ctypes.c_int(); L.choose(pack(b), d[0], d[1], PL, out, ctypes.byref(n)); return unpack(out)
def gnu(b, d):
    op, me = list(b[0]), list(b[1]); mv = gnubg.findbestmove(b, ci, dict(cubeful=0, plies=OPP, deterministic=1, prune=1, noise=0.0), d)
    for k in range(0, len(mv), 2):
        f, t = mv[k], mv[k + 1]
        if f == 0: break
        me[f - 1] -= 1
        if t > 0:
            if op[24 - t] == 1: op[24 - t] = 0; op[24] += 1
            me[t - 1] += 1
    return (tuple(op), tuple(me))
def play(rng, seat):
    b = START; t = 0; luck = 0; roll = lambda: (rng.randint(1, 6), rng.randint(1, 6)); d = roll()
    while d[0] == d[1]: d = roll()
    while True:
        mine = t % 2 == seat; s = 1 if mine else -1
        if t: luck += s * L.luck(pack(b), d[0], d[1])
        b = flip(ours(b, d) if mine else gnu(b, d)); l = L.lost(pack(b))
        if l: return s * l, s * l - luck
        t += 1; d = roll()
t0 = time.time(); res = []
def report():
    n = len(res); m = [sum(x[k] for x in res) / n for k in (0, 1)]; se = [(sum((x[k] - m[k]) ** 2 for x in res) / n / n) ** .5 for k in (0, 1)]
    print('RESULT %d-ply against gnubg %d-ply, %d games: raw %+.3f +/- %.3f points a game, luck-adjusted %+.4f +/- %.4f (%.0fs)' % (PL, OPP, 2 * n, m[0], se[0], m[1], se[1], time.time() - t0), flush=True)
for g in range(NG):
    rng = [random.Random(SEED * 1000003 + g) for _ in (0, 1)]; a, b = play(rng[0], 0), play(rng[1], 1); res.append(((a[0] + b[0]) / 2, (a[1] + b[1]) / 2))
    if g % 25 == 24 or g == NG - 1: report()
