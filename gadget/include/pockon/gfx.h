// Drawing on a 16-bit framebuffer with the design system's pieces: rectangles, pixel-stepped corners, pixel art,
// Pockon Pixel text and Inter text. The same primitives as design/draw.py, so screens match the previews.
#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "pockon/ui_assets.h"

typedef struct {
  uint16_t *px;  // RGB565 in the CPU's byte order; the display port swaps bytes when it sends
  int w, h;
  int y0, y1;    // the rows of the screen `px` holds, [y0, y1): all of them, or a strip (pk_fb_strip)
  int ox, oy;    // where the drawing's 0,0 falls on the screen (pk_window)
  int wx0, wy0, wx1, wy1;  // the part of the screen that may be drawn, [x0, x1) x [y0, y1)
  int cx0, cy0, cx1, cy1;  // clip rectangle inside it
  int scale, fade;         // of a screen on its way (pk_depth), 256 = as it is
  int fx0, fy0, fx1, fy1;  // its soft edges: the light goes to 0 over `feather` px before these
  int feather, lx0, lx1;   // between lx0 and lx1 no side softens it
  int step;  // one step of a pixel-stepped corner: a dot of the screen's pixel art, 3 px on the reference screen
} pk_fb_t;

typedef enum { PK_LEFT, PK_CENTER, PK_RIGHT } pk_anchor_t;

void pk_fb_init(pk_fb_t *fb, uint16_t *px, int w, int h);
// `px` holds only the rows y0..y0+rows: the same drawing calls paint that part of the screen. A big screen is drawn
// strip by strip in fast memory this way, where the whole picture would only fit in slow memory.
void pk_fb_strip(pk_fb_t *fb, uint16_t *px, int y0, int rows);
// Draws a whole screen moved by ox, oy and only inside the rectangle x, y, w, h of the glass: two screens side by side
// while one slides over the other. pk_fb_strip goes back to the whole screen.
void pk_window(pk_fb_t *fb, int ox, int oy, int x, int y, int w, int h);
// After pk_window: the screen smaller, about its middle, and darker (256 = as it is), and its window's sides that are
// inside the glass softened over `feather` px. On black, darker is farther away.
void pk_depth(pk_fb_t *fb, int scale, int fade, int feather);
// Then what is drawn about the middle of the screen falls about x, y instead, `scale` and `fade` of its size and light
// (256 = as it is), on top of what pk_window and pk_depth set. For one drawing: change a copy of fb.
void pk_lens(pk_fb_t *fb, int x, int y, int scale, int fade);
// Darkens what is drawn from y down to y + h, little by little to black: a list going under the bottom of the screen.
void pk_sink(pk_fb_t *fb, int y, int h);
void pk_clip(pk_fb_t *fb, int x, int y, int w, int h);  // narrows drawing to this rectangle
void pk_unclip(pk_fb_t *fb);

void pk_fill(pk_fb_t *fb, uint16_t color);
void pk_rect(pk_fb_t *fb, int x, int y, int w, int h, uint16_t color);
// A rectangle with pixel-stepped corners: notch 3 (one step of `fb->step` px) or 6 (two).
void pk_notched(pk_fb_t *fb, int x, int y, int w, int h, uint16_t color, int notch);

const pk_art_t *pk_icon(const char *name);  // a 9 x 9 system icon by name, NULL if unknown
const pk_art_t *pk_app(const char *name);   // a 16 x 16 app icon by name
// Pixel art at `dot` px a dot; '#' takes `color`, letters take their palette color.
void pk_art(pk_fb_t *fb, const pk_art_t *art, int x, int y, int dot, uint16_t color);

// A picture of w x h colors, row by row, one for each px of the screen.
void pk_image(pk_fb_t *fb, int x, int y, int w, int h, const uint16_t *px);

// Pockon Pixel text with its cap top at y. Returns the width drawn.
int pk_ptext(pk_fb_t *fb, const char *utf8, int x, int y, int dot, uint16_t color, pk_anchor_t anchor);
int pk_ptext_width(const char *utf8, int dot);
// The last character a font did not have (drawn as "?"), 0 when none: the screen tests fail on it.
extern uint32_t pk_missing_glyph;

// Inter text; y is the baseline. Returns the width drawn.
int pk_text(pk_fb_t *fb, const char *utf8, int x, int y, const pk_font_t *font, uint16_t color, pk_anchor_t anchor);
int pk_text_width(const char *utf8, const pk_font_t *font);
// How many bytes of its first line, whole characters, fit in `width`. Measured in one pass, and no further than that.
size_t pk_text_fits(const char *utf8, const pk_font_t *font, int width);
#ifdef PK_COUNT
extern unsigned pk_letters;  // how many letters were looked up, to measure or to draw: the tests limit it for a picture
#endif
// Whether anything from y to y + h falls on the part being drawn. A strip skips the rows that are not on it.
bool pk_shows(const pk_fb_t *fb, int y, int h);
bool pk_has_glyph(const pk_font_t *font, uint32_t cp);  // whether it can write this character

uint32_t pk_utf8_next(const char **s);  // the next code point, 0 at the end
