// SPDX-License-Identifier: Apache-2.0
// Fills outlines with smooth edges, a row at a time: everything added to one shape counts once, however much overlaps.
#pragma once
#include <stdint.h>

#include "shape.h"

typedef struct { float a, b, c, d, e, f; } mat_t;  // x' = a x + c y + e, y' = b x + d y + f
mat_t mat_mul(mat_t m, mat_t n);                    // n first, then m

#define LIVE 640  // edges that one line may cross
typedef struct { int32_t x, dx; int16_t y0, y1; int16_t way; uint16_t next; } edge_t;  // in quarters of a row, 16.16 across

typedef struct {
  edge_t *edge;
  uint16_t *first;  // the edges that start at each quarter of a row
  int32_t *run;     // of a row
  int edges, most, w, h;
  int y0, y1;       // the rows that have something
  uint16_t live[LIVE];
  int lives, at;
} raster_t;

#define RASTER_MEM(w, h, most) ((most) * sizeof(edge_t) + (h) * 4 * sizeof(uint16_t) + ((w) + 2) * sizeof(int32_t))
void raster_init(raster_t *r, void *mem, int w, int h, int most);
void raster_begin(raster_t *r);
void raster_add(raster_t *r, const pt_t *pt, int n, mat_t m);
// How much of each point of a row is covered, 0..255, from *x0 to *x1 (none when it is empty). Rows in order, from y0.
void raster_row(raster_t *r, int y, uint8_t *cover, int *x0, int *x1);
