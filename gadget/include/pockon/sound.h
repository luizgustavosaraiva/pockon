// The core's sounds as samples, so every board and the simulator play the same ones. A port asks for them in
// chunks: frame counts from the start of the sound.
#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "pockon/ui.h"

// Writes `frames` mono samples from `first_frame` on; returns false when the sound ends within them.
bool pk_sound_audio(pk_sound_t s, int16_t *out, size_t frames, uint32_t rate, uint64_t first_frame);
// Played at full volume whatever the setting, even when muted ("find the gadget").
bool pk_sound_loud(pk_sound_t s);
