// SPDX-License-Identifier: Apache-2.0
#include "face.h"

#include "num.h"

#define INK 0x151515
#define BLACK 0x121212
#define YAW -.3f    // how a body rests
#define PITCH .2f
#define EDGES 9000   // of a body made here
#define MARKS 200    // of anything else
#define ROWS_A_STEP 6

struct face_t {
  const lender_t *lend;
  look_t look;
  finish_t finish;  // as it is drawn now
  body_t body;
  int side;
  shape_t *shape;   // while it is needed: for a flat one, always
  void *px;         // the body: `art` in words; of a flat one, in bytes
  int16_t *ends;    // of its rows
  art_t art;
  float yaw, pitch; // how the picture of a flat one is turned
  float last[2];    // and how it was asked for the last time
  // The next picture of a flat one, turned a little more: it is drawn over a few frames.
  raster_t *turn;
  uint8_t *other;
  int16_t *others;
  float to[2];
  int slice, first, line, edges;  // where it is
  // What is left to do.
  enum { NOTHING, UNPACK, TRACE, BOUND, LIGHT } todo;
  uint32_t *next;   // the picture on its way
  int16_t *fresh;   // of its rows
  art_t coming;
  unpack_t unpack;
  void *work;
  uint32_t *sums;   // of a row of `next`
  int row;
  glass_t *glass;
  uint32_t tone[4][256];
};

// One of each for all the faces: they are drawn one at a time.
static struct { raster_t r; void *mem; int w, h, users; uint8_t *cover; } desk;

static uint32_t mixed(uint32_t a, uint32_t b, float k) {
  uint32_t o = 0;
  for (int s = 0; s < 24; s += 8) o |= (uint32_t)(mixf((float)(a >> s & 255), (float)(b >> s & 255), k) + .5f) << s;
  return o;
}
uint32_t shade_of(uint32_t rgb, float k) { return mixed(0, rgb, k); }

// ---------------------------------------------------------------- on the screen's points

static const uint8_t BAYER[4][4] = {{0, 4, 1, 5}, {6, 2, 7, 3}, {1, 5, 0, 4}, {7, 3, 6, 2}};  // eighths

static inline uint16_t to565(uint32_t c, int x, int y) {
  uint32_t d = BAYER[y & 3][x & 3], r = c >> 16 & 255, g = c >> 8 & 255, b = c & 255;
  return (uint16_t)((r - (r >> 5) + d) >> 3 << 11 | (g - (g >> 6) + (d >> 1)) >> 2 << 5 | (b - (b >> 5) + d) >> 3);
}
static inline uint32_t from565(uint16_t p) {
  uint32_t r = p >> 11, g = p >> 5 & 63, b = p & 31;
  return (r << 3 | r >> 2) << 16 | (g << 2 | g >> 4) << 8 | b << 3 | b >> 2;
}
// c: a color with its alpha, both times how much of the point it takes.
static inline void lay(uint16_t *p, uint32_t c, int x, int y) {
  uint32_t a = c >> 24;
  if (a < 252 && *p) {
    uint32_t u = from565(*p), k = 256 - a, rb = ((u & 0xFF00FF) * k >> 8 & 0xFF00FF) + (c & 0xFF00FF), g = ((u & 0xFF00) * k >> 8 & 0xFF00) + (c & 0xFF00);
    rb |= (rb >> 8 & 0x10001) * 255, g |= (g >> 16 & 1) * 0xFF00;
    c = (rb & 0xFF00FF) | (g & 0xFF00);
  }
  *p = to565(c, x, y);
}
static inline uint32_t times(uint32_t c, uint32_t k) {  // k: 0..256
  return ((c >> 8 & 0xFF00FF) * k & 0xFF00FF00) | ((c & 0xFF00FF) * k >> 8 & 0xFF00FF);
}

static bool desk_for(const lender_t *lend, int w, int h) {
  if (desk.mem && desk.w >= w && desk.h >= h) return true;
  if (desk.mem) lend->free(desk.mem);
  desk.mem = lend->alloc(RASTER_MEM(w, h, MARKS) + (size_t)w);
  if (!desk.mem) return false;
  raster_init(&desk.r, desk.mem, desk.w = w, desk.h = h, MARKS);
  desk.cover = (uint8_t *)desk.mem + RASTER_MEM(w, h, MARKS);
  return true;
}
static void start(const canvas_t *on) { desk.r.w = on->w, desk.r.h = on->h, raster_begin(&desk.r); }

static void fill(const canvas_t *on, uint32_t rgb) {
  uint32_t c = 0xFF000000 | rgb;
  uint16_t whole = (uint16_t)((((rgb >> 16 & 255) * 31 + 127) / 255) << 11 | (((rgb >> 8 & 255) * 63 + 127) / 255) << 5 | ((rgb & 255) * 31 + 127) / 255);
  for (int y = desk.r.y0; y < desk.r.y1; y++) {
    int x0, x1;
    raster_row(&desk.r, y, desk.cover, &x0, &x1);
    uint16_t *p = on->px + y * on->w;
    for (int x = x0; x < x1; x++) {
      uint32_t k = desk.cover[x];
      if (k > 252) p[x] = whole;
      else if (k) lay(&p[x], times(c, k + (k >> 7)), x, y);
    }
  }
}

static int round_rect(pt_t *q, float x, float y, float w, float h, float r) {  // 36 points
  if (r > w / 2) r = w / 2;
  if (r > h / 2) r = h / 2;
  for (int i = 0; i < 36; i++) {
    int corner = i / 9;
    float a = (float)(i - corner) * PI / 16;
    q[i] = (pt_t){(corner == 0 || corner == 3 ? x + w - r : x + r) + cosf(a) * r, (corner < 2 ? y + h - r : y + r) + sinf(a) * r};
  }
  return 36;
}

static mat_t inverse(mat_t m) {
  float k = 1 / (m.a * m.d - m.b * m.c);
  mat_t i = {m.d * k, -m.b * k, -m.c * k, m.a * k, 0, 0};
  i.e = -(i.a * m.e + i.c * m.f), i.f = -(i.b * m.e + i.d * m.f);
  return i;
}

// A picture, moved: `m` takes its units to the points of the canvas.
static void lay_art(const canvas_t *on, const art_t *a, mat_t m) {
  if (a->y1 <= a->y0) return;
  mat_t in = inverse(m);
  float k = 1 / a->unit;
  float ux[2] = {a->x0, a->x0 + (float)a->w * a->unit}, uy[2] = {a->y + (float)a->y0 * a->unit, a->y + (float)a->y1 * a->unit}, lo = 1e9f, hi = -1e9f;
  for (int i = 0; i < 4; i++) {
    float y = m.b * ux[i & 1] + m.d * uy[i >> 1] + m.f;
    lo = minf(lo, y), hi = maxf(hi, y);
  }
  int y0 = floori(lo), y1 = ceili(hi) + 1, w = a->w;
  float step[2] = {in.a * k, in.b * k}, most[2] = {(float)w - 1.01f, (float)a->y1 - 1.01f}, least[2] = {0, (float)a->y0};
  int32_t du = (int32_t)(step[0] * 65536), dv = (int32_t)(step[1] * 65536);
  uint32_t whole = 0xFF000000 | a->color;
  for (int y = y0 < 0 ? 0 : y0; y < y1 && y < on->h; y++) {
    float at[2] = {(in.a * .5f + in.c * ((float)y + .5f) + in.e - a->x0) * k - .5f, (in.b * .5f + in.d * ((float)y + .5f) + in.f - a->y) * k - .5f};
    // The stretch of the row where all four points it reads are in the picture; again without the empty ends of its rows.
    float from = 0, to = (float)on->w;
    for (int again = 0; again < 2; again++) {
      float l[2] = {least[0], least[1]}, h[2] = {most[0], most[1]};
      if (again) {
        if (!a->ends || from >= to) break;
        int v0 = floori(minf(at[1] + step[1] * from, at[1] + step[1] * to)), v1 = floori(maxf(at[1] + step[1] * from, at[1] + step[1] * to)) + 1;
        v0 = v0 < a->y0 ? a->y0 : v0, v1 = v1 >= a->y1 ? a->y1 - 1 : v1;
        int16_t e0 = (int16_t)w, e1 = 0;
        for (int v = v0; v <= v1; v++) {
          if (a->ends[v * 2] < e0) e0 = a->ends[v * 2];
          if (a->ends[v * 2 + 1] > e1) e1 = a->ends[v * 2 + 1];
        }
        l[0] = maxf(l[0], (float)e0 - 1), h[0] = minf(h[0], (float)e1);
      }
      for (int q = 0; q < 2; q++) {
        if (absf(step[q]) < 1e-6f) {
          if (at[q] < l[q] || at[q] > h[q]) to = 0;
          continue;
        }
        float s = (l[q] - at[q]) / step[q], e = (h[q] - at[q]) / step[q];
        from = maxf(from, minf(s, e)), to = minf(to, maxf(s, e));
      }
    }
    int x = ceili(from), x1 = floori(to) + 1;
    if (x1 > on->w) x1 = on->w;
    int32_t u = (int32_t)((at[0] + step[0] * (float)x) * 65536), v = (int32_t)((at[1] + step[1] * (float)x) * 65536);
    uint16_t *p = on->px + y * on->w;
    if (!a->px) {
      for (; x < x1; x++, u += du, v += dv) {
        const uint8_t *s = a->in + (v >> 16) * w + (u >> 16);
        uint32_t c00 = s[0], c01 = s[1], c10 = s[w], c11 = s[w + 1], c = c00;
        if (!(c00 | c01 | c10 | c11)) continue;
        if ((c00 & c01 & c10 & c11) != 255) {
          uint32_t fx = u >> 8 & 255, fy = v >> 8 & 255;
          c = (((256 - fx) * c00 + fx * c01) * (256 - fy) + ((256 - fx) * c10 + fx * c11) * fy) >> 16;
        }
        if (c >= 254) p[x] = to565(a->color, x, y);
        else lay(&p[x], times(whole, c + (c >> 7)), x, y);
      }
      continue;
    }
    // Between two rows a column at a time: the right one of a point is the left one of the next.
    uint32_t rb0 = 0, ag0 = 0, rb1 = 0, ag1 = 0;
    const uint8_t *dither = BAYER[y & 3];
    int column = -2;
    for (; x < x1; x++, u += du, v += dv) {
      int c = u >> 16;
      if (c != column) {
        const uint32_t *s = a->px + (v >> 16) * w + c;
        uint32_t fy = v >> 8 & 255, up = 256 - fy;
        if (c == column + 1) rb0 = rb1, ag0 = ag1;
        else rb0 = ((s[0] & 0xFF00FF) * up + (s[w] & 0xFF00FF) * fy) >> 8 & 0xFF00FF, ag0 = ((s[0] >> 8 & 0xFF00FF) * up + (s[w] >> 8 & 0xFF00FF) * fy) >> 8 & 0xFF00FF;
        rb1 = ((s[1] & 0xFF00FF) * up + (s[w + 1] & 0xFF00FF) * fy) >> 8 & 0xFF00FF, ag1 = ((s[1] >> 8 & 0xFF00FF) * up + (s[w + 1] >> 8 & 0xFF00FF) * fy) >> 8 & 0xFF00FF;
        column = c;
      }
      if (!(ag0 | ag1)) continue;
      uint32_t fx = u >> 8 & 255, left = 256 - fx;
      uint32_t rb = (rb0 * left + rb1 * fx) >> 8 & 0xFF00FF, ag = (ag0 * left + ag1 * fx) >> 8 & 0xFF00FF;
      if (ag < 252u << 16 && p[x]) {
        lay(&p[x], ag << 8 | rb, x, y);
        continue;
      }
      uint32_t d = dither[x & 3], g = ag & 255;
      rb = rb - (rb >> 5 & 0x70007) + d * 0x10001;
      p[x] = (uint16_t)((rb >> 19) << 11 | (g - (g >> 6) + (d >> 1)) >> 2 << 5 | (rb >> 3 & 31));
    }
  }
}

// ---------------------------------------------------------------- the body

static mat_t turned(const body_t *b, float yaw, float pitch, float z) {  // a slice of the body at the depth z
  float cy = cosf(yaw), sy = sinf(yaw), cp = cosf(pitch), sp = sinf(pitch), mx = (b->box.x0 + b->box.x1) / 2, my = (b->box.y0 + b->box.y1) / 2;
  return (mat_t){cy, sy * sp, 0, cp, mx - cy * mx + sy * z, my - cp * my - sy * sp * mx - cy * sp * z};
}

static void turn_to(face_t *f, float yaw, float pitch) {
  f->to[0] = yaw, f->to[1] = pitch, f->slice = f->first = 0, f->line = -1;
  raster_begin(f->turn);
}

// Some more of the flat body as it is seen from there: all the slices of its volume, in one color. True when it is done.
static bool turn_some(face_t *f, int points, int rows) {
  const shape_t *s = f->shape;
  int w = f->art.w, h = f->art.h, i = f->slice;
  if (f->line < 0) {
    float k = 1 / f->art.unit, moves = maxf(absf(sinf(f->to[0])), absf(sinf(f->to[1]))) * k;
    mat_t to = {k, 0, 0, k, -f->art.x0 * k, -f->art.y * k};
    for (; i < s->slices && points > 0; i++) {
      const slice_t *c = &s->slice[i];
      if (c->at == 0 || (i && c->at < s->slice[i - 1].at)) f->first = i;
      // A slice too near the one before it to be told from it is left out, the last of each part never.
      if (i > f->first && i < s->slices - 1 && s->slice[i + 1].at > c->at) {
        float by = (s->slice[i + 1].at - s->slice[f->first].at) * moves, in = absf(s->slice[i + 1].inset - s->slice[f->first].inset) * k;
        if (by < .7f && in < .7f) continue;
      }
      f->first = i;
      for (int way = c->at > 0 ? -1 : 1; way < 2; way += 2) {
        mat_t m = mat_mul(to, turned(&f->body, f->to[0], f->to[1], (float)way * c->at));
        for (int l = 0; l < c->loops; l++) {
          loop_t o = s->loop[c->loop + l];
          raster_add(f->turn, s->pt + o.first, o.n, m), points -= o.n;
        }
      }
    }
    f->slice = i;
    if (i < s->slices) return false;
    f->line = f->turn->y0, f->edges = f->turn->edges;
    memset(f->other, 0, (size_t)(w * h));
    if (rows < h) return false;
  }
  for (; f->line < f->turn->y1 && rows > 0; f->line++, rows--) {
    int x0, x1;
    raster_row(f->turn, f->line, desk.cover, &x0, &x1);
    if (x1 > x0) memcpy(f->other + f->line * w + x0, desk.cover + x0, (size_t)(x1 - x0));
    f->others[f->line * 2] = (int16_t)x0, f->others[f->line * 2 + 1] = (int16_t)x1;
  }
  if (f->line < f->turn->y1) return false;
  uint8_t *shown = f->px;
  int16_t *ends = f->ends;
  f->px = f->other, f->other = shown, f->ends = f->others, f->others = ends, f->edges = 0;
  int y0 = f->turn->y0 > 0 ? f->turn->y0 - 1 : 0, y1 = f->turn->y1 < h ? f->turn->y1 + 1 : h;
  if (y1 <= y0) y0 = y1 = 0;
  for (int y = y0; y < y1; y++)
    if (y < f->turn->y0 || y >= f->turn->y1) f->ends[y * 2] = (int16_t)w, f->ends[y * 2 + 1] = 0;
  f->art.in = f->px, f->art.ends = f->ends, f->art.y0 = y0, f->art.y1 = y1;
  f->yaw = f->to[0], f->pitch = f->to[1], f->slice = -1;
  return true;
}

// Keeps the picture of a flat one near how it is turned. It moves as a picture until it is off by half a point.
static void keep_up(face_t *f, float yaw, float pitch, float side) {
  float by = .5f / (15 * side / 100), dy = yaw - f->last[0], dp = pitch - f->last[1];
  f->last[0] = yaw, f->last[1] = pitch;
  if (f->yaw > 8) {  // the first one
    turn_to(f, yaw, pitch);
    while (!turn_some(f, 1 << 20, 1 << 20)) {}
    return;
  }
  if (f->slice < 0) {
    if (absf(yaw - f->yaw) <= by && absf(pitch - f->pitch) <= by) return;
    if (absf(dy) > .1f || absf(dp) > .1f) dy = dp = 0;
    turn_to(f, yaw + 2 * dy, pitch + 2 * dp);  // it will be there when this is done
  }
  turn_some(f, 700, f->edges ? 8 + 50000 / f->edges : 0);
}

static float grid(int side) { return 100 / (float)side; }
static void drop(face_t *f, void *p);
static bool rows_of(art_t *a, int16_t *ends, int y, int rows);

// ---------------------------------------------------------------- the glass made here

// The glass of an own shape takes over a second to make. Once made it stays, without the empty ends of its rows, also
// while the app is closed: who comes back is in glass at once, and it is not made again.
#define SHELF 6
#define SHELF_ROOM (320 * 1024)
static struct { uint32_t of, color, id, used; eyes_t eyes; int side; body_t body; art_t art; size_t size; uint32_t *data; } shelf[SHELF];
static uint32_t uses;

// The one made for this side, or the smallest of the bigger ones: a smaller picture is drawn from it.
static int on_shelf(const look_t *l, int side) {
  uint32_t id = seed_of(l->id ? l->id : "");
  int best = -1;
  for (int i = 0; i < SHELF && l->finish == GLASS && l->path; i++)
    if (shelf[i].data && shelf[i].side >= side && (best < 0 || shelf[i].side < shelf[best].side) && shelf[i].of == l->of && shelf[i].color == l->color &&
        shelf[i].id == id && !memcmp(&shelf[i].eyes, &l->eyes, sizeof l->eyes)) best = i;
  return best;
}
bool face_kept(const look_t *look, int side) { return on_shelf(look, side) >= 0; }

static size_t off_shelf(const lender_t *lend, int i) {
  size_t size = shelf[i].size;
  lend->free(shelf[i].data), shelf[i].data = NULL, shelf[i].size = 0;
  return size;
}
bool face_shed(const lender_t *lend) {
  int old = -1;
  for (int i = 0; i < SHELF; i++)
    if (shelf[i].data && (old < 0 || shelf[i].used < shelf[old].used)) old = i;
  return old >= 0 && off_shelf(lend, old);
}

static void to_shelf(const face_t *f) {
  const art_t *a = &f->art;
  size_t points = 0, size, total = 0;
  for (int y = a->y0; y < a->y1; y++)
    if (a->ends[y * 2 + 1] > a->ends[y * 2]) points += (size_t)(a->ends[y * 2 + 1] - a->ends[y * 2]);
  size = points * 4 + (size_t)a->h * 4;
  if (size > SHELF_ROOM || on_shelf(&f->look, f->side) >= 0) return;
  for (int i = 0; i < SHELF; i++) total += shelf[i].size;
  while (total + size > SHELF_ROOM && face_shed(f->lend)) {
    total = 0;
    for (int i = 0; i < SHELF; i++) total += shelf[i].size;
  }
  uint32_t *data = f->lend->alloc(size);
  if (!data) return;
  int at = 0;
  while (at < SHELF && shelf[at].data) at++;
  if (at == SHELF) {
    face_shed(f->lend);
    for (at = 0; shelf[at].data; at++) {}
  }
  memcpy(data, a->ends, (size_t)a->h * 4);
  uint32_t *to = data + a->h;
  for (int y = a->y0; y < a->y1; y++) {
    int x0 = a->ends[y * 2], n = a->ends[y * 2 + 1] - x0;
    if (n > 0) memcpy(to, a->px + y * a->w + x0, (size_t)n * 4), to += n;
  }
  shelf[at].of = f->look.of, shelf[at].color = f->look.color, shelf[at].id = seed_of(f->look.id ? f->look.id : ""), shelf[at].eyes = f->look.eyes;
  shelf[at].used = ++uses, shelf[at].side = f->side, shelf[at].body = f->body, shelf[at].art = *a, shelf[at].size = size, shelf[at].data = data;
}

// A row of the shelf, added to the points of a smaller row that it is under, by how much.
static void shrink_row(const uint32_t *from, int x0, int n, float scale, float high, float *sums) {
  for (int x = x0; x < x0 + n; x++, from++) {
    float left = (float)x * scale, right = left + scale;
    for (int o = (int)left; (float)o < right; o++) {
      float k = (minf(right, (float)(o + 1)) - maxf(left, (float)o)) * high, *s = sums + o * 4;
      for (int q = 0; q < 4; q++) s[q] += (float)(*from >> (8 * q) & 255) * k;
    }
  }
}

static bool from_shelf(face_t *f) {
  int i = on_shelf(&f->look, f->side);
  if (i < 0) return false;
  int h = f->side, w = f->side;  // of the box of 100 x 100
  uint32_t *px = f->lend->alloc((size_t)(w * h) * 4);
  int16_t *ends = f->lend->alloc((size_t)h * 4);
  float *sums = f->lend->alloc((size_t)(w + 2) * 16);
  if (!px || !ends || !sums || (i = on_shelf(&f->look, f->side)) < 0) {  // to find the memory it may have left
    drop(f, px), drop(f, ends), drop(f, sums);
    return false;
  }
  const art_t *a = &shelf[i].art;
  const int16_t *was = (const int16_t *)shelf[i].data;
  const uint32_t *from = shelf[i].data + a->h;
  float scale = (float)w / (float)a->w;
  memset(px, 0, (size_t)(w * h) * 4), memset(sums, 0, (size_t)(w + 2) * 16);
  int row = 0;
  for (int y = a->y0; y <= a->y1; y++) {
    int x0 = y < a->y1 ? was[y * 2] : 0, n = y < a->y1 ? was[y * 2 + 1] - x0 : 0;
    if (a->w == w) {
      if (n > 0) memcpy(px + y * w + x0, from, (size_t)n * 4), from += n;
      continue;
    }
    float top = (float)y * scale, bottom = top + scale;
    for (int o = (int)top; (float)o < bottom && o < h; o++) {
      if (o > row || y == a->y1) {  // the one before is whole
        uint32_t *to = px + row * w;
        for (int x = 0; x < w; x++)
          for (int q = 0; q < 4; q++) to[x] |= (uint32_t)(minf(255, sums[x * 4 + q]) + .5f) << (8 * q);
        memset(sums, 0, (size_t)(w + 2) * 16), row = o;
      }
      if (n > 0) shrink_row(from, x0, n, scale, minf(bottom, (float)(o + 1)) - maxf(top, (float)o), sums);
    }
    if (n > 0) from += n;
  }
  drop(f, sums);
  f->px = px, f->body = shelf[i].body, f->art = (art_t){.px = px, .color = a->color, .w = w, .h = h, .x0 = a->x0, .y = a->y, .unit = grid(w)};
  rows_of(&f->art, ends, 0, h), f->ends = ends, shelf[i].used = ++uses;
  return true;
}

// The drawing of who has this outline, in one of the collections of the package: by its outline and not by its name,
// for another definition may have the name of one of Tucano's.
static const void *drawing_of(const lender_t *lend, const char *collection, uint32_t of, size_t *len) {
  size_t all = 0;
  const pack_t *p = lend->asset(collection, &all);
  if (!p || all < sizeof *p || p->magic != PACK_MAGIC || p->count > (all - sizeof *p) / sizeof *p->one) return NULL;
  for (uint32_t i = 0; i < p->count; i++)
    if (p->one[i].of == of && p->one[i].at <= all && p->one[i].len <= all - p->one[i].at) return *len = p->one[i].len, (const char *)p + p->one[i].at;
  return NULL;
}

static void colors_of(face_t *f, const packed_t *p) {
  float c[3] = {(float)(f->look.color >> 16 & 255) / 255, (float)(f->look.color >> 8 & 255) / 255, (float)(f->look.color & 255) / 255};
  if (f->look.finish == PLUSH) {  // Tucano's dye: the gray in the middle is the color, darker between the hairs, lighter on their tips
    for (int q = 0; q < 3; q++) {
      float deep = pow_of(c[q], 1.5f) * .5f, pale = (1 - c[q]) * .4f + (c[q] > .35f ? .06f : 0);
      for (int i = 0; i < 256; i++) {
        float g = minf(1, (float)i * p->step[1] / 255);
        float v = g < .5f ? deep + (c[q] - deep) * pow_of(2 * g, .85f) : c[q] + pale * pow_of(2 * g - 1, 1.15f) * .75f;
        f->tone[q][i] = (uint32_t)(clampf(v, 0, 1) * 255 + .5f);
      }
    }
    return;
  }
  static const float CLEAR[3] = {.88f, .94f, .97f};
  float hi = maxf(c[0], maxf(c[1], c[2])), lo = minf(c[0], minf(c[1], c[2])), sat = hi > .001f ? minf(1, (hi - lo) / hi * 1.08f) : 0;
  for (int q = 0; q < 3; q++) {  // what each step of each layer gives to each channel, in 1/64
    float t = mixf(CLEAR[q], hi > .05f ? c[q] / hi : CLEAR[q], sat), by[3] = {1, t, t * t};
    for (int l = 0; l < 3; l++) f->tone[q][l * 2] = (uint32_t)(int32_t)(p->lo[l + 1] * by[l] * 65536), f->tone[q][l * 2 + 1] = (uint32_t)(int32_t)(p->step[l + 1] * by[l] * 65536);
  }
}

static inline uint32_t color_at(const face_t *f, int x) {
  const unpack_t *u = &f->unpack;
  uint32_t a = u->row[0][x];
  if (!a) return 0;
  if (f->look.finish == PLUSH) {
    int g = u->row[1][x];
    return times(0xFF000000 | f->tone[0][g] << 16 | f->tone[1][g] << 8 | f->tone[2][g], a + (a >> 7));
  }
  uint32_t c = a << 24;
  for (int q = 0; q < 3; q++) {
    int32_t v = 32768;
    for (int l = 0; l < 3; l++) v += (int32_t)f->tone[q][l * 2] + (int32_t)f->tone[q][l * 2 + 1] * u->row[l + 1][x];
    v >>= 16;
    c |= (uint32_t)(v < 0 ? 0 : v > 255 ? 255 : v) << (16 - q * 8);
  }
  return c;
}

// Reads some rows and adds each point to those of ours that it is under, by how much.
static bool unpack_some(face_t *f) {
  const packed_t *p = f->unpack.head;
  int w = f->coming.w;
  uint32_t scale = (uint32_t)((float)w / (float)p->size * 65536);
  for (int n = 0; n < ROWS_A_STEP; n++) {
    int y = f->unpack.y;
    if (!unpack_row(&f->unpack)) return false;
    if (w == p->size) {
      uint32_t *o = f->next + y * w;
      for (int x = 0; x < w; x++) o[x] = color_at(f, x + 1);
      continue;
    }
    // Rows and columns end where the scale says: weights in 1/256 of one of our points.
    uint32_t top = (uint32_t)y * scale, bottom = top + scale;
    for (uint32_t oy = top >> 16; oy < (uint32_t)w && oy << 16 < bottom; oy++) {
      uint32_t from = oy << 16 > top ? oy << 16 : top, to = (oy + 1) << 16 < bottom ? (oy + 1) << 16 : bottom;
      float high = (float)(to - from) / 65536;
      if ((int)oy > f->row) {  // the one before is whole
        uint32_t *o = f->next + f->row * w;
        float *s = (float *)f->sums;
        for (int x = 0; x < w; x++, s += 4) o[x] = s[3] < .5f ? 0 : (uint32_t)(s[3] + .5f) << 24 | (uint32_t)(s[0] + .5f) << 16 | (uint32_t)(s[1] + .5f) << 8 | (uint32_t)(s[2] + .5f);
        memset(f->sums, 0, (size_t)w * 16), f->row = (int)oy;
      }
      float *s = (float *)f->sums;
      for (int x = 0; x < p->size; x++) {
        uint32_t c = color_at(f, x + 1);
        if (!c) continue;
        uint32_t left = (uint32_t)x * scale, right = left + scale;
        for (uint32_t ox = left >> 16; ox < (uint32_t)w && ox << 16 < right; ox++) {
          uint32_t a = ox << 16 > left ? ox << 16 : left, b = (ox + 1) << 16 < right ? (ox + 1) << 16 : right;
          float k = (float)(b - a) / 65536 * high;
          s[ox * 4] += (float)(c >> 16 & 255) * k, s[ox * 4 + 1] += (float)(c >> 8 & 255) * k, s[ox * 4 + 2] += (float)(c & 255) * k, s[ox * 4 + 3] += (float)(c >> 24) * k;
        }
      }
    }
  }
  return true;
}

// The first and the last row with something, and of each the same: from the row `y` on, some of them. True at the end.
static bool rows_of(art_t *a, int16_t *ends, int y, int rows) {
  if (!y) a->y0 = a->h, a->y1 = 0;
  int end = y + rows < a->h ? y + rows : a->h;
  for (; y < end; y++) {
    const uint32_t *p = a->px + y * a->w;
    int x0 = 0, x1 = a->w;
    while (x0 < x1 && !p[x0]) x0++;
    while (x1 > x0 && !p[x1 - 1]) x1--;
    ends[y * 2] = (int16_t)(x1 > x0 ? x0 : a->w), ends[y * 2 + 1] = (int16_t)(x1 > x0 ? x1 : 0);
    if (x1 == x0) continue;
    if (y < a->y0) a->y0 = y;
    a->y1 = y + 1;
  }
  if (end < a->h) return false;
  a->ends = ends;
  if (a->y0 > a->y1) a->y0 = a->y1 = 0;
  if (a->y0) a->y0--;
  if (a->y1 < a->h) a->y1++;
  return true;
}

// On a screen that is off where it is black, black eyes in clear glass would not be seen: it has a light of its color
// behind it, as when Tucano shows it on a light page.
static void light_glass(face_t *f, int from, int to) {
  const art_t *a = &f->coming;
  for (int y = from; y < to; y++) {
    float k = .42f + .30f * (float)(y - a->y0) / (float)(a->y1 - a->y0);
    uint32_t back = 0xFF000000 | mixed(shade_of(f->look.color, k), 0xFFFFFF, .10f);
    for (uint32_t *p = f->next + y * a->w + a->ends[y * 2], *end = f->next + y * a->w + a->ends[y * 2 + 1]; p < end; p++) {
      uint32_t c = *p, in = c >> 24;
      if (!in) continue;
      uint32_t whole = in * 5 > 224 ? 224 : in * 5;  // its edge is as thin as the glass's
      uint32_t under = times(times(back, whole), 256 - in);
      uint32_t rb = (c & 0xFF00FF) + (under & 0xFF00FF), ag = (c >> 8 & 0xFF00FF) + (under >> 8 & 0xFF00FF);
      rb |= (rb >> 8 & 0x10001) * 255, ag |= (ag >> 8 & 0x10001) * 255;
      *p = (ag & 0xFF00FF) << 8 | (rb & 0xFF00FF);
    }
  }
}

static void drop(face_t *f, void *p) {
  if (p) f->lend->free(p);
}

static bool make_shape(face_t *f, size_t extra) {
  f->shape = f->lend->alloc(SHAPE_KEEP);
  void *work = f->shape ? f->lend->alloc(SHAPE_WORK > extra ? SHAPE_WORK : extra) : NULL;
  bool ok = work && f->look.path && shape_make(f->shape, work, f->look.id, f->look.path, &f->look.eyes, NULL);
  if (ok) f->body = f->shape->b;
  if (ok && extra) f->work = work;
  else drop(f, work);
  if (!ok) drop(f, f->shape), f->shape = NULL;
  return ok;
}

// Begins the glass of an own shape; false when there is no memory for it.
static bool light_own(face_t *f, int n) {
  int side = f->side;
  if (f->look.finish == GLASS && f->work && (f->fresh = f->lend->alloc((size_t)side * 4)) && (f->next = f->lend->alloc((size_t)(side * side) * 4)) && (f->glass = f->lend->alloc(sizeof(glass_t)))) {
    f->coming = (art_t){.w = side, .h = side, .unit = grid(side), .px = f->next};
    glass_begin(f->glass, f->work, n, f->shape, f->look.color, (dot_t *)f->next, NULL, side, YAW, PITCH);
    f->todo = TRACE;
    return true;
  }
  drop(f, f->work), drop(f, f->fresh), drop(f, f->next), f->work = NULL, f->fresh = NULL, f->next = NULL;
  return false;
}

face_t *face_open(const lender_t *lend, const look_t *look, int side) {
  face_t *f = lend->alloc(sizeof *f);
  if (!f) return NULL;
  *f = (face_t){.lend = lend, .look = *look, .finish = look->finish, .side = side};
  f->body.seed = seed_of(look->id ? look->id : "tuca") ^ look->color;
  desk.users++;
  int room = side + side * 2 / 3 + 8;
  if (!desk_for(lend, room, room)) return face_close(f), NULL;
  if (look->finish == PLAIN || look->finish == TUCA) return f;
  size_t len = 0;
  const packed_t *p = look->finish == FLAT ? NULL : drawing_of(lend, look->finish == GLASS ? "glass.pack" : "fur.pack", look->of, &len);
  if (p && len > sizeof *p && p->magic == PACKED_MAGIC) {
    f->body = p->body;
    f->coming = (art_t){.w = (int)((float)p->size * p->unit / grid(side) + .5f), .x0 = p->x0, .y = p->y0};
    f->coming.h = f->coming.w, f->coming.unit = (float)p->size * p->unit / (float)f->coming.w;
    f->next = lend->alloc((size_t)(f->coming.w * f->coming.h) * 4), f->work = lend->alloc(UNPACK_MEM(p->size)), f->sums = lend->alloc((size_t)f->coming.w * 16);
    if (!f->next || !f->work || !f->sums || !unpack_open(&f->unpack, p, len, f->work)) return face_close(f), NULL;
    if (!(f->fresh = lend->alloc((size_t)f->coming.h * 4))) return face_close(f), NULL;
    f->coming.px = f->next, colors_of(f, p), f->todo = UNPACK;
    return f;
  }
  // Not one of Tucano's: its volume is worked out here, and its light too when there is memory for it.
  if (from_shelf(f)) return f;
  if (look->finish == PLUSH) f->look.finish = f->finish = FLAT;
  int n = side < 90 ? 48 : 72;
  const flat_t *flat = f->finish == FLAT ? drawing_of(lend, "flat.pack", look->of, &len) : NULL;
  if (flat && len > sizeof *flat && flat->magic == FLAT_MAGIC && (f->shape = lend->alloc(SHAPE_KEPT(flat)))) {
    if (shape_read(f->shape, flat, len, look->of)) f->body = f->shape->b;
    else drop(f, f->shape), f->shape = NULL;
  }
  if (!f->shape && !make_shape(f, look->finish == GLASS ? GLASS_MEM(n) : 0) && !make_shape(f, 0)) return face_close(f), NULL;
  f->finish = FLAT, f->yaw = 9, f->slice = -1;
  if (look->unseen && look->finish == GLASS) {  // no flat one meanwhile: 200 KB less, and its time
    if (light_own(f, n)) return f;
    return face_close(f), NULL;
  }
  int w = ceili(112 / grid(side));
  f->art = (art_t){.color = look->color, .w = w, .h = w, .x0 = -6, .y = -6, .unit = grid(side)};
  f->px = lend->alloc((size_t)(w * w)), f->other = lend->alloc((size_t)(w * w));
  f->ends = lend->alloc((size_t)w * 4), f->others = lend->alloc((size_t)w * 4);
  if (!f->px || !f->other || !f->ends || !f->others) return face_close(f), NULL;
  int edges = EDGES;
  if (flat && f->shape->pts * 2 < EDGES) edges = f->shape->pts * 2 + 8;  // each one in front and at the back
  f->turn = lend->alloc(sizeof(raster_t) + RASTER_MEM(f->art.w, f->art.h, (size_t)edges));
  if (!f->turn) return face_close(f), NULL;
  raster_init(f->turn, f->turn + 1, f->art.w, f->art.h, edges);
  light_own(f, n);
  return f;
}

static void tidy(face_t *f) {  // what the work took
  drop(f, f->work), drop(f, f->sums), drop(f, f->glass);
  f->work = NULL, f->sums = NULL, f->glass = NULL, f->todo = NOTHING;
}

void face_close(face_t *f) {
  if (!f) return;
  const lender_t *lend = f->lend;
  tidy(f), drop(f, f->next), drop(f, f->fresh), drop(f, f->px), drop(f, f->shape), drop(f, f->turn), drop(f, f->other), drop(f, f->ends), drop(f, f->others), lend->free(f);
  if (!--desk.users && desk.mem) lend->free(desk.mem), desk.mem = NULL;
}

bool face_step(face_t *f) {
  if (f->turn && f->finish == FLAT && f->shape && f->yaw > 8) {  // the first picture of a flat one
    if (f->slice < 0) turn_to(f, YAW, PITCH);
    turn_some(f, 700, 24);
    return f->yaw > 8 || f->todo != NOTHING;
  }
  switch (f->todo) {
    case NOTHING: return false;
    case TRACE:
      if (glass_step(f->glass)) return true;
      f->row = 0, f->todo = BOUND;
      return true;
    case UNPACK: {
      if (unpack_some(f)) return true;
      float *s = (float *)f->sums;
      if (f->coming.w != f->unpack.head->size && f->row < f->coming.h)
        for (int x = 0; x < f->coming.w; x++, s += 4) f->next[f->row * f->coming.w + x] = s[3] < .5f ? 0 : (uint32_t)(s[3] + .5f) << 24 | (uint32_t)(s[0] + .5f) << 16 | (uint32_t)(s[1] + .5f) << 8 | (uint32_t)(s[2] + .5f);
      f->row = 0, f->todo = BOUND;
      return true;
    }
    case BOUND: {
      int w = f->coming.w, rows = f->coming.h - f->row < 24 ? f->coming.h - f->row : 24;
      if (f->glass)  // its bytes, in the order of the others
        for (uint32_t *p = f->next + f->row * w, *end = p + rows * w; p < end; p++) {
          dot_t d;
          memcpy(&d, p, 4);
          *p = (uint32_t)d.a << 24 | (uint32_t)d.r << 16 | (uint32_t)d.g << 8 | d.b;
        }
      bool all = rows_of(&f->coming, f->fresh, f->row, rows);
      f->row += rows;
      if (!all) return true;
      f->row = f->coming.y0, f->todo = LIGHT;
      return true;
    }
    case LIGHT: break;
  }
  if (f->look.finish == GLASS && f->row < f->coming.y1) {
    int to = f->row + 8 < f->coming.y1 ? f->row + 8 : f->coming.y1;
    light_glass(f, f->row, to), f->row = to;
    return true;
  }
  drop(f, f->shape), drop(f, f->turn), drop(f, f->other), drop(f, f->others), drop(f, f->ends), drop(f, f->px);
  f->shape = NULL, f->turn = NULL, f->other = NULL, f->others = NULL, f->ends = f->fresh, f->fresh = NULL;
  f->px = f->next, f->next = NULL, f->art = f->coming, f->finish = f->look.finish;
  bool own = f->glass;
  tidy(f);
  if (own) to_shelf(f);
  return false;
}

bool face_ready(const face_t *f) { return f->finish == PLAIN || f->finish == TUCA || (f->shape ? f->yaw < 8 : f->px != NULL); }
bool face_working(const face_t *f) { return f->todo != NOTHING; }
finish_t face_finish(const face_t *f) { return f->finish; }
uint32_t face_seed(const face_t *f) { return f->body.seed; }

// ---------------------------------------------------------------- the eyes

typedef struct { float w, h, open, shift, half, stroke, rise; bool arc; } mark_t;  // an open eye, or a happy one's arc
static mark_t mark_of(float w, float h, const pose_t *p) {
  mark_t m = {.w = w, .h = h};
  float arc = clampf(p->arc, 0, 1);
  m.open = maxf(h * maxf(.09f, (1 - p->blink) * (1 - p->squint * .4f)), w * .55f), m.shift = (h - m.open) * .18f;
  if (arc < .5f) {
    m.open = mixf(m.open, w * .7f, arc * 2), m.w = mixf(w, w * .7f, arc * 2);
  } else {
    float k = arc * 2 - 1;
    m.arc = true, m.half = .72f * w * k + .01f, m.stroke = w * mixf(.7f, .6f, k), m.rise = h * k;
  }
  return m;
}
static pt_t bow(const mark_t *m, float t) {  // along the arc, t 0..1
  float u = 1 - t;
  return (pt_t){m->half * (2 * t - 1), (u * u + t * t) * .1f * m->rise - 2 * u * t * .42f * m->rise};
}
static int outline_of(const mark_t *m, pt_t *q) {  // up to 36 points
  if (!m->arc) return round_rect(q, -m->w / 2, m->shift - m->open / 2, m->w, m->open, minf(m->w, m->open) / 2);
  int n = 0;
  float r = m->stroke / 2;
  for (int side = 0; side < 2; side++)
    for (int i = 0; i <= 10; i++) {
      float t = side ? 1 - (float)i / 10 : (float)i / 10;
      pt_t a = bow(m, t - .02f), b = bow(m, t + .02f), c = bow(m, t);
      float dx = b.x - a.x, dy = b.y - a.y, k = r / maxf(lengthf(dx, dy), 1e-4f) * (side ? -1 : 1);
      q[n++] = (pt_t){c.x + dy * k, c.y - dx * k};
      if (i < 10) continue;
      float from = atan2f(-dx * k, dy * k);  // round the end
      for (int e = 1; e < 7; e++) q[n++] = (pt_t){c.x + cosf(from + (float)e * PI / 7) * r, c.y + sinf(from + (float)e * PI / 7) * r};
    }
  return n;
}

// Where an eye is on the screen: on the face of the body, turned with it.
static mat_t seat_of(const face_t *f, mat_t root, int e, const pose_t *p, float rise) {
  const body_t *b = &f->body;
  const seat_t *s = &b->eye[e];
  float yaw = YAW + p->yaw, pitch = PITCH + p->pitch, cy = cosf(yaw), sy = sinf(yaw), cp = cosf(pitch), sp = sinf(pitch);
  float dx = p->gx * (p->gx > 0 ? b->gaze_right : b->gaze_left) * 1.5f * b->eye_scale, dy = p->gy * (p->gy > 0 ? b->gaze_down : b->gaze_up) * 1.1f * b->eye_scale;
  float x = s->x + dx - (b->box.x0 + b->box.x1) / 2, y = s->y + dy - (b->box.y0 + b->box.y1) / 2, z = s->z + dx * s->dzdx + dy * s->dzdy + rise;
  mat_t m = {cy + sy * s->dzdx, sy * sp - cy * sp * s->dzdx, sy * s->dzdy, cp - cy * sp * s->dzdy,
             (b->box.x0 + b->box.x1) / 2 + cy * x + sy * z, (b->box.y0 + b->box.y1) / 2 + cp * y + sy * sp * x - cy * sp * z};
  return mat_mul(root, m);
}

static void flat_eyes(const face_t *f, const canvas_t *on, mat_t root, const pose_t *p) {
  mark_t m = mark_of(EYE_W * f->body.eye_scale, EYE_H * f->body.eye_scale, p);
  pt_t q[36];
  int n = outline_of(&m, q);
  start(on);
  for (int e = 0; e < 2; e++) raster_add(&desk.r, q, n, seat_of(f, root, e, p, 0));
  fill(on, INK);
}

// Black beads let into the glass: a light in each, and a bright edge under them, as in the library's shader.
static void glass_eyes(const face_t *f, const canvas_t *on, mat_t root, const pose_t *p) {
  mark_t m = mark_of(EYE_W * f->body.eye_scale, EYE_H * f->body.eye_scale, p);
  float c[3] = {(float)(f->look.color >> 16 & 255) / 255, (float)(f->look.color >> 8 & 255) / 255, (float)(f->look.color & 255) / 255};
  float most = maxf(maxf(c[0], maxf(c[1], c[2])), .05f), a, b;
  if (m.arc) a = m.half + m.stroke / 2, b = (m.stroke + m.rise * .3f) / 2;
  else a = m.w / 2 * 1.02f, b = m.open / 2 * (.8f - .175f * clampf(m.open / m.w - 1, 0, 1)) * 1.02f;
  float mid = m.arc ? -.03f * m.rise : m.shift;
  float view[9];
  glass_view(view, YAW + p->yaw, PITCH + p->pitch);
  pt_t line[9];
  for (int i = 0; i < 9 && m.arc; i++) line[i] = bow(&m, (float)i / 8);
  for (int e = 0; e < 2; e++) {
    mat_t to = seat_of(f, root, e, p, .4f), in = inverse(to);
    float rx = (a + 1.2f) * (absf(to.a) + .05f) + (b + 1.2f) * absf(to.c), ry = (a + 1.2f) * absf(to.b) + (b + 1.2f) * absf(to.d);
    float cx = to.e + to.c * mid, cy = to.f + to.d * mid, soft = .6f * lengthf(in.a, in.b);
    int x0 = floori(cx - rx), x1 = ceili(cx + rx), y0 = floori(cy - ry), y1 = ceili(cy + ry);
    for (int y = y0 < 0 ? 0 : y0; y <= y1 && y < on->h; y++)
      for (int x = x0 < 0 ? 0 : x0; x <= x1 && x < on->w; x++) {
        float u = in.a * ((float)x + .5f) + in.c * ((float)y + .5f) + in.e, v = in.b * ((float)x + .5f) + in.d * ((float)y + .5f) + in.f - mid, d;
        if (m.arc) {
          float near = 1e9f;
          for (int i = 1; i < 9; i++) {
            float ex = line[i].x - line[i - 1].x, ey = line[i].y - line[i - 1].y, px = u - line[i - 1].x, py = v + mid - line[i - 1].y;
            float t = clampf((px * ex + py * ey) / maxf(ex * ex + ey * ey, 1e-6f), 0, 1);
            px -= t * ex, py -= t * ey, near = minf(near, px * px + py * py);
          }
          d = sqrtf(near) - m.stroke / 2;
        } else {
          float k0 = lengthf(u / a, v / b), k1 = lengthf(u / (a * a), v / (b * b));
          d = k1 > 1e-4f ? k0 * (k0 - 1) / k1 : -a;
        }
        if (d > .95f) continue;
        float lx = u / a, ly = v / b, edge = smoothstep(-.95f, -.04f, -d) * smoothstep(-.06f, .18f, d) * smoothstep(-.25f, .85f, ly * .8f + lx * .45f);
        uint16_t *o = &on->px[y * on->w + x];
        if (edge > .01f) {
          uint32_t was = from565(*o), now = 0;
          for (int q = 0; q < 3; q++) {
            float w = (float)(was >> (16 - 8 * q) & 255), l = 1.05f * edge * mixf(c[q] / most, 1, .55f);
            now |= (uint32_t)(w + (255 - w) * minf(1, pow_of(l / (1 + .48f * l), .4545f)) * .9f) << (16 - 8 * q);
          }
          *o = to565(now, x, y);
        }
        float black = 1 - smoothstep(-soft, soft, d);
        if (black < .01f) continue;
        float shine = glass_shine(view, clampf(lx * .9f, -.96f, .96f), clampf(ly * .9f, -.96f, .96f)), l = .0099f + 1.45f * shine;
        uint32_t g = (uint32_t)(255 * pow_of(minf(1, l / (1 + .4f * l)), .4545f)), k = (uint32_t)(black * 256);
        lay(o, times(0xFF000000 | g << 16 | g << 8 | g, k), x, y);
      }
  }
}

// Tucano's eyes for the plush (felt.ts, eyesOf): a picture of one, for each look at its place and size.
static void plush_eyes(const face_t *f, const canvas_t *on, mat_t root, const pose_t *p, float side) {
  size_t len;
  const uint32_t *file = f->lend->asset("plush.eye", &len);
  if (!file) return;
  const eyes_t *e = &f->look.eyes;
  float grow = side < 70 ? 1.24f : side < 100 ? 1.12f : 1, apart = maxf(e->spacing, 17) * 1.12f * grow, scale = e->scale / 1.12f * grow * .947f;
  for (int i = 0; i < 2; i++) {
    const eyelook_t *l = &p->eye[i];
    float x = 50 + (e->x - 50 + (i ? .5f : -.5f) * apart + l->x) * .947f + 1.2f + p->ex, y = 50 + (e->y - 50 + l->y) * .947f + p->ey;
    float w = l->w * scale * 1.3f, h = l->h * scale * 1.18f, c = cosf(l->tilt * PI / 180), s = sinf(l->tilt * PI / 180), shut = 1 - .88f * p->blink;
    // The three sizes of the picture are one after another: the one nearest to what it takes on the screen.
    int pw = 48, ph = 88, at = 0;
    while (pw > 12 && (float)pw * 50 > w * side) at += pw * ph, pw /= 2, ph /= 2;
    art_t a = {.px = file + at, .w = pw, .h = ph, .y0 = 0, .y1 = ph, .unit = 1};
    mat_t m = {c * w / (float)pw, s * w / (float)pw * shut, -s * h / (float)ph, c * h / (float)ph * shut, 0, 0};
    m.e = x - (m.a * (float)pw + m.c * (float)ph) / 2, m.f = y - (m.b * (float)pw + m.d * (float)ph) / 2;
    lay_art(on, &a, mat_mul(root, m));
  }
}

// ---------------------------------------------------------------- the ribbons of who works

// OKLCH, for steps of a color that look as far from one another whatever it is.
static float linear(float v) { return v <= .04045f ? v / 12.92f : pow_of((v + .055f) / 1.055f, 2.4f); }
static uint32_t oklch(float l, float c, float h) {
  float a = cosf(h * PI / 180), b = sinf(h * PI / 180), lo = 0, hi = c, rgb[3];
  for (int i = 0; i < 12; i++) {  // as vivid as the screen can show it
    float t = i ? (lo + hi) / 2 : hi, x = l + (.3963377774f * a + .2158037573f * b) * t, y = l - (.1055613458f * a + .0638541728f * b) * t, z = l - (.0894841775f * a + 1.291485548f * b) * t;
    x *= x * x, y *= y * y, z *= z * z;
    float q[3] = {4.0767416621f * x - 3.3077115913f * y + .2309699292f * z, -1.2684380046f * x + 2.6097574011f * y - .3413193965f * z, -.0041960863f * x - .7034186147f * y + 1.707614701f * z};
    bool fits = minf(q[0], minf(q[1], q[2])) > -.001f && maxf(q[0], maxf(q[1], q[2])) < 1.001f;
    if (fits) lo = t;
    else hi = t;
    if (fits || !i) memcpy(rgb, q, sizeof rgb);
    if (fits && !i) break;
  }
  uint32_t o = 0;
  for (int i = 0; i < 3; i++) {
    float v = clampf(rgb[i], 0, 1);
    o = o << 8 | (uint32_t)(255 * clampf(v <= .0031308f ? 12.92f * v : 1.055f * pow_of(v, 1 / 2.4f) - .055f, 0, 1) + .5f);
  }
  return o;
}
static float toward(float h, float to, float by) {
  float d = to - h + 540;
  while (d >= 360) d -= 360;
  d -= 180;
  return h + (d < 0 ? -minf(-d, by) : minf(d, by));
}

typedef struct { uint32_t key, seed, color[5][3]; } band_t;  // of each ribbon, at its tail, its middle and its head
static band_t band;
static void band_of(uint32_t rgb, uint32_t seed) {
  if (band.key == (rgb | 1u << 31) && band.seed == seed) return;
  float r = linear((float)(rgb >> 16 & 255) / 255), g = linear((float)(rgb >> 8 & 255) / 255), b = linear((float)(rgb & 255) / 255);
  float l = pow_of(.4122214708f * r + .5363325363f * g + .0514459929f * b, 1 / 3.f), m = pow_of(.2119034982f * r + .6806995451f * g + .1073969566f * b, 1 / 3.f),
        s = pow_of(.0883024619f * r + .2817188376f * g + .6299787005f * b, 1 / 3.f);
  float light = .2104542553f * l + .793617785f * m - .0040720468f * s, A = 1.9779984951f * l - 2.428592205f * m + .4505937099f * s, B = .0259040371f * l + .7827717662f * m - .808675766f * s;
  float chroma = lengthf(A, B), hue = atan2f(B, A) * 180 / PI, c = chroma < .04f ? .025f : maxf(chroma, .17f), from = clampf(light, .36f, .9f);
  if (chroma < .04f) hue = 130 + noise(seed, 500) * 310;  // a gray's: a hint of one of its own
  int step[5], n = 0;
  for (int k = 1; n < 5 && k < 10; k++)
    for (int w = 1; w > -2; w -= 2)
      if (n < 5 && from + (float)(w * k) * .09f >= .36f && from + (float)(w * k) * .09f <= .9f) step[n++] = w * k;
  while (n < 5) step[n] = n ? step[n - 1] : 1, n++;
  // The first three of them, and then two of the three of the library's second band: each lightest inside.
  int pick[6] = {step[0], step[1], step[2], step[2], step[0], step[3]};
  for (int o = 0; o < 6; o += 3)
    for (int i = o; i < o + 3; i++)
      for (int j = i + 1; j < o + 3; j++)
        if (pick[j] > pick[i]) n = pick[i], pick[i] = pick[j], pick[j] = n;
  for (int i = 0; i < 5; i++) {
    int w = pick[i] > 0 ? 1 : -1;
    float at = from + (float)pick[i] * .09f, h = toward(hue, w > 0 ? 100 : 280, 14 * (float)(pick[i] * w));
    for (int t = 0; t < 3; t++) band.color[i][t] = oklch(clampf(at + (float)w * .13f * (float)t / 2, .26f, .9f), c, toward(h, w > 0 ? 100 : 280, 25 * (float)t / 2));
  }
  band.key = rgb | 1u << 31, band.seed = seed;
}

// Three to five ribbons on one hoop round the body: those behind it, or those in front (effects.ts, ribbonPieces).
static void ribbons(const face_t *f, const canvas_t *on, mat_t box, const pose_t *p, bool front) {
  enum { CUTS = 24 };
  const body_t *b = &f->body;
  const float U = 80 / 228.541f;
  float out = clampf(p->ribbons, 0, 1), sweep = p->sweep, since = sweep / 6.3f;
  if (out <= .01f || sweep <= 0) return;
  band_of(f->look.color, b->seed);
  float mx = (b->box.x0 + b->box.x1) / 2, cy = b->box.y1 + p->sy * ((b->box.y0 - b->box.y1) / 2) + p->lift;
  float roll = HOOP_ROLL(b->seed), tilt = .386f + (noise(b->seed, 460) - .5f) * .08f, flat = sinf(tilt), depth = cosf(tilt), cr = cosf(roll), sr = sinf(roll);
  int lanes = (int)(3 + 2 * noise(b->seed, 47) + .5f);
  for (int l = 0; l < lanes; l++) {
#define N(m) noise(b->seed, 500 + l * 11 + (m))
    float at = (float)l * mixf(.055f, .105f, N(7)), life = since - at;
    if (life <= 0) continue;
    float before = sweep * at / since, r = b->ring + (float)l * 38 * U / (float)(lanes - 1) + 2.5f * N(2) * U * life;
    float travel = (sweep - before) * mixf(.74f, .94f, N(3)) + mixf(.5f, 1.1f, N(4)) * life, head = before + travel - .18f * N(5);
    float ret = 1 - clampf(out * 1.25f, 0, 1), length = minf(mixf(2.2f, 3.4f, N(6)), travel) * (1 - smooth01(ret));
    if (length <= .02f) continue;
    float size = lanes == 3 ? mixf(8, 10.5f, N(8)) : lanes == 4 ? mixf(6.6f, 8.6f, N(8)) : mixf(5.6f, 7.4f, N(8));
#undef N
    float full = size * 3.366f * U * (.72f + .28f * clampf(cosf(head) * depth, 0, 1)) * smooth01(life / .34f) * (1 - .72f * ret * ret), screen = 0;
    pt_t mid[CUTS + 1], norm[CUTS + 1];
    float half[CUTS + 1], bend[CUTS + 1];
    bool near[CUTS + 1];
    for (int j = 0; j <= CUTS; j++) {
      float u = (float)j / CUTS, a = head - length * (1 - u), sn = sinf(a), c = cosf(a), nx = sn * flat, ny = -c, k = 1 / maxf(lengthf(nx, ny), 1e-4f), y = -c * flat;
      mid[j] = (pt_t){mx + r * (sn * cr - y * sr), cy + r * (sn * sr + y * cr)};
      norm[j] = (pt_t){(nx * cr - ny * sr) * k, (nx * sr + ny * cr) * k};
      half[j] = .5f + .5f * u, near[j] = c > 0;
      float q = c * c + flat * flat * sn * sn;
      bend[j] = r * q * sqrtf(q) / flat;
      if (j) screen += lengthf(mid[j].x - mid[j - 1].x, mid[j].y - mid[j - 1].y);
    }
    full = minf(full, .34f * screen);
    for (int j = 0; j <= CUTS; j++) half[j] = minf(half[j] * full / 2, .9f * bend[j]);
    for (int from = 0, j = 1; j <= CUTS; j++) {
      if (j < CUTS && near[j] == near[from] && j - from < 4) continue;
      int first = from, to = j;
      from = j;
      // near[]: a cosine over 0 is the far side of the hoop when the top of it leans away; the library calls it the front.
      if (near[first] != front) continue;
      if (to < CUTS) to++;  // on under the next one, so that no seam shows
      pt_t q[2 * 8 + 16];
      int n = 0;
      for (int i = first; i <= to; i++) q[n++] = (pt_t){mid[i].x + norm[i].x * half[i], mid[i].y + norm[i].y * half[i]};
      for (int end = 0; end < 2; end++) {  // round at the head and at the tail
        int i = end ? 0 : CUTS;
        if (end ? first == 0 : to == CUTS) {
          pt_t o = mid[end ? 1 : CUTS - 1];
          float tx = end ? o.x - mid[i].x : mid[i].x - o.x, ty = end ? o.y - mid[i].y : mid[i].y - o.y, k = 1 / maxf(lengthf(tx, ty), 1e-4f);
          for (int c = 1; c < 7; c++) {
            float a = PI * (float)c / 7, e = end ? -cosf(a) : cosf(a), g = (end ? -sinf(a) : sinf(a)) * k;
            q[n++] = (pt_t){mid[i].x + (norm[i].x * e + tx * g) * half[i], mid[i].y + (norm[i].y * e + ty * g) * half[i]};
          }
        }
        for (int s = to; !end && s >= first; s--) q[n++] = (pt_t){mid[s].x - norm[s].x * half[s], mid[s].y - norm[s].y * half[s]};
      }
      float u = (float)(first + to) / 2 / CUTS * 2;
      start(on), raster_add(&desk.r, q, n, box);
      fill(on, u < 1 ? mixed(band.color[l][0], band.color[l][1], u) : mixed(band.color[l][1], band.color[l][2], u - 1));
    }
  }
}

// ---------------------------------------------------------------- Tucano's own two

static mat_t about(float x, float y, float turn, float sx, float sy) {
  float c = cosf(turn * PI / 180), s = sinf(turn * PI / 180);
  mat_t m = {c * sx, s * sx, -s * sy, c * sy, 0, 0};
  m.e = x - m.a * x - m.c * y, m.f = y - m.b * x - m.d * y;
  return m;
}

static void paint(const canvas_t *on, const pt_t *q, int n, mat_t m, uint32_t rgb) { start(on), raster_add(&desk.r, q, n, m), fill(on, rgb); }

static void plain(const face_t *f, const canvas_t *on, mat_t m, const pose_t *p, float side) {
  pt_t q[36];
  uint32_t c = f->look.color;
  paint(on, q, round_rect(q, 0, 0, 100, 100, 28), m, shade_of(c, .88f));
  float line = maxf(3 * 100 / maxf(side, 34), 3);  // three of Tucano's points at the bottom
  if (line > 6) line = 6;
  paint(on, q, round_rect(q, 0, 0, 100, 100 - line, 28), m, c);
  for (int e = 0; e < 2; e++) {
    float x = 50 + (e ? 17 : -17) + 2.2f * p->gx, y = 47 + 1.7f * p->gy, h = 21.6f * (1 - .85f * p->blink), arc = clampf(p->arc, 0, 1);
    h *= 1 - .6f * arc, y -= 4.3f * arc;
    // Happy: a low arch, round above and nearly straight under.
    int n = round_rect(q, x - 8, y - h / 2, 16, h, mixf(6.4f, minf(8, h / 2), arc));
    if (arc > 0)
      for (int i = 0; i < n; i++)
        if (q[i].y > y) q[i].y = mixf(q[i].y, y + h / 2 - (1 - absf(q[i].x - x) / 8) * h * .3f, arc);
    paint(on, q, n, m, 0xFFFFFF);
  }
}

static int circle(pt_t *q, float x, float y, float r) {
  for (int i = 0; i < 48; i++) q[i] = (pt_t){x + cosf((float)i * TAU / 48) * r, y + sinf((float)i * TAU / 48) * r};
  return 48;
}
static int curve(pt_t *q, pt_t a, pt_t b, pt_t c) {
  for (int i = 1; i <= 12; i++) {
    float t = (float)i / 12, u = 1 - t;
    q[i - 1] = (pt_t){u * u * a.x + 2 * u * t * b.x + t * t * c.x, u * u * a.y + 2 * u * t * b.y + t * t * c.y};
  }
  return 12;
}

static void tuca(const canvas_t *on, mat_t m, const pose_t *p) {
  pt_t q[64];
  paint(on, q, round_rect(q, 0, 0, 100, 100, 28), m, 0xF1ECE2);
  // Its black breast is a circle cut by the square: the points that go out of it stay on its edge.
  int n = 0;
  for (int i = 0; i < 64; i++) {
    float a = (float)i * TAU / 64, x = 27 + cosf(a) * 48, y = 73 + sinf(a) * 48, dx = x < 28 ? 28 - x : 0, dy = y > 72 ? y - 72 : 0, d = lengthf(dx, dy);
    if (dx > 0 && dy > 0 && d > 28) x = 28 - dx * 28 / d, y = 72 + dy * 28 / d;
    q[n++] = (pt_t){clampf(x, 0, 100), clampf(y, 0, 100)};
  }
  paint(on, q, n, m, BLACK);
  float shut = 1 - .92f * p->blink, happy = clampf(p->arc, 0, 1);
  mat_t eye = mat_mul(m, about(38, 47, 0, 1, minf(shut, 1 - .55f * happy)));
  paint(on, q, circle(q, 38, 47, 14), eye, 0xFFFFFF);
  if (shut > .3f) paint(on, q, circle(q, 43 + 2 * p->gx, 47 + 2 * p->gy, 5.5f), eye, BLACK);
  mat_t jaw = mat_mul(m, about(53, 57, 7 * p->jaw + 5 * maxf(0, p->jaw - .5f), 1, 1));
  q[0] = (pt_t){53, 57}, q[1] = (pt_t){95, 57}, n = 2 + curve(q + 2, (pt_t){95, 57}, (pt_t){86, 70}, (pt_t){53, 71});
  paint(on, q, n, jaw, 0xE5531F);
  q[0] = (pt_t){53, 24}, n = 1 + curve(q + 1, (pt_t){53, 24}, (pt_t){84, 25}, (pt_t){93, 44}), q[n++] = (pt_t){96, 57}, q[n++] = (pt_t){53, 57};
  paint(on, q, n, m, 0xFF8C24);
  n = 0;
  for (int i = 0; i <= 12; i++) {  // the tip: an arc of 9 x 12, whose middle is worked out from its two ends
    float a = PI + (float)i * 1.4289f / 12;
    q[n++] = (pt_t){92.07f + cosf(a) * 9, 57.f + sinf(a) * 12};
  }
  q[n - 1] = (pt_t){97, 47}, q[n++] = (pt_t){97, 57};
  paint(on, q, n, m, BLACK);
}

// ---------------------------------------------------------------- one frame

void face_draw(face_t *f, const canvas_t *on, float x, float y, float side, const pose_t *p) {
  if (on->w > desk.w || on->h > desk.h) {
    if (!desk_for(f->lend, on->w > desk.w ? on->w : desk.w, on->h > desk.h ? on->h : desk.h)) return;
  }
  float k = side / 100;
  mat_t box = {k, 0, 0, k, x, y};
  if (f->finish == PLAIN || f->finish == TUCA || f->finish == PLUSH) {
    mat_t m = mat_mul(box, about(50, 90, p->roll, p->sx, p->sy));
    m.f += p->lift * k;
    if (f->finish == PLAIN) plain(f, on, m, p, side);
    else if (f->finish == TUCA) tuca(on, m, p);
    else if (f->px) lay_art(on, &f->art, m), plush_eyes(f, on, m, p, side);
    return;
  }
  const body_t *b = &f->body;
  mat_t root = mat_mul(box, about((b->box.x0 + b->box.x1) / 2, b->box.y1, p->roll, p->sx, p->sy));
  root.f += p->lift * k;
  if (f->finish == FLAT && f->shape) keep_up(f, p->yaw + YAW, p->pitch + PITCH, side);
  if (!f->px) return;
  ribbons(f, on, box, p, false);
  lay_art(on, &f->art, root);
  if (f->finish == GLASS) glass_eyes(f, on, root, p);
  else flat_eyes(f, on, root, p);
  ribbons(f, on, box, p, true);
}
