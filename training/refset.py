# Run inside GNU Backgammon: BRAIN=x.bin LIB=./lib.so OUT=ref1.bin N=1500 SEED=1 gnubg -t -q -p refset.py
# Builds a fixed exam: positions from self-play, every legal play priced by gnubg 2-ply (0-ply for hopeless ones).
# Used only to mark our choices, never to train. Record: board 50, d1, d2, int n, n * (board 50, float equity for the mover)
import ctypes, os, random, struct
L = ctypes.CDLL(os.environ['LIB']); assert L.load(os.environ['BRAIN'].encode())
N = int(os.environ['N']); SEED = int(os.environ['SEED']); PLIES = int(os.environ.get('PLIES', 2)); f = open(os.environ['OUT'], 'wb')
ci = gnubg.cubeinfo(1, -1, 1, 0, (0, 0), 0); ci['jacoby'] = 0
ec = lambda p: dict(cubeful=0, plies=p, deterministic=1, prune=1, noise=0.0)
START = ((0,0,0,0,0,5,0,3,0,0,0,0,5,0,0,0,0,0,0,0,0,0,0,2,0),) * 2
pack = lambda b: (ctypes.c_int8 * 50)(*b[0], *b[1]); flip = lambda b: (b[1], b[0])
B = (ctypes.c_int8 * (50 * 4096))()
def legal(b, d):
    n = L.legal(pack(b), d[0], d[1], B); raw = bytes(B)[:50 * n]; v = [x - 256 if x > 127 else x for x in raw]
    return [(tuple(v[50 * i:50 * i + 25]), tuple(v[50 * i + 25:50 * i + 50])) for i in range(n)]
def price(b, p):  # b as the mover left it
    l = L.lost(pack(flip(b)))
    return float(l) if l else -gnubg.evaluate(flip(b), ci, ec(p))[5]
rng = random.Random(SEED); b = START; n = 0
while n < N:
    d = (rng.randint(1, 6), rng.randint(1, 6)); mv = legal(b, d)
    if len(mv) > 1:
        e = [price(m, 0) for m in mv]; top = max(e); order = sorted(range(len(mv)), key=lambda i: -e[i])
        deep = [i for k, i in enumerate(order) if e[i] > top - 0.35 and k < 16]
        for i in deep: e[i] = price(mv[i], PLIES)
        f.write(pack(b)); f.write(bytes(d)); f.write(struct.pack('<i', len(mv)))
        for m, x in zip(mv, e): f.write(pack(m)); f.write(struct.pack('<f', x))
        n += 1
        if n % 100 == 0: f.flush()
    out = (ctypes.c_int8 * 50)(); k = ctypes.c_int(); L.choose(pack(b), d[0], d[1], 0, out, ctypes.byref(k)); o = list(out); b = (tuple(o[25:]), tuple(o[:25]))
    if rng.random() < 0.02 or L.lost(pack(b)): b = START
f.close(); print('RESULT done', n)
