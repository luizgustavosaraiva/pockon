// Spotpear ESP32-S3-AI-1.54-MUMA with touch (boards/spotpear/esp32-s3-ai-1.54-muma): a 240 x 240 ST7789 on SPI with a
// backlight that lights at low level, CST816 touch on an I2C bus of its own, one ES8311 for the speaker and the
// microphone, the battery through a divider on an ADC pin and a battery latch. Only BOOT reaches the chip: PWR cuts the
// power in hardware, so nothing here reads it.
#include <assert.h>
#include <stdio.h>
#include <string.h>

#include "board.h"
#include "driver/gpio.h"
#include "driver/ledc.h"
#include "driver/rtc_io.h"
#include "driver/spi_master.h"
#include "esp_adc/adc_cali.h"
#include "esp_adc/adc_cali_scheme.h"
#include "esp_adc/adc_oneshot.h"
#include "esp_heap_caps.h"
#include "esp_lcd_panel_io.h"
#include "esp_lcd_panel_ops.h"
#include "esp_lcd_panel_st7789.h"
#include "esp_sleep.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"

const char *const BOARD_TITLE = "Spotpear ESP32-S3-AI-1.54-MUMA";
const char *const BOARD_MODEL = "spotpear-154-muma";
const int8_t BOARD_MOTION[3] = {0};  // no motion sensor

// Pins: boards/spotpear/esp32-s3-ai-1.54-muma/board.json.
#define LCD_SCLK 4
#define LCD_MOSI 2
#define LCD_CS 5
#define LCD_DC 47
#define LCD_RST 38
#define LCD_BL 42        // lights when low
#define PWR_LATCH 3
#define I2C_SDA 15       // the codec's
#define I2C_SCL 14
#define TOUCH_SDA 11     // touch has a bus of its own
#define TOUCH_SCL 7
#define TOUCH_RST 6
#define TOUCH_INT 12
#define TOUCH_ADDR 0x15  // CST816
#define PA_EN 46
#define BTN_BOOT 0       // to GND when pressed
#define BAT_ADC 1        // the cell through a divider by 2
#define CHG_STAT 41      // high while charging
#define PANEL 240
#define BAND_ROWS 12  // two of them: one is filled while the other goes out

const pk_panel_t BOARD_PANEL = {.w = PANEL, .h = PANEL, .density = 866, .fonts = &pk_fonts_100};
const int BOARD_STRIP = 60;
const board_audio_t BOARD_AUDIO = {.mclk = 16, .bclk = 9, .ws = 45, .dout = 8, .din = 10, .pa = PA_EN, .pa_voltage = 3.3f,
                                   .mic_on_speaker = true};

static esp_lcd_panel_handle_t panel;
static SemaphoreHandle_t sent;
static uint16_t *bands[2];
static bool sending;
static i2c_master_bus_handle_t i2c;
static i2c_master_dev_handle_t touch_dev;

void board_early(void) {
  gpio_deep_sleep_hold_dis();
  gpio_hold_dis(LCD_BL), gpio_hold_dis(PWR_LATCH);  // held while asleep
  gpio_set_direction(PWR_LATCH, GPIO_MODE_OUTPUT);
  gpio_set_level(PWR_LATCH, 1);  // keep the battery path on
  rtc_gpio_deinit(BTN_BOOT);  // it woke the board
  gpio_config_t btn = {.pin_bit_mask = 1ULL << BTN_BOOT, .mode = GPIO_MODE_INPUT, .pull_up_en = GPIO_PULLUP_ENABLE};
  gpio_config(&btn);
}

// ---------------------------------------------------------------- panel

static bool on_sent(esp_lcd_panel_io_handle_t io, esp_lcd_panel_io_event_data_t *e, void *ctx) {
  BaseType_t woken = pdFALSE;
  xSemaphoreGiveFromISR(sent, &woken);
  return woken == pdTRUE;
}

static void backlight_init(void) {
  ledc_timer_config_t t = {.speed_mode = LEDC_LOW_SPEED_MODE, .duty_resolution = LEDC_TIMER_10_BIT,
                           .timer_num = LEDC_TIMER_0, .freq_hz = 5000, .clk_cfg = LEDC_AUTO_CLK};
  ESP_ERROR_CHECK(ledc_timer_config(&t));
  ledc_channel_config_t c = {.gpio_num = LCD_BL, .speed_mode = LEDC_LOW_SPEED_MODE, .channel = LEDC_CHANNEL_0,
                             .timer_sel = LEDC_TIMER_0, .duty = 0, .flags.output_invert = 1};
  ESP_ERROR_CHECK(ledc_channel_config(&c));
}

i2c_master_bus_handle_t board_init(void) {
  i2c_master_bus_config_t bus = {.i2c_port = I2C_NUM_0, .sda_io_num = I2C_SDA, .scl_io_num = I2C_SCL,
                                 .clk_source = I2C_CLK_SRC_DEFAULT, .glitch_ignore_cnt = 7,
                                 .flags.enable_internal_pullup = true};
  ESP_ERROR_CHECK(i2c_new_master_bus(&bus, &i2c));
  spi_bus_config_t sb = {.sclk_io_num = LCD_SCLK, .mosi_io_num = LCD_MOSI, .miso_io_num = -1, .quadwp_io_num = -1,
                         .quadhd_io_num = -1, .max_transfer_sz = PANEL * BAND_ROWS * sizeof(uint16_t)};
  ESP_ERROR_CHECK(spi_bus_initialize(SPI2_HOST, &sb, SPI_DMA_CH_AUTO));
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
  for (int i = 0; i < 2; i++) {
    bands[i] = heap_caps_malloc(PANEL * BAND_ROWS * sizeof(uint16_t), MALLOC_CAP_DMA | MALLOC_CAP_INTERNAL);
    assert(bands[i]);
  }
  static const uint16_t black[PANEL * 8];
  for (int y = 0; y < PANEL; y += 8) board_send(black, y, 8, 0, PANEL);
  ESP_ERROR_CHECK(esp_lcd_panel_disp_on_off(panel, true));
  backlight_init();
  return i2c;
}

void board_send(const uint16_t *px, int y0, int rows, int x0, int x1) {
  static int k;  // the buffer to fill: the other may still be going out
  for (int w = x1 - x0; rows > 0; k ^= 1) {
    int n = PANEL * BAND_ROWS / w < rows ? PANEL * BAND_ROWS / w : rows;
    uint16_t *out = bands[k];
    for (int y = 0; y < n; y++)
      for (int x = x0; x < x1; x++) {
        uint16_t c = px[y * PANEL + x];
        *out++ = (uint16_t)(c << 8 | c >> 8);  // the panel wants big-endian
      }
    if (sending) xSemaphoreTake(sent, portMAX_DELAY);
    ESP_ERROR_CHECK(esp_lcd_panel_draw_bitmap(panel, x0, y0, x1, y0 + n, bands[k]));
    sending = true;
    y0 += n, rows -= n, px += n * PANEL;
  }
}

// The eye sees light about as the square of the duty: 10 % reads dim but readable, 100 % is full. 0 is dark (the
// screen off); anything else keeps a little light.
void board_light(int pct) {
  uint32_t duty = (uint32_t)(1023 * pct * pct / 10000);
  if (pct > 0 && duty < 12) duty = 12;
  ledc_set_duty(LEDC_LOW_SPEED_MODE, LEDC_CHANNEL_0, duty);
  ledc_update_duty(LEDC_LOW_SPEED_MODE, LEDC_CHANNEL_0);
}

bool board_panel_sleep(bool sleep) {  // the ST7789 keeps its picture asleep
  esp_lcd_panel_disp_sleep(panel, sleep);
  return false;
}

// ---------------------------------------------------------------- touch (CST816 on its own I2C)

void board_touch_init(void) {
  gpio_config_t rst = {.pin_bit_mask = 1ULL << TOUCH_RST, .mode = GPIO_MODE_OUTPUT};
  gpio_config(&rst);
  gpio_set_level(TOUCH_RST, 0);  // a reset pulse: after a flash the chip may still be asleep
  vTaskDelay(pdMS_TO_TICKS(10));
  gpio_set_level(TOUCH_RST, 1);
  vTaskDelay(pdMS_TO_TICKS(60));
  i2c_master_bus_handle_t bus;
  i2c_master_bus_config_t b = {.i2c_port = I2C_NUM_1, .sda_io_num = TOUCH_SDA, .scl_io_num = TOUCH_SCL,
                               .clk_source = I2C_CLK_SRC_DEFAULT, .glitch_ignore_cnt = 7,
                               .flags.enable_internal_pullup = true};
  ESP_ERROR_CHECK(i2c_new_master_bus(&b, &bus));
  i2c_device_config_t c = {.dev_addr_length = I2C_ADDR_BIT_LEN_7, .device_address = TOUCH_ADDR,
                           .scl_speed_hz = 100000};
  ESP_ERROR_CHECK(i2c_master_bus_add_device(bus, &c, &touch_dev));
  uint8_t no_sleep[2] = {0xFE, 1};  // keep it awake: asleep it does not answer
  bool ok = i2c_master_transmit(touch_dev, no_sleep, 2, 50) == ESP_OK;
  printf("UI touch %s\n", ok ? "ready" : "did not answer yet");
}

bool board_touch(int *x, int *y) {
  uint8_t reg = 0x01, d[6];
  if (i2c_master_transmit_receive(touch_dev, &reg, 1, d, sizeof d, 20) != ESP_OK) return false;
  if (!(d[1] & 0x0F)) return false;
  *x = ((d[2] & 0x0F) << 8) | d[3], *y = ((d[4] & 0x0F) << 8) | d[5];
  return true;
}

bool board_touch_dark(void) { return false; }  // no touch line: with the screen off a button lights it

// ---------------------------------------------------------------- battery

static adc_oneshot_unit_handle_t adc;
static adc_cali_handle_t cali;
static adc_channel_t bat_channel;
static float bat_mv;

void board_battery_init(void) {
  gpio_config_t in = {.pin_bit_mask = 1ULL << CHG_STAT, .mode = GPIO_MODE_INPUT, .pull_down_en = GPIO_PULLDOWN_ENABLE};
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

void board_battery_update(void) {
  int total = 0, n = 0, raw, mv;
  for (int i = 0; i < 16; i++)
    if (adc_oneshot_read(adc, bat_channel, &raw) == ESP_OK) total += raw, n++;
  if (!n || !cali || adc_cali_raw_to_voltage(cali, total / n, &mv) != ESP_OK) return;
  mv *= 2;
  if (mv < 2800 || mv > 4500) return;  // no cell: the input floats
  bat_mv = bat_mv < 1 ? mv : bat_mv * 0.9f + mv * 0.1f;
}

int board_battery(void) { return bat_mv > 1 ? percent_of((int)bat_mv) : -1; }
bool board_charging(void) { return gpio_get_level(CHG_STAT) == 1; }
bool board_external_power(void) { return board_charging(); }  // full on a cable reads as not charging

// ---------------------------------------------------------------- buttons, sleep, off

const bool BOARD_KEYS = false;
bool board_boot_down(void) { return gpio_get_level(BTN_BOOT) == 0; }
bool board_plus_down(void) { return false; }

pwr_event_t board_pwr(uint32_t now, bool *busy) {
  *busy = false;
  return PWR_NONE;
}

void board_sleep_pins(void) {
  static const int keep[] = {PWR_LATCH, LCD_CS, LCD_DC, LCD_RST, LCD_BL, PA_EN, I2C_SDA, I2C_SCL, TOUCH_SDA, TOUCH_SCL,
                             TOUCH_RST, TOUCH_INT, BTN_BOOT, CHG_STAT};  // BOOT and the charger keep their pulls
  for (int i = 0; i < (int)(sizeof keep / sizeof keep[0]); i++) gpio_sleep_sel_dis(keep[i]);
  gpio_wakeup_enable(BTN_BOOT, GPIO_INTR_LOW_LEVEL);
  esp_sleep_enable_gpio_wakeup();
}

// Lets go of the battery latch: on the battery the power ends here, and the PWR button brings it back. On a cable the
// chip stays fed: it sleeps deeply until BOOT is pressed.
void board_off(void) {
  board_light(0);
  esp_lcd_panel_disp_on_off(panel, false);
  while (gpio_get_level(BTN_BOOT) == 0) vTaskDelay(pdMS_TO_TICKS(20));  // released, or it would wake at once
  printf("UI off: sleeping until BOOT is pressed\n");
  fflush(stdout);
  ledc_stop(LEDC_LOW_SPEED_MODE, LEDC_CHANNEL_0, 1);  // high: dark
  gpio_hold_en(LCD_BL);
  gpio_deep_sleep_hold_en();
  gpio_set_level(PWR_LATCH, 0);
  gpio_hold_en(PWR_LATCH);
  rtc_gpio_pullup_en(BTN_BOOT);
  esp_sleep_enable_ext0_wakeup(BTN_BOOT, 0);
  esp_deep_sleep_start();
}
