#include "pockon/boot.h"

#include <math.h>

// The mark, row by row: P = letter, 1/2/3 = signal dots from the P outwards. Same grid as assets/brand/build.py.
static const char GRID[PK_BOOT_GRID_H][PK_BOOT_GRID_W + 1] = {
    "....1...", "......2.", "PPPPP...", "PPPPPP.3", "PP..PP..",
    "PP..PP..", "PPPPPP..", "PPPPP...", "PP......", "PP......",
};

#define RGB565(r, g, b) (uint16_t)((((r) >> 3) << 11) | (((g) >> 2) << 5) | ((b) >> 3))
static const uint16_t PAPER = RGB565(0xF4, 0xF4, 0xF2);
static const uint16_t DOT_COLOR[3] = {RGB565(0xFF, 0xC2, 0x0E), RGB565(0xFF, 0x5A, 0x1F), RGB565(0xE5, 0x24, 0x1B)};

// Timeline, in milliseconds from the start.
#define P_START_MS 450  // the P scans in one grid row at a time...
#define P_ROW_MS 35     // ...35 ms apart
static const uint32_t DOT_MS[3] = {1050, 1300, 1550};
// The tones: "tum" (G4), "dan" (C5), "dan" higher (G5), which also rings longer.
static const float TONE_HZ[3] = {392.0f, 523.25f, 783.99f};
static const float TONE_S[3] = {0.22f, 0.22f, 0.42f};
static const float TONE_DECAY[3] = {9.0f, 9.0f, 6.0f};

pk_boot_layout_t pk_boot_layout(int screen_w, int screen_h) {
  int cell = screen_h / (2 * PK_BOOT_GRID_H);
  if (cell < 1) cell = 1;
  pk_boot_layout_t l = {(screen_w - PK_BOOT_GRID_W * cell) / 2, (screen_h - PK_BOOT_GRID_H * cell) / 2, cell};
  return l;
}

static uint32_t cell_on_ms(int col, int row) {
  char c = GRID[row][col];
  if (c == 'P') return P_START_MS + (uint32_t)row * P_ROW_MS;
  if (c >= '1' && c <= '3') return DOT_MS[c - '1'];
  return UINT32_MAX;
}

uint16_t pk_boot_cell_color(int col, int row, uint32_t ms) {
  if (col < 0 || row < 0 || col >= PK_BOOT_GRID_W || row >= PK_BOOT_GRID_H) return 0;
  if (ms < cell_on_ms(col, row)) return 0;
  char c = GRID[row][col];
  return c == 'P' ? PAPER : DOT_COLOR[c - '1'];
}

uint32_t pk_boot_next_change(uint32_t ms) {
  uint32_t next = UINT32_MAX;
  for (int r = 0; r < PK_BOOT_GRID_H; r++)
    for (int c = 0; c < PK_BOOT_GRID_W; c++) {
      uint32_t on = cell_on_ms(c, r);
      if (on > ms && on < next) next = on;
    }
  return next;
}

void pk_boot_render_rows(uint16_t *dst, int screen_w, int y0, int rows, const pk_boot_layout_t *l, uint32_t ms,
                         bool swap) {
  for (int y = y0; y < y0 + rows; y++) {
    uint16_t *line = dst + (size_t)(y - y0) * screen_w;
    for (int x = 0; x < screen_w; x++) line[x] = 0;
    int gy = y - l->y;
    if (gy < 0 || gy >= PK_BOOT_GRID_H * l->cell) continue;
    int row = gy / l->cell;
    for (int col = 0; col < PK_BOOT_GRID_W; col++) {
      uint16_t px = pk_boot_cell_color(col, row, ms);
      if (!px) continue;
      if (swap) px = (uint16_t)((px << 8) | (px >> 8));
      int x0 = l->x + col * l->cell, x1 = x0 + l->cell;
      if (x0 < 0) x0 = 0;
      if (x1 > screen_w) x1 = screen_w;
      for (int x = x0; x < x1; x++) line[x] = px;
    }
  }
}

void pk_boot_changed_rows(uint32_t ms, int *first, int *last) {
  *first = PK_BOOT_GRID_H;
  *last = -1;
  for (int r = 0; r < PK_BOOT_GRID_H; r++)
    for (int c = 0; c < PK_BOOT_GRID_W; c++)
      if (cell_on_ms(c, r) == ms) {
        if (r < *first) *first = r;
        if (r > *last) *last = r;
      }
}

// One cycle of the tone's waveform (a sine, its octave and a little square), built once: per sample, synthesis is
// then a table read and a multiply, cheap enough to run while the core starts.
#define WAVE_BITS 10
#define WAVE_LEN (1 << WAVE_BITS)
static float wave[WAVE_LEN];
static bool wave_ready;

static void build_wave(void) {
  const float two_pi = 6.28318531f;
  for (int i = 0; i < WAVE_LEN; i++) {
    float ph = two_pi * (float)i / WAVE_LEN, s = sinf(ph);
    wave[i] = 0.55f * s + 0.25f * sinf(2.0f * ph) + 0.12f * (s > 0.0f ? 1.0f : -1.0f);
  }
  wave_ready = true;
}

bool pk_boot_audio(int16_t *out, size_t frames, uint32_t rate, uint64_t first_frame) {
  if (!wave_ready) build_wave();
  float mix[64];
  bool more = false;
  for (size_t done = 0; done < frames;) {
    size_t n = frames - done < 64 ? frames - done : 64;
    for (size_t i = 0; i < n; i++) mix[i] = 0.0f;
    uint64_t f0 = first_frame + done;
    for (int k = 0; k < 3; k++) {
      uint64_t start = (uint64_t)DOT_MS[k] * rate / 1000, len = (uint64_t)(TONE_S[k] * rate);
      if (f0 + n <= start) {
        more = true;
        continue;
      }
      if (f0 >= start + len) continue;
      more = true;
      // Phase as a 32-bit fixed-point fraction of a cycle; the envelope decays by a constant factor per sample.
      uint32_t step = (uint32_t)(TONE_HZ[k] / rate * 4294967296.0f);
      float decay = expf(-TONE_DECAY[k] / rate);
      size_t i0 = f0 < start ? (size_t)(start - f0) : 0;
      size_t i1 = f0 + n > start + len ? (size_t)(start + len - f0) : n;
      float env = expf(-TONE_DECAY[k] * (float)(f0 + i0 - start) / rate);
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
