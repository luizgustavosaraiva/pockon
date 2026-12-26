// SPDX-License-Identifier: Apache-2.0
// Pictures of the package's assets: planes of 8 bits, each a stream of its own, read a row at a time and without loss.
// Each point is guessed from its neighbors and the difference is written in Rice codes that follow how it goes.
#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "shape.h"

#define PLANES 4
#define PACKED_MAGIC 0x31464354u  // "TCF1"

// What the file starts with. Points past what the first plane covers (0 there) are not in the others.
typedef struct {
  uint32_t magic;
  uint32_t of;            // the outline it was made from (seed_of its path): another with the same name is not this one
  uint16_t size, planes;  // size x size points
  float x0, y0, unit;     // where its corner is and how much a point takes, in the box of 100 x 100
  float lo[PLANES], step[PLANES];
  uint32_t at[PLANES];    // from the start of the file
  body_t body;
} packed_t;

typedef struct { const uint8_t *p, *end; uint32_t bits; int have; } bits_t;
typedef struct {
  const packed_t *head;
  bits_t in[PLANES];
  uint8_t *row[PLANES], *before[PLANES];  // of size + 2, with one more at each side
  int y;
} unpack_t;

#define UNPACK_MEM(size) ((size_t)((size) + 2) * 2 * PLANES)
bool unpack_open(unpack_t *u, const void *file, size_t len, void *mem);
bool unpack_row(unpack_t *u);  // the next one, in row[plane] + 1

// The guess and the code's length, which the writer (tools/bake.c) shares.
static inline int guess(int w, int n, int nw) {
  int lo = w < n ? w : n, hi = w < n ? n : w;
  return nw >= hi ? lo : nw <= lo ? hi : w + n - nw;
}
static inline int rice(int sum) {  // from 16 times the usual difference
  int k = 0;
  while (k < 7 && (16 << k) < sum) k++;
  return k;
}
#define RICE_MOST 12  // ones in a row after which the difference comes as it is

// Several drawings in one file, each at a multiple of 16.
typedef struct { uint32_t magic, count, unused[2]; struct { uint32_t of, at, len, unused; } one[]; } pack_t;
#define PACK_MAGIC 0x314B5046u  // "FPK1"
