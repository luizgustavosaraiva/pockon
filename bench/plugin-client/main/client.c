// The bench client plugin, in C: talks to the service through the core. Each talk sends 25 voice frames
// (1 s, as the Charm does in Opus) and counts the reply frames that come back.
#include "client.h"

static const client_api_t *api;
static int frames_back, notices;

static void talk(void) {
  static uint8_t opus[120];
  for (int i = 0; i < 120; i++) opus[i] = (uint8_t)(i * 7);
  frames_back = 0;
  api->send_text("{\"type\":\"talk.start\",\"format\":\"opus\"}");
  for (int f = 0; f < 25; f++) {
    api->send_audio(opus, sizeof opus);
    api->sleep_ms(40);
  }
  api->send_text("{\"type\":\"talk.end\"}");
}

static int on_event(ev_kind_t kind, const char *text, int len) {
  (void)text; (void)len;
  switch (kind) {
    case EV_REPLY_AUDIO: frames_back++; return 0;
    case EV_REPLY_END: return 1;
    case EV_NOTICE: notices++; return 0;
    default: return 0;
  }
}

static client_plugin_t plugin = {.magic = CLIENT_MAGIC, .on_event = on_event, .talk = talk};

int main(int argc, char *argv[]) {
  if (argc < 2) return -1;
  api = (const client_api_t *)argv[0];
  *(client_plugin_t **)argv[1] = &plugin;
  return 0;
}
