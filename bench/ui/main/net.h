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
// Adding a network on the gadget itself (pk_ui_host_t's wifi_look, wifi_heard and wifi_join).
void net_look(void);
int net_heard(pk_heard_t out[PK_HEARD_MAX], bool *still);
void net_join(const char *ssid, const char *pass, bool by_name);
void net_connect(const char *ssid);  // to a saved network now, and first from now on
bool net_online(void);  // joined a network and has an address
bool net_internet(void);  // something out there answers; up to 5 s
