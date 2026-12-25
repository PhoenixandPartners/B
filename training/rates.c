// How often games end in gammons when each side values gammons differently.
// Input to the match equity table in js/net.js. usage: rates <brain.bin> <games per cell> <threads>
// For every pair of gammon values (0 = worthless, 1 = money play, 2 = twice that) prints
// the first side's win rate and the share of each side's wins that are gammons / backgammons.
#include "bg.h"
#include <pthread.h>
static Brain B; static long GAMES; static double GV[2]; static long C[2][4]; static pthread_mutex_t MU = PTHREAD_MUTEX_INITIALIZER; static int SEED;
static void *worker(void *arg) {
  Rng r; rng_seed(&r, SEED * 131071ull + (long)arg); MoveList *ml = malloc(sizeof *ml); long c[2][4] = {{0}};
  for (long g = 0; g < GAMES; g++) {
    Board b; board_start(&b); int who = g & 1, a, d; do { a = rng_die(&r); d = rng_die(&r); } while (a == d);
    for (;;) {
      gen_moves(ml, &b, a, d); float be = 99; int bi = 0; Frame f; Board t = b; board_flip(&t); frame_set(&B, &t, &f);
      for (int i = 0; i < ml->n; i++) {
        Board x = ml->b[i]; float o[NOUT]; board_flip(&x); evaluate_from(&B, &f, &x, o);  // o is the opponent's view
        float e = 2 * o[0] + GV[!who] * (o[1] + o[2]) - GV[who] * (o[3] + o[4]);
        if (e < be) { be = e; bi = i; }
      }
      b = ml->b[bi]; board_flip(&b); int l = lost_points(&b);
      if (l) { c[who][l]++; break; }
      who ^= 1; a = rng_die(&r); d = rng_die(&r);
    }
  }
  pthread_mutex_lock(&MU); for (int i = 0; i < 2; i++) for (int k = 1; k < 4; k++) C[i][k] += c[i][k]; pthread_mutex_unlock(&MU); free(ml); return NULL;
}
int main(int argc, char **argv) {
  if (!brain_load(argv[1], &B)) return 1;
  int nt = atoi(argv[3]); GAMES = atol(argv[2]) / nt; bear_init(); pthread_t t[64];
  for (int i = 0; i < 3; i++) for (int j = 0; j <= i; j++) {
    GV[0] = i; GV[1] = j; SEED++; memset(C, 0, sizeof C);
    for (long k = 0; k < nt; k++) pthread_create(&t[k], NULL, worker, (void *)k);
    for (int k = 0; k < nt; k++) pthread_join(t[k], NULL);
    double w[2]; for (int s = 0; s < 2; s++) w[s] = C[s][1] + C[s][2] + C[s][3];
    printf("%d %d  win %.4f  gammons %.4f %.4f  backgammons %.4f %.4f  (%.0f games)\n", i, j, w[0] / (w[0] + w[1]), (C[0][2] + C[0][3]) / w[0], (C[1][2] + C[1][3]) / w[1], C[0][3] / w[0], C[1][3] / w[1], w[0] + w[1]); fflush(stdout);
  }
}
