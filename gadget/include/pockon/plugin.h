// The API the Pockon core offers to plugin code (bridges and extensions). Draft, version 0: no compatibility
// promise yet. Rules for using it are in docs/core-api.md; the package around the code is in docs/plugin-package.md.
//
// Plugin code is native code for the chip (ESP32-S3 today), built outside the firmware and loaded into PSRAM by the
// core. It includes nothing from ESP-IDF, FreeRTOS or a board: only this file and the minimal C library
// (string.h, stdint.h, stdbool.h). Everything that touches the device goes through pk_api_t.
#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define PK_API_MAJOR 0  // changes when something stops working as before: older plugins are refused
#define PK_API_MINOR 2  // changes when something is added at the end of pk_api_t: older plugins keep running

#define PK_BRIDGE_MAGIC 0x52424B50u     // "PKBR"
#define PK_EXTENSION_MAGIC 0x58454B50u  // "PKEX"

// ---------------------------------------------------------------------------------------------------------------
// Events: the only way plugin code runs. The core calls on_event and waits for it to return.

typedef enum {
  PK_EV_START = 1,  // this bridge became the active client (after init, or on a client switch)
  PK_EV_STOP,       // another client became active, or the gadget is shutting down: release what you hold
  PK_EV_DRAW,       // draw the current screen: drawing only happens inside this event
  PK_EV_TOUCH,      // raw touch, already in screen units: down, move, up
  PK_EV_GESTURE,    // a gesture the core recognized: swipe, tap, hold, flip (only on boards that have it)
  PK_EV_BUTTON,     // a physical button (BOOT, PLUS); PWR belongs to the core
  PK_EV_TIMER,      // a timer requested with timer_start
  PK_EV_MESSAGE,    // a message from this client's half in the service (JSON or binary)
  PK_EV_NET,        // the connection to the service went online or offline
  PK_EV_CAPABILITY, // news from a capability: a reminder fired, a recording finished, focus changed...
  PK_EV_SCREEN,     // the core asks for a screen this bridge overrides (see override)
  PK_EV_SLEEP,      // the screen is about to turn off
  PK_EV_WAKE,       // the screen turned on
  PK_EV_LANGUAGE,   // the person changed the gadget's language: redraw text, tell the client half if needed
} pk_event_kind_t;

typedef enum { PK_TOUCH_DOWN, PK_TOUCH_MOVE, PK_TOUCH_UP } pk_touch_phase_t;
typedef enum {
  PK_GESTURE_TAP, PK_GESTURE_HOLD, PK_GESTURE_SWIPE_LEFT, PK_GESTURE_SWIPE_RIGHT, PK_GESTURE_SWIPE_UP,
  PK_GESTURE_SWIPE_DOWN, PK_GESTURE_FACE_DOWN, PK_GESTURE_FACE_UP, PK_GESTURE_SHAKE,
} pk_gesture_t;

typedef struct {
  pk_event_kind_t kind;
  int64_t now_ms;  // the core's monotonic clock
  union {
    struct { pk_touch_phase_t phase; int16_t x, y; } touch;  // screen units (see pk_screen_t)
    struct { pk_gesture_t gesture; int16_t x, y; } gesture;
    struct { uint8_t button; bool pressed; } button;
    struct { uint16_t id; } timer;
    struct { const uint8_t *data; size_t len; bool binary; } message;  // valid only during the event
    struct { bool online; } net;
    struct { const char *name; uint16_t what; const char *json; } capability;
    struct { uint16_t screen; } screen;
  };
} pk_event_t;

// ---------------------------------------------------------------------------------------------------------------
// Screen. Plugin code draws in screen units; the core converts to each panel's pixels and takes care of density,
// round screens and touch targets.

typedef struct {
  uint16_t width_units, height_units;  // the usable area, in units
  uint16_t touch_min_units;            // the smallest touch target allowed (7 mm on this screen)
  uint8_t px_per_mm;
  bool round;                          // round screen: use screen_band for each line's margins
  bool amoled;
  bool has_touch, has_imu;
} pk_screen_t;

typedef enum { PK_FONT_SMALL, PK_FONT_BODY, PK_FONT_TITLE, PK_FONT_HUGE } pk_font_t;  // sized by the core per density
typedef enum { PK_ALIGN_LEFT, PK_ALIGN_CENTER, PK_ALIGN_RIGHT } pk_align_t;
typedef uint16_t pk_color_t;  // RGB565

typedef struct pk_image pk_image_t;  // an image from the plugin's assets, already in the panel's format
typedef struct pk_asset pk_asset_t;  // an open asset, read in pieces

// ---------------------------------------------------------------------------------------------------------------
// The API. The core passes a pointer in init; plugin code keeps it. New fields are only added at the end.

typedef struct {
  uint16_t major, minor;

  // Logging and time
  void (*log)(const char *fmt, ...);
  int64_t (*now_ms)(void);
  bool (*wall_time)(int64_t *unix_seconds, int16_t *utc_offset_minutes);  // false until the clock is set

  // Memory: always PSRAM, counted against the manifest's psram_budget_kb
  void *(*alloc)(size_t bytes);
  void (*free)(void *ptr);

  // Small values (the plugin's settings), kept per plugin and erased with it
  bool (*kv_get)(const char *key, void *out, size_t *len);
  bool (*kv_set)(const char *key, const void *data, size_t len);

  // Timers: the core wakes the code with PK_EV_TIMER. No loops of your own.
  bool (*timer_start)(uint16_t id, uint32_t ms, bool repeat);
  void (*timer_stop)(uint16_t id);

  // Languages (docs/languages.md). text() returns the plugin's string for the key in the gadget's language,
  // falling back to English; it never returns NULL. language() returns "en" or "pt-BR".
  const char *(*text)(const char *key);
  const char *(*language)(void);

  // Screen
  const pk_screen_t *(*screen)(void);
  void (*request_draw)(void);  // asks for a PK_EV_DRAW; the core merges requests and keeps the frame rate
  void (*screen_band)(int16_t y0, int16_t y1, int16_t inset, int16_t *x0, int16_t *x1);  // round screens
  void (*fill)(pk_color_t color);
  void (*rect)(int16_t x, int16_t y, int16_t w, int16_t h, int16_t radius, pk_color_t color);
  int16_t (*draw_text)(pk_font_t font, int16_t x, int16_t y, const char *utf8, pk_color_t color, pk_align_t align);
  int16_t (*text_width)(pk_font_t font, const char *utf8);
  int16_t (*line_height)(pk_font_t font);
  const pk_image_t *(*image)(const char *asset_path);  // an image from the plugin's assets, or NULL
  void (*draw_image)(const pk_image_t *img, int16_t x, int16_t y, int16_t w, int16_t h);

  // Assets read in pieces, never loaded whole
  pk_asset_t *(*asset_open)(const char *asset_path, size_t *size);
  size_t (*asset_read)(pk_asset_t *asset, size_t offset, void *out, size_t len);
  void (*asset_close)(pk_asset_t *asset);

  // Navigation: bridges have their own screens; the core keeps the stack and the back gesture
  void (*push)(uint16_t screen);
  void (*pop)(void);
  void (*home)(void);

  // Replace one of the core's screens (safe mode and updates can never be replaced)
  bool (*override)(uint16_t core_screen);

  // Sound and haptics
  bool (*cue)(const char *sound);     // a core sound, or a sound from the plugin's assets
  void (*haptic)(uint16_t pattern);   // on boards that have it

  // This client's half in the service (bridges only)
  bool (*send)(const uint8_t *data, size_t len, bool binary);
  bool (*online)(void);

  // Capabilities (docs/concepts.md). capability() returns the function table registered under name@major, or NULL
  // when nobody provides it. provide() is for extensions, inside their init: the table must stay valid until deinit.
  const void *(*capability)(const char *name, uint16_t major);
  bool (*provide)(const char *name, uint16_t major, const void *functions);
} pk_api_t;

// ---------------------------------------------------------------------------------------------------------------
// Some capabilities the core provides. Each one is a table of functions, fetched with api->capability().

typedef struct {  // "voice.talk" @1
  bool (*begin)(const char *target_id);  // opens the microphone for a target (an agent, for example)
  void (*end)(bool cancel);
  bool (*call_start)(const char *target_id);
  void (*call_end)(void);
} pk_voice_v1_t;

typedef struct {  // "notice.show" @1
  bool (*show)(const char *json);  // {from, title, text, urgent}, already in the gadget's language
} pk_notice_v1_t;

typedef struct {  // "display.video" @1 (planned: H.264 from the plugin's assets, decoded by the core)
  bool (*play)(const char *asset_path, int16_t x, int16_t y, int16_t w, int16_t h, bool loop);
  void (*stop)(void);
} pk_video_v1_t;

// Also planned as core capabilities: reminders, timers, focus, places, recording, morning, find.

// ---------------------------------------------------------------------------------------------------------------
// Entry points. A bridge's code exports exactly one `pockon_bridge`; an extension's code exports exactly one
// `pockon_extension`. The id, version and budget come from the manifest, not from the code.

typedef struct {
  uint32_t magic;      // PK_BRIDGE_MAGIC
  uint16_t api_major;  // must equal the core's PK_API_MAJOR
  uint16_t api_minor;  // the lowest minor this code needs
  bool (*init)(const pk_api_t *api);
  void (*on_event)(const pk_event_t *ev);
  void (*deinit)(void);
} pk_bridge_t;

typedef struct {
  uint32_t magic;      // PK_EXTENSION_MAGIC
  uint16_t api_major;
  uint16_t api_minor;
  bool (*init)(const pk_api_t *api);       // call api->provide() for each capability in the manifest
  void (*on_event)(const pk_event_t *ev);  // timers, sleep and wake; may be NULL
  void (*deinit)(void);
} pk_extension_t;

extern const pk_bridge_t pockon_bridge;
extern const pk_extension_t pockon_extension;
