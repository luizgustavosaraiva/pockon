// SPDX-License-Identifier: AGPL-3.0-only (see this folder's LICENSE and the repository's NOTICE)
#include "bot.h"

#include <math.h>
#include <string.h>

#include "bot_art.h"

#define COUNT(a) ((int)(sizeof(a) / sizeof *(a)))
#define PI 3.14159265f
#define MOST_W 480  // the widest shape
#define MOST_POINTS 48

typedef struct { int r, g, b; } rgb_t;
typedef struct { float x, y; } point_t;

// ---------------------------------------------------------------- numbers (the core lends only a few functions)

static float least(float a, float b) { return a < b ? a : b; }
static float most(float a, float b) { return a > b ? a : b; }
static float size_of(float v) { return v < 0 ? -v : v; }
static int down(float v) { int i = (int)v; return i > v ? i - 1 : i; }
static int up(float v) { return -down(-v); }
static int whole(float v) { return down(v + 0.5f); }
static float rest(float a, float b) { return a - b * down(a / b); }
static float held(float v, float a, float b) { return v < a ? a : v > b ? b : v; }

// ---------------------------------------------------------------- color

static rgb_t rgb(uint32_t v) { return (rgb_t){(int)(v >> 16 & 255), (int)(v >> 8 & 255), (int)(v & 255)}; }
static uint32_t hex_of(rgb_t c) { return (uint32_t)c.r << 16 | (uint32_t)c.g << 8 | (uint32_t)c.b; }
static uint16_t packed(rgb_t c) { return (uint16_t)((c.r >> 3) << 11 | (c.g >> 2) << 5 | c.b >> 3); }
static rgb_t mix(rgb_t a, rgb_t b, float k) {
  return (rgb_t){whole(a.r + (b.r - a.r) * k), whole(a.g + (b.g - a.g) * k), whole(a.b + (b.b - a.b) * k)};
}
static const rgb_t BLACK = {0, 0, 0}, WHITE = {255, 255, 255};

// The gamma curve of sRGB with what the core lends: x^2.4 is x^2 times x^0.4, close enough for a contrast.
static float linear(int v) {
  float x = v / 255.0f;
  if (x <= 0.03928f) return x / 12.92f;
  x = (x + 0.055f) / 1.055f;
  float root = sqrtf(x), fourth = sqrtf(root), eighth = sqrtf(fourth);
  return x * x * fourth * eighth * sqrtf(sqrtf(eighth)) / sqrtf(sqrtf(sqrtf(sqrtf(eighth))));  // ^(2 + .25 + .125 + ...)
}
static float light(rgb_t c) { return 0.2126f * linear(c.r) + 0.7152f * linear(c.g) + 0.0722f * linear(c.b); }

static int digit(char c) { return c >= '0' && c <= '9' ? c - '0' : (c | 32) >= 'a' && (c | 32) <= 'f' ? (c | 32) - 'a' + 10 : 0; }

static void ends(const bot_look_t *a, rgb_t *top, rgb_t *bottom) {
  if (a->top || a->bottom) {
    *top = rgb(a->top), *bottom = rgb(a->bottom);
    return;
  }
  if (a->color && a->color[0] == '#' && strlen(a->color) == 7) {
    uint32_t v = 0;
    for (int i = 1; i < 7; i++) v = v << 4 | (uint32_t)digit(a->color[i]);
    *bottom = rgb(v), *top = mix(*bottom, WHITE, 0.35f);  // the platform sends the two ends worked out: this is a fallback
    return;
  }
  const bot_color_t *c = &COLORS[0];
  for (int i = 0; i < COUNT(COLORS); i++)
    if (a->color && !strcmp(a->color, COLORS[i].name)) c = &COLORS[i];
  *top = rgb(c->top), *bottom = rgb(c->bottom);
}

void bot_tones(const bot_look_t *look, uint32_t *top, uint32_t *bottom, uint32_t *action) {
  rgb_t t, b;
  ends(look, &t, &b);
  *top = hex_of(t), *bottom = hex_of(b);
  rgb_t tone = b;
  for (float k = 0.05f; k <= 1 && 1.05f / (light(tone) + 0.05f) < 4.5f; k += 0.05f) tone = mix(b, BLACK, k);
  *action = hex_of(tone);
}

// ---------------------------------------------------------------- filling, with smooth edges

static void put(const bot_image_t *im, int x, int y, rgb_t c, int cover) {  // cover: 0..256
  if (x < 0 || y < 0 || x >= im->w || y >= im->h || cover <= 0) return;
  uint16_t *p = &im->px[y * im->w + x];
  if (cover < 256) {
    int r = (*p >> 11) << 3, g = (*p >> 5 & 63) << 2, b = (*p & 31) << 3;
    r |= r >> 5, g |= g >> 6, b |= b >> 5;
    c = (rgb_t){r + (c.r - r) * cover / 256, g + (c.g - g) * cover / 256, b + (c.b - b) * cover / 256};
  }
  *p = packed(c);
}

static void block(const bot_image_t *im, int x0, int y0, int x1, int y1, rgb_t c, int cover) {
  x0 = x0 < 0 ? 0 : x0, y0 = y0 < 0 ? 0 : y0, x1 = x1 > im->w ? im->w : x1, y1 = y1 > im->h ? im->h : y1;
  const uint16_t ink = packed(c);
  for (int y = y0; y < y1; y++)
    if (cover < 256)
      for (int x = x0; x < x1; x++) put(im, x, y, c, cover);
    else
      for (int x = x0; x < x1; x++) im->px[y * im->w + x] = ink;
}

// What fills a shape: one color, or the body's cells.
typedef struct {
  rgb_t color;
  const uint8_t *cells;  // the tone of each of the n x n cells
  const rgb_t *tones;
  int n;
  float side, x, y, kx, ky;  // from the picture's pixels to the body's own
  bool hollow;               // a line may cross it more than twice
} paint_t;

// The cell at `v` pixels of a body with `side` in `n` cells, whose edges fall on whole pixels.
static int cell_at(float v, float side, int n) {
  int c = (int)held(v * n / side, 0, n - 1);
  if (c + 1 < n && whole((c + 1) * side / n) <= v) c++;
  else if (c > 0 && whole(c * side / n) > v) c--;
  return c;
}

#define ROWS 4  // looks at each row of pixels this many times
#define PART (256 / ROWS)

// For each row of the picture, where a shape is whole: what it will cover needs no drawing under it.
typedef struct { int16_t from[MOST_W], to[MOST_W]; } hidden_t;

// Where the line `at` crosses a shape, from left to right. In one with no hollows only two of its sides matter, and the
// next line down meets the same ones or their neighbours: `edge` remembers them.
static int crossings(const point_t *p, int n, float at, bool hollow, int edge[2], float cross[12]) {
  int found = 0;
  if (!hollow && edge[0] >= 0) {
    for (int e = 0; e < 2; e++)
      for (int tries = 0; tries < n; tries++) {
        int i = edge[e], j = i ? i - 1 : n - 1;
        if ((p[i].y > at) != (p[j].y > at)) {
          cross[found++] = p[i].x + (at - p[i].y) / (p[j].y - p[i].y) * (p[j].x - p[i].x);
          break;
        }
        edge[e] = e ? i ? i - 1 : n - 1 : i + 1 < n ? i + 1 : 0;
      }
  } else {
    for (int i = 0, j = n - 1; i < n; j = i++) {
      if ((p[i].y > at) == (p[j].y > at) || found == 12) continue;
      if (p[i].y > at) edge[0] = i;  // it goes down as the numbers go up
      else edge[1] = i;
      float x = p[i].x + (at - p[i].y) / (p[j].y - p[i].y) * (p[j].x - p[i].x);
      int m = found++;
      for (; m > 0 && cross[m - 1] > x; m--) cross[m] = cross[m - 1];
      cross[m] = x;
    }
    if (found != 2) edge[0] = edge[1] = -1;
    return found;
  }
  if (found == 2 && cross[0] > cross[1]) {
    float x = cross[0];
    cross[0] = cross[1], cross[1] = x;
  }
  return found;
}

static void span(uint16_t *px, int count, uint16_t c) {
  for (; count > 0; count--) *px++ = c;
}

// `look`: only finds out what the shape hides. `under`: what will hide it.
static void fill_part(const bot_image_t *im, const point_t *p, int n, const paint_t *paint, hidden_t *look, const hidden_t *under) {
  float y0 = p[0].y, y1 = p[0].y, x0 = p[0].x, x1 = p[0].x;
  for (int i = 1; i < n; i++) y0 = least(y0, p[i].y), y1 = most(y1, p[i].y), x0 = least(x0, p[i].x), x1 = most(x1, p[i].x);
  int left = down(most(x0, 0)), right = up(least(x1, im->w)), wide = right - left;
  if (wide <= 0 || wide > MOST_W) return;
  int16_t line[MOST_W + 1];  // from `left` on, as the columns
  uint8_t columns[MOST_W];
  uint16_t inks[5] = {0}, ink = packed(paint->color);
  if (paint->cells && !look) {
    for (int x = left; x < right; x++) columns[x - left] = (uint8_t)cell_at((x + 0.5f - paint->x) / paint->kx, paint->side, paint->n);
    for (int i = 0; i < 5; i++) inks[i] = packed(paint->tones[i]);
  }
  int edge[2] = {-1, -1};
  for (int y = down(most(y0, 0)); y < up(y1) && y < im->h; y++) {
    float cross[ROWS][12];
    int found[ROWS], from = left, to = right;  // from..to: whole in every one of the looks
    for (int k = 0; k < ROWS; k++) {
      found[k] = crossings(p, n, y + (k + 0.5f) / ROWS, paint->hollow, edge, cross[k]);
      if (found[k] != 2) {
        to = from;
        continue;
      }
      from = up(most(cross[k][0], from)), to = down(least(cross[k][1], to));
    }
    if (from > right) from = right;
    if (to < from || to > right) to = from;
    if (look) {
      if (y < MOST_W) look->from[y] = (int16_t)from, look->to[y] = (int16_t)to;
      continue;
    }
    // Only the borders are measured, on the two sides of the whole part.
    memset(line, 0, sizeof *line * (size_t)(from - left));
    memset(line + (to - left), 0, sizeof *line * (size_t)(right - to));
    for (int k = 0; k < ROWS; k++)
      for (int i = 0; i + 1 < found[k]; i += 2) {
        float a = most(cross[k][i], left), b = least(cross[k][i + 1], right);
        if (b <= a) continue;
        int first = down(a), last = down(b);
        if (first == last) {
          if (first < from || first >= to) line[first - left] += (int16_t)((b - a) * PART);
          continue;
        }
        if (first < from || first >= to) line[first - left] += (int16_t)((first + 1 - a) * PART);
        for (int x = first + 1; x < last; x++) {
          if (x >= from && x < to) x = to;
          if (x < last) line[x - left] += PART;
        }
        if (last < right && (last < from || last >= to)) line[last - left] += (int16_t)((b - last) * PART);
      }
    const uint8_t *row = NULL;
    if (paint->cells) row = paint->cells + cell_at((y + 0.5f - paint->y) / paint->ky, paint->side, paint->n) * paint->n;
    int gone = right, back = right;  // what is under something else, not drawn
    if (under && y < MOST_W && under->from[y] < under->to[y]) gone = under->from[y], back = under->to[y];
    for (int x = left; x < right; x++) {
      if (x == from && to > from) {
        uint16_t *px = &im->px[y * im->w];
        if (row)
          for (; x < to; x++) px[x] = inks[row[columns[x - left]]];
        else if (gone >= to || back <= from) span(px + from, to - from, ink);
        else span(px + from, gone - from, ink), span(px + (back > from ? back : from), to - (back > from ? back : from), ink);
        x = to;
        if (x >= right) break;
      }
      if (line[x - left] && (x < gone || x >= back))
        put(im, x, y, row ? paint->tones[row[columns[x - left]]] : paint->color, line[x - left] > 252 ? 256 : line[x - left]);
    }
  }
}

static void fill(const bot_image_t *im, const point_t *p, int n, const paint_t *paint) { fill_part(im, p, n, paint, NULL, NULL); }

// A line through the points, with round ends.
static void stroke(const bot_image_t *im, const point_t *p, int n, float width, rgb_t c) {
  float r = width / 2, x0 = p[0].x, x1 = x0, y0 = p[0].y, y1 = y0;
  for (int i = 1; i < n; i++) x0 = least(x0, p[i].x), x1 = most(x1, p[i].x), y0 = least(y0, p[i].y), y1 = most(y1, p[i].y);
  for (int y = down(y0 - r - 1); y <= up(y1 + r + 1); y++)
    for (int x = down(x0 - r - 1); x <= up(x1 + r + 1); x++) {
      float near = 1e9f;
      for (int i = 0; i + 1 < n || i == 0; i++) {
        point_t a = p[i], b = p[n > 1 ? i + 1 : i];
        float dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy, px = x + 0.5f - a.x, py = y + 0.5f - a.y;
        float k = len > 0 ? held((px * dx + py * dy) / len, 0, 1) : 0;
        px -= k * dx, py -= k * dy;
        near = least(near, px * px + py * py);
      }
      float edge = r + 0.5f;
      if (near < edge * edge) put(im, x, y, c, (int)(held(edge - sqrtf(near), 0, 1) * 256));
    }
}

// ---------------------------------------------------------------- the body

// A picture the body is drawn in: its own space (0..s) moved and scaled.
typedef struct { float x, y, kx, ky; } space_t;
static point_t at(const space_t *m, float x, float y) { return (point_t){m->x + x * m->kx, m->y + y * m->ky}; }

static int outline(point_t *p, float x, float y, float w, float h, float round_x, float round_y, float cut_x, float cut_y) {
  const float cx[4] = {x + round_x, x + w - round_x, x + w - round_x, x + cut_x};
  const float cy[4] = {y + round_y, y + round_y, y + h - round_y, y + h - cut_y};
  int n = 0;
  for (int c = 0; c < 4; c++) {
    int steps = c == 3 ? 4 : 10;
    float rx = c == 3 ? cut_x : round_x, ry = c == 3 ? cut_y : round_y;
    for (int i = 0; i <= steps; i++, n++) {
      float a = PI + c * PI / 2 + PI / 2 * i / steps;
      p[n] = (point_t){cx[c] + cosf(a) * rx, cy[c] + sinf(a) * ry};
    }
  }
  return n;
}

static const uint8_t BAYER[16] = {0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5};

static uint8_t tone_at(int x, int y, int n, float tx, float ty) {
  float u = (x + 0.5f) / n, v = (y + 0.5f) / n;
  float k = held((0.92f - 0.75f * v - 0.12f * u - 0.16f * tx * (u - 0.5f) - 0.12f * ty * (v - 0.5f)) * 4, 0, 4);
  int low = (int)k;
  if (k - low > (BAYER[(x & 3) + (y & 3) * 4] + 0.5f) / 16) low++;
  return (uint8_t)(low > 4 ? 4 : low);
}

#define MOST_CELLS 26
static int cells_for(int px) { return px <= 20 ? 8 : px <= 28 ? 10 : px <= 40 ? 14 : px <= 64 ? 18 : px <= 160 ? 22 : MOST_CELLS; }

static float noise(float x, float y) {
  float s = sinf(x * 12.9898f + y * 78.233f) * 43758.5453f;
  return s - down(s);
}

static bool in_body(float u, float v) {
  float r = BODY_RADIUS, c = BODY_CUT, cx, cy, rr;
  if (u < r && v < r) cx = r, cy = r, rr = r;
  else if (u > 1 - r && v < r) cx = 1 - r, cy = r, rr = r;
  else if (u > 1 - r && v > 1 - r) cx = 1 - r, cy = 1 - r, rr = r;
  else if (u < c && v > 1 - c) cx = c, cy = 1 - c, rr = c;
  else return true;
  return (u - cx) * (u - cx) + (v - cy) * (v - cy) <= rr * rr;
}

// ---------------------------------------------------------------- the eyes

static int bow(point_t *p, const space_t *m, float cx, float cy, float rx, float ry, float from, float to) {
  const int steps = 16;
  for (int i = 0; i <= steps; i++) {
    float a = from + (to - from) * i / steps;
    p[i] = at(m, cx + cosf(a) * rx, cy + sinf(a) * ry);
  }
  return steps + 1;
}

static void eye(const bot_image_t *im, const space_t *m, int s, eye_kind_t kind, int side, float ex, float ey, float w, float h) {
  point_t p[MOST_POINTS];
  const paint_t white = {.color = WHITE, .hollow = kind == EYE_HEART || kind == EYE_STAR || kind == EYE_SLANT};
  float line = most(1.4f, s * 0.055f), k = (m->kx + m->ky) / 2, cx = ex + w / 2, cy = ey + h / 2;
  int n = 0;
  switch (kind) {
    case EYE_ARC: stroke(im, p, bow(p, m, cx, ey + h, most(0.5f, w / 2 - line / 2), h, PI, 2 * PI), line * k, WHITE); return;
    case EYE_CUP: stroke(im, p, bow(p, m, cx, ey, most(0.5f, w / 2 - line / 2), h, 0, PI), line * k, WHITE); return;
    case EYE_RING:
      stroke(im, p, bow(p, m, cx, cy, most(0.5f, w / 2 - line / 2), most(0.5f, h / 2 - line / 2), 0, 2 * PI), line * k, WHITE);
      return;
    case EYE_LID: fill(im, p, bow(p, m, cx, ey, w / 2, h, 0, PI), &white); return;
    case EYE_SPIRAL: {
      float r = least(w, h) / 2 - line / 2;
      for (n = 0; n <= 36; n++) {
        float a = n / 36.0f * 1.6f * PI * 2, rr = r * (0.18f + 0.82f * n / 36);
        p[n] = at(m, cx + cosf(a) * rr, cy + sinf(a) * rr);
      }
      stroke(im, p, n, line * 0.75f * k, WHITE);
      return;
    }
    case EYE_CROSS:
      for (int i = 0; i < 2; i++) {
        p[0] = at(m, i ? ex + w - line / 2 : ex + line / 2, ey + line / 2);
        p[1] = at(m, i ? ex + line / 2 : ex + w - line / 2, ey + h - line / 2);
        stroke(im, p, 2, line * k, WHITE);
      }
      return;
    case EYE_HEART: {
      const float b[2][4][2] = {
          {{cx, ey + h}, {ex - w * 0.1f, ey + h * 0.55f}, {ex, ey - h * 0.1f}, {cx, ey + h * 0.3f}},
          {{cx, ey + h * 0.3f}, {ex + w, ey - h * 0.1f}, {ex + w * 1.1f, ey + h * 0.55f}, {cx, ey + h}}};
      for (int half = 0; half < 2; half++)
        for (int i = 0; i < 14; i++, n++) {
          float t = i / 14.0f, u = 1 - t, f[4] = {u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t}, x = 0, y = 0;
          for (int j = 0; j < 4; j++) x += f[j] * b[half][j][0], y += f[j] * b[half][j][1];
          p[n] = at(m, x, y);
        }
      break;
    }
    case EYE_STAR:
      for (; n < 8; n++) {
        float a = n / 8.0f * PI * 2 - PI / 2, rr = least(w, h) / 2 * (n % 2 ? 0.32f : 1);
        p[n] = at(m, cx + cosf(a) * rr, cy + sinf(a) * rr);
      }
      break;
    case EYE_SLANT: {  // a pill with its top cut down toward the middle
      float inner = side ? ex : ex + w, outer = side ? ex + w : ex;
      p[n++] = at(m, outer, ey), p[n++] = at(m, inner, ey + h * 0.38f);
      for (int half = 0; half < 2; half++)
        for (int i = 0; i <= 6; i++) {
          float t = i / 6.0f, u = 1 - t, low = ey + h, high = ey + h - w / 2;
          float x0 = half ? cx : inner, x1 = half ? outer : inner, x2 = half ? outer : cx;
          p[n++] = at(m, u * u * x0 + 2 * u * t * x1 + t * t * x2, u * u * (half ? low : high) + 2 * u * t * low + t * t * (half ? high : low));
        }
      break;
    }
    default: {  // a pill, upright or lying
      float r = least(w, h) / 2;
      p[0] = at(m, h > w ? cx : ex + r, h > w ? ey + r : cy), p[1] = at(m, h > w ? cx : ex + w - r, h > w ? ey + h - r : cy);
      stroke(im, p, 2, 2 * r * (h > w ? m->kx : m->ky), WHITE);
      return;
    }
  }
  fill(im, p, n, &white);
}

static const bot_eyes_t *named(const bot_eyes_t *list, int count, const char *name) {
  for (int i = 0; name && i < count; i++)
    if (!strcmp(list[i].name, name)) return &list[i];
  return NULL;
}

static void eyes(const bot_image_t *im, const space_t *m, int s, const char *style, const bot_pose_t *o) {
  const bot_eyes_t *e = named(EXPRESSIONS, COUNT(EXPRESSIONS), o->asleep ? "closed" : o->expression);
  if (!e) e = named(EYES, COUNT(EYES), style);
  if (!e) e = &EYES[0];
  float grow = 1 + 0.1f * held(o->pulse, 0, 1);
  for (int side = 0; side < 2; side++) {
    eye_t one = o->writing ? EYE_WRITING : side ? e->right : e->left;
    bool blink = o->blink && (one.kind == EYE_PILL || one.kind == EYE_RING || one.kind == EYE_SLANT);
    float far = (side && o->turn_x > 0) || (!side && o->turn_x < 0) ? size_of(o->turn_x) : 0;
    float w = one.w * (1 - 0.12f * far) * grow, h = blink ? most(0.03f, one.h * 0.12f) : one.h * grow;
    float cx = EYE_X[side] + o->look_x + 0.025f * o->turn_x, cy = one.cy + o->look_y + 0.02f * o->turn_y;
    eye(im, m, s, blink ? EYE_PILL : one.kind, side, (cx - w / 2) * s, (cy - h / 2) * s, w * s, h * s);
  }
}

// ---------------------------------------------------------------- what it wears

static const bot_worn_t *worn_by(const bot_look_t *a) {
  for (int i = 0; a->accessory && i < COUNT(WORN); i++)
    if (!strcmp(WORN[i].name, a->accessory)) return &WORN[i];
  return NULL;
}

// The gadget's ground is pure black, darker than the platform's dark one: a black hat would vanish on it. The three made
// of near black take a lighter one, whole; the others keep the platform's ink.
static rgb_t ink(char ch, const bot_worn_t *w) {
  bool dark = !strcmp(w->name, "hat") || !strcmp(w->name, "cap") || !strcmp(w->name, "headphones");
  if (dark && (ch == 'K' || ch == 'G')) return rgb(0x4A4E57);
  if (dark && (ch == 'k')) return rgb(0x6B707B);
  for (int i = 0; i < COUNT(INKS); i++)
    if (INKS[i].letter == ch) return rgb(INKS[i].rgb);
  return BLACK;
}

static void wear(const bot_image_t *im, const space_t *m, int s, const bot_worn_t *w, float hx, float hy, const bot_pose_t *o) {
  float u = s / 16.0f;
  for (int j = 0; j < w->count; j++)
    for (int i = 0; w->rows[j][i]; i++) {
      char ch = w->rows[j][i];
      if (ch == ' ') continue;
      int gx = w->ox + i, gy = w->oy + j;
      for (int k = 0; k < COUNT(CHECKS); k++)
        if (CHECKS[k][0] == ch) {
          ch = CHECKS[k][1 + ((gx + gy) & 1)];
          break;
        }
      rgb_t c = ch != 'A' ? ink(ch, w) : rgb(o->active && (int)(o->t * 3) % 2 ? 0xFFD0C9 : 0xFF6B5E);
      point_t a = at(m, gx * u + hx, gy * u + hy), b = at(m, (gx + 1) * u + hx, (gy + 1) * u + hy);
      block(im, whole(a.x), whole(a.y), whole(b.x), whole(b.y), c, 256);
    }
}

static void zz(const bot_image_t *im, const space_t *m, int s, float hx, float hy, float t, rgb_t c) {
  static const char *const Z[] = {"###", "  #", " # ", "###"};
  static const float SPOT[2][2] = {{14.5f, -2.6f}, {17, -4.8f}};
  float u = s / 16.0f;
  for (int k = 0; k < (down(t / 0.8f) % 3 ? 2 : 1); k++)  // the high one comes and goes
    for (int j = 0; j < 4; j++)
      for (int i = 0; i < 3; i++) {
        if (Z[j][i] != '#') continue;
        point_t a = at(m, (SPOT[k][0] + i) * u + hx, (SPOT[k][1] + j) * u + hy), b = at(m, (SPOT[k][0] + i + 1) * u + hx, (SPOT[k][1] + j + 1) * u + hy);
        block(im, whole(a.x), whole(a.y), whole(b.x), whole(b.y), c, 256);
      }
}

void bot_reach(const bot_look_t *look, float *left, float *top, float *right, float *bottom) {
  *left = *top = *right = *bottom = 0;
  const bot_worn_t *w = worn_by(look);
  if (!w) return;
  int wide = 0;
  for (int i = 0; i < w->count; i++) wide = (int)strlen(w->rows[i]) > wide ? (int)strlen(w->rows[i]) : wide;
  *left = most(0, -w->ox / 16.0f), *top = most(0, -w->oy / 16.0f);
  *right = most(0, (w->ox + wide - 16) / 16.0f), *bottom = most(0, (w->oy + w->count - 16) / 16.0f);
}

// ---------------------------------------------------------------- the whole agent

void bot_draw(const bot_image_t *im, const bot_look_t *look, float x, float y, int s, const bot_pose_t *o) {
  static const bot_pose_t STILL;
  if (!o) o = &STILL;
  rgb_t top, bottom;
  ends(look, &top, &bottom);
  const rgb_t tones[5] = {mix(bottom, BLACK, 0.38f), bottom, mix(bottom, top, 0.5f), top, mix(top, WHITE, 0.5f)};
  const float tx = o->turn_x, ty = o->turn_y;
  const bool formed = o->formed <= 0 || o->formed >= 1;

  if (o->shadow) {  // on the floor, in dots of its own color, smaller while it is up
    float cx = x + s * 0.5f, cy = y + s * 1.05f, rx = s * (0.42f - 0.9f * o->lift), ry = s * 0.045f;
    int dot = s < 56 ? 1 : (s + 28) / 56;
    rgb_t c = mix(bottom, BLACK, 0.5f);
    for (int j = down((cy - ry) / dot); j <= up((cy + ry) / dot); j++)
      for (int i = down((cx - rx) / dot); i <= up((cx + rx) / dot); i++) {
        float dx = ((i + 0.5f) * dot - cx) / rx, dy = ((j + 0.5f) * dot - cy) / ry, d = dx * dx + dy * dy;
        if (d < 1 && (1 - d) * (1.15f - 5 * o->lift) > (BAYER[(i & 3) + (j & 3) * 4] + 0.5f) / 16)
          block(im, i * dot, j * dot, (i + 1) * dot, (j + 1) * dot, c, 256);
      }
  }
  y -= o->lift * s;

  // Turning, the agent is a block with depth: the front gets narrower and its side shows, in slices from the back.
  const float ax = tx * 0.62f, ay = ty * 0.42f, depth = s * 0.3f;
  const float fw = s * cosf(ax), fh = s * cosf(ay), back_x = -sinf(ax) * depth, back_y = -sinf(ay) * depth;
  const float sx = 1 + 0.035f * o->squash, sy = 1 - 0.045f * o->squash;  // breath, from the middle of the floor
  const float fx = (s - fw) / 2 - back_x / 2, fy = (s - fh) / 2 - back_y / 2;
  const space_t box = {x + s / 2.0f - sx * s / 2.0f, y + s - sy * s, sx, sy};
  const point_t corner = at(&box, fx, fy);
  const space_t face = {corner.x, corner.y, sx * fw / s, sy * fh / s};
  point_t p[MOST_POINTS], front[MOST_POINTS];
  const float w = s * face.kx, h = s * face.ky;
  const int points = formed ? outline(front, face.x, face.y, w, h, w * BODY_RADIUS, h * BODY_RADIUS, w * BODY_CUT, h * BODY_CUT) : 0;
  if (formed && (size_of(back_x) > 0.5f || size_of(back_y) > 0.5f)) {
    int slices = whole(sqrtf(back_x * back_x + back_y * back_y) / (s / 24.0f));
    if (slices < 2) slices = 2;
    hidden_t under;
    memset(&under, 0, sizeof under);
    fill_part(im, front, points, &(paint_t){0}, &under, NULL);
    for (int k = slices; k >= 1; k--) {
      float f = (float)k / slices;
      paint_t side = {.color = k == 1 ? tones[1] : k % 2 && slices > 3 ? tones[0] : mix(tones[0], tones[1], 0.35f)};
      point_t c = at(&box, fx + back_x * f, fy + back_y * f);
      int n = outline(p, c.x, c.y, fw * sx, fh * sy, fw * BODY_RADIUS * sx, fw * BODY_RADIUS * sy, fw * BODY_CUT * sx, fw * BODY_CUT * sy);
      fill_part(im, p, n, &side, NULL, &under);
    }
  }
  const int n = cells_for(s);
  if (formed) {
    uint8_t cells[MOST_CELLS * MOST_CELLS];
    for (int j = 0; j < n; j++)
      for (int i = 0; i < n; i++) cells[j * n + i] = tone_at(i, j, n, tx, ty);
    paint_t body = {.cells = cells, .tones = tones, .n = n, .side = s, .x = face.x, .y = face.y, .kx = face.kx, .ky = face.ky};
    fill(im, front, points, &body);
  } else {
    for (int j = 0; j < n; j++)
      for (int i = 0; i < n; i++) {
        float u = (i + 0.5f) / n, v = (j + 0.5f) / n;
        float show = o->formed * 1.15f - 0.55f * noise(i, j) - 0.45f * ((1 - v) * 0.6f + u * 0.4f);
        if (!in_body(u, v) || show <= 0) continue;
        point_t a = at(&face, (float)i * s / n, (float)j * s / n), b = at(&face, (i + 1.0f) * s / n, (j + 1.0f) * s / n);
        block(im, whole(a.x), whole(a.y), whole(b.x), whole(b.y), show < 0.08f ? rgb(0xEEF7FF) : tones[tone_at(i, j, n, tx, ty)], 256);
      }
    if (o->formed <= 0.92f) return;
  }
  eyes(im, &face, s, look->eyes, o);
  float hx = 0.02f * tx * s, hy = (0.015f * ty - 0.03f * o->squash) * s;
  const bot_worn_t *worn = worn_by(look);
  if (worn) wear(im, &face, s, worn, hx, hy, o);
  if (o->asleep) zz(im, &face, s, hx, hy, o->t, top);
}

// ---------------------------------------------------------------- its life

static float chance(float a, float b) {
  float v = sinf(a * 127.1f + b * 311.7f) * 43758.5453f;
  return v - down(v);
}
static float ease(float k) { return k < 0.5f ? 2 * k * k : 1 - (2 - 2 * k) * (2 - 2 * k) / 2; }

bot_pose_t bot_idle(float t, float seed, bool active) {
  static const char *const FACES[] = {"happy", "closed", "wink", "surprised"};
  float when = t / (active ? 1.2f : 2.6f) + seed * 3.1f;
  int i = down(when);
  float ax = (chance(i, seed) * 2 - 1) * 0.85f, ay = (chance(i + 0.5f, seed + 1) * 2 - 1) * 0.5f;
  float bx = (chance(i + 1, seed) * 2 - 1) * 0.85f, by = (chance(i + 1.5f, seed + 1) * 2 - 1) * 0.5f;
  float k = ease(least(1, (when - i) * 2.4f));
  bot_pose_t o = {.turn_x = ax + (bx - ax) * k, .turn_y = ay + (by - ay) * k, .active = active, .t = t, .shadow = true};
  o.blink = rest(t + seed * 1.7f, 3.9f) < 0.12f;
  o.squash = sinf(t * (active ? 4 : 2.1f) + seed) * (active ? 0.7f : 0.35f);
  o.lift = 0.02f + 0.018f * sinf(t * (active ? 3.2f : 1.5f) + seed * 2);
  float every = 6.5f, turn = t + seed * 5;
  if (!active && rest(turn, every) > every - 1.7f) o.expression = FACES[(int)(chance(down(turn / every), seed + 2) * 4) % 4];
  return o;
}

bot_pose_t bot_sleeping(float t) {
  return (bot_pose_t){.asleep = true, .turn_y = 0.15f, .squash = sinf(t * 1.1f) * 0.3f, .t = t, .shadow = true};
}

void bot_speak(bot_pose_t *o, float level) {
  float k = held((level - 0.02f) / 0.25f, 0, 1);
  if (k <= 0) return;
  float loud = sqrtf(k) * sqrtf(sqrtf(k)) / (0.1f * k + 0.9f) * 0.5f;  // k^0.7 within a hundredth or two
  o->squash = loud, o->pulse = loud * 2;
}

bool bot_gesture(bot_pose_t *o, const char *kind, float e) {
  bool nod = !strcmp(kind, "nod"), shake = !strcmp(kind, "shake");
  float d = e / (nod ? 0.7f : shake ? 0.9f : 1.4f), fade = 1 - d;
  if (d < 0 || d > 1) return false;
  if (nod) {
    float k = sinf(d * PI * 2) * fade;
    o->turn_y = held(o->turn_y + 0.45f * k, -1, 1), o->squash = held(o->squash + 0.3f * k, -1, 1);
  } else if (shake) {
    o->turn_x = held(o->turn_x + 0.5f * sinf(d * PI * 4) * fade, -1, 1);
  } else {
    o->turn_x = held(o->turn_x + 0.35f * sinf(d * PI * 6) * fade, -1, 1), o->turn_y = held(o->turn_y - 0.1f, -1, 1);
    if (d < 0.25f) o->lift += sinf(d * 4 * PI) * 0.05f;
    o->expression = "happy";
  }
  return true;
}

// ---------------------------------------------------------------- stickers

static const char *const HEART[] = {"0110110", "1111111", "1111111", "0111110", "0011100", "0001000", NULL};
static const char *const QUESTION[] = {"01110", "10001", "00010", "00100", "00000", "00100", NULL};
static const char *const BANG[] = {"1", "1", "1", "1", "0", "1", NULL};
static const char *const STAR[] = {"00100", "01110", "11111", "01110", "01010", NULL};
static const char *const CHECK[] = {"0000001", "0000011", "1000110", "1101100", "0111000", "0010000", NULL};
static const char *const HAND[] = {"0010100", "0010101", "1010101", "1010101", "1111111", "0111111", "0011110"};

static void prop(const bot_image_t *im, const char *const *rows, float x, float y, float cell, rgb_t c, float seen) {
  for (int j = 0; rows[j]; j++)
    for (int i = 0; rows[j][i]; i++)
      if (rows[j][i] == '1') {
        // From edge to edge, so that one that fades shows no lines between its cells.
        block(im, whole(x + i * cell), whole(y + j * cell), whole(x + (i + 1) * cell), whole(y + (j + 1) * cell), c, (int)(held(seen, 0, 1) * 256));
      }
}

bool bot_sticker(const bot_image_t *im, const bot_look_t *look, const char *mood, float t, int x, int y, int size) {
  static const char *const MOODS[] = {"celebrate", "love", "deal", "thinking", "wow", "dizzy", "wave"};
  enum { CELEBRATE, LOVE, DEAL, THINKING, WOW, DIZZY, WAVE, NONE } m = CELEBRATE;
  while (m < NONE && strcmp(mood, MOODS[m])) m++;
  if (m == NONE) return false;
  rgb_t c1, c2;
  ends(look, &c1, &c2);
  const float S = size, cell = S / 64;
  const int s = whole(S * 0.56f);
  float bounce = 0, ox = 0;
  int lean = m == WAVE && rest(t, 3.2f) < 1.6f ? whole(sinf(t * PI * 5)) : 0;
  bot_pose_t o = {.t = t, .shadow = true};
  switch (m) {
    case CELEBRATE: {
      float k = size_of(sinf(t * 5));
      bounce = k * S * 0.12f, o.expression = "star", o.squash = k < 0.15f ? 1.4f : -0.5f;
      break;
    }
    case LOVE: o.expression = "heart", o.turn_x = sinf(t * 2) * 0.5f, o.squash = sinf(t * 4) * 0.4f; break;
    case DEAL: o.expression = "happy", o.turn_y = sinf(t * 6) * 0.7f; break;
    case THINKING:
      o.look_x = 0.06f, o.look_y = -0.06f, o.turn_x = 0.6f + sinf(t) * 0.15f, o.turn_y = -0.5f, o.squash = sinf(t * 1.5f) * 0.3f;
      break;
    case WOW: o.expression = "surprised", o.squash = -1, ox = sinf(t * 38) * S * 0.012f, bounce = S * 0.03f; break;
    case DIZZY: o.expression = "dizzy", o.turn_x = cosf(t * 3) * 0.8f, o.turn_y = sinf(t * 3) * 0.4f; break;
    default: o.expression = "happy", o.turn_x = 0.2f + lean * 0.15f; break;
  }
  o.lift = bounce / s;
  bot_draw(im, look, (float)whole(x + (S - s) / 2 + ox), (float)whole(y + S - s - S * 0.06f), s, &o);
  switch (m) {
    case CELEBRATE:  // confetti going round
      for (int i = 0; i < 8; i++) {
        float a = i / 8.0f * PI * 2 + t, r = S * (0.3f + 0.12f * rest(t * 1.3f + i * 0.37f, 1));
        int side = up(cell * 2.4f), px = whole(x + S / 2 + cosf(a) * r), py = whole(y + S * 0.38f + sinf(a) * r * 0.6f);
        block(im, px, py, px + side, py + side, i % 2 ? c1 : c2, 256);
      }
      break;
    case LOVE:  // hearts rising and fading
      for (int i = 0; i < 3; i++) {
        float p = rest(t * 0.5f + i / 3.0f, 1);
        prop(im, HEART, x + S * (0.62f + i * 0.1f) + sinf(t * 3 + i) * cell * 3, y + S * 0.4f - p * S * 0.35f, cell * 1.6f, i % 2 ? c1 : c2, 1 - p);
      }
      break;
    case DEAL: prop(im, CHECK, x + S * 0.72f, y + S * 0.16f, cell * 2.2f, c1, 1); break;
    case THINKING: prop(im, QUESTION, x + S * 0.7f, y + S * 0.08f + sinf(t * 2) * cell * 2, cell * 2.4f, c1, 1); break;
    case WOW: prop(im, BANG, x + S * 0.8f, y + S * 0.12f, cell * 2.6f, c1, 1); break;
    case DIZZY:  // stars round its head
      for (int i = 0; i < 3; i++) {
        float a = t * 3 + i * 2.09f;
        prop(im, STAR, x + S / 2 + cosf(a) * S * 0.26f - cell * 4, y + S * 0.2f + sinf(a) * S * 0.06f, cell * 1.5f, i % 2 ? c1 : c2, 1);
      }
      break;
    default:  // its hand up, the fingers leaning more than the palm
      for (int j = 0; j < COUNT(HAND); j++) {
        const char *const row[] = {HAND[j], NULL};
        float hand = cell * 2;
        prop(im, row, x + S * 0.74f + lean * most(0, 3 - j) * hand * 0.5f, y + S * 0.22f + j * hand, hand, c1, 1);
      }
  }
  return true;
}
