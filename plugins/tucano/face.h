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
  const char *path;
  eyes_t eyes;
} look_t;

typedef struct {  // a picture with its own light: each color times its alpha already
  const uint32_t *px;  // 0xAARRGGBB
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
face_t *face_open(const lender_t *lend, const look_t *look, int side);
void face_close(face_t *f);
// A little more of the work that is left, a few milliseconds; false when there is none.
bool face_step(face_t *f);
finish_t face_finish(const face_t *f);  // how it is drawn: a plush that has no fur here is flat, as in Tucano
uint32_t face_seed(const face_t *f);
// Its box has the top left corner at x, y and the side `side`. What it does may go out of it: see face_reach.
void face_draw(face_t *f, const canvas_t *on, float x, float y, float side, const pose_t *pose);
#define FACE_OUT .22f     // how far it goes out of its box, in sides, whatever it does
#define FACE_RIBBONS .34f // and with its ribbons

// Colors of its own for what is around it.
uint32_t shade_of(uint32_t rgb, float k);  // k of it, the rest black
