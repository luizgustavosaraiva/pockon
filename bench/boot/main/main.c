// Pockon boot and power-off screens on the Waveshare ESP32-S3-LCD-1.54 (boards/waveshare/esp32-s3-lcd-1.54). It runs
// the core's boot module (gadget/src/boot.c): the picture is drawn only when it changes, the tones are synthesized
// while they play, and the serial log measures how long each update takes. Lines start with "BOOT ".
// After the boot the logo stays on screen. Holding PWR for 2.5 s plays the power-off screen and turns the gadget off
// (deep sleep, like the Charm); a press on PWR turns it on again, with the boot screen.
#include <string.h>

#include "driver/gpio.h"
#include "driver/rtc_io.h"
#include "esp_sleep.h"
#include "driver/i2c_master.h"
#include "driver/i2s_std.h"
#include "driver/spi_master.h"
#include "esp_codec_dev.h"
#include "esp_codec_dev_defaults.h"
#include "esp_heap_caps.h"
#include "esp_lcd_panel_io.h"
#include "esp_lcd_panel_ops.h"
#include "esp_lcd_panel_st7789.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "pockon/boot.h"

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
#define BTN_PWR 5  // to GND when pressed
#define PWR_HOLD_MS 2500

#define RATE 16000
#define BAND_ROWS 24  // rows sent to the panel at a time

static esp_lcd_panel_handle_t panel;
static SemaphoreHandle_t sent;
static uint16_t *band;
static esp_codec_dev_handle_t speaker;
static int64_t start_us;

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
  assert(band);
}

// Draws rows [y0, y1) of the boot screen at moment `ms`. Returns the microseconds spent computing the pixels.
static int64_t draw(pk_boot_mode_t mode, int y0, int y1, uint32_t ms, const pk_boot_layout_t *l) {
  int64_t compute = 0;
  for (int y = y0; y < y1; y += BAND_ROWS) {
    int rows = y1 - y < BAND_ROWS ? y1 - y : BAND_ROWS;
    int64_t t = esp_timer_get_time();
    pk_boot_render_rows(mode, band, LCD_W, y, rows, l, ms, true);
    compute += esp_timer_get_time() - t;
    ESP_ERROR_CHECK(esp_lcd_panel_draw_bitmap(panel, 0, y, LCD_W, y + rows, band));
    xSemaphoreTake(sent, portMAX_DELAY);
  }
  return compute;
}

static void audio_init(void) {
  i2c_master_bus_config_t i2c = {.i2c_port = I2C_NUM_0, .sda_io_num = I2C_SDA, .scl_io_num = I2C_SCL,
                                 .clk_source = I2C_CLK_SRC_DEFAULT, .glitch_ignore_cnt = 7,
                                 .flags.enable_internal_pullup = true};
  i2c_master_bus_handle_t bus;
  ESP_ERROR_CHECK(i2c_new_master_bus(&i2c, &bus));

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
  audio_codec_i2c_cfg_t i2c_cfg = {.port = I2C_NUM_0, .addr = ES8311_CODEC_DEFAULT_ADDR, .bus_handle = bus};
  es8311_codec_cfg_t es8311 = {.ctrl_if = audio_codec_new_i2c_ctrl(&i2c_cfg), .gpio_if = audio_codec_new_gpio(),
                               .codec_mode = ESP_CODEC_DEV_WORK_MODE_DAC, .pa_pin = PA_EN, .use_mclk = true,
                               .hw_gain = {.pa_voltage = 3.3, .codec_dac_voltage = 3.3}};
  esp_codec_dev_cfg_t cfg = {.dev_type = ESP_CODEC_DEV_TYPE_OUT, .codec_if = es8311_codec_new(&es8311),
                             .data_if = audio_codec_new_i2s_data(&i2s_cfg)};
  speaker = esp_codec_dev_new(&cfg);
}

// The codec and its amplifier are on only while a sound plays.
static void sound_open(void) {
  esp_codec_dev_sample_info_t fmt = {.bits_per_sample = 16, .channel = 2, .sample_rate = RATE};
  ESP_ERROR_CHECK(esp_codec_dev_open(speaker, &fmt) == ESP_CODEC_DEV_OK ? ESP_OK : ESP_FAIL);
  esp_codec_dev_set_out_vol(speaker, 80);
}

static pk_boot_mode_t playing;
static SemaphoreHandle_t sound_done;

// Plays the sound of `playing` in 10 ms chunks from the shared start time, then closes the codec (and its amplifier).
static void sound_task(void *arg) {
  enum { CHUNK = RATE / 100 };
  static int16_t mono[CHUNK], stereo[CHUNK * 2];
  int64_t synth_us = 0;
  uint64_t frame = 0;
  bool more = true;
  while (more) {
    int64_t t = esp_timer_get_time();
    more = pk_boot_audio(playing, mono, CHUNK, RATE, frame);
    synth_us += esp_timer_get_time() - t;
    for (int i = 0; i < CHUNK; i++) stereo[2 * i] = stereo[2 * i + 1] = mono[i];
    esp_codec_dev_write(speaker, stereo, sizeof(stereo));
    frame += CHUNK;
  }
  printf("BOOT sound done at %lld ms, synthesis %lld us for %llu ms of audio\n",
         (esp_timer_get_time() - start_us) / 1000, synth_us, frame * 1000 / RATE);
  esp_codec_dev_close(speaker);
  xSemaphoreGive(sound_done);
  vTaskDelete(NULL);
}

// Plays one animation with its sound. Each change lights or puts out whole grid rows: only those are sent.
static void play(pk_boot_mode_t mode, const pk_boot_layout_t *l) {
  playing = mode;
  sound_open();
  start_us = esp_timer_get_time();
  xTaskCreatePinnedToCore(sound_task, "boot_sound", 4096, NULL, 5, NULL, 1);
  for (uint32_t at = pk_boot_next_change(mode, 0); at != UINT32_MAX; at = pk_boot_next_change(mode, at)) {
    int64_t wait = (int64_t)at * 1000 - (esp_timer_get_time() - start_us);
    if (wait > 1000) vTaskDelay(pdMS_TO_TICKS(wait / 1000));
    while (esp_timer_get_time() - start_us < (int64_t)at * 1000) {
    }
    int first, last;
    pk_boot_changed_rows(mode, at, &first, &last);
    int64_t t = esp_timer_get_time();
    int64_t compute = draw(mode, l->y + first * l->cell, l->y + (last + 1) * l->cell, at, l);
    printf("BOOT %s update at %lu ms (late %lld us): rows %d, pixels %lld us, compute + send %lld us\n",
           mode == PK_BOOT_ON ? "on" : "off", (unsigned long)at, (t - start_us) - (int64_t)at * 1000,
           (last - first + 1) * l->cell, compute, esp_timer_get_time() - t);
  }
  xSemaphoreTake(sound_done, portMAX_DELAY);
  int64_t rest = (int64_t)pk_boot_end_ms(mode) * 1000 - (esp_timer_get_time() - start_us);
  if (rest > 0) vTaskDelay(pdMS_TO_TICKS(rest / 1000));
}

// Turns the gadget off like the Charm: deep sleep with the battery latch held, woken by a press on PWR.
static void power_off(void) {
  gpio_set_level(LCD_BL, 0);
  esp_lcd_panel_disp_on_off(panel, false);
  while (gpio_get_level(BTN_PWR) == 0) vTaskDelay(pdMS_TO_TICKS(20));  // released, or it would wake at once
  printf("BOOT off: sleeping until PWR is pressed\n");
  fflush(stdout);
  gpio_hold_en(PWR_LATCH);
  rtc_gpio_pullup_en(BTN_PWR);
  esp_sleep_enable_ext0_wakeup(BTN_PWR, 0);
  esp_deep_sleep_start();
}

void app_main(void) {
  gpio_hold_dis(PWR_LATCH);  // held high while asleep
  gpio_set_direction(PWR_LATCH, GPIO_MODE_OUTPUT);
  gpio_set_level(PWR_LATCH, 1);  // keep the battery path on
  rtc_gpio_deinit(BTN_PWR);
  gpio_config_t btn = {.pin_bit_mask = 1ULL << BTN_PWR, .mode = GPIO_MODE_INPUT, .pull_up_en = GPIO_PULLUP_ENABLE};
  gpio_config(&btn);
  sound_done = xSemaphoreCreateBinary();
  display_init();
  audio_init();

  pk_boot_layout_t l = pk_boot_layout(LCD_W, LCD_H);
  draw(PK_BOOT_ON, 0, LCD_H, 0, &l);  // black first, then light the screen
  ESP_ERROR_CHECK(esp_lcd_panel_disp_on_off(panel, true));
  gpio_set_direction(LCD_BL, GPIO_MODE_OUTPUT);
  gpio_set_level(LCD_BL, 1);

  printf("BOOT start (%s), cell %d px, mark at %d,%d, free internal RAM %u bytes\n",
         (esp_sleep_get_wakeup_causes() & BIT(ESP_SLEEP_WAKEUP_EXT0)) ? "woken by PWR" : "power on", l.cell, l.x, l.y,
         (unsigned)heap_caps_get_free_size(MALLOC_CAP_INTERNAL));
  play(PK_BOOT_ON, &l);
  printf("BOOT ready: hold PWR for %d ms to turn off\n", PWR_HOLD_MS);

  // The logo stays on screen. Holding PWR for 2.5 s turns the gadget off.
  int64_t pressed_at = 0;
  for (;;) {
    vTaskDelay(pdMS_TO_TICKS(20));
    if (gpio_get_level(BTN_PWR) != 0) {
      pressed_at = 0;
      continue;
    }
    if (!pressed_at) pressed_at = esp_timer_get_time();
    if (esp_timer_get_time() - pressed_at >= PWR_HOLD_MS * 1000LL) break;
  }
  play(PK_BOOT_OFF, &l);
  power_off();
}
