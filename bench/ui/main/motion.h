#pragma once
#include "driver/i2c_master.h"

void motion_init(i2c_master_bus_handle_t bus);
void motion_step(void);  // every pass of the main loop: the sensor sleeps when nobody reads it
