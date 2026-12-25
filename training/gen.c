// Stage 2 data: self-play positions with two labels each.
//   v: average over all 21 rolls of the best reply (one-ply lookahead)
//   g: v plus the discounted lookahead corrections met later in the same game,
//      i.e. a TD(lambda) return with the luck of the dice taken out
// Most games open with a stretch of noisy play for variety; after it both sides play
// their best, so that the correction chain is not broken.
// usage: gen <brain.bin> <out.bin> <count> <threads> <seed> [lambda]
// RACE=1 in the environment records only the racing part of each game.
// record: 50 bytes position (player on roll second) + 10 floats
#include "bg.h"
#include <pthread.h>
static Brain B; static long WANT; static volatile long DONE; static FILE *F; static pthread_mutex_t MU = PTHREAD_MUTEX_INITIALIZER; static int SEED, RACE; static float LAMBDA = 0.9f;
typedef struct { Board b; float v[NOUT], g[NOUT]; } __attribute__((packed)) Rec;
typedef struct { Rec r; float stat[NOUT]; int cut; } Step;  // cut: the move leading here was not the best one
#define MAXLEN 600
static double gauss(Rng *r) { double u = rng_unit(r) + 1e-12; return sqrt(-2 * log(u)) * cos(6.283185307 * rng_unit(r)); }
// Random but legal middle games: checkers thrown on the board, mostly in useful clumps.
static void scatter(Rng *r, Board *b) {
  do {
    memset(b, 0, sizeof *b);
    for (int s = 0; s < 2; s++) {
      int left = 15, off = rng_unit(r) < 0.25 ? (int)(rng_unit(r) * 12) : 0; left -= off;
      int deep = rng_unit(r) < 0.5;
      while (left) {
        double u = rng_unit(r); int i = u < 0.6 || off ? (int)(rng_unit(r) * (deep ? 6 : 9)) : u < 0.8 ? 6 + (int)(rng_unit(r) * 12) : 18 + (int)(rng_unit(r) * 6);
        if (off && rng_unit(r) < 0.06) i = 18 + (int)(rng_unit(r) * 7);
        else if (rng_unit(r) < 0.03) i = 24;
        if (i < 24 && s && b->p[0][23 - i]) continue;
        int k = 1 + (int)(rng_unit(r) * 2.5); if (k > left) k = left;
        b->p[s][i] += k; left -= k;
      }
    }
  } while (is_race(b) || (b->p[0][24] && b->p[1][24]) || b->p[0][24] > 3);
}
static void *worker(void *arg) {
  Rng r; rng_seed(&r, SEED * 1000003ull + (long)arg * 7919); MoveList *ml = malloc(sizeof *ml), *m2 = malloc(sizeof *m2);
  Step *st = malloc(sizeof(Step) * MAXLEN); Rec *buf = malloc(sizeof(Rec) * MAXLEN);
  while (DONE < WANT) {
    Board b; int n = 0, wild = 0, cut = 0; double noise[2] = {0, 0}; float o[NOUT];
    board_start(&b);
    double kind = rng_unit(&r);
    if (kind < 0.12) scatter(&r, &b);
    else if (kind < 0.7) { wild = 2 + (int)(rng_unit(&r) * 28); noise[0] = rng_unit(&r) * 0.35; noise[1] = rng_unit(&r) * 0.35; }
    int a, c; do { a = rng_die(&r); c = rng_die(&r); } while (a == c);
    int keep_race = RACE || rng_unit(&r) < 0.1, turn = 0;
    for (; n < MAXLEN && turn < 3 * MAXLEN && !lost_points(&b); turn++) {
      Step *s = &st[n];
      int race = is_race(&b), home = race && back_checker(b.p[0]) < 6 && back_checker(b.p[1]) < 6;
      if (race && !keep_race) break;
      if (home && rng_unit(&r) < 0.3) break;
      if (race || !RACE) { s->r.b = b; evaluate(&B, &b, s->stat); s->cut = cut; lookahead(&B, &b, m2, s->r.v); n++; }
      gen_moves(ml, &b, a, c);
      int bi = best_move(&B, ml, NULL, NULL), pick = bi;
      double sd = turn < wild ? noise[turn & 1] : 0;
      if (sd > 0 && ml->n > 1) {
        double top = -99;
        for (int i = 0; i < ml->n; i++) { Board x = ml->b[i]; board_flip(&x); evaluate(&B, &x, o); double e = sd * gauss(&r) - equity(o); if (e > top) { top = e; pick = i; } }
      }
      cut = pick != bi;
      b = ml->b[pick]; board_flip(&b); a = rng_die(&r); c = rng_die(&r);
    }
    float d[NOUT] = {0};  // correction carried back from the following position, in its mover's terms
    for (int i = n - 1; i >= 0; i--) {
      Step *s = &st[i];
      if (i == n - 1 || st[i + 1].cut) memset(d, 0, sizeof d);
      else { float *v = st[i + 1].r.v, *z = st[i + 1].stat, e[NOUT]; for (int k = 0; k < NOUT; k++) e[k] = LAMBDA * (d[k] + v[k] - z[k]); d[0] = -e[0]; d[1] = e[3]; d[2] = e[4]; d[3] = e[1]; d[4] = e[2]; }
      for (int k = 0; k < NOUT; k++) s->r.g[k] = s->r.v[k] + d[k];
      buf[i] = s->r;
    }
    pthread_mutex_lock(&MU); fwrite(buf, sizeof(Rec), n, F); DONE += n; pthread_mutex_unlock(&MU);
  }
  return NULL;
}
// SIB=positions.dat: instead, random legal plays from those positions with the net's own opinion of them,
// which is what the small pruning net has to imitate.
static void siblings(const char *fn) {
  FILE *in = fopen(fn, "rb"); Rng r; rng_seed(&r, SEED); MoveList *ml = malloc(sizeof *ml); Rec x;
  while (DONE < WANT && fread(&x, sizeof x, 1, in) == 1) {
    if (is_race(&x.b)) continue;
    Board t = x.b; Frame f; board_flip(&t); frame_set(&B, &t, &f); gen_moves(ml, &x.b, rng_die(&r), rng_die(&r));
    for (int k = 0; k < 3; k++) { Rec y; y.b = ml->b[(int)(rng_unit(&r) * ml->n)]; board_flip(&y.b); if (is_race(&y.b) || lost_points(&y.b)) continue; evaluate_from(&B, &f, &y.b, y.v); memcpy(y.g, y.v, sizeof y.g); fwrite(&y, sizeof y, 1, F); DONE++; }
  }
}
int main(int argc, char **argv) {
  if (!brain_load(argv[1], &B)) return 1;
  bear_init(); RACE = getenv("RACE") != NULL;
  F = fopen(argv[2], "wb"); WANT = atol(argv[3]); int nt = atoi(argv[4]); SEED = atoi(argv[5]); if (argc > 6) LAMBDA = atof(argv[6]); pthread_t t[64];
  if (getenv("SIB")) { siblings(getenv("SIB")); fclose(F); printf("%ld positions\n", DONE); return 0; }
  for (long i = 0; i < nt; i++) pthread_create(&t[i], NULL, worker, (void *)i);
  for (int i = 0; i < nt; i++) pthread_join(t[i], NULL);
  fclose(F); printf("%ld positions\n", DONE);
}
