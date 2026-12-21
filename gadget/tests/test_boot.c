// Host tests for the boot screen: cc -std=c11 -Igadget/include gadget/src/boot.c gadget/tests/test_boot.c -lm
#include <stdio.h>
#include <stdlib.h>

#include "pockon/boot.h"

static int failures;
#define CHECK(cond)                                         \
  do {                                                      \
    if (!(cond)) {                                          \
      printf("FAIL %s:%d: %s\n", __FILE__, __LINE__, #cond); \
      failures++;                                           \
    }                                                       \
  } while (0)

static int lit_pixels(int w, int h, uint32_t ms) {
  pk_boot_layout_t l = pk_boot_layout(w, h);
  uint16_t *fb = malloc(sizeof(uint16_t) * w * h);
  pk_boot_render_rows(fb, w, 0, h, &l, ms, false);
  int n = 0;
  for (int i = 0; i < w * h; i++) n += fb[i] != 0;
  free(fb);
  return n;
}

int main(void) {
  pk_boot_layout_t l = pk_boot_layout(240, 240);
  CHECK(l.cell == 12 && l.x == 72 && l.y == 60);  // whole pixels per cell, centered

  CHECK(lit_pixels(240, 240, 0) == 0);                    // starts black
  CHECK(lit_pixels(240, 240, PK_BOOT_END_MS) == 37 * 144);  // 34 cells of P + 3 dots, 12 x 12 each
  CHECK(lit_pixels(240, 240, 1049) == 34 * 144);          // the whole P, no dot yet

  // The picture changes 8 times for the P rows and 3 times for the dots, then never again.
  int changes = 0;
  for (uint32_t t = pk_boot_next_change(0); t != UINT32_MAX; t = pk_boot_next_change(t)) changes++;
  CHECK(changes == 11);

  CHECK(pk_boot_cell_color(4, 0, 1100) == 0xFE01);  // dot 1 is rally yellow #FFC20E
  CHECK(pk_boot_cell_color(7, 3, 1500) == 0);       // dot 3 not yet lit

  int first, last;
  pk_boot_changed_rows(1050, &first, &last);
  CHECK(first == 0 && last == 0);  // dot 1 only touches grid row 0
  pk_boot_changed_rows(520, &first, &last);
  CHECK(first == 2 && last == 2);  // the P scans in one grid row at a time
  pk_boot_changed_rows(100, &first, &last);
  CHECK(first > last);  // nothing changes then

  // The table synthesis follows the reference formula (assets/brand: sine, octave and a little square).
  int16_t ref[16000];
  pk_boot_audio(ref, 16000, 16000, 16000);  // one second starting at 1.0 s: all three tones
  int16_t piece[1000];
  pk_boot_audio(piece, 1000, 16000, 16000 + 5000);  // the same samples asked in another block
  int same = 1;
  for (int i = 0; i < 1000; i++) same &= abs(piece[i] - ref[5000 + i]) <= 1;
  CHECK(same);  // the result does not depend on how the audio is split into blocks

  int16_t buf[160];
  CHECK(pk_boot_audio(buf, 160, 16000, 0));           // the tones are still to come
  CHECK(!pk_boot_audio(buf, 160, 16000, 16000 * 3));  // over after the last tone rang out
  int peak = 0;
  pk_boot_audio(buf, 160, 16000, (uint64_t)(16000 * 1.06));
  for (int i = 0; i < 160; i++) peak = abs(buf[i]) > peak ? abs(buf[i]) : peak;
  CHECK(peak > 3000);  // "tum" is audible right after dot 1

  printf(failures ? "%d failure(s)\n" : "boot: all checks passed\n", failures);
  return failures != 0;
}
