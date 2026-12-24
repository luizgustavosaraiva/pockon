// SPDX-License-Identifier: AGPL-3.0-only (see this folder's LICENSE and the repository's NOTICE)
// The agents of agentes.chat, drawn live. A port of the platform's own drawing (packages/ui/src/agent/engine.js and
// stickers.ts): the same body, colors, eyes, expressions, accessories and movement, at the screen's own pixels.
// The pictures of the design system are made by this same code (design/bots.py).
#pragma once
#include <stdbool.h>
#include <stdint.h>

typedef struct {
  const char *color;      // "teal"... or "#rrggbb"
  const char *eyes;       // "round", "dots", "wide", "happy", "sleepy"
  const char *accessory;  // "headset"..., "none"
  uint32_t top, bottom;   // the two ends of its color, when the platform sends them worked out; 0 and 0: from `color`
} bot_look_t;

typedef struct {
  float turn_x, turn_y;    // -1..1: where the head turns to
  float look_x, look_y;    // the eyes alone, in fractions of the body
  float squash;            // -1..1: breath
  float pulse;             // 0..1: the voice, in the eyes
  float lift;              // how far up it is, in fractions of the body: it floats over its shadow
  float formed;            // 0..1: its cells arriving; 0 counts as whole
  const char *expression;  // "happy", "closed", "wink", "surprised", "dizzy", "heart", "star", "cross", "angry", or NULL
  bool blink, writing, asleep, shadow;
  bool active;             // working: the antenna's light blinks
  float t;                 // seconds, for what blinks
} bot_pose_t;

typedef struct {
  uint16_t *px;  // RGB565
  int w, h;
} bot_image_t;

// Its body with the side `s` and the top left corner at x, y, over what the picture already has.
void bot_draw(const bot_image_t *im, const bot_look_t *look, float x, float y, int s, const bot_pose_t *pose);
// A sticker: the agent in a mood ("celebrate", "love", "deal", "thinking", "wow", "dizzy", "wave") in a square of `size`.
// False when there is no such mood.
bool bot_sticker(const bot_image_t *im, const bot_look_t *look, const char *mood, float t, int x, int y, int size);

// Its life at the time `t`: looks around, blinks, breathes, floats and, now and then, makes a face. `seed` keeps two of
// them out of step.
bot_pose_t bot_idle(float t, float seed, bool active);
bot_pose_t bot_sleeping(float t);
// How it speaks, for the loudness of its voice now (0..1).
void bot_speak(bot_pose_t *pose, float level);
// A gesture `e` seconds in, over the pose it holds: "nod", "shake", "wave". False once it is over.
bool bot_gesture(bot_pose_t *pose, const char *kind, float e);

// The two ends of its color, 0xRRGGBB, and the deep one made dark enough for white words on it.
void bot_tones(const bot_look_t *look, uint32_t *top, uint32_t *bottom, uint32_t *action);
// How far what it wears goes past the body, in fractions of its side.
void bot_reach(const bot_look_t *look, float *left, float *top, float *right, float *bottom);
