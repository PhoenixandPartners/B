# Run inside GNU Backgammon: LIB=./lib.so N=4000 SEED=1 gnubg -t -q -p legal.py
# Does gnubg allow exactly the plays we do? Random positions, many with checkers on the bar or bearing off.
import ctypes, os, random
L = ctypes.CDLL(os.environ['LIB']); N = int(os.environ['N']); rng = random.Random(int(os.environ['SEED'])); B = (ctypes.c_int8 * (50 * 8192))()
def side(kind):
    s = [0] * 25; left = 15 if kind != 'off' else rng.randint(1, 15)
    top = {'home': 6, 'off': 6, 'any': 24, 'mid': 14}[kind]; stack = rng.choice((1, 2, 3))
    while left:
        k = min(left, rng.randint(1, stack + 1)); s[rng.randrange(top)] += k; left -= k
    if kind in ('any', 'mid') and rng.random() < 0.45:
        for _ in range(rng.choice((1, 1, 2, 3))):
            i = rng.choice([i for i in range(24) if s[i]]); s[i] -= 1; s[24] += 1
    return s
def position():
    while True:
        me, op = side(rng.choice(('any', 'any', 'mid', 'home', 'off'))), side(rng.choice(('any', 'any', 'mid', 'home', 'off')))
        for i in range(24):
            if me[i] and op[23 - i]: op[23 - i] = 0
        if sum(op) and not (me[24] and op[24] and all(op[i] > 1 for i in range(6)) and all(me[i] > 1 for i in range(6))): return op, me
def play(op, me, text):
    op, me = op[:], me[:]; mv = gnubg.parsemove(text)
    pairs = mv if mv and isinstance(mv[0], (tuple, list)) else [(mv[i], mv[i + 1]) for i in range(0, len(mv), 2)]
    for f, t in pairs:
        me[f - 1] -= 1
        if t > 0:
            if op[24 - t] == 1: op[24 - t] = 0; op[24] += 1
            me[t - 1] += 1
    return bytes(x & 255 for x in op + me)
CI = gnubg.cubeinfo(1, -1, 1, 0, (0, 0), 0); EC = dict(cubeful=0, plies=0, deterministic=1, prune=1, noise=0.0)
gnubg.command('set player 0 human'); gnubg.command('set player 1 human'); gnubg.command('new game'); gnubg.command('set turn 1')
stats = dict(positions=0, plays=0, differ=0, dance=0, bar=0, off=0, skipped=0); shown = 0
while stats['positions'] < N:
    op, me = position(); d = (rng.randint(1, 6), rng.randint(1, 6))
    # our C board: the side that is to move second in memory, as in refset.py
    n = L.legal((ctypes.c_int8 * 50)(*op, *me), d[0], d[1], B); raw = bytes(B)[:50 * n]; ours = {raw[50 * i:50 * i + 50] for i in range(n)}
    gnubg.command('set board ' + gnubg.positionid((tuple(op), tuple(me)))); gnubg.command('set dice %d %d' % d)
    if tuple(map(tuple, gnubg.board())) != (tuple(op), tuple(me)): stats['skipped'] += 1; continue
    still = bytes(x & 255 for x in op + me)
    # With nothing to play gnubg has no list to give; findbestmove then answers with an empty move.
    if not any(gnubg.findbestmove((tuple(op), tuple(me)), CI, EC, d)): theirs = {still}
    else: theirs = {play(op, me, h['move']) for h in gnubg.hint(5000)['hint']}
    if os.environ.get('BREAK') and len(ours) > 1 and rng.random() < 0.1: ours.pop(); stats['broken'] = stats.get('broken', 0) + 1 # does the check notice?
    stats['positions'] += 1; stats['plays'] += len(ours); stats['dance'] += ours == {still}; stats['bar'] += me[24] > 0; stats['off'] += not any(me[6:])
    if ours != theirs:
        stats['differ'] += 1
        if shown < 5: shown += 1; print('RESULT differ', d, op, me, len(ours), len(theirs), [x for x in theirs if len(x) != 50])
print('RESULT', stats)
