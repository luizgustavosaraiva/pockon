// SPDX-License-Identifier: Apache-2.0
// The faces of Tucano, drawn live as Tucano draws them: the plain square of a color, the Tuca, and any character of
// Open Bot Avatar's format, flat, in glass or in plush. The body is drawn once and kept; each frame only moves it and
// puts the eyes on.
#pragma once
#include "glass.h"
#include "motion.h"
#include "packed.h"
#include "raster.h"
#include "shape.h"

// Who it is. The texts must last as long as the look.
typedef struct {
  finish_t finish;
  uint32_t color;    // 0xRRGGBB
  const char *id;    // FLAT, GLASS, PLUSH: the definition, as Tucano keeps it
  uint32_t of;       // seed_of its path: enough for one of Tucano's own, whose drawings came with the package
  const char *path;  // NULL when it is not known (yet)
  eyes_t eyes;
  bool unseen;       // nobody looks before it is whole: the glass of an own shape is not flat meanwhile
} look_t;

typedef struct {  // a picture with its own light: each color times its alpha already
  const uint32_t *px;  // 0xAARRGGBB
  const uint8_t *in;   // or, without px, only how much of each point it takes, all of it in `color`
  uint32_t color;
  const int16_t *ends; // the first and the last with something of each row; NULL: all of them
  int w, h, y0, y1;    // the rows that have something
  float x0, y, unit;   // where its corner is in the box of 100 x 100, and how much of it a point takes
} art_t;

typedef struct { uint16_t *px; int w, h; } canvas_t;  // RGB565

// What the plugin lends: memory (NULL when there is no more), and the files of the package.
typedef struct {
  void *(*alloc)(size_t bytes);
  void (*free)(void *ptr);
  const void *(*asset)(const char *name, size_t *size);
} lender_t;

typedef struct face_t face_t;  // about 60 KB for a list, 0.3 MB for a big one

// Ready for a side of up to `side` points. It can be drawn at once, flat while the rest is on its way.
// NULL when there is no memory, or when it is neither one of Tucano's nor has a path that can be read.
face_t *face_open(const lender_t *lend, const look_t *look, int side);
void face_close(face_t *f);
// The glass of an own shape stays once it is made, whoever closes it: whether this one would be there at once, and to
// give back the memory of the one not seen for the longest; false when there is none.
bool face_kept(const look_t *look, int side);
bool face_shed(const lender_t *lend);
// A little more of the work that is left, a few milliseconds; false when there is none.
bool face_step(face_t *f);
bool face_ready(const face_t *f);  // there is something to draw
bool face_working(const face_t *f);  // there is more of it to make
finish_t face_finish(const face_t *f);  // how it is drawn: a plush that has no fur here is flat, as in Tucano
uint32_t face_seed(const face_t *f);
// Its box has the top left corner at x, y and the side `side`. What it does may go out of it: see face_reach.
void face_draw(face_t *f, const canvas_t *on, float x, float y, float side, const pose_t *pose);
#define FACE_OUT .22f     // how far it goes out of its box, in sides, whatever it does
#define FACE_RIBBONS .34f // and with its ribbons

// Colors of its own for what is around it.
uint32_t shade_of(uint32_t rgb, float k);  // k of it, the rest black
