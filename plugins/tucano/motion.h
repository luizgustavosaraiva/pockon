// SPDX-License-Identifier: Apache-2.0
// How a face moves, at a time: a list of numbers, so that any two mix and one state gives way to the next smoothly.
// The drawn ones and the glass move as Open Bot Avatar's (MIT, Dominik Scholz: motion.ts), the plush, the plain square
// and the Tuca as Tucano's own (felt.ts, styles.css).
#pragma once
#include <stdbool.h>
#include <stdint.h>

typedef enum { PLAIN, TUCA, FLAT, GLASS, PLUSH } finish_t;

typedef enum {
  REST,       // nothing to do
  WORK,       // thinking, or at its work
  LISTEN,     // hears the person
  SPEAK,      // its voice is on
  ASK,        // needs the person
  CHEER,      // something went well
  SLEEP,      // its platform can't be reached
} act_t;

typedef struct { float w, h, tilt, x, y; } eyelook_t;  // of the plush, in hundredths of the face
typedef struct {
  float yaw, pitch;             // added to how it rests, in radians
  float roll, lift, sx, sy;     // about its base: degrees, hundredths of the face up (less than 0) and its stretch
  float gx, gy;                 // -1..1: where the eyes go
  float blink, squint, arc;     // 0..1; arc: the eyes of who is happy
  float ribbons, sweep;         // 0..1 how much of them is out, and how far they have gone round
  float jaw;                    // 0..1: the Tuca's beak
  eyelook_t eye[2];
  float ex, ey;                 // PLUSH: both eyes, in hundredths of the face
} pose_t;

// `since`: seconds since the act began; `loud` 0..1: the voice that is heard. `t` goes on from one act to the next.
pose_t pose_of(finish_t finish, act_t act, uint32_t seed, float t, float since, float loud);
pose_t pose_arriving(finish_t finish, uint32_t seed, float t, float since);  // it comes in, for ARRIVE_S
#define ARRIVE_S .95f
void pose_mix(pose_t *to, const pose_t *from, float k);  // k of `to`, the rest of `from`
#define MIX_S .42f  // for how long one act gives way to the next
