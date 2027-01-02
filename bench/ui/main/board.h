// What changes from one board to another (docs/adding-a-board.md): the panel, its light, touch, the battery, the
// buttons and turning off. main.c does the rest the same way on every board: the core's screens, sound, Wi-Fi,
// the service, saving power and the debug console. One board_<id>.c is built, picked by POCKON_BOARD (CMakeLists.txt).
//
// The core lays its screens out for BOARD_PANEL (pockon/layout.h) and draws them at the panel's own resolution: a
// board only says what its screen is and sends the rows it is given.
#pragma once
#include <stdbool.h>
#include <stdint.h>

#include "driver/i2c_master.h"
#include "pockon/layout.h"

extern const pk_panel_t BOARD_PANEL;   // the screen: boards/*/board.json "screen"
// The picture is drawn in strips of this many even rows, two of them in the internal RAM: one is drawn while the other goes out. Fewer
// rows leave more RAM free and take longer: measured on each board (docs/memory.md, `strip <rows>` on the console).
extern const int BOARD_STRIP;
extern const char *const BOARD_TITLE;  // for people: "Waveshare ESP32-S3-Touch-LCD-1.54"
extern const char *const BOARD_MODEL;  // boards/*/board.json "id": picks the board's file in each release

// Where the screen's x (right), y (up) and z (out of the glass) are on the motion sensor: 1 x, 2 y, 3 z, negative flips, as boards/*/board.json "axes". All 0: the board has none.
extern const int8_t BOARD_MOTION[3];

// The speaker's codec (an ES8311 on every board) and its amplifier; and the microphones' (an ES7210, MIC1 on the left),
// or `mic_on_speaker`: the microphone is on the ES8311 too, on the left.
typedef struct {
  int mclk, bclk, ws, dout, din, pa;
  float pa_voltage;
  bool mic_on_speaker;
} board_audio_t;
extern const board_audio_t BOARD_AUDIO;

// The PWR button, as the core sees it.
typedef enum { PWR_NONE, PWR_SHORT, PWR_LONG } pwr_event_t;

void board_early(void);                             // first thing at start: what keeps the power on, the buttons
i2c_master_bus_handle_t board_init(void);           // the I2C bus and the panel, dark and blank
// The columns x0..x1 of the rows y0..y0+rows of the picture changed: show them. `px` is the start of the first of those
// rows, each as wide as the panel, RGB565 little-endian; x0 and x1 are even.
// When y0 is odd the row before is there too, and when the end is odd the row after, for a panel that takes only even
// ones. It may return with the last rows still on their way, not needing `px` any more.
void board_send(const uint16_t *px, int y0, int rows, int x0, int x1);
void board_light(int pct);                          // the screen's light, 0 = dark
// The panel sleeps or wakes. Waking returns true when the panel lost its picture: the whole frame is sent again.
bool board_panel_sleep(bool sleep);
void board_touch_init(void);
bool board_touch(int *x, int *y);                   // a finger, in the core's pixels
bool board_touch_dark(void);                        // read touch with the screen off (a touch chip with a line)
void board_battery_init(void);
void board_battery_update(void);                    // every few seconds
int board_battery(void);                            // 0..100, -1 when unknown
bool board_charging(void);
bool board_external_power(void);                    // a cable: charging or full
bool board_boot_down(void);                         // BOOT pressed now
extern const bool BOARD_KEYS;                       // it has PLUS too: PLUS and BOOT move through the screens (pk_ui_key)
bool board_plus_down(void);                         // PLUS pressed now; false on a board without it
pwr_event_t board_pwr(uint32_t now_ms, bool *busy); // `busy`: a press is going on (the loop watches closely)
void board_sleep_pins(void);                        // what to hold and what wakes the chip while dozing
void board_off(void);                               // turns the gadget off; returns never
