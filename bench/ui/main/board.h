// What changes from one board to another (docs/adding-a-board.md): the panel, its light, touch, the battery, the
// buttons and turning off. main.c does the rest the same way on every board: the core's screens, sound, Wi-Fi,
// the service, saving power and the debug console. One board_<id>.c is built, picked by POCKON_BOARD (CMakeLists.txt).
//
// The core draws 240 x 240 (UI_W x UI_H). A board with a bigger panel shows that picture scaled up; a round one,
// inside its circle.
#pragma once
#include <stdbool.h>
#include <stdint.h>

#include "driver/i2c_master.h"

#define UI_W 240
#define UI_H 240

extern const char *const BOARD_TITLE;  // for people: "Waveshare ESP32-S3-Touch-LCD-1.54"
extern const char *const BOARD_MODEL;  // boards/*/board.json "id": picks the board's file in each release

// The speaker's codec (an ES8311 on both boards) and its amplifier.
typedef struct {
  int mclk, bclk, ws, dout, pa;
  float pa_voltage;
} board_audio_t;
extern const board_audio_t BOARD_AUDIO;

// The PWR button, as the core sees it.
typedef enum { PWR_NONE, PWR_SHORT, PWR_LONG } pwr_event_t;

void board_early(void);                             // first thing at start: what keeps the power on, the buttons
i2c_master_bus_handle_t board_init(void);           // the I2C bus and the panel, dark and blank
// Rows y0..y0+rows of the core's picture (UI_W x UI_H, RGB565 little-endian) changed: show them. A board that scales
// may read the rows around them.
void board_send(const uint16_t *picture, int y0, int rows);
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
pwr_event_t board_pwr(uint32_t now_ms, bool *busy); // `busy`: a press is going on (the loop watches closely)
void board_sleep_pins(void);                        // what to hold and what wakes the chip while dozing
void board_off(void);                               // turns the gadget off; returns never
