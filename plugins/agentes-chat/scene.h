// SPDX-License-Identifier: AGPL-3.0-only (see this folder's LICENSE and the repository's NOTICE)
// The pictures of a screen: what moves is painted here, in the panel's own pixels, and shown by the core while it draws.
// Places come from the design (design/chat.py), which has the two shapes: sc(square, round) takes the number for a
// 240 x 240 square and the one for a 466 x 466 circle, and gives it for the panel this runs on.
#pragma once
#include "bot.h"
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
void pic_bot(const pic_t *p, const bot_look_t *look, int x, int y, int side, const bot_pose_t *pose);
// A plate in the agent's color, light at the top, in the same dots as its body; `dim` out of 256.
void pic_plate(const pic_t *p, const bot_look_t *look, int x, int y, int w, int h, int dim);
void pic_copy(const pic_t *to, const pic_t *from);  // where they are on the panel
void pic_show(const pic_t *p);                      // only while the core draws

pk_color_t color_of(uint32_t rgb);
pk_color_t light_of(const bot_look_t *look);  // the light end of its color, for words and marks on black
// The agent as big as fits between two heights with all it wears, in the middle; how it is placed.
typedef struct { int x, y, side; } spot_t;
spot_t hero_spot(const bot_look_t *look);
spot_t under(spot_t s, const bot_look_t *look);  // smaller, on the same floor, when what it wears would not fit above
bool hero_at(pic_t *p, spot_t s, const bot_look_t *look, pk_color_t ground);  // the picture around it
