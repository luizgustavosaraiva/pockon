// SPDX-License-Identifier: Apache-2.0
// A character from its definition: an outline (an SVG path in a box of 100 x 100) and where the eyes go, which is all
// that Tucano keeps of one. The volume is worked out from the outline as Open Bot Avatar does (MIT, Dominik Scholz:
// volume.ts, validate.ts, path.ts), so any definition that Tucano shows, the gadget shows too.
#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

typedef struct { float x, y; } pt_t;
typedef struct { uint16_t first, n; } loop_t;             // points of `pt`
typedef struct { float x0, y0, x1, y1; } box_t;
typedef enum { INFLATE, REVOLVE_X, REVOLVE_Y } solid_t;   // a rounded slab; turned about a line across, or upright

#define PARTS 16
#define SUBPATHS 16
#define SLICES 200
#define SHAPE_POINTS 9000
#define SHAPE_LOOPS 700

typedef struct {
  solid_t kind;
  uint16_t loop, loops;    // its outline: itself first, then what is cut out of it
  box_t box;
  float thickness, depth;  // front to back
  float rxy, rz;           // INFLATE: the rounding of its edge
  float axis;              // the line it turns about
} part_t;

typedef struct { uint16_t loop, loops; float at, inset; } slice_t;  // the solid cut at depth `at`, and at -at
typedef struct { float x, y, z, dzdx, dzdy, top; } seat_t;          // where an eye sits on the body

// What is left of the body once it is drawn: enough to put the eyes, the ribbons and the movement on its picture.
typedef struct {
  box_t box;
  float eye_scale;
  seat_t eye[2];
  float gaze_left, gaze_right, gaze_up, gaze_down;  // how far the eyes may go each way, 0..1
  float ring;     // how far from its middle the ribbons start
  uint32_t seed;  // of what it does by itself, from its id
} body_t;

typedef struct {
  body_t b;
  pt_t *pt;
  loop_t *loop;
  slice_t *slice;
  int pts, loops, slices;
  part_t part[PARTS];
  int parts;
} shape_t;

typedef struct { float x, y, spacing, scale; } eyes_t;

#define EYE_W 4.0f
#define EYE_H 11.0f

// The memory that shape_make takes, while it works and to keep; `keep` stays with the shape.
#define SHAPE_KEEP (sizeof(shape_t) + SHAPE_POINTS * sizeof(pt_t) + SHAPE_LOOPS * sizeof(loop_t) + SLICES * sizeof(slice_t))
#define SHAPE_GRID 100
#define SHAPE_WORK (SHAPE_GRID * SHAPE_GRID * (sizeof(float) * 4 + sizeof(uint16_t)) + 1200 * sizeof(float) + 2 * SHAPE_GRID)
// Reads the outline and works out the volume. NULL when it is not one: `why`, when given, says what is wrong with it.
shape_t *shape_make(void *keep, void *work, const char *id, const char *path, const eyes_t *eyes, const char **why);

// The same, kept in a file of the package: this, the slices, the loops and the points, in 1/FLAT_ONE. The solids are not
// in it. `keep` takes SHAPE_KEPT(file). NULL when it is of another outline.
typedef struct { uint32_t magic, of; uint16_t slices, loops, pts, unused; body_t body; } flat_t;
#define FLAT_MAGIC 0x31464C46u  // "FLF1"
#define FLAT_ONE 256
#define SHAPE_KEPT(h) (sizeof(shape_t) + (h)->slices * sizeof(slice_t) + (h)->loops * sizeof(loop_t) + (h)->pts * sizeof(pt_t))
shape_t *shape_read(void *keep, const void *file, size_t len, const char *path);
#define LOOSE .1f  // how far an outline may be from where it should: a tenth of a point on the screen

// The distance from every point of a grid to the outline of `part`, positive inside. `near` is work: nx * ny.
void shape_distances(const shape_t *s, const part_t *p, float x0, float y0, float step, int nx, int ny, float *sd, uint16_t *near);
uint32_t seed_of(const char *text);
float noise(uint32_t seed, int n);  // 0..1, always the same
#define HOOP_ROLL(seed) (.157f + (noise(seed, 450) - .5f) * .24f)  // of the hoop that the ribbons go round
