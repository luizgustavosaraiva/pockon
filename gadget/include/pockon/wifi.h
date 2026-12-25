// The Wi-Fi's decisions that need no radio: the list of saved networks and what a try from the setup page means
// (docs/setup-page.md). The port has the radio (bench/ui/main/net.c); gadget/tests/test_wifi.c tests this part.
#pragma once
#include <stdbool.h>

#include "pockon/ui.h"

typedef struct { char ssid[33]; char pass[65]; } pk_network_t;  // as saved in the flash: never change it

// The newest first; the same name replaces the old entry; past PK_WIFI_MAX the oldest goes. Returns how many there are.
int pk_wifi_remember(pk_network_t *list, int n, const pk_network_t *add);
int pk_wifi_forget(pk_network_t *list, int n, const char *ssid);
// The saved network the person chose goes to the top, where the search starts. False when it is not in the list.
bool pk_wifi_prefer(pk_network_t *list, int n, const char *ssid);
// Whether a Wi-Fi may have this password: none, or 8 to 64 characters.
bool pk_wifi_password_ok(const char *pass);

// A network the radio heard, for the setup page's list and for choosing a channel.
typedef struct { char ssid[33]; int8_t rssi; uint8_t channel; bool open; } pk_heard_t;
#define PK_HEARD_MAX 16
// One row for each name, the strongest: `list` comes strongest first, as the radio gives it. Hidden ones have no row.
// Returns how many stay.
int pk_wifi_rows(pk_heard_t *list, int n);
// The channel for the gadget's own network, 1, 6 or 11 (the ones that do not overlap): the one with the least heard on
// it and beside it. A strong router two or three channels away drowns the phone's connection.
int pk_wifi_channel(const pk_heard_t *list, int n);

typedef enum {
  PK_JOIN_OK,
  PK_JOIN_ABSENT,    // no network with this name answered
  PK_JOIN_PASSWORD,  // it is there and did not take the password
  PK_JOIN_SECURITY,  // it is there with a security this password cannot be for (none given, or one too many)
  PK_JOIN_REFUSED,   // it is there and said no: `reason` is the radio's number
  PK_JOIN_SILENT,    // no answer, or no address, in time
} pk_join_t;

void pk_join_why(pk_note_t *why, pk_join_t how, const char *ssid, int reason);
// The result of trying the network a phone sent, for the screen and the page. A typed name that is not there now is
// good too: it may be the hotspot of that very phone, which only turns on after it leaves the gadget's network.
// Returns true when the network is to be saved.
bool pk_setup_result(pk_setup_t *setup, pk_join_t how, int reason, bool typed);
