// The plugins installed on the gadget: finds them in their part of the flash, asks the person before one runs, loads it
// while it is open, runs it under watch and keeps what it remembers (docs/plugins.md). Everything here is called by the
// task that draws, but pk_plugins_put_*, which the link's task calls.
#pragma once
#include <stdbool.h>
#include <stdint.h>

#include "pockon/clip.h"
#include "pockon/plugin.h"
#include "pockon/text.h"
#include "pockon/ui_assets.h"

// As many as fit in the flash: this is only how far a number of theirs goes.
#define PK_PLUGINS_MAX 1024

// ASKS: new here, or it wants more than was allowed: it does nothing until the person answers. ON: with the apps; its
// code is in the memory only while it is in use.
typedef enum { PK_PLUGIN_OFF, PK_PLUGIN_ON, PK_PLUGIN_FAILED, PK_PLUGIN_ASKS } pk_plugin_state_t;

typedef enum {
#define PK_PERMISSION(id, name, icon, words) PK_CAN_##id,
#include "pockon/permissions.h"
#undef PK_PERMISSION
  PK_CANS
} pk_can_t;
typedef struct { const char *name, *icon; pk_tx_t words; } pk_can_info_t;
extern const pk_can_info_t pk_can_info[PK_CANS];

typedef struct {
  const char *id, *version;
  const char *name;  // in the gadget's language
  uint32_t size;     // of the package
  pk_plugin_state_t state;
  pk_tx_t why;       // FAILED: what happened and what to do
  bool slow;         // ON, and often over its time
  const pk_art_t *icon;  // 16 x 16
  const char *author;
  bool is_signed;    // by the project's key, and nothing changed since
  uint32_t can;      // what it wants to use: a bit for each pk_can_t
  bool loaded;       // its code is in the memory now
  uint32_t memory;   // what it takes there
} pk_plugin_info_t;

// What a plugin asked for during an event, for the screens to do once it returned.
typedef enum { PK_ASK_NOTHING, PK_ASK_PUSH, PK_ASK_POP, PK_ASK_SHOW } pk_plugin_ask_t;

// Whether that screen of a plugin may open now. PK_SHOW_THERE: it is up already, and lit; nothing is left to do.
typedef enum { PK_SHOW_NO, PK_SHOW_COMES, PK_SHOW_THERE } pk_show_t;

// What this gadget is and how it is now, for a plugin that fits itself to it (script.c, pk.device).
typedef struct {
  const char *board, *version;
  int width, height, density;  // the panel's pixels, and px per mm x 100
  bool round, motion;
  int battery;                 // 0..100, -1 when unknown
  bool charging, online;
  uint32_t ram, ram_used;      // the plugin's own, in bytes
} pk_device_t;
void pk_plugins_device(pk_device_t *out);
void pk_plugins_lens(int x, int y, int scale, int fade);  // for a script (script.c)
void pk_plugins_fade(int y, int h);  // what was drawn gets darker from row y to y + h, and is black from there down
// A finger that moves over a script's screen, for its `drag`. Not one that began at the glass's edge: that is the system's.
#define PK_EV_DRAG ((pk_event_kind_t)200)  // `id`: pk_drag_t; `data`: the speed, two int16_t in units a second
typedef enum { PK_DRAG_START, PK_DRAG_MOVE, PK_DRAG_END } pk_drag_t;
bool pk_plugins_drag(int i, pk_event_t ev);  // to a start: whether it takes the finger, until it leaves
extern bool pk_script_takes;                 // the script's answer to a start
extern uint32_t pk_picture;  // counts the pictures: the same number in all the strips of one

// Finds them. `screen`: the drawing half of the API (ui.c); plugins.c fills in the rest. `does`: what the screen does for them.
typedef struct {
  // Puts one there, of plugin `i`; false: there is no room now.
  bool (*notice)(int i, const char *from, const pk_notice_t *n);
  void (*notice_over)(int i, const char *id);
  pk_show_t (*show)(int i, uint16_t screen);
  void (*pages)(int i, uint16_t screen, int count, int at);
  void (*listen)(int i, bool on);
  bool (*say)(int i, const char *text, const char *as);  // `as`: plugin/who, or "" for the usual voice
  void (*hush)(int i);
  void (*voice)(int i, pk_voice_t *out);
  bool (*play)(int i, const pk_clip_t *c, bool coming);  // `coming`: it asked to show and is not up yet
  void (*device)(pk_device_t *out);              // the screen's half of it
  void (*fade)(int y, int h);
  void (*lens)(int x, int y, int scale, int fade);  // what is drawn from here on is smaller and darker, around a point; scale 0: as before
} pk_plugins_screen_t;
void pk_plugins_start(const pk_api_t *screen, const pk_plugins_screen_t *does);
int pk_plugins_broke(void);  // the plugin that made the gadget restart, to show the person once; else -1
void pk_plugins_stop(void);  // the port calls it before the gadget turns off: they save what they keep
// Starts again those that pk_plugins_stop() stopped, when no restart followed it: the simulator turned off and on.
void pk_plugins_resume(void);

int pk_plugins_count(void);
bool pk_plugins_get(int i, pk_plugin_info_t *out);
void pk_plugins_turn(int i, bool on);
void pk_plugins_remove(int i);  // the ones after it move one place back

// The person's answer to one that asks: it stays, or it goes away.
void pk_plugins_answer(int i, bool allow);
int pk_plugins_asks(void);   // one that asks and the person was not shown yet, once; or -1

// The icon as a picture of `side` pixels, its corners cut over `under`; NULL when its package has none (then it is
// pk_plugin_info_t.icon). Made once for each size and kept.
const uint16_t *pk_plugins_picture(int i, int side, uint16_t under);

bool pk_plugins_busy(int i);  // it said that something goes on (pk_api_t.busy)

int pk_plugins_now(void);  // the one whose code runs now, or -1

// The plugin's own sound for `when`. False: the core's.
bool pk_plugins_sound(int i, pk_when_t when, pk_clip_t *out);

// The plugin in the place of Home, or -1 for the core's own.
int pk_plugins_home(void);
void pk_plugins_home_set(int i);

int pk_plugins_find(const char *id);
bool pk_plugins_can(int i, pk_can_t what);

// Its code comes into the memory, or may leave it. A screen of it is about to show: open, which is false when it does not
// load (its info says why). None shows any more: close; it stays while it may run closed.
bool pk_plugins_open(int i);
void pk_plugins_close(int i);

// The flash for plugins: free, the biggest that fits, and all of it.
void pk_plugins_room(size_t *free, size_t *largest, size_t *total);
// Which of the area's first `n` blocks of `block` bytes a package is in: the others may hold a recording.
void pk_plugins_taken(size_t block, bool *taken, int n);

// Installing from the internet, in the link's task: a package of `size` bytes comes in pieces, in order. It goes beside the
// version before, which leaves once this one is whole; when both do not fit, that one leaves first. end checks all of it.
bool pk_plugins_put_begin(const char *id, size_t size, pk_note_t *why);
bool pk_plugins_put(const uint8_t *data, size_t len, pk_note_t *why);
// `allowed`: the person already accepted what it asks for, in the dashboard. That counts only for a signed one.
bool pk_plugins_put_end(bool allowed, pk_note_t *why);
// The same as pk_plugins_remove, from the link's task.
bool pk_plugins_drop(const char *id);

// What there is, for the dashboard: the inside of a JSON object, in the big memory (the caller frees it), or NULL when there
// is nothing newer than `rev`, which is then brought up to date. Called by the link's task.
char *pk_plugins_text(uint32_t *rev);
// `text` as it goes between quotes in JSON, whole characters only. Returns how much it wrote.
size_t pk_json_put(char *out, size_t room, const char *text);

// Something its platform sent. A closed plugin is loaded for it. False when it may not receive.
bool pk_plugins_message(int i, const char *data, size_t len);

// What the person did with a notice of its own (PK_EV_NOTICE). A closed plugin is loaded for it.
bool pk_plugins_noticed(int i, const char *id, int what);

// Gives an event to a plugin that is loaded; the time is filled in. False when it is not.
bool pk_plugins_send(int i, pk_event_t ev);
pk_plugin_ask_t pk_plugins_asked(int i, uint16_t *screen);  // once: the next call has nothing

// Timers and saving, every pass of the main loop. Returns a number that changes when something asked to be drawn.
uint32_t pk_plugins_tick(void);
bool pk_plugins_rows(int *y0, int *y1);  // the rows (units) that a plugin asked to draw again since the last call

// The ones in Lua (script.c): who runs them, set before pk_plugins_start; and, inside an event, the place for what it
// keeps of the one running, and its script.
void pk_plugins_engine(const pk_plugin_t *lua);
void **pk_plugins_script(void);
const char *pk_plugins_source(size_t *size);
// As realloc, within its manifest's ram_kb. Many small pieces: unlike pk_api_t's alloc they are not kept in a list, and
// script.c gives each one back.
void *pk_plugins_memory(void *p, size_t had, size_t want);
