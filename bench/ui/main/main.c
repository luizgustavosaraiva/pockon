// Pockon's screens on the Waveshare ESP32-S3-Touch-LCD-1.54: the boot, then Home, the apps and Settings from
// gadget/src/ui.c, with touch, the buttons, brightness, volume, sounds, the battery, and Wi-Fi to set the clock.
// PWR: a press goes back, holding it 2.5 s turns the gadget off. BOOT: a press goes Home. A debug build (any build of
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
#include "driver/ledc.h"
#include "driver/rtc_io.h"
#include "driver/spi_master.h"
#include "driver/usb_serial_jtag.h"
#include "driver/usb_serial_jtag_vfs.h"
#include "esp_adc/adc_cali.h"
#include "esp_adc/adc_cali_scheme.h"
#include "esp_adc/adc_oneshot.h"
#include "esp_codec_dev.h"
#include "esp_codec_dev_defaults.h"
#include "esp_event.h"
#include "esp_heap_caps.h"
#include "esp_lcd_panel_io.h"
#include "esp_lcd_panel_ops.h"
#include "esp_lcd_panel_st7789.h"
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
#include "net.h"
#include "pockon/cloud.h"
#include "pockon/sound.h"
#include "port.h"
#include "qrcode.h"

// The version is the release's (CMakeLists.txt: POCKON_VERSION at build time); the model is the board's id in
// boards/*/board.json, which picks its file in each release.
#define VERSION (esp_app_get_description()->version)
#define BOARD "Waveshare ESP32-S3-Touch-LCD-1.54"
#define MODEL "waveshare-154"

// Pins: boards/waveshare/esp32-s3-lcd-1.54/board.json.
#define LCD_W 240
#define LCD_H 240
#define LCD_SCLK 38
#define LCD_MOSI 39
#define LCD_CS 21
#define LCD_DC 45
#define LCD_RST 40
#define LCD_BL 46
#define PWR_LATCH 2
#define I2C_SDA 42
#define I2C_SCL 41
#define I2S_MCLK 8
#define I2S_BCLK 9
#define I2S_WS 10
#define I2S_DOUT 12
#define PA_EN 7
#define TOUCH_RST 47
#define TOUCH_ADDR 0x15  // CST816
#define BTN_BOOT 0       // to GND when pressed
#define BTN_PWR 5
#define BAT_ADC 1        // the cell through a divider by 3
#define CHG_STAT 3       // low while charging
#define PWR_HOLD_MS 2500

#define RATE 16000
#define BAND_ROWS 24  // rows sent to the panel at a time
#define TZ "<-03>3"   // Brasília time; a setting later

static esp_lcd_panel_handle_t panel;
static SemaphoreHandle_t sent;
static uint16_t *band;
static uint16_t *frame;           // what is drawn
static uint64_t shown[LCD_H];     // a fingerprint of each row the panel shows
static i2c_master_bus_handle_t i2c;
static i2c_master_dev_handle_t touch_dev;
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

static bool on_sent(esp_lcd_panel_io_handle_t io, esp_lcd_panel_io_event_data_t *e, void *ctx) {
  BaseType_t woken = pdFALSE;
  xSemaphoreGiveFromISR(sent, &woken);
  return woken == pdTRUE;
}

static void display_init(void) {
  spi_bus_config_t bus = {.sclk_io_num = LCD_SCLK, .mosi_io_num = LCD_MOSI, .miso_io_num = -1, .quadwp_io_num = -1,
                          .quadhd_io_num = -1, .max_transfer_sz = LCD_W * BAND_ROWS * sizeof(uint16_t)};
  ESP_ERROR_CHECK(spi_bus_initialize(SPI2_HOST, &bus, SPI_DMA_CH_AUTO));
  esp_lcd_panel_io_handle_t io;
  esp_lcd_panel_io_spi_config_t io_cfg = {.dc_gpio_num = LCD_DC, .cs_gpio_num = LCD_CS, .pclk_hz = 40 * 1000 * 1000,
                                          .lcd_cmd_bits = 8, .lcd_param_bits = 8, .spi_mode = 0,
                                          .trans_queue_depth = 4, .on_color_trans_done = on_sent};
  sent = xSemaphoreCreateBinary();
  ESP_ERROR_CHECK(esp_lcd_new_panel_io_spi((esp_lcd_spi_bus_handle_t)SPI2_HOST, &io_cfg, &io));
  esp_lcd_panel_dev_config_t dev = {.reset_gpio_num = LCD_RST, .rgb_ele_order = LCD_RGB_ELEMENT_ORDER_RGB,
                                    .bits_per_pixel = 16};
  ESP_ERROR_CHECK(esp_lcd_new_panel_st7789(io, &dev, &panel));
  ESP_ERROR_CHECK(esp_lcd_panel_reset(panel));
  ESP_ERROR_CHECK(esp_lcd_panel_init(panel));
  ESP_ERROR_CHECK(esp_lcd_panel_invert_color(panel, true));
  band = heap_caps_malloc(LCD_W * BAND_ROWS * sizeof(uint16_t), MALLOC_CAP_DMA | MALLOC_CAP_INTERNAL);
  frame = heap_caps_malloc(LCD_W * LCD_H * sizeof(uint16_t), MALLOC_CAP_INTERNAL);
  assert(band && frame);
}

static void send_rows(int y0, int rows, const uint16_t *src) {
  for (int i = 0; i < rows * LCD_W; i++) band[i] = (uint16_t)(src[i] << 8 | src[i] >> 8);  // the panel wants big-endian
  ESP_ERROR_CHECK(esp_lcd_panel_draw_bitmap(panel, 0, y0, LCD_W, y0 + rows, band));
  xSemaphoreTake(sent, portMAX_DELAY);
}

// FNV-1a over a row: two rows with the same fingerprint are taken as the same picture.
static uint64_t row_print(const uint16_t *row) {
  uint64_t h = 1469598103934665603ULL;
  const uint32_t *p = (const uint32_t *)row;
  for (int i = 0; i < LCD_W / 2; i++) h = (h ^ p[i]) * 1099511628211ULL;
  return h;
}

// Sends only the rows that changed since the last frame, in bands. Returns the rows sent.
static int push_frame(bool all) {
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
    send_rows(y, rows, frame + y * LCD_W);
    memcpy(shown + y, now_print + y, rows * sizeof shown[0]);
    y += rows, count += rows;
  }
  return count;
}

static void backlight_init(void) {
  ledc_timer_config_t t = {.speed_mode = LEDC_LOW_SPEED_MODE, .duty_resolution = LEDC_TIMER_10_BIT,
                           .timer_num = LEDC_TIMER_0, .freq_hz = 5000, .clk_cfg = LEDC_AUTO_CLK};
  ESP_ERROR_CHECK(ledc_timer_config(&t));
  ledc_channel_config_t c = {.gpio_num = LCD_BL, .speed_mode = LEDC_LOW_SPEED_MODE, .channel = LEDC_CHANNEL_0,
                             .timer_sel = LEDC_TIMER_0, .duty = 0};
  ESP_ERROR_CHECK(ledc_channel_config(&c));
}

// The eye sees light about as the square of the duty: 10 % reads dim but readable, 100 % is full. 0 is dark (the
// screen off); anything else keeps a little light.
static void backlight(int pct) {
  uint32_t duty = (uint32_t)(1023 * pct * pct / 10000);
  if (pct > 0 && duty < 12) duty = 12;
  ledc_set_duty(LEDC_LOW_SPEED_MODE, LEDC_CHANNEL_0, duty);
  ledc_update_duty(LEDC_LOW_SPEED_MODE, LEDC_CHANNEL_0);
}

static void set_brightness(int pct) { backlight(pct); }

// ---------------------------------------------------------------- touch (CST816 on the codec's I2C)

static void touch_init(void) {
  gpio_config_t rst = {.pin_bit_mask = 1ULL << TOUCH_RST, .mode = GPIO_MODE_OUTPUT};
  gpio_config(&rst);
  gpio_set_level(TOUCH_RST, 0);  // a reset pulse: after a flash the chip may still be asleep
  vTaskDelay(pdMS_TO_TICKS(10));
  gpio_set_level(TOUCH_RST, 1);
  vTaskDelay(pdMS_TO_TICKS(60));
  i2c_device_config_t c = {.dev_addr_length = I2C_ADDR_BIT_LEN_7, .device_address = TOUCH_ADDR,
                           .scl_speed_hz = 100000};
  ESP_ERROR_CHECK(i2c_master_bus_add_device(i2c, &c, &touch_dev));
  uint8_t no_sleep[2] = {0xFE, 1};  // keep it awake: asleep it does not answer
  bool ok = i2c_master_transmit(touch_dev, no_sleep, 2, 50) == ESP_OK;
  printf("UI touch %s\n", ok ? "ready" : "did not answer yet");
}

static bool touch_read(int *x, int *y) {
  uint8_t reg = 0x01, d[6];
  if (i2c_master_transmit_receive(touch_dev, &reg, 1, d, sizeof d, 20) != ESP_OK) return false;
  if (!(d[1] & 0x0F)) return false;
  *x = ((d[2] & 0x0F) << 8) | d[3], *y = ((d[4] & 0x0F) << 8) | d[5];
  return true;
}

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
      .gpio_cfg = {.mclk = I2S_MCLK, .bclk = I2S_BCLK, .ws = I2S_WS, .dout = I2S_DOUT, .din = I2S_GPIO_UNUSED},
  };
  std.clk_cfg.mclk_multiple = I2S_MCLK_MULTIPLE_256;
  ESP_ERROR_CHECK(i2s_channel_init_std_mode(tx, &std));
  audio_codec_i2s_cfg_t i2s_cfg = {.port = I2S_NUM_0, .tx_handle = tx};
  audio_codec_i2c_cfg_t i2c_cfg = {.port = I2C_NUM_0, .addr = ES8311_CODEC_DEFAULT_ADDR, .bus_handle = i2c};
  es8311_codec_cfg_t es8311 = {.ctrl_if = audio_codec_new_i2c_ctrl(&i2c_cfg), .gpio_if = audio_codec_new_gpio(),
                               .codec_mode = ESP_CODEC_DEV_WORK_MODE_DAC, .pa_pin = PA_EN, .use_mclk = true,
                               .hw_gain = {.pa_voltage = 3.3, .codec_dac_voltage = 3.3}};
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

// ---------------------------------------------------------------- battery

static adc_oneshot_unit_handle_t adc;
static adc_cali_handle_t cali;
static adc_channel_t bat_channel;
static float bat_mv;

static void battery_init(void) {
  gpio_config_t in = {.pin_bit_mask = 1ULL << CHG_STAT, .mode = GPIO_MODE_INPUT, .pull_up_en = GPIO_PULLUP_ENABLE};
  gpio_config(&in);
  adc_unit_t unit;
  adc_oneshot_io_to_channel(BAT_ADC, &unit, &bat_channel);
  adc_oneshot_unit_init_cfg_t init = {.unit_id = unit};
  ESP_ERROR_CHECK(adc_oneshot_new_unit(&init, &adc));
  adc_oneshot_chan_cfg_t ch = {.atten = ADC_ATTEN_DB_12, .bitwidth = ADC_BITWIDTH_DEFAULT};
  ESP_ERROR_CHECK(adc_oneshot_config_channel(adc, bat_channel, &ch));
  adc_cali_curve_fitting_config_t cc = {.unit_id = unit, .chan = bat_channel, .atten = ch.atten,
                                        .bitwidth = ADC_BITWIDTH_DEFAULT};
  if (adc_cali_create_scheme_curve_fitting(&cc, &cali) != ESP_OK) cali = NULL;
}

// A Li-ion cell at rest keeps most of its charge between 3.7 and 4.0 V.
static int percent_of(int mv) {
  static const int MV[] = {3300, 3610, 3690, 3730, 3770, 3800, 3840, 3870, 3950, 4020, 4110, 4200};
  static const int PCT[] = {0, 5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100};
  if (mv <= MV[0]) return 0;
  for (int i = 1; i < 12; i++)
    if (mv < MV[i]) return PCT[i - 1] + (mv - MV[i - 1]) * (PCT[i] - PCT[i - 1]) / (MV[i] - MV[i - 1]);
  return 100;
}

static void battery_update(void) {
  int total = 0, n = 0, raw, mv;
  for (int i = 0; i < 16; i++)
    if (adc_oneshot_read(adc, bat_channel, &raw) == ESP_OK) total += raw, n++;
  if (!n || !cali || adc_cali_raw_to_voltage(cali, total / n, &mv) != ESP_OK) return;
  mv *= 3;
  if (mv < 2800 || mv > 4500) return;  // no cell: the input floats
  bat_mv = bat_mv < 1 ? mv : bat_mv * 0.9f + mv * 0.1f;
}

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
  static const int keep[] = {PWR_LATCH, LCD_CS, LCD_DC, LCD_RST, LCD_BL, PA_EN, I2C_SDA, I2C_SCL, TOUCH_RST,
                             BTN_BOOT, BTN_PWR, CHG_STAT};  // the buttons and the charger keep their pull-ups
  for (int i = 0; i < (int)(sizeof keep / sizeof keep[0]); i++) gpio_sleep_sel_dis(keep[i]);
  gpio_wakeup_enable(BTN_BOOT, GPIO_INTR_LOW_LEVEL);
  gpio_wakeup_enable(BTN_PWR, GPIO_INTR_LOW_LEVEL);
  esp_sleep_enable_gpio_wakeup();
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
    esp_lcd_panel_disp_sleep(panel, true);
    screen_dark = true;
  } else if (p->screen != PK_SCREEN_OFF && screen_dark) {
    esp_lcd_panel_disp_sleep(panel, false);  // the panel keeps its picture; light comes after the new frame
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
                         .battery = bat_mv > 1 ? percent_of((int)bat_mv) : -1,
                         .charging = gpio_get_level(CHG_STAT) == 0, .version = VERSION, .board = BOARD};
  st->usb = st->charging || usb_serial_jtag_is_connected();  // full on a cable: not charging, still on the cable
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

// Turns off like the Charm: the off animation with its sound, then deep sleep with the battery latch held, woken by
// a press on PWR.
static void power_off(void) {
  fast(true);
  if (screen_dark) {  // turning off by itself after a long time without use: the panel was asleep
    esp_lcd_panel_disp_sleep(panel, false);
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
  set_brightness(0);
  ledc_stop(LEDC_LOW_SPEED_MODE, LEDC_CHANNEL_0, 0);
  esp_lcd_panel_disp_on_off(panel, false);
  while (gpio_get_level(BTN_PWR) == 0) vTaskDelay(pdMS_TO_TICKS(20));  // released, or it would wake at once
  printf("UI off: sleeping until PWR is pressed\n");
  fflush(stdout);
  gpio_hold_en(PWR_LATCH);
  rtc_gpio_pullup_en(BTN_PWR);
  esp_sleep_enable_ext0_wakeup(BTN_PWR, 0);
  esp_deep_sleep_start();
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
  gpio_hold_dis(PWR_LATCH);  // held high while asleep
  gpio_set_direction(PWR_LATCH, GPIO_MODE_OUTPUT);
  gpio_set_level(PWR_LATCH, 1);  // keep the battery path on
  rtc_gpio_deinit(BTN_PWR);
  gpio_config_t btn = {.pin_bit_mask = 1ULL << BTN_PWR | 1ULL << BTN_BOOT, .mode = GPIO_MODE_INPUT,
                       .pull_up_en = GPIO_PULLUP_ENABLE};
  gpio_config(&btn);

  esp_err_t e = nvs_flash_init();
  if (e != ESP_OK) printf("UI settings storage unreadable (%s): using defaults\n", esp_err_to_name(e));
  brightness = setting("bright", 70), volume = setting("volume", 60);
  bool touch_sounds = setting("sounds", 1);
  esp_netif_init();
  esp_event_loop_create_default();

  i2c_master_bus_config_t bus = {.i2c_port = I2C_NUM_0, .sda_io_num = I2C_SDA, .scl_io_num = I2C_SCL,
                                 .clk_source = I2C_CLK_SRC_DEFAULT, .glitch_ignore_cnt = 7,
                                 .flags.enable_internal_pullup = true};
  ESP_ERROR_CHECK(i2c_new_master_bus(&bus, &i2c));
  display_init();
  backlight_init();
  audio_init();
  sounds = xQueueCreate(4, sizeof(pk_sound_t));
  audio_lock = xSemaphoreCreateMutex();
  frame_lock = xSemaphoreCreateMutex();
  console_init();
  pm_init();
  xTaskCreatePinnedToCore(sound_task, "sound", 4096, NULL, 5, NULL, 1);

  memset(frame, 0, LCD_W * LCD_H * sizeof(uint16_t));
  push_frame(true);
  ESP_ERROR_CHECK(esp_lcd_panel_disp_on_off(panel, true));
  set_brightness(brightness);
  fast(true);
  play_boot(PK_BOOT_ON);
  fast(false);

  touch_init();
  battery_init();
  battery_update();
  net_init(VERSION, BOARD);
  port_cloud_start(VERSION, BOARD, MODEL, ui_status);

  pk_ui_init(&HOST, brightness, volume, touch_sounds);
  pk_fb_t fb;
  pk_fb_init(&fb, frame, LCD_W, LCD_H);
  printf("UI ready, version %s, free internal RAM %u bytes\n", VERSION,
         (unsigned)heap_caps_get_free_size(MALLOC_CAP_INTERNAL));

  uint32_t pwr_down = 0, last_bat = 0;
  bool boot_was = false, held = false;
  uint32_t last_tick = 0;
  for (bool first = true;; first = false) {
    uint32_t now = now_ms();
#if POCKON_DEBUG
    bool real_touch = debug_step(now);  // a command's finger, while it is down, stands for the real one
#else
    bool real_touch = true;
#endif
    // With the screen off the touch is not read (this board has no touch interrupt): a button lights it.
    if (!screen_dark && real_touch) {
      int x = 0, y = 0;
      bool down = touch_read(&x, &y);
      pk_ui_touch(down, x, y, now);
    }

    // PWR: a short press goes back; held 2.5 s, the gadget turns off.
    if (gpio_get_level(BTN_PWR) == 0) {
      if (!pwr_down) pwr_down = now ? now : 1;
      if (!held && now - pwr_down >= PWR_HOLD_MS) held = true, power_off();
    } else if (pwr_down) {
      if (!held) pk_ui_button(PK_BTN_BACK, now);
      pwr_down = 0, held = false;
    }
    bool boot = gpio_get_level(BTN_BOOT) == 0;
    if (boot && !boot_was) pk_ui_button(PK_BTN_HOME, now);
    boot_was = boot;

    if (now - last_bat >= 5000) battery_update(), last_bat = now;
    // Dark, the core is asked once a second (its clocks, news from the service); a button is seen within 50 ms.
    bool tick = !screen_dark || now - last_tick >= 1000 || pwr_down || boot;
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
