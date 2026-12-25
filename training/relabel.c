// Rewrites the long-horizon label of a gen.c file for another lambda without replaying the games.
// usage: relabel <brain.bin used to generate> <in.dat> <out.dat> <old lambda> <new lambda>
#include "bg.h"
typedef struct { Board b; float v[NOUT], g[NOUT]; } __attribute__((packed)) Rec;
static void flip_d(const float *e, float *d) { d[0] = -e[0]; d[1] = e[3]; d[2] = e[4]; d[3] = e[1]; d[4] = e[2]; }
int main(int argc, char **argv) {
  Brain B; if (!brain_load(argv[1], &B)) return 1;
  bear_init(); FILE *f = fopen(argv[2], "rb"); fseek(f, 0, SEEK_END); long n = ftell(f) / sizeof(Rec), linked = 0; rewind(f); Rec *r = malloc(n * sizeof *r); n = fread(r, sizeof *r, n, f); fclose(f);
  float o = atof(argv[4]), w = atof(argv[5]), z[NOUT], was[NOUT], now[NOUT], e[NOUT], d[NOUT];  // was/now: old and new g of the following record
  for (long i = n - 1; i >= 0; i--) {
    float mine[NOUT]; memcpy(mine, r[i].g, sizeof mine); int link = i < n - 1;
    if (link) {
      evaluate(&B, &r[i + 1].b, z);
      for (int k = 0; k < NOUT; k++) e[k] = o * (was[k] - z[k]);
      flip_d(e, d); float any = 0;
      for (int k = 0; k < NOUT; k++) { any += fabsf(d[k]); if (fabsf(mine[k] - r[i].v[k] - d[k]) > 2e-5f) link = 0; }
      if (any < 1e-7f) link = 0;
    }
    if (link) { for (int k = 0; k < NOUT; k++) e[k] = w * (now[k] - z[k]); flip_d(e, d); linked++; } else memset(d, 0, sizeof d);
    for (int k = 0; k < NOUT; k++) r[i].g[k] = r[i].v[k] + d[k];
    memcpy(was, mine, sizeof was); memcpy(now, r[i].g, sizeof now);
  }
  f = fopen(argv[3], "wb"); fwrite(r, sizeof *r, n, f); fclose(f); printf("%ld records, %ld linked\n", n, linked);
}
