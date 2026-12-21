// Pockon's screens on the Waveshare ESP32-S3-Touch-LCD-1.54: the boot, then Home, the apps and Settings from
// gadget/src/ui.c, with touch, the buttons, brightness, volume, sounds, the battery, and Wi-Fi to set the clock.
// PWR: a press goes back, holding it 2.5 s turns the gadget off. BOOT: a press goes Home. "shot" on the USB serial
// port sends a screenshot (bench/tools/screenshot.py); "open <screen>" opens a screen by name, for checking them.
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

#define VERSION "0.1.0"
#define BOARD "Waveshare ESP32-S3-Touch-LCD-1.54"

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

// The eye sees light about as the square of the duty: 10 % reads dim but readable, 100 % is full.
static void set_brightness(int pct) {
  uint32_t duty = (uint32_t)(1023 * pct * pct / 10000);
  if (duty < 12) duty = 12;
  ledc_set_duty(LEDC_LOW_SPEED_MODE, LEDC_CHANNEL_0, duty);
  ledc_update_duty(LEDC_LOW_SPEED_MODE, LEDC_CHANNEL_0);
}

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
static int codec_volume(int pct) { return pct ? 40 + pct * 50 / 100 : 0; }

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

// A short, soft tone: it rises in `attack` seconds (no click at the start) and fades away exponentially, so it
// rings instead of beeping. The volume tick is G5, a note of the boot sound; the touch click is short and quiet.
static void tone(int16_t *out, uint64_t f, float hz, float len, float attack, float amp) {
  for (int i = 0; i < CHUNK; i++) {
    float t = (float)(f + i) / RATE;
    if (t >= len) {
      out[i] = 0;
      continue;
    }
    float env = (t < attack ? t / attack : 1) * expf(-5 * t / len) * (1 - t / len);
    out[i] = (int16_t)(amp * env * sinf(2 * (float)M_PI * hz * t));
  }
}

static void play_sound(pk_sound_t s, int vol) {
  static int16_t mono[CHUNK];
  if (!vol) return;
  xSemaphoreTake(audio_lock, portMAX_DELAY);
  if (codec_on(vol)) {
    uint64_t f = 0;
    for (bool more = true; more; f += CHUNK) {
      if (s == PK_SOUND_CLICK) tone(mono, f, 1760, 0.018f, 0.002f, 4500), more = f + CHUNK < RATE * 18 / 1000;
      else if (s == PK_SOUND_TICK) tone(mono, f, 784, 0.18f, 0.008f, 7000), more = f + CHUNK < RATE * 180 / 1000;
      else more = pk_boot_audio(PK_BOOT_ON, mono, CHUNK, RATE, f);
      write_mono(mono);
    }
  }
  xSemaphoreGive(audio_lock);
}

static void sound_task(void *arg) {
  pk_sound_t s;
  for (;;) {
    if (xQueueReceive(sounds, &s, codec_open ? pdMS_TO_TICKS(3000) : portMAX_DELAY)) {
      play_sound(s, volume);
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

// ---------------------------------------------------------------- Wi-Fi and the clock

typedef struct { char ssid[33]; char pass[65]; } network_t;  // as the Charm firmware saved them

static struct {
  pk_wifi_state_t state;
  char ssid[33], ip[16], why[64];
  int reason;
} net;
static SemaphoreHandle_t net_lock;
static EventGroupHandle_t net_ev;
#define NET_UP BIT0
#define NET_DOWN BIT1

static void wifi_event(void *arg, esp_event_base_t base, int32_t id, void *data) {
  if (base == WIFI_EVENT && id == WIFI_EVENT_STA_DISCONNECTED) {
    net.reason = ((wifi_event_sta_disconnected_t *)data)->reason;
    xEventGroupSetBits(net_ev, NET_DOWN);
  } else if (base == IP_EVENT && id == IP_EVENT_STA_GOT_IP) {
    esp_ip4_addr_t ip = ((ip_event_got_ip_t *)data)->ip_info.ip;
    xSemaphoreTake(net_lock, portMAX_DELAY);
    snprintf(net.ip, sizeof net.ip, IPSTR, IP2STR(&ip));
    net.state = PK_WIFI_CONNECTED, net.why[0] = 0;
    xSemaphoreGive(net_lock);
    xEventGroupSetBits(net_ev, NET_UP);
  }
}

// Pockon keeps its networks in "pockon"/"wifi". A gadget that ran the Charm firmware brings them from "wifi"/"nets".
static int load_networks(network_t *nets, int max) {
  nvs_handle_t h;
  size_t len = max * sizeof nets[0];
  if (nvs_open("pockon", NVS_READONLY, &h) == ESP_OK) {
    esp_err_t e = nvs_get_blob(h, "wifi", nets, &len);
    nvs_close(h);
    if (e == ESP_OK) return len / sizeof nets[0];
  }
  len = max * sizeof nets[0];
  if (nvs_open("wifi", NVS_READONLY, &h) != ESP_OK) return 0;
  esp_err_t e = nvs_get_blob(h, "nets", nets, &len);
  nvs_close(h);
  if (e != ESP_OK) return 0;
  if (nvs_open("pockon", NVS_READWRITE, &h) == ESP_OK) {
    nvs_set_blob(h, "wifi", nets, len);
    nvs_commit(h);
    nvs_close(h);
    printf("UI wifi: %d network(s) brought from the Charm settings\n", (int)(len / sizeof nets[0]));
  }
  return len / sizeof nets[0];
}

static void set_net(pk_wifi_state_t st, const char *ssid, const char *why) {
  xSemaphoreTake(net_lock, portMAX_DELAY);
  net.state = st;
  if (ssid) snprintf(net.ssid, sizeof net.ssid, "%s", ssid);
  snprintf(net.why, sizeof net.why, "%s", why ? why : "");
  xSemaphoreGive(net_lock);
}

static void reason_words(char *out, size_t n, const char *ssid, int reason) {
  if (reason == WIFI_REASON_AUTH_FAIL || reason == WIFI_REASON_4WAY_HANDSHAKE_TIMEOUT ||
      reason == WIFI_REASON_HANDSHAKE_TIMEOUT)
    snprintf(out, n, "A senha de %s não foi aceita.", ssid);
  else if (reason == WIFI_REASON_NO_AP_FOUND)
    snprintf(out, n, "A rede %s não está ao alcance.", ssid);
  else
    snprintf(out, n, "%s recusou a conexão (motivo %d).", ssid, reason);
}

static void wifi_task(void *arg) {
  network_t nets[5];
  int n = load_networks(nets, 5);
  if (!n) {
    set_net(PK_WIFI_NONE, "", NULL);
    printf("UI wifi: no saved network\n");
    vTaskDelete(NULL);
  }
  esp_netif_create_default_wifi_sta();
  wifi_init_config_t cfg = WIFI_INIT_CONFIG_DEFAULT();
  ESP_ERROR_CHECK(esp_wifi_init(&cfg));
  esp_event_handler_register(WIFI_EVENT, WIFI_EVENT_STA_DISCONNECTED, wifi_event, NULL);
  esp_event_handler_register(IP_EVENT, IP_EVENT_STA_GOT_IP, wifi_event, NULL);
  esp_wifi_set_mode(WIFI_MODE_STA);
  esp_wifi_start();
  esp_sntp_config_t sntp = ESP_NETIF_SNTP_DEFAULT_CONFIG("pool.ntp.org");
  setenv("TZ", TZ, 1);
  tzset();
  bool sntp_on = false;
  for (int i = 0;; i = (i + 1) % n) {
    wifi_config_t wc = {0};
    strlcpy((char *)wc.sta.ssid, nets[i].ssid, sizeof wc.sta.ssid);
    strlcpy((char *)wc.sta.password, nets[i].pass, sizeof wc.sta.password);
    esp_wifi_set_config(WIFI_IF_STA, &wc);
    memset(&wc, 0, sizeof wc);
    set_net(PK_WIFI_CONNECTING, nets[i].ssid, NULL);
    xEventGroupClearBits(net_ev, NET_UP | NET_DOWN);
    esp_wifi_connect();
    EventBits_t b = xEventGroupWaitBits(net_ev, NET_UP | NET_DOWN, false, false, pdMS_TO_TICKS(15000));
    if (b & NET_UP) {
      printf("UI wifi: joined %s\n", nets[i].ssid);
      if (!sntp_on) sntp_on = esp_netif_sntp_init(&sntp) == ESP_OK;
      xEventGroupClearBits(net_ev, NET_DOWN);
      xEventGroupWaitBits(net_ev, NET_DOWN, false, false, portMAX_DELAY);  // stays until it drops
      printf("UI wifi: dropped from %s (reason %d)\n", nets[i].ssid, net.reason);
    }
    char why[64];
    if (b & NET_UP) snprintf(why, sizeof why, "A conexão com %s caiu. Tentando de novo.", nets[i].ssid);
    else if (b & NET_DOWN) reason_words(why, sizeof why, nets[i].ssid, net.reason);
    else snprintf(why, sizeof why, "%s não respondeu.", nets[i].ssid);
    esp_wifi_disconnect();
    set_net(PK_WIFI_FAILED, nets[i].ssid, why);
    vTaskDelay(pdMS_TO_TICKS(i == n - 1 ? 10000 : 1000));  // a pause after trying every network
  }
}

// ---------------------------------------------------------------- screenshot over USB

// "shot" sent on the USB serial port answers with what the panel shows: "SHOT 240 240", the RGB565 pixels (little
// endian) in base64 lines, then "SHOT END". bench/tools/screenshot.py turns it into a PNG.
static SemaphoreHandle_t frame_lock;
static QueueHandle_t opens;  // "open <screen>" from the console, applied by the main loop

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

static void console_task(void *arg) {
  char cmd[32];
  int n = 0;
  for (;;) {
    uint8_t ch;
    if (usb_serial_jtag_read_bytes(&ch, 1, portMAX_DELAY) != 1) continue;
    if (ch == '\n' || ch == '\r') {
      cmd[n] = 0;
      if (!strcmp(cmd, "shot")) dump_screen(frame);
      else if (!strncmp(cmd, "open ", 5)) {
        char name[32];
        memcpy(name, cmd + 5, sizeof cmd - 5);  // cmd ends in a NUL within its 32 bytes
        xQueueSend(opens, name, 0);
      }
      n = 0;
    } else if (n < (int)sizeof cmd - 1) {
      cmd[n++] = (char)ch;
    }
  }
}

static void console_init(void) {
  usb_serial_jtag_driver_config_t c = USB_SERIAL_JTAG_DRIVER_CONFIG_DEFAULT();
  if (usb_serial_jtag_driver_install(&c) != ESP_OK) return;
  usb_serial_jtag_vfs_use_driver();  // printf through the driver too, so the two never mix
  xTaskCreatePinnedToCore(console_task, "console", 3072, NULL, 3, NULL, 0);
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
  xSemaphoreTake(net_lock, portMAX_DELAY);
  st->wifi = net.state;
  memcpy(st->ssid, net.ssid, sizeof st->ssid);
  memcpy(st->ip, net.ip, sizeof st->ip);
  memcpy(st->wifi_why, net.why, sizeof st->wifi_why);
  xSemaphoreGive(net_lock);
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
                                  .sound = ui_sound, .power_off = power_off, .save = save_setting};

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
  net_lock = xSemaphoreCreateMutex();
  net_ev = xEventGroupCreate();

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
  opens = xQueueCreate(2, 32);
  console_init();
  xTaskCreatePinnedToCore(sound_task, "sound", 4096, NULL, 5, NULL, 1);

  memset(frame, 0, LCD_W * LCD_H * sizeof(uint16_t));
  push_frame(true);
  ESP_ERROR_CHECK(esp_lcd_panel_disp_on_off(panel, true));
  set_brightness(brightness);
  play_boot(PK_BOOT_ON);

  touch_init();
  battery_init();
  battery_update();
  xTaskCreatePinnedToCore(wifi_task, "wifi", 6144, NULL, 4, NULL, 0);

  pk_ui_init(&HOST, brightness, volume, touch_sounds);
  pk_fb_t fb;
  pk_fb_init(&fb, frame, LCD_W, LCD_H);
  printf("UI ready, version %s, free internal RAM %u bytes\n", VERSION,
         (unsigned)heap_caps_get_free_size(MALLOC_CAP_INTERNAL));

  uint32_t pwr_down = 0, last_bat = 0;
  bool boot_was = false, held = false;
  for (bool first = true;; first = false) {
    uint32_t now = now_ms();
    int x = 0, y = 0;
    bool down = touch_read(&x, &y);
    pk_ui_touch(down, x, y, now);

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

    char name[32];
    if (xQueueReceive(opens, name, 0) && !pk_ui_open(name, now)) printf("UI open: no screen \"%s\"\n", name);
    if (now - last_bat >= 5000) battery_update(), last_bat = now;
    if (pk_ui_tick(now) || first) {
      int64_t t0 = esp_timer_get_time();
      pk_ui_draw(&fb, now);
      int64_t t1 = esp_timer_get_time();
      xSemaphoreTake(frame_lock, portMAX_DELAY);
      int rows = push_frame(false);
      xSemaphoreGive(frame_lock);
      if (rows > 120)  // big changes only: a new screen
        printf("UI frame: draw %lld us, %d rows sent in %lld us\n", t1 - t0, rows, esp_timer_get_time() - t1);
    }
    vTaskDelay(pdMS_TO_TICKS(15));
  }
}
