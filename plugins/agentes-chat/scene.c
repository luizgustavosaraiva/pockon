// SPDX-License-Identifier: AGPL-3.0-only (see this folder's LICENSE and the repository's NOTICE)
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

void pic_bot(const pic_t *p, const bot_look_t *look, int x, int y, int side, const bot_pose_t *pose) {
  if (!p->w) return;
  bot_image_t im = {p->px, p->w, p->h};
  bot_draw(&im, look, (float)(x - p->x), (float)(y - p->y), side, pose);
}

pk_color_t color_of(uint32_t rgb) { return PK_RGB(rgb >> 16 & 255, rgb >> 8 & 255, rgb & 255); }
pk_color_t light_of(const bot_look_t *look) {
  uint32_t top, bottom, action;
  bot_tones(look, &top, &bottom, &action);
  return color_of(top);
}

void pic_plate(const pic_t *p, const bot_look_t *look, int x, int y, int w, int h, int dim) {
  static const uint8_t BAYER[16] = {0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5};
  static const int STEP[3] = {256, 223, 189};  // 1, .87 and .74
  uint32_t top, bottom, action;
  bot_tones(look, &top, &bottom, &action);
  pk_color_t tone[3];
  for (int i = 0; i < 3; i++) {
    int by = STEP[i] * dim;
    tone[i] = PK_RGB((int)(action >> 16) * by >> 16, (int)(action >> 8 & 255) * by >> 16, (int)(action & 255) * by >> 16);
  }
  int d = dot(3);
  for (int j = 0; j < h; j++) {
    int edge = (j < h - 1 - j ? j : h - 1 - j) / d, cut = edge == 0 ? 2 * d : edge == 1 ? d : 0;
    int v = (j / d * 2 + 1) * d * 256 / h, step = v >> 8, over = (v & 255) >> 4;  // which tone, and how near the next
    for (int i = cut; i < w - cut;) {
      int cell = i / d, end = (cell + 1) * d < w - cut ? (cell + 1) * d : w - cut;
      int t = step + (over > BAYER[(cell & 3) + (j / d & 3) * 4]);
      pic_rect(p, x + i, y + j, end - i, 1, tone[t > 2 ? 2 : t]);
      i = end;
    }
  }
}

void pic_copy(const pic_t *to, const pic_t *from) {
  int x0 = from->x > to->x ? from->x : to->x, y0 = from->y > to->y ? from->y : to->y;
  int x1 = from->x + from->w < to->x + to->w ? from->x + from->w : to->x + to->w;
  int y1 = from->y + from->h < to->y + to->h ? from->y + from->h : to->y + to->h;
  for (int y = y0; y < y1 && x0 < x1; y++)
    memcpy(to->px + (y - to->y) * to->w + (x0 - to->x), from->px + (y - from->y) * from->w + (x0 - from->x), (size_t)(x1 - x0) * 2);
}

void pic_show(const pic_t *p) {
  if (p->w) api->image(p->ux, p->uy, p->w, p->h, p->px);
}

spot_t hero_spot(const bot_look_t *look) {
  int top = sc(6, 64), floor = sc(154, 306), most = sc(112, 192);
  float left, above, right, below;
  bot_reach(look, &left, &above, &right, &below);
  int side = (int)((float)(floor - top) / (1.05f + above));
  if (side > most) side = most;
  return (spot_t){CX - side / 2, floor - side, side};
}

spot_t under(spot_t s, const bot_look_t *look) {
  float left, above, right, below;
  bot_reach(look, &left, &above, &right, &below);
  int floor = s.y + s.side, cx = s.x + s.side / 2;
  if ((above + .05f) * (float)s.side <= (float)s.y) return s;
  s.side = (int)((float)floor / (1.05f + above));
  return (spot_t){cx - s.side / 2, floor - s.side, s.side};
}

// How far it paints out of its body, whatever it does (tests/reach.c measures it).
bool hero_at(pic_t *p, spot_t s, const bot_look_t *look, pk_color_t ground) {
  float left, above, right, below, f = (float)s.side;
  bot_reach(look, &left, &above, &right, &below);
  int l = (int)((left + .07f) * f) + 1, r = (int)((right > .22f ? right + .08f : .30f) * f) + 1;
  int t = (int)((above > .19f ? above + .14f : .33f) * f) + 1, b = (int)((below + .11f) * f) + 1;
  return pic_at(p, s.x - l, s.y - t, l + s.side + r, t + s.side + b, ground);
}
