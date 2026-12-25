// Search depth against search depth, cubeless money play, with the luck of the dice subtracted.
// usage: duel <brain.bin> <plies A> <plies B> <seconds> <threads> <seed>
// Each roll's luck is its best reply's static value minus the 21-roll average, so the
// adjusted result has the same expectation as the raw one but far less noise.
#include "bg.h"
#include <pthread.h>
#include <time.h>
static Brain B; static int PA, PB, SEED; static double SECS, T0; static pthread_mutex_t MU = PTHREAD_MUTEX_INITIALIZER; static double S[8];
static double now(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec + t.tv_nsec * 1e-9; }
static void ahead2(const Board *b, MoveList *ml, MoveList *m2, float *out) {  // two rolls ahead for the player on roll
  if (lost_points(b)) { evaluate(&B, b, out); return; }
  float acc[NOUT] = {0}, o[NOUT], q[NOUT]; Frame f; Board t = *b; board_flip(&t); frame_set(&B, &t, &f);
  for (int a = 1; a <= 6; a++) for (int c = a; c <= 6; c++) { gen_moves(ml, b, a, c); Board n = ml->b[best_move_from(&B, &f, ml, NULL, NULL)]; board_flip(&n); lookahead(&B, &n, m2, o); flip_out(o, q); for (int k = 0; k < NOUT; k++) acc[k] += (a == c ? 1 : 2) / 36.f * q[k]; }
  memcpy(out, acc, sizeof acc);
}
static int pick(MoveList *ml, MoveList *m2, MoveList *m3, int plies) {
  static __thread float e[MAXMOVES]; float o[NOUT]; int idx[8], k = 0, bi = 0;
  for (int i = 0; i < ml->n; i++) { Board c = ml->b[i]; board_flip(&c); evaluate(&B, &c, o); e[i] = -equity(o); if (e[i] > e[bi]) bi = i; }
  if (!plies || ml->n == 1) return bi;
  float top = e[bi], v[8];
  for (; k < 8; k++) { int m = -1; for (int i = 0; i < ml->n; i++) if (e[i] > -50 && (m < 0 || e[i] > e[m])) m = i; if (m < 0 || e[m] < top - 0.16f) break; idx[k] = m; e[m] = -99; }
  for (int d = 1; d <= plies; d++) {
    top = -99; int n = 0;
    for (int i = 0; i < k; i++) { Board c = ml->b[idx[i]]; board_flip(&c); if (d == 1) lookahead(&B, &c, m2, o); else ahead2(&c, m2, m3, o); v[i] = -equity(o); }
    for (int i = 0; i < k; i++) for (int j = i + 1; j < k; j++) if (v[j] > v[i]) { float t = v[i]; v[i] = v[j]; v[j] = t; int x = idx[i]; idx[i] = idx[j]; idx[j] = x; }
    if (d < plies) { while (n < k && n < 4 && v[n] > v[0] - 0.05f) n++; k = n; if (k == 1) break; }
  }
  return idx[0];
}
static void *worker(void *arg) {
  Rng r; rng_seed(&r, SEED * 7777ull + (long)arg); MoveList *ml = malloc(sizeof *ml), *m2 = malloc(sizeof *m2), *m3 = malloc(sizeof *m3);
  for (long g = 0; now() - T0 < SECS; g++) {
    Board b; board_start(&b); int who = g & 1, a, c; double luck = 0, lw = 0; do { a = rng_die(&r); c = rng_die(&r); } while (a == c);  // who = 0: A to move
    for (int ply = 0;; ply++) {
      gen_moves(ml, &b, a, c); int s = who ? -1 : 1;
      if (ply) { float v[NOUT], w[NOUT]; lookahead(&B, &b, m2, v); Board t = b; Frame f; board_flip(&t); frame_set(&B, &t, &f); best_move_from(&B, &f, ml, NULL, w); luck += s * (equity(w) - equity(v)); lw += s * (w[0] - v[0]); }
      b = ml->b[pick(ml, m2, m3, who ? PB : PA)]; board_flip(&b); int l = lost_points(&b);
      if (l) { double x = s * l, w = who ? 0 : 1; pthread_mutex_lock(&MU); S[0]++; S[1] += x; S[2] += x * x; S[3] += x - luck; S[4] += (x - luck) * (x - luck); S[5] += w; S[6] += w - lw; S[7] += (w - lw) * (w - lw); pthread_mutex_unlock(&MU); break; }
      who ^= 1; a = rng_die(&r); c = rng_die(&r);
    }
  }
  return NULL;
}
int main(int argc, char **argv) {
  if (!brain_load(argv[1], &B)) return 1;
  PA = atoi(argv[2]); PB = atoi(argv[3]); SECS = atof(argv[4]); int nt = atoi(argv[5]); SEED = atoi(argv[6]); bear_init(); T0 = now(); pthread_t t[64];
  for (long i = 0; i < nt; i++) pthread_create(&t[i], NULL, worker, (void *)i);
  for (int i = 0; i < nt; i++) pthread_join(t[i], NULL);
  double n = S[0], m = S[1] / n, a = S[3] / n, w = S[6] / n;
  printf("%d-ply against %d-ply, %.0f games: raw %+.3f +/- %.3f points a game; luck-adjusted %+.4f +/- %.4f; wins %.1f%%, luck-adjusted %.2f%% +/- %.2f%%\n", PA, PB, n, m, sqrt((S[2] / n - m * m) / n), a, sqrt((S[4] / n - a * a) / n), 100 * S[5] / n, 100 * w, 100 * sqrt((S[7] / n - w * w) / n));
}
