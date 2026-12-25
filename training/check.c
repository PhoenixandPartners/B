// Writes random position/roll pairs with their legal results and evaluations for check.js to compare.
// usage: check <brain.bin> <out.bin> <count> <seed>
// record: board 50, d1, d2, 5 floats, int n, n * 50 bytes
#include "bg.h"
static Brain B; static MoveList ML;
int main(int argc, char **argv) {
  Rng r; if (!brain_load(argv[1], &B)) return 1;
  bear_init(); rng_seed(&r, atoi(argv[4])); FILE *f = fopen(argv[2], "wb"); long want = atol(argv[3]), n = 0;
  while (n < want) {
    Board b; board_start(&b); double wild = rng_unit(&r);
    if (rng_unit(&r) < 0.3) { memset(&b, 0, sizeof b); int hi = 3 + (int)(rng_unit(&r) * 22), bar = rng_unit(&r) < 0.3; for (int s = 0; s < 2; s++) for (int k = 1 + (int)(rng_unit(&r) * 15), g = 0; k && g < 500; g++) { int i = (int)(rng_unit(&r) * hi); if (i < 24 && s && b.p[0][23 - i]) continue; if (bar && rng_unit(&r) < 0.1) i = 24; b.p[s][i]++; k--; } }
    while (!lost_points(&b) && n < want) {
      int8_t d[2] = {rng_die(&r), rng_die(&r)}; float o[NOUT];
      if (count_checkers(b.p[1])) {
        evaluate(&B, &b, o); gen_moves(&ML, &b, d[0], d[1]);
        fwrite(&b, 50, 1, f); fwrite(d, 2, 1, f); fwrite(o, 4, 5, f); fwrite(&ML.n, 4, 1, f); fwrite(ML.b, 50, ML.n, f); n++;
      } else break;
      int i = rng_unit(&r) < wild ? (int)(rng_unit(&r) * ML.n) : best_move(&B, &ML, NULL, NULL);
      b = ML.b[i]; board_flip(&b);
    }
  }
  fclose(f);
}
