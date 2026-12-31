// SPDX-License-Identifier: Apache-2.0
// A sound that came as samples, in a plugin's package (docs/plugin-package.md, Sounds): 16-bit mono at PK_CLIP_RATE,
// read where it is in the flash.
#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define PK_CLIP_RATE 24000  // what the gadget's speaker runs at: nothing to convert

typedef struct {
  const int16_t *pcm;  // NULL: silence
  uint32_t frames;
  const char *name;    // the file, for the tests
} pk_clip_t;

// Writes `frames` samples from `first_frame` on, as pk_sound_audio; returns false when the sound ends within them.
bool pk_clip_audio(const pk_clip_t *c, int16_t *out, size_t frames, uint32_t rate, uint64_t first_frame);
