// Renders Pockon's screens on the host, as the gadget would draw them, to PPM files: for checking them against the
// design previews (design/out/) without a gadget. Usage: render_ui <out dir>
#include <stdio.h>
#include <string.h>

#include "pockon/ui.h"

static void status(pk_ui_status_t *st) {
  *st = (pk_ui_status_t){.time_ok = true, .hour = 9, .min = 41, .wday = 6, .mday = 20, .mon = 11, .battery = 80,
                         .wifi = PK_WIFI_CONNECTED, .ssid = "Desktop_F8211567", .ip = "192.168.0.42", .version = "0.1.0",
                         .board = "Waveshare ESP32-S3-Touch-LCD-1.54"};
}

static const pk_ui_host_t HOST = {.status = status};
static uint16_t px[240 * 240];

static void save(pk_fb_t *fb, const char *dir, const char *name) {
  char path[256];
  snprintf(path, sizeof path, "%s/%s.ppm", dir, name);
  FILE *f = fopen(path, "wb");
  if (!f) { perror(path); return; }
  fprintf(f, "P6\n%d %d\n255\n", fb->w, fb->h);
  for (int i = 0; i < fb->w * fb->h; i++) {
    uint16_t c = fb->px[i];
    unsigned char rgb[3] = {(unsigned char)((c >> 11) * 255 / 31), (unsigned char)(((c >> 5) & 63) * 255 / 63),
                            (unsigned char)((c & 31) * 255 / 31)};
    fwrite(rgb, 1, 3, f);
  }
  fclose(f);
}

static void tap(int x, int y, uint32_t t) { pk_ui_touch(true, x, y, t), pk_ui_touch(false, 0, 0, t + 50); }

int main(int argc, char **argv) {
  const char *dir = argc > 1 ? argv[1] : ".";
  pk_fb_t fb;
  pk_fb_init(&fb, px, 240, 240);
  pk_ui_init(&HOST, 70, 60, true);
  const char *names[] = {"home", "apps1", "apps2", "settings", "wifi", "brightness", "volume", "about", "power",
                         "stopwatch", "timer", "pomodoro", "notices", "assistant"};
  for (size_t i = 0; i < sizeof names / sizeof names[0]; i++) {
    pk_ui_open(names[i], 0);
    pk_ui_draw(&fb, 0);
    save(&fb, dir, names[i]);
  }
  // Running states, driven by taps as a person would.
  pk_ui_open("pomodoro", 0), pk_ui_draw(&fb, 0), tap(170, 190, 1000);
  pk_ui_draw(&fb, 1000 + 400000), save(&fb, dir, "pomodoro-running");
  pk_ui_open("stopwatch", 0), pk_ui_draw(&fb, 0), tap(170, 190, 2000), pk_ui_draw(&fb, 30000), tap(60, 190, 30000);
  pk_ui_draw(&fb, 134370), save(&fb, dir, "stopwatch-running");
  pk_ui_open("home", 0), pk_ui_draw(&fb, 401000), save(&fb, dir, "home-card");
  pk_ui_open("settings", 0), pk_ui_draw(&fb, 0);
  pk_ui_touch(true, 120, 200, 0), pk_ui_touch(true, 120, 150, 50), pk_ui_touch(true, 120, 80, 100);
  pk_ui_draw(&fb, 100), save(&fb, dir, "settings-scrolled"), pk_ui_touch(false, 0, 0, 150);
  return 0;
}
