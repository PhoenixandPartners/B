# Run inside GNU Backgammon: LIB=./lib.so REFS="ref1.bin ref2.bin" PLIES=0 gnubg -t -q -p refgnu.py
# gnubg's own mark on the exam from refset.py, to put ours in perspective.
import os, struct
ci = gnubg.cubeinfo(1, -1, 1, 0, (0, 0), 0); ci['jacoby'] = 0; loss = []
s8 = lambda v: v - 256 if v > 127 else v
for fn in os.environ['REFS'].split():
    d = open(fn, 'rb').read(); at = 0
    while at + 56 <= len(d):
        b = [s8(x) for x in d[at:at + 50]]; r = (d[at + 50], d[at + 51]); n = struct.unpack_from('<i', d, at + 52)[0]; at += 56
        if at + 54 * n > len(d): break
        e = {d[at + 54 * i:at + 54 * i + 50]: struct.unpack_from('<f', d, at + 54 * i + 50)[0] for i in range(n)}; at += 54 * n
        op, me = b[:25], b[25:]; mv = gnubg.findbestmove((tuple(op), tuple(me)), ci, dict(cubeful=0, plies=int(os.environ.get('PLIES', 0)), deterministic=1, prune=1, noise=0.0), r)
        for k in range(0, len(mv), 2):
            f, t = mv[k], mv[k + 1]
            if f == 0: break
            me[f - 1] -= 1
            if t > 0:
                if op[24 - t] == 1: op[24 - t] = 0; op[24] += 1
                me[t - 1] += 1
        loss.append(500 * (max(e.values()) - e[bytes(op + me)]))
n = len(loss); m = sum(loss) / n; print('RESULT gnubg %s-ply: %.2f +/- %.2f over %d decisions' % (os.environ.get('PLIES', 0), m, (sum((x - m) ** 2 for x in loss) / n / n) ** .5, n))
