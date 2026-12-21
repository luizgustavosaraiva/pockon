// The core ↔ client plugin boundary used by the network bench: a cut of gadget/include/pockon/plugin.h.
// The core owns the connection and parses the JSON; the plugin decides what each message from the app does.
#pragma once
#include <stdint.h>

typedef enum { EV_READY = 1, EV_REPLY, EV_REPLY_AUDIO, EV_REPLY_END, EV_NOTICE, EV_TICK } ev_kind_t;

typedef struct {
  void (*send_text)(const char *json);                  // sends a control message to the service
  void (*send_audio)(const uint8_t *opus, int len);     // one voice frame (channel 0x01)
  int64_t (*now_us)(void);
  void (*sleep_ms)(int ms);
  void (*log)(const char *msg);
} client_api_t;

typedef struct {
  uint32_t magic;  // 'PKCL'
  int (*on_event)(ev_kind_t kind, const char *text, int len);  // returns 1 when the talk is over
  void (*talk)(void);                                          // starts a test talk
} client_plugin_t;

#define CLIENT_MAGIC 0x4C434B50u
// The version of this boundary: bumped when client_api_t or client_plugin_t change in a way that would break an
// old plugin. The plugin package says which version it expects (package.h) and the core refuses one it doesn't know.
#define CLIENT_ABI 1
