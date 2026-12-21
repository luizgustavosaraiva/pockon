// Waveshare ESP32-S3-Touch-AMOLED-1.75C (boards/waveshare/esp32-s3-touch-amoled-1.75c): a round 466 x 466 AMOLED
// (CO5300 on QSPI) with its light set by a command, CST9217 touch, and an AXP2101 that holds the battery, measures it
// and owns the PWR key. Pins and the panel's start commands come from Waveshare's own board package (BSP 3.0.1).
//
// The core draws 240 x 240. Here that picture is shown 4/3 bigger, 320 x 320, in the middle of the circle: the
// biggest square that fits in it. Every 3 pixels become 4 by weight (a, (a+2b)/3, (2b+c)/3, c), across and down, so
// lines keep one thickness and text stays smooth. Around it the panel stays black, which on an AMOLED is light off.
// PWR: a press goes back, held 2.5 s it turns the gadget off (the AXP2101 cuts the power; a press turns it on).
#include <assert.h>
#include <stdio.h>
#include <string.h>

#include "board.h"
#include "driver/gpio.h"
#include "driver/spi_master.h"
#include "esp_heap_caps.h"
#include "esp_lcd_co5300.h"
#include "esp_lcd_panel_io.h"
#include "esp_lcd_panel_ops.h"
#include "esp_lcd_touch_cst9217.h"
#include "esp_sleep.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"

const char *const BOARD_TITLE = "Waveshare ESP32-S3-Touch-AMOLED-1.75C";
const char *const BOARD_MODEL = "waveshare-amoled-175c";

// Pins: boards/waveshare/esp32-s3-touch-amoled-1.75c/board.json.
#define LCD_CS 12
#define LCD_PCLK 38
#define LCD_D0 4
#define LCD_D1 5
#define LCD_D2 6
#define LCD_D3 7
#define LCD_RST 1
#define TOUCH_RST 2
#define TOUCH_INT 11
#define I2C_SDA 15
#define I2C_SCL 14
#define BTN_BOOT 0
#define PMU_ADDR 0x34  // AXP2101

#define PANEL 466
#define SHOW 320                   // the picture's side on the panel: UI_W * 4 / 3
#define AT 72                      // where it starts, across and down: even, as the panel wants
#define BAND 8                     // panel rows sent at a time (6 of the core's), in two buffers: one is filled
#define BAND_SRC (BAND * 3 / 4)    // while the other goes out

const board_audio_t BOARD_AUDIO = {.mclk = 16, .bclk = 9, .ws = 45, .dout = 8, .pa = 46, .pa_voltage = 5.0f};

static const co5300_lcd_init_cmd_t INIT[] = {  // the BSP's: RGB565, the light at full, the panel's window
    {0xFE, (uint8_t[]){0x20}, 1, 0},
    {0x19, (uint8_t[]){0x10}, 1, 0},
    {0x1C, (uint8_t[]){0xA0}, 1, 0},
    {0xFE, (uint8_t[]){0x00}, 1, 0},
    {0xC4, (uint8_t[]){0x80}, 1, 0},
    {0x3A, (uint8_t[]){0x55}, 1, 0},
    {0x35, (uint8_t[]){0x00}, 1, 0},
    {0x53, (uint8_t[]){0x20}, 1, 0},
    {0x51, (uint8_t[]){0x00}, 1, 0},  // dark until the first picture is on it
    {0x63, (uint8_t[]){0xFF}, 1, 0},
    {0x2A, (uint8_t[]){0x00, 0x06, 0x01, 0xD7}, 4, 0},
    {0x2B, (uint8_t[]){0x00, 0x00, 0x01, 0xD1}, 4, 600},
    {0x11, NULL, 0, 600},
    {0x29, NULL, 0, 0},
};

static esp_lcd_panel_handle_t panel;
static esp_lcd_panel_io_handle_t io;
static SemaphoreHandle_t sent;
static uint16_t *bands[2];
static bool sending;
static i2c_master_bus_handle_t i2c;
static i2c_master_dev_handle_t pmu;
static esp_lcd_touch_handle_t touch;

// ---------------------------------------------------------------- the PMIC (AXP2101 registers, from its datasheet)

#define PMU_STATUS1 0x00   // bit 3: a battery; bit 5: VBUS good
#define PMU_STATUS2 0x01   // bits 7..5 = 001: charging; bit 3: VBUS not in use
#define PMU_CONFIG 0x10    // bit 0: turn everything off
#define PMU_GAUGE 0x18     // bit 3: the fuel gauge
#define PMU_KEY_LEVEL 0x27 // bits 5..4: a long press's time; bits 3..2: the press that cuts power by itself
#define PMU_ADC 0x30       // bit 0: measure the battery's voltage
#define PMU_IRQ_ON2 0x41   // bit 3: a short press of PWR; bit 2: a long one
#define PMU_IRQ2 0x49      // their flags, cleared by writing 1
#define PMU_BAT_DETECT 0x68
#define PMU_PERCENT 0xA4

static int pmu_get(uint8_t reg) {
  uint8_t v;
  return i2c_master_transmit_receive(pmu, &reg, 1, &v, 1, 30) == ESP_OK ? v : -1;
}

static bool pmu_set(uint8_t reg, uint8_t v) {
  uint8_t b[2] = {reg, v};
  return i2c_master_transmit(pmu, b, 2, 30) == ESP_OK;
}

static void pmu_bits(uint8_t reg, uint8_t mask, uint8_t v) {
  int now = pmu_get(reg);
  if (now >= 0) pmu_set(reg, (uint8_t)((now & ~mask) | (v & mask)));
}

// ---------------------------------------------------------------- start

void board_early(void) {
  gpio_config_t btn = {.pin_bit_mask = 1ULL << BTN_BOOT, .mode = GPIO_MODE_INPUT, .pull_up_en = GPIO_PULLUP_ENABLE};
  gpio_config(&btn);
}

static bool on_sent(esp_lcd_panel_io_handle_t h, esp_lcd_panel_io_event_data_t *e, void *ctx) {
  BaseType_t woken = pdFALSE;
  xSemaphoreGiveFromISR(sent, &woken);
  return woken == pdTRUE;
}

// Sends a block, waiting only for the one before it: the next is made while this one goes out.
static void draw(int x0, int y0, int x1, int y1, const uint16_t *px) {
  if (sending) xSemaphoreTake(sent, portMAX_DELAY);
  ESP_ERROR_CHECK(esp_lcd_panel_draw_bitmap(panel, x0, y0, x1, y1, px));
  sending = true;
}

static void drawn(void) {  // the last block is on the panel
  if (sending) xSemaphoreTake(sent, portMAX_DELAY), sending = false;
}

static void clear_panel(void);

i2c_master_bus_handle_t board_init(void) {
  i2c_master_bus_config_t bus = {.i2c_port = I2C_NUM_0, .sda_io_num = I2C_SDA, .scl_io_num = I2C_SCL,
                                 .clk_source = I2C_CLK_SRC_DEFAULT, .glitch_ignore_cnt = 7,
                                 .flags.enable_internal_pullup = true};
  ESP_ERROR_CHECK(i2c_new_master_bus(&bus, &i2c));
  i2c_device_config_t pc = {.dev_addr_length = I2C_ADDR_BIT_LEN_7, .device_address = PMU_ADDR,
                            .scl_speed_hz = 400000};
  ESP_ERROR_CHECK(i2c_master_bus_add_device(i2c, &pc, &pmu));

  spi_bus_config_t sb = CO5300_PANEL_BUS_QSPI_CONFIG(LCD_PCLK, LCD_D0, LCD_D1, LCD_D2, LCD_D3,
                                                     SHOW * BAND * sizeof(uint16_t));
  ESP_ERROR_CHECK(spi_bus_initialize(SPI2_HOST, &sb, SPI_DMA_CH_AUTO));
  sent = xSemaphoreCreateBinary();
  esp_lcd_panel_io_spi_config_t io_cfg = CO5300_PANEL_IO_QSPI_CONFIG(LCD_CS, on_sent, NULL);
  io_cfg.trans_queue_depth = 4;
  ESP_ERROR_CHECK(esp_lcd_new_panel_io_spi((esp_lcd_spi_bus_handle_t)SPI2_HOST, &io_cfg, &io));
  co5300_vendor_config_t vendor = {.init_cmds = INIT, .init_cmds_size = sizeof INIT / sizeof INIT[0],
                                   .flags = {.use_qspi_interface = 1}};
  esp_lcd_panel_dev_config_t dev = {.reset_gpio_num = LCD_RST, .rgb_ele_order = LCD_RGB_ELEMENT_ORDER_RGB,
                                    .bits_per_pixel = 16, .vendor_config = &vendor};
  ESP_ERROR_CHECK(esp_lcd_new_panel_co5300(io, &dev, &panel));
  esp_lcd_panel_set_gap(panel, 0x06, 0);  // the glass starts 6 columns into the controller's memory
  ESP_ERROR_CHECK(esp_lcd_panel_reset(panel));
  ESP_ERROR_CHECK(esp_lcd_panel_init(panel));

  for (int i = 0; i < 2; i++) {
    bands[i] = heap_caps_calloc(SHOW * BAND, sizeof(uint16_t), MALLOC_CAP_DMA | MALLOC_CAP_INTERNAL);
    assert(bands[i]);
  }
  clear_panel();  // all black first
  ESP_ERROR_CHECK(esp_lcd_panel_disp_on_off(panel, true));
  return i2c;
}

// ---------------------------------------------------------------- the picture, 4/3 bigger

// a, (a+2b)/3, (2b+c)/3, c for each colour of RGB565.
static inline uint16_t mix(uint16_t a, uint16_t b) {  // (a + 2b) / 3
  if (a == b) return a;  // most of a screen is flat colour
  int r = ((a >> 11) + 2 * (b >> 11) + 1) / 3, g = (((a >> 5) & 63) + 2 * ((b >> 5) & 63) + 1) / 3,
      bl = ((a & 31) + 2 * (b & 31) + 1) / 3;
  return (uint16_t)(r << 11 | g << 5 | bl);
}

static inline uint16_t be(uint16_t c) { return (uint16_t)(c << 8 | c >> 8); }  // the panel wants big-endian

static void widen(const uint16_t *src, uint16_t *dst) {  // a row of 240 to one of 320
  for (int i = 0; i < UI_W; i += 3, src += 3, dst += 4) {
    uint16_t a = src[0], b = src[1], c = src[2];
    dst[0] = a, dst[1] = mix(a, b), dst[2] = mix(c, b), dst[3] = c;
  }
}

static uint16_t row_a[SHOW], row_b[SHOW], row_c[SHOW];

void board_send(const uint16_t *picture, int y0, int rows) {
  int from = y0 / 3 * 3, to = (y0 + rows + 2) / 3 * 3;  // whole groups of 3 rows: 4 on the panel
  for (int k = 0; from < to; k ^= 1) {
    int n = to - from < BAND_SRC ? to - from : BAND_SRC;
    uint16_t *out = bands[k];
    for (int g = 0; g < n; g += 3) {
      widen(picture + (from + g) * UI_W, row_a);
      widen(picture + (from + g + 1) * UI_W, row_b);
      widen(picture + (from + g + 2) * UI_W, row_c);
      for (int x = 0; x < SHOW; x++) {
        uint16_t a = row_a[x], b = row_b[x], c = row_c[x];
        out[x] = be(a), out[SHOW + x] = be(mix(a, b)), out[2 * SHOW + x] = be(mix(c, b)), out[3 * SHOW + x] = be(c);
      }
      out += 4 * SHOW;
    }
    int y = AT + from * 4 / 3;
    draw(AT, y, AT + SHOW, y + n * 4 / 3, bands[k]);
    from += n;
  }
  drawn();
}

// The panel's own light, 0..255 by a command. An AMOLED's brightness reads about as the square of it too; 0 is dark.
void board_light(int pct) {
  int v = 255 * pct * pct / 10000;
  if (pct > 0 && v < 4) v = 4;
  uint8_t p = (uint8_t)v;
  esp_lcd_panel_io_tx_param(io, 0x02 << 24 | 0x51 << 8, &p, 1);
}

// Sleep in and out by hand: the driver's own sleep puts the CO5300 in deep standby, which loses the picture (the
// panel woke green with only the changed rows drawn). Asleep it spends little and keeps its memory; on waking the
// panel is cleared and the whole frame sent again all the same, so no rest of an old picture can stay.
static void clear_panel(void) {
  memset(bands[0], 0, SHOW * BAND * sizeof(uint16_t));
  for (int y = 0; y < PANEL; y += BAND)
    for (int x = 0; x < PANEL; x += SHOW) {
      int w = PANEL - x < SHOW ? PANEL - x : SHOW, h = PANEL - y < BAND ? PANEL - y : BAND;
      draw(x, y, x + w, y + h, bands[0]);
    }
  drawn();
}

bool board_panel_sleep(bool sleep) {
  esp_lcd_panel_io_tx_param(io, 0x02 << 24 | (sleep ? 0x10 : 0x11) << 8, NULL, 0);  // SLPIN, SLPOUT
  vTaskDelay(pdMS_TO_TICKS(120));  // the chip's settle time after either
  if (sleep) return false;
  clear_panel();
  return true;
}

// ---------------------------------------------------------------- touch (CST9217)

void board_touch_init(void) {
  esp_lcd_touch_config_t tc = {.x_max = PANEL, .y_max = PANEL, .rst_gpio_num = TOUCH_RST, .int_gpio_num = TOUCH_INT,
                               .levels = {.reset = 0, .interrupt = 0},
                               .flags = {.swap_xy = 0, .mirror_x = 1, .mirror_y = 1}};
  esp_lcd_panel_io_handle_t tio;
  esp_lcd_panel_io_i2c_config_t ic = ESP_LCD_TOUCH_IO_I2C_CST9217_CONFIG();
  ic.scl_speed_hz = 400000;
  bool ok = esp_lcd_new_panel_io_i2c(i2c, &ic, &tio) == ESP_OK &&
            esp_lcd_touch_new_i2c_cst9217(tio, &tc, &touch) == ESP_OK;
  if (!ok) touch = NULL;
  printf("UI touch %s\n", ok ? "ready" : "did not answer");
}

// The panel's point to the core's: a finger a little outside the picture still counts, at its edge.
bool board_touch(int *x, int *y) {
  if (!touch || esp_lcd_touch_read_data(touch) != ESP_OK) return false;
  esp_lcd_touch_point_data_t p[1];
  uint8_t n = 0;
  if (esp_lcd_touch_get_data(touch, p, &n, 1) != ESP_OK || !n) return false;
  int cx = (p[0].x - AT) * 3 / 4, cy = (p[0].y - AT) * 3 / 4;
  *x = cx < 0 ? 0 : cx >= UI_W ? UI_W - 1 : cx;
  *y = cy < 0 ? 0 : cy >= UI_H ? UI_H - 1 : cy;
  return true;
}

// Dark, touch is still read (the CST9217 keeps answering), so a tap lights the screen as a button does: on a round
// watch-like board, reaching for a side button to see the time is a step too many.
bool board_touch_dark(void) { return true; }

// ---------------------------------------------------------------- battery (the AXP2101's fuel gauge)

static int percent = -1;
static bool charging, cable;

void board_battery_init(void) {
  int id = pmu_get(0x03);
  pmu_bits(PMU_ADC, 1, 1);
  pmu_bits(PMU_BAT_DETECT, 1, 1);
  pmu_bits(PMU_GAUGE, 1 << 3, 1 << 3);
  pmu_bits(PMU_KEY_LEVEL, 0x3C, 3 << 4 | 3 << 2);  // a long press at 2.5 s; cut by itself only after 10 s
  pmu_bits(PMU_IRQ_ON2, 0x0C, 0x0C);
  pmu_set(PMU_IRQ2, 0xFF);
  printf("UI power chip %s\n", id == 0x4A ? "AXP2101 ready" : "did not answer");
}

void board_battery_update(void) {
  int s1 = pmu_get(PMU_STATUS1), s2 = pmu_get(PMU_STATUS2);
  if (s1 < 0 || s2 < 0) return;
  charging = (s2 >> 5) == 1;
  cable = (s1 & 0x20) && !(s2 & 0x08);
  int p = (s1 & 0x08) ? pmu_get(PMU_PERCENT) : -1;
  percent = p >= 0 && p <= 100 ? p : -1;
}

int board_battery(void) { return percent; }
bool board_charging(void) { return charging; }
bool board_external_power(void) { return cable; }

// ---------------------------------------------------------------- buttons, sleep, off

bool board_boot_down(void) { return gpio_get_level(BTN_BOOT) == 0; }

// PWR is the AXP2101's key: it tells a short press (on release) from a long one (held 2.5 s).
pwr_event_t board_pwr(uint32_t now, bool *busy) {
  static uint32_t last;
  *busy = false;
  if (now - last < 30) return PWR_NONE;
  last = now;
  int f = pmu_get(PMU_IRQ2);
  if (f <= 0 || !(f & 0x0C)) return PWR_NONE;
  pmu_set(PMU_IRQ2, (uint8_t)(f & 0x0C));
  return f & 0x04 ? PWR_LONG : PWR_SHORT;
}

void board_sleep_pins(void) {
  static const int keep[] = {LCD_CS, LCD_RST, TOUCH_RST, 46 /* PA */, I2C_SDA, I2C_SCL, BTN_BOOT};
  for (int i = 0; i < (int)(sizeof keep / sizeof keep[0]); i++) gpio_sleep_sel_dis(keep[i]);
  gpio_wakeup_enable(BTN_BOOT, GPIO_INTR_LOW_LEVEL);
  esp_sleep_enable_gpio_wakeup();
}

// The AXP2101 turns every rail off; a press on PWR turns it all on again, from the start.
void board_off(void) {
  board_light(0);
  esp_lcd_panel_disp_on_off(panel, false);
  printf("UI off: the power chip turns off, PWR turns it on\n");
  fflush(stdout);
  vTaskDelay(pdMS_TO_TICKS(50));
  pmu_set(PMU_IRQ2, 0xFF);
  pmu_bits(PMU_CONFIG, 1, 1);
  for (;;) vTaskDelay(pdMS_TO_TICKS(1000));  // on a cable the chip may keep running: it stays dark
}
