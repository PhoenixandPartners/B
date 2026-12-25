# Run inside GNU Backgammon: BRAIN=x.bin LIB=./lib.so OUT=cube.jsonl N=1000 SEED=1 gnubg -t -q -p refcube.py
# Positions from self-play with a random cube and score, and gnubg 2-ply's no-double / double-take values.
# Used only to check our cube handling (cube.js), never to train.
import ctypes, json, os, random
L = ctypes.CDLL(os.environ['LIB']); assert L.load(os.environ['BRAIN'].encode())
N = int(os.environ['N']); rng = random.Random(int(os.environ['SEED'])); f = open(os.environ['OUT'], 'w')
ec = lambda p, c: dict(cubeful=c, plies=p, deterministic=1, prune=1, noise=0.0)
START = ((0,0,0,0,0,5,0,3,0,0,0,0,5,0,0,0,0,0,0,0,0,0,0,2,0),) * 2
pack = lambda b: (ctypes.c_int8 * 50)(*b[0], *b[1])
b = START; n = 0
while n < N:
    out = (ctypes.c_int8 * 50)(); k = ctypes.c_int(); L.choose(pack(b), rng.randint(1, 6), rng.randint(1, 6), 0, out, ctypes.byref(k)); o = list(out); b = (tuple(o[25:]), tuple(o[:25]))
    if L.lost(pack(b)): b = START; continue
    v = (ctypes.c_float * 5)(); L.value(pack(b), v)
    if rng.random() > (0.35 if 0.5 < v[0] < 0.93 else 0.04): continue
    if rng.random() < 0.35: length, away, craw, jac, cube, owner = 0, [0, 0], 0, rng.randint(0, 1), 1, rng.choice([-1, -1, 1])
    else:
        length = rng.choice([3, 5, 7, 9, 11, 15]); away = [rng.randint(1, length), rng.randint(1, length)]; jac = 0; craw = 0
        cube = rng.choice([1, 1, 1, 1, 2, 2, 4]); owner = -1 if cube == 1 else 1
        if away == [1, 1] or cube >= away[1]: continue
    if owner == 1 and cube == 1: cube = 2
    ci = gnubg.cubeinfo(cube, owner, 1, length, (length - away[0], length - away[1]), craw); ci['jacoby'] = jac
    r = gnubg.cfevaluate(b, ci, ec(2, 1)); e = gnubg.evaluate(b, ci, ec(2, 0))
    f.write(json.dumps(dict(op=b[0], me=b[1], ctx=dict(length=length, away=away, cube=cube, owner=owner, crawford=bool(craw), cubeOn=True, jacoby=bool(jac)), nd=r[1], dt=r[2], dp=r[3], what=r[5], out=e[:5])) + '\n'); n += 1
    if n % 50 == 0: f.flush()
f.close(); print('RESULT done', n)
