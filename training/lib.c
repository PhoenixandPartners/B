// Shared library used by the benchmark (loaded into GNU Backgammon's Python).
#include "bg.h"
static Brain B; static MoveList ML, ML2;
int load(const char *fn) { return brain_load(fn, &B); }
// Choose a move: plies 0 = static, 1 = average the opponent's 21 replies for the best few.
int choose(const int8_t *in, int d1, int d2, int plies, int8_t *out, int *nlegal) {
  Board b; memcpy(&b, in, 50);
  gen_moves(&ML, &b, d1, d2); *nlegal = ML.n;
  int bi;
  if (plies == 0 || ML.n == 1) bi = best_move(&B, &ML, NULL, NULL);
  else {
    float e[MAXMOVES]; int idx[8], k = 0;
    for (int i = 0; i < ML.n; i++) { Board c = ML.b[i]; float o[NOUT]; board_flip(&c); evaluate(&B, &c, o); e[i] = -equity(o); }
    float top = -99; for (int i = 0; i < ML.n; i++) if (e[i] > top) top = e[i];
    for (; k < 8; k++) { int m = -1; for (int i = 0; i < ML.n; i++) if (e[i] > -50 && (m < 0 || e[i] > e[m])) m = i; if (m < 0 || e[m] < top - 0.16f) break; idx[k] = m; e[m] = -99; }
    float be = -99; bi = idx[0];
    for (int i = 0; i < k; i++) { Board c = ML.b[idx[i]]; float o[NOUT]; board_flip(&c); lookahead(&B, &c, &ML2, o); if (-equity(o) > be) { be = -equity(o); bi = idx[i]; } }
  }
  memcpy(out, &ML.b[bi], 50); return 0;
}
// How lucky a roll was for its player: best reply's static equity minus the average over all rolls.
float luck(const int8_t *in, int d1, int d2) {
  Board b, t; memcpy(&b, in, 50); t = b; board_flip(&t); Frame f; float v[NOUT], w[NOUT];
  lookahead(&B, &b, &ML2, v); frame_set(&B, &t, &f); gen_moves(&ML, &b, d1, d2); best_move_from(&B, &f, &ML, NULL, w); return equity(w) - equity(v);
}
int legal(const int8_t *in, int d1, int d2, int8_t *out) { Board b; memcpy(&b, in, 50); gen_moves(&ML, &b, d1, d2); memcpy(out, ML.b, 50 * (size_t)ML.n); return ML.n; }
void value(const int8_t *in, float *o) { Board b; memcpy(&b, in, 50); evaluate(&B, &b, o); }
int lost(const int8_t *in) { return lost_points((const Board *)in); }
int nin(void) { return NIN; }
int nbase(void) { return NBASE; }
void bear(void) { bear_init(); }
void dense(const int8_t *in, int n, float *x) {
  memset(x, 0, sizeof(float) * NIN * (size_t)n);
  for (int i = 0; i < n; i++) { Sparse s; encode((const Board *)(in + 50 * (size_t)i), &s); for (int k = 0; k < s.n; k++) x[(size_t)i * NIN + s.i[k]] = s.v[k]; }
}
void races(const int8_t *in, long n, uint8_t *r) { for (long i = 0; i < n; i++) r[i] = is_race((const Board *)(in + 50 * i)); }
