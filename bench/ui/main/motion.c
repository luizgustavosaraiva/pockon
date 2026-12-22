// The motion sensor of the boards that have one (board.h, BOARD_MOTION): a QMI8658 on the board's I2C bus. It sleeps
// until a plugin reads it, and again when nobody did for a while: awake it takes about 0.1 mA (docs/power.md).
#include <stdio.h>
#include <stdlib.h>

#include "board.h"
#include "esp_timer.h"
#include "motion.h"
#include "pockon/port.h"

#define ADDRESS 0x6B
#define REST_US (3 * 1000000LL)
enum { WHO = 0x00, CTRL1 = 0x02, CTRL2 = 0x03, CTRL5 = 0x06, CTRL7 = 0x08, ACCEL = 0x35 };

static i2c_master_dev_handle_t dev;
static volatile bool awake;
static volatile int64_t read_at;

static bool put(uint8_t reg, uint8_t value) { return i2c_master_transmit(dev, (uint8_t[]){reg, value}, 2, 20) == ESP_OK; }
static bool get(uint8_t reg, uint8_t *out, size_t n) { return i2c_master_transmit_receive(dev, &reg, 1, out, n, 20) == ESP_OK; }

void motion_init(i2c_master_bus_handle_t bus) {
  if (!BOARD_MOTION[0]) return;
  i2c_device_config_t c = {.dev_addr_length = I2C_ADDR_BIT_LEN_7, .device_address = ADDRESS, .scl_speed_hz = 400000};
  uint8_t who = 0;
  if (i2c_master_bus_add_device(bus, &c, &dev) != ESP_OK) dev = NULL;
  if (dev && (!get(WHO, &who, 1) || who != 0x05)) i2c_master_bus_rm_device(dev), dev = NULL;
  if (dev) put(CTRL7, 0), put(CTRL1, 0x41);  // nothing measured, its clock off
  printf("UI motion: %s\n", dev ? "ready" : "the sensor did not answer");
}

bool pk_port_motion(int16_t xyz[3]) {
  if (!dev) return false;
  read_at = esp_timer_get_time();
  if (!awake) {
    // Registers one after the other; +-2 g, 125 readings a second, smoothed by its own filter.
    awake = put(CTRL1, 0x40) && put(CTRL2, 0x06) && put(CTRL5, 0x01) && put(CTRL7, 0x01);
    return false;  // the first reading comes a moment later
  }
  uint8_t d[6];
  if (!get(ACCEL, d, sizeof d)) return false;
  int raw[3];
  for (int i = 0; i < 3; i++) raw[i] = (int16_t)(d[2 * i] | d[2 * i + 1] << 8) * 1000 / 16384;
  for (int i = 0; i < 3; i++) {
    int axis = BOARD_MOTION[i];
    xyz[i] = (int16_t)(axis < 0 ? -raw[-axis - 1] : raw[axis - 1]);
  }
  // The chip feels what holds it up, on axes to the right, up and out of the glass; the core wants gravity, on axes to
  // the right, down and into the glass. Both turn y and z around twice, and x once.
  xyz[0] = (int16_t)-xyz[0];
  return true;
}

void motion_step(void) {
  if (!awake || esp_timer_get_time() - read_at < REST_US) return;
  awake = false;
  put(CTRL7, 0), put(CTRL1, 0x41);
}
