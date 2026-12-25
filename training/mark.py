# LIB=./lib.so python3 mark.py <plies> <brain.bin> ref1.bin [ref2.bin ...] : average error on the exam from refset.py
import ctypes, os, struct, sys, time, numpy as np
L = ctypes.CDLL(os.environ['LIB']); assert L.load(sys.argv[2].encode()); L.bear(); plies = int(sys.argv[1]); loss = []; race = []; out = ctypes.create_string_buffer(50); k = ctypes.c_int(); rf = np.zeros(1, 'u1')
for fn in sys.argv[3:]:
    d = open(fn, 'rb').read(); at = 0
    while at + 56 <= len(d):
        b = d[at:at + 50]; d1, d2 = d[at + 50], d[at + 51]; n = struct.unpack_from('<i', d, at + 52)[0]; at += 56
        if at + 54 * n > len(d): break
        e = {d[at + 54 * i:at + 54 * i + 50]: struct.unpack_from('<f', d, at + 54 * i + 50)[0] for i in range(n)}; at += 54 * n
        L.choose(b, d1, d2, plies, out, ctypes.byref(k)); loss.append(max(e.values()) - e[out.raw]); L.races(b, ctypes.c_long(1), rf.ctypes.data_as(ctypes.c_void_p)); race.append(rf[0])
x = np.array(loss) * 500; r = np.array(race) > 0
print('%s %d-ply: %.2f +/- %.2f over %d decisions (contact %.2f, race %.2f, blunders over .1: %.1f%%)' % (sys.argv[2], plies, x.mean(), x.std() / len(x) ** .5, len(x), x[~r].mean(), x[r].mean(), 100 * (x > 50).mean()))
