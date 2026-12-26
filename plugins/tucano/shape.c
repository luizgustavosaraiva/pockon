// SPDX-License-Identifier: Apache-2.0
#include "shape.h"

#include "num.h"

#define FLATNESS .03f
#define EYE_MOST 1.45f        // the eyes are drawn up to this much larger, while they keep EYE_PAD from the outline
#define EYE_PAD 3.0f
#define EYE_CLEAR 1.5f
#define GAZE_X 1.5f
#define GAZE_Y 1.1f
#define DEEPEST 30.0f

uint32_t seed_of(const char *text) {
  uint32_t h = 2166136261u;
  for (; *text; text++) h = (h ^ (uint8_t)*text) * 16777619u;
  return h;
}

float noise(uint32_t seed, int n) {
  uint32_t h = seed ^ (uint32_t)n * 0x9e3779b1u;
  h = (h ^ h >> 16) * 0x85ebca6bu;
  h = (h ^ h >> 13) * 0xc2b2ae35u;
  h ^= h >> 16;
  return (float)(h >> 8) / 16777216.0f;
}

// ---------------------------------------------------------------- the path

typedef struct {
  shape_t *s;
  const char *c, *why;
  loop_t *open;
} pen_t;

static bool put(pen_t *p, float x, float y) {
  if (p->s->pts == SHAPE_POINTS / 3) return p->why = "it has too many curves", false;
  if (!(x > -21 && x < 121 && y > -21 && y < 121)) return p->why = "it goes out of its box", false;
  p->s->pt[p->s->pts++] = (pt_t){x, y}, p->open->n++;
  return true;
}

static void skip(pen_t *p) {
  while (*p->c == ' ' || *p->c == ',' || *p->c == '\n' || *p->c == '\t' || *p->c == '\r') p->c++;
}
static bool digit(char c) { return c >= '0' && c <= '9'; }
static bool number(pen_t *p, float *out) {
  skip(p);
  const char *c = p->c;
  float sign = 1, v = 0, unit = 1;
  bool any = false;
  if (*c == '+' || *c == '-') sign = *c++ == '-' ? -1 : 1;
  for (; digit(*c); c++) v = v * 10 + (float)(*c - '0'), any = true;
  if (*c == '.')
    for (c++; digit(*c); c++) unit *= .1f, v += (float)(*c - '0') * unit, any = true;
  if (!any) return p->why = "a number is missing", false;
  if ((*c == 'e' || *c == 'E') && (digit(c[1]) || ((c[1] == '-' || c[1] == '+') && digit(c[2])))) {
    bool less = c[1] == '-';
    int e = 0;
    for (c += digit(c[1]) ? 1 : 2; digit(*c); c++) e = e < 30 ? e * 10 + *c - '0' : e;
    for (; e; e--) v *= less ? .1f : 10;
  }
  return p->c = c, *out = sign * v, true;
}

static int chords(float bend, float k) {
  int n = ceili(sqrtf(k * bend / FLATNESS));
  return n < 2 ? 2 : n > 64 ? 64 : n;
}

static bool cubic(pen_t *p, pt_t a, pt_t b, pt_t c, pt_t d) {
  float m = maxf(lengthf(a.x - 2 * b.x + c.x, a.y - 2 * b.y + c.y), lengthf(b.x - 2 * c.x + d.x, b.y - 2 * c.y + d.y));
  int n = chords(m, .75f);
  for (int k = 1; k <= n; k++) {
    float t = (float)k / (float)n, u = 1 - t, w0 = u * u * u, w1 = 3 * u * u * t, w2 = 3 * u * t * t, w3 = t * t * t;
    if (!put(p, w0 * a.x + w1 * b.x + w2 * c.x + w3 * d.x, w0 * a.y + w1 * b.y + w2 * c.y + w3 * d.y)) return false;
  }
  return true;
}

static bool quad(pen_t *p, pt_t a, pt_t b, pt_t c) {
  int n = chords(lengthf(a.x - 2 * b.x + c.x, a.y - 2 * b.y + c.y), .25f);
  for (int k = 1; k <= n; k++) {
    float t = (float)k / (float)n, u = 1 - t;
    if (!put(p, u * u * a.x + 2 * u * t * b.x + t * t * c.x, u * u * a.y + 2 * u * t * b.y + t * t * c.y)) return false;
  }
  return true;
}

// Of the SVG implementation notes, F.6.5.
static bool arc(pen_t *p, pt_t a, float rx, float ry, float rot, bool large, bool sweep, pt_t b) {
  rx = absf(rx), ry = absf(ry);
  if (rx < 1e-4f || ry < 1e-4f || (a.x == b.x && a.y == b.y)) return put(p, b.x, b.y);
  float c = cosf(rot * PI / 180), s = sinf(rot * PI / 180), dx = (a.x - b.x) / 2, dy = (a.y - b.y) / 2;
  float x = c * dx + s * dy, y = -s * dx + c * dy, big = x * x / (rx * rx) + y * y / (ry * ry);
  if (big > 1) rx *= sqrtf(big), ry *= sqrtf(big);
  float den = rx * rx * y * y + ry * ry * x * x, k = sqrtf(maxf(0, (rx * rx * ry * ry - den) / den));
  if (large == sweep) k = -k;
  float qx = k * rx * y / ry, qy = -k * ry * x / rx;
  float cx = c * qx - s * qy + (a.x + b.x) / 2, cy = s * qx + c * qy + (a.y + b.y) / 2;
  float from = atan2f((y - qy) / ry, (x - qx) / rx), turn = atan2f((-y - qy) / ry, (-x - qx) / rx) - from;
  if (sweep && turn < 0) turn += TAU;
  if (!sweep && turn > 0) turn -= TAU;
  int n = ceili(absf(turn) / (2 * sqrtf(2 * FLATNESS / maxf(rx, ry))));
  n = n < 4 ? 4 : n > 96 ? 96 : n;
  for (int i = 1; i <= n; i++) {
    float t = from + turn * (float)i / (float)n, ex = rx * cosf(t), ey = ry * sinf(t);
    if (!put(p, c * ex - s * ey + cx, s * ex + c * ey + cy)) return false;
  }
  return true;
}

static bool close_loop(pen_t *p) {
  shape_t *s = p->s;
  if (!p->open) return true;
  pt_t *q = s->pt + p->open->first;
  while (p->open->n > 1 && absf(q[p->open->n - 1].x - q[0].x) + absf(q[p->open->n - 1].y - q[0].y) < 1e-3f) p->open->n--, s->pts--;
  if (p->open->n < 3) s->pts = p->open->first, s->loops--;
  p->open = NULL;
  return true;
}

static bool read_path(pen_t *p) {
  static const char NAMES[] = "MLHVCSQTAZ";
  static const uint8_t ARGS[] = {2, 2, 1, 1, 6, 4, 4, 2, 7, 0};
  shape_t *s = p->s;
  pt_t at = {0, 0}, start = {0, 0}, c2 = {0, 0}, q1 = {0, 0};
  char cmd = 0;
  char was = 0;
  for (skip(p); *p->c; skip(p)) {
    char up = *p->c & ~32;
    if (up >= 'A' && up <= 'Z') cmd = *p->c++;
    else if (!cmd || (cmd & ~32) == 'Z') return p->why = "it does not start with M", false;
    up = cmd & ~32;
    const char *name = strchr(NAMES, up);
    if (!name) return p->why = "a command is unknown", false;
    if (up == 'Z') {
      close_loop(p), at = start, was = up;
      continue;
    }
    float v[7];
    for (int i = 0; i < ARGS[name - NAMES]; i++)
      if (!number(p, &v[i])) return false;
    float ox = cmd != up ? at.x : 0, oy = cmd != up ? at.y : 0;
    if (up == 'M') {
      close_loop(p);
      if (s->loops == SUBPATHS) return p->why = "it has too many pieces", false;
      p->open = &s->loop[s->loops++], *p->open = (loop_t){(uint16_t)s->pts, 0};
      at = start = (pt_t){v[0] + ox, v[1] + oy};
      if (!put(p, at.x, at.y)) return false;
      cmd = cmd == 'M' ? 'L' : 'l', was = up;
      continue;
    }
    if (!p->open) {  // after a Z, from where that piece started
      if (s->loops == SUBPATHS || !s->loops) return p->why = "it does not start with M", false;
      p->open = &s->loop[s->loops++], *p->open = (loop_t){(uint16_t)s->pts, 0};
      if (!put(p, at.x, at.y)) return false;
    }
    pt_t to = at;
    bool ok = true;
    if (up == 'L') to = (pt_t){v[0] + ox, v[1] + oy}, ok = put(p, to.x, to.y);
    else if (up == 'H') to.x = v[0] + ox, ok = put(p, to.x, to.y);
    else if (up == 'V') to.y = v[0] + oy, ok = put(p, to.x, to.y);
    else if (up == 'C') {
      c2 = (pt_t){v[2] + ox, v[3] + oy}, to = (pt_t){v[4] + ox, v[5] + oy};
      ok = cubic(p, at, (pt_t){v[0] + ox, v[1] + oy}, c2, to);
    } else if (up == 'S') {
      pt_t c1 = was == 'C' || was == 'S' ? (pt_t){2 * at.x - c2.x, 2 * at.y - c2.y} : at;
      c2 = (pt_t){v[0] + ox, v[1] + oy}, to = (pt_t){v[2] + ox, v[3] + oy}, ok = cubic(p, at, c1, c2, to);
    } else if (up == 'Q') {
      q1 = (pt_t){v[0] + ox, v[1] + oy}, to = (pt_t){v[2] + ox, v[3] + oy}, ok = quad(p, at, q1, to);
    } else if (up == 'T') {
      q1 = was == 'Q' || was == 'T' ? (pt_t){2 * at.x - q1.x, 2 * at.y - q1.y} : at;
      to = (pt_t){v[0] + ox, v[1] + oy}, ok = quad(p, at, q1, to);
    } else {
      to = (pt_t){v[5] + ox, v[6] + oy}, ok = arc(p, at, v[0], v[1], v[2], v[3] != 0, v[4] != 0, to);
    }
    if (!ok) return false;
    at = to, was = up;
  }
  close_loop(p);
  return s->loops > 0 || (p->why = "it is empty", false);
}

// ---------------------------------------------------------------- the outline

static box_t box_of(const shape_t *s, int loop, int loops) {
  box_t b = {1e9f, 1e9f, -1e9f, -1e9f};
  for (int l = loop; l < loop + loops; l++)
    for (int i = 0; i < s->loop[l].n; i++) {
      pt_t q = s->pt[s->loop[l].first + i];
      b.x0 = minf(b.x0, q.x), b.x1 = maxf(b.x1, q.x), b.y0 = minf(b.y0, q.y), b.y1 = maxf(b.y1, q.y);
    }
  return b;
}

static int winding(const shape_t *s, int loop, int loops, float x, float y) {
  int w = 0;
  for (int l = loop; l < loop + loops; l++) {
    const pt_t *q = s->pt + s->loop[l].first;
    int n = s->loop[l].n;
    for (int i = 0, j = n - 1; i < n; j = i++) {
      if ((q[j].y <= y) == (q[i].y <= y)) continue;
      float side = (q[i].x - q[j].x) * (y - q[j].y) - (x - q[j].x) * (q[i].y - q[j].y);
      if (q[j].y <= y ? side > 0 : side < 0) w += q[j].y <= y ? 1 : -1;
    }
  }
  return w;
}

static float area(const shape_t *s, int l) {
  const pt_t *q = s->pt + s->loop[l].first;
  float a = 0;
  for (int n = s->loop[l].n, i = 0, j = n - 1; i < n; j = i++) a += q[j].x * q[i].y - q[i].x * q[j].y;
  return a / 2;
}

static void turn_to(shape_t *s, int l, bool positive) {
  if ((area(s, l) > 0) == positive) return;
  pt_t *q = s->pt + s->loop[l].first;
  for (int i = 0, j = s->loop[l].n - 1; i < j; i++, j--) {
    pt_t t = q[i];
    q[i] = q[j], q[j] = t;
  }
}

// Whether a piece is cut out of the others: most of it is empty when all are filled together. A point of what it is.
static bool is_hole(const shape_t *s, int l, int all, pt_t *probe) {
  box_t b = box_of(s, l, 1);
  float step = maxf(maxf(b.x1 - b.x0, b.y1 - b.y0) / 24, .3f);
  int inside = 0, cut = 0;
  for (float y = b.y0 + step / 2; y < b.y1; y += step)
    for (float x = b.x0 + step / 2; x < b.x1; x += step) {
      if (!winding(s, l, 1, x, y)) continue;
      if (!inside++) *probe = (pt_t){x, y};
      if (!winding(s, 0, all, x, y) && !cut++) *probe = (pt_t){x, y};
    }
  return cut * 10 > inside * 6;
}

static float edge2(const pt_t *a, const pt_t *b, float x, float y) {
  float ex = b->x - a->x, ey = b->y - a->y, px = x - a->x, py = y - a->y, len = ex * ex + ey * ey;
  float t = px * ex + py * ey;
  if (t >= len) px -= ex, py -= ey;  // mostly one of its ends: no division
  else if (t > 0) t /= len, px -= t * ex, py -= t * ey;
  return px * px + py * py;
}

void shape_distances(const shape_t *s, const part_t *p, float x0, float y0, float step, int nx, int ny, float *sd, uint16_t *near) {
  // Edge k goes from point k to the next one: the loops of a part end where they start.
  float *end = sd;  // the squares while it works
  for (int i = 0; i < nx * ny; i++) end[i] = 1e9f, near[i] = 0xFFFF;
  // The nearest edge of the points beside each edge, then from neighbor to neighbor, twice over.
  for (int l = p->loop; l < p->loop + p->loops; l++)
   for (int k = s->loop[l].first; k < s->loop[l].first + s->loop[l].n - 1; k++) {
    const pt_t *a = &s->pt[k], *b = a + 1;
    int i0 = floori((minf(a->x, b->x) - x0) / step), i1 = floori((maxf(a->x, b->x) - x0) / step) + 1;
    int j0 = floori((minf(a->y, b->y) - y0) / step), j1 = floori((maxf(a->y, b->y) - y0) / step) + 1;
    for (int j = j0 < 0 ? 0 : j0; j <= j1 && j < ny; j++)
      for (int i = i0 < 0 ? 0 : i0; i <= i1 && i < nx; i++) {
        float d = edge2(a, b, x0 + (float)i * step, y0 + (float)j * step);
        if (d < end[j * nx + i]) end[j * nx + i] = d, near[j * nx + i] = (uint16_t)k;
      }
  }
  for (int pass = 0; pass < 2; pass++) {
    int by = pass ? -1 : 1;
    for (int j = pass ? ny - 1 : 0; j >= 0 && j < ny; j += by)
      for (int twice = 0; twice < 2; twice++) {
        int bx = twice ? -by : by;
        for (int i = bx > 0 ? 0 : nx - 1; i >= 0 && i < nx; i += bx) {
          int at = j * nx + i;
          float x = x0 + (float)i * step, y = y0 + (float)j * step;
          const int from[4] = {i - bx >= 0 && i - bx < nx ? at - bx : -1, j - by >= 0 && j - by < ny ? at - by * nx : -1,
                               i - bx >= 0 && i - bx < nx && j - by >= 0 && j - by < ny ? at - bx - by * nx : -1,
                               i + bx >= 0 && i + bx < nx && j - by >= 0 && j - by < ny ? at + bx - by * nx : -1};
          for (int q = 0; q < 4; q++) {
            if (from[q] < 0) continue;
            uint16_t k = near[from[q]];
            if (k == 0xFFFF || k == near[at]) continue;
            float d = edge2(&s->pt[k], &s->pt[k + 1], x, y);
            if (d < end[at]) end[at] = d, near[at] = k;
          }
        }
      }
  }
  for (int j = 0; j < ny; j++) {
    float y = y0 + (float)j * step, cross[64];
    int8_t way[64];
    int n = 0;
    for (int l = p->loop; l < p->loop + p->loops; l++) {
      const pt_t *q = s->pt + s->loop[l].first;
      for (int m = s->loop[l].n, i = 0, k = m - 1; i < m; k = i++) {
        if ((q[k].y <= y) == (q[i].y <= y) || n == 64) continue;
        float x = q[k].x + (y - q[k].y) * (q[i].x - q[k].x) / (q[i].y - q[k].y);
        int at = n++;
        for (; at && cross[at - 1] > x; at--) cross[at] = cross[at - 1], way[at] = way[at - 1];
        cross[at] = x, way[at] = q[k].y <= y ? 1 : -1;
      }
    }
    for (int i = 0, k = 0, w = 0; i < nx; i++) {
      while (k < n && cross[k] < x0 + (float)i * step) w += way[k++];
      float d = sqrtf(sd[j * nx + i]);
      sd[j * nx + i] = w ? d : -d;
    }
  }
}

// ---------------------------------------------------------------- the volume

typedef struct { float *sd, *field, *deep, *share; uint16_t *near; float *radius; uint8_t *seen; } work_t;
#define PROFILE 600

// Half the width of the part along lines across `axis`, when each crosses it once and about the middle: a turned object.
static bool profile_of(const shape_t *s, const part_t *p, bool rows, float *radius) {
  float lo = rows ? p->box.y0 : p->box.x0, hi = rows ? p->box.y1 : p->box.x1, span = 0, far = 0;
  int n = ceili((hi - lo) / .2f) + 1;
  if (n > PROFILE) n = PROFILE;
  for (int k = 0; k < n; k++) {
    float at = clampf(lo + (float)k * .2f, lo + .01f, hi - .01f), x[3];
    int hits = 0;
    for (int l = p->loop; l < p->loop + p->loops; l++) {
      const pt_t *q = s->pt + s->loop[l].first;
      for (int m = s->loop[l].n, i = 0, j = m - 1; i < m; j = i++) {
        float a = rows ? q[j].y : q[j].x, b = rows ? q[i].y : q[i].x, c = rows ? q[j].x : q[j].y, d = rows ? q[i].x : q[i].y;
        if ((a <= at) == (b <= at)) continue;
        if (hits == 2) return false;
        x[hits++] = c + (at - a) * (d - c) / (b - a);
      }
    }
    radius[k] = 0;
    if (!hits) continue;
    if (hits != 2) return false;
    float wide = absf(x[1] - x[0]);
    radius[k] = wide / 2, span = maxf(span, wide), far = maxf(far, absf((x[0] + x[1]) / 2 - p->axis));
  }
  for (int k = n; k < PROFILE; k++) radius[k] = 0;
  return span > 0 && far <= maxf(.8f, .04f * span);
}
static float radius_at(const part_t *p, const float *radius, float x, float y) {
  float t = p->kind == REVOLVE_X ? (x - p->box.x0) * 5 : (y - p->box.y0) * 5;
  if (t < 0 || t > PROFILE - 2) return 0;
  int k = (int)t;
  return mixf(radius[k], radius[k + 1], t - (float)k);
}

static float height_in(const part_t *p, const float *radius, float x, float y, float sd) {
  if (p->kind != INFLATE) {
    float r = radius_at(p, radius, x, y), t = p->kind == REVOLVE_X ? y - p->axis : x - p->axis;
    return sqrtf(maxf(0, r * r - t * t));
  }
  if (sd >= p->rxy) return p->depth / 2;
  float k = 1 - maxf(0, sd) / p->rxy;
  return p->depth / 2 - p->rz + sqrtf(maxf(0, 1 - k * k)) * p->rz;
}
static float height_at(const shape_t *s, const part_t *p, const float *radius, float x, float y) {
  if (!winding(s, p->loop, p->loops, x, y)) return 0;
  float d = 1e9f;
  for (int l = p->loop; l < p->loop + p->loops && p->kind == INFLATE; l++) {
    const pt_t *q = s->pt + s->loop[l].first;
    for (int m = s->loop[l].n, i = 0, j = m - 1; i < m; j = i++) d = minf(d, edge2(&q[j], &q[i], x, y));
  }
  return height_in(p, radius, x, y, sqrtf(d));
}

// ---------------------------------------------------------------- cutting it

typedef struct { const float *v; int nx, ny; float x0, y0, step, level; } field_t;

static float over(const field_t *f, int i, int j) { return f->v[j * f->nx + i] - f->level; }

// Leaves out the points that a straight line keeps within `loose` of. Returns how many stay.
static int simplify(pt_t *q, int n, float loose, uint8_t *keep) {
  if (n < 8) return n;
  uint16_t stack[64][2];
  int top = 0, far = 0, out = 0;
  float most = 0;
  memset(keep, 0, (size_t)n);
  for (int i = 1; i < n; i++) {
    float d = lengthf(q[i].x - q[0].x, q[i].y - q[0].y);
    if (d > most) most = d, far = i;
  }
  keep[0] = keep[far] = 1;
  stack[top][0] = 0, stack[top++][1] = (uint16_t)far, stack[top][0] = (uint16_t)far, stack[top++][1] = (uint16_t)n;
  while (top) {
    int a = stack[--top][0], b = stack[top][1], at = 0;
    most = loose * loose;
    for (int i = a + 1; i < b; i++) {
      float d = edge2(&q[a], &q[b % n], q[i].x, q[i].y);
      if (d > most) most = d, at = i;
    }
    if (!at || top > 61) continue;
    keep[at] = 1;
    stack[top][0] = (uint16_t)a, stack[top++][1] = (uint16_t)at, stack[top][0] = (uint16_t)at, stack[top++][1] = (uint16_t)b;
  }
  for (int i = 0; i < n; i++)
    if (keep[i]) q[out++] = q[i];
  return out;
}

// The outlines of where the field is over the level, what is inside always on the same hand. False when they do not fit.
static bool contour(shape_t *s, const field_t *f, uint8_t *seen, uint8_t *keep, slice_t *slice) {
  slice->loop = (uint16_t)s->loops, slice->loops = 0;
  memset(seen, 0, (size_t)(f->nx * f->ny));
  for (int j = 0; j < f->ny - 1; j++)
    for (int i = 0; i < f->nx - 1; i++) {
      if (seen[j * f->nx + i] || over(f, i, j) >= 0 || over(f, i + 1, j) < 0) continue;
      int ci = i, cj = j, in = 0, first = s->pts;  // into the cell under this side
      for (;;) {
        float a = over(f, ci, cj), b = over(f, ci + 1, cj), c = over(f, ci + 1, cj + 1), d = over(f, ci, cj + 1);
        const float ends[4][2] = {{a, b}, {b, c}, {d, c}, {a, d}};  // of its top, right, bottom and left
        float t = ends[in][0] / (ends[in][0] - ends[in][1]);
        float x = (float)ci + (in == 0 || in == 2 ? t : in == 1 ? 1 : 0), y = (float)cj + (in == 1 || in == 3 ? t : in == 2 ? 1 : 0);
        if (s->pts == SHAPE_POINTS) return false;
        s->pt[s->pts++] = (pt_t){f->x0 + x * f->step, f->y0 + y * f->step};
        if (in == 0) seen[cj * f->nx + ci] = 1;
        if (in == 2) seen[(cj + 1) * f->nx + ci] = 1;
        int out = -1, hits = 0;
        for (int e = 0; e < 4; e++)
          if (e != in && (ends[e][0] >= 0) != (ends[e][1] >= 0)) out = e, hits++;
        if (hits == 3) {  // two outlines in one cell: the middle says which corners are joined
          bool mid = a + b + c + d >= 0, corner = a >= 0;
          static const uint8_t TURN[2][4] = {{3, 2, 1, 0}, {1, 0, 3, 2}};  // around the corner a or c, around b or d
          out = TURN[mid == corner][in];
        }
        ci += out == 1 ? 1 : out == 3 ? -1 : 0, cj += out == 2 ? 1 : out == 0 ? -1 : 0;
        in = (out + 2) & 3;
        if (ci == i && cj == j && in == 0) break;
        if (ci < 0 || cj < 0 || ci >= f->nx - 1 || cj >= f->ny - 1) break;
      }
      int n = simplify(s->pt + first, s->pts - first, LOOSE, keep);
      if (n < 3 || s->loops == SHAPE_LOOPS) {
        s->pts = first;
        continue;
      }
      s->pts = first + n, s->loop[s->loops++] = (loop_t){(uint16_t)first, (uint16_t)n}, slice->loops++;
    }
  return true;
}

static bool cut_part(shape_t *s, part_t *p, work_t *w, float step, int nx, int ny, uint8_t *keep) {
  float x0 = p->box.x0 - 1, y0 = p->box.y0 - 1, half = p->depth / 2;
  float flat = p->kind == INFLATE ? half - p->rz : 0, round = half - flat;
  int steps = p->kind == INFLATE ? (int)(p->rz / .8f + .5f) : (int)(half / 1.1f + .5f);
  int least = p->kind == INFLATE ? 4 : 5, most = p->kind == INFLATE ? 14 : 18;
  steps = steps < least ? least : steps > most ? most : steps;
  field_t f = {w->sd, nx, ny, x0, y0, step, 0};
  if (p->kind != INFLATE)  // what every level of it takes from here
    for (int j = 0, at = 0; j < ny; j++)
      for (int i = 0; i < nx; i++, at++) {
        float x = x0 + (float)i * step, y = y0 + (float)j * step, r = radius_at(p, w->radius, x, y), t = p->kind == REVOLVE_X ? y - p->axis : x - p->axis;
        w->deep[at] = r * r - t * t, w->share[at] = .5f / maxf(r, .5f);
      }
  if (s->slices == SLICES) return false;
  s->slice[s->slices++] = (slice_t){p->loop, p->loops, 0, 0};
  for (int k = p->kind != INFLATE; k < steps; k++) {
    float level = flat + round * sinf((float)k / (float)steps * PI / 2), inset = 0;
    if (level < .02f) continue;
    if (p->kind == INFLATE) {
      float u = clampf((level - flat) / p->rz, 0, 1);
      f.level = inset = p->rxy * (1 - sqrtf(maxf(0, 1 - u * u)));
    } else {  // as deep as the level where the half width is that much: over twice the half width, about a distance
      float up = level * level;
      for (int k = 0; k < nx * ny; k++) w->field[k] = minf((w->deep[k] - up) * w->share[k], w->sd[k]);
      f.v = w->field;
    }
    if (s->slices == SLICES) return false;
    slice_t *c = &s->slice[s->slices];
    if (!contour(s, &f, w->seen, keep, c)) return false;
    if (!c->loops) continue;
    c->at = level, c->inset = inset, s->slices++;
  }
  return true;
}

// ---------------------------------------------------------------- the eyes

// Whether an eye, its happy arc too, keeps `margin` from the outline when it is moved by dx, dy.
static bool eyes_fit(const shape_t *s, int loops, const eyes_t *e, float scale, float dx, float dy, float margin) {
  float w = EYE_W * scale, h = EYE_H * scale;
  for (int side = -1; side < 2; side += 2) {
    float cx = e->x + (float)side * e->spacing / 2 + dx, cy = e->y + dy, hw = w / 2 + margin, tall = maxf(0, h / 2 - w / 2);
    for (int k = 0; k < 24; k++) {
      float a = (float)k * TAU / 24, up = sinf(a);
      if (!winding(s, 0, loops, cx + cosf(a) * hw, cy + up * hw + (up > .01f ? tall : up < -.01f ? -tall : 0))) return false;
    }
    float r = .3f * w + margin;
    for (int i = 0; i <= 4; i++) {
      float t = (float)i / 4, m = 1 - t, x = cx + .72f * w * (2 * t - 1), y = (m * m + t * t) * (cy + .1f * h) + 2 * m * t * (cy - .42f * h);
      for (int k = 0; k < 8; k++)
        if (!winding(s, 0, loops, x + cosf((float)k * TAU / 8) * r, y + sinf((float)k * TAU / 8) * r)) return false;
    }
  }
  return true;
}
static float reach(const shape_t *s, int loops, const eyes_t *e, float scale, float ux, float uy) {
  for (int k = 5; k; k--)
    if (eyes_fit(s, loops, e, scale, ux * (float)k * .2f * GAZE_X * scale, uy * (float)k * .2f * GAZE_Y * scale, EYE_CLEAR)) return (float)k * .2f;
  return 0;
}

// ---------------------------------------------------------------- all of it

// The line that every part is centered on and the same above and under, for a body wider than tall: a barbell.
static bool turned(const shape_t *s, const bool *hole, int loops, float *axis) {
  int outlines = 0, filled = 0, off = 0;
  float mid = (s->b.box.y0 + s->b.box.y1) / 2;
  if (s->b.box.x1 - s->b.box.x0 < 1.1f * (s->b.box.y1 - s->b.box.y0)) return false;
  for (int l = 0; l < loops; l++) {
    if (hole[l]) continue;
    box_t b = box_of(s, l, 1);
    outlines++;
    if (absf((b.y0 + b.y1) / 2 - mid) > 1.5f) return false;
  }
  if (outlines < 2) return false;
  for (float y = s->b.box.y0 + 1; y < mid; y += 2)
    for (float x = s->b.box.x0 + 1; x < s->b.box.x1; x += 2) {
      bool a = winding(s, 0, loops, x, y) != 0, b = winding(s, 0, loops, x, 2 * mid - y) != 0;
      filled += a || b, off += a != b;
    }
  *axis = mid;
  return filled && off * 50 < filled;
}

// How far the body goes from its middle along the hoop, in every lean it takes while it works.
static float ring_of(const shape_t *s, int loops) {
  static const float LEAN[] = {2.4f, 4.5f, 6.6f};
  float a = HOOP_ROLL(s->b.seed), ux = cosf(a), uy = sinf(a), far = 0;
  float cx = (s->b.box.x0 + s->b.box.x1) / 2, cy = (s->b.box.y0 + s->b.box.y1) / 2, by = s->b.box.y1;
  for (int k = 0; k < 3; k++) {
    float c = cosf(LEAN[k] * PI / 180), n = sinf(LEAN[k] * PI / 180);
    for (int l = 0; l < loops; l++)
      for (int i = 0, m = s->loop[l].n, j = m - 1; i < m; j = i++) {
        pt_t p = s->pt[s->loop[l].first + j], q = s->pt[s->loop[l].first + i];
        float px = 1.01f * (c * (p.x - cx) - n * (p.y - by)), py = by - cy + n * (p.x - cx) + c * (p.y - by);
        float qx = 1.01f * (c * (q.x - cx) - n * (q.y - by)), qy = by - cy + n * (q.x - cx) + c * (q.y - by);
        float d0 = px * uy - py * ux, d1 = qx * uy - qy * ux;
        if ((d0 < 0) == (d1 < 0)) continue;
        float t = d0 / (d0 - d1);
        far = maxf(far, absf(mixf(px, qx, t) * ux + mixf(py, qy, t) * uy));
      }
  }
  return far + 2;
}

shape_t *shape_make(void *keep, void *work, const char *id, const char *path, const eyes_t *eyes, const char **why) {
  shape_t *s = keep;
  memset(s, 0, sizeof *s);
  s->pt = (pt_t *)(s + 1), s->slice = (slice_t *)(s->pt + SHAPE_POINTS), s->loop = (loop_t *)(s->slice + SLICES);
  work_t w = {.sd = work};
  w.field = w.sd + SHAPE_GRID * SHAPE_GRID, w.deep = w.field + SHAPE_GRID * SHAPE_GRID, w.share = w.deep + SHAPE_GRID * SHAPE_GRID;
  w.radius = w.share + SHAPE_GRID * SHAPE_GRID, w.near = (uint16_t *)(w.radius + PROFILE);
  w.seen = (uint8_t *)w.near;
  pen_t pen = {.s = s, .c = path};
  if (!read_path(&pen)) {
    if (why) *why = pen.why;
    return NULL;
  }
  s->b.seed = seed_of(id);

  // Each outline with what is cut out of it, one after another and wound so that they add up.
  int read = s->loops;
  bool hole[SUBPATHS];
  pt_t probe[SUBPATHS];
  s->b.box = box_of(s, 0, read);
  for (int l = 0; l < read; l++) hole[l] = is_hole(s, l, read, &probe[l]);
  float line = 0;
  bool about = turned(s, hole, read, &line);
  int outlines = 0;
  for (int l = 0; l < read; l++) outlines += !hole[l];
  if (!outlines) return why ? *why = "it has no body" : 0, NULL;
  int at = read;
  for (int l = 0; l < read && s->parts < PARTS; l++) {
    if (hole[l]) continue;
    part_t *p = &s->part[s->parts++];
    p->loop = (uint16_t)at;
    for (int h = -1; h < read; h++) {
      int from = h < 0 ? l : h;
      if (h >= 0 && (!hole[h] || !winding(s, l, 1, probe[h].x, probe[h].y))) continue;
      if (s->pts + s->loop[from].n + 1 > SHAPE_POINTS) return why ? *why = "it has too many curves" : 0, NULL;
      memcpy(s->pt + s->pts, s->pt + s->loop[from].first, s->loop[from].n * sizeof(pt_t));
      s->loop[at] = (loop_t){(uint16_t)s->pts, s->loop[from].n}, s->pts += s->loop[from].n;
      turn_to(s, at, h >= 0);  // as `contour` leaves them: two slices the other way round would cancel out
      s->pt[s->pts++] = s->pt[s->loop[at].first], s->loop[at++].n++, p->loops++;
    }
    p->box = box_of(s, p->loop, 1);
  }
  s->loops = at;

  // The eyes, over the body as it is filled.
  s->b.eye_scale = eyes->scale;
  static const float MORE[] = {EYE_MOST, 1.38f, 1.3f, 1.22f, 1.15f, 1.08f};
  for (int i = 0; i < 6; i++)
    if (eyes_fit(s, read, eyes, eyes->scale * MORE[i], 0, 0, EYE_PAD)) {
      s->b.eye_scale = eyes->scale * MORE[i];
      break;
    }
  s->b.gaze_left = reach(s, read, eyes, s->b.eye_scale, -1, 0), s->b.gaze_right = reach(s, read, eyes, s->b.eye_scale, 1, 0);
  s->b.gaze_up = reach(s, read, eyes, s->b.eye_scale, 0, -1), s->b.gaze_down = reach(s, read, eyes, s->b.eye_scale, 0, 1);

  s->b.ring = ring_of(s, read);

  float best = -1;
  for (int i = 0; i < s->parts; i++) {
    part_t *p = &s->part[i];
    float wide = p->box.x1 - p->box.x0, high = p->box.y1 - p->box.y0;
    float step = clampf(maxf(wide, high) / (SHAPE_GRID - 6), .25f, 2);
    if (step < .45f) step = clampf(minf(wide, high) / 24, step, .45f);
    p->axis = about ? line : (p->box.x0 + p->box.x1) / 2;
    if (about ? profile_of(s, p, false, w.radius) : outlines > 1 && p->loops == 1 && profile_of(s, p, true, w.radius)) p->kind = about ? REVOLVE_X : REVOLVE_Y;
    int nx = ceili((wide + 2) / step) + 1, ny = ceili((high + 2) / step) + 1;
    shape_distances(s, p, p->box.x0 - 1, p->box.y0 - 1, step, nx, ny, w.sd, w.near);
    float r = 0;
    if (p->kind == INFLATE) {
      for (int k = 0; k < nx * ny; k++) r = maxf(r, w.sd[k]);
      p->thickness = 2 * r;
      p->depth = clampf(.8f * maxf(2 * r, minf(.4f * maxf(wide, high), 4.8f * r)), 3, DEEPEST);
      p->rxy = minf(r, p->depth / 2) * .9f, p->rz = p->depth / 2 * .85f;
    } else {
      for (int k = 0; k < PROFILE; k++) r = maxf(r, w.radius[k]);
      p->thickness = p->depth = 2 * r;
    }
    if (!cut_part(s, p, &w, step, nx, ny, w.seen + nx * ny)) return why ? *why = "it has too many curves" : 0, NULL;
    // The eyes sit on the part that is the highest under both of them.
    float a = height_at(s, p, w.radius, eyes->x - eyes->spacing / 2, eyes->y), b = height_at(s, p, w.radius, eyes->x + eyes->spacing / 2, eyes->y);
    if (i && !(a > 0 && b > 0 && minf(a, b) > best)) continue;
    if (a > 0 && b > 0) best = minf(a, b);
    for (int e = 0; e < 2; e++) {
      float x = eyes->x + (e ? .5f : -.5f) * eyes->spacing, y = eyes->y, d = .75f, top = 0;
      for (int u = -1; u < 2; u++)
        for (int v = -1; v < 2; v++)
          top = maxf(top, height_at(s, p, w.radius, x + (float)u * (EYE_W / 2 + GAZE_X) * s->b.eye_scale, y + (float)v * (EYE_H / 2 + GAZE_Y) * s->b.eye_scale));
      s->b.eye[e] = (seat_t){x, y, height_at(s, p, w.radius, x, y), (height_at(s, p, w.radius, x + d, y) - height_at(s, p, w.radius, x - d, y)) / (2 * d),
                           (height_at(s, p, w.radius, x, y + d) - height_at(s, p, w.radius, x, y - d)) / (2 * d), top};
    }
  }
  return s;
}

// ---------------------------------------------------------------- already made

shape_t *shape_read(void *keep, const void *file, size_t len, uint32_t of) {
  const flat_t *h = file;
  if (len < sizeof *h || h->magic != FLAT_MAGIC || h->of != of || h->slices > SLICES || h->loops > SHAPE_LOOPS || h->pts > SHAPE_POINTS) return NULL;
  if (len < sizeof *h + h->slices * sizeof(slice_t) + h->loops * sizeof(loop_t) + h->pts * 4u) return NULL;
  shape_t *s = keep;
  memset(s, 0, sizeof *s);
  s->b = h->body, s->slices = h->slices, s->loops = h->loops, s->pts = h->pts;
  s->slice = (slice_t *)(s + 1), s->loop = (loop_t *)(s->slice + h->slices), s->pt = (pt_t *)(s->loop + h->loops);
  memcpy(s->slice, h + 1, h->slices * sizeof(slice_t) + h->loops * sizeof(loop_t));
  const int16_t *q = (const int16_t *)((const char *)(h + 1) + h->slices * sizeof(slice_t) + h->loops * sizeof(loop_t));
  for (int i = 0; i < s->pts; i++) s->pt[i] = (pt_t){(float)q[i * 2] / FLAT_ONE, (float)q[i * 2 + 1] / FLAT_ONE};
  for (int i = 0; i < s->loops; i++)
    if (s->loop[i].first + s->loop[i].n > s->pts) return NULL;
  for (int i = 0; i < s->slices; i++)
    if (s->slice[i].loop + s->slice[i].loops > s->loops) return NULL;
  return s;
}
