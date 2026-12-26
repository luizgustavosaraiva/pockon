// SPDX-License-Identifier: Apache-2.0
#include "raster.h"

#include "num.h"

#define NONE 0xFFFF

mat_t mat_mul(mat_t m, mat_t n) {
  return (mat_t){m.a * n.a + m.c * n.b, m.b * n.a + m.d * n.b, m.a * n.c + m.c * n.d, m.b * n.c + m.d * n.d,
                 m.a * n.e + m.c * n.f + m.e, m.b * n.e + m.d * n.f + m.f};
}

void raster_init(raster_t *r, void *mem, int w, int h, int most) {
  r->edge = mem, r->run = (int32_t *)(r->edge + most), r->first = (uint16_t *)(r->run + w + 2);
  r->w = w, r->h = h, r->most = most < NONE ? most : NONE - 1;
  raster_begin(r);
}

void raster_begin(raster_t *r) {
  memset(r->first, 0xFF, (size_t)r->h * 4 * sizeof *r->first);
  memset(r->run, 0, (size_t)(r->w + 2) * sizeof *r->run);
  r->edges = r->lives = 0, r->y0 = r->h, r->y1 = 0, r->at = 0;
}

void raster_add(raster_t *r, const pt_t *pt, int n, mat_t m) {
  float px = m.a * pt[n - 1].x + m.c * pt[n - 1].y + m.e, py = (m.b * pt[n - 1].x + m.d * pt[n - 1].y + m.f) * 4;
  for (int i = 0; i < n; i++) {
    float x = m.a * pt[i].x + m.c * pt[i].y + m.e, y = (m.b * pt[i].x + m.d * pt[i].y + m.f) * 4;
    bool down = y >= py;
    int way = down ? 1 : -1;
    float ax = down ? px : x, ay = down ? py : y, bx = down ? x : px, by = down ? y : py;
    px = x, py = y;
    int y0 = ceili(ay - .5f), y1 = ceili(by - .5f);  // the quarters whose middle it crosses
    if (y0 < 0) y0 = 0;
    if (y1 > r->h * 4) y1 = r->h * 4;
    if (y0 >= y1 || r->edges == r->most) continue;
    float slope = (bx - ax) / (by - ay);
    edge_t *e = &r->edge[r->edges];
    *e = (edge_t){(int32_t)((ax + ((float)y0 + .5f - ay) * slope) * 65536), (int32_t)(slope * 65536), (int16_t)y0, (int16_t)y1, (int16_t)way, r->first[y0]};
    r->first[y0] = (uint16_t)r->edges++;
    if (y0 / 4 < r->y0) r->y0 = y0 / 4, r->at = r->y0;
    if ((y1 + 3) / 4 > r->y1) r->y1 = (y1 + 3) / 4;
  }
}

// An end of a stretch, in 1/256 of a point.
static inline int end_at(raster_t *r, int32_t x, int sign) {
  int32_t most = r->w << 16;
  x = x < 0 ? 0 : x > most ? most : x;
  int i = x >> 16, part = x >> 8 & 255;
  r->run[i] += sign * (256 - part), r->run[i + 1] += sign * part;
  return i;
}

void raster_row(raster_t *r, int y, uint8_t *cover, int *x0, int *x1) {
  int lo = r->w, hi = 0;
  for (int q = y * 4; q < y * 4 + 4; q++) {
    int n = 0;
    for (int i = 0; i < r->lives; i++) {  // those that end leave, the others stay in order
      edge_t *e = &r->edge[r->live[i]];
      if (e->y1 <= q) continue;
      int at = n++;
      uint16_t me = r->live[i];
      for (; at && r->edge[r->live[at - 1]].x > e->x; at--) r->live[at] = r->live[at - 1];
      r->live[at] = me;
    }
    for (uint16_t k = r->first[q]; k != NONE && n < LIVE; k = r->edge[k].next) {
      int at = n++;
      for (; at && r->edge[r->live[at - 1]].x > r->edge[k].x; at--) r->live[at] = r->live[at - 1];
      r->live[at] = k;
    }
    r->lives = n;
    for (int i = 0, w = 0; i < n; i++) {
      edge_t *e = &r->edge[r->live[i]];
      int was = w;
      w += e->way;
      if (!was && w) {
        int a = end_at(r, e->x, 1);
        if (a < lo) lo = a;
      } else if (was && !w) {
        int b = end_at(r, e->x, -1) + 1;
        if (b > hi) hi = b;
      }
      e->x += e->dx;
    }
  }
  if (hi > r->w) hi = r->w;
  *x0 = lo, *x1 = hi;
  int32_t sum = 0;
  for (int x = lo; x < hi; x++) {
    sum += r->run[x], r->run[x] = 0;
    int c = sum >> 2;
    cover[x] = (uint8_t)(c > 255 ? 255 : c < 0 ? 0 : c);
  }
  r->run[hi] = r->run[hi + 1] = 0;
}
