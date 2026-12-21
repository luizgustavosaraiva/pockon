// Pockon's firmware for the ESP32-S3 boards (board.h; the board is picked at build time): the boot, then Home, the
// apps and Settings from gadget/src/ui.c, with touch, the buttons, brightness, volume, sounds, the battery, Wi-Fi and
// the service. PWR: a press goes back, holding it turns the gadget off. BOOT: a press goes Home. A debug build (any build of
// your own) also takes commands on the USB serial port: screenshots, opening screens, taps, drags and the buttons
// (docs/debug.md, bench/tools/pockon.py). A release leaves the console out.
#include <math.h>
#include <stdio.h>
#include <string.h>
#include <sys/time.h>
#include <time.h>

#include "driver/gpio.h"
#include "driver/i2c_master.h"
#include "driver/i2s_std.h"
#include "driver/usb_serial_jtag.h"
#include "driver/usb_serial_jtag_vfs.h"
#include "esp_codec_dev.h"
#include "esp_codec_dev_defaults.h"
#include "esp_event.h"
#include "esp_heap_caps.h"
#include "esp_netif.h"
#include "esp_netif_sntp.h"
#include "esp_pm.h"
#include "esp_sleep.h"
#include "esp_timer.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "nvs.h"
#include "nvs_flash.h"
#include "pockon/boot.h"
#include "pockon/ui.h"
#include "esp_app_desc.h"
#include "board.h"
#include "net.h"
#include "pockon/cloud.h"
#include "pockon/sound.h"
#include "port.h"
#include "qrcode.h"

// The version is the release's (CMakeLists.txt: POCKON_VERSION at build time); the board's name and id come from
// board_<id>.c.
#define VERSION (esp_app_get_description()->version)
#define LCD_W UI_W
#define LCD_H UI_H
#define BAND_ROWS 24  // rows sent to the panel at a time
#define RATE 16000
#define TZ "<-03>3"   // Brasília time; a setting later

static uint16_t *frame;           // what is drawn
static uint64_t shown[LCD_H];     // a fingerprint of each row the panel shows
static bool send_all;             // the panel woke without its picture: the next frame goes whole
static i2c_master_bus_handle_t i2c;
static esp_codec_dev_handle_t speaker;
static int volume = 60, brightness = 70;

static uint32_t now_ms(void) { return (uint32_t)(esp_timer_get_time() / 1000); }
static void fast(bool on);  // the processor at full speed while on (see "saving power")

// ---------------------------------------------------------------- settings

static int setting(const char *key, int fallback) {
  nvs_handle_t h;
  int32_t v = fallback;
  if (nvs_open("pockon", NVS_READONLY, &h) == ESP_OK) {
    nvs_get_i32(h, key, &v);
    nvs_close(h);
  }
  return v;
}

static void save_setting(const char *key, int value) {
  nvs_handle_t h;
  if (nvs_open("pockon", NVS_READWRITE, &h) != ESP_OK) return;
  nvs_set_i32(h, key, value);
  nvs_commit(h);
  nvs_close(h);
}

// ---------------------------------------------------------------- display

// FNV-1a over a row: two rows with the same fingerprint are taken as the same picture.
static uint64_t row_print(const uint16_t *row) {
  uint64_t h = 1469598103934665603ULL;
  const uint32_t *p = (const uint32_t *)row;
  for (int i = 0; i < LCD_W / 2; i++) h = (h ^ p[i]) * 1099511628211ULL;
  return h;
}

// Sends only the rows that changed since the last frame, in bands. Returns the rows sent.
static int push_frame(bool all) {
  if (send_all) all = true, send_all = false;
  static uint64_t now_print[LCD_H];
  for (int y = 0; y < LCD_H; y++) now_print[y] = row_print(frame + y * LCD_W);
  int count = 0;
  for (int y = 0; y < LCD_H;) {
    if (!all && now_print[y] == shown[y]) {
      y++;
      continue;
    }
    int rows = 1;
    while (y + rows < LCD_H && rows < BAND_ROWS && (all || now_print[y + rows] != shown[y + rows])) rows++;
    board_send(frame, y, rows);
    memcpy(shown + y, now_print + y, rows * sizeof shown[0]);
    y += rows, count += rows;
  }
  return count;
}

static void backlight(int pct) { board_light(pct); }
static void set_brightness(int pct) { backlight(pct); }

// ---------------------------------------------------------------- sound

static QueueHandle_t sounds;

static void audio_init(void) {
  i2s_chan_handle_t tx;
  i2s_chan_config_t chan = I2S_CHANNEL_DEFAULT_CONFIG(I2S_NUM_0, I2S_ROLE_MASTER);
  chan.auto_clear = true;
  ESP_ERROR_CHECK(i2s_new_channel(&chan, &tx, NULL));
  i2s_std_config_t std = {
      .clk_cfg = I2S_STD_CLK_DEFAULT_CONFIG(RATE),
      .slot_cfg = I2S_STD_PHILIPS_SLOT_DEFAULT_CONFIG(I2S_DATA_BIT_WIDTH_16BIT, I2S_SLOT_MODE_STEREO),
      .gpio_cfg = {.mclk = BOARD_AUDIO.mclk, .bclk = BOARD_AUDIO.bclk, .ws = BOARD_AUDIO.ws, .dout = BOARD_AUDIO.dout,
                   .din = I2S_GPIO_UNUSED},
  };
  std.clk_cfg.mclk_multiple = I2S_MCLK_MULTIPLE_256;
  ESP_ERROR_CHECK(i2s_channel_init_std_mode(tx, &std));
  audio_codec_i2s_cfg_t i2s_cfg = {.port = I2S_NUM_0, .tx_handle = tx};
  audio_codec_i2c_cfg_t i2c_cfg = {.port = I2C_NUM_0, .addr = ES8311_CODEC_DEFAULT_ADDR, .bus_handle = i2c};
  es8311_codec_cfg_t es8311 = {.ctrl_if = audio_codec_new_i2c_ctrl(&i2c_cfg), .gpio_if = audio_codec_new_gpio(),
                               .codec_mode = ESP_CODEC_DEV_WORK_MODE_DAC, .pa_pin = BOARD_AUDIO.pa, .use_mclk = true,
                               .hw_gain = {.pa_voltage = BOARD_AUDIO.pa_voltage, .codec_dac_voltage = 3.3}};
  esp_codec_dev_cfg_t cfg = {.dev_type = ESP_CODEC_DEV_TYPE_OUT, .codec_if = es8311_codec_new(&es8311),
                             .data_if = audio_codec_new_i2s_data(&i2s_cfg)};
  speaker = esp_codec_dev_new(&cfg);
}

// The codec takes 0..100 on a decibel scale; the setting maps onto its useful part, and 0 is silence.
// The setting (0..100) as the codec's volume: 100 is the codec at full, as "find the gadget" needs.
static int codec_volume(int pct) { return pct ? 40 + pct * 60 / 100 : 0; }

// The codec and its amplifier stay on while sounds come close together and turn off 3 s after the last one. Turning
// them on takes a moment: 80 ms of silence go first, or the start of a short click is lost.
enum { CHUNK = RATE / 100 };
static SemaphoreHandle_t audio_lock;
static bool codec_open;

static void write_mono(const int16_t *mono) {
  static int16_t stereo[CHUNK * 2];
  for (int i = 0; i < CHUNK; i++) stereo[2 * i] = stereo[2 * i + 1] = mono[i];
  esp_codec_dev_write(speaker, stereo, sizeof stereo);
}

static bool codec_on(int vol) {
  if (!codec_open) {
    esp_codec_dev_sample_info_t fmt = {.bits_per_sample = 16, .channel = 2, .sample_rate = RATE};
    if (esp_codec_dev_open(speaker, &fmt) != ESP_CODEC_DEV_OK) return false;
    codec_open = true;
    esp_codec_dev_set_out_vol(speaker, codec_volume(vol));
    static const int16_t quiet[CHUNK];
    for (int i = 0; i < 8; i++) write_mono(quiet);
  }
  esp_codec_dev_set_out_vol(speaker, codec_volume(vol));
  return true;
}

static void codec_off(void) {
  if (codec_open) esp_codec_dev_close(speaker), codec_open = false;
}

static void play_sound(pk_sound_t s, int vol) {
  static int16_t mono[CHUNK];
  if (!vol) return;
  xSemaphoreTake(audio_lock, portMAX_DELAY);
  fast(true);
  if (codec_on(vol)) {
    uint64_t f = 0;
    for (bool more = true; more; f += CHUNK) {
      more = pk_sound_audio(s, mono, CHUNK, RATE, f);
      write_mono(mono);
    }
  }
  fast(false);
  xSemaphoreGive(audio_lock);
}

static void sound_task(void *arg) {
  pk_sound_t s;
  for (;;) {
    if (xQueueReceive(sounds, &s, codec_open ? pdMS_TO_TICKS(3000) : portMAX_DELAY)) {
      play_sound(s, pk_sound_loud(s) ? 100 : volume);
    } else {
      xSemaphoreTake(audio_lock, portMAX_DELAY);
      codec_off();
      xSemaphoreGive(audio_lock);
    }
  }
}

static void ui_sound(pk_sound_t s) { xQueueSend(sounds, &s, 0); }

static void set_volume(int pct) { volume = pct; }

// ---------------------------------------------------------------- debug console over USB (docs/debug.md)

// Debug builds only (a build of your own; the releases leave it out): the USB serial port takes one command a line
// and answers it, so a person or a tool drives the gadget as a finger would.
//   shot                      what the panel shows: "SHOT 240 240", RGB565 in base64 lines, "SHOT END"
//   open <screen>             opens a screen by name ("OK open" or "ERR no screen <name>")
//   tap <x> <y>               a short touch there
//   drag <x1> <y1> <x2> <y2> [ms]   a finger moved from one point to another (scrolls, swipes pages); 300 ms by default
//   press home|back           the BOOT and PWR buttons' short press
//   state                     "STATE <screen> on|dim|off"
// Touch and buttons go through the same paths as the real ones: with the screen off the first one only lights it.
// Each answer comes after the frame it caused is on the panel, so a "shot" right after shows it.
static SemaphoreHandle_t frame_lock;
#if POCKON_DEBUG
typedef struct {
  char op;  // o open, t tap or drag, p press, s state
  int x0, y0, x1, y1, ms;
  char name[24];
} cmd_t;
static QueueHandle_t cmds;  // from the console, applied by the main loop

static void dump_screen(const uint16_t *src) {  // the frame: after each push it is what the panel shows
  static const char B64[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  xSemaphoreTake(frame_lock, portMAX_DELAY);
  const uint8_t *p = (const uint8_t *)src;
  size_t n = LCD_W * LCD_H * sizeof(uint16_t);
  printf("SHOT %d %d\n", LCD_W, LCD_H);
  char line[97];
  for (size_t i = 0; i < n;) {
    int k = 0;
    for (int j = 0; j < 24 && i < n; j++, i += 3) {  // 72 bytes a line; n is a multiple of 3 (115200)
      uint32_t v = p[i] << 16 | p[i + 1] << 8 | p[i + 2];
      line[k++] = B64[v >> 18], line[k++] = B64[(v >> 12) & 63], line[k++] = B64[(v >> 6) & 63],
      line[k++] = B64[v & 63];
    }
    line[k] = 0;
    puts(line);
  }
  printf("SHOT END\n");
  fflush(stdout);
  xSemaphoreGive(frame_lock);
}

static bool in_screen(int x, int y) { return x >= 0 && x < LCD_W && y >= 0 && y < LCD_H; }

static void run_command(char *line) {
  cmd_t c = {0};
  char word[12] = "", arg[24] = "";
  int n = sscanf(line, "%11s %23s", word, arg);
  if (n < 1) return;
  if (!strcmp(word, "shot")) {
    dump_screen(frame);
    return;
  } else if (!strcmp(word, "open") && n == 2) {
    c.op = 'o', snprintf(c.name, sizeof c.name, "%s", arg);
  } else if (!strcmp(word, "tap") && sscanf(line, "tap %d %d", &c.x0, &c.y0) == 2 && in_screen(c.x0, c.y0)) {
    c.op = 't', c.x1 = c.x0, c.y1 = c.y0, c.ms = 60;
  } else if (!strcmp(word, "drag")) {
    c.ms = 300;
    int k = sscanf(line, "drag %d %d %d %d %d", &c.x0, &c.y0, &c.x1, &c.y1, &c.ms);
    if (k < 4 || !in_screen(c.x0, c.y0) || !in_screen(c.x1, c.y1) || c.ms < 30 || c.ms > 5000) {
      printf("ERR drag x1 y1 x2 y2 [ms]: points inside %dx%d, 30 to 5000 ms\n", LCD_W, LCD_H);
      return;
    }
    c.op = 't';
  } else if (!strcmp(word, "press") && (!strcmp(arg, "home") || !strcmp(arg, "back"))) {
    c.op = 'p', c.x0 = !strcmp(arg, "home") ? PK_BTN_HOME : PK_BTN_BACK;
  } else if (!strcmp(word, "state")) {
    c.op = 's';
  } else {
    printf("ERR unknown \"%s\": shot, open <screen>, tap x y, drag x1 y1 x2 y2 [ms], press home|back, state\n", line);
    return;
  }
  if (xQueueSend(cmds, &c, 0) != pdTRUE) printf("ERR busy: wait for the last answer\n");
}

static void console_task(void *arg) {
  char line[64];
  int n = 0;
  for (;;) {
    uint8_t ch;
    if (usb_serial_jtag_read_bytes(&ch, 1, portMAX_DELAY) != 1) continue;
    if (ch == '\n' || ch == '\r') {
      line[n] = 0;
      if (n) run_command(line);
      n = 0;
    } else if (n < (int)sizeof line - 1) {
      line[n++] = (char)ch;
    }
  }
}

static void console_init(void) {
  cmds = xQueueCreate(4, sizeof(cmd_t));
  usb_serial_jtag_driver_config_t c = USB_SERIAL_JTAG_DRIVER_CONFIG_DEFAULT();
  if (usb_serial_jtag_driver_install(&c) != ESP_OK) return;
  usb_serial_jtag_vfs_use_driver();  // printf through the driver too, so the two never mix
  xTaskCreatePinnedToCore(console_task, "console", 3072, NULL, 3, NULL, 0);
  printf("UI debug console on: shot, open, tap, drag, press, state (docs/debug.md)\n");
}

// The finger a "tap" or "drag" moves, one step each pass of the main loop; then the answer, after the next frame.
static struct {
  bool on;
  cmd_t c;
  uint32_t start;
} finger;
static const char *answer;  // printed after this pass's frame

// Takes the next command when the last one is done; false while the finger is down (the real touch waits).
static bool debug_step(uint32_t now) {
  if (finger.on) {
    uint32_t t = now - finger.start;
    if (t > (uint32_t)finger.c.ms) {
      pk_ui_touch(false, 0, 0, now);
      finger.on = false, answer = finger.c.x0 == finger.c.x1 && finger.c.y0 == finger.c.y1 ? "OK tap" : "OK drag";
      return true;
    }
    int x = finger.c.x0 + (finger.c.x1 - finger.c.x0) * (int)t / finger.c.ms;
    int y = finger.c.y0 + (finger.c.y1 - finger.c.y0) * (int)t / finger.c.ms;
    pk_ui_touch(true, x, y, now);
    return false;
  }
  if (answer) return true;
  cmd_t c;
  if (!xQueueReceive(cmds, &c, 0)) return true;
  static char out[48];
  switch (c.op) {
    case 'o':
      if (pk_ui_open(c.name, now)) answer = "OK open";
      else snprintf(out, sizeof out, "ERR no screen %s", c.name), answer = out;
      break;
    case 'p':
      pk_ui_button((pk_button_t)c.x0, now), answer = "OK press";
      break;
    case 's': {
      pk_screen_t l = pk_ui_screen_state();
      snprintf(out, sizeof out, "STATE %s %s", pk_ui_screen_name(),
               l == PK_SCREEN_ON ? "on" : l == PK_SCREEN_DIM ? "dim" : "off");
      answer = out;
      break;
    }
    case 't':
      finger.on = true, finger.c = c, finger.start = now;
      pk_ui_touch(true, c.x0, c.y0, now);
      return false;
  }
  return true;
}

static void debug_answer(void) {
  if (answer) printf("%s\n", answer), fflush(stdout), answer = NULL;
}
#else
static void console_init(void) {}
#endif

// ---------------------------------------------------------------- saving power (docs/power.md)

// The core decides (gadget/src/ui.c), this applies. The processor runs between 80 and 240 MHz and goes fast only to
// draw and play. With the screen off on the battery the chip dozes (light sleep): the Wi-Fi wakes every few beacons to
// hear the service, so a request from the dashboard still arrives, and a button wakes it at once. The pins that must
// not change during sleep (the battery latch, the panel, the amplifier, the I2C bus, the touch reset) are held.
static esp_pm_lock_handle_t awake_lock, fast_lock;
static volatile bool screen_dark;  // the panel sleeps: nothing is drawn or sent, touch is not read
static int light_after_push = -1;  // the backlight to turn on once the first frame after waking is on the panel

static void pm_init(void) {
  esp_pm_config_t pm = {.max_freq_mhz = 240, .min_freq_mhz = 80, .light_sleep_enable = true};
  if (esp_pm_configure(&pm) != ESP_OK) {
    printf("UI power: no power management, the processor stays at 240 MHz\n");
    return;
  }
  esp_pm_lock_create(ESP_PM_NO_LIGHT_SLEEP, 0, "awake", &awake_lock);
  esp_pm_lock_create(ESP_PM_CPU_FREQ_MAX, 0, "fast", &fast_lock);
  esp_pm_lock_acquire(awake_lock);  // released only to doze
  board_sleep_pins();
  printf("UI power: 80-240 MHz, dozing on the battery with the screen off\n");
}

static void fast(bool on) {
  if (!fast_lock) return;
  if (on) esp_pm_lock_acquire(fast_lock);
  else esp_pm_lock_release(fast_lock);
}

static void ui_power(const pk_power_t *p) {
  static pk_power_t was = {.screen = PK_SCREEN_ON, .radio = PK_RADIO_SAVE};
  static bool dozing;
  if (p->screen == PK_SCREEN_OFF && !screen_dark) {
    backlight(0);
    board_panel_sleep(true);
    screen_dark = true;
  } else if (p->screen != PK_SCREEN_OFF && screen_dark) {
    send_all = board_panel_sleep(false);  // light comes after the new frame
    screen_dark = false;
    light_after_push = p->backlight;
  } else if (p->screen != PK_SCREEN_OFF) {
    if (light_after_push >= 0) light_after_push = p->backlight;
    else backlight(p->backlight);
  }
  if (p->doze != dozing && awake_lock) {
    dozing = p->doze;
    if (dozing) esp_pm_lock_release(awake_lock);
    else esp_pm_lock_acquire(awake_lock);
  }
  if (p->radio != was.radio || p->screen != was.screen || p->doze != was.doze) {
    static const wifi_ps_type_t PS[] = {WIFI_PS_NONE, WIFI_PS_MIN_MODEM, WIFI_PS_MAX_MODEM};
    esp_wifi_set_ps(PS[p->radio]);
    static const char *const SCREEN[] = {"on", "dim", "off"}, *const RADIO[] = {"awake", "save", "deep"};
    printf("UI power: screen %s, %s, radio %s, free internal RAM %u bytes\n", SCREEN[p->screen],
           p->doze ? "dozing" : "awake", RADIO[p->radio], (unsigned)heap_caps_get_free_size(MALLOC_CAP_INTERNAL));
  }
  was = *p;
}

// ---------------------------------------------------------------- the UI's services

static void ui_status(pk_ui_status_t *st) {
  time_t t = time(NULL);
  struct tm lt;
  localtime_r(&t, &lt);
  *st = (pk_ui_status_t){.time_ok = lt.tm_year >= 125, .hour = lt.tm_hour, .min = lt.tm_min, .sec = lt.tm_sec,
                         .wday = lt.tm_wday, .mday = lt.tm_mday, .mon = lt.tm_mon,
                         .battery = board_battery(), .charging = board_charging(), .version = VERSION,
                         .board = BOARD_TITLE};
  st->usb = board_external_power() || usb_serial_jtag_is_connected();
  net_status(st);
  pk_cloud_status(&st->cloud);
}

// A QR code with Espressif's encoder: it calls back with the finished code, copied out here as modules.
static uint8_t *qr_out;
static int qr_max, qr_got;

static void qr_copy(esp_qrcode_handle_t q) {
  int n = esp_qrcode_get_size(q);
  qr_got = n <= qr_max ? n : 0;
  for (int y = 0; y < qr_got; y++)
    for (int x = 0; x < qr_got; x++) qr_out[y * n + x] = esp_qrcode_get_module(q, x, y);
}

static int ui_qr(const char *text, uint8_t *modules, int max_side) {
  esp_qrcode_config_t c = {.display_func = qr_copy, .max_qrcode_version = 10, .qrcode_ecc_level = ESP_QRCODE_ECC_LOW};
  qr_out = modules, qr_max = max_side, qr_got = 0;
  if (esp_qrcode_generate(&c, text) != ESP_OK) return 0;
  return qr_got;
}

static void play_boot(pk_boot_mode_t mode) {
  pk_boot_layout_t l = pk_boot_layout(LCD_W, LCD_H);
  pk_sound_t s = PK_SOUND_DONE;
  if (mode == PK_BOOT_ON) xQueueSend(sounds, &s, 0);  // the boot sound is boot-on's
  uint32_t start = now_ms();
  for (uint32_t at = 0; at != UINT32_MAX; at = pk_boot_next_change(mode, at)) {
    while (now_ms() - start < at) vTaskDelay(1);
    pk_boot_render_rows(mode, frame, LCD_W, 0, LCD_H, &l, at, false);
    push_frame(false);
  }
  while (now_ms() - start < pk_boot_end_ms(mode)) vTaskDelay(pdMS_TO_TICKS(10));
}

// Turns off like the Charm: the off animation with its sound, then the board turns off (board_off).
static void power_off(void) {
  fast(true);
  if (screen_dark) {  // turning off by itself after a long time without use: the panel was asleep
    send_all = board_panel_sleep(false);
    screen_dark = false;
  }
  backlight(brightness);
  pk_boot_layout_t l = pk_boot_layout(LCD_W, LCD_H);
  pk_boot_render_rows(PK_BOOT_OFF, frame, LCD_W, 0, LCD_H, &l, 0, false);  // the whole logo first
  push_frame(false);
  xQueueReset(sounds);
  xSemaphoreTake(audio_lock, portMAX_DELAY);  // the off tones, played here in step with the picture
  if (volume && codec_on(volume)) {
    static int16_t mono[CHUNK];
    uint32_t start = now_ms(), next = 0;
    uint64_t f = 0;
    for (bool more = true; more; f += CHUNK) {
      more = pk_boot_audio(PK_BOOT_OFF, mono, CHUNK, RATE, f);
      write_mono(mono);
      uint32_t at = now_ms() - start;
      if (next != UINT32_MAX && at >= next) {
        pk_boot_render_rows(PK_BOOT_OFF, frame, LCD_W, 0, LCD_H, &l, at, false);
        push_frame(false);
        next = pk_boot_next_change(PK_BOOT_OFF, at);
      }
    }
  }
  codec_off();
  pk_boot_render_rows(PK_BOOT_OFF, frame, LCD_W, 0, LCD_H, &l, pk_boot_end_ms(PK_BOOT_OFF), false);
  push_frame(false);
  board_off();
}

static const pk_ui_host_t HOST = {.status = ui_status, .set_brightness = set_brightness, .set_volume = set_volume,
                                  .sound = ui_sound, .power_off = power_off, .save = save_setting,
                                  .load = setting, .power = ui_power,
                                  .wifi_setup = net_setup, .wifi_forget = net_forget, .qr = ui_qr,
                                  .cloud_pairing = pk_cloud_pairing, .cloud_found = pk_cloud_found,
                                  .message = pk_cloud_message, .message_done = pk_cloud_message_done,
                                  .update_start = pk_cloud_update_start, .cloud_attentive = pk_cloud_attentive};

// ---------------------------------------------------------------- main loop

void app_main(void) {
  board_early();

  esp_err_t e = nvs_flash_init();
  if (e != ESP_OK) printf("UI settings storage unreadable (%s): using defaults\n", esp_err_to_name(e));
  brightness = setting("bright", 70), volume = setting("volume", 60);
  bool touch_sounds = setting("sounds", 1);
  esp_netif_init();
  esp_event_loop_create_default();

  i2c = board_init();
  frame = heap_caps_malloc(LCD_W * LCD_H * sizeof(uint16_t), MALLOC_CAP_INTERNAL);
  assert(frame);
  audio_init();
  sounds = xQueueCreate(4, sizeof(pk_sound_t));
  audio_lock = xSemaphoreCreateMutex();
  frame_lock = xSemaphoreCreateMutex();
  console_init();
  pm_init();
  xTaskCreatePinnedToCore(sound_task, "sound", 4096, NULL, 5, NULL, 1);

  memset(frame, 0, LCD_W * LCD_H * sizeof(uint16_t));
  push_frame(true);
  set_brightness(brightness);
  fast(true);
  play_boot(PK_BOOT_ON);
  fast(false);

  board_touch_init();
  board_battery_init();
  board_battery_update();
  net_init(VERSION, BOARD_TITLE);
  port_cloud_start(VERSION, BOARD_TITLE, BOARD_MODEL, ui_status);

  pk_ui_init(&HOST, brightness, volume, touch_sounds);
  pk_fb_t fb;
  pk_fb_init(&fb, frame, LCD_W, LCD_H);
  printf("UI ready, version %s, free internal RAM %u bytes\n", VERSION,
         (unsigned)heap_caps_get_free_size(MALLOC_CAP_INTERNAL));

  uint32_t last_bat = 0;
  bool boot_was = false;
  uint32_t last_tick = 0;
  for (bool first = true;; first = false) {
    uint32_t now = now_ms();
#if POCKON_DEBUG
    bool real_touch = debug_step(now);  // a command's finger, while it is down, stands for the real one
#else
    bool real_touch = true;
#endif
    // With the screen off touch is read only on a board whose touch chip has a line to wake it: else a button lights it.
    bool finger_down = false;
    if ((!screen_dark || board_touch_dark()) && real_touch) {
      int x = 0, y = 0;
      finger_down = board_touch(&x, &y);
      pk_ui_touch(finger_down, x, y, now);
    }

    // PWR: a short press goes back; held, the gadget turns off.
    bool pwr_busy = false;
    pwr_event_t pwr = board_pwr(now, &pwr_busy);
    if (pwr == PWR_LONG) power_off();
    else if (pwr == PWR_SHORT) pk_ui_button(PK_BTN_BACK, now);
    bool boot = board_boot_down();
    if (boot && !boot_was) pk_ui_button(PK_BTN_HOME, now);
    boot_was = boot;

    if (now - last_bat >= 5000) board_battery_update(), last_bat = now;
    // Dark, the core is asked once a second (its clocks, news from the service); a button is seen within 50 ms.
    bool tick = !screen_dark || now - last_tick >= 1000 || pwr_busy || pwr != PWR_NONE || boot || finger_down;
#if POCKON_DEBUG
    tick = tick || finger.on || answer;  // a command is seen at once, dark or not
#endif
    if (tick) last_tick = now;
    if (tick && (pk_ui_tick(now) || first) && !screen_dark) {
      fast(true);
      int64_t t0 = esp_timer_get_time();
      pk_ui_draw(&fb, now);
      int64_t t1 = esp_timer_get_time();
      xSemaphoreTake(frame_lock, portMAX_DELAY);
      int rows = push_frame(false);
      xSemaphoreGive(frame_lock);
      fast(false);
      if (light_after_push >= 0) backlight(light_after_push), light_after_push = -1;
      if (rows > 120)  // big changes only: a new screen
        printf("UI frame: draw %lld us, %d rows sent in %lld us\n", t1 - t0, rows, esp_timer_get_time() - t1);
    }
#if POCKON_DEBUG
    debug_answer();
#endif
    vTaskDelay(pdMS_TO_TICKS(screen_dark ? 50 : 15));
  }
}
