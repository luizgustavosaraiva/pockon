// The smallest useful bridge: a home screen with translated text, and a tap that sends a message to the client half
// in the service. The service answers with a notice, shown by the core's notice.show capability.
#include <string.h>

#include "pockon/plugin.h"

static const pk_api_t *api;
static const pk_notice_v1_t *notice;

static void draw(void) {
  const pk_screen_t *s = api->screen();
  int16_t mid = (int16_t)(s->height_units / 2);
  api->fill(0x0000);
  api->draw_text(PK_FONT_TITLE, (int16_t)(s->width_units / 2), mid - api->line_height(PK_FONT_TITLE),
                 api->text("home.title"), 0xFFFF, PK_ALIGN_CENTER);
  const char *hint = api->online() ? api->text("home.hint") : api->text("home.offline");
  api->draw_text(PK_FONT_BODY, (int16_t)(s->width_units / 2), mid + 8, hint, 0xC618, PK_ALIGN_CENTER);
}

// notice.show takes text that is already translated: build its JSON from this plugin's own string. Plugin code
// has only the minimal C library (no snprintf), so the pieces are joined by hand.
static void show_sent(void) {
  static const char head[] = "{\"from\":\"Hello\",\"title\":\"";
  static const char tail[] = "\",\"text\":\"\"}";
  char json[sizeof head + 64 + sizeof tail];
  const char *text = api->text("notice.sent");  // our own translation: no quotes or backslashes to escape
  size_t n = strnlen(text, 64);
  memcpy(json, head, sizeof head - 1);
  memcpy(json + sizeof head - 1, text, n);
  memcpy(json + sizeof head - 1 + n, tail, sizeof tail);  // includes the closing NUL
  notice->show(json);
}

static bool init(const pk_api_t *core) {
  api = core;
  notice = api->capability("notice.show", 1);  // required in the manifest, so the core guarantees it exists
  return notice != NULL;
}

static void on_event(const pk_event_t *ev) {
  switch (ev->kind) {
    case PK_EV_START:
    case PK_EV_NET:
    case PK_EV_LANGUAGE:
      api->request_draw();
      break;
    case PK_EV_DRAW:
      draw();
      break;
    case PK_EV_GESTURE:
      if (ev->gesture.gesture == PK_GESTURE_TAP && api->online()) {
        static const char hello[] = "{\"type\":\"hello.tap\"}";
        api->send((const uint8_t *)hello, strlen(hello), false);
      }
      break;
    case PK_EV_MESSAGE:
      // The client half answers {"type":"hello.ok"}; show it as a notice in the gadget's language.
      if (!ev->message.binary && ev->message.len >= 8 && memcmp(ev->message.data, "{\"type\":", 8) == 0)
        show_sent();
      break;
    default:
      break;
  }
}

const pk_bridge_t pockon_bridge = {
  .magic = PK_BRIDGE_MAGIC, .api_major = PK_API_MAJOR, .api_minor = 2, .init = init, .on_event = on_event,
};
