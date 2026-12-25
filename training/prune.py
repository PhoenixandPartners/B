# LIB=./lib.so python3 prune.py <brain.bin> <siblings.dat> <out.bin> [epochs] : fit the small pruning net and append it to the brain
import ctypes, os, struct, sys, time, numpy as np, torch
L = ctypes.CDLL(os.environ['LIB']); NIN, NB = L.nin(), L.nbase(); H = 32; torch.set_num_threads(3)
brain, data, out = sys.argv[1:4]; ep = float(sys.argv[4]) if len(sys.argv) > 4 else 6
rec = np.dtype([('b', 'i1', 50), ('v', '<f4', 5), ('g', '<f4', 5)]); d = np.fromfile(data, rec); np.random.default_rng(1).shuffle(d); b = np.ascontiguousarray(d['b']); v = d['v']
y = torch.from_numpy(np.stack([v[:, 0], v[:, 1] + v[:, 2], v[:, 3] + v[:, 4]], 1).copy()); EQ = torch.tensor([2., 1, -1]); ptr = lambda a: a.ctypes.data_as(ctypes.c_void_p)
n = torch.nn.Sequential(torch.nn.Linear(NB, H), torch.nn.ReLU(), torch.nn.Linear(H, 3)); torch.nn.init.normal_(n[0].weight, std=0.1)
BS = 2048; nv = 40000; steps = int(ep * (len(b) - nv) / BS); opt = torch.optim.Adam(n.parameters(), lr=0.004); sch = torch.optim.lr_scheduler.OneCycleLR(opt, 0.004, total_steps=steps + 1, pct_start=0.05); buf = np.zeros((BS, NIN), 'f4'); rng = np.random.default_rng(2)
def batch(ix): p = np.ascontiguousarray(b[ix]); L.dense(ptr(p), len(ix), ptr(buf)); return torch.from_numpy(buf[:len(ix), :NB].copy()), y[ix]
t0 = time.time()
for s in range(steps):
    x, t = batch(np.sort(rng.integers(nv, len(b), BS))); e = n(x) - t; loss = ((e @ EQ) ** 2).mean() + 0.5 * (e ** 2).mean(); opt.zero_grad(); loss.backward(); opt.step(); sch.step()
    if s % 2000 == 1999 or s == steps - 1:
        with torch.no_grad(): print(s + 1, 'rms equity err %.4f' % (sum(((((n(q[0]) - q[1]) @ EQ) ** 2).sum().item()) for q in (batch(np.arange(i, i + 2000)) for i in range(0, nv, 2000))) / nv) ** .5, '%.0fs' % (time.time() - t0), flush=True)
raw = open(brain, 'rb').read(); o = 0
for _ in range(2): a, h, m = struct.unpack_from('3i', raw, o); o += 12 + 4 * (-a * h + h + (h * m + m if m else 0) + 5 * (m or h) + 5)
with open(out, 'wb') as f:
    f.write(raw[:o]); f.write(struct.pack('3i', -NB, H, 0))
    for t in (n[0].weight.T, n[0].bias, n[2].weight, n[2].bias): f.write(t.detach().contiguous().numpy().astype('<f4').tobytes())
