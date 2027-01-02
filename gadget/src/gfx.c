#include "pockon/gfx.h"

#include <string.h>

#ifndef PK_HOT
#define PK_HOT  // on a board: code that runs for each dot and letter, in the internal RAM (bench/ui/main/CMakeLists.txt)
#endif

void pk_fb_init(pk_fb_t *fb, uint16_t *px, int w, int h) {
  fb->px = px, fb->w = w, fb->h = h, fb->step = 3;
  pk_fb_strip(fb, px, 0, h);
}

void pk_fb_strip(pk_fb_t *fb, uint16_t *px, int y0, int rows) {
  fb->px = px, fb->y0 = y0, fb->y1 = y0 + rows;
  pk_window(fb, 0, 0, 0, 0, fb->w, fb->h);
}

void pk_window(pk_fb_t *fb, int ox, int oy, int x, int y, int w, int h) {
  fb->ox = ox, fb->oy = oy;
  fb->wx0 = x < 0 ? 0 : x, fb->wy0 = y < fb->y0 ? fb->y0 : y;
  fb->wx1 = x + w > fb->w ? fb->w : x + w, fb->wy1 = y + h > fb->y1 ? fb->y1 : y + h;
  fb->scale = fb->fade = 256, fb->feather = 0;
  fb->fx0 = x, fb->fy0 = y, fb->fx1 = x + w, fb->fy1 = y + h;
  pk_unclip(fb);
}

void pk_depth(pk_fb_t *fb, int scale, int fade, int feather) {
  fb->scale = scale, fb->fade = fade < 0 ? 0 : fade > 256 ? 256 : fade, fb->feather = feather;
  fb->lx0 = fb->fx0 > 0 ? fb->fx0 + feather : 0, fb->lx1 = fb->fx1 < fb->w ? fb->fx1 - feather : fb->w;
  if (fb->fade == 0) fb->wx1 = fb->wx0;  // nothing to see: nothing to draw
  pk_unclip(fb);
}

// Where a point of the screen being drawn falls on the glass.
static inline int at_x(const pk_fb_t *fb, int x) {
  return fb->ox + (fb->scale == 256 ? x : fb->w / 2 + (((x - fb->w / 2) * fb->scale) >> 8));
}
static inline int at_y(const pk_fb_t *fb, int y) {
  return fb->oy + (fb->scale == 256 ? y : fb->h / 2 + (((y - fb->h / 2) * fb->scale) >> 8));
}
static inline bool plain(const pk_fb_t *fb) { return fb->fade == 256 && !fb->feather; }

// The light at `v`, 0..256, between two sides; a side on the glass's own edge is not softened.
static int soft(int v, int lo, int hi, int size, int feather) {
  int d = feather;
  if (lo > 0 && v - lo < d) d = v - lo;
  if (hi < size && hi - 1 - v < d) d = hi - 1 - v;
  return d >= feather ? 256 : d <= 0 ? 0 : d * 256 / feather;
}
static inline int light_y(const pk_fb_t *fb, int y) {
  return fb->feather ? fb->fade * soft(y, fb->fy0, fb->fy1, fb->h, fb->feather) >> 8 : fb->fade;
}
static inline int light_x(const pk_fb_t *fb, int x) {
  return fb->feather && (x < fb->lx0 || x >= fb->lx1) ? soft(x, fb->fx0, fb->fx1, fb->w, fb->feather) : 256;
}
static inline uint16_t dim(uint16_t c, int light) {
  if (light >= 256) return c;
  // Rounded, not cut: cutting takes more from red and blue (5 bits) than from green (6), and grays turn green.
  uint32_t l = (uint32_t)(light >> 3);
  uint32_t rb = (((c & 0xF81Fu) * l + 0x8010u) >> 5) & 0xF81Fu, g = (((c & 0x07E0u) * l + 0x0200u) >> 5) & 0x07E0u;
  return (uint16_t)(rb | g);
}

// A run of one color, two pixels at a time.
typedef uint32_t __attribute__((may_alias)) two_px_t;
static inline __attribute__((always_inline)) void run_px(uint16_t *p, int n, uint16_t color) {
  if (n <= 0) return;
  if ((uintptr_t)p & 2) *p++ = color, n--;
  uint32_t two = (uint32_t)color << 16 | color;
  two_px_t *q = (two_px_t *)(void *)p;
  for (; n >= 8; n -= 8, q += 4) q[0] = two, q[1] = two, q[2] = two, q[3] = two;
  for (; n >= 2; n -= 2) *q++ = two;
  if (n) *(uint16_t *)(void *)q = color;
}

static inline uint16_t *row_px(pk_fb_t *fb, int y) { return fb->px + (y - fb->y0) * fb->w; }

void pk_clip(pk_fb_t *fb, int x, int y, int w, int h) {
  int right = at_x(fb, x + w), bottom = at_y(fb, y + h);
  x = at_x(fb, x), y = at_y(fb, y), w = right - x, h = bottom - y;
  fb->cx0 = x < fb->wx0 ? fb->wx0 : x, fb->cy0 = y < fb->wy0 ? fb->wy0 : y;
  fb->cx1 = x + w > fb->wx1 ? fb->wx1 : x + w, fb->cy1 = y + h > fb->wy1 ? fb->wy1 : y + h;
}

void pk_unclip(pk_fb_t *fb) { fb->cx0 = fb->wx0, fb->cy0 = fb->wy0, fb->cx1 = fb->wx1, fb->cy1 = fb->wy1; }

void pk_fill(pk_fb_t *fb, uint16_t color) {
  for (int y = fb->wy0; y < fb->wy1; y++) {
    run_px(row_px(fb, y) + fb->wx0, fb->wx1 - fb->wx0, color);
  }
}

void pk_lens(pk_fb_t *fb, int x, int y, int scale, int fade) {
  int ox = at_x(fb, x) - fb->w / 2, oy = at_y(fb, y) - fb->h / 2;
  fb->ox = ox, fb->oy = oy, fb->scale = fb->scale * scale >> 8, fb->fade = fb->fade * fade >> 8;
}

void pk_sink(pk_fb_t *fb, int y, int h) {
  int y0 = at_y(fb, y), y1 = at_y(fb, y + h);
  for (int yy = y0 < fb->cy0 ? fb->cy0 : y0; yy < y1 && yy < fb->cy1; yy++) {
    uint16_t *p = row_px(fb, yy);
    int light = 256 - (yy - y0 + 1) * 256 / (y1 - y0);
    for (int x = fb->cx0; x < fb->cx1; x++)
      if (p[x]) p[x] = dim(p[x], light);
  }
}

PK_HOT void pk_rect(pk_fb_t *fb, int x, int y, int w, int h, uint16_t color) {
  int right = at_x(fb, x + w), bottom = at_y(fb, y + h);
  x = at_x(fb, x), y = at_y(fb, y), w = right - x, h = bottom - y;
  int x0 = x < fb->cx0 ? fb->cx0 : x, y0 = y < fb->cy0 ? fb->cy0 : y;
  int x1 = x + w > fb->cx1 ? fb->cx1 : x + w, y1 = y + h > fb->cy1 ? fb->cy1 : y + h;
  if (x0 >= x1) return;
  if (plain(fb)) {
    for (int yy = y0; yy < y1; yy++) run_px(row_px(fb, yy) + x0, x1 - x0, color);
    return;
  }
  for (int yy = y0; yy < y1; yy++) {
    uint16_t *p = row_px(fb, yy);
    uint16_t c = dim(color, light_y(fb, yy));
    if (!c) {
      memset(p + x0, 0, (size_t)(x1 > x0 ? x1 - x0 : 0) * 2);
      continue;
    }
    int xx = x0, end = x1 < fb->lx1 ? x1 : fb->lx1;
    for (; xx < x1 && xx < fb->lx0; xx++) p[xx] = dim(c, light_x(fb, xx));
    if (xx < end) run_px(p + xx, end - xx, c), xx = end;
    for (; xx < x1; xx++) p[xx] = dim(c, light_x(fb, xx));
  }
}

void pk_notched(pk_fb_t *fb, int x, int y, int w, int h, uint16_t color, int notch) {
  int s = fb->step;
  if (notch <= 0) {
    pk_rect(fb, x, y, w, h, color);
  } else if (notch >= 6) {  // two steps
    pk_rect(fb, x + 2 * s, y, w - 4 * s, h, color);
    pk_rect(fb, x + s, y + s, w - 2 * s, h - 2 * s, color);
    pk_rect(fb, x, y + 2 * s, w, h - 4 * s, color);
  } else {
    pk_rect(fb, x + s, y, w - 2 * s, h, color);
    pk_rect(fb, x, y + s, w, h - 2 * s, color);
  }
}

static const pk_art_t *find_art(const pk_art_t *set, int n, const char *name) {
  for (int i = 0; i < n; i++)
    if (!strcmp(set[i].name, name)) return &set[i];
  return NULL;
}

const pk_art_t *pk_icon(const char *name) { return find_art(pk_icons, pk_icon_count, name); }
const pk_art_t *pk_app(const char *name) { return find_art(pk_apps, pk_app_count, name); }

static uint16_t letter_color(char ch, uint16_t base) {
  switch (ch) {
    case 'd': return pk_palette[PK_DIM];
    case 's': return pk_palette[PK_SILVER];
    case 'y': return pk_palette[PK_YELLOW];
    case 'o': return pk_palette[PK_ORANGE];
    case 'r': return pk_palette[PK_RED];
    case 'k': return pk_palette[PK_LEAD];
    case 'g': return pk_palette[PK_GRAPHITE];
    default: return base;
  }
}

static PK_HOT void rows_at(pk_fb_t *fb, const char *const *rows, int n, int x, int y, int dot, uint16_t color) {
  if (at_y(fb, y) >= fb->cy1 || at_y(fb, y + n * dot) <= fb->cy0) return;
  for (int r = 0; r < n; r++) {
    if (at_y(fb, y + r * dot) >= fb->cy1) return;
    if (at_y(fb, y + (r + 1) * dot) <= fb->cy0) continue;
    const char *row = rows[r];
    for (int c = 0, to; row[c]; c = to) {  // the dots of one color side by side go as one
      for (to = c + 1; row[to] == row[c]; to++) {}
      if (row[c] != '.') pk_rect(fb, x + c * dot, y + r * dot, (to - c) * dot, dot, letter_color(row[c], color));
    }
  }
}

void pk_art(pk_fb_t *fb, const pk_art_t *art, int x, int y, int dot, uint16_t color) {
  if (art) rows_at(fb, art->rows, art->h, x, y, dot, color);
}

void pk_image(pk_fb_t *fb, int x, int y, int w, int h, const uint16_t *px) {
  int left = at_x(fb, x), top = at_y(fb, y), wide = at_x(fb, x + w) - left, high = at_y(fb, y + h) - top;
  int x0 = left < fb->cx0 ? fb->cx0 : left, x1 = left + wide > fb->cx1 ? fb->cx1 : left + wide;
  int y0 = top < fb->cy0 ? fb->cy0 : top, y1 = top + high > fb->cy1 ? fb->cy1 : top + high;
  if (x0 >= x1) return;
  for (int yy = y0; yy < y1; yy++) {
    uint16_t *p = row_px(fb, yy);
    const uint16_t *from = px + (size_t)((yy - top) * h / high) * (size_t)w;
    if (wide == w && plain(fb)) {
      memcpy(p + x0, from + (x0 - left), (size_t)(x1 - x0) * sizeof *p);
      continue;
    }
    int light = light_y(fb, yy);
    for (int xx = x0; xx < x1; xx++) p[xx] = dim(from[(xx - left) * w / wide], light * light_x(fb, xx) >> 8);
  }
}

uint32_t pk_utf8_next(const char **s) {
  const unsigned char *p = (const unsigned char *)*s;
  uint32_t cp;
  if (!p[0]) return 0;
  if (p[0] < 0x80) cp = p[0], *s += 1;
  else if ((p[0] & 0xE0) == 0xC0 && p[1]) cp = ((p[0] & 0x1F) << 6) | (p[1] & 0x3F), *s += 2;
  else if ((p[0] & 0xF0) == 0xE0 && p[1] && p[2])
    cp = ((p[0] & 0x0F) << 12) | ((p[1] & 0x3F) << 6) | (p[2] & 0x3F), *s += 3;
  else cp = '?', *s += 1;
  return cp;
}

// Pockon Pixel is capitals only: small letters take their capital.
static uint32_t to_upper(uint32_t cp) {
  if (cp >= 'a' && cp <= 'z') return cp - 32;
  if (cp >= 0xE0 && cp <= 0xFE && cp != 0xF7) return cp - 32;  // à..þ, without ÷
  if (cp == 0x153) return 0x152;  // œ
  return cp;
}

uint32_t pk_missing_glyph;  // see gfx.h

static const pk_pixglyph_t *pix_glyph(uint32_t cp) {
  cp = to_upper(cp);
  for (int i = 0; i < pk_pixfont_count; i++)
    if (pk_pixfont[i].cp == cp) return &pk_pixfont[i];
  pk_missing_glyph = cp;
  for (int i = 0; i < pk_pixfont_count; i++)
    if (pk_pixfont[i].cp == '?') return &pk_pixfont[i];
  return NULL;
}

int pk_ptext_width(const char *s, int dot) {
  int w = 0, n = 0;
  uint32_t cp;
  while ((cp = pk_utf8_next(&s))) {
    const pk_pixglyph_t *g = pix_glyph(cp);
    if (g) w += ((int)strlen(g->rows[0]) + 1) * dot, n++;
  }
  return n ? w - dot : 0;
}

int pk_ptext(pk_fb_t *fb, const char *s, int x, int y, int dot, uint16_t color, pk_anchor_t anchor) {
  int w = pk_ptext_width(s, dot);
  if (anchor == PK_CENTER) x -= w / 2;
  else if (anchor == PK_RIGHT) x -= w;
  uint32_t cp;
  while ((cp = pk_utf8_next(&s))) {
    const pk_pixglyph_t *g = pix_glyph(cp);
    if (!g) continue;
    rows_at(fb, g->rows, g->h, x, y + g->top * dot, dot, color);
    x += ((int)strlen(g->rows[0]) + 1) * dot;
  }
  return w;
}

#ifdef PK_COUNT
unsigned pk_letters;
#endif
static const pk_glyph_t *find_glyph(const pk_font_t *f, uint32_t cp) {
#ifdef PK_COUNT
  pk_letters++;
#endif
  // Sorted by code point, and the plain letters come one after the other: they are where they should be.
  uint32_t at = cp - f->glyphs[0].cp;
  if (at < (uint32_t)f->count && f->glyphs[at].cp == cp) return &f->glyphs[at];
  int lo = 0, hi = f->count - 1;
  while (lo <= hi) {
    int mid = (lo + hi) / 2;
    if (f->glyphs[mid].cp == cp) return &f->glyphs[mid];
    if (f->glyphs[mid].cp < cp) lo = mid + 1;
    else hi = mid - 1;
  }
  return NULL;
}

bool pk_has_glyph(const pk_font_t *f, uint32_t cp) { return find_glyph(f, cp) != NULL; }

static const pk_glyph_t *font_glyph(const pk_font_t *f, uint32_t cp) {
  const pk_glyph_t *g = find_glyph(f, cp);
  if (g || cp == '?') return g;
  pk_missing_glyph = cp;
  return find_glyph(f, '?');
}

int pk_text_width(const char *s, const pk_font_t *f) {
  int adv16 = 0;
  uint32_t cp;
  while ((cp = pk_utf8_next(&s))) {
    const pk_glyph_t *g = font_glyph(f, cp);
    if (g) adv16 += g->adv16;
  }
  return (adv16 + 8) / 16;
}

size_t pk_text_fits(const char *s, const pk_font_t *f, int width) {
  const char *at = s;
  int adv16 = 0;
  uint32_t cp;
  for (const char *next = s; (cp = pk_utf8_next(&next)) && cp != '\n'; at = next) {
    const pk_glyph_t *g = font_glyph(f, cp);
    if (g) adv16 += g->adv16;
    if ((adv16 + 8) / 16 > width) break;
  }
  return (size_t)(at - s);
}

bool pk_shows(const pk_fb_t *fb, int y, int h) { return at_y(fb, y) < fb->cy1 && at_y(fb, y + h) + 1 > fb->cy0; }

static inline uint16_t blend(uint16_t bg, uint16_t fg, int a15) {
  if (a15 >= 15) return fg;
  int r = ((bg >> 11) * (15 - a15) + (fg >> 11) * a15) / 15;
  int g = (((bg >> 5) & 63) * (15 - a15) + ((fg >> 5) & 63) * a15) / 15;
  int b = ((bg & 31) * (15 - a15) + (fg & 31) * a15) / 15;
  return (uint16_t)((r << 11) | (g << 5) | b);
}

PK_HOT int pk_text(pk_fb_t *fb, const char *s, int x, int y, const pk_font_t *f, uint16_t color, pk_anchor_t anchor) {
  int w = pk_text_width(s, f);
  if (anchor == PK_CENTER) x -= w / 2;
  else if (anchor == PK_RIGHT) x -= w;
  if (at_y(fb, y - 2 * f->size) >= fb->cy1 || at_y(fb, y + f->size) <= fb->cy0) return w;  // nothing of it here
  int pen16 = x * 16;
  uint16_t on_black[16], of = 0;  // the color at each cover over black, where most text is
  bool made = false;
  uint32_t cp;
  while ((cp = pk_utf8_next(&s))) {
    const pk_glyph_t *g = font_glyph(f, cp);
    if (!g) continue;
    int gx = (pen16 + 8) / 16 + g->x, gy = y + g->y;
    const uint8_t *bits = f->bits + g->off;
    // Smaller, some of the glyph's rows and columns fall on the same pixel: the last one stays.
    int step = fb->scale == 256 ? 256 : 65536 / fb->scale;  // of the glyph, for a pixel of the glass, in 1/256
    int x0 = at_x(fb, gx), y0 = at_y(fb, gy), x1 = at_x(fb, gx + g->w), y1 = at_y(fb, gy + g->h);
    for (int yy = y0 < fb->cy0 ? fb->cy0 : y0; yy < y1 && yy < fb->cy1; yy++) {
      int r = (yy - y0) * step >> 8;
      if (r >= g->h) r = g->h - 1;
      uint16_t *row = row_px(fb, yy);
      uint16_t c = plain(fb) ? color : dim(color, light_y(fb, yy));
      if (!made || c != of) {
        for (int a = 0; a < 16; a++) on_black[a] = blend(0, c, a);
        made = true, of = c;
      }
      for (int xx = x0 < fb->cx0 ? fb->cx0 : x0; xx < x1 && xx < fb->cx1; xx++) {
        int col = (xx - x0) * step >> 8, i = r * g->w + (col < g->w ? col : g->w - 1);
        int a = (i & 1) ? bits[i >> 1] & 15 : bits[i >> 1] >> 4;
        if (!a) continue;
        if (fb->feather) row[xx] = blend(row[xx], dim(c, light_x(fb, xx)), a);
        else row[xx] = row[xx] ? blend(row[xx], c, a) : on_black[a];
      }
    }
    pen16 += g->adv16;
  }
  return w;
}
