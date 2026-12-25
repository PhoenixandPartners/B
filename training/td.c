// Stage 1: learn from nothing by self-play (TD(0), lock-free multi-threaded SGD).
// usage: td <out.bin> <seconds> <hidden> <threads> [start.bin]
#include "bg.h"
#include <pthread.h>
#include <time.h>
static Brain B; static double T0, SECS; static volatile long GAMES; static float LR0 = 0.03f, LR1 = 0.0008f;
static double now(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec + t.tv_nsec * 1e-9; }
static void init_net(Net *n, int nin, int h, Rng *r) {
  net_alloc(n, nin, h, 0);
  for (long i = 0; i < (long)nin * h; i++) n->w1[i] = (rng_unit(r) - 0.5) * 0.2;
  for (int i = 0; i < NOUT * h; i++) n->w2[i] = (rng_unit(r) - 0.5) * 0.1;
  n->b2[1] = n->b2[3] = -1.5; n->b2[2] = n->b2[4] = -4;
}
static void learn(const Board *b, const float *target, float lr) {
  Net *n = is_race(b) ? &B.race : &B.contact; int H = n->h;
  Sparse s; float hid[MAXH] __attribute__((aligned(64))), out[NOUT], g[MAXH] __attribute__((aligned(64))) = {0};
  encode(b, &s); forward(n, &s, hid, out);
  for (int o = 0; o < NOUT; o++) {
    float d = target[o] - out[o];  // cross-entropy gradient
    float *restrict w = n->w2 + (size_t)o * H;
    for (int j = 0; j < H; j++) g[j] += d * w[j];
    float ld = lr * d;
    for (int j = 0; j < H; j++) w[j] += ld * hid[j];
    n->b2[o] += ld;
  }
  for (int j = 0; j < H; j++) g[j] = hid[j] > 0 ? g[j] * lr : 0;
  for (int k = 0, m = n->nin > NBASE ? s.n : s.nb; k < m; k++) { float *restrict w = n->w1 + (size_t)s.i[k] * H; float v = s.v[k]; for (int j = 0; j < H; j++) w[j] += v * g[j]; }
  for (int j = 0; j < H; j++) n->b1[j] += g[j];
}
static void *worker(void *arg) {
  Rng r; rng_seed(&r, 1234567 + 7919 * (long)arg + (long)(T0 * 1000)); MoveList *ml = malloc(sizeof *ml);
  while (1) {
    double f = (now() - T0) / SECS; if (f >= 1) break;
    float lr = LR0 * powf(LR1 / LR0, f);
    Board b; board_start(&b);
    int a, c; do { a = rng_die(&r); c = rng_die(&r); } while (a == c);
    while (1) {
      gen_moves(ml, &b, a, c);
      float next[NOUT]; int i = best_move(&B, ml, NULL, next);
      Board after = ml->b[i];
      learn(&b, next, lr);  // value of the roll-averaged position, sampled by the dice
      board_flip(&after); b = after;
      if (lost_points(&b)) break;
      a = rng_die(&r); c = rng_die(&r);
    }
    __sync_fetch_and_add(&GAMES, 1);
  }
  free(ml); return NULL;
}
int main(int argc, char **argv) {
  int h = atoi(argv[3]), nt = atoi(argv[4]); SECS = atof(argv[2]); Rng r; rng_seed(&r, 42);
  if (argc > 5) { if (!brain_load(argv[5], &B)) return 1; LR0 = 0.006f; LR1 = 0.0003f; } else { init_net(&B.contact, NIN, h, &r); init_net(&B.race, NBASE, 48, &r); }
  T0 = now(); pthread_t t[64];
  for (long i = 0; i < nt; i++) pthread_create(&t[i], NULL, worker, (void *)i);
  while (now() - T0 < SECS) { struct timespec ts = {30, 0}; nanosleep(&ts, NULL); printf("%.0fs games=%ld\n", now() - T0, GAMES); fflush(stdout); brain_save(argv[1], &B); }
  for (int i = 0; i < nt; i++) pthread_join(t[i], NULL);
  brain_save(argv[1], &B); Board b; board_start(&b); float o[NOUT]; evaluate(&B, &b, o); printf("start pos: win %.3f g %.3f bg %.3f lg %.3f lbg %.3f games %ld\n", o[0], o[1], o[2], o[3], o[4], GAMES);
}
