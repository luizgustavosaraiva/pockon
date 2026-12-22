// Wi-Fi for the bench: up to PK_WIFI_MAX saved networks joined in turn, the clock from the internet, and adding a
// network from a phone (the gadget's own network, a QR code and the setup page, docs/setup-page.md).
#pragma once
#include <stdbool.h>

#include "pockon/ui.h"

void net_init(const char *version, const char *board);  // after nvs_flash_init, esp_netif_init and the event loop
void net_status(pk_ui_status_t *st);                    // fills the Wi-Fi and setup parts
void net_power(bool on);                                // the radio on or off (on at start)
void net_setup(bool on);                                // opens or closes the gadget's own network
void net_forget(const char *ssid);
void net_connect(const char *ssid);  // to a saved network now, and first from now on
bool net_online(void);  // joined a network and has an address
