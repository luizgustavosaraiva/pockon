// SPDX-License-Identifier: Apache-2.0
// The pictures of a screen: what moves is painted here, in the panel's own pixels, and shown by the core while it draws.
// Places come from the design (the approved drawings of plugins/agentes-chat), which has the two shapes: sc(square, round) takes the number for a
// 240 x 240 square and the one for a 466 x 466 circle, and gives it for the panel this runs on.
#pragma once
#include "pockon/plugin.h"

extern const pk_api_t *api;
extern int W, H, CX;  // the panel, in its pixels
extern bool ROUND;

void scene_measure(void);        // the panel; call it before anything else here
int sc(int square, int round_);  // pixels
int px(int units);               // pixels
int un(int pixels);              // units, for the core's own drawing
int dot(int n);                  // whole pixels of a dot of the pixel art, as the core rounds it

typedef struct {
  uint16_t *px;
  int room;           // pixels it has memory for
  int x, y, w, h;     // on the panel; w 0: nothing to show
  int16_t ux, uy;     // where the core puts its corner
} pic_t;

bool pic_room(pic_t *p, int w, int h);  // memory for up to w x h
void pic_drop(pic_t *p);
bool pic_at(pic_t *p, int x, int y, int w, int h, pk_color_t ground);  // starts it again: cut to the panel, all ground
void pic_rect(const pic_t *p, int x, int y, int w, int h, pk_color_t color);
void pic_show(const pic_t *p);                      // only while the core draws

pk_color_t color_of(uint32_t rgb);
