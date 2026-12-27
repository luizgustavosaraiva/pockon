// SPDX-License-Identifier: Apache-2.0
// A character on the screen: its face, what it is doing, and how one thing gives way to the next without a jump. It may
// be drawn at any size; its picture is made for one.
#pragma once
#include "face.h"
#include "scene.h"

typedef struct {
  finish_t finish;
  uint32_t color, of;
  char id[28];
  eyes_t eyes;
  char *path;  // of one that is not Tucano's own, once the platform sent it
} who_t;

typedef struct {
  who_t who;
  int side;
  face_t *face;
  act_t act;
  bool poor;  // there was no memory for its face: this one is not its own
  int64_t act_at, mix_at, born_at;  // born_at: when it began to arrive; 0 once it is here
  pose_t pose, from;
  bool moved;   // it was drawn, as `pose`
  float at[3];  // where, the last time
  const pic_t *on;
} fig_t;

typedef struct { int x, y, w, h; } rect_t;  // pixels
typedef struct {
  pk_color_t ground;
  rect_t plate;       // w 0: none
  pk_color_t color;   // of the plate
  bool inside;        // nothing is painted out of the plate
} back_t;

bool who_same(const who_t *a, const who_t *b);
void fig_ahead(fig_t *f, const who_t *who, int side);  // the same, for later: it takes less memory, and cannot be drawn before it is whole
void fig_is(fig_t *f, const who_t *who, int side);  // nothing when it already is; to be drawn in the place that fig_spot gives
bool fig_kept(const who_t *who, int side);               // its glass was made before, and it would be there at once
bool fig_shed(void);                                      // gives back the memory of one of those; false when there is none
typedef struct { float x, y, side; } spot_t;
// The drawn ones and the glass leave room around them in their box: here the box grows, so that all look as big.
spot_t fig_spot(const fig_t *f, spot_t s);
void fig_drop(fig_t *f);
bool fig_work(fig_t *f, int ms);         // gets its picture ready, for up to `ms`; true when it can be drawn as it is
void fig_arrive(fig_t *f);
void fig_does(fig_t *f, act_t act);
void fig_from(fig_t *f, const pose_t *pose);  // it goes on from there: another picture of it was on the screen
extern bool (*fig_short)(void);  // asked for memory when there is none for a face: true when it gave some back
bool fig_gave_up(const fig_t *f);  // the glass of its own shape found no memory: it is flat
bool fig_lacks(const fig_t *f);  // its drawing is not in the package, and has not come yet
// How it is now, on `p`, which is started again around it. False when nothing that shows has changed.
bool fig_paint(fig_t *f, pic_t *p, float x, float y, float side, float loud, const back_t *back);

uint32_t light_of(uint32_t color);   // for words and marks on black
uint32_t action_of(uint32_t color, bool *dark);  // for a button, and whether its words go dark on it: a light color stays as lively as it is
