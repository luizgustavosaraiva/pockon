// Pockon boot screen: the logo lights up on a black screen, the P first, then the three signal dots, each with a
// tone ("tum, dan, dan"). Everything is computed, nothing is stored as video: an update only touches the rows that
// changed, and the tones are synthesized on the fly. The mark is the same 8 x 10 grid as assets/brand/build.py.
#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define PK_BOOT_GRID_W 8
#define PK_BOOT_GRID_H 10
#define PK_BOOT_END_MS 3400  // the animation is over; the core may show its first screen from here on

// Where the mark goes on a screen: whole pixels per cell, centered on whole pixels.
typedef struct {
  int x, y;  // top-left pixel of the grid
  int cell;  // pixels per cell
} pk_boot_layout_t;

// The mark takes half the screen height: 12 px cells on a 240 x 240 screen.
pk_boot_layout_t pk_boot_layout(int screen_w, int screen_h);

// The color of a grid cell at a moment of the animation, as RGB565. 0 means not lit (black).
uint16_t pk_boot_cell_color(int col, int row, uint32_t ms);

// The next moment after `ms` when the picture changes, or UINT32_MAX when it no longer will. A port redraws only then.
uint32_t pk_boot_next_change(uint32_t ms);

// Fills `rows` screen rows starting at `y0` (each `screen_w` pixels) for the moment `ms`. `swap` writes the two bytes
// of each pixel swapped, which SPI panels such as the ST7789 expect.
void pk_boot_render_rows(uint16_t *dst, int screen_w, int y0, int rows, const pk_boot_layout_t *layout, uint32_t ms,
                         bool swap);

// The grid rows that light up exactly at `ms` (first..last), so a port sends only those to the panel. first > last
// when nothing changes then.
void pk_boot_changed_rows(uint32_t ms, int *first, int *last);

// Fills `frames` mono samples of the boot sound, starting `first_frame` samples after the animation started.
// Returns false once the sound is over (the samples are then silence).
bool pk_boot_audio(int16_t *out, size_t frames, uint32_t rate, uint64_t first_frame);
