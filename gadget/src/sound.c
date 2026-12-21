// The core's sounds (pockon/sound.h): soft tones that rise in a few milliseconds (no click at the start) and fade
// away exponentially, so they ring instead of beeping. The volume tick is G5, a note of the boot sound; the touch
// click is short and quiet; finding the gadget is a loud rising E6, G6, C7. The timer's sounds are the boot tones.
#include "pockon/sound.h"

#include <math.h>

#include "pockon/boot.h"

static void tone(int16_t *out, size_t frames, uint32_t rate, uint64_t first, float hz, float len, float attack,
                 float amp) {
  for (size_t i = 0; i < frames; i++) {
    float t = (float)(first + i) / (float)rate;
    if (t >= len) {
      out[i] = 0;
      continue;
    }
    float env = (t < attack ? t / attack : 1) * expf(-5 * t / len) * (1 - t / len);
    out[i] = (int16_t)(amp * env * sinf(2 * (float)M_PI * hz * t));
  }
}

bool pk_sound_audio(pk_sound_t s, int16_t *out, size_t frames, uint32_t rate, uint64_t first) {
  switch (s) {
    case PK_SOUND_CLICK:
      tone(out, frames, rate, first, 1760, 0.018f, 0.002f, 4500);
      return first + frames < (uint64_t)rate * 18 / 1000;
    case PK_SOUND_TICK:
      tone(out, frames, rate, first, 784, 0.18f, 0.008f, 7000);
      return first + frames < (uint64_t)rate * 180 / 1000;
    case PK_SOUND_FIND: {
      static const float NOTES[] = {1319, 1568, 2093};
      const uint64_t note = (uint64_t)rate * 130 / 1000;
      for (size_t i = 0; i < frames; i++) {  // a note per 130 ms, each its own fading tone
        uint64_t f = first + i, n = f / note;
        tone(out + i, 1, rate, f - n * note, NOTES[n < 3 ? n : 2], 0.13f, 0.004f, 16000);
      }
      return first + frames < note * 3;
    }
    default: return pk_boot_audio(PK_BOOT_ON, out, frames, rate, first);
  }
}

bool pk_sound_loud(pk_sound_t s) { return s == PK_SOUND_FIND; }
