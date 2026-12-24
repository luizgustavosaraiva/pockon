// A plugin for the tests of what goes between a platform and its plugin (docs/connecting-a-platform.md): it shows the
// last thing its platform sent and the last answer, tells the platform what it got, and calls the person while closed.
#include <stdio.h>
#include <string.h>

#include "pockon/plugin.h"

static const pk_api_t *api;
static char said[100], answered[100];
static bool open_;

static bool init(const pk_api_t *a) {
  api = a;
  return true;
}

static void on_event(const pk_event_t *ev) {
  char out[160];
  if (ev->kind == PK_EV_START) api->get("said", said, sizeof said - 1), api->sound_for(PK_WHEN_NOTICE, "call.wav");
  if (ev->kind == PK_EV_OPEN) open_ = true;
  if (ev->kind == PK_EV_CLOSE) open_ = false;
  if (ev->kind == PK_EV_MESSAGE) {
    snprintf(said, sizeof said, "%s", ev->data);
    api->set("said", said, strlen(said) + 1);
    if (!open_) {
      api->notice(api->t("name"), said);
    } else {
      snprintf(out, sizeof out, "{\"got\":%lu}", (unsigned long)ev->len);
      api->ask(out, strlen(out));
    }
    api->redraw();
  }
  if (ev->kind == PK_EV_ANSWER) snprintf(answered, sizeof answered, "%s%s", ev->id ? "! " : "", ev->data), api->redraw();
  if (ev->kind == PK_EV_ACTION) api->ask("hello", 5);
  if (ev->kind != PK_EV_DRAW) return;
  api->title(api->t("name"));
  api->paragraph(PK_SIZE_BODY, 92, 2, api->tone(PK_TONE_PAPER), said);
  api->paragraph(PK_SIZE_SMALL, 138, 2, api->tone(PK_TONE_SILVER), answered);
  api->button(PK_PLACE_ONE, PK_BUTTON_MAIN, api->t("ask"), 1);
}

PK_PLUGIN(init, on_event)
