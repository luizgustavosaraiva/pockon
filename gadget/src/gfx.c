#include "pockon/gfx.h"

#include <string.h>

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
  pk_unclip(fb);
}

static inline uint16_t *row_px(pk_fb_t *fb, int y) { return fb->px + (y - fb->y0) * fb->w; }

void pk_clip(pk_fb_t *fb, int x, int y, int w, int h) {
  x += fb->ox, y += fb->oy;
  fb->cx0 = x < fb->wx0 ? fb->wx0 : x, fb->cy0 = y < fb->wy0 ? fb->wy0 : y;
  fb->cx1 = x + w > fb->wx1 ? fb->wx1 : x + w, fb->cy1 = y + h > fb->wy1 ? fb->wy1 : y + h;
}

void pk_unclip(pk_fb_t *fb) { fb->cx0 = fb->wx0, fb->cy0 = fb->wy0, fb->cx1 = fb->wx1, fb->cy1 = fb->wy1; }

void pk_fill(pk_fb_t *fb, uint16_t color) {
  for (int y = fb->wy0; y < fb->wy1; y++) {
    uint16_t *p = row_px(fb, y);
    for (int x = fb->wx0; x < fb->wx1; x++) p[x] = color;
  }
}

void pk_rect(pk_fb_t *fb, int x, int y, int w, int h, uint16_t color) {
  x += fb->ox, y += fb->oy;
  int x0 = x < fb->cx0 ? fb->cx0 : x, y0 = y < fb->cy0 ? fb->cy0 : y;
  int x1 = x + w > fb->cx1 ? fb->cx1 : x + w, y1 = y + h > fb->cy1 ? fb->cy1 : y + h;
  for (int yy = y0; yy < y1; yy++) {
    uint16_t *p = row_px(fb, yy);
    for (int xx = x0; xx < x1; xx++) p[xx] = color;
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

static void rows_at(pk_fb_t *fb, const char *const *rows, int n, int x, int y, int dot, uint16_t color) {
  if (y + fb->oy >= fb->cy1 || y + fb->oy + n * dot <= fb->cy0) return;
  for (int r = 0; r < n; r++)
    for (int c = 0; rows[r][c]; c++)
      if (rows[r][c] != '.') pk_rect(fb, x + c * dot, y + r * dot, dot, dot, letter_color(rows[r][c], color));
}

void pk_art(pk_fb_t *fb, const pk_art_t *art, int x, int y, int dot, uint16_t color) {
  if (art) rows_at(fb, art->rows, art->h, x, y, dot, color);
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

static const pk_glyph_t *font_glyph(const pk_font_t *f, uint32_t cp) {
  int lo = 0, hi = f->count - 1;  // the table is sorted by code point
  while (lo <= hi) {
    int mid = (lo + hi) / 2;
    if (f->glyphs[mid].cp == cp) return &f->glyphs[mid];
    if (f->glyphs[mid].cp < cp) lo = mid + 1;
    else hi = mid - 1;
  }
  if (cp == '?') return NULL;
  pk_missing_glyph = cp;
  return font_glyph(f, '?');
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

static inline uint16_t blend(uint16_t bg, uint16_t fg, int a15) {
  if (a15 >= 15) return fg;
  int r = ((bg >> 11) * (15 - a15) + (fg >> 11) * a15) / 15;
  int g = (((bg >> 5) & 63) * (15 - a15) + ((fg >> 5) & 63) * a15) / 15;
  int b = ((bg & 31) * (15 - a15) + (fg & 31) * a15) / 15;
  return (uint16_t)((r << 11) | (g << 5) | b);
}

int pk_text(pk_fb_t *fb, const char *s, int x, int y, const pk_font_t *f, uint16_t color, pk_anchor_t anchor) {
  int w = pk_text_width(s, f);
  if (anchor == PK_CENTER) x -= w / 2;
  else if (anchor == PK_RIGHT) x -= w;
  x += fb->ox, y += fb->oy;
  if (y - 2 * f->size >= fb->cy1 || y + f->size <= fb->cy0) return w;  // nothing of it here
  int pen16 = x * 16;
  uint32_t cp;
  while ((cp = pk_utf8_next(&s))) {
    const pk_glyph_t *g = font_glyph(f, cp);
    if (!g) continue;
    int gx = (pen16 + 8) / 16 + g->x, gy = y + g->y;
    const uint8_t *bits = f->bits + g->off;
    for (int r = 0; r < g->h; r++) {
      int yy = gy + r;
      if (yy < fb->cy0 || yy >= fb->cy1) continue;
      uint16_t *row = row_px(fb, yy);
      for (int c = 0; c < g->w; c++) {
        int xx = gx + c, i = r * g->w + c;
        if (xx < fb->cx0 || xx >= fb->cx1) continue;
        int a = (i & 1) ? bits[i >> 1] & 15 : bits[i >> 1] >> 4;
        if (a) row[xx] = blend(row[xx], color, a);
      }
    }
    pen16 += g->adv16;
  }
  return w;
}
