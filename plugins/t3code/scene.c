// SPDX-License-Identifier: Apache-2.0
#include "scene.h"

#include <string.h>

int W, H, CX;
bool ROUND;
static int k1000;  // pixels in 1000 units

void scene_measure(void) {
  const pk_canvas_t *c = api->canvas();
  k1000 = api->pixels(1000);
  ROUND = c->round, W = api->pixels(c->w), H = api->pixels(c->h), CX = W / 2;
}

int sc(int square, int round_) { return ROUND ? (round_ * W + 233) / 466 : (square * W + 120) / 240; }
int px(int units) { return api->pixels((int16_t)units); }
int un(int pixels) { return pixels >= 0 ? (pixels * 1000 + k1000 / 2) / k1000 : -((-pixels * 1000 + k1000 / 2) / k1000); }
int dot(int n) {
  int v = (n * k1000 - 250 + 999) / 1000;
  return k1000 == 1000 ? n : v < 1 ? 1 : v;
}

bool pic_room(pic_t *p, int w, int h) {
  if (p->px) return true;
  p->w = 0, p->room = w * h;
  return (p->px = api->alloc((size_t)p->room * 2)) != NULL;
}
void pic_drop(pic_t *p) {
  if (p->px) api->free(p->px);
  *p = (pic_t){0};
}

bool pic_at(pic_t *p, int x, int y, int w, int h, pk_color_t ground) {
  p->w = 0;
  if (!p->px) return false;
  int x1 = x + w > W ? W : x + w, y1 = y + h > H ? H : y + h;
  // The core places it by units: the corner goes to the last one at or before it.
  int ux = x < 0 ? 0 : un(x), uy = y < 0 ? 0 : un(y);
  while (ux && px(ux) > x) ux--;
  while (uy && px(uy) > y) uy--;
  x = px(ux), y = px(uy);
  if (x1 <= x || y1 <= y || (x1 - x) * (y1 - y) > p->room) return false;
  p->x = x, p->y = y, p->w = x1 - x, p->h = y1 - y, p->ux = (int16_t)ux, p->uy = (int16_t)uy;
  pic_rect(p, x, y, p->w, p->h, ground);
  return true;
}

void pic_rect(const pic_t *p, int x, int y, int w, int h, pk_color_t color) {
  int x0 = x < p->x ? p->x : x, y0 = y < p->y ? p->y : y;
  int x1 = x + w > p->x + p->w ? p->x + p->w : x + w, y1 = y + h > p->y + p->h ? p->y + p->h : y + h;
  if (x1 <= x0 || y1 <= y0) return;
  uint16_t *first = p->px + (y0 - p->y) * p->w + (x0 - p->x);
  if (!color) {
    for (int j = 0; j < y1 - y0; j++) memset(first + j * p->w, 0, (size_t)(x1 - x0) * 2);
    return;
  }
  for (int i = 0; i < x1 - x0; i++) first[i] = color;
  for (int j = 1; j < y1 - y0; j++) memcpy(first + j * p->w, first, (size_t)(x1 - x0) * 2);
}

pk_color_t color_of(uint32_t rgb) { return PK_RGB(rgb >> 16 & 255, rgb >> 8 & 255, rgb & 255); }
void pic_show(const pic_t *p) {
  if (p->w) api->image(p->ux, p->uy, p->w, p->h, p->px);
}
