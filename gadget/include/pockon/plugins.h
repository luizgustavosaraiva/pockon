// The plugins installed on the gadget: finds them in their part of the flash, loads the ones that are on, runs them
// under watch and keeps what they remember (docs/plugins.md). Everything here is called by the task that draws.
#pragma once
#include <stdbool.h>
#include <stdint.h>

#include "pockon/plugin.h"
#include "pockon/text.h"
#include "pockon/ui_assets.h"

#define PK_PLUGINS_MAX 8

typedef enum { PK_PLUGIN_OFF, PK_PLUGIN_ON, PK_PLUGIN_FAILED } pk_plugin_state_t;

typedef struct {
  const char *id, *version;
  const char *name;  // in the gadget's language
  uint32_t size;     // of the package
  pk_plugin_state_t state;
  pk_tx_t why;       // FAILED: what happened and what to do
  bool slow;         // ON, and often over its time
  const pk_art_t *icon;  // 16 x 16
} pk_plugin_info_t;

// What a plugin asked for during an event, for the screens to do once it returned.
typedef enum { PK_ASK_NOTHING, PK_ASK_PUSH, PK_ASK_POP } pk_plugin_ask_t;

// Finds and loads. `screen`: the drawing half of the API (ui.c); plugins.c fills in the rest.
void pk_plugins_start(const pk_api_t *screen);
int pk_plugins_broke(void);  // the plugin that made the gadget restart, to show the person once; else -1
void pk_plugins_stop(void);  // the port calls it before the gadget turns off: they save what they keep
// Starts again those that pk_plugins_stop() stopped, when no restart followed it: the simulator turned off and on.
void pk_plugins_resume(void);

int pk_plugins_count(void);
bool pk_plugins_get(int i, pk_plugin_info_t *out);
void pk_plugins_turn(int i, bool on);
void pk_plugins_remove(int i);  // the ones after it move one place back

// Gives an event to a plugin that is on; the time is filled in. False when it is not on.
bool pk_plugins_send(int i, pk_event_t ev);
pk_plugin_ask_t pk_plugins_asked(int i, uint16_t *screen);  // once: the next call has nothing

// Timers and saving, every pass of the main loop. Returns a number that changes when something asked to be drawn.
uint32_t pk_plugins_tick(void);
