// How the screens adapt to a board, like a responsive site: every size comes from the panel's pixels, density and
// shape, never from a number typed per board. The same rules as design/layout.py (docs/design-system.md, Responsive).
//
// Sizes in ui.c are written for the reference screen, 240 x 240 at 8.66 px/mm, and turned into the panel's pixels:
//   pk_px(n)    lengths: n times the density ratio, rounded
//   pk_dot(n)   one dot of pixel art or of the pixel font: a whole number of pixels, never more than a quarter smaller
//   pk_span_in()  the same, inside a ring along the round one's edge
//   pk_span()   the usable width between two heights: the screen less its margins or, on a round one, the chord
// Inter comes already drawn at each density (ui_assets.h, pk_fontset_t).
#pragma once
#include <math.h>
#include <stdbool.h>

#include "pockon/ui_assets.h"

#define PK_REFERENCE_DENSITY 866  // px per mm x 100

// A board's screen, as its board.json says: what the core needs to lay out for it.
typedef struct {
  int w, h;
  int density;                  // px per mm, x 100
  bool round;
  const pk_fontset_t *fonts;    // the set drawn for this density: pk_fonts_100 for the reference, pk_fonts_121...
} pk_panel_t;

static inline int pk_px(const pk_panel_t *p, int n) {
  if (p->density == PK_REFERENCE_DENSITY) return n;
  int v = (n < 0 ? -n : n) * p->density;
  v = (v + PK_REFERENCE_DENSITY / 2) / PK_REFERENCE_DENSITY;
  return n < 0 ? -v : v;
}

static inline int pk_dot(const pk_panel_t *p, int n) {
  if (p->density == PK_REFERENCE_DENSITY) return n;
  int d = 4 * PK_REFERENCE_DENSITY, v = 4 * n * p->density - PK_REFERENCE_DENSITY;  // ceil(n * ratio - 1/4)
  v = (v + d - 1) / d;
  return v < 1 ? 1 : v;
}

// The free x and width between the heights y0 and y1, `inset` px further in than the margin (12 at the reference).
static inline void pk_span(const pk_panel_t *p, int y0, int y1, int inset, int *x, int *w) {
  int m = pk_px(p, 12) + inset;
  if (!p->round) {
    *x = m, *w = p->w - 2 * m;
    return;
  }
  int cy = p->h / 2, r = (p->w < p->h ? p->w : p->h) / 2;
  int a = y0 > cy ? y0 - cy : cy - y0, b = y1 > cy ? y1 - cy : cy - y1, far = a > b ? a : b;
  int half = (far < r ? (int)sqrtf((float)(r * r - far * far)) : 0) - m;
  if (half < 0) half = 0;
  *x = p->w / 2 - half, *w = 2 * half;
}

// The same on a round panel with a ring along its edge, `ring` px deep: the chord of the circle inside it. A square one
// has no ring, and gets its margins.
static inline void pk_span_in(const pk_panel_t *p, int y0, int y1, int ring, int *x, int *w) {
  if (!p->round) return pk_span(p, y0, y1, 0, x, w);
  int cy = p->h / 2, r = (p->w < p->h ? p->w : p->h) / 2 - ring;
  int a = y0 > cy ? y0 - cy : cy - y0, b = y1 > cy ? y1 - cy : cy - y1, far = a > b ? a : b;
  int half = far < r ? (int)sqrtf((float)(r * r - far * far)) : 0;
  *x = p->w / 2 - half, *w = 2 * half;
}
