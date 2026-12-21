#include "workload.h"

#define W 240
#define H 240

// A 5x7 font of 16 glyphs, in rodata (in the plugin it lives in PSRAM; in the firmware, in flash).
static const uint8_t font[16][7] = {
  {14,17,19,21,25,17,14},{4,12,4,4,4,4,14},{14,17,1,2,4,8,31},{31,2,4,2,1,17,14},
  {2,6,10,18,31,2,2},{31,16,30,1,1,17,14},{6,8,16,30,17,17,14},{31,1,2,4,8,8,8},
  {14,17,17,14,17,17,14},{14,17,17,15,1,2,12},{14,17,17,31,17,17,17},{30,17,17,30,17,17,30},
  {14,17,16,16,16,17,14},{30,17,17,17,17,17,30},{31,16,16,30,16,16,31},{31,16,16,30,16,16,16},
};

static const uint32_t font_weight[16] = {3,1,4,1,5,9,2,6,5,3,5,8,9,7,9,3};

static void glyph(uint16_t *fb, int x, int y, int k, uint16_t c) {
  for (int r = 0; r < 7; r++)
    for (int b = 0; b < 5; b++)
      if (font[k & 15][r] & (16 >> b)) {
        int px = x + b * 2, py = y + r * 2;
        if (px >= 0 && py >= 0 && px + 1 < W && py + 1 < H) {
          fb[py * W + px] = c; fb[py * W + px + 1] = c; fb[(py + 1) * W + px] = c; fb[(py + 1) * W + px + 1] = c;
        }
      }
}

static void circle(uint16_t *fb, int cx, int cy, int r, uint16_t c) {
  for (int y = -r; y <= r; y++)
    for (int x = -r; x <= r; x++)
      if (x * x + y * y <= r * r) {
        int px = cx + x, py = cy + y;
        if (px >= 0 && py >= 0 && px < W && py < H) fb[py * W + px] = c;
      }
}

uint32_t bench_frame(const bench_api_t *api, uint16_t *fb, uint32_t n) {
  // gradient background
  for (int y = 0; y < H; y++) {
    uint16_t c = (uint16_t)(((y + n) & 31) << 11 | ((y / 4) & 63) << 5 | 8);
    for (int x = 0; x < W; x++) fb[y * W + x] = c;
  }
  // an agent "face": head, eyes and mouth, which move with n
  circle(fb, 120, 100, 50, 0xFFE0);
  circle(fb, 100, 90, 8 + (int)(n % 3), 0x0000);
  circle(fb, 140, 90, 8 + (int)(n % 3), 0x0000);
  for (int x = 95; x < 145; x++) fb[(125 + (int)(n % 5)) * W + x] = 0xF800;
  // two buttons through the core (crosses the plugin → core boundary)
  for (int i = 0; i < 8; i++) api->fill(fb, 20 + i * 4, 170, 90, 44, (uint16_t)(0x07E0 + i));
  for (int i = 0; i < 8; i++) api->fill(fb, 130 + i, 170, 90, 44, (uint16_t)(0x001F + i));
  // three lines of text
  for (int l = 0; l < 3; l++)
    for (int k = 0; k < 18; k++) glyph(fb, 6 + k * 13, 4 + l * 16, (int)(k + l + n), 0xFFFF);
  // checksum: both paths must give the same result
  uint32_t s = 0;
  for (int i = 0; i < W * H; i += 97) s = s * 31 + fb[i];
  return s;
}

// CPU workload: a table-driven CRC-32 over generated data, like decoding or checking a packet.
static uint32_t crc_table[256];
static int table_ready;

uint32_t bench_compute(uint32_t n) {
  if (!table_ready) {
    for (uint32_t i = 0; i < 256; i++) {
      uint32_t c = i;
      for (int k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320u ^ (c >> 1) : c >> 1;
      crc_table[i] = c;
    }
    table_ready = 1;
  }
  uint32_t crc = 0xFFFFFFFFu, x = n * 2654435761u;
  for (uint32_t i = 0; i < 20000; i++) {
    x ^= x << 13; x ^= x >> 17; x ^= x << 5;
    crc = crc_table[(crc ^ x) & 0xFF] ^ (crc >> 8);
    crc += font_weight[(x >> 8) & 15];
  }
  return ~crc;
}
