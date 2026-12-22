// A plugin for the tests on a real gadget and on the simulator: it hangs, or breaks, when told to, and shows what the
// rest of the API gives, so a whole pass goes through the loader, the C library lent and the external memory.
#include <stdio.h>
#include <string.h>

#include "pockon/plugin.h"

static const pk_api_t *api;
static char line[64];
static uint32_t starts;
static volatile uint32_t forever;
static volatile uint32_t *volatile nowhere = (volatile uint32_t *)4;

static bool init(const pk_api_t *a) {
  api = a;
  return true;
}

static void start(void) {
  api->get("starts", &starts, sizeof starts);
  starts++;
  api->set("starts", &starts, sizeof starts);
  uint32_t *p = api->alloc(60 * 1024), sum = 0;
  for (int i = 0; p && i < 15 * 1024; i++) p[i] = (uint32_t)i;
  for (int i = 0; p && i < 15 * 1024; i++) sum += p[i];
  bool ok = p && sum == 15u * 1024 * (15 * 1024 - 1) / 2 && !api->alloc(8 * 1024);
  api->free(p);
  snprintf(line, sizeof line, "%lu, %s, %.2f", (unsigned long)starts, ok ? "ok" : "BAD", (double)api->now_ms() / 1000);
  api->log(line);
}

static void on_event(const pk_event_t *ev) {
  if (ev->kind == PK_EV_START) start();
  if (ev->kind == PK_EV_ACTION && ev->id == 1)
    for (;;) forever++;
  if (ev->kind == PK_EV_ACTION && ev->id == 2) *nowhere = 1;
  if (ev->kind != PK_EV_DRAW) return;
  api->title(api->t("name"));
  api->paragraph(PK_SIZE_BODY, 100, 2, api->tone(PK_TONE_SILVER), line);
  api->button(PK_PLACE_LEFT, PK_BUTTON_PLAIN, api->t("hang"), 1);
  api->button(PK_PLACE_RIGHT, PK_BUTTON_DANGER, api->t("crash"), 2);
}

PK_PLUGIN(init, on_event)
