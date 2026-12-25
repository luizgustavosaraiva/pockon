// The Wi-Fi's decisions (pockon/wifi.h) and the texts kept for later (pockon/text.h), on the computer.
#include <stdio.h>
#include <string.h>

#include "pockon/wifi.h"

static int bad;
#define CHECK(cond) ((cond) ? (void)0 : (void)(bad++, fprintf(stderr, "test_wifi.c:%d: %s\n", __LINE__, #cond)))

static pk_network_t net(const char *ssid, const char *pass) {
  pk_network_t n = {0};
  snprintf(n.ssid, sizeof n.ssid, "%s", ssid), snprintf(n.pass, sizeof n.pass, "%s", pass);
  return n;
}

static void the_list(void) {
  pk_network_t list[PK_WIFI_MAX + 1] = {0}, n;  // one more, to see that nothing is written past the end
  int have = 0;
  char name[8];
  for (int i = 0; i < PK_WIFI_MAX; i++) {
    snprintf(name, sizeof name, "n%d", i), n = net(name, "12345678");
    have = pk_wifi_remember(list, have, &n);
    CHECK(have == i + 1 && !strcmp(list[0].ssid, name));
  }
  // The same name: a new password, at the top, once.
  n = net("n0", "another-one"), have = pk_wifi_remember(list, have, &n);
  CHECK(have == PK_WIFI_MAX && !strcmp(list[0].ssid, "n0") && !strcmp(list[0].pass, "another-one"));
  int times = 0;
  for (int i = 0; i < have; i++) times += !strcmp(list[i].ssid, "n0");
  CHECK(times == 1);
  // Full: the oldest goes.
  n = net("new", ""), have = pk_wifi_remember(list, have, &n);
  CHECK(have == PK_WIFI_MAX && !strcmp(list[0].ssid, "new") && !strcmp(list[1].ssid, "n0"));
  for (int i = 0; i < have; i++) CHECK(strcmp(list[i].ssid, "n1"));
  CHECK(!list[PK_WIFI_MAX].ssid[0]);
  // The one the person chose goes first with its password; the others keep their order, and none is lost.
  char second[33], last[33];
  snprintf(second, sizeof second, "%s", list[0].ssid), snprintf(last, sizeof last, "%s", list[have - 1].ssid);
  CHECK(pk_wifi_prefer(list, have, "n0") && !strcmp(list[0].ssid, "n0") && !strcmp(list[0].pass, "another-one"));
  CHECK(!strcmp(list[1].ssid, second) && !strcmp(list[have - 1].ssid, last));
  CHECK(!pk_wifi_prefer(list, have, "nobody") && !strcmp(list[0].ssid, "n0"));
  // Forgetting leaves no password behind, and an unknown name changes nothing.
  CHECK(pk_wifi_forget(list, have, "nobody") == have);
  have = pk_wifi_forget(list, have, "n0");
  CHECK(have == PK_WIFI_MAX - 1 && !list[have].ssid[0] && !list[have].pass[0]);
  for (int i = 0; i < have; i++) CHECK(strcmp(list[i].ssid, "n0"));
}

static void passwords(void) {
  char p[70];
  memset(p, 'a', sizeof p);
  static const struct { int n; bool ok; } LENGTHS[] = {{0, true}, {1, false}, {7, false}, {8, true}, {63, true}, {64, true}, {65, false}};
  for (size_t i = 0; i < sizeof LENGTHS / sizeof LENGTHS[0]; i++) {
    p[LENGTHS[i].n] = 0;
    CHECK(pk_wifi_password_ok(p) == LENGTHS[i].ok);
    p[LENGTHS[i].n] = 'a';
  }
  CHECK(pk_wifi_password_ok(NULL));
}

// What a try gives: saved or not, and the words on the screen and on the page.
static void results(void) {
  static const struct { pk_join_t how; bool typed, keep; const char *says; } TRIES[] = {
      {PK_JOIN_OK, false, true, "network"},          {PK_JOIN_OK, true, true, "network"},
      {PK_JOIN_ABSENT, true, true, "Not in range"},  // the phone's own hotspot
      {PK_JOIN_ABSENT, false, false, "not in range"},
      {PK_JOIN_PASSWORD, true, false, "The password of Cel was not accepted. Try again"},
      {PK_JOIN_SECURITY, true, false, "security"},   {PK_JOIN_REFUSED, true, false, "(reason 8)"},
      {PK_JOIN_SILENT, true, false, "did not answer"}};
  pk_set_language(PK_LANG_EN);
  for (size_t i = 0; i < sizeof TRIES / sizeof TRIES[0]; i++) {
    pk_setup_t s = {.phase = PK_SETUP_TRYING, .ssid = "Cel"};
    char words[192];
    CHECK(pk_setup_result(&s, TRIES[i].how, 8, TRIES[i].typed) == TRIES[i].keep);
    CHECK(s.phase == PK_SETUP_DONE && s.ok == TRIES[i].keep && s.message);
    if (!strstr(pk_note_words(&s.detail, words, sizeof words), TRIES[i].says)) {
      fprintf(stderr, "try %d says \"%s\"\n", (int)i, words), bad++;
    }
  }
}

// Typed on the gadget: nothing speaks of a phone.
static void results_here(void) {
  pk_setup_t s = {.here = true, .ssid = "Cel"};
  char words[192];
  CHECK(pk_setup_result(&s, PK_JOIN_OK, 0, false) && !strcmp(pk_note_words(&s.detail, words, sizeof words), "Pockon joined Cel."));
  CHECK(!pk_setup_result(&s, PK_JOIN_PASSWORD, 0, false) && !strcmp(pk_note_words(&s.detail, words, sizeof words), "The password of Cel was not accepted."));
}

static void texts(void) {
  char out[96];
  pk_note_t n;
  pk_note(&n, TX_WIFI_DROPPED, "Casa");
  pk_set_language(PK_LANG_EN);
  CHECK(!strcmp(pk_note_words(&n, out, sizeof out), "The connection to Casa dropped. Trying again."));
  pk_set_language(PK_LANG_PT_BR);  // the same reason, after the language changed
  CHECK(!strcmp(pk_note_words(&n, out, sizeof out), "A conexão com Casa caiu. Tentando de novo."));
  pk_set_language(7), pk_set_language(-1);
  CHECK(pk_language() == PK_LANG_PT_BR);
  // Each language puts the values in its own order.
  CHECK(!strcmp(pk_say(out, sizeof out, TX_DATE, "Sáb", "maio", "2"), "Sáb, 2 de maio"));
  pk_set_language(PK_LANG_EN);
  CHECK(!strcmp(pk_say(out, sizeof out, TX_DATE, "Sat", "May", "2"), "Sat, May 2"));
  // Cut between characters, never inside one; values too long for a note are cut, not written past it.
  char tiny[5];
  CHECK(!strcmp(pk_say(tiny, sizeof tiny, TX_FIND_BY, "abcé"), "abc"));
  char long_[200];
  memset(long_, 'x', sizeof long_ - 1), long_[sizeof long_ - 1] = 0;
  pk_note(&n, TX_CLOUD_BROKEN, long_, long_);
  CHECK(strlen(n.values) == PK_NOTE_ROOM - 1);
  pk_note_words(&n, out, sizeof out);
  CHECK(strlen(out) == sizeof out - 1);
  pk_note_plain(&n, TX_NONE);
  CHECK(!pk_note_words(&n, out, sizeof out)[0]);
}

// What the radio heard: the page's rows, and the channel the gadget opens its own network on.
static void around(void) {
  pk_heard_t l[] = {{"Casa", -40, 4, false}, {"", -45, 11, false}, {"Casa", -50, 4, false}, {"Cafe", -70, 6, true}};
  CHECK(pk_wifi_rows(l, 4) == 2 && !strcmp(l[0].ssid, "Casa") && l[0].rssi == -40 && !strcmp(l[1].ssid, "Cafe") && l[1].open);
  CHECK(pk_wifi_rows(l, 0) == 0);
  CHECK(pk_wifi_channel(l, 0) == 1);
  // Where channel 1 failed on a real board: a strong router on 4, beside both 1 and 6, and weaker ones on 11 and 6.
  pk_heard_t desk[] = {{"A", -45, 4, false}, {"B", -65, 11, false}, {"C", -66, 11, false}, {"D", -72, 6, false}, {"E", -76, 3, false}};
  CHECK(pk_wifi_channel(desk, 5) == 11);
  pk_heard_t busy[] = {{"A", -40, 11, false}, {"B", -40, 6, false}, {"C", -80, 1, false}};
  CHECK(pk_wifi_channel(busy, 3) == 1);
  pk_heard_t ends[] = {{"A", -50, 1, false}, {"B", -50, 13, false}};
  CHECK(pk_wifi_channel(ends, 2) == 6);
}

int main(void) {
  around(), the_list(), passwords(), results(), results_here(), texts();
  if (!bad) printf("wifi and texts: ok\n");
  return bad != 0;
}
