// SPDX-License-Identifier: Apache-2.0
// A body in glass, as Open Bot Avatar draws it (MIT, Dominik Scholz: glass/renderer.ts, glass/shaders.ts): light traced
// through its volume, one path in and out, in a studio of soft boxes. It is work for a computer's graphics card, so here
// it is done once for a color, in small steps, and kept as a picture; the characters that come with Tucano bring theirs.
#pragma once
#include "shape.h"

typedef struct { uint8_t r, g, b, a; } dot_t;  // times its alpha already: over black it is the color itself

typedef struct {
  const shape_t *s;
  int16_t *field;         // distances to the surface, positive inside, in 1/FIELD_ONE; half of it: z and -z are the same
  float *sd, *soft;       // of the part being added
  uint16_t *near;
  int n, nz;              // points across and deep
  float x0, y0, step, stepz;
  float wide, high, half, bottom, radius, cx, cy;  // its box, from the middle
  int stage, part, k;
  dot_t *out;             // `size` points across
  int8_t *depth;          // where the surface is at each point, in units towards the eye, when asked for
  int size, x, y;
  float unit, ox, oy;     // units of the body in a point, and where the corner is; glass_begin leaves the box of 100 x 100
  float view[9];          // from the body to the screen
  float tint[3], sigma[3];
} glass_t;

#define GLASS_NZ(n) ((n) * 36 / 104)
#define GLASS_MEM(n) ((size_t)(n) * (size_t)(n) * (GLASS_NZ(n) * sizeof(int16_t) + 2 * sizeof(float) + sizeof(uint16_t) + 2 * sizeof(int16_t)))
// Draws `s` in `color` (0xRRGGBB) on `out`, a square of size x size points for the box of 100 x 100, turned by yaw and
// pitch from how it rests. `n` is how fine the volume is, 48..104.
void glass_begin(glass_t *g, void *mem, int n, const shape_t *s, uint32_t color, dot_t *out, int8_t *depth, int size, float yaw, float pitch);
extern int glass_made;  // how many were begun
bool glass_step(glass_t *g);  // a little more, about a millisecond; false when it is done
// The light on a bead let into the glass, 0..1: lx, ly are -1..1 across it.
float glass_shine(const float view[9], float lx, float ly);
void glass_view(float view[9], float yaw, float pitch);  // how it is turned, once for all its points
