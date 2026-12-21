// Pockon's screens: Home, the app pages, Settings and the default apps, drawn with the design system.
// Portable C: the board port feeds touch, buttons and time, and gives the UI a few services (brightness, volume,
// sound, power). The same code runs on the host to render the screens for tests.
#pragma once
#include <stdbool.h>
#include <stdint.h>

#include "pockon/gfx.h"

typedef enum { PK_WIFI_NONE, PK_WIFI_CONNECTING, PK_WIFI_CONNECTED, PK_WIFI_FAILED } pk_wifi_state_t;

typedef struct {
  bool time_ok;  // false until the clock was set from the network
  int hour, min, sec, wday, mday, mon;  // wday 0 = Sunday, mon 0 = January
  int battery;   // 0..100, -1 when unknown
  bool charging;
  pk_wifi_state_t wifi;
  char ssid[33];
  char ip[16];
  char wifi_why[64];  // why the last try failed, in words
  const char *version, *board;
} pk_ui_status_t;

typedef enum {
  PK_SOUND_CLICK,  // a tap that did something (when touch sounds are on)
  PK_SOUND_TICK,   // the new volume, while changing it
  PK_SOUND_DONE,   // a timer phase ended
  PK_SOUND_ALARM,  // the timer rang
} pk_sound_t;
typedef enum { PK_BTN_BACK, PK_BTN_HOME } pk_button_t;

typedef struct {
  void (*status)(pk_ui_status_t *st);
  void (*set_brightness)(int pct);
  void (*set_volume)(int pct);
  void (*sound)(pk_sound_t s);
  void (*power_off)(void);
  void (*save)(const char *key, int value);  // remembers a setting across restarts
} pk_ui_host_t;

void pk_ui_init(const pk_ui_host_t *host, int brightness, int volume, bool touch_sounds);
void pk_ui_touch(bool down, int x, int y, uint32_t now_ms);  // every poll: down with the point, or up
void pk_ui_button(pk_button_t b, uint32_t now_ms);
bool pk_ui_tick(uint32_t now_ms);  // true when what the screen shows changed
void pk_ui_draw(pk_fb_t *fb, uint32_t now_ms);

// For tests and previews: open a screen by name ("home", "apps1", "settings", "stopwatch"...).
bool pk_ui_open(const char *name, uint32_t now_ms);
