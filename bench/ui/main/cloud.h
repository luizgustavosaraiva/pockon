// The link to the Pockon service (docs/service.md): registering the gadget, its status every minute, and the pairing
// code shown on the Painel screen.
#pragma once
#include <stdbool.h>

#include "pockon/ui.h"

// `fill` gives the gadget's status (battery, Wi-Fi) to send; it is called from the link's own task.
void cloud_init(const char *version, const char *board, void (*fill)(pk_ui_status_t *st));
void cloud_status(pk_cloud_t *out);
void cloud_pairing(bool on);
