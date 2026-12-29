#include "pockon/boot.h"

#include <math.h>

#ifndef PK_SLOW_RAM
#define PK_SLOW_RAM
#endif

// The mark, row by row: P = letter, 1/2/3 = signal dots from the P outwards. Same grid as assets/brand/build.py.
static const char GRID[PK_BOOT_GRID_H][PK_BOOT_GRID_W + 1] = {
    "....1...", "......2.", "PPPPP...", "PPPPPP.3", "PP..PP..",
    "PP..PP..", "PPPPPP..", "PPPPP...", "PP......", "PP......",
};

#define RGB565(r, g, b) (uint16_t)((((r) >> 3) << 11) | (((g) >> 2) << 5) | ((b) >> 3))
static const uint16_t PAPER = RGB565(0xF4, 0xF4, 0xF2);
static const uint16_t DOT_COLOR[3] = {RGB565(0xFF, 0xC2, 0x0E), RGB565(0xFF, 0x5A, 0x1F), RGB565(0xE5, 0x24, 0x1B)};

// Each dot has its tone: "tum" (G4), "dan" (C5), "dan" higher (G5).
static const float DOT_HZ[3] = {392.0f, 523.25f, 783.99f};

// Timelines, in milliseconds from the start.
// On: the P scans in from the top, one grid row every 35 ms, then the dots light from the P outwards.
#define ON_P_MS 450
#define ON_DOT0_MS 1050
#define ON_END_MS 3400
// Off: the dots go out from the outside in, then the P from the bottom up.
#define OFF_DOT0_MS 50
#define OFF_P_MS 800
#define OFF_END_MS 1500
#define ROW_STEP_MS 35
#define DOT_STEP_MS 250

uint32_t pk_boot_end_ms(pk_boot_mode_t mode) { return mode == PK_BOOT_ON ? ON_END_MS : OFF_END_MS; }

// The moment a dot lights (on) or goes out (off). Dot 0 is the yellow one, next to the P.
static uint32_t dot_ms(pk_boot_mode_t mode, int dot) {
  return mode == PK_BOOT_ON ? ON_DOT0_MS + (uint32_t)dot * DOT_STEP_MS : OFF_DOT0_MS + (uint32_t)(2 - dot) * DOT_STEP_MS;
}

// The moment a cell changes: lights up (on) or goes out (off). UINT32_MAX for empty cells.
static uint32_t cell_ms(pk_boot_mode_t mode, int col, int row) {
  char c = GRID[row][col];
  if (c >= '1' && c <= '3') return dot_ms(mode, c - '1');
  if (c != 'P') return UINT32_MAX;
  return mode == PK_BOOT_ON ? ON_P_MS + (uint32_t)row * ROW_STEP_MS
                            : OFF_P_MS + (uint32_t)(PK_BOOT_GRID_H - 1 - row) * ROW_STEP_MS;
}

pk_boot_layout_t pk_boot_layout(int screen_w, int screen_h) {
  int cell = screen_h / (2 * PK_BOOT_GRID_H);
  if (cell < 1) cell = 1;
  pk_boot_layout_t l = {(screen_w - PK_BOOT_GRID_W * cell) / 2, (screen_h - PK_BOOT_GRID_H * cell) / 2, cell};
  return l;
}

uint16_t pk_boot_cell_color(pk_boot_mode_t mode, int col, int row, uint32_t ms) {
  if (col < 0 || row < 0 || col >= PK_BOOT_GRID_W || row >= PK_BOOT_GRID_H) return 0;
  uint32_t at = cell_ms(mode, col, row);
  if (at == UINT32_MAX) return 0;
  bool lit = mode == PK_BOOT_ON ? ms >= at : ms < at;
  if (!lit) return 0;
  char c = GRID[row][col];
  return c == 'P' ? PAPER : DOT_COLOR[c - '1'];
}

uint32_t pk_boot_next_change(pk_boot_mode_t mode, uint32_t ms) {
  uint32_t next = UINT32_MAX;
  for (int r = 0; r < PK_BOOT_GRID_H; r++)
    for (int c = 0; c < PK_BOOT_GRID_W; c++) {
      uint32_t at = cell_ms(mode, c, r);
      if (at > ms && at < next) next = at;
    }
  return next;
}

void pk_boot_changed_rows(pk_boot_mode_t mode, uint32_t ms, int *first, int *last) {
  *first = PK_BOOT_GRID_H;
  *last = -1;
  for (int r = 0; r < PK_BOOT_GRID_H; r++)
    for (int c = 0; c < PK_BOOT_GRID_W; c++)
      if (cell_ms(mode, c, r) == ms) {
        if (r < *first) *first = r;
        if (r > *last) *last = r;
      }
}

void pk_boot_render_rows(pk_boot_mode_t mode, uint16_t *dst, int screen_w, int y0, int rows,
                         const pk_boot_layout_t *l, uint32_t ms, bool swap) {
  for (int y = y0; y < y0 + rows; y++) {
    uint16_t *line = dst + (size_t)(y - y0) * screen_w;
    for (int x = 0; x < screen_w; x++) line[x] = 0;
    int gy = y - l->y;
    if (gy < 0 || gy >= PK_BOOT_GRID_H * l->cell) continue;
    int row = gy / l->cell;
    for (int col = 0; col < PK_BOOT_GRID_W; col++) {
      uint16_t px = pk_boot_cell_color(mode, col, row, ms);
      if (!px) continue;
      if (swap) px = (uint16_t)((px << 8) | (px >> 8));
      int x0 = l->x + col * l->cell, x1 = x0 + l->cell;
      if (x0 < 0) x0 = 0;
      if (x1 > screen_w) x1 = screen_w;
      for (int x = x0; x < x1; x++) line[x] = px;
    }
  }
}

// One cycle of the tone's waveform (a sine, its octave and a little square), built once: per sample, synthesis is
// then a table read and a multiply, cheap enough to run while the core starts.
#define WAVE_BITS 10
#define WAVE_LEN (1 << WAVE_BITS)
static PK_SLOW_RAM float wave[WAVE_LEN];
static bool wave_ready;

static void build_wave(void) {
  const float two_pi = 6.28318531f;
  for (int i = 0; i < WAVE_LEN; i++) {
    float ph = two_pi * (float)i / WAVE_LEN, s = sinf(ph);
    wave[i] = 0.55f * s + 0.25f * sinf(2.0f * ph) + 0.12f * (s > 0.0f ? 1.0f : -1.0f);
  }
  wave_ready = true;
}

bool pk_boot_audio(pk_boot_mode_t mode, int16_t *out, size_t frames, uint32_t rate, uint64_t first_frame) {
  if (!wave_ready) build_wave();
  // The last tone of each sequence rings longer: the high "dan" when turning on, the "tum" when turning off.
  int last_dot = mode == PK_BOOT_ON ? 2 : 0;
  float mix[64];
  bool more = false;
  for (size_t done = 0; done < frames;) {
    size_t n = frames - done < 64 ? frames - done : 64;
    for (size_t i = 0; i < n; i++) mix[i] = 0.0f;
    uint64_t f0 = first_frame + done;
    for (int k = 0; k < 3; k++) {
      float seconds = k == last_dot ? 0.42f : 0.22f, decay_rate = k == last_dot ? 6.0f : 9.0f;
      uint64_t start = (uint64_t)dot_ms(mode, k) * rate / 1000, len = (uint64_t)(seconds * rate);
      if (f0 + n <= start) {
        more = true;
        continue;
      }
      if (f0 >= start + len) continue;
      more = true;
      // Phase as a 32-bit fixed-point fraction of a cycle; the envelope decays by a constant factor per sample.
      uint32_t step = (uint32_t)(DOT_HZ[k] / rate * 4294967296.0f);
      float decay = expf(-decay_rate / rate);
      size_t i0 = f0 < start ? (size_t)(start - f0) : 0;
      size_t i1 = f0 + n > start + len ? (size_t)(start + len - f0) : n;
      float env = expf(-decay_rate * (float)(f0 + i0 - start) / rate);
      for (size_t i = i0; i < i1; i++) {
        uint32_t since = (uint32_t)(f0 + i - start);
        float attack = since < rate / 250 ? (float)since * 250.0f / rate : 1.0f;  // 4 ms fade-in, no click
        mix[i] += 0.45f * attack * env * wave[(uint32_t)(step * since) >> (32 - WAVE_BITS)];
        env *= decay;
      }
    }
    for (size_t i = 0; i < n; i++) {
      float v = mix[i] > 1.0f ? 1.0f : (mix[i] < -1.0f ? -1.0f : mix[i]);
      out[done + i] = (int16_t)(v * 32000.0f);
    }
    done += n;
  }
  return more;
}
