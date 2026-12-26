// SPDX-License-Identifier: Apache-2.0
// Makes the pictures of the package, on the computer (tools/bake.sh):
//   bake glass <id> <path> <ex> <ey> <spacing> <scale> <out>   the body's light, as our own glass.c traces it
//   bake fur <id> <path> <gray 512x512 with alpha, RGBA> <out> Tucano's own fur
//   bake check <file>                                          reads it back, and times it
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "../glass.h"
#include "../packed.h"

#define SIDE 192    // of the box of 100 x 100, on the biggest screen
#define MARGIN 6.0f // around it

typedef struct { uint8_t *p; size_t n; uint32_t bits; int have; } out_t;
static void put(out_t *o, uint32_t v, int n) {
  while (n--) {
    o->bits = o->bits << 1 | (v >> n & 1);
    if (++o->have == 8) o->p[o->n++] = (uint8_t)o->bits, o->have = 0, o->bits = 0;
  }
}
static void put_plane(out_t *o, uint8_t *v, const uint8_t *cover, int size) {
  for (int y = 0; y < size; y++) {
    int sum = 48;
    static const uint8_t NOTHING[512];
    const uint8_t *n = y ? v + (y - 1) * size : NOTHING;
    uint8_t *r = v + y * size;
    for (int x = 0; x < size; x++) {
      if (cover && !cover[y * size + x]) {
        r[x] = n[x];
        continue;
      }
      int8_t e = (int8_t)(r[x] - guess(x ? r[x - 1] : n[0], n[x], x ? n[x - 1] : n[0]));
      uint32_t u = (uint32_t)((e * 2) ^ (e >> 7)) & 255;
      int k = rice(sum);
      if (u >> k >= RICE_MOST) put(o, (1u << RICE_MOST) - 1, RICE_MOST), put(o, u, 8);
      else put(o, (1u << ((u >> k) + 1)) - 2, (int)(u >> k) + 1), put(o, u & ((1u << k) - 1), k);
      sum += (int)u - (sum >> 4);
    }
  }
  while (o->have) put(o, 0, 1);
}

static void write_file(const char *name, packed_t *h, uint8_t **plane) {
  out_t o = {.p = calloc(1, 1 << 20)};
  o.n = sizeof *h;
  for (int i = 0; i < h->planes; i++) h->at[i] = (uint32_t)o.n, put_plane(&o, plane[i], i ? plane[0] : NULL, h->size);
  memcpy(o.p, h, sizeof *h);
  FILE *f = fopen(name, "wb");
  fwrite(o.p, 1, o.n, f), fclose(f);
  printf("%s %zu\n", name, o.n);
}

static int glass(char **v) {
  static const uint32_t COLORS[] = {0x3b9eea, 0x8b5cf6, 0xe5557a, 0xe3a008, 0x22a35a, 0x5d6470, 0xff2020, 0x20ff20, 0x2020ff, 0xffffff};
  enum { N = sizeof COLORS / sizeof *COLORS };
  int size = (int)(SIDE * (1 + 2 * MARGIN / 100) + .5f);
  size_t all = (size_t)size * (size_t)size;
  eyes_t e = {(float)atof(v[2]), (float)atof(v[3]), (float)atof(v[4]), (float)atof(v[5])};
  const char *why = "";
  shape_t *s = shape_make(malloc(SHAPE_KEEP), malloc(SHAPE_WORK), v[0], v[1], &e, &why);
  if (!s) return fprintf(stderr, "%s: %s\n", v[0], why), 1;
  void *mem = malloc(GLASS_MEM(104));
  dot_t *pic[N];
  double m[3][4] = {{0}};
  float tint[N][3];
  for (int c = 0; c < N; c++) {
    static glass_t g;
    pic[c] = malloc(all * sizeof(dot_t));
    glass_begin(&g, mem, 104, s, COLORS[c], pic[c], NULL, size, -.3f, .2f);
    g.unit = 100.f / SIDE, g.ox = g.oy = -MARGIN;
    while (glass_step(&g)) {}
    memcpy(tint[c], g.tint, sizeof g.tint);
    for (int q = 0; q < 3; q++) {
      double b[3] = {1, tint[c][q], tint[c][q] * tint[c][q]};
      for (int i = 0; i < 3; i++)
        for (int j = 0; j < 3; j++) m[i][j] += b[i] * b[j];
    }
  }
  // Each point's light is L0 + L1 t + L2 t2 for a tint t of a color: the nearest to all of them.
  double inv[3][6];
  for (int i = 0; i < 3; i++)
    for (int j = 0; j < 6; j++) inv[i][j] = j < 3 ? m[i][j] : j - 3 == i;
  for (int i = 0; i < 3; i++) {
    double k = inv[i][i];
    for (int j = 0; j < 6; j++) inv[i][j] /= k;
    for (int r = 0; r < 3; r++) {
      double f = r == i ? 0 : inv[r][i];
      for (int j = 0; j < 6; j++) inv[r][j] -= f * inv[i][j];
    }
  }
  float *L = malloc(all * 3 * sizeof(float));
  double err = 0;
  int covered = 0;
  for (size_t p = 0; p < all; p++) {
    double b[3] = {0};
    for (int c = 0; c < N; c++)
      for (int q = 0; q < 3; q++) {
        double t = tint[c][q], o = (&pic[c][p].r)[q];
        b[0] += o, b[1] += o * t, b[2] += o * t * t;
      }
    for (int i = 0; i < 3; i++) L[p * 3 + i] = (float)(inv[i][3] * b[0] + inv[i][4] * b[1] + inv[i][5] * b[2]);
    if (!pic[0][p].a) continue;
    covered++;
    for (int c = 0; c < N; c++)
      for (int q = 0; q < 3; q++) {
        double t = tint[c][q];
        err += fabs(L[p * 3] + L[p * 3 + 1] * t + L[p * 3 + 2] * t * t - (&pic[c][p].r)[q]) / (N * 3);
      }
  }
  packed_t h = {.magic = PACKED_MAGIC, .of = seed_of(v[1]), .size = (uint16_t)size, .planes = 4, .x0 = -MARGIN, .y0 = -MARGIN, .unit = 100.f / SIDE, .body = s->b};
  uint8_t *plane[4];
  for (int i = 0; i < 4; i++) plane[i] = malloc(all);
  for (size_t p = 0; p < all; p++) plane[0][p] = pic[0][p].a ? (uint8_t)((pic[0][p].a + 3) / 6 * 6 ?: 1) : 0;
  h.step[0] = 1;
  for (int i = 0; i < 3; i++) {
    float lo = 1e9f, hi = -1e9f;
    for (size_t p = 0; p < all; p++)
      if (plane[0][p]) lo = fminf(lo, L[p * 3 + i]), hi = fmaxf(hi, L[p * 3 + i]);
    h.lo[i + 1] = lo, h.step[i + 1] = fmaxf((hi - lo) / 255, 1);  // no finer than the screen shows
    for (size_t p = 0; p < all; p++) plane[i + 1][p] = (uint8_t)((L[p * 3 + i] - lo) / h.step[i + 1] + .5f);
  }
  printf("%s: off by %.2f of 255 ", v[0], err / covered);
  write_file(v[6], &h, plane);
  return 0;
}

static int fur(char **v) {
  static uint8_t in[512 * 512 * 4];
  FILE *f = fopen(v[2], "rb");
  if (!f || fread(in, 1, sizeof in, f) != sizeof in) return 1;
  fclose(f);
  const int size = (int)(SIDE * 1.18f + .5f);
  size_t all = (size_t)size * (size_t)size;
  packed_t h = {.magic = PACKED_MAGIC, .of = seed_of(v[1]), .size = (uint16_t)size, .planes = 2, .x0 = -9, .y0 = -9, .unit = 118.f / (float)size, .step = {1, 1}};
  h.step[1] = 3;  // what the screen shows of it
  uint8_t *plane[2] = {malloc(all), malloc(all)};
  float by = 512.f / (float)size;
  for (int y = 0; y < size; y++)
    for (int x = 0; x < size; x++) {
      float a = 0, g = 0, n = 0;
      for (int j = (int)((float)y * by); (float)j < (float)(y + 1) * by && j < 512; j++)
        for (int i = (int)((float)x * by); (float)i < (float)(x + 1) * by && i < 512; i++) {
          float w = (fminf((float)i + 1, (float)(x + 1) * by) - fmaxf((float)i, (float)x * by)) * (fminf((float)j + 1, (float)(y + 1) * by) - fmaxf((float)j, (float)y * by));
          const uint8_t *q = in + (j * 512 + i) * 4;
          n += w, a += w * q[3], g += w * (float)q[3] * q[0];
        }
      plane[0][y * size + x] = (uint8_t)(a / n + .5f), plane[1][y * size + x] = a > 0 ? (uint8_t)(g / a / 3 + .5f) : 0;
    }
  write_file(v[3], &h, plane);
  return 0;
}

// flat <id> <path> <x> <y> <spacing> <scale> <out>
static int flat(char **a) {
  eyes_t e = {(float)atof(a[2]), (float)atof(a[3]), (float)atof(a[4]), (float)atof(a[5])};
  const char *why = NULL;
  shape_t *s = shape_make(malloc(SHAPE_KEEP), malloc(SHAPE_WORK), a[0], a[1], &e, &why);
  if (!s) return fprintf(stderr, "%s: %s\n", a[0], why), 1;
  // Only the loops that the slices draw, in their order.
  flat_t h = {.magic = FLAT_MAGIC, .of = seed_of(a[1]), .slices = (uint16_t)s->slices, .body = s->b};
  static loop_t loop[SHAPE_LOOPS];
  static int16_t pt[SHAPE_POINTS][2];
  for (int i = 0; i < s->slices; i++) {
    int from = s->slice[i].loop;
    s->slice[i].loop = h.loops;
    for (int l = from; l < from + s->slice[i].loops; l++) {
      loop[h.loops++] = (loop_t){h.pts, s->loop[l].n};
      for (int k = 0; k < s->loop[l].n; k++) {
        pt_t q = s->pt[s->loop[l].first + k];
        pt[h.pts][0] = (int16_t)lrintf(q.x * FLAT_ONE), pt[h.pts++][1] = (int16_t)lrintf(q.y * FLAT_ONE);
      }
    }
  }
  FILE *f = fopen(a[6], "wb");
  bool ok = f && fwrite(&h, sizeof h, 1, f) && fwrite(s->slice, sizeof(slice_t), h.slices, f) == h.slices && fwrite(loop, sizeof(loop_t), h.loops, f) == h.loops && fwrite(pt, 4, h.pts, f) == h.pts;
  printf("%s %ld\n", a[6], f ? ftell(f) : 0);
  return ok && !fclose(f) ? 0 : 1;
}

// pack <out> <file>...: of flat or of packed ones
static int pack(int n, char **a) {
  static uint8_t out[4 << 20];
  pack_t *p = (pack_t *)out;
  uint32_t at = (uint32_t)(sizeof *p + (size_t)n * sizeof *p->one);
  p->magic = PACK_MAGIC, p->count = (uint32_t)n;
  for (int i = 0; i < n; i++) {
    FILE *f = fopen(a[1 + i], "rb");
    if (!f) return perror(a[1 + i]), 1;
    size_t len = fread(out + at, 1, sizeof out - at, f);
    fclose(f);
    uint32_t of = *(uint32_t *)(out + at) == FLAT_MAGIC ? ((flat_t *)(out + at))->of : ((packed_t *)(out + at))->of;
    p->one[i].of = of, p->one[i].at = at, p->one[i].len = (uint32_t)len;
    at = (at + (uint32_t)len + 15) & ~15u;
  }
  FILE *f = fopen(a[0], "wb");
  bool ok = f && fwrite(out, 1, at, f) == at;
  printf("%s %u\n", a[0], at);
  return ok && !fclose(f) ? 0 : 1;
}

int main(int argc, char **argv) {
  if (argc > 3 && !strcmp(argv[1], "pack")) return pack(argc - 3, argv + 2);
  if (argc == 9 && !strcmp(argv[1], "flat")) return flat(argv + 2);
  if (argc == 9 && !strcmp(argv[1], "glass")) return glass(argv + 2);
  if (argc == 6 && !strcmp(argv[1], "fur")) return fur(argv + 2);
  if (argc == 3 && !strcmp(argv[1], "check")) {
    static uint8_t in[1 << 20], mem[UNPACK_MEM(512)];
    FILE *f = fopen(argv[2], "rb");
    size_t n = f ? fread(in, 1, sizeof in, f) : 0;
    unpack_t u;
    if (!unpack_open(&u, in, n, mem)) return 1;
    unsigned long sum = 0;
    while (unpack_row(&u))
      for (int i = 0; i < u.head->planes; i++)
        for (int x = 1; x <= u.head->size; x++) sum = sum * 31 + (u.row[0][x] ? u.row[i][x] : 0);
    return printf("%lx\n", sum), 0;
  }
  return fprintf(stderr, "see the top of tools/bake.c\n"), 2;
}
