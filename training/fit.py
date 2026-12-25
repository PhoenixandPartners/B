# Stage 2 fit. LIB=./lib.so SHAPE=h,h2,race_h,race_h2 python3 fit.py <out.bin> <epochs> <init.bin or -> data1.bin [data2.bin ...]
# ONLY=contact|race fits one net and copies the other from <init.bin>. MIX = weight of the long-horizon label.
import ctypes, sys, struct, time, numpy as np, torch, torch.nn as nn, os
L = ctypes.CDLL(os.environ['LIB']); NIN, NBASE = L.nin(), L.nbase(); out, epochs, init, files = sys.argv[1], float(sys.argv[2]), sys.argv[3], sys.argv[4:]
SH = os.environ.get('SHAPE'); ONLY = os.environ.get('ONLY'); MIX = float(os.environ.get('MIX', 1)); LR = float(os.environ.get('LR', 0.002)); PLAIN = os.environ.get('PLAIN')
torch.set_num_threads(int(os.environ.get('THREADS', 3)))
rec = np.dtype([('b', 'i1', 50), ('v', '<f4', 5), ('g', '<f4', 5)]); d = np.concatenate([np.fromfile(f, rec) for f in files]); np.random.default_rng(1).shuffle(d)
ptr = lambda a: a.ctypes.data_as(ctypes.c_void_p)
race = np.zeros(len(d), 'u1'); bb = np.ascontiguousarray(d['b']); L.races(ptr(bb), ctypes.c_long(len(d)), ptr(race)); race = race > 0
Y = np.ascontiguousarray(MIX * d['g'] + (1 - MIX) * d['v']); V = np.ascontiguousarray(d['v']); del d
EQ = torch.tensor([2., 1, 1, -1, -1])
class Net(nn.Module):
    def __init__(s, nin, h, h2):
        super().__init__(); s.nin = nin; s.a = nn.Linear(nin, h); s.m = nn.Linear(h, h2); s.o = nn.Linear(h2, 5)
        nn.init.normal_(s.a.weight, std=0.08); nn.init.constant_(s.o.bias, -1)
    def forward(s, x): return s.o(torch.relu(s.m(torch.relu(s.a(x)))))
def read_nets(fn):
    f = open(fn, 'rb'); nets = []
    for _ in range(2):
        n0, h, h2 = struct.unpack('3i', f.read(12))
        r = lambda *s: torch.tensor(np.fromfile(f, '<f4', int(np.prod(s))).reshape(s))
        n = Net(-n0, h, h2 or 1); n.h2 = h2; w1 = r(-n0, h); b1 = r(h)
        if h2: wm = r(h, h2); bm = r(h2)
        w2 = r(5, h2 or h); b2 = r(5)
        if h2: n.load_state_dict({'a.weight': w1.T, 'a.bias': b1, 'm.weight': wm.T, 'm.bias': bm, 'o.weight': w2, 'o.bias': b2})
        n.raw = (n0, h, h2, [w1, b1] + ([wm, bm] if h2 else []) + [w2, b2]); nets.append(n)
    return nets
def write(fn, nets):
    with open(fn + '.tmp', 'wb') as f:
        for n in nets:
            if n.raw: h, ts = n.raw[:3], n.raw[3]
            else: h, ts = (-n.nin, n.a.out_features, n.m.out_features), (n.a.weight.T, n.a.bias, n.m.weight.T, n.m.bias, n.o.weight, n.o.bias)
            f.write(struct.pack('3i', *h))
            for t in ts: t.detach().contiguous().numpy().astype('<f4').tofile(f)
    os.replace(fn + '.tmp', fn)
old = read_nets(init) if init != '-' else [None, None]; nets = old
if SH: H, H2, RH, RH2 = [int(x) for x in SH.split(',')]; fresh = [Net(NBASE if PLAIN else NIN, H, H2), Net(NBASE, RH, RH2)]; nets = [old[i] if ONLY and ONLY != 'contact race'.split()[i] else fresh[i] for i in (0, 1)]
for i in (0, 1):
    if not ONLY or ONLY == 'contact race'.split()[i]: nets[i].raw = None
def fit(n, pos, y, v, name, epochs, lr):
    N = len(pos); nv = min(40000, N // 20); BS = 2048; buf = np.zeros((BS, NIN), 'f4'); opt = torch.optim.Adam(n.parameters(), lr=lr, betas=(0.9, 0.99))
    steps = int(epochs * (N - nv) / BS); sch = torch.optim.lr_scheduler.OneCycleLR(opt, lr, total_steps=steps + 1, pct_start=0.05, div_factor=10, final_div_factor=100)
    def batch(ix):
        p = np.ascontiguousarray(pos[ix]); L.dense(ptr(p), len(ix), ptr(buf)); return torch.from_numpy(buf[:len(ix), :n.nin].copy()), torch.from_numpy(y[ix]), torch.from_numpy(v[ix])
    def val():
        e = e1 = 0
        with torch.no_grad():
            for i in range(0, nv, BS): x, t, u = batch(np.arange(i, min(i + BS, nv))); p = torch.sigmoid(n(x)); e += (((p - t) @ EQ) ** 2).sum().item(); e1 += (((p - u) @ EQ) ** 2).sum().item()
        return '%.4f (one-ply %.4f)' % ((e / nv) ** .5, (e1 / nv) ** .5)
    t0 = time.time(); rng = np.random.default_rng(int(t0)); W = torch.tensor([1.5, 1, .5, 1, .5]); order = nv + rng.permutation(N - nv); k = 0; print(name, N, 'steps', steps, 'start rms equity err', val(), flush=True)
    for s in range(steps):
        if k + BS > len(order): order = nv + rng.permutation(N - nv); k = 0
        x, t, _ = batch(np.sort(order[k:k + BS])); k += BS; z = n(x); p = torch.sigmoid(z)
        loss = (nn.functional.binary_cross_entropy_with_logits(z, t, reduction='none') * W).mean() + 0.5 * (((p - t) @ EQ) ** 2).mean()
        opt.zero_grad(set_to_none=True); loss.backward(); opt.step(); sch.step()
        if s % 1000 == 999 or s == steps - 1: print(name, s + 1, 'rms equity err', val(), '%.0fs' % (time.time() - t0), flush=True)
        if s % 5000 == 4999: write(out, nets)
for i, name in ((1, 'race'), (0, 'contact')):
    if ONLY and ONLY != name: continue
    m = race == bool(i); fit(nets[i], bb[m], Y[m], V[m], name, epochs * (1.5 if i else 1), LR); write(out, nets)
