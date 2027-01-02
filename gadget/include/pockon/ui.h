// Pockon's screens: Home, the app pages, Settings and the default apps, drawn with the design system.
// Portable C: the board port feeds touch, buttons and time, and gives the UI a few services (brightness, volume,
// sound, power). The same code runs on the host to render the screens for tests.
#pragma once
#include <stdbool.h>
#include <stdint.h>

#include "pockon/clip.h"
#include "pockon/gfx.h"
#include "pockon/layout.h"
#include "pockon/rec.h"
#include "pockon/talk.h"
#include "pockon/text.h"

typedef enum { PK_WIFI_NONE, PK_WIFI_CONNECTING, PK_WIFI_CONNECTED, PK_WIFI_FAILED, PK_WIFI_OFF } pk_wifi_state_t;

#define PK_WIFI_MAX 5  // networks the gadget remembers
#define PK_PANELS_MAX 5  // and dashboards

// A network the radio heard: for the lists to add one from, and for choosing the channel of the gadget's own.
typedef struct { char ssid[33]; int8_t rssi; uint8_t channel; bool open; } pk_heard_t;
#define PK_HEARD_MAX 16

// Adding a network: the gadget opens its own network, shows a QR code that joins a phone to it, and serves the setup
// page (docs/setup-page.md); the phone sends a network, the gadget tries it.
typedef enum {
  PK_SETUP_OFF,
  PK_SETUP_STARTING,  // opening the gadget's network
  PK_SETUP_WAITING,   // the QR is on screen, no phone yet
  PK_SETUP_PHONE,     // a phone joined: the page is open or about to be
  PK_SETUP_TRYING,    // trying the network the phone sent
  PK_SETUP_DONE,      // the try is over: ok says how it went
} pk_setup_phase_t;

typedef struct {
  pk_setup_phase_t phase;
  bool ok;
  bool here;  // typed on the gadget (wifi_join), not sent by a phone
  char ap_ssid[33], ap_pass[16];  // the gadget's own network, shown and in the QR
  char ssid[33];                  // the network being tried
  pk_tx_t message;                // the result
  pk_note_t detail;
} pk_setup_t;

// The link to the dashboard on the internet (docs/service.md): the gadget registers itself, then, while it belongs to
// nobody, shows a code its owner types into the dashboard.
typedef enum {
  PK_CLOUD_NONE,        // no dashboard's address yet: nobody to talk to
  PK_CLOUD_OFFLINE,     // no Wi-Fi
  PK_CLOUD_CONNECTING,  // reaching the service
  PK_CLOUD_UNPAIRED,    // reached, no owner: `code` is set while the Painel screen asks for one
  PK_CLOUD_PAIRED,      // reached, `owner` and `name` set
  PK_CLOUD_FAILED,      // could not reach it: `why` says why
} pk_cloud_state_t;

typedef enum {
  PK_UPDATE_NONE,         // up to date, or nothing known yet
  PK_UPDATE_AVAILABLE,    // update_version can be installed
  PK_UPDATE_DOWNLOADING,  // update_pct done
  PK_UPDATE_RESTARTING,   // written and checked: the gadget restarts into it
  PK_UPDATE_FAILED,       // update_why says why; it can be tried again
} pk_update_state_t;

// A notice or an approval sent through the service's API or MCP (docs/api.md). Text is UTF-8 in the fonts' characters
// (the service brings it to them).
#define PK_MSG_MAX 4
// A command the agent wants to run on its computer (docs/computer.md), or one that was not let run.
// From PK_LOOK_FILE on, a file that gets to the person: ready, sent, or not sent.
typedef enum { PK_LOOK_NONE, PK_LOOK_COMMAND, PK_LOOK_DANGER, PK_LOOK_BLOCKED, PK_LOOK_FILE, PK_LOOK_FAILED, PK_LOOK_SENT } pk_look_t;
#define PK_OPTION_MAX 6
typedef struct {
  char id[40];
  bool ask;     // an approval: the person picks one of `options`
  bool urgent;  // a notice that must be heard
  bool quiet;   // a notice that makes no sound and does not light the screen
  bool minutes; // a notice of a recording: its button opens the minutes (host->minutes)
  bool whole;   // a notice that tells in short what the service can read whole (talk_read)
  bool watch;   // an answer that the person can ask to be told of when it changes (host->day_do)
  char web[64]; // the site an answer came from; empty when it is not one
  char from[64], title[160], text[512];
  char options[PK_OPTION_MAX][40];  // an `ask` has two at most; a file, "later", where it can go, and the dashboard
  int noptions;
  uint8_t look;               // pk_look_t of an `ask`: `code` is the command and `note` what it does, as the service judged it;
  char code[100], note[120];  // `text` has all of it. Of a file, `code` is its address on the dashboard and `note` its kind and size
  bool sheet;                 // the file is a spreadsheet
  bool question;              // an `ask` with a list of answers, or the person's own words: host->question has them
  bool follows;               // it goes on with the question before it
} pk_msg_t;

// What a question offers. Its words are the message's `text`.
#define PK_PICK_MAX 8
#define PK_SAID_LEN 1504  // as long as pk_talk_t's `heard`
typedef struct {
  bool many, say;  // more than one may be picked; the person may answer in their own words
  char part[40];   // which of several it is, "2 de 3", or ""
  int n;
  char label[PK_PICK_MAX][128], note[PK_PICK_MAX][188];
} pk_question_t;

// What came of a recording made here (docs/recorder.md).
typedef struct {
  char id[40];
  bool ok;           // else `text` says why there are none
  bool ask;          // the person has not said whether the sound stays
  uint32_t at;       // when it was recorded, in seconds since 1970
  int seconds;
  char title[100], text[2600];  // lines; "# " before a heading
} pk_minutes_t;
typedef enum { PK_MINUTES_SEEN, PK_MINUTES_AGAIN, PK_MINUTES_KEEP, PK_MINUTES_DROP } pk_minutes_do_t;

// A long work of the owner's brain that was asked here (docs/brain.md), on the screen while it goes on.
#define PK_WORK_MAX 3
typedef struct {
  int id;
  char title[104], doing[124];  // `doing` is empty until it starts
  char steps[2][72];            // the last ones done, the newest last; or ""
} pk_work_t;

// "Meu dia" (docs/brain.md): the owner's agenda, lists and notes, the newest or nearest of each, as the service sends them.
#define PK_PLAN_MAX 12
#define PK_LIST_MAX 8
#define PK_ITEM_MAX 24
#define PK_MEMO_MAX 10
typedef struct {
  int id;
  bool act;      // something the Assistant does; else a reminder, which only says
  bool paused, news, today;  // news: it tells only what is new
  char name[104], when[72];  // `when` in words
} pk_plan_t;
typedef struct { int id; bool done; char text[104]; } pk_item_t;
typedef struct { int id, n; char name[64]; pk_item_t items[PK_ITEM_MAX]; } pk_list_t;
typedef struct { int id; char when[48], text[812]; } pk_memo_t;
// Something said to the Assistant and the start of its answer, the newest first (host->said).
#define PK_SAID_MAX 10
typedef struct { int id; char when[48], asked[212], answer[620]; } pk_said_t;
typedef enum { PK_DAY_PAUSE, PK_DAY_RESUME, PK_DAY_RUN, PK_DAY_CANCEL, PK_DAY_TICK, PK_DAY_UNTICK, PK_DAY_ERASE, PK_DAY_WATCH, PK_DAY_FORGET } pk_day_do_t;
typedef enum { PK_DAY_AGENDA, PK_DAY_LISTS, PK_DAY_NOTES, PK_DAY_PARTS } pk_day_part_t;

// Something the brain asks the gadget to do. It is done on the screen's task, which says how it went (order_done).
typedef enum { PK_DO_UNKNOWN, PK_DO_VOLUME, PK_DO_BRIGHTNESS, PK_DO_TIMER, PK_DO_STOPWATCH, PK_DO_POMODORO, PK_DO_OPEN } pk_do_t;
typedef enum { PK_ACT_LOOK, PK_ACT_START, PK_ACT_PAUSE, PK_ACT_RESUME, PK_ACT_STOP } pk_act_t;
typedef struct {
  char id[40];
  pk_do_t what;
  pk_act_t act;    // of a clock
  bool by;         // a level: `value` is a change, not where to go
  int value;       // the level, 0..100, or the timer's seconds
  char app[24];    // PK_DO_OPEN: a screen's name or a plugin's id
} pk_order_t;
typedef enum { PK_CLOCK_NONE, PK_CLOCK_IDLE, PK_CLOCK_RUNNING, PK_CLOCK_PAUSED } pk_running_t;
typedef struct {
  bool ok;
  int now;           // the level it is at, or the seconds on the clock
  pk_running_t clock;  // PK_CLOCK_NONE: not about a clock
} pk_order_done_t;

typedef struct {
  pk_cloud_state_t state;
  char code[8];        // six digits, empty until the service sent one
  int code_left_min;   // minutes the code still works
  char owner[33], name[41];
  bool talks;          // the owner chose who hears and answers: the Assistant works (docs/voice.md)
  bool hears;          // and who hears, which is enough for a plugin
  char host[48];       // the service's address, as people type it
  pk_note_t why;
  bool no_internet;    // FAILED, and nothing else on the internet answers either: it is the network, not the service
  bool known;          // it registered with a service before: not out of the box
  bool linked;         // to an account, as the service said last: kept over a restart, true also while offline
  // "Find the gadget" from the dashboard: while `find_id` is set the gadget rings until someone stops it.
  char find_id[40];
  char find_by[33];    // who asked, for the screen
  // A newer firmware for this board (docs/updates.md). The gadget installs it only when asked: on its screen
  // (host->update_start) or from the dashboard.
  pk_update_state_t update;
  char update_version[24];
  int update_size;      // bytes
  int update_pct;       // while downloading
  pk_note_t update_why; // why it failed
  char rolled_back[24]; // a version that did not start well, so the gadget went back to this one
  // A plugin the dashboard asked to install or remove (docs/plugins.md): what is going on, once for each `job_n`.
  enum { PK_JOB_NONE, PK_JOB_INSTALLING, PK_JOB_INSTALLED, PK_JOB_REMOVED, PK_JOB_FAILED } job;
  uint32_t job_n;
  char job_name[40], job_plugin[24];
  int job_pct;          // INSTALLING: how much of it came
  pk_note_t job_why;    // FAILED
  // Notices and approvals open on this gadget (host->message gives each), and another number whenever they change.
  int messages;
  uint32_t messages_rev;
  // The works on its screen (host->work gives each), and another number whenever they change.
  int works;
  uint32_t works_rev;
  // There are minutes to see (host->minutes), and another number whenever they change.
  bool records;      // the service takes recordings (one of before them does not)
  bool minutes;
  uint32_t minutes_rev;
  // "Meu dia": the service has it (one of before does not), it arrived, how many of each are here (host->plan, list and
  // memo give them) and in all, what its first screen says of each, and another number whenever any of it changes.
  bool days, day;
  uint32_t day_rev;
  int day_n[PK_DAY_PARTS], day_all[PK_DAY_PARTS];
  char day_line[PK_DAY_PARTS][72];
  int said;  // the last talks that are here (host->said); they come and change with the day
} pk_cloud_t;

typedef struct {
  bool time_ok;  // false until the clock was set from the network
  int hour, min, sec, wday, mday, mon;  // wday 0 = Sunday, mon 0 = January
  int battery;   // 0..100, -1 when unknown
  bool charging;
  uint32_t slept_ms;  // how long the chip has slept since it started (pockon/drain.h); 0 where the board cannot tell
  bool usb;      // on external power (a cable), charging or full: the gadget never dozes or turns itself off then
  pk_wifi_state_t wifi;
  char ssid[33];
  char ip[16];
  pk_note_t wifi_why;  // why the last try failed
  int saved;                   // networks saved, up to PK_WIFI_MAX
  char saved_ssid[5][33];
  // The saved network the person chose to connect to (wifi_connect), while it is tried and why it did not work.
  char picked[33];
  bool picking;
  pk_note_t pick_why;
  pk_setup_t setup;
  pk_cloud_t cloud;
  const char *version, *board;
} pk_ui_status_t;

typedef enum {
  PK_SOUND_NONE = -1,
  PK_SOUND_CLICK,  // a tap that did something (when touch sounds are on)
  PK_SOUND_TICK,   // the new volume, while changing it
  PK_SOUND_DONE,   // a timer phase ended
  PK_SOUND_ALARM,  // the timer rang
  PK_SOUND_FIND,   // "find the gadget": loud, at full volume whatever the setting
  PK_SOUND_NOTICE, // a notice arrived
  PK_SOUND_ASK,    // an approval arrived
} pk_sound_t;
typedef enum { PK_BTN_BACK, PK_BTN_HOME } pk_button_t;
// The two buttons that move through the screens on a board that has them, so it works without touching the glass:
// PLUS goes to the next item (held: Ajustes) and BOOT opens it (held: the Assistant). Where there is a level they are
// + and -. PWR goes back (PK_BTN_BACK).
typedef enum { PK_KEY_PLUS, PK_KEY_BOOT } pk_key_t;

// Saving power (docs/power.md). The core decides, the board applies: the screen dims and turns off after the time in
// Ajustes, the chip dozes with the screen off on the battery, and the radio saves what it can while the service can
// still reach the gadget. Anything that arrives (find, an update, and later approvals, notices, reminders) lights
// the screen: the core calls host->power again with the screen on.
typedef enum { PK_SCREEN_ON, PK_SCREEN_DIM, PK_SCREEN_OFF } pk_screen_t;
typedef enum {
  PK_RADIO_AWAKE,  // no saving: downloading, ringing, or saving turned off
  PK_RADIO_SAVE,   // sleeps between the access point's beacons: the screen is on
  PK_RADIO_DEEP,   // wakes every few beacons (about 300 ms): dozing; the service still reaches the gadget
} pk_radio_t;
typedef struct {
  pk_screen_t screen;
  int backlight;     // 0..100: the brightness setting, a quarter of it when dim, 0 when off
  bool doze;         // the chip may sleep between events (light sleep): screen off, on the battery, nothing going on
  pk_radio_t radio;
} pk_power_t;

typedef struct {
  void (*status)(pk_ui_status_t *st);
  void (*set_brightness)(int pct);
  void (*set_volume)(int pct);
  void (*sound)(pk_sound_t s);
  void (*clip)(const pk_clip_t *c);  // one of a plugin's, after the ones before it; `c` is copied
  void (*power_off)(void);
  void (*save)(const char *key, int value);  // remembers a setting across restarts
  int (*load)(const char *key, int fallback);  // a setting saved with `save`, or `fallback`
  void (*power)(const pk_power_t *p);         // what the screen, the chip and the radio may do now (see above)
  void (*wifi_power)(bool on);              // the radio on (it is at start) or off; the core remembers the choice
  void (*wifi_setup)(bool on);              // opens or closes the gadget's own network for adding one
  void (*wifi_forget)(const char *ssid);
  void (*wifi_connect)(const char *ssid);   // to this saved network now, and first from now on
  // Adding a network on the gadget itself, where the screen has room for a keyboard: look around, what was heard (and
  // whether it is still looking), and try one. How it goes is in the status's `setup`, as with a phone.
  void (*wifi_look)(void);
  int (*wifi_heard)(pk_heard_t out[PK_HEARD_MAX], bool *looking);
  void (*wifi_join)(const char *ssid, const char *pass, bool typed);
  void (*cloud_pairing)(bool on);           // the Painel screen is open: ask the service for a code, and often
  void (*cloud_found)(const char *find_id, const char *how);  // someone stopped "find the gadget" here
  void (*update_start)(void);               // the person asked to install the update now
  void (*cloud_attentive)(bool on);         // the Atualizar screen is open: news from the service often
  // Notices and approvals: the first open one (false when none), and what the person did with it (an option's index,
  // or -1 for a notice seen).
  bool (*message)(int i, pk_msg_t *out);
  void (*message_done)(const char *id, int choice);
  // Of a message that is a question: its answers, and what the person answered. `picks` has a bit for each one picked;
  // `said`, or NULL, is in their own words.
  bool (*question)(const char *id, pk_question_t *out);
  void (*answer)(const char *id, uint8_t picks, const char *said);
  // Talking to the Assistant (pockon/talk.h).
  void (*retry)(void);  // the person wants the service, and the last exchange failed: again now
  void (*talk_begin)(bool voice);
  void (*talk_end)(bool send);
  void (*talk_stop)(void);
  void (*talk_read)(const char *id, bool voice);  // reads the whole of this notice, as an answer
  void (*talk)(pk_talk_t *out);
  void (*talk_hear)(void);  // for a plugin: only what the person says
  void (*talk_say)(const char *text, const char *as);  // and its words, said; see pk_talk_say
  // Recording (pockon/rec.h), and what came of it. rec_start: TX_NONE, or why not.
  pk_tx_t (*rec_start)(void);
  void (*rec_pause)(bool on);
  void (*rec_stop)(void);
  void (*rec)(pk_rec_t *out);
  bool (*minutes)(pk_minutes_t *out);
  void (*minutes_done)(const char *id, pk_minutes_do_t what);
  void (*talk_minutes)(const char *id, bool voice);  // reads them, as an answer
  // The brain: work number i (false when there is none), the one the person stopped, and what it asks for.
  bool (*work)(int i, pk_work_t *out);
  void (*work_stop)(int id);
  bool (*order)(pk_order_t *out);
  // "Meu dia": number i of each (false when there is none), and what the person did there, shown at once and told to the
  // service. `id`: of the item, the note or the reminder; `msg`: of the answer to watch. False: too many wait to be told.
  bool (*plan)(int i, pk_plan_t *out);
  bool (*list)(int i, pk_list_t *out);
  bool (*memo)(int i, pk_memo_t *out);
  bool (*said)(int i, pk_said_t *out);
  bool (*day_do)(pk_day_do_t what, int id, const char *msg);
  void (*talk_memo)(int id, bool voice);  // reads a note, as an answer
  void (*talk_turn)(int id, bool voice);  // and one of `said`, whole
  void (*order_done)(const pk_order_done_t *how);
  // A QR code of `text`: writes side x side modules (1 dark) and returns the side, 0 when it cannot.
  int (*qr)(const char *text, uint8_t *modules, int max_side);
  void (*dashboard)(char *address, size_t n);  // where it is, with https://
  // The dashboards where this gadget was linked: number i, the one in use first; to use one, kept or new; and to forget one.
  bool (*panel)(int i, char *address, size_t n);
  bool (*panel_use)(const char *address, pk_tx_t *why);
  void (*panel_forget)(const char *address);
} pk_ui_host_t;

// `panel`: the board's screen, which every layout follows; the framebuffer given to pk_ui_draw has its size.
void pk_ui_init(const pk_ui_host_t *host, const pk_panel_t *panel, int brightness, int volume, bool touch_sounds);
void pk_ui_touch(bool down, int x, int y, uint32_t now_ms);  // every poll: down with the point, or up
void pk_ui_button(pk_button_t b, uint32_t now_ms);
void pk_ui_key(pk_key_t k, bool down, uint32_t now_ms);  // when it goes down and when it comes up
bool pk_ui_tick(uint32_t now_ms);  // true when what the screen shows changed (never while the screen is off)
void pk_ui_rows(int *y0, int *y1);  // after a tick that gave true: the rows y0..y1 that may have changed, the others are the same
// Something arrived that the person must see: the screen lights and stays on for the screen time.
void pk_ui_wake(uint32_t now_ms);
void pk_ui_draw(pk_fb_t *fb, uint32_t now_ms);

// For tests and previews: open a screen by name ("home", "apps", "settings", "stopwatch"...).
bool pk_ui_open(const char *name, uint32_t now_ms);
// The screen shown now, by the same names ("settings", "find", "wifi-network"...), and whether it is lit.
const char *pk_ui_screen_name(void);
pk_screen_t pk_ui_screen_state(void);
// The middle of a key of the keyboard on the screen: a character, or "shift", "erase", "left" (the other characters),
// "space", "ok".
bool pk_ui_key_spot(const char *key, int *x, int *y);
int pk_ui_timer_minutes(void);  // the minutes the Timer is set to
