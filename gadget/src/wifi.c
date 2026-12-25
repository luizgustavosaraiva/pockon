// The Wi-Fi's decisions that need no radio (pockon/wifi.h).
#include "pockon/wifi.h"

#include <stdlib.h>
#include <string.h>

int pk_wifi_remember(pk_network_t *list, int n, const pk_network_t *add) {
  int at = n < PK_WIFI_MAX ? n : PK_WIFI_MAX - 1;
  for (int i = 0; i < n; i++)
    if (!strcmp(list[i].ssid, add->ssid)) at = i;
  memmove(&list[1], &list[0], (size_t)at * sizeof *list);
  list[0] = *add;
  return at == n ? n + 1 : n;
}

int pk_wifi_forget(pk_network_t *list, int n, const char *ssid) {
  for (int i = 0; i < n; i++)
    if (!strcmp(list[i].ssid, ssid)) {
      memmove(&list[i], &list[i + 1], (size_t)(n - i - 1) * sizeof *list);
      memset(&list[--n], 0, sizeof *list);  // no password stays behind
      break;
    }
  return n;
}

bool pk_wifi_prefer(pk_network_t *list, int n, const char *ssid) {
  for (int i = 0; i < n; i++)
    if (!strcmp(list[i].ssid, ssid)) {
      pk_network_t one = list[i];
      pk_wifi_remember(list, n, &one);
      memset(&one, 0, sizeof one);
      return true;
    }
  return false;
}

bool pk_wifi_password_ok(const char *pass) {
  size_t n = pass ? strlen(pass) : 0;
  return !n || (n >= 8 && n <= 64);
}

void pk_join_why(pk_note_t *why, pk_join_t how, const char *ssid, int reason) {
  switch (how) {
    case PK_JOIN_OK: pk_note_plain(why, TX_NONE); break;
    case PK_JOIN_ABSENT: pk_note(why, TX_JOIN_ABSENT, ssid); break;
    case PK_JOIN_PASSWORD: pk_note(why, TX_JOIN_PASSWORD, ssid); break;
    case PK_JOIN_SECURITY: pk_note(why, TX_JOIN_SECURITY, ssid); break;
    case PK_JOIN_REFUSED: pk_note(why, TX_JOIN_REFUSED, ssid, PK_NUM(reason)); break;
    case PK_JOIN_SILENT: pk_note(why, TX_JOIN_SILENT, ssid); break;
  }
}

bool pk_setup_result(pk_setup_t *setup, pk_join_t how, int reason, bool typed) {
  bool later = typed && how == PK_JOIN_ABSENT;
  setup->phase = PK_SETUP_DONE;
  setup->ok = how == PK_JOIN_OK || later;
  if (setup->ok) {
    setup->message = later ? TX_JOIN_LATER : TX_JOIN_DONE;
    if (setup->here && !later) pk_note(&setup->detail, TX_JOIN_DONE_HERE, setup->ssid);
    else pk_note_plain(&setup->detail, later ? TX_JOIN_LATER_HELP : TX_JOIN_DONE_HELP);
  } else {
    setup->message = TX_JOIN_FAILED;
    pk_join_why(&setup->detail, how, setup->ssid, reason);
    if (!setup->here) setup->detail.then = TX_JOIN_AGAIN;
  }
  return setup->ok;
}

int pk_wifi_rows(pk_heard_t *list, int n) {
  int kept = 0;
  for (int i = 0; i < n; i++) {
    bool seen = !list[i].ssid[0];
    for (int j = 0; j < kept && !seen; j++) seen = !strcmp(list[j].ssid, list[i].ssid);
    if (!seen) list[kept++] = list[i];
  }
  return kept;
}

int pk_wifi_channel(const pk_heard_t *list, int n) {
  static const uint8_t FREE[] = {1, 6, 11};
  int best = FREE[0];
  int64_t least = 0;
  for (int c = 0; c < 3; c++) {
    int64_t heard = 0;
    for (int i = 0; i < n; i++) {
      int apart = abs(list[i].channel - FREE[c]);
      if (apart >= 5) continue;
      // On the very channel the two take turns; beside it neither hears the other's turn, and both lose.
      int64_t strong = list[i].rssi > -95 ? list[i].rssi + 95 : 1;
      heard += strong * strong * strong * (apart == 0 ? 2 : 5 - apart);
    }
    if (!c || heard < least) least = heard, best = FREE[c];
  }
  return best;
}
