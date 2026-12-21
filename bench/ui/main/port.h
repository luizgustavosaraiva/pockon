// The Waveshare bench's side of pockon/port.h, and the task that runs the core's link to the service.
#pragma once
#include "pockon/ui.h"

void port_cloud_start(const char *version, const char *board, const char *model, void (*fill)(pk_ui_status_t *st));
