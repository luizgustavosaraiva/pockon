// The core's sounds (pockon/sound.h): soft tones that rise in a few milliseconds (no click at the start) and fade
// away exponentially, so they ring instead of beeping. The touch click is short and quiet. The volume tick is C6 with
// a little of its octave: a 1.54" speaker gives almost nothing below 1 kHz, so a lower note sounds faint, and the
// octave adds presence without the edge of a higher note. Finding the gadget is C7, E7, G7 held at full scale, where
// the small speaker is loudest, with some harmonics so it carries. The timer's sounds are the boot tones.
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

// A held note: 4 ms in, flat, 12 ms out, with its 2nd and 3rd harmonics (h2, h3 of the fundamental's level).
static void held(int16_t *out, size_t frames, uint32_t rate, uint64_t first, float hz, float len, float amp, float h2,
                 float h3) {
  const float norm = amp / (1 + h2 + h3);
  for (size_t i = 0; i < frames; i++) {
    float t = (float)(first + i) / (float)rate;
    if (t >= len) {
      out[i] = 0;
      continue;
    }
    float env = t < 0.004f ? t / 0.004f : len - t < 0.012f ? (len - t) / 0.012f : 1;
    float w = 2 * (float)M_PI * hz * t;
    out[i] = (int16_t)(norm * env * (sinf(w) + h2 * sinf(2 * w) + h3 * sinf(3 * w)));
  }
}

// A soft tone with a share `h2` of its octave.
static void warm(int16_t *out, size_t frames, uint32_t rate, uint64_t first, float hz, float len, float attack,
                 float amp, float h2) {
  static int16_t octave[160];
  tone(out, frames, rate, first, hz, len, attack, amp / (1 + h2));
  for (size_t done = 0; done < frames; done += 160) {
    size_t n = frames - done < 160 ? frames - done : 160;
    tone(octave, n, rate, first + done, 2 * hz, len, attack, amp * h2 / (1 + h2));
    for (size_t i = 0; i < n; i++) out[done + i] = (int16_t)(out[done + i] + octave[i]);
  }
}

bool pk_sound_audio(pk_sound_t s, int16_t *out, size_t frames, uint32_t rate, uint64_t first) {
  switch (s) {
    case PK_SOUND_CLICK:
      tone(out, frames, rate, first, 1760, 0.018f, 0.002f, 4500);
      return first + frames < (uint64_t)rate * 18 / 1000;
    case PK_SOUND_TICK:
      warm(out, frames, rate, first, 1047, 0.18f, 0.006f, 15000, 0.35f);
      return first + frames < (uint64_t)rate * 180 / 1000;
    case PK_SOUND_FIND: {
      static const float NOTES[] = {2093, 2637, 3136};
      const uint64_t note = (uint64_t)rate * 150 / 1000;  // 140 ms of note, 10 ms apart
      for (size_t i = 0; i < frames; i++) {
        uint64_t f = first + i, n = f / note;
        held(out + i, 1, rate, f - n * note, NOTES[n < 3 ? n : 2], 0.14f, 32000, 0.25f, 0.15f);
      }
      return first + frames < note * 3;
    }
    default: return pk_boot_audio(PK_BOOT_ON, out, frames, rate, first);
  }
}

bool pk_sound_loud(pk_sound_t s) { return s == PK_SOUND_FIND; }
