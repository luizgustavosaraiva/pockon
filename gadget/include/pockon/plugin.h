// SPDX-License-Identifier: Apache-2.0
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
#define PK_API_MINOR 13 // changes when something is added: older plugins keep running, newer ones wait for an update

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
  // Since 0.6.
  PK_EV_PAGE,       // the person swiped to the page `id` of `screen` (see `pages`)
  PK_EV_HEARD,      // what the person said (see `listen`): `data`, `len`. `id` 1: it did not work, and `data` is why
  PK_EV_SAID,       // the voice ended (see `say`). `id` 1: it did not work, and `data` is why
  // Since 0.11.
  PK_EV_NOTICE,     // the person used a notice of this plugin (see `notify`): `data` is its id. `id` 0: they open it, and
                    // screen 0 comes up right after this; 1 or 2: the option they picked. It comes with the plugin closed too
} pk_event_kind_t;

typedef struct {
  pk_event_kind_t kind;
  uint16_t id;      // PK_EV_ACTION, PK_EV_TIMER, PK_EV_ANSWER, PK_EV_PAGE, PK_EV_HEARD, PK_EV_SAID; PK_EV_DRAW: the page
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

typedef enum {
  PK_NOTICE_NEWS,   // several of one plugin become one, with how many
  PK_NOTICE_REPLY,  // an answer that the person waits for: before the news, and joined in the same way
  PK_NOTICE_ASK,    // it waits for a decision: before all, never joined, and it stays until it is over
} pk_notice_kind_t;
typedef struct {
  const char *id;         // the plugin's own, up to 39 characters, for PK_EV_NOTICE and notice_over. NULL: none
  pk_notice_kind_t kind;
  const char *who;        // the one of the plugin it comes from: an agent, a person. NULL: the plugin itself
  const char *title;      // "Lia answered"
  const char *text;       // or NULL
  const char *many;       // the title of several together: "%d answers". NULL: the core's words
  const char *option[2];  // PK_NOTICE_ASK: what the person picks right there, the one that agrees in the second. NULL: they
                          // open the plugin for it
} pk_notice_t;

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

// SMALL and BODY are plain, TITLE and the ones after it stand out. LABEL is as big as SMALL.
typedef enum { PK_SIZE_SMALL, PK_SIZE_BODY, PK_SIZE_TITLE,
               PK_SIZE_LABEL, PK_SIZE_STRONG, PK_SIZE_LEAD, PK_SIZE_HEAD, PK_SIZE_DISPLAY } pk_size_t;  // since 0.6
typedef enum { PK_ALIGN_LEFT, PK_ALIGN_CENTER, PK_ALIGN_RIGHT } pk_align_t;

typedef enum { PK_BUTTON_MAIN, PK_BUTTON_PLAIN, PK_BUTTON_DANGER, PK_BUTTON_OFF } pk_button_kind_t;
typedef enum { PK_PLACE_ONE, PK_PLACE_LEFT, PK_PLACE_RIGHT } pk_place_t;  // at the bottom: alone, or two side by side

typedef enum { PK_CUE_CLICK, PK_CUE_DONE, PK_CUE_NOTICE } pk_cue_t;

// When the core makes a sound by itself on this plugin's behalf.
typedef enum {
  PK_WHEN_TOUCH,   // a button of its screens is pressed
  PK_WHEN_LISTEN,  // the gadget is about to listen: it ends before the microphone opens, so it is not recorded
  PK_WHEN_NOTICE,  // a notice of this plugin comes up
  PK_WHENS
} pk_when_t;  // since 0.7

// The voice, for a plugin that listens (talk:answer) or speaks (voice:play).
typedef enum {
  PK_VOICE_IDLE,
  PK_VOICE_LISTENING,  // the person holds the screen, or BOOT, and speaks
  PK_VOICE_HEARING,    // they let go: a PK_EV_HEARD comes
  PK_VOICE_WAITING,    // `say`: its voice is on the way
  PK_VOICE_SPEAKING,
} pk_voice_state_t;
#define PK_VOICE_LEVELS 24
typedef struct {
  pk_voice_state_t state;
  bool cancel;     // LISTENING: the finger went away; letting go there forgets what was said
  uint8_t left_s;  // LISTENING: seconds until it is sent by itself
  uint8_t loud;    // how loud it is now, 0..100: the person's voice, or the gadget's
  uint8_t said;    // SPEAKING: how much of it was said, 0..100
  uint8_t level[PK_VOICE_LEVELS];  // LISTENING: how loud it was, the newest last
} pk_voice_t;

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

  // Since 0.4. Asks the plugin's other half on the Pockon service (docs/core-api.md): up to 2048 bytes there, up to 4096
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
  void (*status)(void);  // the bar with the time, the Wi-Fi and the battery, for a screen without a title
  // `count` square blocks around the edge of the screen, from the angle `start` (degrees, 0 at the right, clockwise) over
  // `sweep`; the ones from `from` to `to` in `color`, the others dark.
  void (*ring)(int count, int from, int to, int16_t start, int16_t sweep, pk_color_t color);
  // `utf8` with only what the gadget's letters can write: what they have no drawing for is left out, or becomes the
  // nearest one. Returns the length. For words that come from people and platforms.
  size_t (*readable)(char *out, size_t room, const char *utf8);

  // A part of the screen that scrolls, one on each screen. Between scroll and scroll_end, what is drawn as if all of
  // `content` (units, from y0 down) fit shows only between y0 and y1, moved by where the person dragged it to: how far,
  // is what scroll returns. One that goes to the bottom of the screen is a list and gets the core's bar. scroll_rest: what is still below, 0 once the person reached the end; -1 when nothing scrolls.
  // scroll_to glides there: `take` even when the person has moved it by hand, which otherwise stops the gliding.
  int16_t (*scroll)(int16_t y0, int16_t y1, int16_t content);
  void (*scroll_end)(void);
  int16_t (*scroll_rest)(void);
  void (*scroll_to)(int16_t offset, bool take);

  // Several pages side by side in `screen`, which the person swipes through; it is on `at` now. PK_EV_DRAW then has the
  // page to draw in `id` (two of them during a swipe), and a PK_EV_PAGE says that the person went to another.
  void (*pages)(uint16_t screen, int count, int at);

  // notices:show. Lights the gadget with `screen` of this plugin on it. False when the person is in the middle of
  // something else: then call them with a notice. Since 0.12, one of its screens that others of the core came over, as
  // when the light went off, is back at once if nobody uses those: ask for the one on top before you play or say there.
  bool (*show)(uint16_t screen);

  // talk:answer. While on, holding the finger where there is no button, or BOOT, on this plugin's screens makes the
  // gadget listen; the core alone starts and ends it. The words come in a PK_EV_HEARD.
  void (*listen)(bool on);
  // voice:play. Says up to 1500 characters in the owner's voice, at the person's volume, while a screen of this plugin is
  // up; a PK_EV_SAID tells its end. False when it can't now, or the sound is off. hush ends it, without the event.
  bool (*say)(const char *utf8);
  void (*hush)(void);
  void (*voice)(pk_voice_t *out);  // what is going on now, for this plugin

  // Since 0.7. Sounds of its own: .wav files of the package's assets/ (docs/plugin-package.md, Sounds), at the person's
  // volume, never over a voice. play: while a screen of this plugin is up, or right after `show`; false when it can't, the
  // sound is off, or something is being said here (it is lost, not kept for later). sound_for changes one the core makes for this plugin, until the plugin leaves the memory: set them
  // in PK_EV_START. "" is silence there, and NULL the core's own again.
  bool (*play)(const char *asset);
  void (*sound_for)(pk_when_t when, const char *asset);

  // Since 0.8. Drawing: between fixed(true) and fixed(false), what is drawn keeps its place while the person swipes from
  // one page to another (`pages`), as the bar of `status` always does. For what is the same on every page: the row of
  // dots that tells them apart, a title.
  void (*fixed)(bool on);

  // Since 0.9. voice:play. As `say`, by one of those who speak in this plugin: `who` is the id by which its platform tells
  // them (docs/connecting-a-platform.md, Who speaks), up to 40 of a-z A-Z 0-9 _ -. Each has the voice that the person
  // picked for them in the dashboard, or the usual one.
  bool (*say_as)(const char *utf8, const char *who);

  // Since 0.10. As `redraw`, when all that changed is between the rows `y` and `y + h` of the screen, in units and where
  // they are seen now: only those are drawn and sent, which saves battery in an animation. Several before the next
  // picture count as one range that has them all. A PK_EV_DRAW comes as always: draw the whole screen there.
  void (*redraw_rows)(int16_t y, int16_t h);

  // Since 0.11. notices:show. As `notice`, saying what it is: it goes to the one queue of what waits for the person
  // (docs/notices.md). False when it can't, or there is no room. notice_over: the one with that id is not needed any more
  // (decided elsewhere, read here). Opening the plugin already takes its news and answers away, not its decisions.
  bool (*notify)(const pk_notice_t *n);
  void (*notice_over)(const char *id);

  // Since 0.13. Something goes on that the person waits for, such as an agent that works or an answer to come: while one
  // of this plugin's screens is up it stays lit, up to 30 minutes after the last touch, and turning it off by hand still
  // works. Say false as soon as it ends. Nothing is lost with the screen off.
  void (*busy)(bool on);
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
