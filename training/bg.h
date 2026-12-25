// Minimal, fast backgammon core shared by the trainer and the benchmark.
// b.p[1] is the player on roll, b.p[0] the opponent. Each side sees the board
// from its own end: index 0..23 are its points 1..24, index 24 is the bar.
// Checkers borne off are implied (15 minus the rest).
#ifndef BG_H
#define BG_H
#include <math.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#ifdef __AVX2__
#include <immintrin.h>
#endif

typedef struct { int8_t p[2][25]; } Board;
#define MAXMOVES 4096
#define NOUT 5  // P(win), P(win gammon), P(win bg), P(lose gammon), P(lose bg)

typedef struct { uint64_t s[2]; } Rng;
static inline uint64_t rng_next(Rng *r) {  // xoroshiro128+
  uint64_t a = r->s[0], b = r->s[1], res = a + b;
  b ^= a;
  r->s[0] = ((a << 24) | (a >> 40)) ^ b ^ (b << 16);
  r->s[1] = (b << 37) | (b >> 27);
  return res;
}
static inline void rng_seed(Rng *r, uint64_t x) {
  for (int i = 0; i < 2; i++) {
    x += 0x9e3779b97f4a7c15ull;
    uint64_t z = x;
    z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9ull;
    z = (z ^ (z >> 27)) * 0x94d049bb133111ebull;
    r->s[i] = z ^ (z >> 31);
  }
}
static inline int rng_die(Rng *r) { return 1 + (int)(((rng_next(r) >> 32) * 6) >> 32); }
static inline double rng_unit(Rng *r) { return (rng_next(r) >> 11) * (1.0 / 9007199254740992.0); }

static inline void board_start(Board *b) {
  memset(b, 0, sizeof *b);
  for (int s = 0; s < 2; s++) { b->p[s][23] = 2; b->p[s][12] = 5; b->p[s][7] = 3; b->p[s][5] = 5; }
}
static inline void board_flip(Board *b) {
  int8_t t[25];
  memcpy(t, b->p[0], 25); memcpy(b->p[0], b->p[1], 25); memcpy(b->p[1], t, 25);
}
static inline uint64_t board_hash(const Board *b) {
  uint64_t w[7] = {0}, h = 0x9e3779b97f4a7c15ull;
  memcpy(w, b, 50);
  for (int i = 0; i < 7; i++) { h ^= w[i]; h *= 0xff51afd7ed558ccdull; h ^= h >> 32; }
  return h;
}
static inline uint32_t mask_ge(const int8_t *p, int n);
static inline int back_checker(const int8_t *p) { uint32_t m = mask_ge(p, 1); return m ? 31 - __builtin_clz(m) : -1; }
static inline int count_checkers(const int8_t *p) { int n = 0; for (int i = 0; i < 25; i++) n += p[i]; return n; }
static inline int pips(const int8_t *p) { int n = 0; for (int i = 0; i < 25; i++) n += p[i] * (i + 1); return n; }
static inline int is_race(const Board *b) { return back_checker(b->p[0]) + back_checker(b->p[1]) <= 22; }

// Try to move the checker on `from` by `d`. Returns 0 if illegal.
static inline int apply_die(Board *b, int from, int d) {
  int8_t *me = b->p[1], *op = b->p[0];
  int to = from - d;
  if (to >= 0) {
    int o = 23 - to;
    if (op[o] >= 2) return 0;
    if (op[o] == 1) { op[o] = 0; op[24]++; }
    me[from]--; me[to]++;
    return 1;
  }
  for (int i = 6; i < 25; i++) if (me[i]) return 0;
  if (to < -1) for (int i = from + 1; i < 6; i++) if (me[i]) return 0;
  me[from]--;
  return 1;
}

typedef struct { Board b[MAXMOVES]; uint64_t h[MAXMOVES]; int used[MAXMOVES]; int n, best; } MoveList;

static inline void push_move(MoveList *ml, const Board *b, int used) {
  if (used < ml->best) return;
  if (used > ml->best) { ml->best = used; ml->n = 0; }
  uint64_t h = board_hash(b);
  for (int i = 0; i < ml->n; i++) if (ml->h[i] == h) return;
  if (ml->n >= MAXMOVES) return;
  ml->b[ml->n] = *b; ml->h[ml->n] = h; ml->used[ml->n++] = used;
}
static void gen_double(MoveList *ml, const Board *b, int d, int start, int used) {
  int any = 0;
  if (used < 4) {
    int hi = b->p[1][24] ? 24 : start, lo = b->p[1][24] ? 24 : 0;
    for (int i = hi; i >= lo; i--) if (b->p[1][i]) {
      Board c = *b;
      if (apply_die(&c, i, d)) { any = 1; gen_double(ml, &c, d, i, used + 1); }
    }
  }
  if (!any) push_move(ml, b, used);
}
static void gen_pair(MoveList *ml, const Board *b, int d1, int d2, int *single) {
  int hi = 24, lo = b->p[1][24] ? 24 : 0;
  for (int i = hi; i >= lo; i--) if (b->p[1][i]) {
    Board c = *b;
    if (!apply_die(&c, i, d1)) continue;
    int any = 0, lo2 = c.p[1][24] ? 24 : 0;
    for (int j = 24; j >= lo2; j--) if (c.p[1][j]) {
      Board e = c;
      if (apply_die(&e, j, d2)) { any = 1; push_move(ml, &e, 2); }
    }
    if (!any && ml->best < 2) { if (*single < d1) { *single = d1; ml->n = 0; ml->best = 0; } if (d1 == *single) push_move(ml, &c, 1); }
  }
}
// All legal resulting positions (still seen by the mover). Always >= 1 entry.
static void gen_moves(MoveList *ml, const Board *b, int d1, int d2) {
  ml->n = 0; ml->best = 0;
  if (d1 == d2) { gen_double(ml, b, d1, 24, 0); return; }
  int hi = d1 > d2 ? d1 : d2, lo = d1 > d2 ? d2 : d1, single = 0;
  gen_pair(ml, b, hi, lo, &single);
  gen_pair(ml, b, lo, hi, &single);
  if (!ml->n) push_move(ml, b, 0);
}
// If the player on roll's OPPONENT has just finished, returns 1/2/3 points lost.
static inline int lost_points(const Board *b) {
  if (count_checkers(b->p[0])) return 0;
  if (count_checkers(b->p[1]) < 15) return 1;
  for (int i = 18; i < 25; i++) if (b->p[1][i]) return 3;
  return 2;
}

// ---- lookup tables -----------------------------------------------------------
// The 21 rolls are bits of a mask. Distances are counted ahead of a checker;
// bit k-1 of a "window" says the point k pips ahead is held by the opponent.
#define BEAR 54264  // ways to place at most 15 checkers on six points
#define BROLLS 24
static uint32_t HIT[13][2048], ROLLS_WITH[7], ROLL_BIT[7][7], DOUBLES;
static float ESC[4096], MOB[4096], (*BEARP)[BROLLS], BEARE[BEAR];
static int CHOOSE[24][8];
static inline int weight21(uint32_t m) { return 2 * __builtin_popcount(m) - __builtin_popcount(m & DOUBLES); }
static uint32_t far_hits(int d, uint32_t w) {  // rolls that move one checker exactly d pips
  uint32_t m = 0;
#define OPEN(k) (!((w >> ((k) - 1)) & 1))
  if (d <= 6) m |= ROLLS_WITH[d];
  for (int a = 1; a < 6; a++) { int b = d - a; if (b > a && b <= 6 && (OPEN(a) || OPEN(b))) m |= ROLL_BIT[a][b]; }
  for (int a = 1; a <= 6; a++) for (int k = 2; k <= 4; k++) if (a * k == d) {
    int ok = 1;
    for (int j = 1; j < k; j++) if (!OPEN(a * j)) ok = 0;
    if (ok) m |= ROLL_BIT[a][a];
  }
  return m;
}
static inline int bear_index(const int8_t *p) {  // six point counts -> 0..BEAR-1, fewer checkers first
  int sum = 0, r = 0;
  for (int i = 0; i < 5; i++) { sum += p[i]; r += CHOOSE[sum + i][i + 1]; }
  return CHOOSE[sum + p[5] + 5][6] + r;
}
static int bear_best(int8_t *p, const int *dice, int nd) {  // cheapest continuation by expected rolls
  int bi = -1;
  if (!nd) return bear_index(p);
  int top = 5; while (top >= 0 && !p[top]) top--;
  if (top < 0) return 0;
  for (int f = top; f >= 0; f--) if (p[f]) {
    int to = f - dice[0];
    if (to < -1 && f != top) continue;
    p[f]--; if (to >= 0) p[to]++;
    int i = bear_best(p, dice + 1, nd - 1);
    p[f]++; if (to >= 0) p[to]--;
    if (bi < 0 || BEARE[i] < BEARE[bi]) bi = i;
  }
  return bi;
}
static void bear_solve(int8_t *p) {
  int me = bear_index(p); float *out = BEARP[me];
  for (int a = 1; a <= 6; a++) for (int b = a; b <= 6; b++) {
    int d[4] = {b, a, a, a}, i = bear_best(p, d, a == b ? 4 : 2);
    if (a != b) { int e[2] = {a, b}, j = bear_best(p, e, 2); if (BEARE[j] < BEARE[i]) i = j; }
    float w = (a == b ? 1 : 2) / 36.f;
    BEARE[me] += w * (1 + BEARE[i]);
    for (int k = 1; k < BROLLS; k++) out[k] += w * BEARP[i][k - 1];
  }
}
static void bear_all(int8_t *p, int i, int left) {  // nearer checkers are solved first
  if (i == 0) { p[0] = left; bear_solve(p); return; }
  for (int k = 0; k <= left; k++) { p[i] = k; bear_all(p, i - 1, left - k); }
}
static void bear_init(void) {
  if (BEARP) return;
  BEARP = calloc(BEAR, sizeof *BEARP); BEARP[0][0] = 1;
  for (int n = 1; n <= 15; n++) { int8_t p[6] = {0}; bear_all(p, 5, n); }
}
// Win chance for the player on roll when both sides only have to bear off.
static inline float bear_win(const Board *b) {
  const float *m = BEARP[bear_index(b->p[1])], *o = BEARP[bear_index(b->p[0])]; float left = 1, w = 0;
  for (int k = 1; k < BROLLS; k++) { left -= o[k - 1]; w += m[k] * left; }
  return w;
}
__attribute__((constructor)) static void tables_init(void) {
  for (int n = 0; n < 24; n++) { CHOOSE[n][0] = 1; for (int k = 1; k < 8; k++) CHOOSE[n][k] = n ? CHOOSE[n - 1][k - 1] + CHOOSE[n - 1][k] : 0; }
  int id = 0;
  for (int a = 1; a <= 6; a++) for (int b = a; b <= 6; b++, id++) {
    ROLL_BIT[a][b] = ROLL_BIT[b][a] = 1u << id; ROLLS_WITH[a] |= 1u << id; ROLLS_WITH[b] |= 1u << id;
    if (a == b) DOUBLES |= 1u << id;
  }
  for (int d = 1; d <= 12; d++) for (int w = 0; w < 1 << (d - 1); w++) HIT[d][w] = far_hits(d, w);
  for (uint32_t w = 0; w < 4096; w++) {
    int block = 0, esc = 0, mob = 0;
    for (int k = 1; k <= 7; k++) if (!OPEN(k)) block = k;
    for (int a = 1; a <= 6; a++) for (int b = a; b <= 6; b++) {
      int far = 0, wt = a == b ? 1 : 2;
      if (a == b) { for (int k = 1; k <= 4 && a * k <= 12 && OPEN(a * k); k++) far = a * k; }
      else { if (OPEN(a)) far = a; if (OPEN(b)) far = b; if (far && OPEN(a + b)) far = a + b; }
      if (far > block) esc += wt;
      mob += wt * far;
    }
    ESC[w] = esc / 36.f; MOB[w] = mob / 294.f;
  }
}

// ---- network ---------------------------------------------------------------
// Inputs: per side, per point: n==1, n==2, n>=3, (n-3)/2; bar 1, 2, (n-2)/2;
// off/15 split in three; a few cheap global features; then, for contact, eight
// tactical ones per side (shots, escapes, mobility).
#define SIDE_IN (24 * 4 + 3 + 3)
#define NBASE (2 * SIDE_IN + 8)
#define NX 8
#define NIN (NBASE + 2 * NX)
typedef struct { int n, nb; int16_t i[96]; float v[96]; } Sparse;

static inline void add_in(Sparse *s, int i, float v) { s->i[s->n] = i; s->v[s->n++] = v; }
// Bit i set where p[i] >= n, i = 0..24.
static inline uint32_t mask_ge(const int8_t *p, int n) {
#ifdef __AVX2__
  __m256i v = _mm256_zextsi128_si256(_mm_loadu_si128((const __m128i *)p)); int64_t t; memcpy(&t, p + 16, 8);
  v = _mm256_inserti128_si256(v, _mm_insert_epi8(_mm_cvtsi64_si128(t), p[24], 8), 1);
  return (uint32_t)_mm256_movemask_epi8(_mm256_cmpgt_epi8(v, _mm256_set1_epi8(n - 1)));
#else
  uint32_t m = 0; for (int i = 0; i < 25; i++) m |= (uint32_t)(p[i] >= n) << i; return m;
#endif
}
static inline void tactics(const int8_t *me, const int8_t *op, int bk, float *x) {
  uint32_t all = 0, made = mask_ge(op, 2) & 0xffffff, blots = mask_ge(op, 1) & 0xffffff & ~made, mine = mask_ge(me, 1);
  int home = __builtin_popcount(made & 63);
#define WIN(m, f) ((m) >> (24 - (f)))
  float risk = 0;
  if (blots && !me[24]) {
    for (uint32_t t = blots; t; t &= t - 1) {
      int j = __builtin_ctz(t); uint32_t m = 0;
      for (uint32_t q = mine >> (24 - j); q; q &= q - 1) { int d = __builtin_ctz(q) + 1, f = d + 23 - j; uint32_t w = WIN(made, f); m |= d <= 12 ? HIT[d][w & ((1u << (d - 1)) - 1)] : far_hits(d, w); }
      risk += weight21(m) * (24 - j); all |= m;
    }
    risk /= 36 * 24;
  } else if (blots) {
    uint32_t direct = 0; int c = me[24], worst = 24 - __builtin_ctz(blots);
    for (int f = 23; f > 0; f--) if (me[f]) direct |= WIN(blots, f) & 63;
#define BIT(m, k) (((m) >> ((k) - 1)) & 1)
    for (int a = 1; a <= 6; a++) for (int b = a; b <= 6; b++) {
      int hit = BIT(blots, a) || BIT(blots, b), oa = !BIT(made, a), ob = !BIT(made, b);
      if (a == b) hit |= oa && c < 4 && (BIT(direct, a) || (c == 1 && BIT(blots, 2 * a)));
      else if (c == 1) hit |= (oa && (BIT(direct, b) || BIT(blots, a + b))) || (ob && (BIT(direct, a) || BIT(blots, a + b)));
      if (hit) all |= ROLL_BIT[a][b];
    }
    risk = weight21(all) * worst / (36 * 24.f);
  }
  x[0] = weight21(all) / 36.f; x[1] = risk;
  uint32_t w = WIN(made, bk) & 4095;
  x[2] = ESC[w]; x[3] = MOB[w];
  float least = 1; for (int f = 15; f <= 24; f++) { float e = ESC[WIN(made, f) & 4095]; if (e < least) least = e; }
  x[4] = least;
  float mob = 0; for (uint32_t q = mine >> 6; q; q &= q - 1) { int f = __builtin_ctz(q) + 6; mob += me[f] * MOB[WIN(made, f) & 4095]; }
  x[5] = mob / 15; x[6] = home * home / 36.f;
  uint32_t behind = mine & ((1u << bk) - 1); int second = behind ? 31 - __builtin_clz(behind) : bk > 0 ? 0 : -1;
  x[7] = me[bk] > 1 || second < 0 ? x[2] : ESC[WIN(made, second) & 4095];
}
static inline void encode(const Board *b, Sparse *s) {
  s->n = 0;
  int pc[2], made[2] = {0, 0}, bk[2];
  for (int side = 0; side < 2; side++) {
    const int8_t *p = b->p[side];
    int base = side * SIDE_IN, tot = p[24];
    pc[side] = p[24] * 25;
    for (int i = 0; i < 24; i++) {
      int n = p[i];
      if (!n) continue;
      tot += n; pc[side] += n * (i + 1);
      int k = base + i * 4;
      if (n == 1) add_in(s, k, 1);
      else if (n == 2) add_in(s, k + 1, 1);
      else { add_in(s, k + 2, 1); if (n > 3) add_in(s, k + 3, (n - 3) * 0.5f); }
      if (n >= 2 && i < 6) made[side]++;
    }
    int bar = base + 96;
    if (p[24]) { add_in(s, bar, 1); if (p[24] > 1) { add_in(s, bar + 1, 1); if (p[24] > 2) add_in(s, bar + 2, (p[24] - 2) * 0.5f); } }
    int off = 15 - tot;
    if (off > 0) { add_in(s, bar + 3, off >= 5 ? 1 : off * 0.2f); if (off > 5) add_in(s, bar + 4, off >= 10 ? 1 : (off - 5) * 0.2f); if (off > 10) add_in(s, bar + 5, (off - 10) * 0.2f); }
    bk[side] = back_checker(p);
  }
  int g = 2 * SIDE_IN;
  add_in(s, g, pc[1] * (1 / 100.f)); add_in(s, g + 1, pc[0] * (1 / 100.f)); add_in(s, g + 2, (pc[1] - pc[0]) * (1 / 50.f));
  if (made[1]) add_in(s, g + 3, made[1] * (1 / 6.f));
  if (made[0]) add_in(s, g + 4, made[0] * (1 / 6.f));
  add_in(s, g + 5, bk[1] * (1 / 24.f)); add_in(s, g + 6, bk[0] * (1 / 24.f));
  add_in(s, g + 7, 1);
  s->nb = s->n;
  if (bk[0] + bk[1] <= 22) return;
  for (int side = 0; side < 2; side++) {
    float x[NX]; tactics(b->p[side], b->p[1 - side], bk[side], x);
    for (int i = 0; i < NX; i++) if (x[i] != 0) add_in(s, NBASE + side * NX + i, x[i]);
  }
}

// w1[nin][h], optional middle layer wm[h][h2] (stored by input for sparsity), output w2[NOUT][h2 or h]
typedef struct { int nin, h, h2; float *w1, *b1, *wm, *bm, *w2, *rows, *b1c; float b2[NOUT]; } Net;
static float *fzeros(size_t n) { size_t k = (n * 4 + 63) / 64 * 64; float *p = aligned_alloc(64, k); memset(p, 0, k); return p; }
static void net_alloc(Net *n, int nin, int h, int h2) {
  memset(n, 0, sizeof *n); n->nin = nin; n->h = h; n->h2 = h2;
  n->w1 = fzeros((size_t)nin * h); n->b1 = fzeros(h);
  if (h2) { n->wm = fzeros((size_t)h2 * h); n->bm = fzeros(h2); }
  n->w2 = fzeros((size_t)NOUT * (h2 ? h2 : h));
}
static inline float sigm(float x) { return 1.f / (1.f + expf(-x)); }
static inline void forward(const Net *n, const Sparse *s, float *restrict hid, float *restrict out) {
  int H = n->h, cnt = n->nin > NBASE ? s->n : s->nb;
  memcpy(hid, n->b1, H * 4);
  for (int k = 0; k < cnt; k++) {
    const float *restrict w = n->w1 + (size_t)s->i[k] * H; float v = s->v[k];
    for (int j = 0; j < H; j++) hid[j] += v * w[j];
  }
  for (int j = 0; j < H; j++) hid[j] = hid[j] > 0 ? hid[j] : 0;
  float mid[64] __attribute__((aligned(64))); const float *last = hid; int L = H;
  if (n->h2) {
    int M = n->h2; memcpy(mid, n->bm, M * 4);
    for (int j = 0; j < H; j++) if (hid[j] > 0) { const float *restrict w = n->wm + (size_t)j * M; float v = hid[j]; for (int m = 0; m < M; m++) mid[m] += v * w[m]; }
    for (int m = 0; m < M; m++) mid[m] = mid[m] > 0 ? mid[m] : 0;
    last = mid; L = M;
  }
  for (int o = 0; o < NOUT; o++) {
    const float *restrict w = n->w2 + (size_t)o * L; float a = n->b2[o];
    for (int j = 0; j < L; j++) a += w[j] * last[j];
    out[o] = sigm(a);
  }
}
#define MAXH 512
// A tiny net on the plain inputs that throws out poor plays before the full net looks:
// one hidden layer, linear outputs for win, all gammons won, all gammons lost.
#define PH 32
typedef struct { int h; float *w1, *b1, *w2, b2[3], *rows, *b1c; } Pruner;
typedef struct { Net contact, race; Pruner prune; } Brain;

static inline void sane(const Board *b, float *o) {  // impossible outcomes are exactly zero
  if (count_checkers(b->p[0]) < 15) o[1] = o[2] = 0;
  if (count_checkers(b->p[1]) < 15) o[3] = o[4] = 0;
  if (o[1] > o[0]) o[1] = o[0];
  if (o[2] > o[1]) o[2] = o[1];
  if (o[3] > 1 - o[0]) o[3] = 1 - o[0];
  if (o[4] > o[3]) o[4] = o[3];
}
static inline float equity(const float *o) { return 2 * o[0] - 1 + o[1] + o[2] - o[3] - o[4]; }
static inline void flip_out(const float *o, float *r) { r[0] = 1 - o[0]; r[1] = o[3]; r[2] = o[4]; r[3] = o[1]; r[4] = o[2]; }

// ---- incremental evaluation ------------------------------------------------
// Every (cell, count) pair has a ready-made first-layer row, so the successors of
// one position are scored by adjusting its first-layer sums (as js/net.js does).
#define ROW_PIPS (52 * 16)
#define NNUM (6 + 2 * NX)
#define NROWS (ROW_PIPS + NNUM)
static void build_rows(int nin, int H, const float *w1, const float *b1, float **rows, float **b1c) {
  float *R = *rows = fzeros((size_t)NROWS * H); *b1c = fzeros(H);
#define ADD(row, in, val) do { float v_ = (val); int i_ = (in); if (v_ != 0 && i_ < nin) for (int j = 0; j < H; j++) R[(size_t)(row) * H + j] += v_ * w1[(size_t)i_ * H + j]; } while (0)
  for (int side = 0; side < 2; side++) {
    int base = side * SIDE_IN, g = 2 * SIDE_IN + 1 - side;
    for (int c = 1; c < 16; c++) {
      for (int i = 0; i < 24; i++) { int row = (side * 25 + i) * 16 + c, k = base + i * 4; if (c < 3) ADD(row, k + c - 1, 1); else { ADD(row, k + 2, 1); ADD(row, k + 3, (c - 3) * 0.5f); } }
      int bar = (side * 25 + 24) * 16 + c; ADD(bar, base + 96, 1); ADD(bar, base + 97, c > 1); ADD(bar, base + 98, c > 2 ? (c - 2) * 0.5f : 0);
      for (int t = 0; t < 3; t++) { int x = c - 5 * t; ADD((50 + side) * 16 + c, base + 99 + t, x < 0 ? 0 : x > 5 ? 1 : x * 0.2f); }
    }
    ADD(ROW_PIPS + side, g, 1 / 100.f); ADD(ROW_PIPS + side, 2 * SIDE_IN + 2, side ? 1 / 50.f : -1 / 50.f);
    ADD(ROW_PIPS + 2 + side, g + 3, 1 / 6.f); ADD(ROW_PIPS + 4 + side, g + 5, 1 / 24.f);
    for (int t = 0; t < NX; t++) ADD(ROW_PIPS + 6 + side * NX + t, NBASE + side * NX + t, 1);
  }
  for (int j = 0; j < H; j++) (*b1c)[j] = b1[j] + w1[(size_t)(2 * SIDE_IN + 7) * H + j];
}
static void net_rows(Net *n) { build_rows(n->nin, n->h, n->w1, n->b1, &n->rows, &n->b1c); }
typedef struct { const Net *net; int8_t cell[64] __attribute__((aligned(64))); float num[32] __attribute__((aligned(64))); float acc[MAXH] __attribute__((aligned(64))), pacc[PH] __attribute__((aligned(64))); } Frame;
static inline void features(const Board *b, int bk0, int bk1, int tact, int8_t *cell, float *num) {
  memcpy(cell, b, 50);
  for (int s = 0; s < 2; s++) {
    const int8_t *p = b->p[s]; int tot = 0, pc = 0;
#ifdef __AVX2__
    static const int8_t idx[32] __attribute__((aligned(32))) = {1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25};
    __m256i v = _mm256_inserti128_si256(_mm256_zextsi128_si256(_mm_loadu_si128((const __m128i *)p)), _mm_insert_epi8(_mm_loadl_epi64((const __m128i *)(p + 16)), p[24], 8), 1);
    __m256i one = _mm256_set1_epi16(1), w = _mm256_madd_epi16(_mm256_maddubs_epi16(_mm256_load_si256((const __m256i *)idx), v), one), t = _mm256_sad_epu8(v, _mm256_setzero_si256());
    __m128i x = _mm_add_epi32(_mm256_castsi256_si128(w), _mm256_extracti128_si256(w, 1)); x = _mm_hadd_epi32(x, x); x = _mm_hadd_epi32(x, x); pc = _mm_cvtsi128_si32(x);
    __m128i y = _mm_add_epi64(_mm256_castsi256_si128(t), _mm256_extracti128_si256(t, 1)); tot = _mm_cvtsi128_si32(y) + _mm_extract_epi32(y, 2);
#else
    for (int i = 0; i < 25; i++) { tot += p[i]; pc += p[i] * (i + 1); }
#endif
    cell[50 + s] = 15 - tot; num[s] = pc; num[2 + s] = __builtin_popcount(mask_ge(p, 2) & 63);
  }
  num[4] = bk0; num[5] = bk1;
  if (tact) { tactics(b->p[0], b->p[1], bk0, num + 6); tactics(b->p[1], b->p[0], bk1, num + 6 + NX); }
}
typedef float V16 __attribute__((vector_size(64)));  // layer sizes are multiples of 16
#define VLOAD(p) (*(const V16 *)(p))
static inline void add_rows(const Net *n, const float *restrict src, float *restrict dst, const int *row, const float *val, int k) {
  int H = n->h; const float *R = n->rows; const float *at[176];
  for (int i = 0; i < k; i++) at[i] = R + (size_t)row[i] * H;
  for (int j = 0; j < H; j += 64) {
    V16 a = VLOAD(src + j), b = VLOAD(src + j + 16), c = VLOAD(src + j + 32), d = VLOAD(src + j + 48);
    for (int i = 0; i < k; i++) { const float *w = at[i] + j; float v = val[i]; a += v * VLOAD(w); b += v * VLOAD(w + 16); c += v * VLOAD(w + 32); d += v * VLOAD(w + 48); }
    *(V16 *)(dst + j) = a; *(V16 *)(dst + j + 16) = b; *(V16 *)(dst + j + 32) = c; *(V16 *)(dst + j + 48) = d;
  }
}
static inline void finish(const Net *n, const float *restrict src, float *restrict out) {
  int H = n->h, M = n->h2, live = 0; int32_t idx[MAXH + 16]; float mid[64] __attribute__((aligned(64)));
#ifdef __AVX512F__
  __m512i at = _mm512_setr_epi32(0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15);
  for (int j = 0; j < H; j += 16, at = _mm512_add_epi32(at, _mm512_set1_epi32(16))) {
    __mmask16 m = _mm512_cmp_ps_mask(_mm512_load_ps(src + j), _mm512_setzero_ps(), _CMP_GT_OQ);
    _mm512_storeu_si512(idx + live, _mm512_maskz_compress_epi32(m, at)); live += __builtin_popcount(m);
  }
#else
  for (int j = 0; j < H; j++) { idx[live] = j; live += src[j] > 0; }
#endif
  for (int m = 0; m < M; m += 16) {
    V16 a = VLOAD(n->bm + m), b = {0}, c = {0}, d = {0}; const float *W = n->wm + m; int i = 0;
    for (; i + 3 < live; i += 4) { a += src[idx[i]] * VLOAD(W + (size_t)idx[i] * M); b += src[idx[i + 1]] * VLOAD(W + (size_t)idx[i + 1] * M); c += src[idx[i + 2]] * VLOAD(W + (size_t)idx[i + 2] * M); d += src[idx[i + 3]] * VLOAD(W + (size_t)idx[i + 3] * M); }
    for (; i < live; i++) a += src[idx[i]] * VLOAD(W + (size_t)idx[i] * M);
    *(V16 *)(mid + m) = a + b + c + d;
  }
  for (int m = 0; m < M; m++) mid[m] = mid[m] > 0 ? mid[m] : 0;
  for (int o = 0; o < NOUT; o++) { const float *restrict w = n->w2 + (size_t)o * M; float a = n->b2[o]; for (int j = 0; j < M; j++) a += w[j] * mid[j]; out[o] = sigm(a); }
}
static inline void frame_set(const Brain *br, const Board *b, Frame *f) {
  int bk0 = back_checker(b->p[0]), bk1 = back_checker(b->p[1]), k = 0, row[128]; float val[128];
  const Net *n = f->net = bk0 + bk1 <= 22 ? &br->race : &br->contact; int tact = n->nin > NBASE;
  if (!n->rows || !n->h2) { f->net = NULL; return; }
  features(b, bk0, bk1, tact, f->cell, f->num);
  for (int c = 0; c < 52; c++) if (f->cell[c]) { row[k] = c * 16 + f->cell[c]; val[k++] = 1; }
  for (int i = 0, m = tact ? NNUM : 6; i < m; i++) { row[k] = ROW_PIPS + i; val[k++] = f->num[i]; }
  add_rows(n, n->b1c, f->acc, row, val, k);
  const Pruner *p = &br->prune;
  if (p->h && n == &br->contact) { memcpy(f->pacc, p->b1c, PH * 4); for (int i = 0; i < k; i++) if (row[i] < ROW_PIPS + 6) { const float *w = p->rows + row[i] * PH; for (int j = 0; j < PH; j++) f->pacc[j] += val[i] * w[j]; } }
}
// Cheap equity guess for a successor, for the player on roll there.
static inline float prune_guess(const Pruner *p, const Frame *f, const Board *b) {
  int8_t cell[64] __attribute__((aligned(64))); float num[32], h[PH] __attribute__((aligned(64))), o[3];
  features(b, back_checker(b->p[0]), back_checker(b->p[1]), 0, cell, num); memcpy(h, f->pacc, sizeof h);
  for (int c = 0; c < 52; c++) if (cell[c] != f->cell[c]) { const float *x = p->rows + (c * 16 + cell[c]) * PH, *y = p->rows + (c * 16 + f->cell[c]) * PH; for (int j = 0; j < PH; j++) h[j] += x[j] - y[j]; }
  for (int i = 0; i < 6; i++) { float d = num[i] - f->num[i]; if (d != 0) { const float *w = p->rows + (ROW_PIPS + i) * PH; for (int j = 0; j < PH; j++) h[j] += d * w[j]; } }
  for (int q = 0; q < 3; q++) { float a = p->b2[q]; const float *w = p->w2 + q * PH; for (int j = 0; j < PH; j++) a += h[j] > 0 ? h[j] * w[j] : 0; o[q] = a; }
  return 2 * o[0] - 1 + o[1] - o[2];
}
// Value for the player on roll.
static inline void evaluate(const Brain *br, const Board *b, float *out) {
  int l = lost_points(b);
  if (l) { out[0] = out[1] = out[2] = 0; out[3] = l > 1; out[4] = l > 2; return; }
  Sparse s; float hid[MAXH] __attribute__((aligned(64)));
  int race = is_race(b);
  const Net *n = race ? &br->race : &br->contact;
  if (n->rows && n->h2) { Board t = *b; Frame f; frame_set(br, &t, &f); finish(n, f.acc, out); }
  else { encode(b, &s); forward(n, &s, hid, out); }
  if (race && BEARP && back_checker(b->p[0]) < 6 && back_checker(b->p[1]) < 6) out[0] = bear_win(b);
  sane(b, out);
}
// Evaluate a successor of the position in the frame.
static inline void evaluate_from(const Brain *br, const Frame *f, const Board *b, float *out) {
  int bk0 = back_checker(b->p[0]), bk1 = back_checker(b->p[1]);
  if (bk0 < 0 || !f->net || f->net != (bk0 + bk1 <= 22 ? &br->race : &br->contact)) { evaluate(br, b, out); return; }
  const Net *n = f->net; int tact = n->nin > NBASE, k = 0, row[176]; float val[176], num[32] __attribute__((aligned(64))), hid[MAXH] __attribute__((aligned(64))); int8_t cell[64] __attribute__((aligned(64)));
  features(b, bk0, bk1, tact, cell, num);
#ifdef __AVX512F__
  uint64_t diff = _mm512_cmpneq_epi8_mask(_mm512_loadu_si512(cell), _mm512_loadu_si512(f->cell)) & 0xfffffffffffffull;
  for (; diff; diff &= diff - 1) { int c = __builtin_ctzll(diff); row[k] = c * 16 + f->cell[c]; val[k++] = -1; row[k] = c * 16 + cell[c]; val[k++] = 1; }  // row 0 of a cell is all zeros
  for (int i = 0; i < (tact ? 32 : 16); i += 16) {
    __m512 d = _mm512_sub_ps(_mm512_load_ps(num + i), _mm512_load_ps(f->num + i)); __mmask16 m = _mm512_cmp_ps_mask(d, _mm512_setzero_ps(), _CMP_NEQ_OQ) & (tact ? i ? 63 : 0xffff : 63);
    _mm512_storeu_ps(val + k, _mm512_maskz_compress_ps(m, d)); _mm512_storeu_si512(row + k, _mm512_maskz_compress_epi32(m, _mm512_add_epi32(_mm512_setr_epi32(0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15), _mm512_set1_epi32(ROW_PIPS + i)))); k += __builtin_popcount(m);
  }
#else
  for (int c = 0; c < 52; c++) if (cell[c] != f->cell[c]) {
    if (f->cell[c]) { row[k] = c * 16 + f->cell[c]; val[k++] = -1; }
    if (cell[c]) { row[k] = c * 16 + cell[c]; val[k++] = 1; }
  }
  for (int i = 0, m = tact ? NNUM : 6; i < m; i++) { float d = num[i] - f->num[i]; if (d != 0) { row[k] = ROW_PIPS + i; val[k++] = d; } }
#endif
  add_rows(n, f->acc, hid, row, val, k); finish(n, hid, out);
  if (bk0 + bk1 <= 22 && BEARP && bk0 < 6 && bk1 < 6) out[0] = bear_win(b);
  sane(b, out);
}
// Best move by static evaluation; returns index into ml and mover's equity.
// `f`, if given, holds the position before the move as the opponent will see it.
static inline int best_move_from(const Brain *br, const Frame *f, MoveList *ml, float *eq, float *outs) {
  int bi = 0, keep = 5 + ml->n / 16; float be = -99, guess[MAXMOVES], cut = 1e9;
  if (f && br->prune.h && f->net == &br->contact && ml->n > keep + 2) {
    float low[MAXMOVES / 16 + 8]; int m = 0;  // the `keep` smallest guesses, sorted
    for (int i = 0; i < ml->n; i++) {
      Board c = ml->b[i]; board_flip(&c); float g = guess[i] = back_checker(c.p[0]) < 0 ? -99 : prune_guess(&br->prune, f, &c);
      if (m < keep || g < low[m - 1]) { int k = m < keep ? m++ : m - 1; while (k > 0 && low[k - 1] > g) { low[k] = low[k - 1]; k--; } low[k] = g; }
    }
    cut = low[m - 1];
  }
  for (int i = 0; i < ml->n; i++) {
    if (cut < 1e8 && guess[i] > cut) continue;
    Board c = ml->b[i]; float o[NOUT];
    board_flip(&c); if (f) evaluate_from(br, f, &c, o); else evaluate(br, &c, o);
    float e = -equity(o);
    if (e > be) { be = e; bi = i; if (outs) flip_out(o, outs); }
  }
  if (eq) *eq = be;
  return bi;
}
static inline int best_move(const Brain *br, MoveList *ml, float *eq, float *outs) { return best_move_from(br, NULL, ml, eq, outs); }
// One-ply lookahead value for the player on roll: average over all 21 rolls.
static inline void lookahead(const Brain *br, const Board *b, MoveList *ml, float *out) {
  int l = lost_points(b);
  if (l) { evaluate(br, b, out); return; }
  float acc[NOUT] = {0}; Frame f; Board t = *b; board_flip(&t); frame_set(br, &t, &f);
  for (int a = 1; a <= 6; a++) for (int c = a; c <= 6; c++) {
    float o[NOUT], w = a == c ? 1 / 36.f : 2 / 36.f;
    gen_moves(ml, b, a, c); best_move_from(br, &f, ml, NULL, o);
    for (int k = 0; k < NOUT; k++) acc[k] += w * o[k];
  }
  memcpy(out, acc, sizeof acc);
}
#include <stdio.h>
static int net_io(FILE *f, Net *n, int wr) {
#define IO(p, c) if ((wr ? fwrite(p, 4, c, f) : fread(p, 4, c, f)) != (size_t)(c)) return 0
  int hd[3] = {-n->nin, n->h, n->h2};
  IO(hd, 3);
  if (!wr) { if (hd[0] != -NBASE && hd[0] != -NIN) return 0; net_alloc(n, -hd[0], hd[1], hd[2]); }
  IO(n->w1, (size_t)n->nin * n->h); IO(n->b1, n->h);
  if (n->h2) { IO(n->wm, (size_t)n->h2 * n->h); IO(n->bm, n->h2); }
  IO(n->w2, (size_t)NOUT * (n->h2 ? n->h2 : n->h)); IO(n->b2, NOUT);
  if (!wr) net_rows(n);
  return 1;
}
static int prune_io(FILE *f, Pruner *p, int wr) {
  int hd[3] = {-NBASE, PH, 0};
  if (wr) { if (!p->h) return 1; IO(hd, 3); }
  else { p->h = 0; if (fread(hd, 4, 3, f) != 3) return 1; if (hd[0] != -NBASE || hd[1] != PH) return 0; p->h = PH; p->w1 = fzeros(NBASE * PH); p->b1 = fzeros(PH); p->w2 = fzeros(3 * PH); }
  IO(p->w1, NBASE * PH); IO(p->b1, PH); IO(p->w2, 3 * PH); IO(p->b2, 3);
  if (!wr) build_rows(NBASE, PH, p->w1, p->b1, &p->rows, &p->b1c);
  return 1;
}
static int brain_save(const char *fn, Brain *b) { FILE *f = fopen(fn, "wb"); if (!f) return 0; int ok = net_io(f, &b->contact, 1) && net_io(f, &b->race, 1) && prune_io(f, &b->prune, 1); fclose(f); return ok; }
static int brain_load(const char *fn, Brain *b) { FILE *f = fopen(fn, "rb"); if (!f) return 0; int ok = net_io(f, &b->contact, 0) && net_io(f, &b->race, 0) && prune_io(f, &b->prune, 0); fclose(f); return ok; }
#endif
