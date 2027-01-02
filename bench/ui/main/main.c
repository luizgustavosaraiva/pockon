// Pockon's firmware for the ESP32-S3 boards (board.h; the board is picked at build time): the boot, then Home, the
// apps and Settings from gadget/src/ui.c, with touch, the buttons, brightness, volume, sounds, the battery, Wi-Fi and
// the service. PWR: a press goes back (on Home it turns the screen off), holding it turns the gadget off. BOOT: a press goes Home. A debug build (any build of
// your own) also takes commands on the USB serial port: screenshots, opening screens, taps, drags and the buttons
// (docs/debug.md, bench/tools/pockon.py). A release leaves the console out.
#include <math.h>
#include <stdatomic.h>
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
#include "esp_memory_utils.h"
#include "esp_netif.h"
#include "esp_netif_sntp.h"
#include "esp_pm.h"
#include "esp_sleep.h"
#include "esp_timer.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/semphr.h"
#include "freertos/idf_additions.h"
#include "freertos/task.h"
#include "nvs.h"
#include "nvs_flash.h"
#include "pockon/boot.h"
#include "pockon/ui.h"
#include "esp_app_desc.h"
#include "board.h"
#include "flash.h"
#include "motion.h"
#include "net.h"
#include "pockon/cloud.h"
#include "pockon/drain.h"
#include "pockon/plugins.h"
#include "pockon/port.h"
#include "pockon/plugins.h"
#include "pockon/script.h"
#include "pockon/rec.h"
#include "pockon/sound.h"
#include "pockon/talk.h"
#include "port.h"
#include "qrcode.h"
#include "remote.h"

// The version is the release's (CMakeLists.txt: POCKON_VERSION at build time); the board's name and id come from
// board_<id>.c.
#define VERSION (esp_app_get_description()->version)
#define LCD_W BOARD_PANEL.w
#define LCD_H BOARD_PANEL.h
#define RATE PK_TALK_RATE  // 24 kHz: the voice whole, both ways (docs/voice.md), and the core's sounds
#define TZ "<-03>3"   // Brasília time; a setting later

static uint16_t *strip;           // where the picture is drawn, `strip_rows` rows at a time
static int strip_rows;
// A row as a fingerprint of what is on it and where that is: the columns x0..x1 (even), the rest is black.
typedef struct { uint32_t a, b; int16_t x0, x1; } row_t;
static row_t *shown, *drawn;      // each row on the panel, and as just drawn
static bool send_all;             // the panel woke without its picture: the next frame goes whole
static i2c_master_bus_handle_t i2c;
static esp_codec_dev_handle_t speaker, mic;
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

// Two rows with the same fingerprint are taken as the same picture. Two 32-bit halves, each fed by every other word and
// mixed into the other: each step can be undone, so one changed word always shows, and more than one goes unseen once in
// some 2^64. A 64-bit multiply is several times slower on this chip.
static IRAM_ATTR row_t row_print(const uint16_t *row) {
  const uint32_t *p = (const uint32_t *)row;
  int i = 0, n = LCD_W / 2;
  while (n && !p[n - 1]) n--;
  while (i < n && !p[i]) i++;
  uint32_t a = 2166136261u, b = 0x9E3779B9u;
  row_t r = {.x0 = (int16_t)(2 * i), .x1 = (int16_t)(2 * n)};
  for (; i + 1 < n; i += 2) {
    a = (a ^ p[i]) * 16777619u;
    b = ((b ^ p[i + 1]) * 0x85EBCA6Bu) ^ a;
    a += b << 5 | b >> 27;
  }
  if (i < n) a = (a ^ p[i]) * 16777619u, b = (b << 5 | b >> 27) ^ a;
  r.a = a, r.b = b;
  return r;
}

static bool same_row(const row_t *a, const row_t *b) {
  return a->a == b->a && a->b == b->b && a->x0 == b->x0 && a->x1 == b->x1;
}

// Two cores make a picture, the same way on every board. This one draws a strip; the other compares the strip before with
// what the panel has and sends only the rows that changed, and of them only the columns that have or had something: the
// black around is already there. So drawing never waits for the panel, unless the panel is the slower of the two.
typedef struct { uint16_t *px; int top, end, printed; bool all; } strip_job_t;  // rows before `printed` have their fingerprint
static strip_job_t jobs[2];               // one is drawn while the other goes out
static SemaphoreHandle_t job_free, job_ready;
static int rows_sent;
static int64_t print_us, send_us;  // of the last picture, on the other core: comparing the rows, and handing them to the panel

static void send_strip(const strip_job_t *j) {
  bool all = j->all;
  int64_t t0 = esp_timer_get_time();
  for (int y = j->printed; y < j->end; y++) drawn[y] = row_print(j->px + (y - j->top) * LCD_W);
  int64_t t1 = esp_timer_get_time();
  print_us += t1 - t0;
  for (int y = j->top; y < j->end;) {
    if (!all && same_row(&drawn[y], &shown[y])) {
      y++;
      continue;
    }
    // A run of changed rows whose columns are much the same goes as one block.
    int rows = 0, x0 = LCD_W, x1 = 0;
    for (; y + rows < j->end; rows++) {
      const row_t *d = &drawn[y + rows], *w = &shown[y + rows];
      if (!all && same_row(d, w)) break;
      int r0 = all ? 0 : d->x0 < w->x0 ? d->x0 : w->x0, r1 = all ? LCD_W : d->x1 > w->x1 ? d->x1 : w->x1;
      if (d->x0 >= d->x1 && !all) r0 = w->x0, r1 = w->x1;        // now black: what was there goes
      else if (w->x0 >= w->x1 && !all) r0 = d->x0, r1 = d->x1;   // was black
      int u0 = r0 < x0 ? r0 : x0, u1 = r1 > x1 ? r1 : x1;
      if (rows && (u1 - u0) - (x1 - x0) + (u1 - u0) - (r1 - r0) > LCD_W / 3) break;
      x0 = u0, x1 = u1;
    }
    board_send(j->px + (y - j->top) * LCD_W, y, rows, x0, x1);
    memcpy(shown + y, drawn + y, rows * sizeof shown[0]);
    y += rows, rows_sent += rows;
  }
  send_us += esp_timer_get_time() - t1;
}

static void send_task(void *arg) {
  for (int k = 0;; k ^= 1) {
    xSemaphoreTake(job_ready, portMAX_DELAY);
    send_strip(&jobs[k]);
    xSemaphoreGive(job_free);
  }
}

static bool strips_alloc(int rows) {
  for (int k = 0; k < 2; k++) {
    heap_caps_free(jobs[k].px);
    jobs[k].px = heap_caps_aligned_alloc(4, rows * LCD_W * sizeof *strip, MALLOC_CAP_INTERNAL);
  }
  strip = jobs[0].px, strip_rows = rows;
  return jobs[0].px && jobs[1].px;
}

// `paint` draws the rows y0..y0+rows into `px`. Outside y0..y1 nothing changed. Returns the rows sent, the last of them
// maybe still on their way.
typedef void (*paint_t)(uint16_t *px, int y0, int rows, void *arg);

static int64_t paint_us;  // of the last picture, for the log

#if POCKON_DEBUG
// What the main loop did since the last "perf": how long it worked, and the pictures it made.
static struct { int64_t since, busy, tick, frame, paint, print, send, worst; int frames, rows; } perf;
#endif

static int show(paint_t paint, void *arg, bool all, int y0, int y1) {
  static int k;  // the strip to draw, in turns as in send_task
  if (send_all) all = true, send_all = false;
  if (all) y0 = 0, y1 = LCD_H;
  y0 &= ~1, y1 = (y1 + 1) & ~1;  // some panels take rows in pairs
  paint_us = print_us = send_us = 0, rows_sent = 0;
  for (int top = y0; top < y1; top += strip_rows, k ^= 1) {
    int end = top + strip_rows < y1 ? top + strip_rows : y1;
    xSemaphoreTake(job_free, portMAX_DELAY);
    int64_t t0 = esp_timer_get_time();
    paint(jobs[k].px, top, end - top, arg);
    paint_us += esp_timer_get_time() - t0;
    // The other core is still sending: what it would do next starts here, row by row, until it is free.
    int y = top;
    for (; y < end && !uxSemaphoreGetCount(job_free); y++) drawn[y] = row_print(jobs[k].px + (y - top) * LCD_W);
    jobs[k].top = top, jobs[k].end = end, jobs[k].printed = y, jobs[k].all = all;
    xSemaphoreGive(job_ready);
  }
  for (int i = 0; i < 2; i++) xSemaphoreTake(job_free, portMAX_DELAY);
  for (int i = 0; i < 2; i++) xSemaphoreGive(job_free);
  return rows_sent;
}

static void paint_black(uint16_t *px, int y0, int rows, void *arg) { memset(px, 0, rows * LCD_W * sizeof *px); }

typedef struct { pk_fb_t fb; uint32_t now; } ui_paint_t;
static void paint_ui(uint16_t *px, int y0, int rows, void *arg) {
  ui_paint_t *u = arg;
  pk_fb_strip(&u->fb, px, y0, rows);
  pk_ui_draw(&u->fb, u->now);
}

typedef struct { pk_boot_mode_t mode; pk_boot_layout_t l; uint32_t at; } boot_paint_t;
static void paint_boot(uint16_t *px, int y0, int rows, void *arg) {
  boot_paint_t *b = arg;
  pk_boot_render_rows(b->mode, px, LCD_W, y0, rows, &b->l, b->at, false);
}

static void backlight(int pct) { board_light(pct); }
static void set_brightness(int pct) { backlight(pct); }

// ---------------------------------------------------------------- sound

static QueueHandle_t sounds;

#define MCLK 512  // the clock's multiple of RATE: 12.288 MHz, the one the ES7210 has a setting for at 24 kHz

static void audio_init(void) {
  i2s_chan_handle_t tx, rx;
  i2s_chan_config_t chan = I2S_CHANNEL_DEFAULT_CONFIG(I2S_NUM_0, I2S_ROLE_MASTER);
  chan.auto_clear = true;
  chan.dma_desc_num = 4;  // 40 ms each way: these are internal RAM, and the talk's task keeps ahead of them
  ESP_ERROR_CHECK(i2s_new_channel(&chan, &tx, &rx));
  i2s_std_config_t std = {
      .clk_cfg = I2S_STD_CLK_DEFAULT_CONFIG(RATE),
      .slot_cfg = I2S_STD_PHILIPS_SLOT_DEFAULT_CONFIG(I2S_DATA_BIT_WIDTH_16BIT, I2S_SLOT_MODE_STEREO),
      .gpio_cfg = {.mclk = BOARD_AUDIO.mclk, .bclk = BOARD_AUDIO.bclk, .ws = BOARD_AUDIO.ws, .dout = BOARD_AUDIO.dout,
                   .din = BOARD_AUDIO.din},
  };
  std.clk_cfg.mclk_multiple = MCLK;
  ESP_ERROR_CHECK(i2s_channel_init_std_mode(tx, &std));
  ESP_ERROR_CHECK(i2s_channel_init_std_mode(rx, &std));
  audio_codec_i2s_cfg_t i2s_cfg = {.port = I2S_NUM_0, .tx_handle = tx, .rx_handle = rx};
  const audio_codec_data_if_t *i2s = audio_codec_new_i2s_data(&i2s_cfg);
  audio_codec_i2c_cfg_t i2c_cfg = {.port = I2C_NUM_0, .addr = ES8311_CODEC_DEFAULT_ADDR, .bus_handle = i2c};
  es8311_codec_cfg_t es8311 = {.ctrl_if = audio_codec_new_i2c_ctrl(&i2c_cfg), .gpio_if = audio_codec_new_gpio(),
                               .codec_mode = ESP_CODEC_DEV_WORK_MODE_DAC, .pa_pin = BOARD_AUDIO.pa, .use_mclk = true, .mclk_div = MCLK,
                               .hw_gain = {.pa_voltage = BOARD_AUDIO.pa_voltage, .codec_dac_voltage = 3.3}};
  esp_codec_dev_cfg_t cfg = {.dev_type = ESP_CODEC_DEV_TYPE_OUT, .codec_if = es8311_codec_new(&es8311),
                             .data_if = i2s};
  speaker = esp_codec_dev_new(&cfg);
  const audio_codec_if_t *ears;
  if (BOARD_AUDIO.mic_on_speaker) {  // the same chip, seen twice: the driver keeps it on while either one is open
    es8311_codec_cfg_t in = {.ctrl_if = audio_codec_new_i2c_ctrl(&i2c_cfg), .gpio_if = audio_codec_new_gpio(),
                             .codec_mode = ESP_CODEC_DEV_WORK_MODE_ADC, .pa_pin = -1, .use_mclk = true, .mclk_div = MCLK};
    ears = es8311_codec_new(&in);
  } else {
    audio_codec_i2c_cfg_t in_i2c = {.port = I2C_NUM_0, .addr = ES7210_CODEC_DEFAULT_ADDR, .bus_handle = i2c};
    es7210_codec_cfg_t es7210 = {.ctrl_if = audio_codec_new_i2c_ctrl(&in_i2c), .mic_selected = ES7210_SEL_MIC1 | ES7210_SEL_MIC2,
                                 .mclk_div = MCLK};
    ears = es7210_codec_new(&es7210);
  }
  esp_codec_dev_cfg_t in_cfg = {.dev_type = ESP_CODEC_DEV_TYPE_IN, .codec_if = ears, .data_if = i2s};
  mic = esp_codec_dev_new(&in_cfg);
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
  EXT_RAM_BSS_ATTR static int16_t stereo[CHUNK * 2];
  for (int i = 0; i < CHUNK; i++) stereo[2 * i] = stereo[2 * i + 1] = mono[i];
  esp_codec_dev_write(speaker, stereo, sizeof stereo);
}

static bool codec_on(int vol) {
  if (!codec_open) {
    esp_codec_dev_sample_info_t fmt = {.bits_per_sample = 16, .channel = 2, .sample_rate = RATE, .mclk_multiple = MCLK};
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

typedef struct { pk_sound_t s; pk_clip_t clip; } play_t;  // NONE with samples: a plugin's
static atomic_int to_play;  // sent and not over yet: the microphone waits for them

static void play_sound(const play_t *p, int vol) {
  EXT_RAM_BSS_ATTR static int16_t mono[CHUNK];
  if (!vol) return;
  xSemaphoreTake(audio_lock, portMAX_DELAY);
  fast(true);
  if (codec_on(vol)) {
    uint64_t f = 0;
    for (bool more = true; more; f += CHUNK) {
      more = p->clip.pcm ? pk_clip_audio(&p->clip, mono, CHUNK, RATE, f) : pk_sound_audio(p->s, mono, CHUNK, RATE, f);
      write_mono(mono);
    }
  }
  fast(false);
  xSemaphoreGive(audio_lock);
}

static void send_sound(play_t p) {
  atomic_fetch_add(&to_play, 1);
  if (!xQueueSend(sounds, &p, 0)) atomic_fetch_sub(&to_play, 1);
}

static void sound_task(void *arg) {
  play_t p;
  for (;;) {
    if (xQueueReceive(sounds, &p, codec_open ? pdMS_TO_TICKS(3000) : portMAX_DELAY)) {
      if (p.clip.pcm || p.s != PK_SOUND_NONE) play_sound(&p, pk_sound_loud(p.s) ? 100 : volume);
      atomic_fetch_sub(&to_play, 1);
    } else {
      xSemaphoreTake(audio_lock, portMAX_DELAY);
      codec_off();
      xSemaphoreGive(audio_lock);
    }
  }
}

// ---------------------------------------------------------------- the talk's microphone and speaker (pockon/port.h)

// Both are the talk's audio task's. It holds the speaker's lock while the answer plays, so the core's sounds wait.
#define MIC_GAIN_DB 30.0f
#define MIC_START_MS 80  // the ES7210 thumps, at full scale, as it turns on

bool pk_port_mic_open(void) {
  esp_codec_dev_sample_info_t fmt = {.bits_per_sample = 16, .channel = 2, .sample_rate = RATE, .mclk_multiple = MCLK};
  for (int i = 0; atomic_load(&to_play) > 0 && i < 100; i++) vTaskDelay(pdMS_TO_TICKS(10));  // or it would hear them
  if (!mic || esp_codec_dev_open(mic, &fmt) != ESP_CODEC_DEV_OK) return false;
  esp_codec_dev_set_in_gain(mic, MIC_GAIN_DB);
  fast(true);
  int16_t start[CHUNK];
  for (int i = 0; i < MIC_START_MS / 10; i++) pk_port_mic_read(start, CHUNK);
  return true;
}

bool pk_port_mic_read(int16_t *pcm, int samples) {
  EXT_RAM_BSS_ATTR static int16_t stereo[CHUNK * 2];
  for (int done = 0; done < samples; done += CHUNK) {
    int n = samples - done < CHUNK ? samples - done : CHUNK;
    if (esp_codec_dev_read(mic, stereo, n * 2 * sizeof *stereo) != ESP_CODEC_DEV_OK) return false;
    for (int i = 0; i < n; i++) pcm[done + i] = stereo[2 * i];  // the left one is MIC1
  }
  return true;
}

void pk_port_mic_close(void) {
  esp_codec_dev_close(mic);
  fast(false);
}

EXT_RAM_BSS_ATTR static int16_t voice_left[CHUNK];  // less than a chunk, waiting for the rest
static int voice_n;

bool pk_port_voice_open(void) {
  xSemaphoreTake(audio_lock, portMAX_DELAY);
  voice_n = 0;
  if (codec_on(volume)) {
    fast(true);
    return true;
  }
  xSemaphoreGive(audio_lock);
  return false;
}

void pk_port_voice_write(const int16_t *pcm, int samples) {
  static int at = -1;
  if (at != volume) esp_codec_dev_set_out_vol(speaker, codec_volume(at = volume));  // turned while it speaks
  for (int i = 0; i < samples; i++) {
    voice_left[voice_n++] = pcm[i];
    if (voice_n == CHUNK) write_mono(voice_left), voice_n = 0;
  }
}

void pk_port_voice_close(bool now) {
  if (!now) {  // the last piece, then silence until it left the speaker
    memset(voice_left + voice_n, 0, (CHUNK - voice_n) * sizeof *voice_left);
    write_mono(voice_left);
    memset(voice_left, 0, sizeof voice_left);
    for (int i = 0; i < 6; i++) write_mono(voice_left);
  }
  fast(false);
  xSemaphoreGive(audio_lock);
  send_sound((play_t){.s = PK_SOUND_NONE});  // sound_task turns the amplifier off after its usual time
}

static void ui_sound(pk_sound_t s) { send_sound((play_t){.s = s}); }
static void ui_clip(const pk_clip_t *c) { send_sound((play_t){.s = PK_SOUND_NONE, .clip = *c}); }

static void set_volume(int pct) { volume = pct; }

// ---------------------------------------------------------------- debug console over USB (docs/debug.md)

// Debug builds only (a build of your own; the releases leave it out): the USB serial port takes one command a line
// and answers it, so a person or a tool drives the gadget as a finger would.
//   shot                      what the panel shows: "SHOT <width> <height>", RGB565 in base64 lines, "SHOT END"
//   open <screen>             opens a screen by name ("OK open" or "ERR no screen <name>")
//   tap <x> <y>               a short touch there
//   drag <x1> <y1> <x2> <y2> [ms]   a finger moved from one point to another (scrolls, swipes pages); 300 ms by default
//   press home|back           goes Home, or back (PWR's short press)
//   press plus|boot [ms]      the two buttons that move through the screens; 60 ms by default, 600 or more is a hold
//   state                     "STATE <screen> on|dim|off <width>x<height>"
// Touch and buttons go through the same paths as the real ones: with the screen off the first one only lights it.
// Each answer comes after the frame it caused is on the panel, so a "shot" right after shows it.
#if POCKON_DEBUG
typedef struct {
  char op;  // o open, t tap or drag, p press, k plus or boot, s state, b battery, h shot
  int x0, y0, x1, y1, ms;
  char name[24];
} cmd_t;
static QueueHandle_t cmds;  // from the console, applied by the main loop

static struct {
  uint8_t left[72];  // bytes waiting for a whole line
  int n;
} b64;

static void b64_line(const uint8_t *p, int n) {
  static const char B64[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  char line[98];
  int k = 0;
  for (int i = 0; i < n; i += 3) {
    int have = n - i < 3 ? n - i : 3;
    uint32_t v = p[i] << 16 | (have > 1 ? p[i + 1] << 8 : 0) | (have > 2 ? p[i + 2] : 0);
    line[k++] = B64[v >> 18], line[k++] = B64[(v >> 12) & 63];
    line[k++] = have > 1 ? B64[(v >> 6) & 63] : '=', line[k++] = have > 2 ? B64[v & 63] : '=';
  }
  line[k++] = '\n';
  // Straight to the driver, a whole line at once: no log line lands inside it, and none is lost when the computer
  // reads slowly (printf gives up after 50 ms). A computer that stopped reading costs at most this wait a line.
  if (remote_here()) remote_send(line, k);
  else usb_serial_jtag_write_bytes(line, k, pdMS_TO_TICKS(200));
}

static void b64_put(const uint8_t *p, size_t left) {
  while (left) {
    size_t take = sizeof b64.left - b64.n < left ? sizeof b64.left - b64.n : left;
    memcpy(b64.left + b64.n, p, take);
    b64.n += take, p += take, left -= take;
    if (b64.n == sizeof b64.left) b64_line(b64.left, b64.n), b64.n = 0;
  }
}

// Over the Wi-Fi a picture goes packed: a byte n under 128 and n + 1 pixels as they are, or n and one pixel that comes
// n - 126 times.
static void b64_pack(const uint16_t *p, size_t n) {
  for (size_t i = 0, from = 0; i <= n;) {
    size_t run = 1;
    while (i + run < n && run < 129 && p[i + run] == p[i]) run++;
    if (i < n && run < 2 && i - from < 128) {
      i++;
      continue;
    }
    if (i > from) b64_put(&(uint8_t){(uint8_t)(i - from - 1)}, 1), b64_put((const uint8_t *)(p + from), (i - from) * 2);
    if (i == n) break;
    if (run > 1) b64_put(&(uint8_t){(uint8_t)(run + 126)}, 1), b64_put((const uint8_t *)(p + i), 2), i += run;
    from = i;
  }
}

// What the panel shows, drawn again strip by strip (no whole picture is kept) and printed.
static void dump_screen(uint32_t now) {
  ui_paint_t u = {.now = now};
  pk_fb_init(&u.fb, strip, LCD_W, LCD_H);
  bool pack = remote_here();
  printf("SHOT %d %d%s\n", LCD_W, LCD_H, pack ? " packed" : "");
  fflush(stdout);
  b64.n = 0;
  for (int y = 0; y < LCD_H; y += strip_rows) {
    int rows = y + strip_rows < LCD_H ? strip_rows : LCD_H - y;
    paint_ui(strip, y, rows, &u);
    if (pack) b64_pack(strip, rows * LCD_W);
    else b64_put((const uint8_t *)strip, rows * LCD_W * sizeof *strip);
  }
  if (b64.n) b64_line(b64.left, b64.n);
  printf("SHOT END\n");
  fflush(stdout);
}

// Where the internal memory goes (docs/memory.md): what each step of the start took, what is free now, the least that ever
// was, and how much of each task's stack was never used.
static EXT_RAM_BSS_ATTR struct { const char *what; unsigned free; } mem_steps[24];
static int mem_nsteps;
static void mem_step(const char *what) {
  if (mem_nsteps < 24) mem_steps[mem_nsteps].what = what, mem_steps[mem_nsteps++].free = (unsigned)heap_caps_get_free_size(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
}
#define MEM_STEP(what) mem_step(what)
// The real least: heap_caps_get_minimum_free_size() adds the least of each region, reached at different moments.
#if CONFIG_HEAP_USE_HOOKS
static volatile unsigned mem_least = UINT32_MAX, mem_asked;
static char mem_who[configMAX_TASK_NAME_LEN];
void IRAM_ATTR esp_heap_trace_alloc_hook(void *p, size_t size, uint32_t caps) {
  if (!esp_ptr_internal(p) || xTaskGetSchedulerState() != taskSCHEDULER_RUNNING) return;
  unsigned free = heap_caps_get_free_size(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
  if (free >= mem_least) return;
  mem_least = free, mem_asked = size;
  const char *who = pcTaskGetName(NULL);
  for (int i = 0; i < (int)sizeof mem_who - 1; i++) mem_who[i] = who[i];
}
void IRAM_ATTR esp_heap_trace_free_hook(void *p) {}
#endif
static void mem_now(void) {
#if CONFIG_HEAP_USE_HOOKS
  static unsigned told = UINT32_MAX;
  if (mem_least < told) printf("MEM low %u asked %u by %s\n", told = mem_least, mem_asked, mem_who);
#endif
  const uint32_t in = MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT;
  printf("MEM %lu free %u least %u block %u dma %u psram %u screen %s\n", (unsigned long)now_ms(), (unsigned)heap_caps_get_free_size(in),
         (unsigned)heap_caps_get_minimum_free_size(in), (unsigned)heap_caps_get_largest_free_block(in), (unsigned)heap_caps_get_free_size(MALLOC_CAP_DMA),
         (unsigned)heap_caps_get_free_size(MALLOC_CAP_SPIRAM), pk_ui_screen_name());
}
static void mem_all(void) {
  for (int i = 0; i < mem_nsteps; i++) printf("MEM step %s %u\n", mem_steps[i].what, mem_steps[i].free);
#if CONFIG_FREERTOS_USE_TRACE_FACILITY
  static EXT_RAM_BSS_ATTR TaskStatus_t t[40];
  configRUN_TIME_COUNTER_TYPE all = 0;
  int n = uxTaskGetSystemState(t, 40, &all);
  for (int i = 0; i < n; i++)
    printf("MEM task %s stack %s unused %u ran %llu of %llu\n", t[i].pcTaskName, esp_ptr_internal(t[i].pxStackBase) ? "fast" : "psram", (unsigned)t[i].usStackHighWaterMark,
           (unsigned long long)t[i].ulRunTimeCounter, (unsigned long long)all);
#endif
}

static bool in_screen(int x, int y) { return x >= 0 && x < LCD_W && y >= 0 && y < LCD_H; }

static void run_command(char *line) {
  cmd_t c = {0};
  char word[12] = "", arg[24] = "";
  int n = sscanf(line, "%11s %23s", word, arg);
  if (n < 1) return;
  if (!strcmp(word, "mem")) {
    if (n == 2) mem_all();
    mem_now(), printf("OK mem\n");
    return;
  }
  if (!strcmp(word, "strip") && n == 2) {
    c.op = 'r', c.x0 = atoi(arg);
    xQueueSend(cmds, &c, 0);
    return;
  }
  if (!strcmp(word, "server") && n == 2) {
    pk_tx_t why;
    bool ok = pk_cloud_set_server(!strcmp(strchr(line, ' ') + 1, "default") ? "" : strchr(line, ' ') + 1, &why);
    printf(ok ? "OK server\n" : "ERR server: %s\n", ok ? "" : pk_t(why));
    return;
  }
  if (!strcmp(word, "shot")) {
    c.op = 'h';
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
  } else if (!strcmp(word, "press") && (!strcmp(arg, "plus") || !strcmp(arg, "boot"))) {
    c.op = 'k', c.x0 = !strcmp(arg, "plus") ? PK_KEY_PLUS : PK_KEY_BOOT, c.ms = 60;
    sscanf(line, "press %*s %d", &c.ms);
    if (c.ms < 30 || c.ms > 5000) c.ms = 60;
  } else if (!strcmp(word, "state")) {
    c.op = 's';
  } else if (!strcmp(word, "battery")) {
    c.op = 'b';
  } else if (!strcmp(word, "perf")) {
    c.op = 'f';
  } else {
    printf("ERR unknown \"%s\": shot, open <screen>, tap x y, drag x1 y1 x2 y2 [ms], press home|back|plus|boot, state, battery, perf, mem [all], strip <rows>, server <address|default>, remote\n", line);
    return;
  }
  if (xQueueSend(cmds, &c, 0) != pdTRUE) printf("ERR busy: wait for the last answer\n");
}

static void cable_command(char *line) {
  if (!strcmp(line, "remote")) remote_start(run_command);  // only from the cable: who holds the gadget
  else run_command(line);
}

static void console_task(void *arg) {
  char line[64];
  int n = 0;
  for (;;) {
    uint8_t ch;
    if (usb_serial_jtag_read_bytes(&ch, 1, portMAX_DELAY) != 1) continue;
    if (ch == '\n' || ch == '\r') {
      line[n] = 0;
      if (n) cable_command(line);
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
    if (finger.c.op == 'k') {
      if (t <= (uint32_t)finger.c.ms) return false;
      pk_ui_key((pk_key_t)finger.c.x0, false, now);
      finger.on = false, answer = "OK press";
      return true;
    }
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
    case 'k':
      finger.on = true, finger.c = c, finger.start = now;
      pk_ui_key((pk_key_t)c.x0, true, now);
      return false;
    case 's': {
      pk_screen_t l = pk_ui_screen_state();
      snprintf(out, sizeof out, "STATE %s %s %dx%d", pk_ui_screen_name(),
               l == PK_SCREEN_ON ? "on" : l == PK_SCREEN_DIM ? "dim" : "off", LCD_W, LCD_H);
      answer = out;
      printf("UI stack: %u bytes never used\n", (unsigned)uxTaskGetStackHighWaterMark(NULL));  // of the task that draws
      break;
    }
    case 'b':
      pk_drain_print();
      answer = "OK battery";
      break;
    case 'f': {
      int64_t t = esp_timer_get_time(), all = t - perf.since;
      int n = perf.frames ? perf.frames : 1;
      printf("UI perf: %.1f s, %.1f frames/s, %.1f ms each (%.1f drawing, %.1f comparing, %.1f sending, worst %.1f), %d rows each, %.0f%% of the time at work, %.0f%% before drawing\n",
             all / 1e6, perf.frames * 1e6 / all, perf.frame / 1e3 / n, perf.paint / 1e3 / n, perf.print / 1e3 / n, perf.send / 1e3 / n, perf.worst / 1e3, perf.rows / n,
             perf.busy * 100.0 / all, perf.tick * 100.0 / all);
      perf = (typeof(perf)){.since = t};
      answer = "OK perf";
      break;
    }
    case 'r': {  // the picture's strip, in rows: what fewer cost in time
      int rows = c.x0 < 8 ? 8 : c.x0 > LCD_H ? LCD_H : c.x0 & ~1;
      if (!strips_alloc(rows)) strips_alloc(rows = 8);
      send_all = true;
      printf("OK strip %d\n", rows);
      break;
    }
    case 'h':
      dump_screen(now);
      break;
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
#define MEM_STEP(what)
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

static uint32_t slept_ms;  // since the start, for the battery log (pockon/drain.h)

static IRAM_ATTR esp_err_t on_wake(int64_t us, void *arg) {
  static uint32_t rest;
  uint32_t all = rest + (uint32_t)us;
  slept_ms += all / 1000, rest = all % 1000;
  return ESP_OK;
}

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
  esp_pm_light_sleep_register_cbs(&(esp_pm_sleep_cbs_register_config_t){.exit_cb = on_wake});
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
                         .battery = board_battery(), .slept_ms = slept_ms, .charging = board_charging(), .version = VERSION,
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
  if (mode == PK_BOOT_ON) ui_sound(PK_SOUND_DONE);  // the boot sound is boot-on's
  uint32_t start = now_ms();
  for (uint32_t at = 0; at != UINT32_MAX; at = pk_boot_next_change(mode, at)) {
    while (now_ms() - start < at) vTaskDelay(1);
    show(paint_boot, &(boot_paint_t){mode, l, at}, false, 0, LCD_H);
  }
  while (now_ms() - start < pk_boot_end_ms(mode)) vTaskDelay(pdMS_TO_TICKS(10));
}

// Turns off like the Charm: the off animation with its sound, then the board turns off (board_off).
static void power_off(void) {
  pk_rec_save();
  pk_plugins_stop();
  fast(true);
  if (screen_dark) {  // turning off by itself after a long time without use: the panel was asleep
    send_all = board_panel_sleep(false);
    screen_dark = false;
  }
  backlight(brightness);
  pk_boot_layout_t l = pk_boot_layout(LCD_W, LCD_H);
  show(paint_boot, &(boot_paint_t){PK_BOOT_OFF, l, 0}, false, 0, LCD_H);  // the whole logo first
  xQueueReset(sounds), atomic_store(&to_play, 0);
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
        show(paint_boot, &(boot_paint_t){PK_BOOT_OFF, l, at}, false, 0, LCD_H);
        next = pk_boot_next_change(PK_BOOT_OFF, at);
      }
    }
  }
  codec_off();
  show(paint_boot, &(boot_paint_t){PK_BOOT_OFF, l, pk_boot_end_ms(PK_BOOT_OFF)}, false, 0, LCD_H);
  board_off();
}

static const pk_ui_host_t HOST = {.status = ui_status, .set_brightness = set_brightness, .set_volume = set_volume,
                                  .sound = ui_sound, .clip = ui_clip, .power_off = power_off, .save = save_setting,
                                  .load = setting, .power = ui_power,
                                  .wifi_power = net_power, .wifi_setup = net_setup, .wifi_forget = net_forget, .wifi_connect = net_connect, .wifi_look = net_look, .wifi_heard = net_heard, .wifi_join = net_join, .qr = ui_qr,
                                  .dashboard = pk_cloud_server, .panel = pk_cloud_panel, .panel_use = pk_cloud_set_server, .panel_forget = pk_cloud_panel_forget, .cloud_pairing = pk_cloud_pairing, .cloud_found = pk_cloud_found,
                                  .message = pk_cloud_message, .message_done = pk_cloud_message_done, .question = pk_cloud_question, .answer = pk_cloud_answer,
                                  .update_start = pk_cloud_update_start, .cloud_attentive = pk_cloud_attentive,
                                  .retry = pk_cloud_retry, .talk_begin = pk_talk_begin, .talk_end = pk_talk_end, .talk_stop = pk_talk_stop, .talk_read = pk_talk_read,
                                  .work = pk_cloud_work, .work_stop = pk_cloud_work_stop,
                                  .order = pk_cloud_order, .order_done = pk_cloud_order_done,
                                  .talk = pk_talk_status, .talk_hear = pk_talk_hear, .talk_say = pk_talk_say,
                                  .rec_start = pk_rec_start, .rec_pause = pk_rec_pause, .rec_stop = pk_rec_stop, .rec = pk_rec_status,
                                  .minutes = pk_cloud_minutes, .minutes_done = pk_cloud_minutes_done, .talk_minutes = pk_talk_minutes,
    .plan = pk_cloud_plan, .list = pk_cloud_list, .memo = pk_cloud_memo, .said = pk_cloud_said, .day_do = pk_cloud_day_do, .talk_memo = pk_talk_memo, .talk_turn = pk_talk_turn};

// ---------------------------------------------------------------- main loop

// A change is taken at once and the contact's bounce after it is not: a press moves the focus one item, not two.
typedef struct { bool down; uint32_t since; } button_t;
static bool button_changed(button_t *b, bool down, uint32_t now) {
  if (down == b->down || now - b->since < 30) return false;
  b->down = down, b->since = now;
  return true;
}

void app_main(void) {
  board_early();
  MEM_STEP("start");

  esp_err_t e = nvs_flash_init();
  if (e != ESP_OK) printf("UI settings storage unreadable (%s): using defaults\n", esp_err_to_name(e));
  brightness = setting("bright", 70), volume = setting("volume", 60);
  bool touch_sounds = setting("sounds", 1);
  pk_set_language(setting("lang", PK_LANG_PT_BR));  // before the network and the link, which speak too
  esp_netif_init();
  esp_event_loop_create_default();
  MEM_STEP("network base");

  flash_init();
  i2c = board_init();
  motion_init(i2c);
  MEM_STEP("panel and motion");
  // The picture is drawn in the fast internal memory, a strip at a time; the rows' fingerprints wait in the PSRAM.
  bool strips = strips_alloc(BOARD_STRIP);
  shown = heap_caps_calloc(LCD_H, sizeof *shown, MALLOC_CAP_SPIRAM);
  drawn = heap_caps_calloc(LCD_H, sizeof *drawn, MALLOC_CAP_SPIRAM);
  assert(strips && shown && drawn);
  job_free = xSemaphoreCreateCounting(2, 2), job_ready = xSemaphoreCreateCounting(2, 0);
  xTaskCreatePinnedToCore(send_task, "panel", 2560, NULL, 6, NULL, !xPortGetCoreID());
  MEM_STEP("drawing strip");
  audio_init();
  MEM_STEP("sound");
  sounds = xQueueCreate(4, sizeof(play_t));
  audio_lock = xSemaphoreCreateMutex();
  console_init();
  pm_init();
  MEM_STEP("console and power");
  xTaskCreatePinnedToCoreWithCaps(sound_task, "sound", 4096, NULL, 5, NULL, 1, MALLOC_CAP_SPIRAM);

  show(paint_black, NULL, true, 0, LCD_H);
  set_brightness(brightness);
  fast(true);
  play_boot(PK_BOOT_ON);
  fast(false);

  board_touch_init();
  board_battery_init();
  board_battery_update();
  MEM_STEP("touch and battery");
  net_init(VERSION, BOARD_TITLE);
  MEM_STEP("wifi");
  port_cloud_start(VERSION, BOARD_TITLE, BOARD_MODEL, ui_status);
  MEM_STEP("service link");

  pk_plugins_engine(&pk_script_plugin);
  pk_ui_init(&HOST, &BOARD_PANEL, brightness, volume, touch_sounds);
  MEM_STEP("screens and plugins");
  ui_paint_t ui;
  pk_fb_init(&ui.fb, strip, LCD_W, LCD_H);
  printf("UI ready, version %s, free internal RAM %u bytes\n", VERSION,
         (unsigned)heap_caps_get_free_size(MALLOC_CAP_INTERNAL));

  pk_drain_print();  // the last time on the battery

  uint32_t last_bat = 0;
  button_t boot_btn = {0}, plus_btn = {0};
  uint32_t last_tick = 0;
  for (bool first = true;; first = false) {
    uint32_t now = now_ms();
#if POCKON_DEBUG
    int64_t began = esp_timer_get_time();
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
    // BOOT and PLUS move through the screens on a board that has both; alone, BOOT goes Home.
    bool boot = board_boot_down(), plus = board_plus_down();
    if (button_changed(&boot_btn, boot, now)) {
      if (BOARD_KEYS) pk_ui_key(PK_KEY_BOOT, boot, now);
      else if (boot) pk_ui_button(PK_BTN_HOME, now);
    }
    if (button_changed(&plus_btn, plus, now)) pk_ui_key(PK_KEY_PLUS, plus, now);

    motion_step();
    if (now - last_bat >= 5000) board_battery_update(), last_bat = now;
    // Dark, the core is asked once a second (its clocks, news from the service); a button is seen within 50 ms.
    bool tick = !screen_dark || now - last_tick >= 1000 || pwr_busy || pwr != PWR_NONE || boot || plus || finger_down;
#if POCKON_DEBUG
    tick = tick || finger.on || answer;  // a command is seen at once, dark or not
#endif
    if (tick) last_tick = now;
    bool draw = tick && (pk_ui_tick(now) || first) && !screen_dark;
#if POCKON_DEBUG
    perf.tick += esp_timer_get_time() - began;
#endif
    if (draw) {
      fast(true);
      int64_t t0 = esp_timer_get_time();
      ui.now = now;
      int y0, y1;
      pk_ui_rows(&y0, &y1);
      int rows = show(paint_ui, &ui, false, y0, y1);
      fast(false);
      if (light_after_push >= 0) backlight(light_after_push), light_after_push = -1;
      if (rows > LCD_H / 2)  // big changes only: a new screen
        printf("UI frame: %lld us, %lld of them drawing; %d rows sent\n", esp_timer_get_time() - t0, paint_us, rows);
#if POCKON_DEBUG
      int64_t took_us = esp_timer_get_time() - t0;
      perf.frames++, perf.rows += rows, perf.frame += took_us, perf.paint += paint_us, perf.print += print_us, perf.send += send_us;
      if (took_us > perf.worst) perf.worst = took_us;
#endif
    }
#if POCKON_DEBUG
    perf.busy += esp_timer_get_time() - began;
    debug_answer();
#endif
    // A pass every 15 ms while lit; one that took longer (a whole new picture) goes on at once, for a smooth scroll.
    uint32_t took = now_ms() - now, wait = screen_dark ? 50 : took < 15 ? 15 - took : 0;
    vTaskDelay(pdMS_TO_TICKS(wait) ? pdMS_TO_TICKS(wait) : 1);
  }
}
