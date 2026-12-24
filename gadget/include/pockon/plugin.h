// The API the Pockon core offers to plugins (docs/core-api.md). Version 0: it may still change without notice.
//
// A plugin is native code for the chip, built outside the firmware (tools/plugin.py), kept in its own part of the
// flash and loaded into the external memory when the person opens it. It includes only this file and the small part of
// the C library that the core lends it (pockon/plugin_lent.h). Everything else goes through pk_api_t.
//
// A plugin runs only inside on_event, one event at a time, and must return fast: 33 ms to draw, 20 ms for the rest.
// One that takes over 3 s, or breaks, is turned off, and the gadget says so.
#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define PK_API_MAJOR 0  // changes when something stops working as before: plugins made for another are refused
#define PK_API_MINOR 6  // changes when something is added: older plugins keep running, newer ones wait for an update

// ---------------------------------------------------------------- events

typedef enum {
  PK_EV_START = 1,  // loaded: the person opened it, or something came for it
  PK_EV_STOP,       // about to be unloaded, soon after its last screen left: the last chance to save
  PK_EV_OPEN,       // one of its screens came up (`screen`: 0 from the apps, others from push)
  PK_EV_CLOSE,      // and left
  PK_EV_DRAW,       // draw `screen` whole, on black. It may come several times for one picture (a big panel is drawn in
                    // strips, and a slide draws two screens): it only draws, and changes nothing
  PK_EV_ACTION,     // the person used the button or area `id`, by touch or with the gadget's buttons
  PK_EV_TAP,        // a tap at x, y, where there is no button or area
  PK_EV_TIMER,      // the timer `id`
  PK_EV_LANGUAGE,   // the gadget changed its language
  PK_EV_ANSWER,     // to `ask`: `data`, `len`. `id` 0; else it did not work, and `data` is why, in words to show
  PK_EV_MESSAGE,    // its platform sent something (messages:receive): `data`, `len`. It comes with the plugin closed too
} pk_event_kind_t;

typedef struct {
  pk_event_kind_t kind;
  uint16_t id;      // PK_EV_ACTION, PK_EV_TIMER, PK_EV_ANSWER
  uint16_t screen;  // PK_EV_OPEN, PK_EV_CLOSE, PK_EV_DRAW, PK_EV_ACTION, PK_EV_TAP
  int16_t x, y;     // PK_EV_TAP
  int64_t now_ms;   // since the gadget started
  const char *data; // PK_EV_ANSWER, PK_EV_MESSAGE: only during the event, with a zero after it that `len` does not count
  size_t len;
} pk_event_t;

// Screens the core opens, when the person allowed them; the plugin draws them as any other of its own.
#define PK_SCREEN_HOME 0xFF00      // home:replace, and the person chose it: in the place of Home
#define PK_SCREEN_SETTINGS 0xFF01  // settings:add: a row with the plugin's name in Settings

// ---------------------------------------------------------------- the screen
// Everything is in units: a 240 x 240 screen of 1.54 inches has 240 of them, and one with more pixels or another size
// as many as fit at the same size for the eye. The core turns them into the panel's pixels.

typedef struct {
  int16_t w, h;    // units
  bool round;      // no corners: see `span`
  int16_t touch;   // the smallest side of what a finger touches (7 mm)
  int16_t top;     // where what is under the title starts
  int16_t bottom;  // where the buttons start
} pk_canvas_t;

typedef uint16_t pk_color_t;  // RGB565
#define PK_RGB(r, g, b) ((pk_color_t)(((r) >> 3) << 11 | ((g) >> 2) << 5 | (b) >> 3))
// The gadget's own colors: a screen in them looks like the others.
typedef enum { PK_TONE_LEAD, PK_TONE_GRAPHITE, PK_TONE_RAISED, PK_TONE_DIM, PK_TONE_SILVER, PK_TONE_PAPER,
               PK_TONE_YELLOW, PK_TONE_ORANGE, PK_TONE_RED, PK_TONE_BLACK } pk_tone_t;

typedef enum { PK_SIZE_SMALL, PK_SIZE_BODY, PK_SIZE_TITLE } pk_size_t;
typedef enum { PK_ALIGN_LEFT, PK_ALIGN_CENTER, PK_ALIGN_RIGHT } pk_align_t;

typedef enum { PK_BUTTON_MAIN, PK_BUTTON_PLAIN, PK_BUTTON_DANGER, PK_BUTTON_OFF } pk_button_kind_t;
typedef enum { PK_PLACE_ONE, PK_PLACE_LEFT, PK_PLACE_RIGHT } pk_place_t;  // at the bottom: alone, or two side by side

typedef enum { PK_CUE_CLICK, PK_CUE_DONE, PK_CUE_NOTICE } pk_cue_t;

// Gravity and movement, in thousandths of g, as the person sees the screen: x to the right, y down, z into the glass.
// A gadget flat on a table, screen up, has z near 1000; held upright, y.
typedef struct { int16_t x, y, z; } pk_motion_t;

typedef struct { uint8_t hour, min, sec, weekday, day, month; } pk_clock_t;  // weekday 0 = Sunday, month 0 = January

// ---------------------------------------------------------------- the API
// The core gives it to init; the plugin keeps the pointer. New functions come only at the end.

typedef struct {
  uint16_t major, minor;

  void (*log)(const char *text);        // on the USB console, after the plugin's id
  int64_t (*now_ms)(void);              // since the gadget started
  bool (*clock)(pk_clock_t *out);       // the local time; false until the gadget knows it
  uint32_t (*random)(void);

  // External memory, zeroed, up to the manifest's ram_kb; NULL past it. All of it is taken back when the plugin stops.
  void *(*alloc)(size_t bytes);
  void (*free)(void *ptr);

  // What the plugin remembers, up to 480 bytes with the names (up to 15 characters each). get returns the size of the
  // value, 0 when there is none; set with len 0 forgets it.
  size_t (*get)(const char *name, void *out, size_t len);
  bool (*set)(const char *name, const void *data, size_t len);

  // PK_EV_TIMER after `ms`, once or again and again; up to 8 at a time. With the screen off they come late, up to a
  // second.
  bool (*timer)(uint16_t id, uint32_t ms, bool repeat);
  void (*timer_stop)(uint16_t id);

  // The plugin's text for the key in the gadget's language, else in English, else the key.
  const char *(*t)(const char *key);
  const char *(*language)(void);  // "en", "pt-BR"

  // A file of the package's assets/, read where it is in the flash: no memory, no copy. NULL when there is none.
  const void *(*asset)(const char *name, size_t *size);

  // Its own screens: push opens one over the current one, and the person's gesture back, or pop, leaves it. They act
  // once the event returns, and only while the plugin is on the screen.
  void (*redraw)(void);  // something changed: a PK_EV_DRAW comes
  void (*push)(uint16_t screen);
  void (*pop)(void);
  void (*toast)(const char *text);  // a few words over whatever screen is up, for a moment
  void (*cue)(pk_cue_t sound);      // the core's sounds, at the person's volume

  // Drawing, only inside PK_EV_DRAW: outside it these do nothing.
  const pk_canvas_t *(*canvas)(void);
  pk_color_t (*tone)(pk_tone_t tone);
  void (*title)(const char *text);  // the bar at the top, with the way back; capitals look right
  void (*button)(pk_place_t place, pk_button_kind_t kind, const char *label, uint16_t id);
  bool (*area)(int16_t x, int16_t y, int16_t w, int16_t h, uint16_t id);  // makes what is drawn there a button of its
                                                                          // own; true while a finger is on it
  void (*span)(int16_t y0, int16_t y1, int16_t *x, int16_t *w);  // the free width between two heights
  void (*rect)(int16_t x, int16_t y, int16_t w, int16_t h, bool corners, pk_color_t color);  // corners: cut in steps
  int16_t (*text)(pk_size_t size, int16_t x, int16_t y, pk_align_t align, pk_color_t color, const char *utf8);  // y is
                                                                          // the baseline; returns the width
  int16_t (*text_width)(pk_size_t size, const char *utf8);
  int (*paragraph)(pk_size_t size, int16_t y, int lines, pk_color_t color, const char *utf8);  // wrapped, in the free
                                                                          // width; returns the lines it took
  int16_t (*pixel_text)(int16_t x, int16_t y, uint8_t dot, pk_align_t align, pk_color_t color, const char *utf8);
  int16_t (*pixel_width)(uint8_t dot, const char *utf8);
  // Pixel art, one string a row: '#' takes `color`, '.' nothing, and y o r s d k the palette's yellow, orange, red,
  // silver, dim and lead.
  void (*art)(int16_t x, int16_t y, uint8_t dot, const char *const *rows, int count, pk_color_t color);
  void (*icon)(const char *name, int16_t x, int16_t y, uint8_t dot, pk_color_t color);  // one of the core's, 9 x 9

  // What plugins offer each other (docs/core-api.md): a table of functions under a name, "band.heart_rate", and a
  // version. provide is for PK_EV_START and the table must stay valid until PK_EV_STOP. capability returns NULL when
  // nobody offers it; ask every time, never keep it: whoever offers it may be turned off.
  bool (*provide)(const char *name, uint16_t version, const void *functions);
  const void *(*capability)(const char *name, uint16_t version);

  // Since 0.4. Asks the plugin's other half on the Pockon service (docs/core-api.md): up to 1024 bytes there, up to 4096
  // back, in a PK_EV_ANSWER, seconds later on a bad network. One at a time in the whole gadget: false while another is on
  // its way (try again with a timer), and it waits for the end of a talk.
  // It takes messages:send.
  bool (*ask)(const void *data, size_t len);

  // Since 0.5. Each one works only with its permission allowed (docs/plugin-package.md); without it, false.
  bool (*allowed)(const char *permission);           // "motion:read"
  bool (*motion)(pk_motion_t *out);                  // motion:read. False too when this gadget has no sensor
  bool (*notice)(const char *title, const char *text);  // notices:show: like the ones from the service, with its sound

  // Since 0.6. A picture the plugin made, `w` x `h` of the panel's own pixels, row by row, with its corner at x, y in
  // units: as sharp as the panel is. `pixels` tells how many pixels some units are here. Make the picture before
  // PK_EV_DRAW (in a timer, say), in memory from `alloc`: a draw comes several times for one picture.
  int (*pixels)(int16_t units);
  void (*image)(int16_t x, int16_t y, int w, int h, const pk_color_t *px);
} pk_api_t;

// ---------------------------------------------------------------- the plugin

typedef struct {
  bool (*init)(const pk_api_t *api);  // keeps the pointer, and nothing else; false gives up
  void (*on_event)(const pk_event_t *ev);
} pk_plugin_t;

// Once in the plugin's code: PK_PLUGIN(init, on_event). It gives the core the way in.
#define PK_PLUGIN(init_fn, event_fn)                                  \
  int pockon_plugin(int argc, char **argv);                           \
  __attribute__((visibility("default"), used)) int pockon_plugin(int argc, char **argv) { \
    static const pk_plugin_t plugin = {init_fn, event_fn};            \
    if (argc != 1) return -1;                                         \
    *(const pk_plugin_t **)argv[0] = &plugin;                         \
    return 0;                                                         \
  }
