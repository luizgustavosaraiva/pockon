// Pockon's screens. Layout numbers come from design/build.py (square) and design/round.py (round): change them there
// first, then here. They are written for the reference screen (240 x 240 at 8.66 px/mm) and pass through P() and D()
// (pockon/layout.h), so one code draws every board at its own resolution; ALT() picks between the two shapes.
#include "pockon/ui.h"

#include <math.h>
#include <stdio.h>
#include <string.h>
#include <time.h>

#include "pockon/drain.h"
#include "pockon/notices.h"
#include "pockon/plugins.h"
#include "pockon/port.h"

static pk_panel_t L;  // the board's screen
#define W L.w
#define H L.h
#define P(n) pk_px(&L, n)
#define D(n) pk_dot(&L, n)
#define FONT(style) L.fonts->f##style
#define ALT(square, round_) (L.round ? (round_) : (square))
#define ICON 9  // a system icon's side, in dots

#define MARGIN P(12)
#define GAP P(12)
#define ROW_H P(62)
#define ROW_STEP ALT(P(66), P(68))
#define LIST_Y ALT(P(40), P(74))
#define TOUCH_SLOP P(12)  // px a finger may move and still tap
#define SWIPE_MIN P(40)
#define TOUCH P(61)  // the smallest target, 7 mm
#define PAGES 2           // Home and the apps

#define C(name) pk_palette[PK_##name]
#define T(id) pk_t(TX_##id)  // a text in the gadget's language (pockon/text.h)

// ---------------------------------------------------------------- state

typedef enum {
  S_PAGER, S_SETTINGS, S_WIFI, S_BRIGHT, S_VOLUME, S_ABOUT, S_POWER, S_STOPWATCH, S_TIMER, S_POMODORO, S_NOTICES,
  S_INFO, S_WIFI_NET, S_WIFI_ADD, S_CLOUD, S_FIND, S_UPDATE, S_SCREEN_TIME, S_AUTO_OFF, S_MESSAGE,
  S_QUICK, S_LOCK, S_LANGUAGE, S_APP_STYLE, S_TALK,
  S_PLUGINS, S_PLUGIN, S_PLUGIN_REMOVE, S_PLUGIN_ASK, S_PLUGIN_CAN, S_PLUGIN_APP, S_MEMORY, S_WORK,
  S_NETS, S_NET_NAME, S_NET_PASS, S_JOIN, S_REC, S_REC_STOP,
  S_DAY, S_AGENDA, S_ROUTINE, S_LISTS, S_LIST, S_MEMOS, S_MEMO, S_NO_NET, S_NO_PANEL, S_SAID, S_SAID_ONE,
  S_PANELS, S_PANEL, S_PANEL_NEW, S_PANEL_KEYS,
} screen_t;

typedef enum { A_NONE, A_OPEN, A_BACK, A_TOGGLE, A_STEP, A_CONFIRM, A_LAP, A_SKIP, A_RESET, A_CARD, A_SOUNDS, A_FORGET, A_CONNECT, A_NET, A_UPDATE, A_SAVER, A_MSG, A_WIFI, A_QUIET, A_LANGUAGE, A_APP_STYLE,
               A_PLUGIN, A_PLUGIN_TURN, A_PLUGIN_APP, A_PLUGIN_DO, A_PLUGIN_HOME, A_PLUGIN_CAN, A_PLUGIN_SET, A_PLUGIN_ANSWER,
               A_WORK_STOP, A_WORK_NEXT, A_READ, A_HEARD, A_LOOK, A_EYE,
               A_REC, A_REC_STOP, A_REC_OK, A_REC_AGAIN, A_REC_KEEP, A_REC_LISTEN, A_MINUTES, A_NOTE, A_LATER, A_NOTE_OPEN,
               A_PLAN, A_LIST, A_ITEM, A_MEMO, A_DAY, A_WATCH, A_MEMO_LISTEN, A_AGAIN, A_LINK, A_START, A_WHOLE, A_FILE, A_SAID, A_SAID_LISTEN, A_PICK, A_SPEAK, A_ANSWER, A_PANEL, A_PANEL_USE, A_PANEL_FORGET } action_t;

typedef struct { int x, y, w, h; action_t act; int arg; bool bright; } target_t;  // bright: drawn in yellow or red

typedef enum { INFO_ALARM } info_t;

static const pk_ui_host_t *host;
// What the host says now. It is over a kilobyte: one copy for whoever asks, not one on the stack of each, and in the
// slow memory where the board has it (the host's build defines PK_SLOW_RAM). The next call fills it again.
#ifndef PK_SLOW_RAM
#define PK_SLOW_RAM
#endif
static const pk_ui_status_t *status_now(void) {
  static PK_SLOW_RAM pk_ui_status_t st;
  st = (pk_ui_status_t){.battery = -1, .version = "", .board = ""};
  if (host && host->status) host->status(&st);
  return &st;
}

static screen_t screen = S_PAGER, stack[8];
static int stack_scroll[8];  // where each list under this screen was
// The plugin that the S_PLUGIN... screens are about, and which of its own screens S_PLUGIN_APP shows.
typedef struct { uint16_t i, screen, page; } plug_t;
static plug_t plug, stack_plug[8];
static int plugins_had;     // how many there were at the last tick
static int home_plug = -1;  // the plugin in the place of Home, loaded; -1: the core's own

// The item the buttons are on, by what it does (its place changes with the scroll). `first`: the first one of the
// screen, once it is drawn. Shown only to who uses the buttons: a touch hides it.
typedef struct { bool on; action_t act; int arg; } item_t;
static struct { bool keys, first, drawn; item_t at; } focus;
static item_t stack_item[8];  // where the buttons were on each screen under this one
static struct { bool down[2], done; uint32_t t0; int by; } key;  // `by`: the step of a level's button while held
static int depth, page;  // pager page: 0 Home, 1 the apps
static bool plugin_shows(void) { return screen == S_PLUGIN_APP || (screen == S_PAGER && !page && home_plug >= 0); }
static plug_t showing(void) { return screen == S_PLUGIN_APP ? plug : (plug_t){(uint16_t)home_plug, PK_SCREEN_HOME, 0}; }
// How the apps are shown (docs/design-system.md): the honeycomb without an end, two columns that scroll, or a list.
// Saved by these numbers.
typedef enum { APPS_ENDLESS, APPS_GRID, APPS_LIST, APP_STYLES } app_style_t;
static app_style_t app_style;
static bool endless_page(void) { return screen == S_PAGER && page && app_style == APPS_ENDLESS; }
static bool list_page(void) { return screen == S_PAGER && page && app_style != APPS_ENDLESS; }
static info_t info;
static char net_pick[33];  // the saved network a Wi-Fi row opened
static bool net_asked;     // the person tapped Conectar there: how that goes shows on its screen
static int brightness = 70, volume = 60;
static bool sounds_on = true;  // a click on every tap
static bool quiet;             // Som off in the quick access (see play)
static bool wifi_on = true;
// Linking like a TV (design/first.py). starting: the two steps of the first start; fresh: the Painel screen was open
// before the link, so it says it is done; saved_at: when the phone's answer was good, 0 while it was not.
static struct { bool starting, fresh; uint32_t saved_at; } link_;
static PK_SLOW_RAM char panel_pick[96];  // the kept dashboard on the screen, with its https://
static bool first_start;  // out of the box: S_LANGUAGE waits for the language, and nothing else opens
// Saving power (docs/power.md): the screen's time without use, turning off by itself on the battery (0 = never), and
// the battery saving of the chip and the radio. The defaults are the Charm's.
static int screen_s = 30, off_s = 0;
static bool saver = true;
static const int SCREEN_OPTS[] = {15, 30, 60, 120, 300, 0};
static const int OFF_OPTS[] = {300, 900, 1800, 3600, 0};
#define NOPTS(a) (int)(sizeof a / sizeof a[0])
static uint32_t last_use;  // the last touch, button, or news the person must see
static bool used_once;
static bool put_out;  // the person turned the screen off: dark until a button, a touch or news
static pk_screen_t lit = PK_SCREEN_ON;
static void opt_words(char *out, size_t n, int secs);

static target_t targets[24];
static int ntargets, pressed = -1;

// `edge`: the drag started at the top (1) or bottom (2) edge and may still become its gesture.
static struct { bool down, moved, scrolling, held; int edge, x0, y0, x, y, scroll0; uint32_t t0; } touch;
// Holding - or + repeats it, faster and faster: the next repeat, and how many so far (see hold_step).
static struct { uint32_t next; int count; } hold;
static int scroll, scroll_max;  // Settings list offset, px

// A drag from one screen to another: both are drawn, joined where the finger is, and on letting go the move finishes
// by itself (or goes back). The screen changes on letting go; what is left is only the picture.
typedef struct { screen_t screen; int page, scroll; plug_t plug; } view_t;
typedef enum {
  SL_QUICK,  // the quick access comes down over the screen
  SL_CLOSE,  // the quick access goes up, off the screen it was opened on
  SL_APPS,   // the apps come up over the screen
  SL_NEXT, SL_PREV,  // Home and the apps, side by side
  SL_BACK,   // the screen goes right, off the one before it
} slide_kind_t;
static struct {
  bool on, settling;
  slide_kind_t kind;
  view_t still, moving;  // SL_NEXT and SL_PREV: the page left and the page reached; both move
  int pos, peak;         // px travelled, and the most in this drag
  int from, to;          // settling: from here to there, since t0, in ms
  uint32_t t0, ms;
} slide;

static struct { pk_tx_t text; const char *icon; uint32_t until; char words[48]; int by; } toast;
// `words`: a plugin's, not in `text`; `by`: that plugin, counted from 1

static struct { bool running; uint32_t start, acc, lap_start, last_lap; int laps; } sw;
typedef enum { T_IDLE, T_RUNNING, T_PAUSED, T_DONE } tstate_t;
// `total`: how long it was started for. By voice it need not be whole minutes.
static struct { int minutes; tstate_t st; uint32_t end, left, total; uint32_t rang; } tm_ = {.minutes = 5};
typedef enum { P_FOCUS, P_BREAK, P_LONG } phase_t;
static struct { bool started, running; phase_t phase; int round; uint32_t end, left; } pomo = {.round = 1};

static uint32_t last_key;

static uint32_t tick_now;  // of the last pk_ui_tick
#define DEAF_MS 500   // a notice or a band came up under a finger that was on its way to something else
#define SEEN_MS 1500  // less than this and nobody read it
// The notice or approval on S_MESSAGE, one of the queue (docs/notices.md). `on`: the person is not done with it; `seq`:
// its number then, as its place may already be another's; `by_itself`: not opened from the list, so the next one follows.
// `since`: when it came up.
static struct { pk_queued_t *q; bool on, by_itself, whole; uint8_t step; uint32_t seq, since; } shown;  // `whole`: all of a command
enum { FILE_CARD, FILE_WHERE, FILE_LINK };  // shown.step, of a file: the card, where it can go, its address
// The one announced at the bottom of what the person is using, and when anything was last announced with a sound.
static struct { pk_queued_t *q; uint32_t seq, since, until; } band;
static struct { bool ever; uint32_t at; int rank; } rang;
static bool synced;  // with the service's, as they were at its number `heard_rev`
static uint32_t heard_rev;
static bool still(const pk_queued_t *q, uint32_t seq) { return q && q->used && q->seq == seq; }
// It came up by itself under a finger, or a button, meant for what was there before: that is no answer to it.
static bool too_soon(uint32_t now) {
  return screen == S_MESSAGE && shown.on && shown.by_itself && (int32_t)((focus.keys ? now : touch.t0) - shown.since) < DEAF_MS;
}
// The question on S_MESSAGE (docs/notices.md), and what the person has of an answer to it. shown.step: its list, their own
// words before they go, or why nothing was heard.
enum { ASK_LIST, ASK_SAID, ASK_FAILED };
static PK_SLOW_RAM pk_question_t ques;
static PK_SLOW_RAM struct { uint32_t seq; uint8_t picks, lines[PK_PICK_MAX], under[PK_PICK_MAX]; int head; char said[PK_SAID_LEN]; } mine;
static uint32_t answered_at;
static bool asks_here(void) { return screen == S_MESSAGE && shown.on && shown.q->m.question; }
static bool asks_list(void) { return asks_here() && shown.step == ASK_LIST; }
static bool must_pick(void) { return screen == S_MESSAGE && shown.on && shown.q->m.ask; }

// The talk with the Assistant (docs/voice.md): what the host said last, and what started it. `finger` or `boot`: held
// now, and letting go sends; `cancel`: the finger went far, and letting go forgets. The answer goes up with its voice
// until the person scrolls it (`hands`).
static PK_SLOW_RAM pk_talk_t tk;
static struct { bool finger, boot, cancel, hands; int goal; uint32_t since, ended; } talk;  // since: it works on the answer; ended: it was whole
// What a plugin's screen has of the core (pk_api_t). The part that scrolls: what is drawn in it goes up by `by` and shows
// from `y0` to `y1`; `goal`: where scroll_to takes it, -1 when the person has it.
static struct { bool on, shown, fixed; int by, y0, y1, goal; } part = {.goal = -1};
static struct { uint16_t i, screen; int count; } pages;
// Whose the voice is: the plugin that listens on its screens, and the one that hears or speaks now.
static struct { bool on; int i; } listens;
static struct { bool on, says; int i; } voice;
static bool hearing_answer(void) { return voice.on && voice.i < 0; }  // no plugin's: of the question on the screen
static bool talk_busy(void) { return tk.state >= PK_TALK_LISTENING && tk.state <= PK_TALK_REPLY; }

// The recorder (docs/recorder.md): what the host said last, and the newest minutes, `had` at that number of theirs.
static PK_SLOW_RAM pk_rec_t rec;
static PK_SLOW_RAM pk_minutes_t mins;
static uint32_t mins_had;
// What S_REC shows with nothing being recorded: why the last one stopped, or was not started (`not_begun`); that its
// minutes are being made (`wait`, until some come after number `after`); whether its sound stays.
static struct { pk_tx_t stopped; bool not_begun, wait, keep; uint32_t after, ended; } reco;
typedef enum { R_START, R_LIVE, R_STOPPED, R_WAIT, R_MINUTES, R_KEEP, R_FAILED } rec_view_t;
static bool recording(void) { return rec.state != PK_REC_IDLE; }
static rec_view_t rec_view(void) {
  if (recording()) return R_LIVE;
  if (reco.stopped) return R_STOPPED;
  if (reco.wait && (!mins.id[0] || mins_had == reco.after)) return R_WAIT;
  if (!mins.id[0]) return R_START;
  return !mins.ok ? R_FAILED : reco.keep ? R_KEEP : R_MINUTES;
}

static const int POMO_MIN[] = {25, 5, 15};

// The brain (docs/brain.md): the work S_WORK shows, and the app to open when the answer ends.
static int work_at;
// "Meu dia": the reminder, the list or the note on the screen, by its number; and when Tentar was tapped (S_NO_NET).
static int plan_id, list_id, memo_id;
static uint32_t again_at;
static struct { char app[24]; uint32_t at; } wish;

// ---------------------------------------------------------------- navigation

// With Som off nothing calls: no clicks, notices or approvals. What the person set to ring still does: the timer, the
// pomodoro, the volume while changing it, and finding the gadget.
static bool hushed(void) { return quiet || rec.state == PK_REC_LIVE; }  // a recording would hear them too
static void play(pk_sound_t s) {
  if (hushed() && (s == PK_SOUND_CLICK || s == PK_SOUND_NOTICE || s == PK_SOUND_ASK)) return;
  if (host && host->sound) host->sound(s);
}

// A plugin's own, in the place of one of the core's.
static void play_clip(const pk_clip_t *c) {
  if (!hushed() && c->pcm && host && host->clip) host->clip(c);
}

static void set_wifi(bool on) {
  if (wifi_on == on) return;
  wifi_on = on;
  if (host && host->save) host->save("wifi_on", on);
  if (host && host->wifi_power) host->wifi_power(on);
}

// Adding a network keeps the gadget's own network open only while its screen is on; the Painel screen asks the
// service for a pairing code, and for news often, only while it is on.
// Adding a network on the gadget itself: what was heard, and what is being typed (the keyboard is further down). The
// password stays only while its screen is open.
static PK_SLOW_RAM struct { pk_heard_t list[PK_HEARD_MAX]; int n; bool looking; } heard;
typedef enum { K_LOWER, K_UPPER, K_NUMBERS, K_SYMBOLS } kpage_t;
static PK_SLOW_RAM struct {
  char ssid[33], pass[65], url[96];
  bool wrong;  // `url` is not an address
  bool typed, open, hidden, locked;
  kpage_t page;
  uint32_t shifted;       // when shift was tapped: twice in a row locks it
  bool down;              // a finger is on the keyboard, over key `at`
  int at;
  uint32_t again;         // when a held erase takes one more
} keys;
static bool typing(void) { return screen == S_NET_NAME || screen == S_NET_PASS || screen == S_PANEL_KEYS; }
static void net_look(void) {
  heard.looking = true;
  if (host && host->wifi_look) host->wifi_look();
}

static void entering(screen_t s) {
  if (s == S_NETS) set_wifi(true), net_look();
  if (s == S_NET_NAME) keys.ssid[0] = 0, keys.typed = true, keys.open = false;
  if (s == S_NET_PASS) memset(keys.pass, 0, sizeof keys.pass), keys.hidden = false;
  if (s == S_PANEL_KEYS) keys.url[0] = 0, keys.wrong = false;
  if (s == S_NET_NAME || s == S_NET_PASS || s == S_PANEL_KEYS) keys.page = K_LOWER, keys.locked = keys.down = false;
  if (s == S_WIFI_ADD) set_wifi(true);  // it needs the radio
  if (s == S_WIFI_ADD && host && host->wifi_setup) host->wifi_setup(true);
  if (s == S_CLOUD && host && host->cloud_pairing) host->cloud_pairing(true);
  if ((s == S_TALK || s == S_PLUGIN_APP) && host && host->retry) host->retry();
  if (s == S_UPDATE && host && host->cloud_attentive) host->cloud_attentive(true);
  if (s == S_PLUGIN_APP) {
    pk_plugin_info_t p;
    part.goal = -1;
    if (pk_plugins_get(plug.i, &p)) pk_queue_opened(p.id);
  }
  if (s == S_PLUGIN_APP) pk_plugins_send(plug.i, (pk_event_t){.kind = PK_EV_OPEN, .screen = plug.screen});
}

static void voice_stop(void);
static void leaving(screen_t s) {
  if (s == S_MESSAGE && hearing_answer()) voice_stop();
  if (s == S_NET_PASS) memset(keys.pass, 0, sizeof keys.pass);
  keys.down = false;
  if (s == S_WIFI_ADD) link_.saved_at = 0;
  if (s == S_WIFI_ADD || s == S_CLOUD) link_.starting = false;
  if (s == S_CLOUD) link_.fresh = false;
  if (s == S_WIFI_ADD && host && host->wifi_setup) host->wifi_setup(false);
  if (s == S_CLOUD && host && host->cloud_pairing) host->cloud_pairing(false);
  if (s == S_REC) reco.stopped = TX_NONE, reco.wait = reco.keep = false;
  if (s == S_UPDATE && host && host->cloud_attentive) host->cloud_attentive(false);
  if (s == S_PLUGIN_APP) part.goal = -1, voice_stop(), pk_plugins_send(plug.i, (pk_event_t){.kind = PK_EV_CLOSE, .screen = plug.screen});  // what it says from there on is of the next screen
  if (s == S_TALK) {
    if (host && host->talk_stop) host->talk_stop();
    talk = (typeof(talk)){0};
  }
}

// Adding a network ends when the radio goes off or the screen does: left open under another screen it would keep the
// gadget's own network up and the gadget off everyone else's. Under them waits the list it came from instead.
static void end_adding(void) {
  for (int i = 0; i < depth; i++)
    if (stack[i] == S_WIFI_ADD) {
      screen_t from = i ? stack[i - 1] : S_PAGER;
      leaving(S_WIFI_ADD), stack[i] = from == S_CLOUD || from == S_PANELS || from == S_PANEL_NEW ? S_CLOUD : S_WIFI;
    }
}

static void hold_save(void);
static int slop(void);

// A plugin's code comes into the memory when it is opened. One that does not load shows its own page, with the reason.
static screen_t opened(screen_t s, plug_t p) { return s == S_PLUGIN_APP && !pk_plugins_open(p.i) ? S_PLUGIN : s; }

static void go_plug(screen_t s, plug_t p) {
  s = opened(s, p);
  hold_save();
  slide.on = false;
  if (depth < (int)(sizeof stack / sizeof stack[0])) stack_scroll[depth] = scroll, stack_item[depth] = focus.at, stack_plug[depth] = plug, stack[depth++] = screen;
  focus.at.on = false, focus.first = focus.keys && s != S_MESSAGE, focus.drawn = false;
  screen = s, plug = p, scroll = 0, pressed = -1;
  entering(s);
}
static void go(screen_t s) { go_plug(s, plug); }

// Leaves every screen, the ones underneath too.
static void leave_all(void) {
  for (leaving(screen); depth; depth--) plug = stack_plug[depth - 1], leaving(stack[depth - 1]);
}

static int plugin_of(const pk_queued_t *q) { return q->local && q->plugin[0] ? pk_plugins_find(q->plugin) : -1; }
// What the person picked, -1: seen. The service hears of its own, and a plugin of what was picked in one of its.
static void note_done(pk_queued_t *q, int option) {
  if (!q->local) {
    if (host && host->message_done) host->message_done(q->m.id, option);
  } else if (option >= 0) {
    char id[sizeof q->m.id];
    memcpy(id, q->m.id, sizeof id);
    pk_plugins_noticed(plugin_of(q), id, option + 1);
  }
  pk_queue_drop(q);
}
static void message_done(int option) {
  if (shown.on && still(shown.q, shown.seq)) note_done(shown.q, option);
  shown.on = false;
}
// One that may wait in the list: it is not of the kind that a look is enough for.
static bool keeps(const pk_queued_t *q) { return q->count > 1 || (q->m.noptions && !q->m.ask) || (pk_queue_waits(q) && !q->m.ask); }
static void message_later(void) {
  if (shown.on && still(shown.q, shown.seq)) shown.q->later = true, pk_queue_changed();
  shown.on = false;
}

// Leaving a notice marks it seen, or leaves it for later; an approval stays until the person picks an option (or it ends
// elsewhere).
static bool message_holds(void) {
  if (screen != S_MESSAGE || !shown.on) return false;
  if (shown.q->m.question) return message_later(), false;  // it waits in the list, for as long as the agent waits
  if (shown.q->m.ask) return true;
  if (keeps(shown.q) || (shown.by_itself && tick_now - shown.since < SEEN_MS)) message_later();  // it had just come up: nobody read it
  else message_done(-1);
  return false;
}

// Leaving the minutes: seen, but for the sound, which the person is asked about first.
static void minutes_done(pk_minutes_do_t what) {
  if (host && host->minutes_done) host->minutes_done(mins.id, what);
  mins.id[0] = 0;
}
static bool minutes_ask(void) { return screen == S_REC && rec_view() == R_MINUTES && mins.ask; }
static bool minutes_hold(void) {
  if (minutes_ask()) return reco.keep = true, scroll = 0, true;
  if (screen == S_REC && (rec_view() == R_MINUTES || rec_view() == R_KEEP || rec_view() == R_FAILED)) minutes_done(PK_MINUTES_SEEN);
  return false;
}

static void file_step(int step) { shown.step = (uint8_t)step, scroll = 0, focus.at.on = false, focus.first = focus.keys, pressed = -1; }

static void back(void) {
  hold_save();
  pressed = -1, slide.on = false;
  if (hearing_answer()) return voice_stop();
  if (screen == S_MESSAGE && shown.on && shown.step) return file_step(FILE_CARD);
  if (message_holds() || minutes_hold()) return;
  focus.first = false;
  if (depth) {
    leaving(screen);
    screen = stack[--depth], scroll = stack_scroll[depth], focus.at = stack_item[depth], plug = stack_plug[depth];
  }
  else if (screen != S_PAGER) leaving(screen), screen = S_PAGER;
  else if (page) page = 0, scroll = 0;
}

// To Home (page 0) or the apps (1), closing every screen on the way.
static void to_page(int p) {
  hold_save();
  slide.on = false;
  if (message_holds()) return;
  leave_all();
  screen = S_PAGER, page = p, scroll = 0, pressed = -1;
  focus.at.on = false, focus.first = false;
}

static void home(void) { to_page(0); }

static bool under(screen_t s) {
  for (int i = 0; i < depth; i++) if (stack[i] == s) return true;
  return false;
}
// A new dashboard's address is being given, on the phone or here.
static bool for_panel(void) {
  screen_t from = depth ? stack[depth - 1] : S_PAGER;
  return from == S_CLOUD || from == S_PANELS || from == S_PANEL_NEW;
}

// The phone has given the network, the address, or both: on to the dashboard's screen, which may be one under this.
static void link_next(void) {
  if (for_panel()) {
    screen_t to = under(S_CLOUD) ? S_CLOUD : under(S_PANELS) ? S_PANELS : S_PANEL_NEW;
    while (stack[depth - 1] != to) plug = stack_plug[--depth], leaving(stack[depth]);
    back();
    if (to != S_CLOUD) go(S_CLOUD);
    return;
  }
  bool starting = link_.starting;
  home(), link_.starting = starting;
  go(S_CLOUD);
}

static void show_toast(pk_tx_t text, const char *icon, uint32_t now) {
  toast.words[0] = 0, toast.by = 0, toast.text = text, toast.icon = icon, toast.until = now + 2500;
}

// ---------------------------------------------------------------- time keeping of the apps

static uint32_t sw_ms(uint32_t now) { return sw.acc + (sw.running ? now - sw.start : 0); }

static uint32_t timer_left(uint32_t now) {
  if (tm_.st == T_RUNNING) return tm_.end > now ? tm_.end - now : 0;
  if (tm_.st == T_PAUSED) return tm_.left;
  return (uint32_t)tm_.minutes * 60000;
}

static uint32_t pomo_left(uint32_t now) {
  if (pomo.running) return pomo.end > now ? pomo.end - now : 0;
  if (pomo.started) return pomo.left;
  return (uint32_t)POMO_MIN[pomo.phase] * 60000;
}

static void pomo_next(uint32_t now) {
  if (pomo.phase == P_FOCUS) pomo.phase = pomo.round >= 4 ? P_LONG : P_BREAK;
  else {
    pomo.round = pomo.phase == P_LONG ? 1 : pomo.round + 1;
    pomo.phase = P_FOCUS;
  }
  pomo.left = (uint32_t)POMO_MIN[pomo.phase] * 60000;
  if (pomo.running) pomo.end = now + pomo.left;
}

// The clocks' button: starts, stops for a while, goes on.
static void sw_toggle(uint32_t now) {
  if (sw.running) sw.acc += now - sw.start, sw.running = false;
  else sw.start = now, sw.running = true;
}
static void timer_start(uint32_t ms, uint32_t now) { tm_.total = ms, tm_.end = now + ms, tm_.st = T_RUNNING; }
static void timer_toggle(uint32_t now) {
  if (tm_.st == T_IDLE) timer_start((uint32_t)tm_.minutes * 60000, now);
  else if (tm_.st == T_RUNNING) tm_.left = tm_.end - now, tm_.st = T_PAUSED;
  else if (tm_.st == T_PAUSED) tm_.end = now + tm_.left, tm_.st = T_RUNNING;
}
static void pomo_toggle(uint32_t now) {
  if (pomo.running) pomo.left = pomo.end > now ? pomo.end - now : 0, pomo.running = false;
  else {
    if (!pomo.started) pomo.started = true, pomo.left = (uint32_t)POMO_MIN[pomo.phase] * 60000;
    pomo.end = now + pomo.left, pomo.running = true;
  }
}
static void pomo_over(void) {
  memset(&pomo, 0, sizeof pomo);
  pomo.phase = P_FOCUS, pomo.round = 1;
}

static void run_clocks(uint32_t now) {
  if (tm_.st == T_RUNNING && now >= tm_.end) {
    tm_.st = T_DONE, tm_.rang = 0;
    pk_ui_wake(now);
    home();
    go(S_TIMER);  // the alert takes the screen, from anywhere
  }
  if (tm_.st == T_DONE && (tm_.rang == 0 || now - tm_.rang >= 3000)) {
    tm_.rang = now;
    play(PK_SOUND_ALARM);
  }
  if (pomo.running && now >= pomo.end) {
    pomo_next(now);
    pk_ui_wake(now);
    play(PK_SOUND_DONE);
    show_toast(pomo.phase == P_FOCUS ? TX_TOAST_FOCUS : TX_TOAST_BREAK, "timer", now);
  }
}

// ---------------------------------------------------------------- components

static void target(int x, int y, int w, int h, action_t act, int arg) {
  if (ntargets < (int)(sizeof targets / sizeof targets[0])) targets[ntargets++] = (target_t){x, y, w, h, act, arg, false};
}

static void bright(void) { if (ntargets) targets[ntargets - 1].bright = true; }  // the last target

static bool is_pressed(int x, int y) {
  return pressed >= 0 && targets[pressed].x == x && targets[pressed].y == y;
}

static void fmt_mmss(char *out, size_t n, uint32_t ms, bool round_up) {
  uint32_t s = (ms + (round_up ? 999 : 0)) / 1000;
  snprintf(out, n, "%02u:%02u", (unsigned)(s / 60 % 100), (unsigned)(s % 60));
}

// Pixel art centered across.
static void art_mid(pk_fb_t *fb, const pk_art_t *art, int y, int dot, uint16_t color) {
  if (art) pk_art(fb, art, W / 2 - art->w * dot / 2, y, dot, color);
}

static const char *battery_icon(const pk_ui_status_t *st) {
  return st->charging ? "battery-charging" : st->battery < 0 ? NULL : st->battery <= 15 ? "battery-low"
         : st->battery <= 60 ? "battery-half" : "battery-full";
}

static const char *wifi_icon(const pk_ui_status_t *st) {
  return st->wifi == PK_WIFI_CONNECTED ? "wifi" : st->wifi == PK_WIFI_CONNECTING ? "wifi-searching" : "wifi-off";
}

// Connected to a network that does not reach the internet: the icon whole, in orange.
static bool no_net(const pk_ui_status_t *st) { return st->wifi == PK_WIFI_CONNECTED && st->cloud.no_internet; }
static uint16_t wifi_color(const pk_ui_status_t *st) { return no_net(st) ? C(ORANGE) : C(PAPER); }

// A newer version is out: the update icon, in yellow, until it is installed (Ajustes › Atualizar).
// Not for a version that already failed to start here: Ajustes › Atualizar says so and offers to try again.
static bool update_news(const pk_ui_status_t *st) {
  bool tried = !strcmp(st->cloud.rolled_back, st->cloud.update_version);
  return (st->cloud.update == PK_UPDATE_AVAILABLE && !tried) || st->cloud.update == PK_UPDATE_DOWNLOADING;
}

static void status_bar(pk_fb_t *fb, const pk_ui_status_t *st) {
  const char *bat = battery_icon(st);
  int side = ICON * D(2);
  if (L.round) {  // the circle has no corners: the icons alone, centered (the clock below has the time)
    int n = 1 + (bat != NULL) + update_news(st), x = W / 2 - (n * side + (n - 1) * P(10)) / 2, y = P(34);
    if (update_news(st)) pk_art(fb, pk_icon("update"), x, y, D(2), C(YELLOW)), x += side + P(10);
    pk_art(fb, pk_icon(wifi_icon(st)), x, y, D(2), wifi_color(st)), x += side + P(10);
    if (bat) pk_art(fb, pk_icon(bat), x, y, D(2), C(PAPER));
    return;
  }
  char t[8];
  if (st->time_ok) snprintf(t, sizeof t, "%02d:%02d", st->hour, st->min);
  else snprintf(t, sizeof t, "--:--");
  pk_ptext(fb, t, MARGIN, P(6), D(2), C(PAPER), PK_LEFT);
  int x = W - MARGIN - side;
  if (bat) pk_art(fb, pk_icon(bat), x, P(3), D(2), C(PAPER)), x -= side + P(4);
  pk_art(fb, pk_icon(wifi_icon(st)), x, P(3), D(2), wifi_color(st));
  if (update_news(st)) pk_art(fb, pk_icon("update"), x - side - P(4), P(3), D(2), C(YELLOW));
}

// Square: back on the left, the title in the middle, an action on the right. Round: back at the top, in the middle,
// and the title under it. Drawn after a list, it covers the rows that went under it.
static void title_bar(pk_fb_t *fb, const char *title, bool with_back, const char *right) {
  if (L.round) {
    pk_rect(fb, 0, 0, W, P(70), C(BLACK));
    if (with_back) {
      // centered by its ink, not by its grid
      const pk_art_t *a = pk_icon("back");
      int c0 = a->w, c1 = 0;
      for (int i = 0; i < a->h; i++)
        for (int c = 0; c < a->w; c++)
          if (a->rows[i][c] != '.') c0 = c < c0 ? c : c0, c1 = c > c1 ? c : c1;
      pk_art(fb, a, W / 2 - (c0 + c1 + 1) * D(2) / 2, P(20), D(2), C(PAPER));
      target(W / 2 - P(60), 0, P(120), P(68), A_BACK, 0);
    }
    pk_ptext(fb, title, W / 2, P(50), D(2), C(PAPER), PK_CENTER);
    return;
  }
  int side = ICON * D(3);
  pk_rect(fb, 0, 0, W, LIST_Y, C(BLACK));
  if (with_back) {
    pk_art(fb, pk_icon("back"), P(6), P(7), D(3), C(PAPER));
    target(0, 0, TOUCH, LIST_Y, A_BACK, 0);
  }
  pk_ptext(fb, title, W / 2, P(13), D(2), C(PAPER), PK_CENTER);
  if (right) {
    pk_art(fb, pk_icon(right), W - P(6) - side, P(7), D(3), C(PAPER));
    target(W - TOUCH, 0, TOUCH, LIST_Y, A_BACK, 0);
  }
}

typedef enum { B_PRIMARY, B_SECONDARY, B_DANGER, B_DISABLED } bkind_t;

static void button(pk_fb_t *fb, int x, int y, int w, const char *label, bkind_t kind, const char *icon,
                   action_t act, int arg) {
  int h = TOUCH, side = ICON * D(3);
  uint16_t bg = kind == B_PRIMARY ? C(YELLOW) : kind == B_DANGER ? C(RED) : C(GRAPHITE);
  uint16_t fg = kind == B_PRIMARY ? C(LEAD) : kind == B_DISABLED ? C(DIM) : C(PAPER);
  if (is_pressed(x, y) && kind != B_DISABLED) bg = kind == B_SECONDARY ? C(RAISED) : C(SILVER);
  pk_notched(fb, x, y, w, h, bg, 6);
  if (icon && !label) pk_art(fb, pk_icon(icon), x + (w - side) / 2, y + (h - side) / 2, D(3), fg);
  else pk_text(fb, label, x + w / 2, y + h / 2 + P(7), kind == B_DANGER ? FONT(19_650) : FONT(18_650), fg, PK_CENTER);
  target(x, y, w, h, kind == B_DISABLED ? A_NONE : act, arg);  // disabled, it still takes its taps: not its neighbor
  if (kind == B_PRIMARY || kind == B_DANGER) bright();
}

// Where the buttons at the bottom go: the whole width on a square screen, the chord on a round one (`inset`: further
// in, clear of a ring).
#define BUTTONS_Y ALT(P(167), P(256))
typedef struct { const char *label; bkind_t kind; action_t act; int arg; } btn_t;

static int half_width(int inset) {
  int x, w;
  pk_span(&L, BUTTONS_Y, BUTTONS_Y + TOUCH, ALT(0, inset), &x, &w);
  return (w - GAP) / 2;
}

static void pair_in(pk_fb_t *fb, btn_t left, btn_t right, int inset) {
  int x, w, bw = half_width(inset);
  pk_span(&L, BUTTONS_Y, BUTTONS_Y + TOUCH, ALT(0, inset), &x, &w);
  button(fb, x, BUTTONS_Y, bw, left.label, left.kind, NULL, left.act, left.arg);
  button(fb, x + w - bw, BUTTONS_Y, bw, right.label, right.kind, NULL, right.act, right.arg);
}

static void pair(pk_fb_t *fb, btn_t left, btn_t right) { pair_in(fb, left, right, P(4)); }

static int one_width(void) { return ALT(W - 2 * MARGIN, P(190)); }
// Something running: end it on the left, skip on the right, and what is done most in the middle.
static void trio_in(pk_fb_t *fb, btn_t left, const char *left_icon, btn_t mid, btn_t right, const char *right_icon,
                    int inset) {
  int x, w, y = BUTTONS_Y, gap = P(6);
  pk_span(&L, y, y + TOUCH, ALT(0, inset), &x, &w);
  button(fb, x, y, TOUCH, NULL, left.kind, left_icon, left.act, left.arg);
  button(fb, x + TOUCH + gap, y, w - 2 * (TOUCH + gap), mid.label, mid.kind, NULL, mid.act, mid.arg);
  button(fb, x + w - TOUCH, y, TOUCH, NULL, right.kind, right_icon, right.act, right.arg);
}
static void one(pk_fb_t *fb, const char *label, bkind_t kind, action_t act, int arg) {
  button(fb, W / 2 - one_width() / 2, BUTTONS_Y, one_width(), label, kind, NULL, act, arg);
}

// The text cut to `width`, ending in "…" when it does not fit whole.
static const char *fit(char *out, size_t n, const char *s, const pk_font_t *f, int width) {
  if (!s[pk_text_fits(s, f, width)]) return s;
  size_t len = pk_text_fits(s, f, width - pk_text_width("…", f) + 1);  // a pixel more, for the rounding: seen below
  if (len + 4 > n) len = n - 4;
  for (;; len--) {
    while (len > 0 && ((unsigned char)s[len] & 0xC0) == 0x80) len--;  // a whole UTF-8 character
    if (!len) return "…";
    memcpy(out, s, len);
    memcpy(out + len, "…", 4);
    if (pk_text_width(out, f) <= width) return out;
  }
}

// The start of a text, whole characters only.
static void start_of(char *out, size_t n, const char *s) {
  size_t len = strnlen(s, n);
  if (len == n)
    for (len--; len > 0 && ((unsigned char)s[len] & 0xC0) == 0x80;) len--;
  memcpy(out, s, len), out[len] = 0;
}

static void toggle(pk_fb_t *fb, int x, int y, bool on) {
  pk_notched(fb, x, y, P(44), P(24), on ? C(YELLOW) : C(RAISED), 3);
  pk_rect(fb, x + P(on ? 24 : 4), y + P(4), P(16), P(16), on ? C(LEAD) : C(DIM));
}

// Where a row of a list goes at the height y. On a round screen it is as wide as the circle there; one leaving at the
// top or the bottom keeps a width that still reads, until its middle no longer has it: then false, it is not shown.
static bool row_fits(int y, int h, int *x, int *w) {
  pk_span(&L, y, y + h, ALT(0, P(8)), x, w);
  if (!L.round || *w >= P(130)) return true;
  pk_span(&L, y + h / 2, y + h / 2 + P(12), 0, x, w);
  if (*w < P(130)) return false;
  *w = P(130), *x = W / 2 - *w / 2;
  return true;
}
static bool row_place(int y, int *x, int *w) { return row_fits(y, ROW_H, x, w); }

// A row's plate and icon; returns where its words start.
static int row_plate(pk_fb_t *fb, int x, int y, int w, const char *icon, uint16_t icon_color) {
  pk_notched(fb, x, y, w, ROW_H, is_pressed(x, y) ? C(RAISED) : C(GRAPHITE), 6);
  if (!icon) return x + P(12);
  pk_art(fb, pk_icon(icon), x + P(12), y + (ROW_H - ICON * D(3)) / 2, D(3), icon_color);
  return x + P(24) + ICON * D(3);
}

#define ROW_BASE(y) ((y) + ROW_H / 2 + P(6))  // the baseline of a row's words

static void row_at(pk_fb_t *fb, int x0, int y, int w, const char *label, uint16_t label_color, const char *icon,
                   uint16_t icon_color, const char *value, uint16_t value_color, bool chevron, action_t act, int arg) {
  int x = row_plate(fb, x0, y, w, icon, icon_color), right = x0 + w - P(12), side = ICON * D(2);
  if (w < P(190)) chevron = false;  // a short row keeps the room for its name
  if (chevron && value) {  // the chevron gives its room to a value that is whole only without it
    int left = right - x - pk_text_width(label, FONT(17_600)) - P(12) - pk_text_width(value, FONT(15_500));
    if (left >= 0 && left + P(6) < side + P(6)) chevron = false;
  }
  if (chevron) pk_art(fb, pk_icon("next"), right - side, y + (ROW_H - side) / 2, D(2), C(DIM)), right -= side + P(6);
  // The label keeps its words; the value takes what is left, cut with "…" when it is longer.
  char lb[64], vb[64];
  const char *l = fit(lb, sizeof lb, label, FONT(17_600), right - x);
  int lw = pk_text_width(l, FONT(17_600));
  pk_text(fb, l, x, ROW_BASE(y), FONT(17_600), label_color, PK_LEFT);
  int room = right - x - lw - P(12);
  if (value && pk_text_width(value, FONT(15_500)) > room) room += P(6);  // closer to the label rather than cut
  if (value && room > P(16))
    pk_text(fb, fit(vb, sizeof vb, value, FONT(15_500), room), right, ROW_BASE(y), FONT(15_500), value_color, PK_RIGHT);
  if (act) target(x0, y, w, ROW_H, act, arg);
}

static void row_in(pk_fb_t *fb, int y, const char *label, uint16_t label_color, const char *icon, uint16_t icon_color,
                   const char *value, uint16_t value_color, bool chevron, action_t act, int arg) {
  int x0, w;
  if (row_place(y, &x0, &w))
    row_at(fb, x0, y, w, label, label_color, icon, icon_color, value, value_color, chevron, act, arg);
}

static void row(pk_fb_t *fb, int y, const char *label, const char *icon, const char *value, uint16_t value_color,
                bool chevron, action_t act, int arg) {
  row_in(fb, y, label, C(PAPER), icon, C(PAPER), value, value_color, chevron, act, arg);
}

// The row of plugin `i`, with its own icon when that is a picture.
static void row_of_plugin(pk_fb_t *fb, int y, int i, const char *name, const char *value, uint16_t value_color, action_t act) {
  int x, w, side = ICON * D(3);
  row(fb, y, name, "plugin", value, value_color, true, act, i);
  if (!row_place(y, &x, &w)) return;
  const uint16_t *picture = pk_plugins_picture(i, side, is_pressed(x, y) ? C(RAISED) : C(GRAPHITE));
  if (picture) pk_image(fb, x + P(12), y + (ROW_H - side) / 2, side, side, picture);
}

static void row_toggle(pk_fb_t *fb, int y, const char *label, const char *icon, bool on, action_t act) {
  int x0, w;
  if (!row_place(y, &x0, &w)) return;
  int x = row_plate(fb, x0, y, w, icon, C(PAPER)), knob = x0 + w - P(12) - P(44);
  char lb[64];  // the label stops before the toggle
  pk_text(fb, fit(lb, sizeof lb, label, FONT(17_600), knob - P(12) - x), x, ROW_BASE(y), FONT(17_600), C(PAPER),
          PK_LEFT);
  toggle(fb, knob, y + (ROW_H - P(24)) / 2, on);
  target(x0, y, w, ROW_H, act, 0);
}

static void segments(pk_fb_t *fb, int x, int y, int w, int count, int filled, uint16_t color, int h, int gap) {
  for (int i = 0; i < count; i++) {
    int sx = x + (i * (w + gap)) / count, ex = x + ((i + 1) * (w + gap)) / count - gap;
    pk_rect(fb, sx, y, ex - sx, h, i < filled ? color : C(RAISED));
  }
}

// A level on a round screen: `n` square blocks along the edge, `edge` px from it, from the angle `start` (degrees, 0
// at the right, clockwise) over `sweep`; the ones from `on0` to `on1` lit. The blocks stay upright, as pixel art.
static void ring(pk_fb_t *fb, int n, int on0, int on1, uint16_t color, float start, float sweep, int block, int edge) {
  float r = (W < H ? W : H) / 2 - edge - block / 2.0f, step = sweep / (sweep < 360 ? n - 1 : n);
  for (int i = 0; i < n; i++) {
    float a = (start + step * i) * 0.017453293f;
    int x = (int)lroundf(W / 2 + r * cosf(a) - block / 2.0f), y = (int)lroundf(H / 2 + r * sinf(a) - block / 2.0f);
    pk_rect(fb, x, y, block, block, i >= on0 && i < on1 ? color : C(RAISED));
  }
}

#define RING_BLOCKS 40    // over 270 degrees, open at the bottom
#define RING_START 135
#define RING_SWEEP 270

// How far something is, `on` parts of `of`: a bar at `y` with that many segments, or the ring.
static void progress(pk_fb_t *fb, int y, int on, int of, uint16_t color, int gap) {
  if (L.round)
    ring(fb, RING_BLOCKS, 0, (on * RING_BLOCKS + of / 2) / of, color, RING_START, RING_SWEEP, 3 * D(3), P(6));
  else segments(fb, MARGIN, y, W - 2 * MARGIN, of, on, color, P(12), gap);
}

// One of `n` choices, the chosen and the ones before it lit: a segment each, or an arc each.
static void choices(pk_fb_t *fb, int y, int index, int n) {
  if (!L.round) {
    segments(fb, MARGIN, y, W - 2 * MARGIN, n, index + 1, C(YELLOW), P(12), P(3));
    return;
  }
  const float gap = 14;  // degrees between arcs, clearly more than between blocks
  float sweep = (RING_SWEEP - (n - 1) * gap) / n;
  int per = RING_BLOCKS / n - 1;
  for (int i = 0; i < n; i++)
    ring(fb, per, 0, i <= index ? per : 0, C(YELLOW), RING_START + i * (sweep + gap), sweep, 3 * D(3), P(6));
}

static void page_dots(pk_fb_t *fb, int n, int active, int y) {
  int d = P(6), x = W / 2 - (n * d + (n - 1) * d) / 2;
  for (int i = 0; i < n; i++) pk_rect(fb, x + i * 2 * d, y, d, d, i == active ? C(PAPER) : C(RAISED));
}

static void big_time(pk_fb_t *fb, const char *text, int y, int dot, uint16_t color, const char *small) {
  int w = pk_ptext_width(text, dot) + (small ? pk_ptext_width(small, dot / 2) + dot : 0);
  int x = (W - w) / 2;
  x += pk_ptext(fb, text, x, y, dot, color, PK_LEFT) + dot;
  if (small) pk_ptext(fb, small, x, y + 4 * dot, dot / 2, C(SILVER), PK_LEFT);
}

// How many bytes of s go on one line `width` wide: whole words; a word longer than the line breaks after its last hyphen
// that fits, else between characters.
static int line_len(const char *s, int width, const pk_font_t *f) {
  const int fits = (int)pk_text_fits(s, f, width), room = 95;  // a line's buffer
  int fitlen = 0;
  for (int n = 0;;) {
    while (s[n] == ' ') n++;
    while (s[n] && s[n] != ' ' && s[n] != '\n') n++;
    if (n > room || n > fits) break;
    fitlen = n;
    if (!s[n] || s[n] == '\n') break;
  }
  if (fitlen) return fitlen;
  int n = 0;
  for (;;) {
    int next = n + 1;
    while (s[next] && ((unsigned char)s[next] & 0xC0) == 0x80) next++;
    if (!s[n] || s[n] == ' ' || next > room || (n && next > fits)) break;
    n = next;
  }
  for (int h = n - 1; h > 0; h--)  // better after a hyphen, when one fits: ESP32-S3-Touch- / AMOLED-1.75C
    if (s[h] == '-') return h + 1;
  return n ? n : 1;
}

// Inter text wrapped to a width, from the baseline y, `step` px between lines. Returns the lines drawn.
static int wrap_in(pk_fb_t *fb, const char *s, int x, int y, int width, const pk_font_t *f, uint16_t color, int step,
                   pk_anchor_t anchor, int top, int bottom);

static int wrapped(pk_fb_t *fb, const char *s, int x, int y, int width, const pk_font_t *f, uint16_t color, int step,
                   pk_anchor_t anchor) {
  return wrap_in(fb, s, x, y, width, f, color, step, anchor, -32768, 32767);
}

// The same, drawing only the lines whole between `top` and `bottom` (a scrolling area); NULL fb only counts.
static int wrap_in(pk_fb_t *fb, const char *s, int x, int y, int width, const pk_font_t *f, uint16_t color, int step,
                   pk_anchor_t anchor, int top, int bottom) {
  char line[96];
  int lines = 0;
  while (*s) {
    int fitlen = line_len(s, width, f);
    memcpy(line, s, fitlen), line[fitlen] = 0;
    int base = y + lines * step;
    if (fb && base - step + P(4) >= top && base + P(5) <= bottom && pk_shows(fb, base - 2 * f->size, 3 * f->size))
      pk_text(fb, line, anchor == PK_CENTER ? x + width / 2 : x, base, f, color, anchor);
    lines++;
    s += fitlen;
    while (*s == ' ' || *s == '\n') s++;
  }
  return lines;
}

// Where each line of a long text starts, worked out once for a text and not for every strip of every frame.
#define LINES_MAX 96
typedef struct { uint32_t key; int w, n; uint16_t from[LINES_MAX], len[LINES_MAX]; } lines_t;
static bool lay(lines_t *l, uint32_t key, const char *text, int w, const pk_font_t *f) {
  if (l->n && l->key == key && l->w == w) return false;
  l->key = key, l->w = w, l->n = 0;
  for (const char *s = text; *s && l->n < LINES_MAX; l->n++) {
    l->from[l->n] = s - text, l->len[l->n] = line_len(s, w, f);
    for (s += l->len[l->n]; *s == ' ' || *s == '\n'; s++) {}
  }
  return true;
}
static void line_of(pk_fb_t *fb, const lines_t *l, int i, const char *text, int x, int y, const pk_font_t *f, uint16_t color, pk_anchor_t at) {
  char line[96];
  if (!pk_shows(fb, y - 2 * f->size, 3 * f->size)) return;
  snprintf(line, sizeof line, "%.*s", l->len[i], text + l->from[i]);
  pk_text(fb, line, at == PK_CENTER ? x + l->w / 2 : x, y, f, color, at);
}

// Text in at most `most` lines, centered or from the left: the last one ends in "…" when more follows. Returns the lines drawn.
static int wrapped_most(pk_fb_t *fb, const char *s, int x, int y, int width, const pk_font_t *f, uint16_t color, int step, int most, pk_anchor_t at) {
  int lines = 0;
  while (*s && lines < most) {
    char line[128];
    int n = line_len(s, width, f);
    bool last = lines == most - 1;
    memcpy(line, s, n), line[n] = 0;
    pk_text(fb, last ? fit(line, sizeof line, s, f, width) : line, at == PK_CENTER ? x + width / 2 : x, y + lines++ * step, f, color, at);
    s += n;
    while (*s == ' ' || *s == '\n') s++;
  }
  return lines;
}

// Centered words between the heights y - 14 and y + `lines` * step, as wide as the screen is there. Never more than
// `lines`: what is under them is another's.
static int wrapped_mid(pk_fb_t *fb, const char *s, int y, int lines, const pk_font_t *f, uint16_t color, int step) {
  int x, w;
  pk_span(&L, y - P(14), y + lines * step, 0, &x, &w);
  return wrapped_most(fb, s, x, y, w, f, color, step, lines, PK_CENTER);
}

// The part of a list on screen: a bar in the right margin, or a short arc on the edge.
static void scrollbar(pk_fb_t *fb, int y, int h, int offset, int content) {
  if (content <= h) return;
  if (L.round) {
    int n = 10, shown = (n * h + content / 2) / content;
    if (shown < 3) shown = 3;
    int at = ((n - shown) * offset + (content - h) / 2) / (content - h);
    ring(fb, n, at, at + shown, C(SILVER), -24, 48, D(3) + 2, P(4));
    return;
  }
  pk_rect(fb, W - P(6), y, P(3), h, C(RAISED));
  int th = h * h / content;
  if (th < P(12)) th = P(12);
  pk_rect(fb, W - P(6), y + (h - th) * offset / (content - h), P(3), th, C(SILVER));
}

// ---------------------------------------------------------------- screens

_Static_assert(TX_WEEKDAY_6 == TX_WEEKDAY_0 + 6 && TX_MONTH_11 == TX_MONTH_0 + 11, "in order in the translations");

// A work of the brain going on, at the height `y`: a tap opens it.
static void work_card(pk_fb_t *fb, int y) {
  static PK_SLOW_RAM pk_work_t job;
  if (!host->work || !host->work(0, &job)) return;
  int x, w, h = ALT(P(62), P(66)), dot = D(5), tx = ALT(P(70), P(82));
  char buf[112];
  pk_span(&L, y, y + h, ALT(0, P(22)), &x, &w);
  pk_notched(fb, x, y, w, h, is_pressed(x, y) ? C(RAISED) : C(GRAPHITE), 6);
  target(x, y, w, h, A_OPEN, S_WORK);
  pk_art(fb, &pk_logo, x + ALT(P(14), P(18)), y + (h - pk_logo.h * dot) / 2, dot, C(PAPER));
  pk_text(fb, T(CARD_WORKING), x + tx, y + ALT(P(26), P(28)), FONT(15_500), C(SILVER), PK_LEFT);
  pk_text(fb, fit(buf, sizeof buf, job.title, FONT(16_600), w - tx - P(10)), x + tx, y + ALT(P(47), P(50)), FONT(16_600), C(PAPER), PK_LEFT);
}

static const char *const MARK_ROWS[] = {".rrr.", "rrrrr", "rrrrr", "rrrrr", ".rrr."}, *const HOLLOW_ROWS[] = {".rrr.", "r...r", "r...r", "r...r", ".rrr."};
static const pk_art_t REC_MARK = {"mark", 5, 5, MARK_ROWS}, REC_HOLLOW = {"hollow", 5, 5, HOLLOW_ROWS};
static const pk_art_t *rec_mark(void) { return rec.state == PK_REC_PAUSED ? &REC_HOLLOW : &REC_MARK; }

static const char *rec_time(char *out, size_t n) {
  unsigned s = (unsigned)rec.seconds;
  if (s < 3600) snprintf(out, n, "%02u:%02u", s / 60 % 60, s % 60);
  else snprintf(out, n, "%u:%02u:%02u", s / 3600 % 10, s / 60 % 60, s % 60);
  return out;
}

// It records, for everybody in the room to see; a tap opens it.
static void rec_card(pk_fb_t *fb, int y) {
  int x, w, h = ALT(P(62), P(66)), dot = D(6), tx = ALT(P(66), P(78));
  char t[12];
  pk_span(&L, y, y + h, ALT(0, P(22)), &x, &w);
  pk_notched(fb, x, y, w, h, is_pressed(x, y) ? C(RAISED) : C(GRAPHITE), 6);
  target(x, y, w, h, A_OPEN, S_REC);
  pk_art(fb, rec_mark(), x + P(18), y + (h - 5 * dot) / 2, dot, C(RED));
  pk_text(fb, rec.state == PK_REC_PAUSED ? T(REC_PAUSED) : T(REC_LIVE), x + tx, y + ALT(P(26), P(28)), FONT(15_500), C(SILVER), PK_LEFT);
  pk_text(fb, rec_time(t, sizeof t), x + tx, y + ALT(P(48), P(51)), FONT(18_650), C(PAPER), PK_LEFT);
}

// The network has no internet: nothing arrives, and a tap says what can be done.
static void no_net_card(pk_fb_t *fb, int y) {
  int x, w, h = ALT(P(62), P(66)), dot = D(3);
  pk_span(&L, y, y + h, ALT(0, P(22)), &x, &w);
  pk_notched(fb, x, y, w, h, is_pressed(x, y) ? C(RAISED) : C(GRAPHITE), 6);
  target(x, y, w, h, A_OPEN, S_NO_NET);
  pk_art(fb, pk_icon("wifi"), x + P(16), y + (h - ICON * dot) / 2, dot, C(ORANGE));
  pk_text(fb, T(NO_INTERNET_CARD), x + P(54), y + ALT(P(27), P(29)), FONT(15_600), C(PAPER), PK_LEFT);
  pk_text(fb, T(NO_INTERNET_CARD_HELP), x + P(54), y + ALT(P(48), P(50)), FONT(14_500), C(SILVER), PK_LEFT);
}

// It has no dashboard, or is in nobody's account: most of it waits for that.
static bool unlinked(const pk_ui_status_t *st) {
  return st->wifi == PK_WIFI_CONNECTED && (st->cloud.state == PK_CLOUD_NONE || st->cloud.state == PK_CLOUD_UNPAIRED);
}
static void link_card(pk_fb_t *fb, int y) {
  int x, w, h = ALT(P(62), P(66)), dot = D(3);
  pk_span(&L, y, y + h, ALT(0, P(22)), &x, &w);
  pk_notched(fb, x, y, w, h, is_pressed(x, y) ? C(RAISED) : C(GRAPHITE), 6);
  target(x, y, w, h, A_OPEN, S_CLOUD);
  pk_art(fb, &pk_logo, x + P(16), y + (h - pk_logo.h * dot) / 2, dot, C(PAPER));
  pk_text(fb, T(LINK_CARD), x + P(54), y + ALT(P(27), P(29)), FONT(15_600), C(PAPER), PK_LEFT);
  pk_text(fb, T(LINK_CARD_HELP), x + P(54), y + ALT(P(48), P(50)), FONT(14_500), C(SILVER), PK_LEFT);
}

static void notes_card(pk_fb_t *fb, int y);
static void running_card(pk_fb_t *fb, uint32_t now) {
  if (recording()) return rec_card(fb, ALT(P(150), P(214)));
  bool cut_off = no_net(status_now());
  if (pk_queue_waiting() && !cut_off) return notes_card(fb, ALT(P(150), P(214)));  // someone waits: before the clocks
  const char *art, *label;
  char t[8];
  uint16_t color = C(ORANGE);
  bool paused;
  screen_t opens;
  if (pomo.started) {
    art = "pomodoro", label = pomo.phase == P_FOCUS ? T(CARD_FOCUS) : T(CARD_BREAK), opens = S_POMODORO, paused = !pomo.running;
    fmt_mmss(t, sizeof t, pomo_left(now), true);
  } else if (tm_.st == T_RUNNING || tm_.st == T_PAUSED) {
    art = "timer", label = T(APP_TIMER), opens = S_TIMER, paused = tm_.st == T_PAUSED, color = C(YELLOW);
    fmt_mmss(t, sizeof t, timer_left(now), true);
  } else if (sw.running || sw_ms(now)) {
    art = "stopwatch", label = T(APP_STOPWATCH), opens = S_STOPWATCH, paused = !sw.running, color = C(PAPER);
    fmt_mmss(t, sizeof t, sw_ms(now), false);
  } else {
    if (cut_off) no_net_card(fb, ALT(P(150), P(214)));
    else if (unlinked(status_now())) link_card(fb, ALT(P(150), P(214)));
    else if (pk_queue_count()) notes_card(fb, ALT(P(150), P(214)));
    else if (status_now()->cloud.works) work_card(fb, ALT(P(150), P(214)));
    return;
  }
  int x, w, y = ALT(P(150), P(214)), h = ALT(P(62), P(66)), side = ICON * D(3);
  pk_span(&L, y, y + h, ALT(0, P(22)), &x, &w);
  pk_notched(fb, x, y, w, h, is_pressed(x, y) ? C(RAISED) : C(GRAPHITE), 6);
  target(x, y, w - TOUCH, h, A_OPEN, opens);
  pk_art(fb, pk_app(art), x + ALT(P(10), P(14)), y + (h - 16 * D(3)) / 2, D(3), C(PAPER));
  int tx = x + ALT(P(70), P(82));
  pk_text(fb, label, tx, y + ALT(P(26), P(28)), FONT(15_500), C(SILVER), PK_LEFT);
  pk_ptext(fb, t, tx, y + ALT(P(36), P(38)), D(2), color, PK_LEFT);
  if (screen == S_LOCK) return;  // only to look at
  pk_art(fb, pk_icon(paused ? "play" : "pause"), x + w - ALT(P(12), P(18)) - side, y + (h - side) / 2, D(3), C(PAPER));
  target(x + w - TOUCH, y, TOUCH, h, A_CARD, opens);
}

static void clock_face(pk_fb_t *fb, const pk_ui_status_t *st, uint32_t now) {
  int y = ALT(P(52), P(84)), dot = ALT(P(7), P(11)), date = ALT(P(126), P(188));
  if (st->time_ok) {
    char t[8], d[40];
    snprintf(t, sizeof t, "%02d:%02d", st->hour, st->min);
    big_time(fb, t, y, dot, C(PAPER), NULL);
    pk_say(d, sizeof d, TX_DATE, pk_t(TX_WEEKDAY_0 + st->wday % 7), pk_t(TX_MONTH_0 + st->mon % 12), PK_NUM(st->mday));
    pk_text(fb, d, W / 2, date, ALT(FONT(16_600), FONT(17_500)), C(SILVER), PK_CENTER);
  } else {
    big_time(fb, "--:--", y, dot, C(DIM), NULL);
    pk_text(fb, st->wifi == PK_WIFI_CONNECTING || st->wifi == PK_WIFI_CONNECTED ? T(HOME_SETTING_CLOCK)
                                                                           : T(HOME_NO_CLOCK), W / 2, date,
            FONT(15_500), C(SILVER), PK_CENTER);
  }
  running_card(fb, now);
}

static void scr_home(pk_fb_t *fb, const pk_ui_status_t *st, uint32_t now) {
  status_bar(fb, st);
  clock_face(fb, st, now);
}

// What shows when the screen lights again: the time and what is running, and nothing a sleeve or a pocket can press.
static void scr_lock(pk_fb_t *fb, const pk_ui_status_t *st, uint32_t now) {
  int side = ICON * D(2);
  if (L.round) {
    pk_art(fb, pk_icon("lock"), W / 2 - side / 2, P(34), D(2), C(DIM));
  } else {
    pk_art(fb, pk_icon("lock"), MARGIN, P(3), D(2), C(DIM));
    const char *bat = battery_icon(st);
    if (bat) pk_art(fb, pk_icon(bat), W - MARGIN - side, P(3), D(2), C(PAPER));
  }
  clock_face(fb, st, now);
  ntargets = 0;
  pk_text(fb, T(LOCK_UNLOCK), W / 2, ALT(P(228), P(318)), FONT(14_500), C(DIM), PK_CENTER);
}

// The list of a scrolling screen: everything below the title moves with `scroll`. On a round screen the last row can
// come up to where the circle is wide.
#define LIST_END ALT(P(16), P(70))
#define LIST_SINK P(18)                          // the rows below fade out over this
#define LIST_FOOT (H - ALT(P(9), P(24)))  // and are gone here: the mark that says "drag me up" is alone under it

typedef struct { const char *art; pk_tx_t label; screen_t opens; info_t info; } tile_t;
static const tile_t TILES[] = {
    {"assistant", TX_APP_ASSISTANT, S_TALK, 0}, {"recorder", TX_APP_RECORDER, S_REC, 0},
    {"notices", TX_APP_NOTICES, S_NOTICES, 0},
    {"pomodoro", TX_APP_POMODORO, S_POMODORO, 0},            {"stopwatch", TX_APP_STOPWATCH, S_STOPWATCH, 0},
    {"timer", TX_APP_TIMER, S_TIMER, 0},                     {"alarm", TX_APP_ALARM, S_INFO, INFO_ALARM},
    {"reminders", TX_APP_REMINDERS, S_DAY, 0}, {"settings", TX_APP_SETTINGS, S_SETTINGS, 0}};
#define NTILES (int)(sizeof TILES / sizeof TILES[0])

// The apps the person sees: the core's, the plugins that are on, and Settings, always the last.
typedef struct { const pk_art_t *art; const char *label; action_t act; int arg; } app_t;
static int plugins_on(void) {
  int n = 0;
  pk_plugin_info_t p;
  for (int i = 0; pk_plugins_get(i, &p); i++) n += p.state == PK_PLUGIN_ON;
  return n;
}
static int napps(void) {
  return NTILES + plugins_on();
}
// Its icon, 16 dots wide: a plugin's with a picture shows the picture there, over `under`.
static void plugin_art(pk_fb_t *fb, int i, const pk_art_t *art, int x, int y, int dot, uint16_t under) {
  const uint16_t *px = pk_plugins_picture(i, 16 * dot, under);
  if (px) pk_image(fb, x, y, 16 * dot, 16 * dot, px);
  else pk_art(fb, art, x, y, dot, C(PAPER));
}
static void app_art(pk_fb_t *fb, const app_t *t, int x, int y, int dot, uint16_t under) {
  if (t->act == A_PLUGIN_APP) plugin_art(fb, t->arg, t->art, x, y, dot, under);
  else pk_art(fb, t->art, x, y, dot, C(PAPER));
}
static app_t app_at(int i) {
  if (i >= NTILES - 1) {
    int left = i - (NTILES - 1);
    pk_plugin_info_t p;
    for (int k = 0; pk_plugins_get(k, &p); k++)
      if (p.state == PK_PLUGIN_ON && !left--) return (app_t){p.icon, p.name, A_PLUGIN_APP, k};
    i = NTILES - 1;
  }
  const tile_t *t = &TILES[i];
  return (app_t){i ? pk_app(t->art) : &pk_logo, pk_t(t->label), A_OPEN, (int)t->opens | (int)t->info << 8};
}

// Endless: a honeycomb that goes on in every direction, dragged with the finger. The apps come back around. The one in
// the middle is the largest and has its name; toward the edge they shrink and darken.
#define APP_STEP ALT(P(80), P(114))  // between neighbors in a row
#define APP_ROW ALT(P(76), P(106))   // between rows
static struct {
  int x, y;                // what is in the middle, px from the first app
  bool dragging, settling;
  int x0, y0;              // where the drag, or the settling, began
  int tx, ty;              // where it settles
  uint32_t t0;
  int vx, vy, lx, ly;      // the finger's speed, px/s, and its last point
  uint32_t lt;
} apps;
#define APPS_SETTLE_MS 350

static int floor_div(int a, int b) { return a >= 0 ? a / b : -((-a + b - 1) / b); }

// The place in the honeycomb nearest to a point, and the app there: none beside itself, and all of them near.
#define ODD(row) (((row) & 1) * APP_STEP / 2)
static void apps_cell(int x, int y, int *row, int *col) {
  *row = floor_div(y + APP_ROW / 2, APP_ROW);
  *col = floor_div(x - ODD(*row) + APP_STEP / 2, APP_STEP);
}
static int app_there(int row, int col, int n) { return ((col - (row - (row & 1)) / 2 + 3 * row) % n + n) % n; }

static void apps_at(uint32_t now, int *x, int *y) {
  *x = apps.x, *y = apps.y;
  if (!apps.settling) return;
  uint32_t t = now - apps.t0;
  int left = t >= APPS_SETTLE_MS ? 0 : (int)(1000 - t * 1000 / APPS_SETTLE_MS);
  left = left * left / 1000 * left / 1000;
  *x = apps.tx - (apps.tx - apps.x0) * left / 1000, *y = apps.ty - (apps.ty - apps.y0) * left / 1000;
}

// Lets go: on in the finger's direction and speed, and stops with an app in the middle.
static void apps_settle(uint32_t now, int vx, int vy) {
  apps_at(now, &apps.x, &apps.y);
  int row, col;
  apps_cell(apps.x - vx * 18 / 100, apps.y - vy * 18 / 100, &row, &col);
  apps.x0 = apps.x, apps.y0 = apps.y;
  apps.tx = col * APP_STEP + ODD(row), apps.ty = row * APP_ROW;
  apps.dragging = false, apps.settling = true, apps.t0 = now;
}

static void apps_drag(int x, int y, uint32_t now) {
  if (!apps.dragging) {
    apps_at(now, &apps.x, &apps.y);
    // The same picture comes back every n columns and 2 n rows: the numbers stay small.
    int across = napps() * APP_STEP, down = 2 * napps() * APP_ROW;
    apps.x -= floor_div(apps.x, across) * across, apps.y -= floor_div(apps.y, down) * down;
    apps.dragging = true, apps.settling = false, apps.x0 = apps.x + x, apps.y0 = apps.y + y;
    apps.vx = apps.vy = 0, apps.lx = x, apps.ly = y, apps.lt = now;
  }
  apps.x = apps.x0 - x, apps.y = apps.y0 - y;
  int dt = (int)(now - apps.lt);
  if (dt >= 20) {
    apps.vx = (x - apps.lx) * 1000 / dt, apps.vy = (y - apps.ly) * 1000 / dt;
    apps.lx = x, apps.ly = y, apps.lt = now;
  }
}

// The buttons go from app to app: the next one comes to the middle. False past the last.
static bool apps_next(uint32_t now) {
  int row, col;
  apps_at(now, &apps.x, &apps.y);
  apps_cell(apps.settling ? apps.tx : apps.x, apps.settling ? apps.ty : apps.y, &row, &col);
  if (app_there(row, col, napps()) == napps() - 1) {  // the next time they start again from the first
    apps.x = apps.y = 0, apps.settling = false;
    return false;
  }
  apps.x0 = apps.x, apps.y0 = apps.y, apps.tx = (col + 1) * APP_STEP + ODD(row), apps.ty = row * APP_ROW;
  apps.dragging = false, apps.settling = true, apps.t0 = now;
  return true;
}

// The app in the middle, or on its way there.
static app_t apps_middle(void) {
  int row, col;
  apps_cell(apps.settling ? apps.tx : apps.x, apps.settling ? apps.ty : apps.y, &row, &col);
  return app_at(app_there(row, col, napps()));
}

static void scr_apps_endless(pk_fb_t *fb, uint32_t now) {
  int ax, ay, row0, col0, mid_y = H / 2 - ALT(P(8), P(12)), edge = ALT(P(170), P(222)), near = ALT(P(88), P(124));
  apps_at(now, &ax, &ay);
  int n = napps();
  app_t middle = {0};
  pk_clip(fb, 0, 0, W, H - ALT(P(12), P(28)));  // none under the mark: they fade out above it
  apps_cell(ax, ay, &row0, &col0);
  for (int row = row0 - 2; row <= row0 + 2; row++) {
    int first = floor_div(ax - ODD(row) + APP_STEP / 2, APP_STEP);
    for (int col = first - 2; col <= first + 2; col++) {
      int x = W / 2 - ax + col * APP_STEP + ODD(row), y = mid_y - ay + row * APP_ROW, dx = x - W / 2, dy = y - mid_y;
      int far = (int)sqrtf((float)(dx * dx + dy * dy));
      if (far > edge) continue;
      app_t t = app_at(app_there(row, col, n));
      const pk_art_t *art = t.art;
      int dot = art == &pk_logo ? ALT(D(4), P(6)) : ALT(D(3), P(5)), half = ALT(P(31), P(38)), scale = 256 - far * 130 / edge;
      int fade = far < near ? 256 : 256 - (far - near) * 170 / (edge - near);
      if (is_pressed(x - half, y - half)) fade = fade * 5 / 8;
      pk_fb_t one = *fb;
      pk_lens(&one, x, y, scale, fade);
      app_art(&one, &t, W / 2 - art->w * dot / 2, H / 2 - art->h * dot / 2, dot, C(BLACK));
      target(x - half, y - half, 2 * half, 2 * half, t.act, t.arg);
      if (far < P(5)) middle = t;
    }
  }
  pk_sink(fb, H - ALT(P(30), P(62)), ALT(P(18), P(34)));
  pk_unclip(fb);
  if (middle.art && !apps.dragging)
    pk_text(fb, middle.label, W / 2, mid_y + ALT(P(47), P(57)), ALT(FONT(14_600), FONT(15_600)), C(PAPER), PK_CENTER);
}

static void list_begin(pk_fb_t *fb, int content);
static void row_two(pk_fb_t *fb, int y, const char *icon, uint16_t ic, const char *name, uint16_t nc, const char *line, uint16_t lc,
                    const char *end, action_t act, int arg);
static void list_end(pk_fb_t *fb, int content, const char *title);

// A grid of two columns that scrolls down, as long as there are apps. On a round screen a row shrinks and darkens
// toward the top and the bottom, where the circle is narrow.
#define TILE_H P(92)
#define TILE_STEP P(98)
static void scr_apps_grid(pk_fb_t *fb) {
  int n = napps(), rows = (n + 1) / 2, content = rows * TILE_STEP - (TILE_STEP - TILE_H) + LIST_END;
  list_begin(fb, content);
  int gap = ALT(GAP, P(6)), tw = ALT((W - 2 * MARGIN - GAP) / 2, P(136));
  for (int i = 0; i < n; i++) {
    app_t t = app_at(i);
    const pk_art_t *art = t.art;
    int y = LIST_Y + i / 2 * TILE_STEP - scroll, x = W / 2 + (i % 2 ? gap / 2 : -gap / 2 - tw), scale = 256;
    if (y > H || y + TILE_H < LIST_Y) continue;
    pk_fb_t one = *fb;
    int tx = x, ty = y, w = tw, h = TILE_H, cy = y + TILE_H / 2;
    if (L.round) {
      int off = (cy < H / 2 ? H / 2 - cy : cy - H / 2) - P(63);
      if (off > P(77)) continue;
      if (off > 0) scale = 256 - off * 102 / P(70);
      w = tw * scale / 256, h = TILE_H * scale / 256;
      tx = W / 2 + (i % 2 ? gap / 2 * scale / 256 : -gap / 2 * scale / 256 - w), ty = cy - h / 2;
      if (scale < 256) pk_lens(&one, W / 2, cy, scale, scale), y = (H - TILE_H) / 2;  // drawn in the middle, seen there
    }
    uint16_t under = is_pressed(tx, ty) ? C(RAISED) : C(GRAPHITE);
    pk_notched(&one, x, y, tw, TILE_H, under, 6);
    int dot = art == &pk_logo ? D(4) : D(3);
    app_art(&one, &t, x + (tw - art->w * dot) / 2, y + (art == &pk_logo ? P(8) : P(10)), dot, under);
    char lb[40];
    pk_text(&one, fit(lb, sizeof lb, t.label, FONT(14_600), tw - P(8)), x + tw / 2, y + TILE_H - P(10), FONT(14_600), C(PAPER), PK_CENTER);
    target(tx, ty, w, h, t.act, t.arg);
  }
  list_end(fb, content, T(APPS_TITLE));
}

static void scr_apps_list(pk_fb_t *fb) {
  int n = napps(), content = n * ROW_STEP - (ROW_STEP - ROW_H) + LIST_END;
  list_begin(fb, content);
  for (int i = 0; i < n; i++) {
    app_t t = app_at(i);
    const pk_art_t *art = t.art;
    int x, w, y = LIST_Y + i * ROW_STEP - scroll, dot = art == &pk_logo ? ALT(D(4), D(3)) : ALT(D(3), D(2));
    if (y > H || y + ROW_H < LIST_Y) continue;
    pk_span(&L, y, y + ROW_H, ALT(0, P(8)), &x, &w);
    if (w < P(120)) continue;  // the circle is too narrow there for a name
    uint16_t under = is_pressed(x, y) ? C(RAISED) : C(GRAPHITE);
    pk_notched(fb, x, y, w, ROW_H, under, 6);
    app_art(fb, &t, x + ALT(P(34), P(30)) - art->w * dot / 2, y + (ROW_H - art->h * dot) / 2, dot, under);
    const pk_font_t *f = ALT(FONT(17_600), FONT(15_600));
    char lb[40];
    pk_text(fb, fit(lb, sizeof lb, t.label, f, w - ALT(P(68), P(58)) - P(12)), x + ALT(P(68), P(58)), y + ROW_H / 2 + P(6), f, C(PAPER), PK_LEFT);
    target(x, y, w, ROW_H, t.act, t.arg);
  }
  list_end(fb, content, T(APPS_TITLE));
}

static void scr_apps(pk_fb_t *fb, uint32_t now) {
  if (app_style == APPS_ENDLESS) scr_apps_endless(fb, now);
  else if (app_style == APPS_GRID) scr_apps_grid(fb);
  else scr_apps_list(fb);
}

// The quick access: a drag down from the top edge, over any screen; the grip at the bottom drags it away. A switch is
// yellow when on; the others open their screen. Square: tiles, as the apps. Round: icons in a circle, as the apps,
// around the time and the battery.
static void scr_quick(pk_fb_t *fb, const pk_ui_status_t *st) {
  const struct { const char *label, *icon; bool toggle, on; action_t act; int arg; } Q[] = {
      {T(SETTINGS_WIFI), wifi_on ? "wifi" : "wifi-off", true, wifi_on, A_WIFI, 0},
      {T(QUICK_SOUND), quiet ? "bell-off" : "bell", true, !quiet, A_QUIET, 0},
      {T(QUICK_SAVER), "battery-half", true, saver, A_SAVER, 0},
      {T(SETTINGS_BRIGHTNESS), "brightness", false, false, A_OPEN, S_BRIGHT},
      {T(SETTINGS_VOLUME), volume ? "speaker" : "mute", false, false, A_OPEN, S_VOLUME},
      {T(APP_SETTINGS), "settings", false, false, A_OPEN, S_SETTINGS}};
  if (!L.round) status_bar(fb, st);
  for (int i = 0; i < 6; i++) {
    if (L.round) {
      float a = (-120 + i * 60) * 0.017453293f;
      int cx = W / 2 + (int)lroundf(P(130) * cosf(a)), cy = H / 2 + (int)lroundf(P(124) * sinf(a));
      int w = P(92), h = P(84), x = cx - w / 2, y = cy - P(42);
      if (is_pressed(x, y)) pk_notched(fb, x, y, w, h, C(GRAPHITE), 6);
      const pk_art_t *art = pk_icon(Q[i].icon);
      pk_art(fb, art, cx - art->w * D(5) / 2, cy - P(31), D(5), !Q[i].toggle ? C(PAPER) : Q[i].on ? C(YELLOW) : C(DIM));
      pk_text(fb, Q[i].label, cx, cy + P(33), FONT(14_600), Q[i].toggle && !Q[i].on ? C(DIM) : C(PAPER), PK_CENTER);
      target(x, y, w, h, Q[i].act, Q[i].arg);
    } else {
      int w = P(66), h = P(61), x = MARGIN + i % 3 * (w + P(9)), y = P(34) + i / 3 * P(92);
      pk_notched(fb, x, y, w, h, is_pressed(x, y) ? C(RAISED) : Q[i].on ? C(YELLOW) : C(GRAPHITE), 6);
      pk_art(fb, pk_icon(Q[i].icon), x + (w - ICON * D(3)) / 2, y + (h - ICON * D(3)) / 2, D(3),
             Q[i].on && !is_pressed(x, y) ? C(LEAD) : C(PAPER));
      pk_text(fb, Q[i].label, x + w / 2, y + h + P(17), FONT(14_600), C(PAPER), PK_CENTER);
      target(x, y, w, h + P(22), Q[i].act, Q[i].arg);
      if (Q[i].on) bright();
    }
  }
  if (L.round) {
    char t[16];
    if (st->time_ok) snprintf(t, sizeof t, "%02d:%02d", st->hour, st->min);
    else snprintf(t, sizeof t, "--:--");
    pk_ptext(fb, t, W / 2, H / 2 - P(28), D(4), C(PAPER), PK_CENTER);
    const char *bat = battery_icon(st);
    if (bat) {
      t[0] = 0;
      if (st->battery >= 0) snprintf(t, sizeof t, "%d%%", st->battery);
      int side = ICON * D(2), tw = t[0] ? P(7) + pk_text_width(t, FONT(17_600)) : 0, x = (W - side - tw) / 2;
      pk_art(fb, pk_icon(bat), x, H / 2 + P(12), D(2), C(PAPER));
      pk_text(fb, t, x + side + P(7), H / 2 + P(27), FONT(17_600), C(SILVER), PK_LEFT);
    }
  }
}

// A row opens a screen, or is a switch (`toggle`: the action that flips it).
typedef struct { pk_tx_t label; const char *icon; screen_t opens; action_t toggle; } srow_t;
static const srow_t SETTINGS[] = {{TX_SETTINGS_WIFI, "wifi", S_WIFI, A_NONE},
                                  {TX_SETTINGS_LANGUAGE, "language", S_LANGUAGE, A_NONE},
                                  {TX_SETTINGS_APPS, "apps", S_APP_STYLE, A_NONE},
                                  {TX_SETTINGS_BRIGHTNESS, "brightness", S_BRIGHT, A_NONE},
                                  {TX_SETTINGS_VOLUME, "speaker", S_VOLUME, A_NONE},
                                  {TX_SETTINGS_CLICKS, "bell", S_SETTINGS, A_SOUNDS},
                                  {TX_SETTINGS_SCREEN_OFF, "sleep", S_SCREEN_TIME, A_NONE},
                                  {TX_SETTINGS_SAVER, "battery-half", S_SETTINGS, A_SAVER},
                                  {TX_SETTINGS_AUTO_OFF, "timer", S_AUTO_OFF, A_NONE},
                                  {TX_SETTINGS_DASHBOARD, "cloud", S_CLOUD, A_NONE},
                                  {TX_SETTINGS_UPDATE, "update", S_UPDATE, A_NONE},
                                  {TX_SETTINGS_PLUGINS, "plugin", S_PLUGINS, A_NONE},
                                  {TX_SETTINGS_MEMORY, "memory", S_MEMORY, A_NONE},
                                  {TX_SETTINGS_ABOUT, "info", S_ABOUT, A_NONE},
                                  {TX_SETTINGS_POWER_OFF, "power", S_POWER, A_NONE}};
#define NSETTINGS (int)(sizeof SETTINGS / sizeof SETTINGS[0])

static void list_begin(pk_fb_t *fb, int content) {
  int view = H - LIST_Y;  // what scrolls; the last of it, under LIST_FOOT, is for the mark
  scroll_max = content > view ? content - view : 0;
  if (scroll > scroll_max) scroll = scroll_max;
  if (scroll < 0) scroll = 0;
  pk_clip(fb, 0, LIST_Y, W, LIST_FOOT - LIST_Y);
}

static void list_end(pk_fb_t *fb, int content, const char *title) {
  if (scroll < scroll_max) pk_sink(fb, LIST_FOOT - LIST_SINK, LIST_SINK);
  pk_unclip(fb);
  scrollbar(fb, LIST_Y, H - LIST_Y, scroll, content);
  if (title) title_bar(fb, title, true, NULL);  // drawn and hit last: a row under the title never takes its taps
}

// The rows that plugins add (settings:add), after the core's own and before the last two. `row`: which one, counted from 0.
#define NLAST 2  // About and Turn off
static int plugin_rows(int row, pk_plugin_info_t *out) {
  int n = 0;
  pk_plugin_info_t p;
  for (int i = 0; pk_plugins_get(i, &p); i++)
    if (p.state == PK_PLUGIN_ON && pk_plugins_can(i, PK_CAN_SETTINGS_ADD) && n++ == row) return *out = p, i;
  return row < 0 ? n : -1;
}

static bool any_panel(void) {
  char at[96];
  return host && host->panel && host->panel(0, at, sizeof at);
}

static void scr_settings(pk_fb_t *fb, const pk_ui_status_t *st) {
  int added = plugin_rows(-1, NULL), all = NSETTINGS + added, content = all * ROW_STEP - (ROW_STEP - ROW_H) + LIST_END;
  list_begin(fb, content);
  char v[24];
  for (int at = 0; at < all; at++) {
    int y = LIST_Y + at * ROW_STEP - scroll, i = at;
    if (y > H || y + ROW_H < LIST_Y) continue;
    if (at >= NSETTINGS - NLAST) {
      pk_plugin_info_t p;
      int k = at - (NSETTINGS - NLAST);
      if (k < added) {
        int which = plugin_rows(k, &p);
        row_of_plugin(fb, y, which, p.name, NULL, 0, A_PLUGIN_SET);
        continue;
      }
      i = at - added;
    }
    const char *value = NULL;
    uint16_t vc = C(SILVER);
    if (SETTINGS[i].opens == S_WIFI)
      value = st->wifi == PK_WIFI_CONNECTED ? st->ssid : st->wifi == PK_WIFI_CONNECTING ? T(VALUE_CONNECTING)
              : st->wifi == PK_WIFI_OFF ? T(VALUE_WIFI_OFF) : T(VALUE_NO_NETWORK);
    else if (SETTINGS[i].opens == S_LANGUAGE) value = T(LANGUAGE_SHORT);
    else if (SETTINGS[i].opens == S_APP_STYLE) value = pk_t(TX_APPS_ENDLESS + app_style);
    else if (SETTINGS[i].opens == S_BRIGHT) snprintf(v, sizeof v, "%d%%", brightness), value = v;
    else if (SETTINGS[i].opens == S_VOLUME) snprintf(v, sizeof v, "%d%%", volume), value = v;
    else if (SETTINGS[i].opens == S_ABOUT) value = st->version;
    else if (SETTINGS[i].opens == S_PLUGINS) value = pk_plugins_count() ? pk_num(v, pk_plugins_count()) : NULL;
    else if (SETTINGS[i].opens == S_CLOUD) {
      pk_cloud_state_t c = st->cloud.state;
      value = c == PK_CLOUD_PAIRED ? T(VALUE_LINKED) : c == PK_CLOUD_UNPAIRED || c == PK_CLOUD_NONE ? T(VALUE_NOT_LINKED)
              : c == PK_CLOUD_OFFLINE ? T(VALUE_NO_INTERNET) : c == PK_CLOUD_CONNECTING ? T(VALUE_CONNECTING)
              : T(VALUE_NO_ANSWER);
      if (c == PK_CLOUD_PAIRED) vc = C(YELLOW);
    } else if (SETTINGS[i].opens == S_UPDATE) {
      pk_update_state_t u = st->cloud.update;
      bool tried = !strcmp(st->cloud.rolled_back, st->cloud.update_version);
      if (u == PK_UPDATE_AVAILABLE && tried) value = T(VALUE_FAILED);
      else if (u == PK_UPDATE_AVAILABLE) snprintf(v, sizeof v, "%s", st->cloud.update_version), value = v, vc = C(YELLOW);
      else value = u == PK_UPDATE_DOWNLOADING ? T(VALUE_DOWNLOADING) : u == PK_UPDATE_RESTARTING ? T(VALUE_RESTARTING)
                   : u == PK_UPDATE_FAILED ? T(VALUE_FAILED) : T(VALUE_UP_TO_DATE);
    }
    else if (SETTINGS[i].opens == S_SCREEN_TIME) opt_words(v, sizeof v, screen_s), value = v;
    else if (SETTINGS[i].opens == S_AUTO_OFF) opt_words(v, sizeof v, off_s), value = v;
    if (SETTINGS[i].toggle)
      row_toggle(fb, y, pk_t(SETTINGS[i].label), SETTINGS[i].icon, SETTINGS[i].toggle == A_SAVER ? saver : sounds_on,
                 SETTINGS[i].toggle);
    else row(fb, y, pk_t(SETTINGS[i].label), SETTINGS[i].icon, value, vc, true, A_OPEN, SETTINGS[i].opens == S_CLOUD && any_panel() ? S_PANELS : SETTINGS[i].opens);
  }
  list_end(fb, content, T(SETTINGS_TITLE));
}

// The language: a row for each, in its own words, and a check on the one in use. On the first start nothing is in use
// yet, and a globe says what the title would: nobody has to read it.
static void scr_language(pk_fb_t *fb) {
  int rows = PK_LANGS * ROW_STEP - (ROW_STEP - ROW_H), content = rows > H - LIST_Y ? rows + LIST_END : rows;
  list_begin(fb, content);
  for (int i = 0; i < PK_LANGS; i++) {
    int x, w, y = LIST_Y + i * ROW_STEP - scroll;
    if (y > H || y + ROW_H < LIST_Y) continue;
    pk_span(&L, y, y + ROW_H, ALT(0, P(8)), &x, &w);
    if (w < P(120)) continue;  // the circle is too narrow there for a name
    row_at(fb, x, y, w, pk_texts[i][TX_LANGUAGE_NAME], C(PAPER), !first_start && i == (int)pk_language() ? "check" : NULL,
           C(PAPER), NULL, 0, false, A_LANGUAGE, i);
  }
  list_end(fb, content, first_start ? NULL : T(LANGUAGE_TITLE));
  if (!first_start) return;
  art_mid(fb, pk_icon("language"), ALT(P(7), P(34)), D(3), C(YELLOW));
  target(0, 0, W, LIST_Y, A_NONE, 0);  // a row that went under the globe does not take its taps
}

// How the apps are shown: a row for each style and a check on the one in use.
_Static_assert(TX_APPS_LIST == TX_APPS_ENDLESS + APPS_LIST, "in order in the translations");
static void scr_app_style(pk_fb_t *fb) {
  int y = ALT(P(40), P(90)), x, w;
  for (int i = 0; i < APP_STYLES; i++, y += ALT(P(66), P(68))) {
    pk_span(&L, y, y + ROW_H, ALT(0, P(12)), &x, &w);
    row_at(fb, x, y, w, pk_t(TX_APPS_ENDLESS + i), C(PAPER), i == (int)app_style ? "check" : NULL, C(PAPER), NULL, 0, false,
           A_APP_STYLE, i);
  }
  title_bar(fb, T(APPS_STYLE), true, NULL);
}

// A keyboard needs ten keys side by side, of 3.5 mm at least; on a narrower glass the phone is the only way.
static bool room_for_keys(void) { return W * 100 / L.density >= 40 && host && host->wifi_join; }

static void scr_wifi(pk_fb_t *fb, const pk_ui_status_t *st) {
  const char *state = T(WIFI_DISCONNECTED), *icon = "wifi-off";
  uint16_t sc = C(PAPER);
  if (st->wifi == PK_WIFI_CONNECTED) state = no_net(st) ? T(NO_INTERNET_HEAD) : T(WIFI_CONNECTED), icon = "wifi", sc = no_net(st) ? C(ORANGE) : C(YELLOW);
  else if (st->wifi == PK_WIFI_CONNECTING) state = T(WIFI_CONNECTING), icon = "wifi-searching";
  else if (st->wifi == PK_WIFI_OFF) state = T(WIFI_OFF);
  else if (!st->saved) state = T(WIFI_NONE);
  char buf[128];
  const char *why = NULL;
  if (st->wifi == PK_WIFI_FAILED && st->wifi_why.id) why = pk_note_words(&st->wifi_why, buf, sizeof buf);
  else if (st->wifi == PK_WIFI_OFF) why = T(WIFI_OFF_HELP);
  else if (!st->saved) why = T(WIFI_NONE_HELP);
  int why_h = why ? P(20) * 3 + P(8) : 0;  // up to three lines
  int content = ROW_STEP + P(22) + (st->saved + 1) * ROW_STEP + why_h + LIST_END;
  list_begin(fb, content);
  int y = LIST_Y - scroll;
  // The state in a card of its own; names never share a line with another text.
  if (st->wifi == PK_WIFI_OFF) row_toggle(fb, y, state, icon, false, A_WIFI);
  else if (no_net(st)) row_in(fb, y, state, sc, icon, sc, NULL, 0, true, A_OPEN, S_NO_NET);
  else row_in(fb, y, state, sc, icon, C(PAPER), NULL, 0, false, A_NONE, 0);
  y += ROW_STEP;
  if (why) {
    int x, w;
    pk_span(&L, ALT(y, P(130)), ALT(y, P(250)), 0, &x, &w);
    y += wrapped(fb, why, x, y + P(14), w, FONT(15_500), C(SILVER), P(20), ALT(PK_LEFT, PK_CENTER)) * P(20) + P(8);
  }
  pk_text(fb, st->saved ? T(WIFI_SAVED) : "", ALT(MARGIN, W / 2), y + P(14), FONT(14_600), C(DIM),
          ALT(PK_LEFT, PK_CENTER));
  y += P(22);
  for (int i = 0; i < st->saved; i++, y += ROW_STEP) {
    // The network in use has its icon in yellow; the name takes the whole row.
    bool on = st->wifi == PK_WIFI_CONNECTED && !strcmp(st->saved_ssid[i], st->ssid);
    row_in(fb, y, st->saved_ssid[i], C(PAPER), "wifi", on ? C(YELLOW) : C(DIM), NULL, 0, true, A_NET, i);
  }
  if (st->saved < PK_WIFI_MAX) {
    row(fb, y, T(WIFI_ADD), "plus", NULL, 0, true, A_OPEN, room_for_keys() ? S_NETS : S_WIFI_ADD);
  } else {
    pk_say(buf, sizeof buf, TX_WIFI_COUNT, PK_NUM(st->saved), PK_NUM(PK_WIFI_MAX));
    row_in(fb, y, T(WIFI_FULL), C(DIM), "plus", C(DIM), buf, C(DIM), false, A_NONE, 0);
  }
  list_end(fb, content, T(WIFI_TITLE));
}

static void scr_wifi_net(pk_fb_t *fb, const pk_ui_status_t *st) {
  title_bar(fb, T(NETWORK_TITLE), true, NULL);
  bool on = st->wifi == PK_WIFI_CONNECTED && !strcmp(net_pick, st->ssid);
  bool asked = net_asked && !on && !strcmp(net_pick, st->picked), failed = asked && !st->picking && st->pick_why.id;
  char buf[128];
  if (on) pk_say(buf, sizeof buf, TX_NETWORK_IN_USE, st->ip);
  else if (failed) pk_note_words(&st->pick_why, buf, sizeof buf);
  else if (asked && st->picking) snprintf(buf, sizeof buf, "%s", T(WIFI_CONNECTING));
  else snprintf(buf, sizeof buf, "%s", T(NETWORK_SAVED));
  uint16_t color = on ? C(YELLOW) : C(SILVER);
  if (failed) {  // the reason names the network, and has the room
    art_mid(fb, pk_icon("wifi-off"), ALT(P(50), P(84)), ALT(D(4), D(6)), C(DIM));
    wrapped_mid(fb, buf, ALT(P(106), P(164)), 3, FONT(15_500), C(PAPER), P(20));
  } else if (L.round) {
    art_mid(fb, pk_icon("wifi"), P(88), D(6), on ? C(YELLOW) : C(DIM));
    int lines = wrapped_mid(fb, net_pick, P(172), 2, FONT(22_650), C(PAPER), P(26));
    pk_text(fb, buf, W / 2, P(172) + lines * P(26), FONT(16_500), color, PK_CENTER);
  } else {
    int lines = wrapped(fb, net_pick, MARGIN, P(72), W - 2 * MARGIN, FONT(19_650), C(PAPER), P(24), PK_LEFT);
    pk_text(fb, buf, MARGIN, P(72) + lines * P(24) + P(4), FONT(15_500), color, PK_LEFT);
  }
  if (on) one(fb, T(NETWORK_FORGET), B_DANGER, A_FORGET, 0);
  else pair(fb, (btn_t){T(NETWORK_FORGET_SHORT), B_DANGER, A_FORGET, 0},
            (btn_t){T(NETWORK_CONNECT), asked && st->picking ? B_DISABLED : B_PRIMARY, asked && st->picking ? A_NONE : A_CONNECT, 0});
}

static void message(pk_fb_t *fb, const char *title, const pk_art_t *art, int dot, const char *head,
                    const char *body);

static PK_SLOW_RAM uint8_t qr_mods[57 * 57];
static char qr_text[112];  // as long as the longest text here: the setup network's, or a link with the code
static int qr_side;

// Makes the QR code of `text` (only when the text changed) and returns its side in modules.
static int qr_prepare(const char *text) {
  if (strcmp(text, qr_text)) {
    snprintf(qr_text, sizeof qr_text, "%s", text);
    qr_side = host && host->qr ? host->qr(text, qr_mods, 57) : 0;
  }
  return qr_side;
}

// Draws the prepared QR code: whole blocks of `module` px, black on white for the cameras, with a quiet zone of 2 modules.
static void draw_qr(pk_fb_t *fb, int x, int y, int module) {
  int n = qr_side, q = 2 * module, side = n * module + 2 * q;
  pk_rect(fb, x, y, side, side, 0xffff);
  for (int r = 0; r < n; r++)
    for (int c = 0; c < n; c++)
      if (qr_mods[r * n + c]) pk_rect(fb, x + q + c * module, y + q + r * module, module, module, 0x0000);
}

// A QR code as big as leaves room for two lines under it, in whole pixels. Returns where it ends.
static int scan_me(pk_fb_t *fb, const char *text, int y) {
  int n = qr_prepare(text) + 4, module = ALT(P(150), P(172)) / n, side = n * module;
  draw_qr(fb, (W - side) / 2, y, module);
  return y + side;
}

// What the phone's page is for now: the first of two steps, the dashboard's address, or one more network.
static const char *add_title(void) {
  return for_panel() ? T(PANELS_NEW_TITLE) : link_.starting ? T(LINK_STEP_1) : T(ADD_TITLE);
}
static bool adding_leads(void) { return link_.starting || for_panel(); }

// How the try went, compact: the icon, the result, the detail (two lines above a button).
static void setup_result(pk_fb_t *fb, const pk_setup_t *su) {
  char hb[64], detail[192];
  title_bar(fb, screen == S_WIFI_ADD ? add_title() : T(ADD_TITLE), true, NULL);
  art_mid(fb, pk_icon(su->ok ? "check" : "wifi-off"), ALT(P(48), P(84)), ALT(D(4), D(6)), su->ok ? C(YELLOW) : C(RED));
  const pk_font_t *hf = ALT(FONT(18_650), FONT(22_650));
  pk_text(fb, fit(hb, sizeof hb, pk_t(su->message), hf, W - 2 * MARGIN), W / 2, ALT(P(112), P(172)), hf, C(PAPER), PK_CENTER);
  wrapped_mid(fb, pk_note_words(&su->detail, detail, sizeof detail), ALT(P(136), P(200)), su->here ? 3 : ALT(su->ok ? 2 : 4, 4), FONT(15_500), C(SILVER), P(19));
}

static void scr_wifi_add(pk_fb_t *fb, const pk_ui_status_t *st) {
  const pk_setup_t *su = &st->setup;
  title_bar(fb, add_title(), su->phase != PK_SETUP_TRYING, NULL);
  char buf[112];
  switch (su->phase) {
    case PK_SETUP_OFF:
    case PK_SETUP_STARTING:
      message(fb, NULL, pk_icon("wifi-searching"), 6, T(ADD_OPENING), "");
      break;
    case PK_SETUP_WAITING: {
      snprintf(buf, sizeof buf, "WIFI:T:WPA;S:%s;P:%s;;", su->ap_ssid, su->ap_pass);
      // The biggest whole blocks that leave room for the words; a long network name makes a code of more blocks.
      int n = qr_prepare(buf) + 4, module = ALT(P(140), P(176)) / n;
      if (!L.round && module > D(4)) module = D(4);
      int y = ALT(P(44), P(76)), side = n * module;
      draw_qr(fb, (W - side) / 2, y, module);
      pk_text(fb, T(ADD_SCAN), W / 2, y + side + P(22), FONT(15_600), C(PAPER), PK_CENTER);
      if (L.round) snprintf(buf, sizeof buf, "%s", su->ap_ssid);
      else pk_say(buf, sizeof buf, TX_ADD_NETWORK, su->ap_ssid, su->ap_pass);
      pk_text(fb, buf, W / 2, y + side + P(42), FONT(14_500), C(SILVER), PK_CENTER);
      if (L.round) {  // the circle is narrow there: the password takes a line of its own
        pk_say(buf, sizeof buf, TX_ADD_PASSWORD, su->ap_pass);
        pk_text(fb, buf, W / 2, y + side + P(60), FONT(14_500), C(SILVER), PK_CENTER);
      }
      break;
    }
    case PK_SETUP_PHONE:
      message(fb, NULL, pk_icon("phone"), 6, T(ADD_PHONE), for_panel() ? T(ADD_PHONE_PANEL) : T(ADD_PHONE_HELP));
      break;
    case PK_SETUP_TRYING:
      pk_say(buf, sizeof buf, TX_ADD_TRYING, su->ssid);
      message(fb, NULL, pk_icon("wifi-searching"), 6, T(WIFI_CONNECTING), buf);
      break;
    case PK_SETUP_DONE:
      setup_result(fb, su);
      // A failure is tried again from the page on the phone, which stays open: the detail says so.
      if (su->ok) one(fb, adding_leads() ? T(BUTTON_CONTINUE) : T(BUTTON_OK), B_PRIMARY, adding_leads() ? A_LINK : A_BACK, 0);
      break;
  }
}

// The networks around, for one to be picked here; the phone and a typed name are the other ways.
static void scr_nets(pk_fb_t *fb) {
  if (!heard.n && heard.looking) {
    message(fb, T(ADD_TITLE), pk_icon("wifi-searching"), 6, T(NETS_LOOKING), "");
    return;
  }
  int content = (heard.n + 3 + !heard.n) * ROW_STEP + LIST_END;
  list_begin(fb, content);
  int y = LIST_Y - scroll;
  if (!heard.n) row_in(fb, y, T(NETS_NOTHING), C(DIM), "wifi-off", C(DIM), NULL, 0, false, A_NONE, 0), y += ROW_STEP;
  for (int i = 0; i < heard.n; i++, y += ROW_STEP)
    row_in(fb, y, heard.list[i].ssid, C(PAPER), "wifi", heard.list[i].rssi < -85 ? C(DIM) : C(PAPER), NULL, 0, true, A_HEARD, i);
  row(fb, y, T(NETS_PHONE), "phone", NULL, 0, true, A_OPEN, S_WIFI_ADD);
  row(fb, y += ROW_STEP, T(NETS_OTHER), "plus", NULL, 0, true, A_OPEN, S_NET_NAME);
  if (heard.looking) row_in(fb, y += ROW_STEP, T(NETS_LOOKING), C(DIM), "reset", C(DIM), NULL, 0, false, A_NONE, 0);
  else row(fb, y += ROW_STEP, T(NETS_LOOK), "reset", NULL, 0, false, A_LOOK, 0);
  list_end(fb, content, T(ADD_TITLE));
}

// ---------------------------------------------------------------- the keyboard (design/keyboard.py)

// Ten keys side by side are half the size a finger needs, so the keyboard is one target: the finger lands anywhere on it,
// the key under it shows over the finger, sliding corrects it, and lifting it types. All a password may have is there.
static const char *const KEYS[][3] = {
    [K_LOWER] = {"qwertyuiop", "asdfghjkl", "zxcvbnm"},
    [K_UPPER] = {"QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"},
    [K_NUMBERS] = {"1234567890", "@#$%&*-+=", "!?.,_/:"},
    [K_SYMBOLS] = {"()[]{}<>\\|", "'\"`~^;", ""},
};
typedef enum { K_CHAR, K_SHIFT, K_ERASE, K_LEFT, K_SPACE, K_OK } kkind_t;
typedef struct { int x, y, w; kkind_t kind; char ch; } kkey_t;
#define KEYS_Y P(127)
#define KEY_H P(51)
#define KEY_GAP P(3)

// Key `i` of the page shown; false past the last. Each row takes the width the glass has at its height.
static bool key_get(int i, kkey_t *k) {
  for (int r = 0; r < 4; r++) {
    int x, w, y = KEYS_Y + r * (KEY_H + KEY_GAP);
    pk_span(&L, y, y + KEY_H, P(5) - P(12), &x, &w);
    if (r == 3) {
      int side = P(54);
      if (i == 0) *k = (kkey_t){x, y, side, K_LEFT, 0};
      if (i == 1) *k = (kkey_t){x + side + KEY_GAP, y, w - 2 * (side + KEY_GAP), K_SPACE, ' '};
      if (i == 2) *k = (kkey_t){x + w - side, y, side, K_OK, 0};
      return i < 3;
    }
    const char *s = KEYS[keys.page][r];
    int n = (int)strlen(s), side = r == 2 ? P(41) : 0, fit = r == 0 ? 10 : r == 1 ? 9 : 7;
    int kw = (w - 2 * (side ? side + KEY_GAP : 0) - (fit - 1) * KEY_GAP) / fit;
    if (i < n) {
      *k = (kkey_t){W / 2 - (n * (kw + KEY_GAP) - KEY_GAP) / 2 + i * (kw + KEY_GAP), y, kw, K_CHAR, s[i]};
      return true;
    }
    i -= n;
    if (!side) continue;
    if (i == 0) *k = (kkey_t){x, y, side, K_SHIFT, 0};
    if (i == 1) *k = (kkey_t){x + w - side, y, side, K_ERASE, 0};
    if (i < 2) return true;
    i -= 2;
  }
  return false;
}

static int key_near(int x, int y) {
  int best = -1, best_d = 0;
  kkey_t k;
  for (int i = 0; key_get(i, &k); i++) {
    int dx = x < k.x ? k.x - x : x >= k.x + k.w ? x - (k.x + k.w - 1) : 0;
    int dy = y < k.y ? k.y - y : y >= k.y + KEY_H ? y - (k.y + KEY_H - 1) : 0, d = dx * dx + dy * dy;
    if (best < 0 || d < best_d) best = i, best_d = d;
  }
  return best;
}

static char *key_text(size_t *room) {
  if (screen == S_PANEL_KEYS) return *room = sizeof keys.url - 1, keys.url;
  *room = screen == S_NET_NAME ? sizeof keys.ssid - 1 : sizeof keys.pass - 2;  // 64 is only for a key in hexadecimal
  return screen == S_NET_NAME ? keys.ssid : keys.pass;
}

static bool key_ready(void) {
  if (screen == S_PANEL_KEYS) return keys.url[0];
  if (screen == S_NET_NAME) return keys.ssid[0];
  size_t n = strlen(keys.pass);
  return n >= 8 || (!n && keys.typed);  // a typed network may be open
}

static void join_now(void) {
  if (host && host->wifi_join) host->wifi_join(keys.ssid, keys.open ? "" : keys.pass, keys.typed);
  go(S_JOIN);
}

static void panel_typed(uint32_t now) {
  pk_tx_t why = TX_NONE;
  keys.wrong = !host->panel_use(keys.url, &why);
  if (keys.wrong) show_toast(TX_TOAST_ADDRESS, "warning", now);
  else link_next();
}

static bool key_erase(void) {
  size_t room;
  char *s = key_text(&room);
  size_t n = strlen(s);
  if (n) s[n - 1] = 0;
  return n > 0;
}

// What lifting the finger from key `k` does; false when nothing.
static bool key_do(const kkey_t *k, uint32_t now) {
  size_t room;
  char *s = key_text(&room);
  size_t n = strlen(s);
  switch (k->kind) {
    case K_CHAR:
    case K_SPACE:
      if (n >= room) return false;
      s[n] = k->kind == K_SPACE && screen == S_PANEL_KEYS ? '.' : k->ch, s[n + 1] = 0;  // an address has no space, and many dots
      if (keys.page == K_UPPER && !keys.locked) keys.page = K_LOWER;
      return true;
    case K_ERASE: return key_erase();
    case K_LEFT: keys.page = keys.page <= K_UPPER ? K_NUMBERS : K_LOWER, keys.locked = false; return true;
    case K_SHIFT:
      if (keys.page >= K_NUMBERS) keys.page = keys.page == K_NUMBERS ? K_SYMBOLS : K_NUMBERS;
      else if (keys.page == K_LOWER) keys.page = K_UPPER, keys.locked = false, keys.shifted = now;
      else if (!keys.locked && now - keys.shifted < 400) keys.locked = true;
      else keys.page = K_LOWER, keys.locked = false;
      return true;
    case K_OK:
      if (!key_ready()) return false;
      if (screen == S_PANEL_KEYS) panel_typed(now);
      else if (screen == S_NET_NAME) go(S_NET_PASS);
      else join_now();
      return true;
  }
  return false;
}

// Held, erase goes on by itself.
static void key_step(uint32_t now) {
  kkey_t k;
  if (!keys.down || !typing() || !key_get(keys.at, &k) || k.kind != K_ERASE || (int32_t)(now - keys.again) < 0) return;
  key_erase(), keys.again = now + 90, touch.held = true;
}

static bool on_keys(int y) { return typing() && y >= KEYS_Y - KEY_GAP; }

static void key_touch(bool down, int x, int y, uint32_t now) {
  if (down) {
    int at = key_near(x, y);
    if (!keys.down || at != keys.at) keys.again = now + 500;
    keys.down = true, keys.at = at;
    return;
  }
  kkey_t k;
  keys.down = false;
  if (touch.held || !key_get(keys.at, &k)) return;  // held erase: done already
  if (key_do(&k, now) && sounds_on) play(PK_SOUND_CLICK);
}

static void scr_keys(pk_fb_t *fb) {
  char buf[96], cut[96];
  bool url = screen == S_PANEL_KEYS, name = url || screen == S_NET_NAME;
  const pk_font_t *f = FONT(17_600);
  int x, w, y = P(59), h = P(53), eye = name ? 0 : P(45);
  const pk_art_t *a = pk_icon("back");
  pk_art(fb, a, W / 2 - 9, P(10), 2, C(PAPER));
  target(W / 2 - P(60), 0, P(120), P(56), A_BACK, 0);
  const char *head = url ? keys.wrong ? T(KEYS_ADDRESS_LIKE) : T(KEYS_ADDRESS) : name ? T(KEYS_NAME) : pk_say(buf, sizeof buf, TX_KEYS_PASSWORD, keys.ssid);
  int hx, hw;
  pk_span(&L, P(34), P(50), P(5) - P(12), &hx, &hw);
  pk_text(fb, fit(cut, sizeof cut, head, FONT(14_500), hw), W / 2, P(46), FONT(14_500), url && keys.wrong ? C(ORANGE) : C(SILVER), PK_CENTER);
  // The field: the end of what was typed, where the person is writing.
  pk_span(&L, y, y + h, 0, &x, &w);
  pk_notched(fb, x, y, w, h, C(GRAPHITE), 6);
  size_t room_;
  const char *s = key_text(&room_);
  int at = x + P(15), room = w - P(15) - P(12) - eye, base = y + h / 2 + P(6), n = (int)strlen(s);
  if (!n) {
    pk_text(fb, url ? T(KEYS_TYPE_ADDRESS) : name ? T(KEYS_TYPE_NAME) : T(KEYS_TYPE_PASSWORD), at + P(7), base, FONT(16_500), C(DIM), PK_LEFT);
  } else if (keys.hidden && !name) {
    int dot = P(6), step = P(10), last = pk_text_width(s + n - 1, f), dots = n - 1;
    if (dots * step + last > room) dots = (room - last) / step;
    for (int i = 0; i < dots; i++) pk_rect(fb, at + i * step, y + (h - dot) / 2, dot, dot, C(PAPER));
    pk_text(fb, s + n - 1, at + dots * step, base, f, C(PAPER), PK_LEFT), at += dots * step + last;
  } else {
    int over = pk_text_width(s, f) - room;
    if (over > 0) {
      int dots = pk_text_width("…", f);
      s += pk_text_fits(s, f, over + dots - 2);  // all of this has to go, and then letter by letter
      while (pk_text_width(s, f) > room - dots) s++;
      pk_text(fb, "…", at, base, f, C(DIM), PK_LEFT), at += dots;
    }
    pk_text(fb, s, at, base, f, C(PAPER), PK_LEFT), at += pk_text_width(s, f);
  }
  pk_rect(fb, at + P(2), y + (h - P(23)) / 2, P(2), P(23), C(YELLOW));
  if (eye) {
    int side = ICON * D(2);
    pk_art(fb, pk_icon("eye"), x + w - P(15) - side, y + (h - side) / 2 + D(2), D(2), keys.hidden ? C(SILVER) : C(YELLOW));
    target(x + w - TOUCH, y, TOUCH, h, A_EYE, 0);
  }
  kkey_t k, over = {0};
  bool ready = key_ready();
  for (int i = 0; key_get(i, &k); i++) {
    bool on = keys.down && keys.at == i, up = k.kind == K_SHIFT && keys.page == K_UPPER;
    uint16_t bg = on || up ? C(RAISED) : C(GRAPHITE), fg = up ? C(YELLOW) : k.kind == K_CHAR ? C(PAPER) : C(SILVER);
    if (k.kind == K_OK) bg = !ready ? C(GRAPHITE) : on ? C(SILVER) : C(YELLOW), fg = ready ? C(LEAD) : C(DIM);
    pk_notched(fb, k.x, k.y, k.w, KEY_H, bg, 3);
    if (on && k.kind == K_CHAR) over = k;
    const char *art = k.kind == K_ERASE ? "erase" : k.kind == K_OK ? "check" : k.kind == K_SHIFT && keys.page <= K_UPPER ? keys.locked ? "shift-lock" : "shift" : NULL;
    char one[2] = {k.ch, 0};
    const char *t = k.kind == K_CHAR ? one : k.kind == K_SPACE ? url ? "." : T(KEYS_SPACE) : k.kind == K_SHIFT ? keys.page == K_NUMBERS ? "#+=" : "123" : keys.page <= K_UPPER ? "123" : "abc";
    int side = ICON * D(2);
    if (art) pk_art(fb, pk_icon(art), k.x + (k.w - side) / 2, k.y + (KEY_H - side) / 2, D(2), fg);
    else pk_text(fb, t, k.x + k.w / 2, k.y + KEY_H / 2 + (k.kind == K_CHAR ? P(7) : P(5)), k.kind == K_CHAR ? FONT(19_650) : FONT(14_600), fg, PK_CENTER);
  }
  if (!over.w) return;
  int bw = P(69), bh = P(76), bx = over.x + over.w / 2 - bw / 2, by = over.y - bh - P(5), g = P(3), left, wide;
  pk_span(&L, by, by + bh, P(5) - P(12), &left, &wide);  // whole on the glass, beside the edge
  if (bx < left) bx = left;
  if (bx + bw > left + wide) bx = left + wide - bw;
  char one[2] = {over.ch, 0};
  pk_notched(fb, bx - g, by - g, bw + 2 * g, bh + 2 * g, C(BLACK), 6);
  pk_notched(fb, bx, by, bw, bh, C(YELLOW), 6);
  pk_text(fb, one, bx + bw / 2, by + bh / 2 + P(14), FONT(38_700), C(LEAD), PK_CENTER);
}

// Trying the network that was picked or typed here, and how it went.
static void scr_join(pk_fb_t *fb, const pk_ui_status_t *st) {
  const pk_setup_t *su = &st->setup;
  char buf[192];
  if (su->phase != PK_SETUP_DONE) {
    title_bar(fb, T(ADD_TITLE), false, NULL);
    message(fb, NULL, pk_icon("wifi-searching"), 6, T(WIFI_CONNECTING), keys.open ? keys.ssid : pk_say(buf, sizeof buf, TX_ADD_TRYING, keys.ssid));
    return;
  }
  setup_result(fb, su);
  one(fb, su->ok ? T(BUTTON_OK) : T(BUTTON_RETRY), B_PRIMARY, A_BACK, 0);
}

bool pk_ui_key_spot(const char *key, int *x, int *y) {
  static const char *const NAMED[] = {[K_SHIFT] = "shift", [K_ERASE] = "erase", [K_LEFT] = "left", [K_SPACE] = "space", [K_OK] = "ok"};
  kkey_t k;
  for (int i = 0; typing() && key_get(i, &k); i++)
    if (k.kind == K_CHAR ? key[0] == k.ch && !key[1] : !strcmp(key, NAMED[k.kind])) return *x = k.x + k.w / 2, *y = k.y + KEY_H / 2, true;
  return false;
}

// A time setting in words: "30 s", "2 min", "1 h", "Never".
static void opt_words(char *out, size_t n, int secs) {
  if (!secs) snprintf(out, n, "%s", T(VALUE_NEVER));
  else if (secs < 60) snprintf(out, n, "%d s", secs);
  else if (secs < 3600) snprintf(out, n, "%d min", secs / 60);
  else snprintf(out, n, "%d h", secs / 3600);
}

// The place of `value` among the choices, or -1.
static int opt_index(const int *opts, int n, int value) {
  for (int i = 0; i < n; i++)
    if (opts[i] == value) return i;
  return -1;
}

// Minus and plus: at the bottom of a square screen, beside the value on a round one, where it is widest.
static void steps(pk_fb_t *fb, bool less, bool more, int step) {
  int x = MARGIN, w = W - 2 * MARGIN, y = ALT(P(171), P(161)), bw = (w - GAP) / 2;
  if (L.round) pk_span(&L, y, y + TOUCH, P(10), &x, &w), bw = TOUCH;
  button(fb, x, y, bw, NULL, less ? B_SECONDARY : B_DISABLED, "minus", A_STEP, -step);
  button(fb, x + w - bw, y, bw, NULL, more ? B_SECONDARY : B_DISABLED, "plus", A_STEP, step);
}

// The icon and the value in pixel type of a screen that sets one thing.
static void setting_head(pk_fb_t *fb, const char *title, const char *icon, const char *value, uint16_t icon_color) {
  title_bar(fb, title, true, NULL);
  art_mid(fb, pk_icon(icon), ALT(P(50), P(82)), D(6), icon_color);
  pk_ptext(fb, value, W / 2, ALT(P(108), P(172)), ALT(D(4), P(6)), C(PAPER), PK_CENTER);
}

// Picking one of a few times: the design system's level screen (Brilho), with the time in pixel type and one segment
// per choice; minus and plus step through them, "Never" last.
static void option_screen(pk_fb_t *fb, const char *title, const char *icon, const int *opts, int n, int value) {
  char v[16];
  opt_words(v, sizeof v, value);
  for (char *p = v; *p; p++)
    if (*p >= 'a' && *p <= 'z') *p = (char)(*p - 32);  // the pixel type is capitals
  int i = opt_index(opts, n, value);
  setting_head(fb, title, icon, v, C(YELLOW));
  choices(fb, P(150), i, n);
  steps(fb, i > 0, i < n - 1, 1);
}

static void level_screen(pk_fb_t *fb, const char *title, const char *icon, int value, uint16_t icon_color) {
  char v[8];
  snprintf(v, sizeof v, "%d%%", value);
  setting_head(fb, title, icon, v, icon_color);
  progress(fb, P(150), (value + 5) / 10, 10, C(YELLOW), P(3));
  steps(fb, true, true, 10);
}

// The person has no dashboard: the phone is taken to how to have one.
static void scr_no_panel(pk_fb_t *fb) {
  char url[64];
  title_bar(fb, T(LINK_CREATE_TITLE), true, NULL);
  snprintf(url, sizeof url, "https://%s", T(LINK_CREATE_WHERE));
  int y = scan_me(fb, url, ALT(P(34), P(76)));
  pk_text(fb, T(LINK_CREATE), W / 2, y + P(22), FONT(15_600), C(PAPER), PK_CENTER);
  pk_text(fb, T(LINK_CREATE_WHERE), W / 2, y + P(41), FONT(14_500), C(SILVER), PK_CENTER);
}

// An address without its https://.
static const char *panel_name(const char *url) {
  const char *at = strstr(url, "://");
  return at ? at + 3 : url;
}

static screen_t new_panel(void) { return room_for_keys() && host->panel_use ? S_PANEL_NEW : S_WIFI_ADD; }

// The dashboards where this gadget was linked, like the networks of the Wi-Fi: the one in use first, and a new one last.
static void scr_panels(pk_fb_t *fb, const pk_ui_status_t *st) {
  char at[96], count[16];
  int n = 0;
  while (host && host->panel && host->panel(n, at, sizeof at)) n++;
  int content = (n + 1) * ROW_STEP + LIST_END;
  list_begin(fb, content);
  int y = LIST_Y - scroll;
  bool used = st->cloud.state != PK_CLOUD_NONE;
  for (int i = 0; i < n; i++, y += ROW_STEP) {
    bool on = used && !i, going = on && st->cloud.state == PK_CLOUD_CONNECTING, linked = on && !going && st->cloud.linked;
    host->panel(i, at, sizeof at);
    row_in(fb, y, panel_name(at), C(PAPER), linked ? "check" : "cloud", linked || going ? C(YELLOW) : on ? C(ORANGE) : C(SILVER), NULL, 0, true, on ? A_OPEN : A_PANEL, on ? (int)S_CLOUD : i);
  }
  if (n < PK_PANELS_MAX) {
    row(fb, y, T(PANELS_NEW), "plus", NULL, 0, true, A_OPEN, new_panel());
  } else {
    pk_say(count, sizeof count, TX_WIFI_COUNT, PK_NUM(n), PK_NUM(PK_PANELS_MAX));
    row_in(fb, y, T(PANELS_FULL), C(DIM), "plus", C(DIM), count, C(DIM), false, A_NONE, 0);
  }
  list_end(fb, content, T(CLOUD_TITLE));
}

// One that is kept: going back to it asks for no code while the gadget is still in that account.
static void scr_panel(pk_fb_t *fb) {
  title_bar(fb, T(CLOUD_TITLE), true, NULL);
  art_mid(fb, pk_icon("cloud"), ALT(P(44), P(84)), D(5), C(DIM));
  int y = ALT(P(110), P(166)), lines = wrapped_mid(fb, panel_name(panel_pick), y, 2, FONT(18_650), C(PAPER), P(22));
  pk_text(fb, T(PANELS_SAVED), W / 2, y + lines * P(22), FONT(14_500), C(SILVER), PK_CENTER);
  pair(fb, (btn_t){T(NETWORK_FORGET_SHORT), B_DANGER, A_PANEL_FORGET, 0}, (btn_t){T(NETWORK_CONNECT), B_PRIMARY, A_PANEL_USE, 0});
}

static void scr_panel_new(pk_fb_t *fb) {
  int y = LIST_Y;
  row(fb, y, T(NETS_PHONE), "phone", NULL, 0, true, A_OPEN, S_WIFI_ADD);
  row(fb, y + ROW_STEP, T(PANELS_TYPE), "plus", NULL, 0, true, A_OPEN, S_PANEL_KEYS);
  title_bar(fb, T(PANELS_NEW_TITLE), true, NULL);
}

static bool trying_again(uint32_t now);
static void mark_going(pk_fb_t *fb, int y, int dot, uint32_t now);
static void scr_cloud(pk_fb_t *fb, const pk_ui_status_t *st, uint32_t now) {
  const pk_cloud_t *cl = &st->cloud;
  char buf[128];
  if (cl->state == PK_CLOUD_PAIRED && link_.fresh) {
    title_bar(fb, T(LINK_DONE_TITLE), false, NULL);
    art_mid(fb, pk_icon("check"), ALT(P(38), P(78)), D(6), C(YELLOW));
    pk_text(fb, T(LINK_DONE), W / 2, ALT(P(118), P(166)), ALT(FONT(19_650), FONT(22_650)), C(PAPER), PK_CENTER);
    pk_say(buf, sizeof buf, TX_CLOUD_ACCOUNT, cl->owner);
    wrapped_mid(fb, buf, ALT(P(142), P(192)), 1, FONT(15_500), C(SILVER), P(20));
    one(fb, T(BUTTON_BEGIN), B_PRIMARY, A_START, 0);
    return;
  }
  title_bar(fb, link_.starting ? T(LINK_STEP_2) : T(CLOUD_TITLE), true, NULL);
  const pk_font_t *head = ALT(FONT(18_650), FONT(19_650));
  switch (cl->state) {
    case PK_CLOUD_NONE:
      art_mid(fb, &pk_logo, ALT(P(38), P(80)), D(5), C(PAPER));
      pk_text(fb, T(LINK_ASK), W / 2, ALT(P(112), P(158)), head, C(PAPER), PK_CENTER);
      wrapped_mid(fb, T(LINK_ASK_HELP), ALT(P(134), P(182)), 2, FONT(14_500), C(SILVER), ALT(P(18), P(20)));
      pair(fb, (btn_t){T(LINK_NO), B_SECONDARY, A_OPEN, S_NO_PANEL}, (btn_t){T(LINK_YES), B_PRIMARY, A_OPEN, new_panel()});
      break;
    case PK_CLOUD_OFFLINE:
      message(fb, NULL, pk_icon("wifi-off"), 6, T(CLOUD_OFFLINE), T(CLOUD_OFFLINE_HELP));
      break;
    case PK_CLOUD_CONNECTING:
      message(fb, NULL, NULL, 0, T(WIFI_CONNECTING), cl->host);
      mark_going(fb, ALT(P(56), P(94)), D(5), now);
      break;
    case PK_CLOUD_FAILED:
      if (no_net(st)) {
        message(fb, NULL, pk_icon("wifi"), 6, T(NO_INTERNET_HEAD), pk_say(buf, sizeof buf, TX_NO_INTERNET_WHY, st->ssid));
        break;
      }
      // No answer: is the address right? Any other reason is told as it is.
      bool busy = trying_again(now), silent = cl->why.id == TX_CLOUD_SILENT;
      art_mid(fb, pk_icon("warning"), ALT(P(38), P(80)), silent ? D(5) : D(4), C(ORANGE));
      pk_text(fb, silent ? T(LINK_SILENT) : T(CLOUD_FAILED), W / 2, ALT(silent ? P(112) : P(100), P(158)), head, C(PAPER), PK_CENTER);
      if (silent) {
        char hb[56];
        const pk_font_t *f = FONT(14_600);
        pk_text(fb, T(LINK_SILENT_HELP), W / 2, ALT(P(134), P(182)), FONT(14_500), C(SILVER), PK_CENTER);
        pk_text(fb, fit(hb, sizeof hb, cl->host, f, W - 2 * MARGIN), W / 2, ALT(P(152), P(202)), f, C(YELLOW), PK_CENTER);
      } else {
        wrapped_mid(fb, pk_note_words(&cl->why, buf, sizeof buf), ALT(P(122), P(182)), 3, FONT(14_500), C(SILVER), ALT(P(18), P(20)));
      }
      pair(fb, (btn_t){T(LINK_ADDRESS), B_SECONDARY, A_OPEN, new_panel()}, (btn_t){T(BUTTON_RETRY), busy ? B_DISABLED : B_PRIMARY, A_AGAIN, 0});
      break;
    case PK_CLOUD_PAIRED:
      if (cl->name[0]) pk_say(buf, sizeof buf, TX_CLOUD_ACCOUNT_NAME, cl->owner, cl->name);
      else pk_say(buf, sizeof buf, TX_CLOUD_ACCOUNT, cl->owner);
      message(fb, NULL, pk_icon("check"), 6, T(CLOUD_LINKED), buf);
      pk_text(fb, cl->host, W / 2, ALT(P(222), P(306)), FONT(14_500), C(DIM), PK_CENTER);
      break;
    case PK_CLOUD_UNPAIRED:
      if (!cl->code[0]) {
        message(fb, NULL, NULL, 0, T(CLOUD_ASKING), cl->host);
        mark_going(fb, ALT(P(56), P(94)), D(5), now);
        break;
      }
      // The phone's camera opens the dashboard with the code in it; the numbers are for who types.
      char at[96] = "", url[112];
      if (host && host->dashboard) host->dashboard(at, sizeof at);
      snprintf(url, sizeof url, "%s/g/%s", at, cl->code);
      int y = scan_me(fb, url, ALT(P(34), P(76)));
      snprintf(buf, sizeof buf, "%.3s %.3s", cl->code, cl->code + 3);
      pk_ptext(fb, buf, W / 2, y + P(9), D(3), C(YELLOW), PK_CENTER);
      pk_text(fb, fit(buf, sizeof buf, cl->host, FONT(14_500), ALT(W - 2 * MARGIN, P(150))), W / 2, y + ALT(P(48), P(52)), FONT(14_500), C(SILVER), PK_CENTER);
      break;
  }
}

// ---------------------------------------------------------------- updates

// "1,2 MB" / "850 KB"
static void size_words(char *out, size_t n, int bytes) {
  if (bytes >= 1000 * 1000) snprintf(out, n, "%d%s%d MB", bytes / 1000000, T(DECIMAL), bytes / 100000 % 10);
  else snprintf(out, n, "%d KB", (bytes + 999) / 1000);
}

// Who or what a screen is about, small, over its title: an icon and a few words. On the left, or centered on a round
// screen.
static void kicker(pk_fb_t *fb, const char *icon, uint16_t icon_color, const char *text, uint16_t color, int y) {
  char buf[160];
  int side = ICON * D(2), gap = P(8), x = MARGIN, room = W - 2 * MARGIN;
  if (L.round) pk_span(&L, P(84), P(110), 0, &x, &room);
  text = fit(buf, sizeof buf, text, FONT(14_500), room - side - gap);
  if (L.round) x = W / 2 - (side + gap + pk_text_width(text, FONT(14_500))) / 2;
  pk_art(fb, pk_icon(icon), x, y, D(2), icon_color);
  pk_text(fb, text, x + side + gap, y + P(14), FONT(14_500), color, PK_LEFT);
}

// The design system's screens 15 (Versão nova) and 16 (Atualizando): design/build.py scr_update_found and
// scr_updating. A failure keeps screen 15's layout, with what happened in place of the version.
static void scr_update(pk_fb_t *fb, const pk_ui_status_t *st) {
  const pk_cloud_t *cl = &st->cloud;
  char buf[160], size[16];
  switch (cl->update) {
    case PK_UPDATE_AVAILABLE:
    case PK_UPDATE_FAILED: {
      title_bar(fb, T(UPDATE_TITLE), true, NULL);
      // Failed now, or this very version started before and did not work (the gadget went back).
      bool tried = !strcmp(cl->rolled_back, cl->update_version);
      bool failed = cl->update == PK_UPDATE_FAILED || tried;
      kicker(fb, failed ? "error" : "update", failed ? C(RED) : C(YELLOW), tried ? T(UPDATE_DID_NOT_START)
             : failed ? T(UPDATE_NOT_DONE) : T(UPDATE_NEW), failed ? C(RED) : C(SILVER), ALT(P(50), P(88)));
      int x, w, head = ALT(P(96), P(142)), text = failed ? head : ALT(P(122), P(176)), step = ALT(P(20), P(22));
      pk_span(&L, ALT(0, P(100)), ALT(0, P(250)), 0, &x, &w);
      pk_anchor_t at = ALT(PK_LEFT, PK_CENTER);
      if (failed) {
        if (tried) pk_say(buf, sizeof buf, TX_UPDATE_WENT_BACK, cl->update_version, st->version);
        else pk_note_words(&cl->update_why, buf, sizeof buf);
      } else {
        snprintf(buf, sizeof buf, "Pockon %s", cl->update_version);
        pk_text(fb, buf, ALT(x, W / 2), head, ALT(FONT(19_650), FONT(22_650)), C(PAPER), at);
        size_words(size, sizeof size, cl->update_size);
        int secs = cl->update_size / 100000 + 15;  // about 100 KB a second over Wi-Fi, and the restart
        if (secs < 90) pk_say(buf, sizeof buf, TX_UPDATE_MINUTE, st->version, size);
        else pk_say(buf, sizeof buf, TX_UPDATE_MINUTES, st->version, size, PK_NUM((secs + 59) / 60));
      }
      wrapped(fb, buf, x, text, w, ALT(FONT(15_500), FONT(16_500)), C(SILVER), step, at);
      pair(fb, (btn_t){T(BUTTON_LATER), B_SECONDARY, A_BACK, 0},
           (btn_t){failed ? T(BUTTON_RETRY) : T(BUTTON_UPDATE), cl->state == PK_CLOUD_OFFLINE ? B_DISABLED : B_PRIMARY, A_UPDATE, 0});
      break;
    }
    case PK_UPDATE_DOWNLOADING:
    case PK_UPDATE_RESTARTING: {
      bool done = cl->update == PK_UPDATE_RESTARTING;
      int pct = done ? 100 : cl->update_pct;
      title_bar(fb, T(UPDATE_UPDATING), false, NULL);
      art_mid(fb, pk_icon("update"), ALT(P(48), P(86)), D(6), C(YELLOW));
      snprintf(buf, sizeof buf, "%d%%", pct);
      pk_ptext(fb, buf, W / 2, ALT(P(112), P(172)), ALT(D(4), P(6)), C(PAPER), PK_CENTER);
      progress(fb, P(150), pct * 25 / 100, 25, C(YELLOW), P(2));
      if (done) snprintf(buf, sizeof buf, "%s", T(UPDATE_RESTARTING));
      else pk_say(buf, sizeof buf, TX_UPDATE_DOWNLOADING, cl->update_version);
      pk_text(fb, buf, W / 2, ALT(P(188), P(250)), FONT(15_600), C(PAPER), PK_CENTER);
      if (done) pk_say(buf, sizeof buf, TX_UPDATE_CHECKED, cl->update_version);
      else snprintf(buf, sizeof buf, "%s", T(UPDATE_KEEP_ON));
      pk_text(fb, buf, W / 2, ALT(P(210), P(274)), FONT(14_500), C(DIM), PK_CENTER);
      break;
    }
    case PK_UPDATE_NONE:
      title_bar(fb, T(UPDATE_TITLE), true, NULL);
      if (cl->rolled_back[0]) {
        pk_say(buf, sizeof buf, TX_UPDATE_BACK_HELP, st->version);
        char head[48];
        pk_say(head, sizeof head, TX_UPDATE_BAD_VERSION, cl->rolled_back);
        message(fb, NULL, pk_icon("error"), 6, head, buf);
      } else if (cl->state == PK_CLOUD_NONE) {
        message(fb, NULL, pk_icon("update"), 6, T(LINK_CARD), T(UPDATE_NO_PANEL_HELP));
      } else if (cl->state == PK_CLOUD_OFFLINE) {
        message(fb, NULL, pk_icon("wifi-off"), 6, T(CLOUD_OFFLINE), T(UPDATE_OFFLINE_HELP));
      } else {
        pk_say(buf, sizeof buf, TX_UPDATE_NONE_HELP, st->version);
        message(fb, NULL, pk_icon("check"), 6, T(UPDATE_NONE), buf);
      }
      break;
  }
}

// ---------------------------------------------------------------- find the gadget

// The dashboard asked to find this gadget: it rings at full volume until a touch, a button, the dashboard's Stop or
// two minutes. The screen says who asked and how to stop.
#define FIND_FOR_MS 120000
#define FIND_RING_MS 1000
static struct {
  bool on;
  char id[40], by[33], done[40];  // `done`: the last request stopped here, never started again
  uint32_t since, rung;
} find;

static void find_stop(const char *how) {
  if (!find.on) return;
  find.on = false;
  snprintf(find.done, sizeof find.done, "%s", find.id);
  if (how && host && host->cloud_found) host->cloud_found(find.id, how);
  if (screen == S_FIND) back();
}

static void find_check(const pk_cloud_t *cl, uint32_t now) {
  if (find.on && strcmp(cl->find_id, find.id)) find_stop(NULL);  // stopped from the dashboard
  if (!find.on && cl->find_id[0] && strcmp(cl->find_id, find.done)) {
    find.on = true, find.since = now, find.rung = now - FIND_RING_MS;
    snprintf(find.id, sizeof find.id, "%s", cl->find_id);
    snprintf(find.by, sizeof find.by, "%s", cl->find_by);
    if (screen != S_FIND) go(S_FIND);
  }
  if (!find.on) return;
  if (now - find.since >= FIND_FOR_MS) return find_stop("timeout");
  if (now - find.rung >= FIND_RING_MS) {
    find.rung = now;
    play(PK_SOUND_FIND);
  }
}

static void scr_find(pk_fb_t *fb, uint32_t now) {
  title_bar(fb, T(FIND_TITLE), false, NULL);
  bool lit = (now - find.since) / 500 % 2 == 0;  // the bell blinks with the ringing
  art_mid(fb, pk_icon("bell"), ALT(P(52), P(88)), D(6), lit ? C(YELLOW) : C(DIM));
  pk_text(fb, T(FIND_HERE), W / 2, ALT(P(132), P(178)), ALT(FONT(18_650), FONT(22_650)), C(PAPER), PK_CENTER);
  char buf[96];
  pk_say(buf, sizeof buf, TX_FIND_BY, find.by[0] ? find.by : T(FIND_SOMEONE));
  wrapped_mid(fb, buf, ALT(P(158), P(208)), 3, ALT(FONT(15_500), FONT(16_500)), C(SILVER), ALT(P(20), P(22)));
  pk_text(fb, T(FIND_STOP), W / 2, ALT(P(222), P(290)), FONT(15_600), C(YELLOW), PK_CENTER);
}

// ---------------------------------------------------------------- notices and approvals (docs/notices.md)

// What waits for the person is in one queue, whoever sent it. One comes to the screen when the person is free, over Home,
// the apps or a dark screen, lit and with one sound (an urgent one rings three times), and the next follows it. In the
// middle of something they are only told, in a band at the bottom. Finding the gadget and a talk go first.
#define URGENT_RINGS 3
#define URGENT_EVERY_MS 4000
#define USING_MS 30000    // without a touch for this long, the person is no longer in the middle of it
#define ONE_SOUND_MS 2000 // what comes together sounds once
#define BAND_MS 6000
#define FOLLOWS_MS 15000  // the next question of a series, after the answer to the one before

static bool in_use(uint32_t now) {
  if (lit != PK_SCREEN_ON || !used_once || now - last_use >= USING_MS) return false;
  if (screen == S_PAGER) return !page && home_plug >= 0;
  return screen != S_MESSAGE && screen != S_LOCK && screen != S_NOTICES;
}

static void note_sound(pk_queued_t *q, uint32_t now) {
  int rank = pk_queue_rank(q);
  if (rang.ever && now - rang.at < ONE_SOUND_MS && rank >= rang.rank) return;
  rang.ever = true, rang.at = now, rang.rank = rank, q->rings++, q->rang = now;
  if (q->own) play_clip(&q->clip);
  else play(pk_queue_waits(q) ? PK_SOUND_ASK : PK_SOUND_NOTICE);
}

static void message_show(pk_queued_t *q, bool by_itself, uint32_t now) {
  shown.q = q, shown.on = true, shown.seq = q->seq, shown.by_itself = by_itself, shown.whole = false, shown.step = FILE_CARD, shown.since = now;
  scroll = 0, band.q = NULL;
}
// The one on the screen is over: the next takes its place, or what was there before comes back.
static bool message_next(uint32_t now) {
  shown.on = false;
  pk_queued_t *q = shown.by_itself ? pk_queue_next(NULL) : NULL;
  if (!q) return back(), false;
  message_show(q, true, now), focus.at.on = false, focus.first = focus.keys, pressed = -1;
  return true;
}

static bool plugin_gone(const char *id) {
  pk_plugin_info_t p;
  int i = pk_plugins_find(id);
  return i < 0 || !pk_plugins_get(i, &p) || p.state != PK_PLUGIN_ON;
}

// What the Assistant was asked for is ready while its screen is up: the answer comes there, and no other screen opens.
static bool answer_here(uint32_t now) {
  bool work = screen == S_WORK && depth && stack[depth - 1] == S_TALK;
  if (!(work || screen == S_TALK) || lit == PK_SCREEN_OFF || touch.down || slide.on || !host || !host->talk_read) return false;
  pk_queued_t *q = NULL;
  for (int i = 0; (q = pk_queue_at(i)); i++)
    if (!q->told && q->m.whole && !q->m.noptions) break;
  if (!q) return false;
  if (!work && tk.state == PK_TALK_DONE && now - talk.ended < 5000) return true;  // the one before is still being read
  char id[sizeof q->m.id];
  memcpy(id, q->m.id, sizeof id);
  q->told = true, message_show(q, false, now), message_done(-1);
  if (work) back();
  talk = (typeof(talk)){0}, scroll = 0;
  host->talk_read(id, volume && !quiet);
  return true;
}

static void message_check(const pk_cloud_t *cl, uint32_t now) {
  if (find.on || talk_busy()) return;  // a talk ends first
  if (!synced || heard_rev != cl->messages_rev) synced = true, heard_rev = cl->messages_rev, pk_queue_sync(host ? host->message : NULL);
  pk_queue_clean(plugin_gone);
  if (answer_here(now)) return;
  if (screen == S_MESSAGE && !(shown.on && still(shown.q, shown.seq))) {  // it left while on screen
    bool was_ask = shown.on && shown.q->m.ask;
    if (!message_next(now) && was_ask) show_toast(TX_TOAST_APPROVAL_OVER, "check", now);
  }
  if (band.q && (!still(band.q, band.seq) || now - band.since >= BAND_MS || !in_use(now))) band.q = NULL;
  // The new ones: one sound for all that came together, the most important one's.
  pk_queued_t *first = NULL, *q;
  for (int i = 0; (q = pk_queue_at(i)); i++) {
    if (!q->told && !q->m.quiet && !first) first = q;
    q->told = true;
  }
  if (first && first->m.follows && answered_at && now - answered_at < FOLLOWS_MS && screen != S_MESSAGE && lit != PK_SCREEN_OFF && !touch.down) {
    message_show(first, true, now), go(S_MESSAGE);  // the next of the ones the person is answering: at once, in silence
    toast.until = 0;
    return;
  }
  if (first) {
    note_sound(first, now);
    if (in_use(now)) band.q = first, band.seq = first->seq, band.since = now;
    else pk_ui_wake(now);
  }
  for (int i = 0; (q = pk_queue_at(i)); i++)
    if (q->m.urgent && !q->later && q->rings < URGENT_RINGS && now - q->rang >= URGENT_EVERY_MS)
      q->rings++, q->rang = now, play(PK_SOUND_NOTICE);
  if (screen == S_MESSAGE || in_use(now) || (screen == S_NOTICES && lit != PK_SCREEN_OFF)) return;
  for (int i = 0; i < depth; i++)
    if (stack[i] == S_MESSAGE) return;  // the quick access is over it
  pk_plugin_info_t p;
  bool own = screen == S_PLUGIN_APP && pk_plugins_get(plug.i, &p);  // its own screen says what it waits for
  if (!(q = pk_queue_next(own ? p.id : NULL))) return;
  message_show(q, true, now), go(S_MESSAGE);
  toast.until = 0;  // a toast would cover its buttons
}

// The picture of who sent it: the plugin's icon, drawn or in pixels, or Pockon's mark.
static void note_picture(pk_fb_t *fb, const pk_queued_t *q, int x, int y, int side, uint16_t under) {
  const uint16_t *picture = pk_plugins_picture(plugin_of(q), side, under);
  if (picture) return pk_image(fb, x, y, side, side, picture);
  pk_plugin_info_t p;
  const pk_art_t *art = pk_plugins_get(plugin_of(q), &p) ? p.icon : &pk_logo;
  int dot = side / art->h;
  pk_art(fb, art, x + (side - art->w * dot) / 2, y + (side - art->h * dot) / 2, dot, C(PAPER));
}
static const char *note_title(const pk_queued_t *q, char *out, size_t n) { return pk_queue_title(q, T(NOTICES_MANY), out, n), out; }
// Under its title: who several are from, or its words.
static const char *note_text(const pk_queued_t *q, char *out, size_t n) {
  if (q->count > 1 && q->who[0]) return pk_queue_who(q, T(NOTICES_AND), out, n), out;
  return q->m.text;
}

// The two plates of the list and of Home: a picture, what it is, and a line under it.
static void scr_notices(pk_fb_t *fb) {
  int n = pk_queue_count();
  if (!n) return message(fb, T(NOTICES_TITLE), pk_app("notices"), 3, T(NOTICES_NONE), T(NOTICES_HELP));
  int content = n * ROW_STEP - (ROW_STEP - ROW_H) + LIST_END, side = P(34);
  list_begin(fb, content);
  for (int i = 0; i < n; i++) {
    const pk_queued_t *q = pk_queue_at(i);
    int y = LIST_Y + i * ROW_STEP - scroll, x, w;
    if (!q || y > H || y + ROW_H < LIST_Y || !row_place(y, &x, &w)) continue;
    uint16_t under = is_pressed(x, y) ? C(RAISED) : C(GRAPHITE);
    pk_notched(fb, x, y, w, ROW_H, under, 6);
    note_picture(fb, q, x + P(10), y + (ROW_H - side) / 2, side, under);
    char a[160], b[176], sub[176];
    int tx = x + P(54), room = w - P(54) - P(10);
    pk_text(fb, fit(b, sizeof b, note_title(q, a, sizeof a), FONT(15_600), room), tx, y + P(26), FONT(15_600), C(PAPER), PK_LEFT);
    const char *line = note_text(q, a, sizeof a);
    if (pk_queue_waits(q)) pk_say(sub, sizeof sub, TX_NOTICES_WAITS, q->who[0] ? q->who : q->m.from), line = sub;
    else if (!line[0]) line = q->m.from;
    pk_text(fb, fit(b, sizeof b, line, FONT(14_500), room), tx, y + P(46), FONT(14_500), pk_queue_waits(q) ? C(YELLOW) : C(SILVER), PK_LEFT);
    target(x, y, w, ROW_H, A_NOTE, pk_queue_place(q));
  }
  list_end(fb, content, T(NOTICES_TITLE));
}

static void draw_band(pk_fb_t *fb) {
  if (!band.q || !still(band.q, band.seq)) return;
  int x, w, y = ALT(P(176), P(212)), h = ALT(P(52), P(56)), side = P(30);
  char a[160], b[176];
  pk_span(&L, y, y + h, 0, &x, &w);
  pk_notched(fb, x, y, w, h, C(RAISED), 6);
  note_picture(fb, band.q, x + P(12), y + (h - side) / 2, side, C(RAISED));
  pk_text(fb, fit(b, sizeof b, note_title(band.q, a, sizeof a), FONT(16_600), w - P(54) - P(10)), x + P(54), y + h / 2 + P(6), FONT(16_600), C(PAPER), PK_LEFT);
  target(x, y, w, h, A_NOTE, -1);
}

// On Home: how many wait, and how many of them for a decision.
static void notes_card(pk_fb_t *fb, int y) {
  int x, w, h = ALT(P(62), P(66)), n = pk_queue_count(), waits = pk_queue_waiting(), dot = D(3);
  char v[48];
  pk_span(&L, y, y + h, ALT(0, P(22)), &x, &w);
  pk_notched(fb, x, y, w, h, is_pressed(x, y) ? C(RAISED) : C(GRAPHITE), 6);
  target(x, y, w, h, A_OPEN, S_NOTICES);
  pk_art(fb, pk_icon("bell"), x + P(16), y + (h - ICON * dot) / 2, dot, C(ORANGE));
  int up = y + (waits ? ALT(P(27), P(29)) : h / 2 + P(6));
  pk_text(fb, n == 1 ? T(NOTICES_ONE) : pk_say(v, sizeof v, TX_NOTICES_COUNT, PK_NUM(n)), x + P(58), up, FONT(16_600), C(PAPER), PK_LEFT);
  if (waits)
    pk_text(fb, waits == 1 ? T(NOTICES_DECIDE_ONE) : pk_say(v, sizeof v, TX_NOTICES_DECIDE, PK_NUM(waits)), x + P(58), y + ALT(P(48), P(50)), FONT(14_500), C(YELLOW), PK_LEFT);
}

// A plugin's: its icon, its name and who of it.
static void note_head(pk_fb_t *fb, const pk_queued_t *q, char *out, size_t n, int y) {
  int side = P(24), gap = P(8), x = MARGIN, room = W - 2 * MARGIN;
  char buf[160];
  snprintf(out, n, "%s%s%s", q->m.from, q->count == 1 && q->who[0] ? " · " : "", q->count == 1 ? q->who : "");
  if (L.round) pk_span(&L, P(78), P(102), 0, &x, &room);
  const char *text = fit(buf, sizeof buf, out, FONT(14_500), room - side - gap);
  if (L.round) x = W / 2 - (side + gap + pk_text_width(text, FONT(14_500))) / 2;
  y += ALT(0, P(4));
  if (y >= LIST_Y) note_picture(fb, q, x, y, side, C(BLACK));
  pk_text(fb, text, x + side + gap, y + P(17), FONT(14_500), C(SILVER), PK_LEFT);
}

static void ask_buttons(pk_fb_t *fb, const pk_msg_t *m) {
  char b[48], b2[48];
  int room = half_width(P(4)) - P(8);
  pair(fb, (btn_t){fit(b, sizeof b, m->options[0], FONT(18_650), room), B_SECONDARY, A_MSG, 0},
       (btn_t){fit(b2, sizeof b2, m->options[1], FONT(18_650), room), m->look == PK_LOOK_DANGER ? B_DANGER : B_PRIMARY, A_MSG, 1});
}

// A command, as it is, and under it what the service judged, never what the agent says of it. A tap shows all of it.
static void scr_command(pk_fb_t *fb, const pk_msg_t *m) {
  bool blocked = m->look == PK_LOOK_BLOCKED;
  char buf[sizeof m->code + 8], line[sizeof m->note];
  int x, w, y = blocked ? ALT(P(82), P(122)) : ALT(P(66), P(116)), h = blocked ? ALT(P(34), P(38)) : ALT(P(40), P(44));
  title_bar(fb, pk_t(blocked ? TX_MESSAGE_BLOCKED : TX_MESSAGE_APPROVE), false, NULL);
  if (blocked) art_mid(fb, pk_icon("shield"), ALT(P(38), P(78)), D(4), C(ORANGE));
  else pk_text(fb, fit(buf, sizeof buf, m->title, FONT(19_650), ALT(W - 2 * MARGIN, P(224))), W / 2, ALT(P(54), P(100)), FONT(19_650), C(PAPER), PK_CENTER);
  pk_span(&L, y, y + h, ALT(0, blocked ? P(20) : P(10)), &x, &w);
  pk_notched(fb, x, y, w, h, is_pressed(x, y) ? C(RAISED) : C(GRAPHITE), 6);
  bool cut = pk_text_width(m->code, FONT(15_600)) > w - P(20);
  pk_text(fb, fit(buf, sizeof buf, m->code, FONT(15_600), w - P(20)), W / 2, y + h / 2 + P(6), FONT(15_600), C(YELLOW), PK_CENTER);
  if (blocked) pk_text(fb, T(MESSAGE_BLOCKED_TITLE), W / 2, ALT(P(138), P(184)), FONT(17_600), C(PAPER), PK_CENTER);
  int ny = blocked ? ALT(P(157), P(206)) : ALT(P(130), P(188)), rows = blocked ? 1 : 2;
  const char *s = m->note;
  for (int i = 0; i < rows; i++, ny += P(20)) {
    size_t n = strcspn(s, "\n");
    snprintf(line, sizeof line, "%.*s", (int)n, s);
    s += n + (s[n] == '\n');
    // What is not on the card is said to be there: nobody approves half of a command thinking that it is all.
    const char *show = i == rows - 1 && !blocked && (cut || !line[0]) ? T(MESSAGE_WHOLE) : line;
    bool grave = !i && m->look == PK_LOOK_DANGER;
    pk_text(fb, fit(buf, sizeof buf, show, grave ? FONT(15_600) : FONT(15_500), ALT(W - 2 * MARGIN, P(200))), W / 2, ny, grave ? FONT(15_600) : FONT(15_500), grave ? C(ORANGE) : C(SILVER), PK_CENTER);
  }
  target(x, y, w, ALT(P(162), P(240)) - y, A_WHOLE, 0);
  ask_buttons(fb, m);
}

// A file that the agent made gets to the person (docs/computer.md): the card, the services they connected with the dashboard
// after them, and its address, which opens with their login only.
static void scr_file(pk_fb_t *fb, const pk_msg_t *m) {
  int last = m->noptions - 1, room = ALT(W - 2 * MARGIN, P(214));
  char b[176];
  if (shown.step == FILE_WHERE) {
    int content = last * ROW_STEP - (ROW_STEP - ROW_H) + LIST_END;
    list_begin(fb, content);
    for (int i = 1; i <= last; i++) {
      int y = LIST_Y + (i - 1) * ROW_STEP - scroll;
      if (i < last) row_two(fb, y, "send", C(YELLOW), m->options[i], C(PAPER), T(FILE_CONNECTED), C(SILVER), NULL, A_MSG, i);
      else row_in(fb, y, T(FILE_OPEN), C(PAPER), "cloud", C(YELLOW), NULL, 0, false, A_FILE, FILE_LINK);
    }
    return list_end(fb, content, T(FILE_WHERE));
  }
  scroll_max = scroll = 0;
  const char *name = fit(b, sizeof b, m->title, FONT(18_650), room);
  if (shown.step == FILE_LINK) {
    title_bar(fb, T(FILE_LINK), true, NULL);
    pk_text(fb, name, W / 2, ALT(P(62), P(108)), FONT(18_650), C(PAPER), PK_CENTER);
    int x, w, y = ALT(P(78), P(126)), h = ALT(P(56), P(58));
    pk_span(&L, y, y + h, ALT(0, P(8)), &x, &w);
    pk_notched(fb, x, y, w, h, C(GRAPHITE), 6);
    const char *path = strchr(m->code, '/');
    char host_[sizeof m->code];
    snprintf(host_, sizeof host_, "%.*s", path ? (int)(path - m->code) : (int)strlen(m->code), m->code);
    pk_text(fb, fit(b, sizeof b, host_, FONT(14_500), w - P(16)), W / 2, y + P(23), FONT(14_500), C(SILVER), PK_CENTER);
    if (path) pk_text(fb, fit(b, sizeof b, path, FONT(18_650), w - P(16)), W / 2, y + P(45), FONT(18_650), C(YELLOW), PK_CENTER);
    pk_text(fb, T(FILE_YOURS), W / 2, ALT(P(155), P(214)), FONT(14_500), C(SILVER), PK_CENTER);
    return one(fb, T(BUTTON_DONE), B_PRIMARY, A_MSG, m->look == PK_LOOK_FAILED ? 0 : last);
  }
  bool failed = m->look == PK_LOOK_FAILED, sent = m->look == PK_LOOK_SENT;
  title_bar(fb, pk_t(failed ? TX_FILE_FAILED : sent ? TX_FILE_SENT : TX_FILE_READY), true, NULL);
  art_mid(fb, pk_icon(failed ? "warning" : sent ? "done" : m->sheet ? "sheet" : "file"), ALT(P(failed ? 40 : 42), P(failed ? 80 : 82)), D(failed ? 5 : 6), C(PAPER));
  pk_text(fb, name, W / 2, failed ? ALT(P(112), P(158)) : ALT(P(118), P(164)), FONT(18_650), C(PAPER), PK_CENTER);
  const char *s = m->note;
  for (int i = 0, y = failed ? ALT(P(134), P(182)) : ALT(P(140), P(190)); i < (failed ? 2 : 1) && *s; i++, y += ALT(P(18), P(20))) {
    size_t n = strcspn(s, "\n");
    char line[sizeof m->note];
    snprintf(line, sizeof line, "%.*s", (int)n, s), s += n + (s[n] == '\n');
    pk_text(fb, fit(b, sizeof b, line, FONT(14_500), room), W / 2, y, FONT(14_500), C(SILVER), PK_CENTER);
  }
  if (sent) return one(fb, T(BUTTON_DONE), B_PRIMARY, A_MSG, -1);
  if (failed) return pair(fb, (btn_t){m->options[0], B_SECONDARY, A_FILE, FILE_LINK}, (btn_t){m->options[1], B_PRIMARY, A_MSG, 1});
  pair(fb, (btn_t){m->options[0], B_SECONDARY, A_MSG, 0}, last > 1 ? (btn_t){T(BUTTON_SEND), B_PRIMARY, A_FILE, FILE_WHERE} : (btn_t){m->options[last], B_PRIMARY, A_FILE, FILE_LINK});
}

// As the design system's screens 10 and 11: who sent it, the title, the text (scrolling when long), the
// buttons; and 30b to 30d: a plugin's with its icon, several as one, and how many come after it.
static void scr_question(pk_fb_t *fb, const pk_msg_t *m);
static void scr_message(pk_fb_t *fb) {
  const pk_queued_t *q = shown.q;
  if (!q) return;
  const pk_msg_t *m = &q->m;
  if (m->question) return scr_question(fb, m);
  if (m->look >= PK_LOOK_FILE) return scr_file(fb, m);
  if (m->look && m->noptions == 2 && !shown.whole) return scr_command(fb, m);
  static PK_SLOW_RAM char big[sizeof m->title], small[sizeof q->who + 16], from[sizeof m->from + sizeof q->who + 8];
  const char *head = note_title(q, big, sizeof big), *words = note_text(q, small, sizeof small);
  int after = shown.by_itself ? pk_queue_after(q) : 0, plugin = plugin_of(q);
  bool pic = q->local && plugin >= 0, answer = !q->local && !m->ask && m->web[0] && m->whole && host->talk_read;
  const int top = LIST_Y, bottom = after || answer ? ALT(P(136), P(218)) : ALT(P(162), P(252));
  // From the top of the scrolling part: who sent it, the title's first baseline, the steps between lines.
  const int who = ALT(P(10), P(14)), title = answer ? ALT(P(30), P(42)) : pic ? ALT(P(52), P(60)) : ALT(P(56), P(68)), tstep = ALT(P(24), P(27)), bstep = ALT(P(20), P(22)),
            gap = pic ? ALT(P(24), P(26)) : ALT(P(26), P(31));
  const pk_font_t *tf = ALT(FONT(19_650), FONT(22_650)), *bf = ALT(FONT(15_500), FONT(16_500));
  const pk_anchor_t at = answer ? PK_CENTER : ALT(PK_LEFT, PK_CENTER);
  int x, width, tl = 0, bl = 0;
  if (m->ask) title_bar(fb, T(MESSAGE_APPROVE), false, NULL);
  else title_bar(fb, answer ? T(ANSWER_TITLE) : m->urgent ? T(MESSAGE_URGENT) : T(MESSAGE_NOTICE), true, pic || answer ? NULL : "close");
  // The whole width, unless it scrolls: then room for the scroll bar. A round screen has that room outside the text.
  pk_span(&L, top, bottom, 0, &x, &width);
  int view = bottom - top, content = 0;
  for (int pass = 0; pass < 2; pass++) {
    tl = wrap_in(NULL, head, x, 0, width, tf, 0, tstep, at, 0, 0);
    bl = words[0] ? wrap_in(NULL, words, x, 0, width, bf, 0, bstep, at, 0, 0) : 0;
    content = title + (tl - 1) * tstep + (bl ? gap + (bl - 1) * bstep : 0) + P(8);
    if (content <= view || L.round || pass) break;
    width -= P(6);
  }
  scroll_max = content > view ? content - view : 0;
  if (scroll > scroll_max) scroll = scroll_max;
  if (scroll < 0) scroll = 0;
  int y0 = top - scroll, ty = y0 + title + (tl - 1) * tstep + gap;
  char buf[160];
  if (y0 + who >= top && !answer)
    pic ? note_head(fb, q, from, sizeof from, top - scroll) : kicker(fb, m->ask ? "lock" : "bell", m->ask ? C(YELLOW) : C(ORANGE), m->from, C(SILVER), y0 + who);
  wrap_in(fb, head, x, y0 + title, width, tf, C(PAPER), tstep, at, top, bottom);
  if (bl) wrap_in(fb, words, x, ty, width, bf, C(SILVER), bstep, at, top, bottom);
  scrollbar(fb, top, view, scroll, content);
  if (answer) {
    char src[96];
    pk_text(fb, fit(buf, sizeof buf, pk_say(src, sizeof src, TX_ANSWER_SOURCE, m->web), FONT(14_500), ALT(W - 2 * MARGIN, P(236))), W / 2, ALT(P(152), P(234)), FONT(14_500), C(DIM), PK_CENTER);
  } else if (after) pk_text(fb, pk_say(buf, sizeof buf, TX_NOTICES_AFTER, PK_NUM(after)), W / 2, ALT(P(150), P(232)), FONT(14_500), C(DIM), PK_CENTER);
  if (!m->ask && plugin >= 0) {
    pair(fb, keeps(q) ? (btn_t){T(BUTTON_LATER), B_SECONDARY, A_LATER, 0} : (btn_t){T(BUTTON_OK), B_SECONDARY, A_MSG, -1},
         (btn_t){T(BUTTON_OPEN), B_PRIMARY, A_NOTE_OPEN, 0});
  } else if (m->minutes && host->minutes && !recording()) {
    pair(fb, (btn_t){T(BUTTON_OK), B_SECONDARY, A_MSG, -1}, (btn_t){T(BUTTON_SEE), B_PRIMARY, A_MINUTES, 0});
  } else if (answer && m->watch && host->day_do) {
    pair(fb, (btn_t){T(ANSWER_WATCH), B_SECONDARY, A_WATCH, 0}, (btn_t){T(BUTTON_LISTEN), B_PRIMARY, A_READ, 0});
  } else if (m->whole && host->talk_read) {
    pair(fb, (btn_t){T(BUTTON_OK), B_SECONDARY, A_MSG, -1}, (btn_t){T(BUTTON_LISTEN), B_PRIMARY, A_READ, 0});
  } else if (!m->ask) {
    one(fb, T(BUTTON_OK), B_PRIMARY, A_MSG, -1);
  } else if (m->noptions == 1) {
    one(fb, fit(buf, sizeof buf, m->options[0], FONT(18_650), one_width() - P(16)), B_PRIMARY, A_MSG, 0);
  } else {
    ask_buttons(fb, m);
  }
}

static void scr_about(pk_fb_t *fb, const pk_ui_status_t *st) {
  title_bar(fb, T(ABOUT_TITLE), true, NULL);
  char v[48];
  pk_say(v, sizeof v, TX_ABOUT_VERSION, st->version);
  const char *news = T(ABOUT_NEWS);
  if (L.round) {
    art_mid(fb, &pk_logo, P(80), D(5), C(PAPER));
    pk_text(fb, "Pockon", W / 2, P(166), FONT(22_650), C(PAPER), PK_CENTER);
    pk_text(fb, v, W / 2, P(188), FONT(16_500), C(SILVER), PK_CENTER);
    int lines = wrapped_mid(fb, st->board, P(214), 2, FONT(14_500), C(DIM), P(18));
    wrapped_mid(fb, news, P(214) + lines * P(18) + P(12), 2, FONT(15_500), C(SILVER), P(20));
    return;
  }
  pk_art(fb, &pk_logo, MARGIN, P(52), D(4), C(PAPER));
  pk_text(fb, "Pockon", MARGIN + P(48), P(72), FONT(19_650), C(PAPER), PK_LEFT);
  pk_text(fb, v, MARGIN + P(48), P(94), FONT(15_500), C(SILVER), PK_LEFT);
  int lines = wrapped(fb, st->board, MARGIN, P(130), W - 2 * MARGIN, FONT(14_500), C(DIM), P(18), PK_LEFT);
  wrapped(fb, news, MARGIN, P(130) + lines * P(18) + P(16), W - 2 * MARGIN, FONT(15_500), C(SILVER), P(20), PK_LEFT);
}

static void scr_power(pk_fb_t *fb) {
  title_bar(fb, T(POWER_TITLE), false, NULL);
  art_mid(fb, pk_icon("power"), ALT(P(52), P(88)), D(6), C(RED));
  pk_text(fb, T(POWER_BODY), W / 2, ALT(P(140), P(192)), ALT(FONT(15_500), FONT(17_500)), C(SILVER),
          PK_CENTER);
  pair(fb, (btn_t){T(BUTTON_CANCEL), B_SECONDARY, A_BACK, 0}, (btn_t){T(BUTTON_POWER_OFF), B_DANGER, A_CONFIRM, 0});
}

static void scr_stopwatch(pk_fb_t *fb, uint32_t now) {
  title_bar(fb, T(STOPWATCH_TITLE), true, NULL);
  uint32_t ms = sw_ms(now);
  char t[8], cs[4], lap[48];
  fmt_mmss(t, sizeof t, ms, false);
  snprintf(cs, sizeof cs, "%02u", (unsigned)(ms / 10 % 100));
  if (L.round) ring(fb, 60, 0, ms ? (int)(ms / 1000 % 60) + 1 : 0, C(YELLOW), -90, 360, 2 * D(3), P(6));  // the seconds
  big_time(fb, t, ALT(P(62), P(118)), ALT(D(6), P(8)), C(PAPER), cs);
  if (sw.laps) {
    uint32_t l = sw.last_lap;
    char took[12];
    snprintf(took, sizeof took, "%02u:%02u%s%02u", (unsigned)(l / 60000 % 100), (unsigned)(l / 1000 % 60), T(DECIMAL),
             (unsigned)(l / 10 % 100));
    pk_say(lap, sizeof lap, TX_STOPWATCH_LAP, PK_NUM(sw.laps), took);
    pk_text(fb, lap, W / 2, ALT(P(138), P(214)), ALT(FONT(15_500), FONT(16_500)), C(SILVER), PK_CENTER);
  }
  pair_in(fb, sw.running ? (btn_t){T(BUTTON_LAP), B_SECONDARY, A_LAP, 0}
                         : (btn_t){T(BUTTON_RESET), ms ? B_SECONDARY : B_DISABLED, A_RESET, 0},
          (btn_t){sw.running ? T(BUTTON_PAUSE) : ms ? T(BUTTON_RESUME) : T(BUTTON_START), B_PRIMARY, A_TOGGLE, 0}, P(14));
}

static void scr_timer(pk_fb_t *fb, uint32_t now) {
  char t[8];
  if (tm_.st == T_DONE) {
    title_bar(fb, T(TIMER_DONE), false, NULL);
    art_mid(fb, pk_app("timer"), ALT(P(46), P(92)), D(6), C(PAPER));
    one(fb, T(BUTTON_OK), B_PRIMARY, A_RESET, 0);
    return;
  }
  title_bar(fb, T(TIMER_TITLE), true, NULL);
  fmt_mmss(t, sizeof t, timer_left(now), true);
  if (tm_.st == T_IDLE && L.round) {  // the minutes on the ring, - and + beside the time
    progress(fb, 0, tm_.minutes > 60 ? 60 : tm_.minutes, 60, C(YELLOW), 0);
    art_mid(fb, pk_icon("timer"), P(84), D(6), C(YELLOW));
    big_time(fb, t, P(172), P(6), C(PAPER), NULL);
    pk_text(fb, T(TIMER_MINUTES), W / 2, P(232), FONT(15_500), C(SILVER), PK_CENTER);
    steps(fb, tm_.minutes > 1, tm_.minutes < 99, 1);
    button(fb, W / 2 - P(65), P(254), P(130), T(BUTTON_START), B_PRIMARY, NULL, A_TOGGLE, 0);
    return;
  }
  big_time(fb, t, ALT(P(62), P(126)), ALT(D(6), P(9)), C(PAPER), NULL);
  if (tm_.st == T_IDLE) {
    int y = BUTTONS_Y, gap = P(6);
    pk_text(fb, T(TIMER_MINUTES), W / 2, P(136), FONT(15_500), C(SILVER), PK_CENTER);
    button(fb, MARGIN, y, TOUCH, NULL, tm_.minutes > 1 ? B_SECONDARY : B_DISABLED, "minus", A_STEP, -1);
    button(fb, MARGIN + TOUCH + gap, y, W - 2 * (MARGIN + TOUCH + gap), T(BUTTON_START), B_PRIMARY, NULL, A_TOGGLE, 0);
    button(fb, W - MARGIN - TOUCH, y, TOUCH, NULL, tm_.minutes < 99 ? B_SECONDARY : B_DISABLED, "plus", A_STEP, 1);
  } else {
    uint32_t total = tm_.total, left = timer_left(now);
    progress(fb, P(128), (int)((total - left) * 20 / total), 20, C(YELLOW), P(2));
    pair_in(fb, (btn_t){T(BUTTON_CANCEL), B_SECONDARY, A_RESET, 0},
            (btn_t){tm_.st == T_RUNNING ? T(BUTTON_PAUSE) : T(BUTTON_RESUME), B_PRIMARY, A_TOGGLE, 0}, P(14));
  }
}

static void scr_pomodoro(pk_fb_t *fb, uint32_t now) {
  title_bar(fb, T(POMODORO_TITLE), true, NULL);
  char label[32], t[8];
  if (pomo.phase == P_FOCUS) pk_say(label, sizeof label, TX_POMODORO_FOCUS, PK_NUM(pomo.round));
  else snprintf(label, sizeof label, "%s", pomo.phase == P_LONG ? T(POMODORO_LONG_BREAK) : T(POMODORO_BREAK));
  uint16_t color = pomo.phase == P_FOCUS ? C(ORANGE) : C(YELLOW);
  pk_ptext(fb, label, W / 2, ALT(P(46), P(90)), D(2), color, PK_CENTER);
  uint32_t left = pomo_left(now), total = (uint32_t)POMO_MIN[pomo.phase] * 60000;
  fmt_mmss(t, sizeof t, left, true);
  big_time(fb, t, ALT(P(70), P(126)), ALT(D(6), P(9)), C(PAPER), NULL);
  int count = POMO_MIN[pomo.phase];
  progress(fb, P(128), (int)((total - left) * count / total), count, color, P(2));
  if (!pomo.started) {
    one(fb, T(BUTTON_START), B_PRIMARY, A_TOGGLE, 0);
    return;
  }
  trio_in(fb, (btn_t){NULL, B_SECONDARY, A_RESET, 0}, "stop",
          (btn_t){pomo.running ? T(BUTTON_PAUSE) : T(BUTTON_RESUME), B_PRIMARY, A_TOGGLE, 0},
          (btn_t){NULL, B_SECONDARY, A_SKIP, 0}, "skip", P(14));
}

// An icon or picture (`dot`: its dot at the reference), a heading and a sentence or two. With a NULL title, the caller drew the title bar.
static void message(pk_fb_t *fb, const char *title, const pk_art_t *art, int dot, const char *head,
                    const char *body) {
  if (title) title_bar(fb, title, true, NULL);
  uint16_t color = art && art->w == 9 ? C(YELLOW) : C(DIM);  // a system icon speaks; an app picture stays quiet
  dot = D(dot);
  if (art) art_mid(fb, art, ALT(P(52), P(90)) + (P(54) - art->h * dot) / 2, dot, color);
  char hb[64];
  const pk_font_t *hf = ALT(FONT(18_650), FONT(22_650));
  int y = ALT(P(132), P(178)), x, w;
  pk_span(&L, y - P(18), y, 0, &x, &w);
  if (L.round && pk_text_width(head, hf) > w) hf = FONT(18_650);
  pk_text(fb, fit(hb, sizeof hb, head, hf, w), W / 2, y, hf, C(PAPER), PK_CENTER);
  wrapped_mid(fb, body, ALT(P(158), P(208)), 4, ALT(FONT(15_500), FONT(16_500)), C(SILVER), ALT(P(20), P(22)));
}

static void scr_info(pk_fb_t *fb) {
  message(fb, T(ALARM_TITLE), pk_app("alarm"), 3, T(SOON), T(ALARM_HELP));
}

// ---------------------------------------------------------------- "Meu dia" (docs/brain.md)

// A row of two lines: what it is, and under it how it stands; `end` on the right.
static void row_two(pk_fb_t *fb, int y, const char *icon, uint16_t ic, const char *name, uint16_t nc, const char *line, uint16_t lc,
                    const char *end, action_t act, int arg) {
  int x0, w;
  if (y > H || y + ROW_H < LIST_Y || !row_place(y, &x0, &w)) return;
  if (!pk_shows(fb, y, ROW_H)) return target(x0, y, w, ROW_H, act, arg);
  int x = row_plate(fb, x0, y, w, icon, ic), right = x0 + w - P(14);
  char b[128];
  if (end) {
    pk_text(fb, end, right, ROW_BASE(y), FONT(15_600), C(SILVER), PK_RIGHT);
    right -= pk_text_width(end, FONT(15_600)) + P(10);
  }
  pk_text(fb, fit(b, sizeof b, name, FONT(16_600), right - x), x, y + P(26), FONT(16_600), nc, PK_LEFT);
  pk_text(fb, fit(b, sizeof b, line, FONT(14_500), right - x), x, y + P(46), FONT(14_500), lc, PK_LEFT);
  target(x0, y, w, ROW_H, act, arg);
}

static bool plan_of(int id, pk_plan_t *out) {
  for (int i = 0; host && host->plan && host->plan(i, out); i++)
    if (out->id == id) return true;
  return false;
}
static bool list_of(int id, pk_list_t *out) {
  for (int i = 0; host && host->list && host->list(i, out); i++)
    if (out->id == id) return true;
  return false;
}
static bool memo_of(int id, pk_memo_t *out) {
  for (int i = 0; host && host->memo && host->memo(i, out); i++)
    if (out->id == id) return true;
  return false;
}
static PK_SLOW_RAM pk_plan_t plan;  // the one being drawn or done; the next one takes its place
static PK_SLOW_RAM pk_list_t list_;
static PK_SLOW_RAM pk_memo_t memo;

static void scr_day(pk_fb_t *fb, const pk_ui_status_t *st) {
  const pk_cloud_t *cl = &st->cloud;
  if (!cl->day) {  // why there is nothing to show yet
    const pk_art_t *art = pk_app("reminders");
    char buf[128];
    if (cl->state == PK_CLOUD_UNPAIRED || cl->state == PK_CLOUD_NONE) return message(fb, T(DAY_TITLE), art, 3, T(DAY_UNLINKED), T(DAY_UNLINKED_HELP));
    if (cl->state == PK_CLOUD_OFFLINE) return message(fb, T(DAY_TITLE), art, 3, T(CLOUD_OFFLINE), T(CLOUD_OFFLINE_HELP));
    if (cl->state == PK_CLOUD_FAILED && no_net(st)) return message(fb, T(DAY_TITLE), art, 3, T(NO_INTERNET_HEAD), pk_say(buf, sizeof buf, TX_NO_INTERNET_WHY, st->ssid));
    if (cl->state == PK_CLOUD_FAILED) return message(fb, T(DAY_TITLE), art, 3, T(CLOUD_FAILED), pk_note_words(&cl->why, buf, sizeof buf));
    if (cl->state == PK_CLOUD_PAIRED && !cl->days) return message(fb, T(DAY_TITLE), art, 3, T(DAY_OLD), T(DAY_OLD_HELP));
    return message(fb, T(DAY_TITLE), art, 3, T(DAY_LOADING), T(DAY_LOADING_HELP));
  }
  static const struct { pk_tx_t name; const char *icon; screen_t opens; } ROWS[PK_DAY_PARTS] = {
      {TX_DAY_AGENDA, "clock", S_AGENDA}, {TX_DAY_LISTS, "menu", S_LISTS}, {TX_DAY_NOTES, "message", S_MEMOS}};
  int content = PK_DAY_PARTS * ROW_STEP - (ROW_STEP - ROW_H) + LIST_END;
  list_begin(fb, content);
  for (int i = 0; i < PK_DAY_PARTS; i++) {
    char n[12];
    row_two(fb, LIST_Y + i * ROW_STEP - scroll, ROWS[i].icon, C(ORANGE), pk_t(ROWS[i].name), C(PAPER), cl->day_line[i], C(SILVER),
            cl->day_all[i] ? pk_num(n, cl->day_all[i]) : NULL, A_OPEN, ROWS[i].opens);
  }
  list_end(fb, content, T(DAY_TITLE));
}

static void scr_agenda(pk_fb_t *fb, const pk_ui_status_t *st) {
  int n = st->cloud.day_n[PK_DAY_AGENDA];
  if (!n) return message(fb, T(AGENDA_TITLE), pk_icon("clock"), 6, T(AGENDA_NONE), T(AGENDA_NONE_HELP));
  int content = n * ROW_STEP - (ROW_STEP - ROW_H) + LIST_END;
  list_begin(fb, content);
  for (int i = 0; i < n && host->plan(i, &plan); i++)
    row_two(fb, LIST_Y + i * ROW_STEP - scroll, plan.paused ? "pause" : plan.act ? "clock" : "bell", plan.paused ? C(DIM) : C(ORANGE), plan.name,
            C(PAPER), plan.paused ? T(AGENDA_PAUSED) : plan.when, plan.paused ? C(DIM) : plan.today ? C(ORANGE) : C(SILVER), NULL,
            A_PLAN, plan.id);
  list_end(fb, content, T(AGENDA_TITLE));
}

// A reminder or a routine: when it is, and what can be done with it here.
static void scr_routine(pk_fb_t *fb) {
  if (!plan_of(plan_id, &plan)) return title_bar(fb, T(ROUTINE_TITLE), true, NULL);
  title_bar(fb, plan.act ? T(ROUTINE_TITLE) : T(ROUTINE_REMINDER), true, NULL);
  const pk_font_t *f = ALT(FONT(19_650), FONT(22_650));
  bool art = L.round || pk_text_width(plan.name, f) <= W - 2 * MARGIN;  // a long name takes its place on the square
  if (art) art_mid(fb, pk_icon(plan.paused ? "pause" : plan.act ? "clock" : "bell"), ALT(P(40), P(78)), D(4), plan.paused ? C(DIM) : C(ORANGE));
  int step = ALT(P(23), P(26)), top = art ? ALT(P(98), P(146)) : P(70), lines = wrapped_mid(fb, plan.name, top, 2, f, C(PAPER), step);
  int y = top + lines * step;
  y += wrapped_mid(fb, plan.when, y, art ? 3 - lines : 2, ALT(FONT(15_500), FONT(16_500)), C(SILVER), P(20)) * P(20);
  if (plan.paused || plan.news) pk_text(fb, plan.paused ? T(AGENDA_PAUSED) : T(ROUTINE_NEWS), W / 2, y + P(1), FONT(14_500), C(DIM), PK_CENTER);
  btn_t rest = {plan.paused ? T(BUTTON_RESUME) : T(BUTTON_PAUSE), plan.act ? B_SECONDARY : B_PRIMARY, A_DAY, plan.paused ? PK_DAY_RESUME : PK_DAY_PAUSE};
  if (plan.act) pair(fb, rest, (btn_t){T(ROUTINE_RUN), B_PRIMARY, A_DAY, PK_DAY_RUN});
  else pair(fb, (btn_t){T(BUTTON_ERASE), B_SECONDARY, A_DAY, PK_DAY_CANCEL}, rest);
}

static void scr_lists(pk_fb_t *fb, const pk_ui_status_t *st) {
  int n = st->cloud.day_n[PK_DAY_LISTS];
  if (!n) return message(fb, T(LISTS_TITLE), pk_icon("menu"), 6, T(LISTS_NONE), T(LISTS_NONE_HELP));
  int content = n * ROW_STEP - (ROW_STEP - ROW_H) + LIST_END;
  list_begin(fb, content);
  for (int i = 0; i < n && host->list(i, &list_); i++) {
    int left = 0;
    char b[48];
    for (int k = 0; k < list_.n; k++) left += !list_.items[k].done;
    row_two(fb, LIST_Y + i * ROW_STEP - scroll, "menu", C(ORANGE), list_.name, C(PAPER),
            !list_.n ? T(LISTS_EMPTY) : !left ? T(LISTS_DONE) : left == 1 ? T(LISTS_LEFT_ONE) : pk_say(b, sizeof b, TX_LISTS_LEFT, PK_NUM(left)), C(SILVER),
            NULL, A_LIST, list_.id);
  }
  list_end(fb, content, T(LISTS_TITLE));
}

// Words of the person in the pixel letters: capitals, and the accents those have; the others lose theirs, and what has
// no letter at all is left out.
static void in_pixels(char *out, size_t n, const char *s) {
  // The second byte of the capitals it has (pixfont.py: A, E, I, O, U with their accents, and the cedilla).
  static const char HAVE[] = "\x81\x80\x82\x83\x88\x89\x8a\x8b\x8d\x8e\x8f\x93\x94\x95\x99\x9a\x9b\x87", BARE[] = "AAAAAAACEEEEIIIIDNOOOOOXOUUUUY";
  size_t at = 0;
  for (; *s && at + 3 < n; s++) {
    unsigned char c = (unsigned char)*s, d = (unsigned char)s[1];
    if (c >= 'a' && c <= 'z') out[at++] = (char)(c - 32);
    else if (c < 0x80) at += strchr("ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 .,:!?-+%/'()", c) ? (out[at] = (char)c, 1) : 0;
    else if (c == 0xC3 && d) {  // Latin-1: a small letter is 32 above its capital
      if (d >= 0xA0) d -= 32;
      if (strchr(HAVE, (char)d)) out[at++] = (char)c, out[at++] = (char)d;
      else if (d - 0x80 < (int)sizeof BARE - 1) out[at++] = BARE[d - 0x80];
      s++;
    } else if (c == 0xC5 && (d == 0x92 || d == 0x93)) {  // œ, one letter, by its capital
      out[at++] = (char)c, out[at++] = (char)0x92, s++;
    }
  }
  out[at] = 0;
}

// Its name is the title, cut to the bar.
static void scr_list(pk_fb_t *fb) {
  char name[sizeof list_.name], b[128];
  if (!list_of(list_id, &list_)) return title_bar(fb, T(LISTS_TITLE), true, NULL);
  int room = ALT(W - 2 * TOUCH, P(170));
  in_pixels(name, sizeof name, list_.name);
  // Whole words, without one of two letters at the end; a word that is too long by itself is cut.
  bool cut = false;
  for (size_t len = strlen(name); len && (pk_ptext_width(name, D(2)) > room || (cut && strrchr(name, ' ') && strlen(strrchr(name, ' ')) <= 3));) {
    char *word = strrchr(name, ' ');
    if (word && word > name) len = (size_t)(word - name);
    else while (--len && ((unsigned char)name[len] & 0xC0) == 0x80) {}
    name[len] = 0, cut = true;
  }
  if (!list_.n) return message(fb, name, pk_icon("menu"), 6, T(LISTS_EMPTY), T(LISTS_NONE_HELP));
  int content = list_.n * ROW_STEP - (ROW_STEP - ROW_H) + LIST_END, side = P(28);
  list_begin(fb, content);
  for (int i = 0; i < list_.n; i++) {
    const pk_item_t *it = &list_.items[i];
    int y = LIST_Y + i * ROW_STEP - scroll, x, w;
    if (y > H || y + ROW_H < LIST_Y || !row_place(y, &x, &w)) continue;
    bool down = is_pressed(x, y);
    pk_notched(fb, x, y, w, ROW_H, down ? C(RAISED) : C(GRAPHITE), 6);
    pk_notched(fb, x + P(14), y + (ROW_H - side) / 2, side, side, it->done ? C(YELLOW) : down ? C(GRAPHITE) : C(RAISED), 3);
    if (it->done) pk_art(fb, pk_icon("check"), x + P(14) + (side - ICON * D(2)) / 2, y + (ROW_H - ICON * D(2)) / 2, D(2), C(LEAD));
    pk_text(fb, fit(b, sizeof b, it->text, FONT(17_600), w - P(54) - P(12)), x + P(54), ROW_BASE(y), FONT(17_600), it->done ? C(DIM) : C(PAPER), PK_LEFT);
    target(x, y, w, ROW_H, A_ITEM, it->id);
  }
  list_end(fb, content, name);
}

static void scr_memos(pk_fb_t *fb, const pk_ui_status_t *st) {
  int n = st->cloud.day_n[PK_DAY_NOTES];
  if (!n) return message(fb, T(NOTES_TITLE), pk_icon("message"), 6, T(NOTES_NONE), T(NOTES_NONE_HELP));
  int content = n * ROW_STEP - (ROW_STEP - ROW_H) + LIST_END;
  list_begin(fb, content);
  for (int i = 0; i < n && host->memo(i, &memo); i++) {
    char b[100];
    snprintf(b, sizeof b, "%.96s", memo.text);  // more than a row has
    for (size_t len = strlen(b); len && ((unsigned char)memo.text[len] & 0xC0) == 0x80;) b[--len] = 0;
    row_two(fb, LIST_Y + i * ROW_STEP - scroll, "message", C(ORANGE), b, C(PAPER), memo.when, C(SILVER), NULL, A_MEMO, memo.id);
  }
  list_end(fb, content, T(NOTES_TITLE));
}

static void scr_memo(pk_fb_t *fb) {
  title_bar(fb, T(NOTE_TITLE), true, NULL);
  if (!memo_of(memo_id, &memo)) return;
  int x, w, y = ALT(P(40), P(78)), h = ALT(P(119), P(162)), step = P(22), in = P(14);
  pk_span(&L, y, y + h, ALT(0, P(6)), &x, &w);
  pk_notched(fb, x, y, w, h, C(GRAPHITE), 6);
  const pk_font_t *f = FONT(16_500);
  int top = y + P(8), bottom = y + h - P(30), tw = w - 2 * in, lines = wrap_in(NULL, memo.text, 0, 0, tw, f, 0, step, PK_LEFT, 0, 0);
  int content = lines * step, view = bottom - top;
  scroll_max = content > view ? content - view : 0;
  if (scroll > scroll_max) scroll = scroll_max;
  if (scroll < 0) scroll = 0;
  pk_clip(fb, x, top, w, view);
  wrap_in(fb, memo.text, x + in, top + P(16) - scroll, tw, f, C(PAPER), step, PK_LEFT, -32768, 32767);
  pk_unclip(fb);
  if (scroll_max) {
    int bar = view * view / content;
    if (bar < P(12)) bar = P(12);
    pk_rect(fb, x + w - P(6), top + (view - bar) * scroll / scroll_max, P(3), bar, C(DIM));
  }
  pk_text(fb, memo.when, x + in, y + h - P(12), FONT(14_500), C(DIM), PK_LEFT);
  pair(fb, (btn_t){T(BUTTON_ERASE), B_SECONDARY, A_DAY, PK_DAY_ERASE},
       (btn_t){T(BUTTON_LISTEN), status_now()->cloud.talks && host->talk_memo ? B_PRIMARY : B_DISABLED, A_MEMO_LISTEN, memo.id});
}

// Connected, and no internet: what that means and the two ways out.
#define AGAIN_MS 8000  // what one more try may take
static bool trying_again(uint32_t now) { return again_at && now - again_at < AGAIN_MS; }
static void scr_no_net(pk_fb_t *fb, const pk_ui_status_t *st, uint32_t now) {
  char buf[128];
  bool busy = trying_again(now);
  title_bar(fb, T(WIFI_TITLE), true, NULL);
  art_mid(fb, pk_icon("wifi"), ALT(P(40), P(84)), ALT(D(4), D(5)), C(ORANGE));
  pk_text(fb, T(NO_INTERNET_HEAD), W / 2, ALT(P(103), P(172)), ALT(FONT(19_650), FONT(22_650)), C(PAPER), PK_CENTER);
  wrapped_mid(fb, busy ? T(NO_INTERNET_TRYING) : pk_say(buf, sizeof buf, TX_NO_INTERNET_WHY, st->ssid), ALT(P(123), P(198)), 3, ALT(FONT(14_500), FONT(15_500)), C(SILVER), ALT(P(18), P(20)));
  pair(fb, (btn_t){T(BUTTON_RETRY), busy ? B_DISABLED : B_SECONDARY, A_AGAIN, 0}, (btn_t){T(NO_INTERNET_NETWORKS), B_PRIMARY, A_OPEN, S_WIFI});
}

// ---------------------------------------------------------------- talking to the Assistant (docs/voice.md)

// Why nobody can talk now, or NULL: its head in `head` and what to do in the answer.
static const char *talk_not(const pk_ui_status_t *st, const char **head, char *buf, size_t n) {
  const pk_cloud_t *cl = &st->cloud;
  if (recording()) return *head = T(TALK_RECORDING), T(TALK_RECORDING_HELP);
  switch (cl->state) {
    case PK_CLOUD_OFFLINE: return *head = T(CLOUD_OFFLINE), T(CLOUD_OFFLINE_HELP);
    case PK_CLOUD_CONNECTING: return *head = T(TALK_LINKING), "";
    case PK_CLOUD_NONE: case PK_CLOUD_UNPAIRED: return *head = T(TALK_UNLINKED), T(TALK_UNLINKED_HELP);
    case PK_CLOUD_FAILED:
      if (no_net(st)) return *head = T(NO_INTERNET_HEAD), pk_say(buf, n, TX_NO_INTERNET_WHY, st->ssid);
      return *head = T(CLOUD_FAILED), pk_note_words(&cl->why, buf, n);
    case PK_CLOUD_PAIRED: break;
  }
  return cl->talks ? NULL : (*head = T(TALK_SETUP), cl->hears ? T(TALK_SETUP_HELP) : T(TALK_SETUP_HEAR));
}

static bool can_talk(void) {
  const char *head;
  char buf[8];
  return host && host->talk_begin && !talk_not(status_now(), &head, buf, sizeof buf);
}

// With the volume at zero, or Som off, the answer comes in text only: no voice is made.
static void talk_begin(void) {
  talk.cancel = talk.hands = false, talk.since = talk.ended = 0, talk.goal = scroll = 0, toast.until = 0;
  host->talk_begin(volume && !quiet);
}

// How loud it is, now and a moment ago: blocks about a middle line, the newest at the right.
static void bars(pk_fb_t *fb, const uint8_t *level, int y, uint16_t color) {
  int n = ALT(13, 23), b = 2 * D(3), step = b * 3 / 2, most = ALT(P(36), P(60));
  int x = (W - (n * step - b / 2)) / 2;
  for (int i = 0; i < n; i++) {
    int h = level[PK_TALK_LEVELS - n + i] * most / 100;
    if (h < b) h = b;
    pk_rect(fb, x + i * step, y - h / 2, b, h, color);
  }
}

static void talk_listening(pk_fb_t *fb, const char *title) {
  char buf[48];
  bool off = talk.cancel;
  title_bar(fb, title, false, NULL);
  art_mid(fb, pk_icon(off ? "trash" : "mic"), ALT(P(48), P(84)), D(6), off ? C(RED) : C(YELLOW));
  bars(fb, tk.level, ALT(P(134), P(196)), off ? C(RAISED) : C(ORANGE));
  pk_text(fb, off ? T(TALK_CANCEL) : T(TALK_LISTENING), W / 2, ALT(P(184), P(256)), ALT(FONT(18_650), FONT(19_650)), C(PAPER), PK_CENTER);
  const char *help = off ? T(TALK_CANCEL_BACK) : T(TALK_LET_GO);
  if (!off && tk.left_s <= 10) help = pk_say(buf, sizeof buf, TX_TALK_LEFT, PK_NUM(tk.left_s));
  pk_text(fb, help, W / 2, ALT(P(208), P(282)), FONT(14_500), C(DIM), PK_CENTER);
}

// The P whose three dots light one after the other, as they sound: something goes on.
static void mark_going(pk_fb_t *fb, int y, int dot, uint32_t now) {
  static const uint8_t DOTS[3][2] = {{4, 0}, {6, 1}, {7, 3}};
  int x = W / 2 - 4 * dot;
  pk_art(fb, &pk_logo, x, y, dot, C(PAPER));
  for (int i = 0; i < 3; i++)
    if ((int)(now / 300 % 3) != i) pk_rect(fb, x + DOTS[i][0] * dot, y + DOTS[i][1] * dot, dot, dot, C(RAISED));
}

// What it does now, with what, and for how long.
static void talk_waiting(pk_fb_t *fb, uint32_t now, const char *title) {
  char b[128];
  title_bar(fb, title, true, NULL);
  int x, w, y = ALT(P(56), P(92)), s = (int)((now - talk.since) / 1000);
  pk_span(&L, y - P(14), y + P(4), P(6), &x, &w);
  pk_text(fb, fit(b, sizeof b, tk.heard, FONT(14_500), w), W / 2, y, FONT(14_500), C(DIM), PK_CENTER);
  mark_going(fb, ALT(P(72), P(106)), D(6), now);
  const char *what = tk.state == PK_TALK_SENDING ? T(TALK_SENDING) : tk.step[0] ? tk.step : T(TALK_THINKING);
  pk_text(fb, fit(b, sizeof b, what, FONT(18_650), W - ALT(2 * MARGIN, P(30))), W / 2, ALT(P(166), P(214)), FONT(18_650), C(PAPER), PK_CENTER);
  if (tk.where[0]) pk_text(fb, fit(b, sizeof b, tk.where, FONT(14_600), W - ALT(2 * MARGIN, P(50))), W / 2, ALT(P(188), P(238)), FONT(14_600), C(YELLOW), PK_CENTER);
  if (talk.since && s >= 2) snprintf(b, sizeof b, "%d s", s), pk_text(fb, b, W / 2, ALT(P(218), P(272)), FONT(14_500), C(DIM), PK_CENTER);
}

// The answer, going up as it is said; below, how far its voice is.
static void talk_reply(pk_fb_t *fb) {
  static PK_SLOW_RAM lines_t l;
  static int why;
  const pk_font_t *f = FONT(17_500);
  const int top = ALT(P(64), P(100)), bottom = ALT(P(200), P(258)), step = ALT(P(23), P(25)), base = ALT(P(18), P(20));
  const pk_anchor_t at = ALT(PK_LEFT, PK_CENTER);
  char buf[96];
  int x, w;
  const int ring_in = P(6) + 3 * D(3) + P(4);  // the voice's ring, and a little air
  pk_span_in(&L, top, bottom, ring_in, &x, &w);
  if (!L.round) w -= P(6);  // the scroll bar's
  if (lay(&l, tk.rev, tk.reply, w, f)) why = tk.why[0] ? wrap_in(NULL, tk.why, x, 0, w, FONT(15_500), 0, P(20), at, 0, 0) : 0;
  int view = bottom - top, words = l.n * step, content = words + (why ? P(12) + why * P(20) : 0) + P(6);
  scroll_max = content > view ? content - view : 0;
  if (scroll > scroll_max) scroll = scroll_max;
  if (scroll < 0) scroll = 0;
  int now_at = 0;  // the line where the sentence being said starts
  while (now_at + 1 < l.n && l.from[now_at + 1] <= tk.at) now_at++;
  talk.goal = now_at * step - step;  // one line of the sentence before stays above it
  if (talk.goal > scroll_max) talk.goal = scroll_max;
  if (talk.goal < 0) talk.goal = 0;
  for (int i = 0; i < l.n; i++) {
    int y = top - scroll + base + i * step;
    if (y - base < top - P(4) || y + P(5) > bottom) continue;
    line_of(fb, &l, i, tk.reply, x, y, f, C(PAPER), at);
  }
  if (why) wrap_in(fb, tk.why, x, top - scroll + words + P(12) + P(14), w, FONT(15_500), C(SILVER), P(20), at, top, bottom);
  bool ringed = L.round && tk.voice && tk.state == PK_TALK_REPLY;  // the edge is the voice's until it ends
  if (!ringed) scrollbar(fb, top, view, scroll, content);
  title_bar(fb, T(ASSISTANT_TITLE), true, NULL);
  int hx, hw;
  pk_span_in(&L, ALT(P(44), P(78)), P(92), ring_in, &hx, &hw);
  pk_text(fb, fit(buf, sizeof buf, tk.heard, FONT(14_500), hw), ALT(hx, W / 2), ALT(P(56), P(90)), FONT(14_500), C(DIM), at);
  if (tk.state == PK_TALK_DONE) {
    pk_text(fb, T(TALK_AGAIN), W / 2, ALT(P(222), P(288)), FONT(14_500), C(DIM), PK_CENTER);
    return;
  }
  const char *icon = tk.voice ? "speaker" : "mute";
  uint16_t c = tk.voice ? C(YELLOW) : C(DIM);
  if (L.round) {
    if (ringed) progress(fb, 0, tk.said, 100, C(YELLOW), 0);
    art_mid(fb, pk_icon(icon), P(270), D(2), c);
  } else {
    pk_art(fb, pk_icon(icon), MARGIN, P(208), D(2), c);
    if (tk.voice) segments(fb, MARGIN + P(28), P(213), W - 2 * MARGIN - P(28), 25, (tk.said + 2) / 4, C(YELLOW), P(8), P(2));
  }
}

static void talk_failed(pk_fb_t *fb, const char *title, const char *why) {
  title_bar(fb, title, true, NULL);
  art_mid(fb, pk_icon("warning"), ALT(P(48), P(90)), D(4), C(PAPER));
  pk_text(fb, T(TALK_FAILED), W / 2, ALT(P(112), P(166)), FONT(19_650), C(PAPER), PK_CENTER);
  wrapped_mid(fb, why, ALT(P(138), P(194)), 3, ALT(FONT(15_500), FONT(16_500)), C(SILVER), ALT(P(20), P(22)));
  pk_text(fb, T(TALK_RETRY), W / 2, ALT(P(218), P(282)), FONT(14_500), C(DIM), PK_CENTER);
}

// ---------------------------------------------------------------- a question of an agent (docs/notices.md)

// The list goes up with the question over it; the bar under it, with the person's own words, stays.
#define ASK_TOP ALT(P(38), P(76))
#define ASK_BAR ALT(P(186), P(264))
#define ASK_BAR_H P(44)
#define ASK_LABEL_W P(155)  // of an answer's words, however wide its plate is at that height
#define ASK_HEAD_W ALT(W - 2 * MARGIN - P(6), P(222))
static bool ask_hears(void) { return ques.say && status_now()->cloud.hears && host->talk_hear; }
static bool ask_bar(void) { return ques.many || ask_hears(); }

// Its answers, and in how many lines each goes: once for a question, not for every strip of every frame.
static void question_open(const pk_msg_t *m) {
  if (mine.seq == shown.seq) return;
  mine.seq = shown.seq, mine.picks = 0, mine.said[0] = 0;
  if (!host->question || !host->question(m->id, &ques)) memset(&ques, 0, sizeof ques);
  mine.head = wrap_in(NULL, m->text, 0, 0, ASK_HEAD_W, FONT(19_650), 0, 1, PK_LEFT, 0, 0);
  for (int i = 0; i < ques.n; i++) {
    mine.lines[i] = wrap_in(NULL, ques.label[i], 0, 0, ASK_LABEL_W, FONT(17_600), 0, 1, PK_LEFT, 0, 0);
    mine.under[i] = ques.note[i][0] ? wrap_in(NULL, ques.note[i], 0, 0, ASK_LABEL_W, FONT(14_500), 0, 1, PK_LEFT, 0, 0) : 0;
  }
}

static void question_list(pk_fb_t *fb, const pk_msg_t *m) {
  const int top = ASK_TOP, bottom = ask_bar() ? ASK_BAR - P(4) : H, gap = P(5), step = P(21), under = P(18), head = P(54) + (mine.head - 1) * P(23);
  const pk_anchor_t at = ALT(PK_LEFT, PK_CENTER);
  char b[200], who[112];
  int x, w, h[PK_PICK_MAX], content = head;
  for (int i = 0; i < ques.n; i++) {
    int words = mine.lines[i] * step + mine.under[i] * under + P(20);
    h[i] = words > TOUCH ? words : TOUCH, content += h[i] + gap;
  }
  bool mute = !ques.n && !ask_hears();  // nothing to pick, and no account that hears: say so
  if (mute) content += P(70);
  if (!ask_bar()) content += LIST_END;
  scroll_max = content > bottom - top ? content - (bottom - top) : 0;
  if (scroll > scroll_max) scroll = scroll_max;
  if (scroll < 0) scroll = 0;
  pk_clip(fb, 0, top, W, bottom - top);
  int y = top - scroll, hx = ALT(MARGIN, W / 2 - ASK_HEAD_W / 2);
  snprintf(who, sizeof who, "%s%s%s", m->from, ques.part[0] ? " · " : "", ques.part);
  if (y + head > top) {
    pk_text(fb, fit(b, sizeof b, who, FONT(14_500), ASK_HEAD_W), ALT(hx, W / 2), y + P(16), FONT(14_500), C(SILVER), at);
    wrap_in(fb, m->text, hx, y + P(41), ASK_HEAD_W, FONT(19_650), C(PAPER), P(23), at, -32768, 32767);
  }
  y += head;
  if (mute) wrap_in(fb, T(TALK_SETUP_HEAR), hx, y + P(14), ASK_HEAD_W, FONT(15_500), C(SILVER), P(20), at, -32768, 32767);
  for (int i = 0; i < ques.n; y += h[i++] + gap) {
    if (y >= bottom || y + h[i] <= top) continue;
    int y0 = y < top ? top : y, y1 = y + h[i] > bottom ? bottom : y + h[i];
    if (y1 > P(264)) y1 = P(264);
    pk_span(&L, y0, y1 > y0 ? y1 : y0 + 1, ALT(0, P(4)), &x, &w);
    if (!L.round) w -= P(6);  // the scroll bar's
    bool on = is_pressed(x, y) && !ques.many;
    pk_notched(fb, x, y, w, h[i], on ? C(YELLOW) : is_pressed(x, y) ? C(RAISED) : C(GRAPHITE), 6);
    int line = y + (h[i] - mine.lines[i] * step - mine.under[i] * under) / 2 + P(16), tx = x + P(52);
    if (ques.many) {
      bool ticked = mine.picks >> i & 1;
      int side = P(26), dot = D(2);
      pk_notched(fb, x + P(14), y + (h[i] - side) / 2, side, side, ticked ? C(YELLOW) : is_pressed(x, y) ? C(DIM) : C(RAISED), 3);
      if (ticked) pk_art(fb, pk_icon("check"), x + P(14) + (side - ICON * dot) / 2, y + (h[i] - ICON * dot) / 2, dot, C(LEAD));
    } else {
      snprintf(b, sizeof b, "%d", i + 1);
      pk_text(fb, b, x + P(27), y + h[i] / 2 + P(6), FONT(17_600), on ? C(LEAD) : C(YELLOW), PK_CENTER);
    }
    wrap_in(fb, ques.label[i], tx, line, ASK_LABEL_W, FONT(17_600), on ? C(LEAD) : C(PAPER), step, PK_LEFT, -32768, 32767);
    if (mine.under[i]) wrap_in(fb, ques.note[i], tx, line + mine.lines[i] * step - P(2), ASK_LABEL_W, FONT(14_500), on ? C(LEAD) : C(SILVER), under, PK_LEFT, -32768, 32767);
    target(x, y, w, h[i], A_PICK, i);
  }
  pk_unclip(fb);
  scrollbar(fb, top, bottom - top, scroll, content);
  title_bar(fb, T(QUESTION_TITLE), true, NULL);
  if (!ask_bar()) return;
  // The bar, over the rows for a finger too. What is under it is nearest to it (hit), which makes it 7 mm.
  pk_span(&L, ASK_BAR, ASK_BAR + ASK_BAR_H, ALT(0, P(4)), &x, &w);
  if (!ques.many) {
    pk_art(fb, pk_icon("mic"), W / 2 - P(92), ASK_BAR + (ASK_BAR_H - ICON * D(2)) / 2, D(2), C(YELLOW));
    pk_text(fb, ques.n ? T(QUESTION_SPEAK) : T(TALK_HOLD), W / 2 + P(12), ASK_BAR + P(27), FONT(14_600), C(PAPER), PK_CENTER);
    target(x, ASK_BAR, w, ASK_BAR_H, A_SPEAK, 0);
    return;
  }
  int half = ask_hears() ? (w - GAP) / 2 : w, right = x + w - half;
  if (ask_hears()) {
    pk_notched(fb, x, ASK_BAR, half, ASK_BAR_H, is_pressed(x, ASK_BAR) ? C(RAISED) : C(GRAPHITE), 6);
    pk_art(fb, pk_icon("mic"), x + (half - ICON * D(3)) / 2, ASK_BAR + (ASK_BAR_H - ICON * D(3)) / 2, D(3), C(YELLOW));
    target(x, ASK_BAR, half, ASK_BAR_H, A_SPEAK, 0);
  }
  pk_notched(fb, right, ASK_BAR, half, ASK_BAR_H, !mine.picks ? C(GRAPHITE) : is_pressed(right, ASK_BAR) ? C(SILVER) : C(YELLOW), 6);
  pk_text(fb, T(BUTTON_SEND), right + half / 2, ASK_BAR + P(28), FONT(17_600), mine.picks ? C(LEAD) : C(DIM), PK_CENTER);
  target(right, ASK_BAR, half, ASK_BAR_H, mine.picks ? A_ANSWER : A_NONE, 2);
}

// What was heard, for the person to see before it goes.
static void question_said(pk_fb_t *fb, const pk_msg_t *m) {
  const int top = ALT(P(66), P(106)), bottom = ALT(P(160), P(250)), step = P(23);
  const pk_anchor_t at = ALT(PK_LEFT, PK_CENTER);
  const int tw = ASK_HEAD_W, x = ALT(MARGIN, W / 2 - tw / 2);
  char b[160], who[112];
  int content = wrap_in(NULL, mine.said, 0, 0, tw, FONT(16_500), 0, step, PK_LEFT, 0, 0) * step + P(6), view = bottom - top;
  scroll_max = content > view ? content - view : 0;
  if (scroll > scroll_max) scroll = scroll_max;
  if (scroll < 0) scroll = 0;
  pk_clip(fb, 0, top, W, view);
  wrap_in(fb, mine.said, x, top + P(17) - scroll, tw, FONT(16_500), C(YELLOW), step, at, -32768, 32767);
  pk_unclip(fb);
  scrollbar(fb, top, view, scroll, content);
  title_bar(fb, T(QUESTION_YOURS), true, NULL);
  snprintf(who, sizeof who, "%s%s%s", m->from, ques.part[0] ? " · " : "", ques.part);
  pk_text(fb, fit(b, sizeof b, who, FONT(14_500), tw), ALT(x, W / 2), ALT(P(58), P(96)), FONT(14_500), C(SILVER), at);
  pair(fb, (btn_t){T(QUESTION_AGAIN), B_SECONDARY, A_ANSWER, 0}, (btn_t){T(BUTTON_SEND), B_PRIMARY, A_ANSWER, 1});
}

static void scr_question(pk_fb_t *fb, const pk_msg_t *m) {
  question_open(m);
  if (hearing_answer() && tk.state == PK_TALK_LISTENING) talk_listening(fb, T(QUESTION_YOURS));
  else if (hearing_answer()) talk_waiting(fb, tick_now, T(QUESTION_YOURS));
  else if (shown.step == ASK_SAID) question_said(fb, m);
  else if (shown.step == ASK_FAILED) talk_failed(fb, T(QUESTION_YOURS), mine.said);
  else question_list(fb, m);
}

static void question_answer(uint8_t picks, const char *said, uint32_t now) {
  pk_queued_t *q = shown.q;
  if (host->answer) host->answer(q->m.id, picks, said);
  pk_queue_drop(q);
  answered_at = now ? now : 1;
  if (message_next(now)) toast.until = 0;
  else show_toast(TX_TOAST_ANSWERED, "check", now);
}

static void scr_talk(pk_fb_t *fb, const pk_ui_status_t *st, uint32_t now) {
  switch (tk.state) {
    case PK_TALK_LISTENING: talk_listening(fb, T(ASSISTANT_TITLE)); return;
    case PK_TALK_SENDING:
    case PK_TALK_THINKING: talk_waiting(fb, now, T(ASSISTANT_TITLE)); return;
    case PK_TALK_REPLY:
    case PK_TALK_DONE: talk_reply(fb); return;
    case PK_TALK_FAILED: talk_failed(fb, T(ASSISTANT_TITLE), tk.why); return;
    case PK_TALK_IDLE: break;
  }
  const char *head;
  char buf[160];
  const char *body = talk_not(st, &head, buf, sizeof buf);
  if (body) {
    message(fb, T(ASSISTANT_TITLE), pk_icon("mic-off"), 6, head, body);
    return;
  }
  title_bar(fb, T(ASSISTANT_TITLE), true, NULL);
  bool before = st->cloud.said > 0;  // on its right, a page with what was said
  if (before) page_dots(fb, 2, 0, st->cloud.works ? ALT(P(225), P(304)) : ALT(P(218), P(304)));
  if (st->cloud.works) {
    art_mid(fb, &pk_logo, ALT(P(46), P(86)), ALT(D(6), D(7)), C(PAPER));
    pk_text(fb, T(TALK_HOLD), W / 2, ALT(P(136), P(194)), FONT(19_650), C(PAPER), PK_CENTER);
    work_card(fb, ALT(P(156), P(214)));
    return;
  }
  art_mid(fb, &pk_logo, ALT(P(46), P(96)), ALT(8, D(9)), C(PAPER));
  pk_text(fb, T(TALK_HOLD), W / 2, ALT(P(164), P(222)), FONT(19_650), C(PAPER), PK_CENTER);
  if (!before) {
    wrapped_mid(fb, T(TALK_HOLD_HELP), ALT(P(192), P(250)), 2, FONT(15_500), C(SILVER), P(20));
    return;
  }
  pk_text(fb, T(TALK_BEFORE), W / 2, ALT(P(190), P(248)), FONT(14_500), C(SILVER), PK_CENTER);
  target(W / 2 - P(100), ALT(P(173), P(231)), P(200), P(61), A_OPEN, S_SAID);
}

// ---------------------------------------------------------------- what was said to the Assistant before

static int said_id;
static bool said_of(int id, pk_said_t *out) {
  for (int i = 0; host && host->said && host->said(i, out); i++)
    if (out->id == id) return true;
  return false;
}

// The rows, copied from the host once, when what was said changes: a finger dragging the list only draws them.
static PK_SLOW_RAM struct { uint32_t rev; int n; struct { int id; char when[48], asked[160], answer[160]; } row[PK_SAID_MAX]; } olds;
static PK_SLOW_RAM pk_said_t said;  // the one open, or the one being copied
static struct { uint32_t rev; int id; } said_is;  // which one is in it
static void olds_read(const pk_cloud_t *cl) {
  if (olds.rev == cl->day_rev && olds.n == cl->said) return;
  olds.rev = cl->day_rev, olds.n = 0, said_is.id = 0;
  while (olds.n < cl->said && olds.n < PK_SAID_MAX && host->said(olds.n, &said)) {
    typeof(olds.row[0]) *r = &olds.row[olds.n++];
    r->id = said.id, start_of(r->when, sizeof r->when, said.when);
    start_of(r->asked, sizeof r->asked, said.asked), start_of(r->answer, sizeof r->answer, said.answer);
  }
}

static void scr_said(pk_fb_t *fb, const pk_ui_status_t *st) {
  olds_read(&st->cloud);
  const int h = P(66), step = P(71), content = olds.n * step - (step - h) + LIST_END;
  char b[170];
  list_begin(fb, content);
  for (int i = 0; i < olds.n; i++) {
    int y = LIST_Y + i * step - scroll, x, w;
    if (y > H || y + h < LIST_Y || !row_fits(y, h, &x, &w)) continue;
    bool down = is_pressed(x, y);
    target(x, y, w, h, A_SAID, olds.row[i].id);
    if (!pk_shows(fb, y, h)) continue;
    pk_notched(fb, x, y, w, h, down ? C(RAISED) : C(GRAPHITE), 6);
    pk_text(fb, fit(b, sizeof b, olds.row[i].asked, FONT(15_600), w - P(26)), x + P(13), y + P(23), FONT(15_600), C(YELLOW), PK_LEFT);
    pk_text(fb, fit(b, sizeof b, olds.row[i].answer, FONT(14_500), w - P(26)), x + P(13), y + P(41), FONT(14_500), C(PAPER), PK_LEFT);
    pk_text(fb, olds.row[i].when, x + P(13), y + P(58), FONT(14_500), C(DIM), PK_LEFT);
  }
  list_end(fb, content, T(SAID_TITLE));
}

// The one open, copied once too. False when it is no longer there.
static bool said_open(void) {
  uint32_t rev = status_now()->cloud.day_rev;
  if (said_is.id == said_id && said_is.rev == rev) return true;
  if (!said_of(said_id, &said)) return said_is.id = 0, false;
  return said_is.id = said_id, said_is.rev = rev, true;
}

static void scr_said_one(pk_fb_t *fb) {
  static PK_SLOW_RAM lines_t l;
  if (!said_open()) return title_bar(fb, T(SAID_TITLE), true, NULL);
  const pk_font_t *f = FONT(16_500);
  const pk_anchor_t at = ALT(PK_LEFT, PK_CENTER);
  int step = P(22), y = ALT(P(56), P(94)), x, w;
  pk_span(&L, y - P(14), y + P(24), P(6), &x, &w);
  int asked = wrapped_most(fb, said.asked, x, y, w, FONT(15_600), C(YELLOW), P(19), 2, at);
  int top = y + asked * P(19) - P(10), bottom = ALT(P(164), P(238));
  pk_span(&L, top, bottom, P(6), &x, &w);
  if (!L.round) w -= P(6);  // the scroll bar's
  lay(&l, (uint32_t)said_id, said.answer, w, f);
  int content = l.n * step + P(6), view = bottom - top;
  scroll_max = content > view ? content - view : 0;
  if (scroll > scroll_max) scroll = scroll_max;
  if (scroll < 0) scroll = 0;
  pk_clip(fb, 0, top, W, view);
  for (int i = 0; i < l.n; i++) line_of(fb, &l, i, said.answer, x, top + P(17) - scroll + i * step, f, C(PAPER), at);
  pk_unclip(fb);
  scrollbar(fb, top, view, scroll, content);
  title_bar(fb, said.when, true, NULL);
  pair(fb, (btn_t){T(BUTTON_ERASE), B_SECONDARY, A_DAY, PK_DAY_FORGET},
       (btn_t){T(BUTTON_LISTEN), status_now()->cloud.talks && host->talk_turn ? B_PRIMARY : B_DISABLED, A_SAID_LISTEN, said.id});
}

// ---------------------------------------------------------------- the recorder (docs/recorder.md)

static void line_mid(pk_fb_t *fb, const char *s, int y, const pk_font_t *f, uint16_t color) { pk_text(fb, s, W / 2, y, f, color, PK_CENTER); }

static void rec_title(pk_fb_t *fb) {
  const char *t = rec.state == PK_REC_PAUSED ? T(REC_PAUSED_TITLE) : T(REC_LIVE_TITLE);
  title_bar(fb, t, false, NULL);
  int dot = D(3);
  pk_art(fb, rec_mark(), W / 2 - pk_ptext_width(t, D(2)) / 2 - 5 * dot - P(8), ALT(P(13), P(50)) - (5 * dot - 7 * D(2)) / 2, dot, C(RED));
}

static void rec_live(pk_fb_t *fb, const pk_ui_status_t *st) {
  static const uint8_t FLAT[PK_TALK_LEVELS];
  bool paused = rec.state == PK_REC_PAUSED;
  char t[12], buf[64];
  rec_title(fb);
  rec_time(t, sizeof t);
  int dot = ALT(P(6), D(6));
  while (dot > 2 && pk_ptext_width(t, dot) > W - 4 * MARGIN) dot--;
  big_time(fb, t, ALT(P(46), P(86)), dot, paused ? C(SILVER) : C(PAPER), NULL);
  bars(fb, paused ? FLAT : rec.level, ALT(P(117), P(172)), paused ? C(RAISED) : C(ORANGE));
  int y = ALT(P(155), P(224));
  if (rec.away) {
    if (st->wifi == PK_WIFI_CONNECTED) pk_say(buf, sizeof buf, TX_REC_AWAY, PK_NUM(rec.room_min));
    else pk_say(buf, sizeof buf, TX_REC_OFFLINE, PK_NUM(rec.room_min));
    line_mid(fb, buf, y, FONT(14_500), C(ORANGE));
  }
  else line_mid(fb, paused ? T(REC_NOTHING_NOW) : T(REC_LEAVE), y, FONT(14_500), C(DIM));
  pair(fb, (btn_t){T(BUTTON_STOP), B_SECONDARY, A_OPEN, S_REC_STOP},
       (btn_t){paused ? T(BUTTON_RESUME) : T(BUTTON_PAUSE), B_PRIMARY, A_TOGGLE, 0});
}

static void scr_rec_stop(pk_fb_t *fb) {
  char buf[48];
  int n = rec.seconds / 60;
  rec_title(fb);
  line_mid(fb, T(REC_STOP), ALT(P(84), P(130)), FONT(19_650), C(PAPER));
  line_mid(fb, n > 1 ? pk_say(buf, sizeof buf, TX_REC_LENGTH, PK_NUM(n)) : n ? T(REC_LENGTH_ONE) : T(REC_LENGTH_SHORT), ALT(P(112), P(160)), FONT(16_500), C(SILVER));
  line_mid(fb, T(REC_NEXT), ALT(P(134), P(182)), FONT(16_500), C(SILVER));
  pair(fb, (btn_t){T(BUTTON_BACK), B_SECONDARY, A_REC_OK, 0}, (btn_t){T(BUTTON_FINISH), B_PRIMARY, A_REC_STOP, 0});
}

// Something went wrong: what, why, and one button.
static void rec_wrong(pk_fb_t *fb, const char *head, const char *why, btn_t b) {
  title_bar(fb, T(REC_TITLE), true, NULL);
  art_mid(fb, pk_icon("warning"), ALT(P(42), P(84)), D(4), C(PAPER));
  line_mid(fb, head, ALT(P(100), P(146)), FONT(19_650), C(PAPER));
  wrapped_mid(fb, why, ALT(P(122), P(172)), ALT(3, 4), FONT(15_500), C(SILVER), ALT(P(18), P(20)));
  one(fb, b.label, b.kind, b.act, b.arg);
}

static void rec_wait(pk_fb_t *fb) {
  bool here = rec.away && rec.pending;  // it did not leave the gadget yet
  title_bar(fb, T(REC_TITLE), true, NULL);
  art_mid(fb, pk_app("recorder"), ALT(P(42), P(78)), D(4), C(PAPER));
  line_mid(fb, here ? T(REC_WAITING) : T(REC_WRITING), ALT(P(132), P(176)), FONT(19_650), C(PAPER));
  if (here) {
    wrapped_mid(fb, T(REC_WAITING_HELP), ALT(P(158), P(204)), 4, FONT(16_500), C(SILVER), P(20));
    return;
  }
  line_mid(fb, T(REC_WRITING_HELP), ALT(P(158), P(204)), FONT(16_500), C(SILVER));
  wrapped_mid(fb, T(REC_WRITING_NOTICE), ALT(P(184), P(230)), 2, FONT(16_500), C(SILVER), P(20));
}

// Recording needs an account to send to; the internet can come later. Why not now, or NULL.
static const char *rec_not(const pk_ui_status_t *st, const char **head) {
  const pk_cloud_t *cl = &st->cloud;
  if (!cl->linked) return *head = T(TALK_UNLINKED), T(TALK_UNLINKED_HELP);
  return cl->state == PK_CLOUD_PAIRED && !cl->records ? (*head = T(REC_NOT_STARTED), T(REC_OLD)) : NULL;
}

static void rec_start(pk_fb_t *fb, const pk_ui_status_t *st) {
  const char *head, *why = rec_not(st, &head);
  if (why) return message(fb, T(REC_TITLE), pk_app("recorder"), 3, head, why);
  title_bar(fb, T(REC_TITLE), true, NULL);
  art_mid(fb, pk_app("recorder"), ALT(P(42), P(78)), D(4), C(PAPER));
  line_mid(fb, T(REC_HEAD), ALT(P(128), P(172)), FONT(18_650), C(PAPER));
  line_mid(fb, rec.pending && rec.away ? T(REC_LAST_WAITS) : T(REC_HELP), ALT(P(150), P(196)), FONT(14_500), C(SILVER));
  one(fb, T(BUTTON_BEGIN), B_PRIMARY, A_REC, 0);
}

static const char *minutes_when(char *out, size_t n, const pk_ui_status_t *st) {
  time_t at = (time_t)mins.at;
  struct tm lt;
  localtime_r(&at, &lt);
  char m[4], d[4], mo[4];
  snprintf(m, sizeof m, "%02d", lt.tm_min % 60), snprintf(d, sizeof d, "%d", lt.tm_mday % 32), snprintf(mo, sizeof mo, "%d", (lt.tm_mon + 1) % 13);
  int long_ = (mins.seconds + 30) / 60;
  if (!long_) long_ = 1;
  if (st->time_ok && st->mday == lt.tm_mday && st->mon == lt.tm_mon) return pk_say(out, n, TX_REC_TODAY, PK_NUM(lt.tm_hour), m, PK_NUM(long_));
  bool day_first = pk_language() == PK_LANG_PT_BR;  // as each text has them
  return pk_say(out, n, TX_REC_DAY, day_first ? d : mo, day_first ? mo : d, PK_NUM(lt.tm_hour), m, PK_NUM(long_));
}

// Where each line starts is worked out once for a text, as in talk_reply.
#define MINUTES_LINES 180
static void rec_minutes(pk_fb_t *fb, const pk_ui_status_t *st) {
  static PK_SLOW_RAM struct { uint32_t rev; int n, titles; uint16_t from[MINUTES_LINES]; uint8_t len[MINUTES_LINES]; bool head[MINUTES_LINES]; } l;
  const pk_font_t *f = FONT(14_500), *hf = FONT(15_600);
  const int top = ALT(P(40), P(78)), h = ALT(P(121), P(164)), step = P(19), in = P(10);
  int x, w;
  pk_span(&L, top, top + h, ALT(0, P(6)), &x, &w);
  pk_notched(fb, x, top, w, h, C(GRAPHITE), 6);
  int tw = w - 2 * in - P(6);
  if (l.rev != mins_had) {
    l.rev = mins_had, l.n = 0;
    l.titles = wrap_in(NULL, mins.title, 0, 0, tw, hf, 0, step, PK_LEFT, 0, 0);
    for (const char *s = mins.text; *s && l.n < MINUTES_LINES;) {
      bool head = s[0] == '#' && s[1] == ' ';
      if (head) s += 2;
      while (*s && *s != '\n' && l.n < MINUTES_LINES) {
        int len = line_len(s, tw, head ? hf : f);
        l.from[l.n] = (uint16_t)(s - mins.text), l.len[l.n] = (uint8_t)len, l.head[l.n++] = head;
        for (s += len; *s == ' '; s++) {}
      }
      while (*s == '\n') s++;
    }
  }
  const int y0 = top + P(6), y1 = top + h - P(6), base = P(14);
  int heads = 0;
  for (int i = 0; i < l.n; i++) heads += l.head[i] && (!i || !l.head[i - 1]);
  int content = (l.titles + 1 + l.n) * step + heads * step / 2 + P(4), view = y1 - y0;
  scroll_max = content > view ? content - view : 0;
  if (scroll > scroll_max) scroll = scroll_max;
  if (scroll < 0) scroll = 0;
  char line[96];
  int y = y0 + base - scroll;
  pk_clip(fb, x, y0, w, view);
  wrap_in(fb, mins.title, x + in, y, tw, hf, C(PAPER), step, PK_LEFT, -32768, 32767);
  y += l.titles * step;
  pk_text(fb, minutes_when(line, sizeof line, st), x + in, y, f, C(DIM), PK_LEFT);
  y += step;
  for (int i = 0; i < l.n; i++, y += step) {
    if (l.head[i] && (!i || !l.head[i - 1])) y += step / 2;
    if (y < y0 - P(6) || y - step > y1) continue;
    snprintf(line, sizeof line, "%.*s", l.len[i], mins.text + l.from[i]);
    pk_text(fb, line, x + in, y, l.head[i] ? hf : f, l.head[i] ? C(YELLOW) : C(PAPER), PK_LEFT);
  }
  pk_unclip(fb);
  if (scroll_max) {
    int bx = x + w - P(6), th = view * view / content;
    if (th < P(12)) th = P(12);
    pk_rect(fb, bx, y0, P(3), view, C(RAISED));
    pk_rect(fb, bx, y0 + (view - th) * scroll / scroll_max, P(3), th, C(SILVER));
  }
  title_bar(fb, T(REC_MINUTES_TITLE), true, NULL);
  one(fb, T(BUTTON_LISTEN), B_PRIMARY, A_REC_LISTEN, 0);
}

static void rec_keep(pk_fb_t *fb) {
  title_bar(fb, T(REC_MINUTES_TITLE), true, NULL);
  line_mid(fb, T(REC_KEEP), ALT(P(78), P(120)), FONT(19_650), C(PAPER));
  line_mid(fb, T(REC_KEEP_TEXT), ALT(P(108), P(150)), FONT(15_500), C(SILVER));
  int x, w;
  pk_span(&L, ALT(P(114), P(158)), ALT(P(150), P(196)), P(18), &x, &w);
  wrapped_most(fb, T(REC_KEEP_HELP), x, ALT(P(128), P(172)), w, FONT(15_500), C(SILVER), P(19), 2, PK_CENTER);
  pair(fb, (btn_t){T(BUTTON_TEXT_ONLY), B_SECONDARY, A_REC_KEEP, PK_MINUTES_DROP}, (btn_t){T(BUTTON_KEEP), B_PRIMARY, A_REC_KEEP, PK_MINUTES_KEEP});
}

static void scr_rec(pk_fb_t *fb, const pk_ui_status_t *st) {
  switch (rec_view()) {
    case R_START: rec_start(fb, st); break;
    case R_LIVE: rec_live(fb, st); break;
    case R_STOPPED: rec_wrong(fb, reco.not_begun ? T(REC_NOT_STARTED) : T(REC_STOPPED), pk_t(reco.stopped), (btn_t){T(BUTTON_OK), B_PRIMARY, A_REC_OK, 0}); break;
    case R_WAIT: rec_wait(fb); break;
    case R_MINUTES: rec_minutes(fb, st); break;
    case R_KEEP: rec_keep(fb); break;
    case R_FAILED: rec_wrong(fb, T(REC_FAILED), mins.text, (btn_t){T(BUTTON_AGAIN), B_PRIMARY, A_REC_AGAIN, 0}); break;
  }
}

static bool occupied(void);
// Every pass: the recorder's news and the minutes'. One that ended by itself takes the screen, with the reason.
static void rec_step(const pk_cloud_t *cl, uint32_t now) {
  if (!host || !host->rec) return;
  host->rec(&rec);
  if (cl->minutes_rev != mins_had) {
    mins_had = cl->minutes_rev;
    if (!host->minutes || !host->minutes(&mins)) mins.id[0] = 0;
    if (screen == S_REC) scroll = 0, reco.keep = false;
  }
  if (screen == S_REC_STOP && !recording()) back();
  if (rec.ended == reco.ended || (screen != S_REC && occupied())) return;
  reco.ended = rec.ended;
  pk_ui_wake(now), toast.until = 0;
  if (screen != S_REC) go(S_REC);
  reco.stopped = rec.why, reco.not_begun = false, scroll = 0;
}

// ---------------------------------------------------------------- the brain on the gadget (docs/brain.md)

// A long work: what it is, what it is at, and a button to stop it. With more than one, another button to the next.
static void scr_work(pk_fb_t *fb, const pk_ui_status_t *st, uint32_t now) {
  static PK_SLOW_RAM pk_work_t job;
  char of[24], b[140], line[144];
  title_bar(fb, T(ASSISTANT_TITLE), true, NULL);
  if (!host->work || !host->work(work_at, &job)) return;
  int x, w, y = ALT(P(56), P(92)), d = D(2), at = 0;
  bool more = st->cloud.works > 1;
  if (more) at = snprintf(b, sizeof b, "%s · ", pk_say(of, sizeof of, TX_WORK_OF, PK_NUM(work_at + 1), PK_NUM(st->cloud.works)));
  snprintf(b + at, sizeof b - (size_t)at, "%s", job.title);
  pk_span(&L, y - P(14), y + P(4), P(6), &x, &w);
  pk_text(fb, fit(line, sizeof line, b, FONT(14_500), w), W / 2, y, FONT(14_500), C(DIM), PK_CENTER);
  // What is done, checked, and under it what it does now.
  x = ALT(P(16), P(82)), y = ALT(P(88), P(126));
  int tx = x + 9 * d + P(10), room = W - ALT(MARGIN, P(48)) - tx;
  for (int i = 0; i < 2; i++) {
    if (!job.steps[i][0]) continue;
    pk_art(fb, pk_icon("check"), x, y - ICON * d + P(2), d, C(YELLOW));
    pk_text(fb, fit(line, sizeof line, job.steps[i], FONT(16_500), room), tx, y, FONT(16_500), C(SILVER), PK_LEFT);
    y += P(30);
  }
  for (int i = 0; i < 3; i++) pk_rect(fb, x + i * 3 * d, y - 5 * d, 2 * d, 2 * d, (int)(now / 300 % 3) == i ? C(ORANGE) : C(RAISED));
  wrapped_most(fb, job.doing[0] ? job.doing : T(WORK_WAITING), tx, y, room, FONT(16_600), C(PAPER), P(20), 2, PK_LEFT);
  pair(fb, (btn_t){T(BUTTON_STOP), B_SECONDARY, A_WORK_STOP, job.id},
       more ? (btn_t){T(BUTTON_NEXT), B_SECONDARY, A_WORK_NEXT, 0} : (btn_t){T(BUTTON_LEAVE), B_SECONDARY, A_BACK, 0});
}

static void tell(const char *icon, uint32_t now) {  // what is in toast.words
  toast.by = 0, toast.text = TX_NONE, toast.icon = icon, toast.until = now + 2500;
}

static const char *plug_named(const char *id) {  // on, by its id
  static pk_plugin_info_t p;
  for (int i = 0; pk_plugins_get(i, &p); i++)
    if (p.state == PK_PLUGIN_ON && !strcmp(p.id, id)) return p.id;
  return NULL;
}
static bool opens(const char *name);

static pk_running_t clock_is(pk_do_t which) {
  if (which == PK_DO_TIMER) return tm_.st == T_RUNNING ? PK_CLOCK_RUNNING : tm_.st == T_PAUSED ? PK_CLOCK_PAUSED : PK_CLOCK_IDLE;
  if (which == PK_DO_POMODORO) return pomo.running ? PK_CLOCK_RUNNING : pomo.started ? PK_CLOCK_PAUSED : PK_CLOCK_IDLE;
  return sw.running ? PK_CLOCK_RUNNING : sw.acc ? PK_CLOCK_PAUSED : PK_CLOCK_IDLE;
}

static pk_order_done_t order_clock(const pk_order_t *o, uint32_t now) {
  pk_running_t is = clock_is(o->what);
  bool ok = o->act == PK_ACT_LOOK || (o->act == PK_ACT_PAUSE && is == PK_CLOCK_RUNNING) || (o->act == PK_ACT_RESUME && is == PK_CLOCK_PAUSED) ||
            (o->act == PK_ACT_STOP && (is != PK_CLOCK_IDLE || (o->what == PK_DO_TIMER && tm_.st == T_DONE)));
  if (o->act == PK_ACT_START) {
    ok = true;
    if (o->what == PK_DO_TIMER) {
      ok = o->value >= 5 && o->value <= 99 * 60;
      if (ok) timer_start((uint32_t)o->value * 1000, now);
    } else if (is != PK_CLOCK_RUNNING) {
      if (o->what == PK_DO_POMODORO) pomo_toggle(now);
      else sw_toggle(now);
    }
  } else if (ok && (o->act == PK_ACT_PAUSE || o->act == PK_ACT_RESUME)) {
    if (o->what == PK_DO_TIMER) timer_toggle(now);
    else if (o->what == PK_DO_POMODORO) pomo_toggle(now);
    else sw_toggle(now);
  } else if (ok && o->act == PK_ACT_STOP) {
    if (o->what == PK_DO_TIMER) tm_.st = T_IDLE;
    else if (o->what == PK_DO_POMODORO) pomo_over();
    else memset(&sw, 0, sizeof sw);
  }
  is = clock_is(o->what);
  uint32_t ms = o->what == PK_DO_TIMER ? timer_left(now) + 999 : o->what == PK_DO_POMODORO ? pomo_left(now) + 999 : sw_ms(now);
  if (ok && o->act != PK_ACT_LOOK) {
    const char *name = o->what == PK_DO_TIMER ? T(APP_TIMER) : o->what == PK_DO_POMODORO ? T(APP_POMODORO) : T(APP_STOPWATCH);
    char t[8];
    fmt_mmss(t, sizeof t, o->what == PK_DO_STOPWATCH ? ms : ms - 999, o->what != PK_DO_STOPWATCH);
    if (is == PK_CLOCK_RUNNING) pk_say(toast.words, sizeof toast.words, TX_ORDER_CLOCK, name, t);
    else if (is == PK_CLOCK_PAUSED) pk_say(toast.words, sizeof toast.words, TX_ORDER_PAUSED, name);
    else pk_say(toast.words, sizeof toast.words, TX_ORDER_STOPPED, name);
    tell(o->what == PK_DO_STOPWATCH ? "play" : "timer", now);
  }
  return (pk_order_done_t){.ok = ok, .now = is == PK_CLOCK_IDLE ? 0 : (int)(ms / 1000), .clock = is};
}

static pk_order_done_t order_level(const pk_order_t *o, uint32_t now) {
  bool light = o->what == PK_DO_BRIGHTNESS;
  int *level = light ? &brightness : &volume, least = light ? 10 : 0, to = o->by ? *level + o->value : o->value;
  *level = to < least ? least : to > 100 ? 100 : to;
  if (light && host->set_brightness) host->set_brightness(brightness);
  if (!light && host->set_volume) host->set_volume(volume);
  if (host->save) host->save(light ? "bright" : "volume", *level);
  pk_say(toast.words, sizeof toast.words, TX_ORDER_LEVEL, light ? T(SETTINGS_BRIGHTNESS) : T(SETTINGS_VOLUME), PK_NUM(*level));
  tell(light ? "brightness" : volume ? "speaker" : "mute", now);
  return (pk_order_done_t){.ok = true, .now = *level};
}

// What the brain asks for while the person talks with it: done here, shown, and told back, so it never says that it did
// something that it did not. An app opens after the answer: opening it now would cut the voice.
#define WISH_MS 1500
static void order_step(uint32_t now) {
  static PK_SLOW_RAM pk_order_t o;
  if (host && host->order && host->order(&o)) {
    pk_order_done_t how = {0};
    if (first_start) (void)0;
    else if (o.what == PK_DO_VOLUME || o.what == PK_DO_BRIGHTNESS) how = order_level(&o, now);
    else if (o.what == PK_DO_OPEN) {
      how.ok = opens(o.app);
      if (how.ok) memcpy(wish.app, o.app, sizeof wish.app), wish.at = 0;
    } else if (o.what != PK_DO_UNKNOWN) how = order_clock(&o, now);
    host->order_done(&how);
  }
  if (!wish.app[0]) return;
  if (screen != S_TALK || tk.state == PK_TALK_LISTENING || touch.down) wish.app[0] = 0;  // the person went on by themselves
  else if (talk_busy()) wish.at = 0;
  else if (!wish.at) wish.at = now | 1;
  else if (now - wish.at >= WISH_MS) {
    char app[sizeof wish.app];
    memcpy(app, wish.app, sizeof app), wish.app[0] = 0;
    pk_ui_open(app, now);
  }
}

// A finger that stays where it came down starts the talk; on an answer it may be about to scroll, so a little later.
#define TALK_FINGER_MS 250
#define TALK_AWAY P(56)
static void glide(int goal) {
  int by = (goal - scroll) / 6;
  scroll += by ? by : goal > scroll ? 1 : goal < scroll ? -1 : 0;
}
static bool can_hear(void);
static void hear_begin(void);
static void voice_step(void);
static void talk_step(uint32_t now) {
  if (host && host->talk && (screen == S_TALK || voice.on || tk.state != PK_TALK_IDLE)) host->talk(&tk);
  voice_step();
  bool rests = touch.down && !touch.moved && !touch.held && !slide.on && !talk.boot;
  // On a question the whole screen hears, its answers too: there it takes longer than a tap.
  bool over = asks_here() && pressed >= 0 && targets[pressed].act != A_BACK, bar = over && targets[pressed].act == A_SPEAK;
  if (rests && (pressed < 0 || over) && now - touch.t0 >= TALK_FINGER_MS * (over && !bar ? 2 : 1) && can_hear())
    talk.finger = touch.held = true, pressed = -1, hear_begin();
  if (part.goal >= 0 && screen == S_PLUGIN_APP && !touch.down) glide(part.goal > scroll_max ? scroll_max : part.goal);
  if (screen != S_TALK) return;
  bool reading = tk.state == PK_TALK_REPLY || tk.state == PK_TALK_DONE;
  if (!talk.since && (tk.state == PK_TALK_SENDING || tk.state == PK_TALK_THINKING)) talk.since = now ? now : 1;
  if (tk.state != PK_TALK_DONE) talk.ended = 0;
  else if (!talk.ended) talk.ended = now ? now : 1;
  if (rests && (pressed < 0 || targets[pressed].act != A_BACK) &&
      now - touch.t0 >= TALK_FINGER_MS * (reading ? 2 : 1) && can_talk())
    talk.finger = touch.held = true, pressed = -1, talk_begin();
  if (reading && !talk.hands) glide(talk.goal);
}

static void talk_release(bool send) {
  if (host && host->talk_end) host->talk_end(send);
  talk.finger = talk.boot = talk.cancel = false;
}

static void draw_toast(pk_fb_t *fb, uint32_t now) {
  if ((!toast.text && !toast.words[0]) || now >= toast.until) return;
  int x, w, y = ALT(P(176), P(212)), h = P(52), side = ICON * D(3);
  pk_span(&L, y, y + h, 0, &x, &w);
  pk_notched(fb, x, y, w, h, C(RAISED), 6);
  const uint16_t *picture = pk_plugins_picture(toast.by - 1, side, C(RAISED));
  if (picture) pk_image(fb, x + P(12), y + (h - side) / 2, side, side, picture);
  else pk_art(fb, pk_icon(toast.icon ? toast.icon : "check"), x + P(12), y + (h - side) / 2, D(3), C(YELLOW));
  char buf[52];
  const char *words = toast.words[0] ? fit(buf, sizeof buf, toast.words, FONT(16_600), w - P(36) - side) : pk_t(toast.text);
  pk_text(fb, words, x + P(24) + side, y + P(32), FONT(16_600), C(PAPER), PK_LEFT);
}

// ---------------------------------------------------------------- plugins (docs/plugins.md)

static void scr_plugins(pk_fb_t *fb) {
  int n = pk_plugins_count();
  if (!n) return message(fb, T(PLUGINS_TITLE), pk_icon("plugin"), 6, T(PLUGINS_NONE), T(PLUGINS_NONE_HELP));
  int content = n * ROW_STEP - (ROW_STEP - ROW_H) + LIST_END;
  list_begin(fb, content);
  pk_plugin_info_t p;
  for (int i = 0; pk_plugins_get(i, &p); i++) {
    static const pk_tx_t SAYS[] = {TX_PLUGINS_OFF, TX_PLUGINS_ON, TX_PLUGINS_FAILED, TX_PLUGINS_ASKS};
    int y = LIST_Y + i * ROW_STEP - scroll;
    if (y > H || y + ROW_H < LIST_Y) continue;
    row_of_plugin(fb, y, i, p.name, pk_t(SAYS[p.state]), p.state == PK_PLUGIN_FAILED ? C(ORANGE)
        : p.state == PK_PLUGIN_ASKS ? C(YELLOW) : C(SILVER), A_PLUGIN);
  }
  list_end(fb, content, T(PLUGINS_TITLE));
}

static int count_cans(uint32_t can) {
  int n = 0;
  for (; can; can &= can - 1) n++;
  return n;
}

// One plugin: what it is, what went wrong, and a row for each thing the person can do with it. All of it scrolls.
static void scr_plugin(pk_fb_t *fb) {
  pk_plugin_info_t p;
  if (!pk_plugins_get(plug.i, &p)) return title_bar(fb, T(PLUGIN_TITLE), true, NULL);
  bool on = p.state == PK_PLUGIN_ON, failed = p.state == PK_PLUGIN_FAILED;
  const char *said = failed ? pk_t(p.why) : p.slow ? T(PLUGIN_SLOW) : NULL;
  const pk_font_t *sf = FONT(15_500);
  int sx = MARGIN, sw = W - 2 * MARGIN - P(6), head = ALT(P(64), P(98));
  if (L.round) pk_span(&L, P(180), P(220), 0, &sx, &sw);
  int lines = said ? wrap_in(NULL, said, sx, 0, sw, sf, 0, P(20), PK_LEFT, 0, 0) : 0, y0 = head + (lines ? lines * P(20) + P(6) : 0);
  bool home_row = on && pk_plugins_can(plug.i, PK_CAN_HOME_REPLACE), set_row = on && pk_plugins_can(plug.i, PK_CAN_SETTINGS_ADD);
  int content = y0 + (3 + home_row + set_row) * ROW_STEP + LIST_END;
  list_begin(fb, content);
  char buf[64], size[16], about[40];
  size_words(size, sizeof size, (int)p.size), snprintf(about, sizeof about, "%s · %s", p.version, size);
  int top = LIST_Y - scroll;
  if (L.round) {
    plugin_art(fb, plug.i, p.icon, W / 2 - 8 * D(3), top, D(3), C(BLACK));
    pk_text(fb, fit(buf, sizeof buf, p.name, FONT(19_650), P(200)), W / 2, top + P(68), FONT(19_650), C(PAPER), PK_CENTER);
    pk_text(fb, about, W / 2, top + P(87), FONT(14_500), C(SILVER), PK_CENTER);
  } else {
    plugin_art(fb, plug.i, p.icon, MARGIN, top + P(6), D(3), C(BLACK));
    pk_text(fb, fit(buf, sizeof buf, p.name, FONT(19_650), W - 2 * MARGIN - P(66)), MARGIN + P(60), top + P(26), FONT(19_650), C(PAPER), PK_LEFT);
    pk_text(fb, about, MARGIN + P(60), top + P(47), FONT(15_500), C(SILVER), PK_LEFT);
  }
  if (lines) wrapped(fb, said, sx, top + head + P(14), sw, sf, C(ORANGE), P(20), ALT(PK_LEFT, PK_CENTER));
  int y = top + y0;
  row_toggle(fb, y, on ? T(PLUGINS_ON) : T(PLUGINS_OFF), "power", on, A_PLUGIN_TURN), y += ROW_STEP;
  if (home_row) row_toggle(fb, y, T(PLUGIN_HOME), "home", pk_plugins_home() == plug.i, A_PLUGIN_HOME), y += ROW_STEP;
  row(fb, y, T(PLUGIN_PERMISSIONS), "shield", pk_num(size, count_cans(p.can)), C(SILVER), true, A_PLUGIN_CAN, 0), y += ROW_STEP;
  if (set_row) row(fb, y, T(PLUGIN_SETTINGS), "settings", NULL, 0, true, A_PLUGIN_SET, plug.i), y += ROW_STEP;
  row(fb, y, T(PLUGIN_REMOVE), "trash", NULL, 0, false, A_OPEN, S_PLUGIN_REMOVE);
  list_end(fb, content, T(PLUGIN_TITLE));
}

// What a plugin wants to use, before it runs for the first time (`ask`), or what it was allowed. A list that does not fit
// scrolls between the head and the buttons.
static void scr_permissions(pk_fb_t *fb, bool ask) {
  pk_plugin_info_t p;
  if (!pk_plugins_get(plug.i, &p)) return;
  title_bar(fb, ask ? T(PLUGIN_ASK_TITLE) : T(PLUGIN_CAN_TITLE), !ask, NULL);
  char buf[64];
  char by[64], who[64];
  const char *sign = p.is_signed ? T(PLUGIN_SIGNED) : T(PLUGIN_UNSIGNED);
  if (ask && !p.is_signed) {
    pk_say(by, sizeof by, TX_PLUGIN_BY, p.author);
    sign = fit(who, sizeof who, by, FONT(14_500), ALT(W - 2 * MARGIN - P(42), P(200)));
  }
  if (L.round) {
    plugin_art(fb, plug.i, p.icon, W / 2 - 8 * D(3), P(70), D(3), C(BLACK));
    pk_text(fb, fit(buf, sizeof buf, p.name, FONT(19_650), P(200)), W / 2, P(138), FONT(19_650), C(PAPER), PK_CENTER);
    pk_text(fb, sign, W / 2, P(157), FONT(14_500), C(SILVER), PK_CENTER);
  } else {
    plugin_art(fb, plug.i, p.icon, MARGIN, P(38), D(2), C(BLACK));
    pk_text(fb, fit(buf, sizeof buf, p.name, FONT(18_650), W - 2 * MARGIN - P(42)), MARGIN + P(42), P(53), FONT(18_650), C(PAPER), PK_LEFT);
    pk_text(fb, sign, MARGIN + P(42), P(70), FONT(14_500), C(SILVER), PK_LEFT);
  }
  const pk_font_t *f = ALT(FONT(15_500), FONT(16_500));
  int top = ALT(P(80), P(168)), bottom = ask ? ALT(P(163), P(250)) : ALT(P(230), P(300)), view = bottom - top;
  int x, w, step = ALT(P(20), P(22)), can_step = P(26), n = count_cans(p.can);
  pk_span(&L, top, bottom, 0, &x, &w);
  if (!L.round) w -= P(6);
  const char *words = ask && !p.is_signed ? T(PLUGIN_UNSIGNED_HELP) : !n ? T(PLUGIN_ASKS_NOTHING) : NULL;
  int lines = words ? wrap_in(NULL, words, x, 0, w, f, 0, step, PK_LEFT, 0, 0) : 0, content = lines * step + n * can_step + P(8);
  scroll_max = content > view ? content - view : 0;
  scroll = scroll > scroll_max ? scroll_max : scroll < 0 ? 0 : scroll;
  pk_clip(fb, 0, top, W, view);
  int y = top - scroll;
  if (lines) wrapped(fb, words, x, y + P(18), w, f, C(SILVER), step, ALT(PK_LEFT, PK_CENTER)), y += lines * step;
  for (int i = 0; i < PK_CANS; i++) {
    if (!(p.can >> i & 1)) continue;
    int ix = ALT(MARGIN + P(4), W / 2 - P(88)), base = y + P(21);
    pk_art(fb, pk_icon(pk_can_info[i].icon), ix, base - 7 * D(2), D(2), C(YELLOW));
    pk_text(fb, pk_t(pk_can_info[i].words), ix + 9 * D(2) + P(10), base, FONT(16_500), C(PAPER), PK_LEFT);
    y += can_step;
  }
  if (scroll < scroll_max) pk_sink(fb, bottom - P(14), P(14));
  pk_unclip(fb);
  scrollbar(fb, top, view, scroll, content);
  if (ask) pair(fb, (btn_t){T(PLUGIN_REFUSE), B_SECONDARY, A_PLUGIN_ANSWER, 0},
                (btn_t){T(PLUGIN_ALLOW), B_PRIMARY, A_PLUGIN_ANSWER, 1});
}

// Settings > Memory: the flash for plugins, the big memory their code and data use, and the small one the system lives in.
// Read once a second: a picture drawn in strips says the same in all of them.
static struct { size_t free, total; } mem[3];
static void memory_read(uint32_t now) {
  static uint32_t at;
  if (mem[2].total && now - at < 1000) return;
  at = now;
  size_t most;
  pk_memory_t in, big;
  pk_port_memory(&in, &big);
  pk_plugins_room(&mem[0].free, &most, &mem[0].total);
  mem[1].free = big.free, mem[1].total = big.total, mem[2].free = in.free, mem[2].total = in.total;
}

static void scr_memory(pk_fb_t *fb) {
  static const pk_tx_t NAME[] = {TX_MEMORY_PLUGINS, TX_MEMORY_BIG, TX_MEMORY_INTERNAL};
  title_bar(fb, T(MEMORY_TITLE), true, NULL);
  int x, w, step = ALT(P(62), P(78));
  pk_span(&L, P(80), P(80) + 3 * P(72), ALT(0, P(10)), &x, &w);
  for (int i = 0; i < 3; i++) {
    int y = ALT(P(42), P(80)) + i * step, used = mem[i].total ? (int)(100 - mem[i].free * 100 / mem[i].total) : 0;
    char pct[8], free[16], total[16], says[64];
    snprintf(pct, sizeof pct, "%d%%", used);
    size_words(free, sizeof free, (int)mem[i].free), size_words(total, sizeof total, (int)mem[i].total);
    pk_say(says, sizeof says, TX_MEMORY_FREE, free, total);
    uint16_t c = used >= 90 ? C(RED) : used >= 70 ? C(ORANGE) : C(YELLOW);
    pk_text(fb, pk_t(NAME[i]), x, y + ALT(P(14), P(18)), ALT(FONT(15_600), FONT(17_600)), C(PAPER), PK_LEFT);
    if (L.round) pk_ptext(fb, pct, x + w, y + P(4), D(2), C(PAPER), PK_RIGHT);
    else pk_text(fb, pct, x + w, y + P(14), FONT(15_600), C(PAPER), PK_RIGHT);
    segments(fb, x, y + ALT(P(22), P(28)), w, 20, (used + 2) / 5, c, ALT(P(9), P(12)), D(2));
    pk_text(fb, says, x, y + ALT(P(47), P(58)), FONT(14_500), C(SILVER), PK_LEFT);
  }
}

static void scr_plugin_remove(pk_fb_t *fb) {
  title_bar(fb, T(PLUGIN_REMOVE_TITLE), false, NULL);
  pk_plugin_info_t p;
  if (!pk_plugins_get(plug.i, &p)) return;
  char buf[40];
  const pk_font_t *f = ALT(FONT(18_650), FONT(22_650));
  art_mid(fb, pk_icon("trash"), ALT(P(44), P(84)), D(6), C(RED));
  pk_text(fb, fit(buf, sizeof buf, p.name, f, P(216)), W / 2, ALT(P(124), P(178)), f, C(PAPER), PK_CENTER);
  pk_text(fb, T(PLUGIN_REMOVE_HELP), W / 2, ALT(P(148), P(206)), ALT(FONT(15_500), FONT(16_500)), C(SILVER), PK_CENTER);
  pair(fb, (btn_t){T(BUTTON_CANCEL), B_SECONDARY, A_BACK, 0}, (btn_t){T(PLUGIN_REMOVE), B_DANGER, A_CONFIRM, 0});
}

// The drawing half of pk_api_t: units become the panel's pixels here, and a plugin uses the same pieces as the core.
static pk_fb_t *canvas;    // while a plugin draws
static int units(int px) { return (px * PK_REFERENCE_DENSITY + L.density / 2) / L.density; }

static int part_y(int y) { return P(y) - part.by; }

static void p_fixed(bool on);
// Between two pages of a plugin's screen: they are one screen, of which only what is on them moves.
static bool paging(void) {
  return slide.on && slide.still.screen == S_PLUGIN_APP && (slide.kind == SL_NEXT || slide.kind == SL_PREV);
}
static void do_lens(int x, int y, int scale, int fade);
static void scr_plugin_app(pk_fb_t *fb) {
  plug_t p = showing();
  canvas = fb, part.shown = false, part.by = 0;
  pk_plugins_send(p.i, (pk_event_t){.kind = PK_EV_DRAW, .screen = p.screen, .id = p.page});
  do_lens(0, 0, 0, 0);  // a script that stopped half way leaves it on
  if (part.on) pk_unclip(fb);
  p_fixed(false);
  canvas = NULL, part.on = false, part.by = 0;
  if (!part.shown) scroll_max = 0;
}

_Static_assert(PK_TONE_LEAD == (int)PK_LEAD && PK_TONE_PAPER == (int)PK_PAPER && PK_TONE_BLACK == (int)PK_BLACK, "the palette");
_Static_assert(PK_ALIGN_LEFT == (int)PK_LEFT && PK_ALIGN_RIGHT == (int)PK_RIGHT, "the anchors");

static const pk_font_t *plugin_font(pk_size_t s) {
  switch (s) {
    case PK_SIZE_SMALL: return FONT(14_500);
    case PK_SIZE_TITLE: return ALT(FONT(18_650), FONT(22_650));
    case PK_SIZE_LABEL: return FONT(14_600);
    case PK_SIZE_STRONG: return FONT(16_600);
    case PK_SIZE_LEAD: return FONT(18_650);
    case PK_SIZE_HEAD: return FONT(19_650);
    case PK_SIZE_DISPLAY: return FONT(22_650);
    default: return ALT(FONT(15_500), FONT(16_500));
  }
}
static const pk_canvas_t *p_canvas(void) {
  static pk_canvas_t c;
  c = (pk_canvas_t){(int16_t)units(W), (int16_t)units(H), L.round, 61, (int16_t)units(LIST_Y), (int16_t)units(BUTTONS_Y)};
  return &c;
}
static pk_color_t p_tone(pk_tone_t t) { return pk_palette[(int)t < PK_COLORS ? (int)t : PK_PAPER]; }
static void p_title(const char *text) {
  if (canvas && text) title_bar(canvas, text, screen == S_PLUGIN_APP, NULL);
}
static void p_button(pk_place_t place, pk_button_kind_t kind, const char *label, uint16_t id) {
  static const bkind_t KIND[] = {B_PRIMARY, B_SECONDARY, B_DANGER, B_DISABLED};
  if (!canvas || !label) return;
  bkind_t k = KIND[kind <= PK_BUTTON_OFF ? kind : 0];
  if (place == PK_PLACE_ONE) return one(canvas, label, k, A_PLUGIN_DO, id);
  int x, w, bw = half_width(P(4));
  pk_span(&L, BUTTONS_Y, BUTTONS_Y + TOUCH, ALT(0, P(4)), &x, &w);
  button(canvas, place == PK_PLACE_LEFT ? x : x + w - bw, BUTTONS_Y, bw, label, k, NULL, A_PLUGIN_DO, id);
}
static bool p_area(int16_t x, int16_t y, int16_t w, int16_t h, uint16_t id) {
  if (!canvas) return false;
  int y0 = part_y(y), y1 = y0 + P(h);
  if (part.on && y0 < part.y0) y0 = part.y0;  // only what shows of it can be touched
  if (part.on && y1 > part.y1) y1 = part.y1;
  if (y1 <= y0) return false;
  bool held = is_pressed(P(x), y0);
  target(P(x), y0, P(w), y1 - y0, A_PLUGIN_DO, id);
  return held;
}
static void p_span(int16_t y0, int16_t y1, int16_t *x, int16_t *w) {
  int px, pw;
  pk_span(&L, P(y0), P(y1), 0, &px, &pw);
  *x = (int16_t)units(px), *w = (int16_t)units(pw);
}
static void p_rect(int16_t x, int16_t y, int16_t w, int16_t h, bool corners, pk_color_t color) {
  if (!canvas || w <= 0 || h <= 0) return;
  int x0 = P(x), y0 = part_y(y), x1 = P(x + w), y1 = part_y(y + h);  // both ends rounded: neighbors touch, without a gap
  if (corners && x1 - x0 > 4 * canvas->step && y1 - y0 > 4 * canvas->step) pk_notched(canvas, x0, y0, x1 - x0, y1 - y0, color, 6);
  else pk_rect(canvas, x0, y0, x1 - x0, y1 - y0, color);
}
static int16_t p_text(pk_size_t size, int16_t x, int16_t y, pk_align_t align, pk_color_t color, const char *utf8) {
  if (!canvas || !utf8) return 0;
  return (int16_t)units(pk_text(canvas, utf8, P(x), part_y(y), plugin_font(size), color, (pk_anchor_t)align));
}
static int16_t p_text_width(pk_size_t size, const char *utf8) {
  return utf8 ? (int16_t)units(pk_text_width(utf8, plugin_font(size))) : 0;
}
static int p_paragraph(pk_size_t size, int16_t y, int lines, pk_color_t color, const char *utf8) {
  return canvas && utf8 ? wrapped_mid(canvas, utf8, part_y(y), lines, plugin_font(size), color, P(size == PK_SIZE_SMALL || size == PK_SIZE_BODY ? 20 : 26)) : 0;
}
static int16_t p_pixel_text(int16_t x, int16_t y, uint8_t dot, pk_align_t align, pk_color_t color, const char *utf8) {
  if (!canvas || !utf8) return 0;
  return (int16_t)units(pk_ptext(canvas, utf8, P(x), part_y(y), D(dot), color, (pk_anchor_t)align));
}
static int16_t p_pixel_width(uint8_t dot, const char *utf8) { return utf8 ? (int16_t)units(pk_ptext_width(utf8, D(dot))) : 0; }
static void p_art(int16_t x, int16_t y, uint8_t dot, const char *const *rows, int count, pk_color_t color) {
  if (!canvas || !rows || count < 1 || count > 240) return;
  pk_art_t a = {"", (uint8_t)strlen(rows[0]), (uint8_t)count, rows};
  pk_art(canvas, &a, P(x), part_y(y), D(dot), color);
}
static void p_icon(const char *name, int16_t x, int16_t y, uint8_t dot, pk_color_t color) {
  if (canvas && name) pk_art(canvas, pk_icon(name), P(x), part_y(y), D(dot), color);
}
static int p_pixels(int16_t n) { return P(n); }
static void p_image(int16_t x, int16_t y, int w, int h, const pk_color_t *px) {
  if (canvas && px && w > 0 && h > 0 && w <= 4 * W && h <= 4 * H) pk_image(canvas, P(x), part_y(y), w, h, px);
}
// What stays while the pages slide is drawn where it always is, by each page in its own part of the glass.
static void p_fixed(bool on) {
  static int ox;
  if (!canvas || on == part.fixed || !paging()) return;
  if (on) ox = canvas->ox, canvas->ox = 0;
  else canvas->ox = ox;
  part.fixed = on;
}
static void status_row(void) {
  const pk_ui_status_t *st = status_now();
  if (!L.round) return status_bar(canvas, st);
  char t[8];  // in one row, in the middle: the circle has no corners
  if (st->time_ok) snprintf(t, sizeof t, "%02d:%02d", st->hour, st->min);
  else snprintf(t, sizeof t, "--:--");
  const char *bat = battery_icon(st);
  pk_ptext(canvas, t, W / 2 - P(61), P(33), D(2), C(PAPER), PK_LEFT);
  pk_art(canvas, pk_icon(wifi_icon(st)), W / 2 + P(10), P(31), D(2), wifi_color(st));
  if (bat) pk_art(canvas, pk_icon(bat), W / 2 + P(38), P(31), D(2), C(PAPER));
}
static void p_status(void) {
  if (!canvas) return;
  bool was = part.fixed;
  p_fixed(true), status_row(), p_fixed(was);
}
static void p_ring(int count, int from, int to, int16_t start, int16_t sweep, pk_color_t color) {
  if (canvas && count > 0 && count <= 120) ring(canvas, count, from, to, color, start, sweep, 3 * D(3), P(6));
}
static size_t p_readable(char *out, size_t room, const char *utf8) {
  static const struct { uint16_t from; const char *to; } NEAR[] = {
      {0x00A0, " "}, {0x2013, "-"}, {0x2014, "-"}, {0x2018, "'"}, {0x2019, "'"}, {0x201C, "\""}, {0x201D, "\""}, {0x2022, "\xC2\xB7"},
      {0x2192, ">"}, {0x00A7, "S"}, {0x20AC, "EUR"}, {0x00F1, "n"}, {0x00D1, "N"}, {0x00FC, "u"}, {0x00DC, "U"}, {0x00F6, "o"}, {0x00E4, "a"}, {0x00E8, "e"}};
  size_t n = 0;
  if (!out || !room) return 0;
  for (const char *c = utf8 ? utf8 : ""; *c;) {
    const char *was = c;
    uint32_t cp = pk_utf8_next(&c);
    const char *add = was;
    size_t len = (size_t)(c - was);
    if (!cp || c == was) break;
    if (cp == '\n') {
    } else if (cp == '\t') {
      add = " ", len = 1;
    } else if (!pk_has_glyph(FONT(14_500), cp)) {
      len = 0;
      for (int i = 0; i < NOPTS(NEAR); i++)
        if (NEAR[i].from == cp) add = NEAR[i].to, len = strlen(add);
    }
    if (len == 1 && *add == ' ' && (!n || out[n - 1] == ' ' || out[n - 1] == '\n')) continue;  // what was left out leaves no hole
    if (n + len + 1 > room) break;
    memcpy(out + n, add, len), n += len;
  }
  while (n && (out[n - 1] == ' ' || out[n - 1] == '\n')) n--;
  out[n] = 0;
  return n;
}
static int16_t p_scroll(int16_t y0, int16_t y1, int16_t content) {
  if (!canvas || part.on || y1 <= y0) return 0;
  int view = P(y1) - P(y0), whole = P(content);
  scroll_max = whole > view ? whole - view : 0;
  scroll = scroll > scroll_max ? scroll_max : scroll < 0 ? 0 : scroll;
  part.on = part.shown = true, part.by = scroll, part.y0 = P(y0), part.y1 = P(y1);
  pk_clip(canvas, 0, part.y0, W, view);
  return (int16_t)units(scroll);
}
static void p_scroll_end(void) {
  if (!canvas || !part.on) return;
  pk_unclip(canvas), part.on = false, part.by = 0;
  if (part.y1 >= H) scrollbar(canvas, part.y0, H - part.y0, scroll, scroll_max + H - part.y0);  // a list, as the core's
}
static int16_t p_scroll_rest(void) { return part.shown ? (int16_t)units(scroll_max - scroll) : -1; }
static void p_scroll_to(int16_t offset, bool take) {
  if (take || part.goal >= 0) part.goal = offset < 0 ? 0 : P(offset);
}
static bool p_clock(pk_clock_t *out) {
  const pk_ui_status_t *st = status_now();
  *out = (pk_clock_t){(uint8_t)st->hour, (uint8_t)st->min, (uint8_t)st->sec, (uint8_t)st->wday, (uint8_t)st->mday, (uint8_t)st->mon};
  return st->time_ok;
}
static void p_toast(const char *text) {
  if (!text) return;
  show_toast(TX_NONE, "plugin", tick_now), toast.by = pk_plugins_now() + 1;
  size_t n = 0;  // whole characters
  for (const char *c = text; pk_utf8_next(&c) && (size_t)(c - text) < sizeof toast.words;) n = (size_t)(c - text);
  memcpy(toast.words, text, n), toast.words[n] = 0;
}
static bool notice_of_plugin(int i, const char *from, const pk_notice_t *n) {
  pk_plugin_info_t p;
  pk_queued_t *q = pk_queue_put(i >= 0 && pk_plugins_get(i, &p) ? p.id : "", from, n);
  if (!q) return false;  // full
  q->own = i >= 0 && pk_plugins_sound(i, PK_WHEN_NOTICE, &q->clip);
  if (shown.on && q == shown.q) shown.seq = q->seq, scroll = 0;  // one more of those on the screen
  return true;
}
static void notice_over(int i, const char *id) {
  pk_plugin_info_t p;
  if (pk_plugins_get(i, &p)) pk_queue_over(p.id, id);
}
// What the dashboard asked to install or remove, in the core's own words: a toast, or a notice when it did not work.
static void job_step(const pk_cloud_t *c, uint32_t now) {
  static uint32_t seen;
  if (c->job_n == seen) return;
  if (c->job == PK_JOB_NONE) {
    seen = c->job_n;
    return;
  }
  char words[160], why[512];
  if (c->job == PK_JOB_FAILED) {
    pk_say(words, sizeof words, TX_PLUGIN_NOT_INSTALLED, c->job_name), pk_note_words(&c->job_why, why, sizeof why);
    if (!notice_of_plugin(-1, pk_t(TX_SETTINGS_DASHBOARD), &(pk_notice_t){.title = words, .text = why})) return;  // full: after one leaves
  } else if (screen != S_PLUGIN_ASK) {  // the question says it, and a toast would cover its buttons
    if (c->job == PK_JOB_INSTALLING) pk_say(words, sizeof words, TX_PLUGIN_INSTALLING, c->job_name);
    else if (c->job == PK_JOB_REMOVED) pk_say(words, sizeof words, TX_PLUGIN_REMOVED, c->job_name);
    else pk_say(words, sizeof words, TX_PLUGIN_INSTALLED, c->job_name);
    tick_now = now, p_toast(words);
  }
  seen = c->job_n;
  pk_ui_wake(now);
}

static void p_cue(pk_cue_t c) {
  static const pk_sound_t SOUND[] = {PK_SOUND_CLICK, PK_SOUND_DONE, PK_SOUND_NOTICE};
  play(SOUND[c <= PK_CUE_NOTICE ? c : 0]);
}
static const pk_api_t PLUGIN_SCREEN = {
    .clock = p_clock, .toast = p_toast, .cue = p_cue, .canvas = p_canvas, .tone = p_tone, .title = p_title,
    .button = p_button, .area = p_area, .span = p_span, .rect = p_rect, .text = p_text, .text_width = p_text_width,
    .paragraph = p_paragraph, .pixel_text = p_pixel_text, .pixel_width = p_pixel_width, .art = p_art, .icon = p_icon,
    .pixels = p_pixels, .image = p_image, .status = p_status, .fixed = p_fixed, .ring = p_ring, .readable = p_readable, .scroll = p_scroll,
    .scroll_end = p_scroll_end, .scroll_rest = p_scroll_rest, .scroll_to = p_scroll_to};

// ---- what the screen does for a plugin: its pages, coming up by itself, and the voice

static void do_pages(int i, uint16_t s, int count, int at) {
  plug_t *of = screen == S_PLUGIN_APP && plug.i == i && plug.screen == s ? &plug : NULL;
  for (int d = depth; d-- && !of;)  // under the one that shows: a list that picks the page to go back to
    if (stack[d] == S_PLUGIN_APP && stack_plug[d].i == i && stack_plug[d].screen == s) of = &stack_plug[d];
  if (!of) return;
  pages = (typeof(pages)){(uint16_t)i, s, count < 1 ? 1 : count > 1000 ? 1000 : count};
  of->page = (uint16_t)(at < 0 ? 0 : at >= pages.count ? pages.count - 1 : at);
}
static int pages_here(void) { return screen == S_PLUGIN_APP && pages.i == plug.i && pages.screen == plug.screen ? pages.count : 1; }

// The person is in the middle of something that a plugin must not cover.
static bool occupied(void) {
  return first_start || find.on || talk_busy() || screen == S_MESSAGE || screen == S_WIFI_ADD || typing() || screen == S_JOIN || screen == S_UPDATE ||
         screen == S_POWER || screen == S_REC || screen == S_REC_STOP || screen == S_PLUGIN_ASK || screen == S_PLUGIN_REMOVE || (screen == S_TIMER && tm_.st == T_DONE) || depth > 5;
}
// One of its screens may be up with others of the core over it, as when the light went off: they go, and it is there at
// once. It was never told that they came, and what it plays or says next is of that screen.
static pk_show_t do_show(int i, uint16_t s) {
  if (screen == S_PLUGIN_APP && plug.i == i) return pk_ui_wake(tick_now), plug.screen == s ? PK_SHOW_THERE : PK_SHOW_COMES;
  if (occupied() || touch.down || screen == S_PLUGIN_APP || screen == S_TALK || (screen != S_PAGER && in_use(tick_now))) return PK_SHOW_NO;
  int d = depth - 1;
  while (d >= 0 && stack[d] != S_PLUGIN_APP) d--;
  if (d < 0 || stack_plug[d].i != i) return PK_SHOW_COMES;
  while (depth > d) back();
  pk_ui_wake(tick_now);
  return plug.screen == s ? PK_SHOW_THERE : PK_SHOW_COMES;
}

static bool can_hear(void) {
  if (asks_here()) return ask_hears() && !too_soon(tick_now) && !(voice.on && talk_busy());
  return listens.on && screen == S_PLUGIN_APP && plug.i == listens.i && host && host->talk_hear;
}

static void do_listen(int i, bool on) {
  if (on || listens.i == i) listens.on = on, listens.i = i;
}
static void voice_stop(void) {
  if (!voice.on) return;
  voice.on = talk.finger = talk.boot = talk.cancel = false;
  if (host && host->talk_stop) host->talk_stop();
}
static void voice_tell(pk_event_kind_t kind, bool ok, const char *text) {
  int i = voice.i;
  if (i < 0) {  // of a question; `text` may be the talk's own, which ends with it
    bool any = text && text[0];
    snprintf(mine.said, sizeof mine.said, "%s", any ? text : T(TALK_FAILED));
    voice_stop();
    if (asks_here()) file_step(ok && any ? ASK_SAID : ASK_FAILED);
    return;
  }
  voice_stop();
  pk_plugins_send(i, (pk_event_t){.kind = kind, .id = !ok, .data = text, .len = strlen(text)});
}
// The person holds the plugin's screen, or BOOT on it.
static void hear_begin(void) {
  static PK_SLOW_RAM char why[200];
  const pk_cloud_t *cl = &status_now()->cloud;
  if (voice.on && host->talk_stop) host->talk_stop();  // it was speaking. voice_stop() would forget the finger that is down
  voice.on = true, voice.says = false, voice.i = asks_here() ? -1 : plug.i, talk.since = 0, talk.cancel = false, toast.until = 0;
  if (cl->state == PK_CLOUD_PAIRED && cl->hears && !recording()) {
    pk_clip_t c;
    if (volume && voice.i >= 0 && pk_plugins_sound(plug.i, PK_WHEN_LISTEN, &c)) play_clip(&c);
    host->talk_hear(), host->talk(&tk);
    return;
  }
  if (host->retry) host->retry();
  const char *head;
  char buf[160];
  const char *body = cl->state == PK_CLOUD_PAIRED && !recording() ? T(TALK_SETUP_HEAR) : talk_not(status_now(), &head, buf, sizeof buf);
  snprintf(why, sizeof why, "%s", body && body[0] ? body : head);
  talk.finger = talk.boot = false;
  voice_tell(PK_EV_HEARD, false, why);
}
static bool do_say(int i, const char *text, const char *as) {
  if (!volume || quiet || recording() || screen != S_PLUGIN_APP || plug.i != i || !host || !host->talk_say) return false;
  if (talk.finger || talk.boot) return false;  // the person speaks
  voice.on = voice.says = true, voice.i = i;
  host->talk_say(text, as), host->talk(&tk);
  return true;
}
static bool do_play(int i, const pk_clip_t *c, bool coming) {
  if (!volume || quiet || !(coming || i == home_plug || (screen == S_PLUGIN_APP && plug.i == i))) return false;
  if (voice.on && voice.says && talk_busy()) return false;  // it would wait for the voice, and sound when it says nothing any more
  play_clip(c);
  return true;
}
static void do_hush(int i) {
  if (voice.on && voice.i == i && voice.says) voice_stop();
}
static void do_voice(int i, pk_voice_t *out) {
  if (!voice.on || voice.i != i) return;
  out->cancel = talk.cancel, out->left_s = (uint8_t)tk.left_s, out->said = (uint8_t)tk.said, out->loud = (uint8_t)tk.loud;
  _Static_assert(PK_VOICE_LEVELS == PK_TALK_LEVELS, "the same bars");
  memcpy(out->level, tk.level, sizeof out->level);
  if (tk.state == PK_TALK_LISTENING) out->state = PK_VOICE_LISTENING, out->loud = tk.level[PK_TALK_LEVELS - 1];
  else if (!voice.says) out->state = tk.state == PK_TALK_IDLE ? PK_VOICE_IDLE : PK_VOICE_HEARING;
  else if (tk.state == PK_TALK_REPLY && tk.said) out->state = PK_VOICE_SPEAKING;
  else out->state = PK_VOICE_WAITING;
}
// Every pass, after the talk's news: the end of it goes to the plugin.
static void voice_step(void) {
  if (!voice.on) return;
  pk_event_kind_t kind = voice.says ? PK_EV_SAID : PK_EV_HEARD;
  if (tk.state == PK_TALK_FAILED) voice_tell(kind, false, tk.why);
  else if (tk.state == PK_TALK_DONE) voice_tell(kind, !voice.says || !tk.why[0], voice.says ? tk.why : tk.heard);
  else if (tk.state == PK_TALK_IDLE) voice.on = false;  // too short, or thrown away: nothing was said
}
static void do_fade(int y, int h) {
  if (!canvas) return;
  pk_sink(canvas, P(y), P(y + h) - P(y));
  pk_rect(canvas, 0, P(y + h), W, H - P(y + h), C(BLACK));
}
// Around the point (x, y) of the screen, in units: what is drawn in its middle is seen there. It does not add up, nor scroll.
static void do_lens(int x, int y, int scale, int fade) {
  static struct { int ox, oy, scale, fade, by; bool on; } was;
  if (!canvas) return (void)(was.on = false);
  if (was.on) canvas->ox = was.ox, canvas->oy = was.oy, canvas->scale = was.scale, canvas->fade = was.fade, part.by = was.by, was.on = false;
  if (scale <= 0) return;
  was = (typeof(was)){canvas->ox, canvas->oy, canvas->scale, canvas->fade, part.by, true};
  pk_lens(canvas, P(x), P(y), scale > 256 ? 256 : scale, fade < 0 ? 0 : fade > 256 ? 256 : fade), part.by = 0;
}
static void do_device(pk_device_t *out) {
  const pk_ui_status_t *st = status_now();
  out->board = st->board, out->version = st->version, out->battery = st->battery, out->charging = st->charging;
  out->width = L.w, out->height = L.h, out->density = L.density, out->round = L.round;
  out->online = st->wifi == PK_WIFI_CONNECTED && !st->cloud.no_internet;
}
static const pk_plugins_screen_t PLUGIN_DOES = {notice_of_plugin, notice_over, do_show, do_pages, do_listen, do_say, do_hush, do_voice, do_play, do_device, do_fade, do_lens};

static bool plugin_in_use(int i) {
  if (i == home_plug || (screen == S_PLUGIN_APP && plug.i == i)) return true;
  for (int d = 0; d < depth; d++)
    if (stack[d] == S_PLUGIN_APP && stack_plug[d].i == i) return true;
  return false;
}

// What the plugins asked for, one step each pass; one that made the gadget restart is shown, with what to do; one that
// is new here asks; and the ones no longer on any screen leave the memory.
static void plugins_step(uint32_t now) {
  int n = pk_plugins_count(), broke = pk_plugins_broke();
  if (n < plugins_had && depth) to_page(0);  // one left by itself: the numbers of the others changed
  plugins_had = n;
  if (broke >= 0 && !first_start) to_page(0), go_plug(S_PLUGIN, (plug_t){(uint16_t)broke, 0, 0});
  int asks = occupied() || screen == S_LOCK ? -1 : pk_plugins_asks();
  if (asks >= 0) pk_ui_wake(now), toast.until = 0, go_plug(S_PLUGIN_ASK, (plug_t){(uint16_t)asks, 0, 0});
  pk_plugin_info_t p;
  int h = pk_plugins_home();
  if (h >= 0) {
    pk_plugins_get(h, &p);
    bool fresh = h != home_plug || !p.loaded;
    if (!pk_plugins_open(h)) h = -1;
    else if (fresh) pk_plugins_send(h, (pk_event_t){.kind = PK_EV_OPEN, .screen = PK_SCREEN_HOME});
  }
  if (home_plug >= 0 && h != home_plug) pk_plugins_send(home_plug, (pk_event_t){.kind = PK_EV_CLOSE, .screen = PK_SCREEN_HOME});
  home_plug = h;
  for (int i = 0; pk_plugins_get(i, &p); i++) {
    uint16_t to;
    pk_plugin_ask_t ask = pk_plugins_asked(i, &to);
    if (ask == PK_ASK_SHOW && p.state == PK_PLUGIN_ON) {
      pk_ui_wake(now), toast.until = 0;
      if (screen != S_PLUGIN_APP || plug.i != i || plug.screen != to) go_plug(S_PLUGIN_APP, (plug_t){(uint16_t)i, to, 0});
    } else if (screen == S_PLUGIN_APP && plug.i == i) {
      if (p.state != PK_PLUGIN_ON || !p.loaded || ask == PK_ASK_POP) back();  // or turned off from the quick access
      else if (ask == PK_ASK_PUSH && depth < (int)(sizeof stack / sizeof stack[0]) - 2) go_plug(S_PLUGIN_APP, (plug_t){(uint16_t)i, to, 0});
    } else if (ask == PK_ASK_PUSH && i == home_plug && screen == S_PAGER && !page) {
      go_plug(S_PLUGIN_APP, (plug_t){(uint16_t)i, to, 0});
    }
    if (p.loaded && !slide.on && !plugin_in_use(i)) pk_plugins_close(i);
  }
}

// ---------------------------------------------------------------- input

// ---------------------------------------------------------------- saving power (docs/power.md)

void pk_ui_wake(uint32_t now) { last_use = now, used_once = true, put_out = false; }

static pk_lit_by_t lit_by = PK_LIT_BY_NEWS;  // what lights the screen now: a touch or a button say so

// A finger on the glass, from its coming down to its leaving. On the dark screen only a tap lights it, as it ends: what
// stays or slides is a pocket or a hand. Lit, a contact that rests where it is stops counting as use after a while.
#define DARK_TAP_MS 600
#define REST_MS 10000
static struct { bool down, dark, moved; uint32_t since; int x, y; } contact;

// What must stay lit whatever the screen time: the person has to see it or act on it now.
static bool phone_here(const pk_ui_status_t *st) {  // the gadget's own network is open for a phone
  return screen == S_WIFI_ADD && st->setup.phase != PK_SETUP_OFF && st->setup.phase != PK_SETUP_DONE;
}
static bool keep_lit(const pk_ui_status_t *st) {
  bool phone = phone_here(st);
  bool code = screen == S_CLOUD && st->cloud.state == PK_CLOUD_UNPAIRED && st->cloud.code[0];
  bool joining = screen == S_JOIN && st->setup.phase == PK_SETUP_TRYING;
  return find.on || joining || st->cloud.update == PK_UPDATE_DOWNLOADING || st->cloud.update == PK_UPDATE_RESTARTING ||
         tm_.st == T_DONE || phone || code || talk_busy() || must_pick();
}

// Something the person watches or waits for goes on in the screen that is up: it stays lit, as a video does on a phone, up
// to KEEP_MS after the last touch. Turning it off by hand still does.
#define KEEP_MS (30 * 60000u)
static uint32_t kept;  // the last moment it was so
static bool goes_on(const pk_ui_status_t *st) {
  switch (screen) {
    case S_TALK: case S_WORK: return st->cloud.works > 0;
    case S_STOPWATCH: return sw.running;
    case S_TIMER: return tm_.st == T_RUNNING;
    case S_POMODORO: return pomo.running;
    default: return plugin_shows() && pk_plugins_busy(showing().i);
  }
}

// Something counted in minutes is going on: turning off by itself would lose it.
static bool clocks_running(void) { return sw.running || tm_.st == T_RUNNING || pomo.running || recording(); }

// Every tick: the screen's state from the time without use, what the chip and the radio may do, and turning off by
// itself. Returns true when the screen just lit again (all of it must be drawn).
static bool run_power(const pk_ui_status_t *st, uint32_t now) {
  if (!used_once) pk_ui_wake(now);
  if (keep_lit(st)) last_use = now, put_out = false;
  if (!put_out && lit != PK_SCREEN_OFF && now - last_use < KEEP_MS && goes_on(st)) kept = now;
  uint32_t idle = now - last_use;
  if (kept && now - kept < idle) idle = now - kept;
  pk_screen_t want = PK_SCREEN_ON;
  if (put_out || (screen_s && idle >= (uint32_t)screen_s * 1000)) want = PK_SCREEN_OFF;
  else if (screen_s >= 15 && idle >= (uint32_t)screen_s * 1000 - 8000) want = PK_SCREEN_DIM;  // 8 s of warning
  bool on_battery = st->battery >= 0 && !st->usb;
  bool busy = find.on || talk_busy() || st->cloud.update == PK_UPDATE_DOWNLOADING;
  pk_power_t p = {.screen = want,
                  .backlight = want == PK_SCREEN_OFF ? 0 : want == PK_SCREEN_DIM ? (brightness + 3) / 4 : brightness,
                  .doze = want == PK_SCREEN_OFF && saver && on_battery && !busy && rec.state != PK_REC_LIVE};  // the microphone needs the chip
  // A radio that sleeps between its router's beacons is deaf to the phone that is on the gadget's own network.
  p.radio = !saver || busy || phone_here(st) ? PK_RADIO_AWAKE : p.doze ? PK_RADIO_DEEP : PK_RADIO_SAVE;
  static pk_power_t applied;
  static bool told;
  bool relit = lit == PK_SCREEN_OFF && want != PK_SCREEN_OFF;
  if (relit) pk_drain_lit(lit_by), lit_by = PK_LIT_BY_NEWS;
  pk_drain_step(st->battery, !st->usb, want != PK_SCREEN_OFF, p.doze, st->slept_ms, now);
  if (want == PK_SCREEN_OFF && lit != PK_SCREEN_OFF && screen != S_LOCK && !first_start && !keep_lit(st) &&
      depth < (int)(sizeof stack / sizeof stack[0]))
    go(S_LOCK), end_adding();  // what it shows when it lights again; news opens over it
  lit = want;
  if (!told || memcmp(&p, &applied, sizeof p)) {
    applied = p, told = true;
    if (host && host->power) host->power(&p);
  }
  if (off_s && on_battery && !busy && !clocks_running() && idle >= (uint32_t)off_s * 1000) {
    pk_ui_wake(now);  // asked once: if the board cannot turn off, again only after another full time
    if (host && host->power_off) host->power_off();
  }
  return relit;
}

// - or + on the screen shown: a level, a choice, or the timer's minutes. step_save keeps the result across restarts.
static void step(int by) {
  if (screen == S_BRIGHT) {
    brightness += by;
    if (brightness < 10) brightness = 10;
    if (brightness > 100) brightness = 100;
    if (host && host->set_brightness) host->set_brightness(brightness);
  } else if (screen == S_VOLUME) {
    volume += by;
    if (volume < 0) volume = 0;
    if (volume > 100) volume = 100;
    if (host && host->set_volume) host->set_volume(volume);
    play(PK_SOUND_TICK);
  } else if (screen == S_SCREEN_TIME || screen == S_AUTO_OFF) {
    bool scr = screen == S_SCREEN_TIME;
    const int *opts = scr ? SCREEN_OPTS : OFF_OPTS;
    int n = scr ? NOPTS(SCREEN_OPTS) : NOPTS(OFF_OPTS), i = opt_index(opts, n, scr ? screen_s : off_s) + by;
    if (i < 0 || i >= n) return;
    if (scr) screen_s = opts[i];
    else off_s = opts[i];
  } else if (screen == S_TIMER) {
    tm_.minutes += by;
    if (tm_.minutes < 1) tm_.minutes = 1;
    if (tm_.minutes > 99) tm_.minutes = 99;
  }
}

static void step_save(void) {
  if (!host || !host->save) return;
  if (screen == S_BRIGHT) host->save("bright", brightness);
  else if (screen == S_VOLUME) host->save("volume", volume);
  else if (screen == S_SCREEN_TIME) host->save("screen_s", screen_s);
  else if (screen == S_AUTO_OFF) host->save("off_s", off_s);
}

// What the hold changed, saved once: when the finger leaves, or before that when something else takes the screen.
static void hold_save(void) {
  if (hold.count) step_save();
  hold.count = 0, key.by = 0;
}

// A finger held on - or +: after a moment it repeats until the finger leaves or the end is reached. The timer goes by
// 1, then through the fives, then through the tens (an hour in about 2.5 s); a level keeps its step of 10; a choice
// goes slower, to be read.
#define HOLD_FIRST_MS 450
static void hold_step(uint32_t now) {
  bool finger = touch.down && !touch.moved && pressed >= 0 && targets[pressed].act == A_STEP;
  if ((!finger && !key.by) || (int32_t)(now - hold.next) < 0) return;
  int by = key.by ? key.by : targets[pressed].arg;
  if (screen == S_TIMER) {
    int size = hold.count < 5 ? 1 : hold.count < 12 ? 5 : 10, m = tm_.minutes;
    by = by > 0 ? (m / size + 1) * size - m : (m - 1) / size * size - m;
  }
  step(by);
  if (screen != S_VOLUME && sounds_on) play(PK_SOUND_CLICK);  // Volume plays its own
  touch.held = finger, hold.count++;
  hold.next = now + (screen == S_SCREEN_TIME || screen == S_AUTO_OFF ? 450 : screen == S_TIMER ? 150 : 200);
}

static void act(const target_t *t, uint32_t now) {
  switch (t->act) {
    case A_NONE: break;
    case A_BACK: back(); break;
    case A_LOOK: net_look(); break;
    case A_EYE: keys.hidden = !keys.hidden; break;
    case A_HEARD:
      if (t->arg >= heard.n) break;
      memcpy(keys.ssid, heard.list[t->arg].ssid, sizeof keys.ssid);
      keys.typed = false, keys.open = heard.list[t->arg].open;
      if (keys.open) join_now();
      else go(S_NET_PASS);
      break;
    case A_OPEN:
      info = (info_t)(t->arg >> 8);
      go((screen_t)(t->arg & 0xFF));
      break;
    case A_CARD:
      if (t->arg == S_POMODORO) goto toggle_pomo;
      if (t->arg == S_TIMER) goto toggle_timer;
      goto toggle_sw;
    case A_STEP:
      step(t->arg);
      step_save();
      break;
    case A_SOUNDS:
      sounds_on = !sounds_on;
      if (host && host->save) host->save("sounds", sounds_on);
      break;
    case A_WIFI:
      set_wifi(!wifi_on);
      if (!wifi_on) end_adding();
      show_toast(wifi_on ? TX_TOAST_WIFI_ON : TX_TOAST_WIFI_OFF, wifi_on ? "wifi" : "wifi-off", now);
      break;
    case A_QUIET:
      quiet = !quiet;
      if (host && host->save) host->save("quiet", quiet);
      show_toast(quiet ? TX_TOAST_QUIET : TX_TOAST_SOUND_ON, quiet ? "bell-off" : "bell", now);
      break;
    case A_MSG: {
      if (too_soon(now)) break;
      bool ask = shown.q->m.ask;
      message_done(t->arg);
      if (message_next(now)) toast.until = 0;  // the plugin's word on it would cover the next one's buttons
      else if (ask && now >= toast.until) show_toast(TX_TOAST_ANSWERED, "check", now);
      break;
    }
    case A_PICK:
      if (too_soon(now)) break;
      if (ques.many) mine.picks ^= (uint8_t)(1u << t->arg);
      else question_answer((uint8_t)(1u << t->arg), NULL, now);
      break;
    case A_SPEAK:
      show_toast(TX_TALK_HOLD, "mic", now);
      break;
    case A_ANSWER:
      if (!t->arg) file_step(ASK_LIST);
      else question_answer(t->arg == 2 ? mine.picks : 0, t->arg == 2 ? NULL : mine.said, now);
      break;
    case A_FILE:
      if (!too_soon(now)) file_step(t->arg);
      break;
    case A_WHOLE:
      shown.whole = true, scroll = 0;
      break;
    case A_LATER:
      if (too_soon(now)) break;
      message_later(), message_next(now);
      break;
    case A_NOTE: {  // -1: the one of the band
      pk_queued_t *q = t->arg < 0 ? band.q : pk_queue_in(t->arg);
      if (!q || !q->used || (t->arg < 0 && !focus.keys && (int32_t)(touch.t0 - band.since) < DEAF_MS)) break;
      message_show(q, false, now), go(S_MESSAGE);
      break;
    }
    case A_NOTE_OPEN: {  // the plugin hears which one, and opens
      if (too_soon(now)) break;
      int i = plugin_of(shown.q);
      char id[sizeof shown.q->m.id];
      memcpy(id, shown.q->m.id, sizeof id);
      if (pk_queue_waits(shown.q)) message_later();
      else message_done(-1);
      back();
      if (id[0]) pk_plugins_noticed(i, id, 0);
      if (screen != S_PLUGIN_APP || plug.i != i) go_plug(S_PLUGIN_APP, (plug_t){(uint16_t)i, 0, 0});
      break;
    }
    case A_READ: {
      char id[sizeof shown.q->m.id];
      memcpy(id, shown.q->m.id, sizeof id);
      message_done(-1);
      back();
      if (screen != S_TALK) go(S_TALK);
      talk = (typeof(talk)){0}, scroll = 0;
      host->talk_read(id, volume && !quiet);
      break;
    }
    case A_REC: {
      pk_tx_t why = host->rec_start();
      host->rec(&rec);
      reco.stopped = why, reco.not_begun = why != TX_NONE, reco.ended = rec.ended;
      break;
    }
    case A_REC_STOP:
      host->rec_stop();
      host->rec(&rec), reco.wait = true, reco.after = mins_had;
      back();
      break;
    case A_REC_OK:
      if (screen == S_REC_STOP) back();
      else reco.wait = rec.pending && !reco.not_begun, reco.after = mins_had, reco.stopped = TX_NONE;
      break;
    case A_REC_AGAIN:
      minutes_done(PK_MINUTES_AGAIN);
      reco.wait = true, reco.after = mins_had = status_now()->cloud.minutes_rev;
      break;
    case A_REC_KEEP:
      minutes_done((pk_minutes_do_t)t->arg);
      show_toast(t->arg == PK_MINUTES_KEEP ? TX_REC_TOAST_KEPT : TX_REC_TOAST_ERASED, t->arg == PK_MINUTES_KEEP ? "check" : "trash", now);
      back();
      break;
    case A_REC_LISTEN: {
      char id[sizeof mins.id];
      memcpy(id, mins.id, sizeof id);
      go(S_TALK);
      talk = (typeof(talk)){0}, scroll = 0;
      host->talk_minutes(id, volume && !quiet);
      break;
    }
    case A_MINUTES:
      message_done(-1);
      back();
      if (screen != S_REC) go(S_REC);
      reco.wait = reco.keep = false, reco.stopped = TX_NONE, scroll = 0;
      break;
    case A_PLAN: plan_id = t->arg, go(S_ROUTINE); break;
    case A_LIST: list_id = t->arg, go(S_LIST); break;
    case A_MEMO: memo_id = t->arg, go(S_MEMO); break;
    case A_SAID: said_id = t->arg, go(S_SAID_ONE); break;
    case A_ITEM:
      if (!list_of(list_id, &list_)) break;
      for (int i = 0; i < list_.n; i++)
        if (list_.items[i].id == t->arg && !host->day_do(list_.items[i].done ? PK_DAY_UNTICK : PK_DAY_TICK, t->arg, NULL)) show_toast(TX_TOAST_SLOW, "clock", now);
      break;
    case A_DAY:
      if (!host->day_do((pk_day_do_t)t->arg, screen == S_MEMO ? memo_id : screen == S_SAID_ONE ? said_id : plan_id, NULL)) show_toast(TX_TOAST_SLOW, "clock", now);
      else if (t->arg == PK_DAY_RUN) show_toast(TX_TOAST_RUNNING, "check", now);
      else if (t->arg == PK_DAY_ERASE || t->arg == PK_DAY_CANCEL || t->arg == PK_DAY_FORGET) back(), show_toast(TX_TOAST_ERASED, "trash", now);
      break;
    case A_WATCH:
      if (too_soon(now)) break;
      if (!host->day_do(PK_DAY_WATCH, 0, shown.q->m.id)) {
        show_toast(TX_TOAST_SLOW, "clock", now);
        break;
      }
      message_done(-1);
      if (!message_next(now)) show_toast(TX_TOAST_WATCHING, "check", now);
      break;
    case A_MEMO_LISTEN:
      go(S_TALK);
      talk = (typeof(talk)){0}, scroll = 0;
      host->talk_memo(t->arg, volume && !quiet);
      break;
    case A_SAID_LISTEN:
      go(S_TALK);
      talk = (typeof(talk)){0}, scroll = 0;
      host->talk_turn(t->arg, volume && !quiet);
      break;
    case A_AGAIN:
      again_at = now ? now : 1;
      if (host && host->retry) host->retry();
      break;
    case A_LINK: link_next(); break;
    case A_START: home(); break;
    case A_WORK_NEXT: work_at++; break;  // work_step brings it round
    case A_WORK_STOP:
      if (host && host->work_stop) host->work_stop(t->arg);
      show_toast(TX_TOAST_WORK_STOPPED, "stop", now);
      break;
    case A_SAVER:
      saver = !saver;
      if (host && host->save) host->save("saver", saver);
      break;
    case A_LANGUAGE:
      pk_set_language(t->arg);
      if (host && host->save) host->save("lang", t->arg);
      for (int i = 0; i < pk_plugins_count(); i++) pk_plugins_send(i, (pk_event_t){.kind = PK_EV_LANGUAGE});
      if (first_start) {  // then the two steps, which back leaves for later
        first_start = false, home();
        if (!status_now()->saved) go(S_WIFI_ADD), link_.starting = true;
        else if (status_now()->cloud.state != PK_CLOUD_PAIRED) go(S_CLOUD);  // the network came by the cable
      }
      break;
    case A_APP_STYLE:
      app_style = t->arg;
      if (host && host->save) host->save("apps", t->arg);
      break;
    case A_NET: {
      const pk_ui_status_t *st = status_now();
      if (t->arg >= st->saved) break;
      snprintf(net_pick, sizeof net_pick, "%s", st->saved_ssid[t->arg]), net_asked = false;
      go(S_WIFI_NET);
      break;
    }
    case A_PANEL:
      if (host->panel(t->arg, panel_pick, sizeof panel_pick)) go(S_PANEL);
      break;
    case A_PANEL_USE: {
      pk_tx_t why = TX_NONE;
      if (recording()) show_toast(TX_REC_TOAST_FIRST, "warning", now);
      else if (host->panel_use(panel_pick, &why)) back(), go(S_CLOUD);
      else show_toast(TX_TOAST_ADDRESS, "warning", now);
      break;
    }
    case A_PANEL_FORGET:
      host->panel_forget(panel_pick);
      show_toast(TX_TOAST_PANEL_FORGOTTEN, "check", now);
      back();
      break;
    case A_UPDATE:
      if (recording()) {  // it restarts the gadget
        show_toast(TX_REC_TOAST_FIRST, "warning", now);
        break;
      }
      if (host && host->update_start) host->update_start();
      break;
    case A_CONNECT:
      if (!wifi_on) set_wifi(true);
      net_asked = true;
      if (host && host->wifi_connect) host->wifi_connect(net_pick);
      break;
    case A_FORGET:
      if (host && host->wifi_forget) host->wifi_forget(net_pick);
      show_toast(TX_TOAST_FORGOTTEN, "check", now);
      back();
      break;
    case A_PLUGIN: {
      pk_plugin_info_t p;
      if (pk_plugins_get(t->arg, &p)) go_plug(p.state == PK_PLUGIN_ASKS ? S_PLUGIN_ASK : S_PLUGIN, (plug_t){(uint16_t)t->arg, 0, 0});
      break;
    }
    case A_PLUGIN_CAN: go(S_PLUGIN_CAN); break;
    case A_PLUGIN_SET: go_plug(S_PLUGIN_APP, (plug_t){(uint16_t)t->arg, PK_SCREEN_SETTINGS, 0}); break;
    case A_PLUGIN_HOME: pk_plugins_home_set(pk_plugins_home() == plug.i ? -1 : plug.i); break;
    case A_PLUGIN_ANSWER: {
      plug_t which = plug;
      if (t->arg) {
        back();
        pk_plugins_answer(which.i, true);
        go_plug(S_PLUGIN, which);
      } else {
        to_page(1);
        pk_plugins_answer(which.i, false);
      }
      break;
    }
    case A_PLUGIN_APP: go_plug(S_PLUGIN_APP, (plug_t){(uint16_t)t->arg, 0, 0}); break;
    case A_PLUGIN_DO:
      pk_plugins_send(showing().i, (pk_event_t){.kind = PK_EV_ACTION, .id = (uint16_t)t->arg, .screen = showing().screen});
      break;
    case A_PLUGIN_TURN: {
      pk_plugin_info_t p;
      if (pk_plugins_get(plug.i, &p)) pk_plugins_turn(plug.i, p.state != PK_PLUGIN_ON);
      break;
    }
    case A_CONFIRM:
      if (screen == S_PLUGIN_REMOVE) {
        int gone = plug.i;
        to_page(1);  // off every screen it may have under this one, then the list without it
        pk_plugins_remove(gone), plugins_had = pk_plugins_count();
        go(S_SETTINGS), go(S_PLUGINS);
        break;
      }
      if (host && host->power_off) host->power_off();
      break;
    case A_LAP:
      sw.laps++, sw.last_lap = sw_ms(now) - sw.lap_start, sw.lap_start = sw_ms(now);
      break;
    case A_RESET:
      if (screen == S_STOPWATCH) memset(&sw, 0, sizeof sw);
      else if (screen == S_TIMER) tm_.st = T_IDLE;
      else if (screen == S_POMODORO) {  // over: back to the first focus, stopped, and off Home
        pomo_over();
        show_toast(TX_TOAST_POMODORO_OVER, "stop", now);
      }
      break;
    case A_SKIP:
      if (pomo.started) pomo_next(now);
      break;
    case A_TOGGLE:
      if (screen == S_REC) host->rec_pause(rec.state == PK_REC_LIVE), host->rec(&rec);
      if (screen == S_STOPWATCH) goto toggle_sw;
      if (screen == S_TIMER) goto toggle_timer;
      if (screen == S_POMODORO) goto toggle_pomo;
      break;
  }
  return;
toggle_sw:
  sw_toggle(now);
  return;
toggle_timer:
  timer_toggle(now);
  return;
toggle_pomo:
  pomo_toggle(now);
}

// The edge a finger came down on: 1 the top, 2 the bottom, 0 none. On a round screen the edge is the circle's.
#define EDGE P(24)  // about 2.8 mm
static int edge_at(int x, int y) {
  int in = 0;
  if (L.round) {
    int dx = x - W / 2, d = W * W / 4 - dx * dx;
    in = H / 2 - (d > 0 ? (int)sqrtf((float)d) : 0);
  }
  return y < in + EDGE ? 1 : y >= H - in - EDGE ? 2 : x < EDGE + (L.round ? W / 2 - (int)sqrtf((float)(W * W / 4 - (y - H / 2) * (y - H / 2))) : 0) ? 3 : 0;
}

static bool vertical(slide_kind_t k) { return k == SL_QUICK || k == SL_CLOSE || k == SL_APPS; }

// How far a drag went the way its slide goes.
static int slide_along(int dx, int dy) {
  int d = slide.kind == SL_QUICK ? dy : slide.kind == SL_CLOSE || slide.kind == SL_APPS ? -dy
          : slide.kind == SL_NEXT ? -dx : dx, span = vertical(slide.kind) ? H : W;
  return d < 0 ? 0 : d > span ? span : d;
}

// What a drag that just began moves, if anything. Down from the top edge: the quick access, over any screen. Up from
// the bottom edge: the apps, or the quick access away. Home, the apps and the quick access have no list to scroll:
// there these start anywhere. To the sides: the pages, and back. An approval waits for its answer, and a ringing
// timer for its button.
static bool slide_start(int dx, int dy) {
  if (dx > 0 && dx > (dy < 0 ? -dy : dy) && minutes_ask()) {  // the question first
    minutes_hold();
    return false;
  }
  if (touch.held || first_start || must_pick() || (screen == S_TIMER && tm_.st == T_DONE)) return false;
  bool anywhere = (screen == S_PAGER && !list_page()) || screen == S_QUICK || screen == S_LOCK;
  view_t here = {screen, page, scroll, plug};
  view_t before = depth ? (view_t){stack[depth - 1], page, stack_scroll[depth - 1], stack_plug[depth - 1]}
                        : (view_t){S_PAGER, page, 0, plug};
  slide.still = here;
  if ((dy < 0 ? -dy : dy) > (dx < 0 ? -dx : dx)) {
    if (dy > 0 && screen != S_QUICK && screen != S_LOCK && (touch.edge == 1 || anywhere))
      slide.kind = SL_QUICK, slide.moving = (view_t){S_QUICK, 0, 0, plug};
    else if (dy < 0 && (screen == S_QUICK || screen == S_LOCK)) slide.kind = SL_CLOSE, slide.still = before, slide.moving = here;
    else if (dy < 0 && (touch.edge == 2 || anywhere))  // from the apps, Home
      slide.kind = SL_APPS, slide.moving = (view_t){S_PAGER, screen == S_PAGER && page ? 0 : 1, 0, plug};
    else return false;
  } else if (screen == S_PAGER) {
    if (dx < 0 && page < PAGES - 1) slide.kind = SL_NEXT, slide.moving = (view_t){S_PAGER, page + 1, 0, plug};
    else if (dx > 0 && page > 0) slide.kind = SL_PREV, slide.moving = (view_t){S_PAGER, page - 1, 0, plug};
    else return false;
  } else if (screen == S_PLUGIN_APP && (dx < 0 ? plug.page < pages_here() - 1 : plug.page > 0)) {
    slide.kind = dx < 0 ? SL_NEXT : SL_PREV, slide.moving = here;
    slide.moving.plug.page = (uint16_t)(plug.page + (dx < 0 ? 1 : -1)), slide.moving.scroll = 0;
  } else if (dx < 0 && screen == S_TALK && !talk_busy() && status_now()->cloud.said) {
    slide.kind = SL_NEXT, slide.moving = (view_t){S_SAID, page, 0, plug};
  } else if (dx > 0 && screen != S_POWER && screen != S_PLUGIN_REMOVE && screen != S_LOCK) {
    slide.kind = SL_BACK, slide.still = before, slide.moving = here;
  } else {
    return false;
  }
  slide.on = true, slide.settling = false, slide.pos = slide.peak = 0;
  return true;
}

// The finger left: far enough and not on its way back, the screen changes. The picture finishes the move.
#define SLIDE_MS 220  // for a whole screen
static void slide_end(uint32_t now) {
  int span = vertical(slide.kind) ? H : W;
  bool done = slide.pos > SWIPE_MIN && slide.pos > slide.peak - P(24);
  if (done) switch (slide.kind) {
      case SL_QUICK: go(S_QUICK); break;
      case SL_APPS: to_page(slide.moving.page); break;
      case SL_NEXT:
      case SL_PREV:
        if (slide.moving.screen == S_SAID) {
          go(S_SAID);
          break;
        }
        scroll = 0;
        if (screen == S_PLUGIN_APP) {
          plug.page = slide.moving.plug.page;
          pk_plugins_send(plug.i, (pk_event_t){.kind = PK_EV_PAGE, .screen = plug.screen, .id = plug.page});
        } else {
          page = slide.moving.page;
        }
        break;
      case SL_CLOSE:
      case SL_BACK: back(); break;
    }
  slide.on = slide.settling = true;
  slide.from = slide.pos, slide.to = done ? span : 0, slide.t0 = now;
  int left = slide.to > slide.from ? slide.to - slide.from : slide.from - slide.to;
  slide.ms = (uint32_t)(SLIDE_MS * left / span);
  if (slide.ms < 80) slide.ms = 80;
}

// Fast at first and gently to its place. The same for the same `now`, so every strip of a picture agrees.
static int slide_pos(uint32_t now) {
  if (!slide.settling) return slide.pos;
  uint32_t t = now - slide.t0;
  if (t >= slide.ms) return slide.to;
  int left = (int)(1000 - t * 1000 / slide.ms);
  return slide.to - (slide.to - slide.from) * (left * left / 1000) / 1000;
}

// What a finger at x, y touches: the target under it or, just off every one, the nearest. A finger on a corner of the
// glass lands beside the button drawn there. Above a target the reach is short: that is the text it goes with.
static int hit(int x, int y) {
  int best = -1, best_d = P(24) * P(24) + 1;
  for (int i = ntargets - 1; i >= 0; i--) {  // the last drawn is on top
    const target_t *t = &targets[i];
    int dx = x < t->x ? t->x - x : x >= t->x + t->w ? x - (t->x + t->w - 1) : 0;
    int dy = y < t->y ? (t->y - y) * 4 : y >= t->y + t->h ? y - (t->y + t->h - 1) : 0;
    if (!dx && !dy) return i;
    if (dx * dx + dy * dy < best_d) best = i, best_d = dx * dx + dy * dy;
  }
  return best;
}

// How far a finger may roll and still tap. A button forgives more than a list, which starts to scroll; - and + most of
// all: they are pressed many times, fast.
static int slop(void) {
  if (pressed < 0) return TOUCH_SLOP;
  switch (targets[pressed].act) {
    case A_STEP: return P(28);
    case A_TOGGLE: case A_RESET: case A_LAP: case A_SKIP: case A_CONFIRM: case A_MSG: case A_UPDATE: case A_BACK:
    case A_PLUGIN_DO: case A_PLUGIN_ANSWER: case A_WORK_STOP: case A_WORK_NEXT: case A_READ:
    case A_REC: case A_REC_STOP: case A_REC_OK: case A_REC_AGAIN: case A_REC_KEEP: case A_REC_LISTEN: case A_MINUTES: case A_LATER: case A_NOTE_OPEN:
    case A_DAY: case A_WATCH: case A_MEMO_LISTEN: case A_SAID_LISTEN: case A_AGAIN: case A_FILE: case A_ANSWER:
      return P(18);
    default: return TOUCH_SLOP;
  }
}

static bool in_list(void) { return screen == S_SETTINGS || screen == S_LANGUAGE || screen == S_WIFI || screen == S_NETS || screen == S_PANELS || screen == S_PLUGINS || screen == S_PLUGIN || screen == S_NOTICES || list_page() ||
  screen == S_DAY || screen == S_AGENDA || screen == S_LISTS || screen == S_LIST || screen == S_MEMOS || screen == S_SAID; }

// The finger that a plugin's script took (pk_plugins_drag): it hears of it once a picture, and when it leaves.
static struct { bool on, news; int x, y, lx, ly, vx, vy; uint32_t lt; plug_t of; } pulls;
static bool pull(pk_drag_t what) {
  int16_t speed[2] = {(int16_t)units(pulls.vx), (int16_t)units(pulls.vy)};
  pulls.news = false;
  return pk_plugins_drag(pulls.of.i, (pk_event_t){.id = what, .screen = pulls.of.screen, .x = (int16_t)units(pulls.x), .y = (int16_t)units(pulls.y), .data = (const char *)speed, .len = sizeof speed});
}
static bool pull_goes_on(void) { return pulls.on && screen == S_PLUGIN_APP && plug.i == pulls.of.i && plug.screen == pulls.of.screen; }
static void pull_step(void) {
  if (pull_goes_on() && pulls.news) pull(PK_DRAG_MOVE);
}
static bool pull_start(int x, int y, uint32_t now) {
  if (screen != S_PLUGIN_APP || touch.edge || touch.held) return false;
  pulls = (typeof(pulls)){.x = x, .y = y, .lx = x, .ly = y, .lt = now, .of = plug};
  return pulls.on = pull(PK_DRAG_START);
}
static void pull_to(int x, int y, uint32_t now) {
  int dt = (int)(now - pulls.lt);
  if (dt >= 20) pulls.vx = (x - pulls.lx) * 1000 / dt, pulls.vy = (y - pulls.ly) * 1000 / dt, pulls.lx = x, pulls.ly = y, pulls.lt = now;
  if (x != pulls.x || y != pulls.y) pulls.x = x, pulls.y = y, pulls.news = true;
}
static void pull_end(uint32_t now) {
  if (now - pulls.lt > 80) pulls.vx = pulls.vy = 0;  // it rested before leaving
  if (pull_goes_on()) pull(PK_DRAG_END);
  pulls.on = false;
}

void pk_ui_touch(bool down, int x, int y, uint32_t now) {
  // Any touch stops the ringing, and that touch does nothing else, up to the finger leaving the screen.
  static bool swallow;
  if (down && !contact.down) contact = (typeof(contact)){.down = true, .since = now, .x = x, .y = y};
  int from_x = x - contact.x, from_y = y - contact.y;
  bool went = down && from_x * from_x + from_y * from_y > slop() * slop();
  // With the screen off a tap only lights it.
  if (down && lit == PK_SCREEN_OFF && !find.on) {
    if (touch.down) hold_save(), slide.on = false;  // it went off under a finger at rest
    contact.dark = swallow = true, contact.moved |= went, touch.down = false, pressed = -1;
  } else if (down && !contact.dark) {
    if (went) contact.since = now, contact.x = x, contact.y = y;
    if (now - contact.since < REST_MS) pk_ui_wake(now);
  }
  if (!down && contact.down) {
    contact.down = false;
    if (contact.dark && lit == PK_SCREEN_OFF) {
      if (!contact.moved && now - contact.since <= DARK_TAP_MS) lit_by = PK_LIT_BY_TOUCH, pk_ui_wake(now);
      else pk_drain_ignored();
    }
  }
  if (find.on && down) find_stop("touch"), swallow = true, touch.down = false, pressed = -1;
  if (swallow) {
    if (!down) swallow = false;
    return;
  }
  if (down && !touch.down) {
    slide.on = pulls.on = false;  // a move still finishing jumps to its end: the finger is on the new screen
    focus.keys = focus.first = focus.at.on = false;
    touch = (typeof(touch)){.down = true, .x0 = x, .y0 = y, .x = x, .y = y, .t0 = now, .scroll0 = scroll,
                              .edge = edge_at(x, y)};
    if (on_keys(y)) {
      pressed = -1, key_touch(true, x, y, now);
      return;
    }
    pressed = hit(x, y);
    hold.next = now + HOLD_FIRST_MS, hold.count = 0;
    return;
  }
  if (down) {
    touch.x = x, touch.y = y;
    int dx = x - touch.x0, dy = y - touch.y0;
    if (keys.down) return key_touch(true, x, y, now);
    if (on_keys(touch.y0)) return;  // the keyboard this finger was on is gone
    if (talk.finger) {
      talk.cancel = dx * dx + dy * dy > TALK_AWAY * TALK_AWAY;
      return;
    }
    if (!touch.moved && (dx * dx + dy * dy > slop() * slop())) {
      touch.moved = true, pressed = -1;
      if (endless_page() && !touch.edge) apps_drag(touch.x0, touch.y0, now);
      else if (pull_start(touch.x0, touch.y0, now)) {}
      else if (!slide_start(dx, dy))
        touch.scrolling = (in_list() || screen == S_MESSAGE || screen == S_MEMO || screen == S_SAID_ONE || screen == S_TALK || screen == S_REC || screen == S_PLUGIN_ASK || screen == S_PLUGIN_CAN ||
                           (screen == S_PLUGIN_APP && part.shown)) &&
                          (dy < 0 ? -dy : dy) > (dx < 0 ? -dx : dx);
      if (touch.scrolling && screen == S_TALK) talk.hands = true;
      if (touch.scrolling && screen == S_PLUGIN_APP) part.goal = -1;
    }
    if (touch.scrolling) scroll = touch.scroll0 - dy;
    if (apps.dragging) apps_drag(x, y, now);
    if (pulls.on) pull_to(x, y, now);
    if (slide.on) {
      slide.pos = slide_along(dx, dy);
      if (slide.pos > slide.peak) slide.peak = slide.pos;
    }
    return;
  }
  if (!touch.down) return;
  touch.down = false;
  if (keys.down) return key_touch(false, 0, 0, now);
  if (talk.finger) {
    talk_release(!talk.cancel);
  } else if (apps.dragging) {
    apps_settle(now, now - apps.lt > 80 ? 0 : apps.vx, now - apps.lt > 80 ? 0 : apps.vy);
  } else if (pulls.on) {
    pull_end(now);
  } else if (slide.on) {
    slide_end(now);
  } else if (touch.held) {
    hold_save();  // the steps were done while it was held: this is not one more tap
  } else if (!touch.moved) {
    int i = hit(touch.x0, touch.y0);
    pressed = -1;
    if (i >= 0) {
      target_t t = targets[i];
      // A click for every tap that does something; Volume's steps play their own tone at the new volume instead.
      bool own_tone = t.act == A_STEP && screen == S_VOLUME;
      pk_clip_t c;
      bool own = plugin_shows() && pk_plugins_sound(showing().i, PK_WHEN_TOUCH, &c);
      act(&t, now);
      if (sounds_on && !own_tone && t.act != A_NONE) own ? play_clip(&c) : play(PK_SOUND_CLICK);
    } else if (plugin_shows()) {
      pk_plugins_send(showing().i, (pk_event_t){.kind = PK_EV_TAP, .screen = showing().screen, .x = (int16_t)units(touch.x0),
                                           .y = (int16_t)units(touch.y0)});
    }
  }
  pressed = -1;
}

void pk_ui_button(pk_button_t b, uint32_t now) {
  pressed = -1;
  bool was_off = lit == PK_SCREEN_OFF;
  if (was_off) lit_by = PK_LIT_BY_BUTTON;
  pk_ui_wake(now);
  if (was_off && !find.on) return;  // with the screen off a press only lights it
  if (find.on) {
    find_stop("button");
    return;
  }
  if (screen == S_TIMER && tm_.st == T_DONE) {
    tm_.st = T_IDLE;  // any button silences the alarm
    return;
  }
  if (first_start) put_out = b == PK_BTN_BACK;  // nothing behind it: only the screen may go off
  else if (b == PK_BTN_HOME) home();
  else if (screen == S_LOCK || (screen == S_PAGER && page == 0)) put_out = true;  // nowhere left to go back to: the screen turns off
  else if (screen == S_PAGER) to_page(0);
  else back();
}

// ---------------------------------------------------------------- the buttons that move through the screens

static bool a_level(void) {
  return screen == S_BRIGHT || screen == S_VOLUME || screen == S_SCREEN_TIME || screen == S_AUTO_OFF;
}
static bool an_item(const target_t *t) { return t->act != A_NONE && t->act != A_BACK; }
static int focused(void) {
  if (focus.at.on && endless_page()) {  // the same app may be there twice: the one nearest to the middle
    int best = -1, best_d = 0;
    for (int i = 0; i < ntargets; i++) {
      int dx = targets[i].x + targets[i].w / 2 - W / 2, dy = targets[i].y + targets[i].h / 2 - H / 2, d = dx * dx + dy * dy;
      if (targets[i].act == focus.at.act && targets[i].arg == focus.at.arg && (best < 0 || d < best_d)) best = i, best_d = d;
    }
    return best;
  }
  for (int i = 0; focus.at.on && i < ntargets; i++)
    if (an_item(&targets[i]) && targets[i].act == focus.at.act && targets[i].arg == focus.at.arg) return i;
  return -1;
}

// On item i, or the first after it that is one; a list moves so that it is whole on the screen.
static bool focus_from(int i) {
  if (endless_page()) {
    app_t t = apps_middle();
    focus.at = (item_t){true, t.act, t.arg}, focus.first = false;
    return true;
  }
  while (i < ntargets && !an_item(&targets[i])) i++;
  if (i >= ntargets) return false;
  const target_t *t = &targets[i];
  focus.at = (item_t){true, t->act, t->arg}, focus.first = false;
  // Whole on the screen; on a round one far enough up for the next one to be there too, where the circle is wide.
  int bottom = list_page() && app_style == APPS_GRID ? t->y + (t->h + TILE_H) / 2 : t->y + t->h;
  int over = bottom - (asks_list() ? ASK_BAR - P(5) : ALT(LIST_FOOT - LIST_SINK, H - P(110)));
  if ((in_list() || (asks_list() && t->act == A_PICK)) && over > 0) scroll = scroll + over > scroll_max ? scroll_max : scroll + over;
  return true;
}

static void focus_first(void) { focus.at.on = false, focus.first = true, focus.drawn = false, scroll = 0; }

static bool some_pick(void) {
  for (int i = 0; i < ntargets; i++)
    if (targets[i].act == A_PICK) return true;
  return false;
}
static void focus_next(uint32_t now) {
  if (((screen == S_MESSAGE && !(asks_list() && some_pick())) || screen == S_MEMO || screen == S_SAID_ONE || (screen == S_REC && rec_view() == R_MINUTES) || screen == S_PLUGIN_ASK || screen == S_PLUGIN_CAN ||
       (screen == S_PLUGIN_APP && part.shown)) && scroll < scroll_max) {  // a long text is read before its buttons
    scroll = scroll + P(60) > scroll_max ? scroll_max : scroll + P(60), part.goal = -1;
    if (asks_list()) focus.at.on = focus.first = false;  // the answers come before the bar that was there
    return;
  }
  if (endless_page() ? !focus.at.on || apps_next(now) : true)
    if (focus_from(focused() + 1)) return;
  if (screen == S_PAGER) to_page(!page);  // past the last app Home, and past Home the apps
  focus_first();
}

static void focus_act(uint32_t now) {
  int i = focused(), only = -1, n = 0;
  for (int k = 0; k < ntargets; k++)
    if (an_item(&targets[k])) only = k, n++;
  // A press does only what the person saw it was on: the first one shows it. Only a notice's OK needs no look.
  if (i < 0 && n == 1 && screen == S_MESSAGE && !must_pick()) i = only;
  if (i < 0) {
    if (screen == S_PAGER && page == 0) to_page(1);
    focus_first();
    return;
  }
  target_t t = targets[i];
  pk_clip_t c;
  bool own = plugin_shows() && pk_plugins_sound(showing().i, PK_WHEN_TOUCH, &c);
  act(&t, now);
  if (sounds_on && screen != S_VOLUME) own ? play_clip(&c) : play(PK_SOUND_CLICK);
}

void pk_ui_key(pk_key_t k, bool down, uint32_t now) {
  if (key.down[k] == down) return;
  key.down[k] = down;
  if (!down) {
    if (k == PK_KEY_BOOT && talk.boot) talk_release(true);
    if (key.by) hold.count = 1, hold_save();  // saved once, at the end
    if (key.done) return;
    key.done = true;
    if (screen == S_LOCK) back();
    else if (k == PK_KEY_PLUS) focus_next(now);
    else focus_act(now);
    return;
  }
  bool was_off = lit == PK_SCREEN_OFF;
  if (was_off) lit_by = PK_LIT_BY_BUTTON;
  pk_ui_wake(now);
  key.t0 = now, key.done = true, pressed = -1, slide.on = false;
  if (find.on) return find_stop("button");
  if (was_off) return;  // with the screen off a press only lights it
  if (talk.boot || talk.finger) return talk_release(false);  // the other button, while speaking: cancels
  if (screen == S_TIMER && tm_.st == T_DONE) {
    tm_.st = T_IDLE;  // any button silences the alarm
    return;
  }
  focus.keys = true;
  if (a_level()) {
    int unit = screen == S_BRIGHT || screen == S_VOLUME ? 10 : 1;
    key.by = k == PK_KEY_PLUS ? unit : -unit;
    hold.next = now + HOLD_FIRST_MS, hold.count = 0;
    step(key.by);
    if (screen != S_VOLUME && sounds_on) play(PK_SOUND_CLICK);
    return;
  }
  key.done = false;
}

// Held: PLUS opens Ajustes, and BOOT the Assistant, already listening until it is let go; from anywhere but an approval
// and the lock. On the Assistant itself BOOT listens sooner: there it does nothing else.
static void key_held(uint32_t now) {
  bool settings = key.down[PK_KEY_PLUS];
  uint32_t after = !settings && (screen == S_TALK || can_hear()) ? TALK_FINGER_MS : 600;
  if (key.done || !(key.down[0] || key.down[1]) || now - key.t0 < after) return;
  key.done = true;
  if (screen == S_LOCK || first_start || (must_pick() && (settings || !can_hear()))) return;
  if (!settings && can_hear()) {
    talk.boot = true, hear_begin();
    return;
  }
  screen_t to = settings ? S_SETTINGS : S_TALK;
  if (screen != to) to_page(0), go(to);
  if (to == S_TALK && can_talk()) talk.boot = true, talk_begin();
}

// The border of the item the buttons are on: yellow, or white around what is yellow or red itself.
static void draw_focus(pk_fb_t *fb) {
  int i = focused(), g = P(3);
  if (i < 0) return;
  const target_t *t = &targets[i];
  uint16_t c = t->bright ? C(PAPER) : C(YELLOW);
  if (in_list()) pk_clip(fb, 0, LIST_Y - g, W, LIST_FOOT - LIST_Y + g);
  if (t->act == A_PICK) pk_clip(fb, 0, ASK_TOP - g, W, (ask_bar() ? ASK_BAR - P(1) : H) - ASK_TOP + g);
  pk_rect(fb, t->x + g, t->y - g, t->w - 2 * g, g, c), pk_rect(fb, t->x + g, t->y + t->h, t->w - 2 * g, g, c);
  pk_rect(fb, t->x - g, t->y + g, g, t->h - 2 * g, c), pk_rect(fb, t->x + t->w, t->y + g, g, t->h - 2 * g, c);
  pk_rect(fb, t->x, t->y, g, g, c), pk_rect(fb, t->x + t->w - g, t->y, g, g, c);
  pk_rect(fb, t->x, t->y + t->h - g, g, g, c), pk_rect(fb, t->x + t->w - g, t->y + t->h - g, g, g, c);
  pk_unclip(fb);
}

// ---------------------------------------------------------------- frame

void pk_ui_init(const pk_ui_host_t *h, const pk_panel_t *panel, int bright, int vol, bool sounds) {
  L = *panel;
  app_style = L.round ? APPS_ENDLESS : APPS_GRID;
  host = h, brightness = bright, volume = vol, sounds_on = sounds;
  if (host && host->load) {
    int sc = host->load("screen_s", screen_s), off = host->load("off_s", off_s);
    if (opt_index(SCREEN_OPTS, NOPTS(SCREEN_OPTS), sc) >= 0) screen_s = sc;  // else not a choice: the default
    if (opt_index(OFF_OPTS, NOPTS(OFF_OPTS), off) >= 0) off_s = off;
    saver = host->load("saver", saver);
    quiet = host->load("quiet", quiet);
    int style = host->load("apps", app_style);
    if (style >= 0 && style < APP_STYLES) app_style = style;  // else not a choice: the default
    wifi_on = host->load("wifi_on", wifi_on);
    if (!wifi_on && host->wifi_power) host->wifi_power(false);
    int lang = host->load("lang", -1);
    if (lang >= 0 && lang < PK_LANGS) {
      pk_set_language(lang);
    } else {
      // Nothing picked. A gadget with a network or an account is from before there was a choice, and goes on in
      // Portuguese; a new one asks before anything else.
      const pk_ui_status_t *st = status_now();
      if (st->saved || st->cloud.known) {
        pk_set_language(PK_LANG_PT_BR);
        if (host->save) host->save("lang", PK_LANG_PT_BR);
      } else {
        first_start = true, screen = S_LANGUAGE;
      }
    }
  }
  home_plug = -1, shown.on = false, band.q = NULL, rang.ever = synced = false, pk_queue_clear();
  pk_plugins_start(&PLUGIN_SCREEN, &PLUGIN_DOES);
}

static uint32_t hash(uint32_t h, uint32_t v) { return (h ^ v) * 16777619u; }

static uint32_t hash_note(uint32_t h, const pk_note_t *n) {
  h = hash(h, n->id);
  for (int i = 0; n->id && i < PK_NOTE_ROOM - 1 && (n->values[i] || n->values[i + 1]); i++) h = hash(h, (uint8_t)n->values[i]);
  return h;
}

static struct { int y0, y1; } fresh;  // the rows of the next picture that may differ from the last
void pk_ui_rows(int *y0, int *y1) { *y0 = fresh.y0, *y1 = fresh.y1; }

bool pk_ui_tick(uint32_t now) {
  fresh.y0 = 0, fresh.y1 = H;
  run_clocks(now);
  hold_step(now);
  key_step(now);
  if ((screen == S_NETS || (slide.on && slide.still.screen == S_NETS)) && host && host->wifi_heard)
    heard.n = host->wifi_heard(heard.list, &heard.looking);
  key_held(now);
  talk_step(now);
  order_step(now);
  if (focus.first && focus.drawn && !focus_from(0)) focus.first = false;
  if (apps.settling && now - apps.t0 >= APPS_SETTLE_MS) apps_at(now, &apps.x, &apps.y), apps.settling = false;
  if (slide.on && slide.settling && now - slide.t0 >= slide.ms) slide.on = false;
  tick_now = now;
  pull_step();
  uint32_t plugins_rev = pk_plugins_tick();
  int y0, y1;
  bool some = pk_plugins_rows(&y0, &y1);
  plugins_step(now);
  if (screen == S_MEMORY || (slide.on && slide.still.screen == S_MEMORY)) memory_read(now);
  const pk_ui_status_t *st = status_now();
  // Joined: behind the result waits the list of networks, no longer the password.
  if (screen == S_JOIN && st->setup.phase == PK_SETUP_DONE && st->setup.ok)
    while (depth && stack[depth - 1] != S_WIFI) plug = stack_plug[--depth], leaving(stack[depth]);
  if (screen == S_CLOUD && (st->cloud.state == PK_CLOUD_NONE || st->cloud.state == PK_CLOUD_UNPAIRED)) link_.fresh = true;
  // The page on the phone asks every second how it went, and the network it is on closes with this screen.
  if (screen == S_WIFI_ADD && adding_leads() && st->setup.phase == PK_SETUP_DONE && st->setup.ok) {
    if (!link_.saved_at) link_.saved_at = now ? now : 1;
    else if (now - link_.saved_at > 4000) link_next();
  }
  bool was_ringing = find.on;
  find_check(&st->cloud, now);
  if (find.on && !was_ringing) pk_ui_wake(now);  // news from the service lights the screen
  job_step(&st->cloud, now);
  rec_step(&st->cloud, now);
  if (work_at >= st->cloud.works) work_at = 0;
  if (screen == S_WORK && !st->cloud.works) back();  // it ended: its result comes on a card
  // What it shows is no longer there: done here, or erased on the dashboard or by voice.
  if ((screen == S_ROUTINE && !plan_of(plan_id, &plan)) || (screen == S_LIST && !list_of(list_id, &list_)) || (screen == S_MEMO && !memo_of(memo_id, &memo)) || (screen == S_SAID_ONE && !said_open())) back();
  if (screen == S_SAID && !st->cloud.said) back();  // the last one was erased
  if (screen == S_NO_NET && !no_net(st)) {
    bool reached = st->cloud.state != PK_CLOUD_OFFLINE && st->cloud.state != PK_CLOUD_FAILED;
    back(), again_at = 0;
    if (reached) show_toast(TX_TOAST_INTERNET_BACK, "wifi", now);
  }
  message_check(&st->cloud, now);
  // An install started (here or from the dashboard): its screen opens, so the person sees the progress.
  static pk_update_state_t was_update;
  if (st->cloud.update == PK_UPDATE_DOWNLOADING && was_update != PK_UPDATE_DOWNLOADING && screen != S_UPDATE &&
      screen != S_FIND)
    go(S_UPDATE);
  if (st->cloud.update == PK_UPDATE_DOWNLOADING && was_update != PK_UPDATE_DOWNLOADING) pk_ui_wake(now);
  was_update = st->cloud.update;
  // What the current screen shows, folded into one number: draw again only when it changes.
  uint32_t k = hash(2166136261u, (uint32_t)screen);
  k = hash(k, (uint32_t)page), k = hash(k, (uint32_t)scroll), k = hash(k, (uint32_t)(pressed + 1));
  k = hash(k, (uint32_t)(st->time_ok ? st->hour * 60 + st->min : -1));
  k = hash(k, (uint32_t)st->battery), k = hash(k, st->charging), k = hash(k, st->wifi);
  for (const char *p = st->ssid; *p; p++) k = hash(k, (uint8_t)*p);
  k = hash(k, net_asked), k = hash(k, st->picking), k = hash_note(k, &st->pick_why);
  k = hash_note(k, &st->wifi_why), k = hash(k, pk_language()), k = hash(k, first_start);
  for (int i = 0; i < st->saved; i++)
    for (const char *p = st->saved_ssid[i]; *p; p++) k = hash(k, (uint8_t)*p);
  k = hash(k, (uint32_t)st->saved), k = hash(k, st->setup.phase), k = hash(k, st->setup.ok);
  k = hash(k, st->cloud.state), k = hash(k, (uint32_t)st->cloud.code_left_min);
  for (const char *p = st->cloud.code; *p; p++) k = hash(k, (uint8_t)*p);
  for (const char *p = st->cloud.owner; *p; p++) k = hash(k, (uint8_t)*p);
  k = hash_note(k, &st->cloud.why);
  k = hash(k, (uint32_t)brightness), k = hash(k, (uint32_t)volume), k = hash(k, sounds_on), k = hash(k, (uint32_t)info);
  k = hash(k, wifi_on), k = hash(k, quiet), k = hash(k, app_style);
  k = hash(k, focus.at.on), k = hash(k, focus.at.act), k = hash(k, (uint32_t)focus.at.arg), k = hash(k, focus.first);
  if (screen == S_NETS) {
    k = hash(k, heard.looking), k = hash(k, (uint32_t)heard.n);
    for (int i = 0; i < heard.n; i++) {
      k = hash(k, heard.list[i].rssi < -85);
      for (const char *p = heard.list[i].ssid; *p; p++) k = hash(k, (uint8_t)*p);
    }
  }
  if (screen == S_PANELS && host && host->panel) {
    char at[96];
    for (int i = 0; host->panel(i, at, sizeof at); i++)
      for (const char *p = at; *p; p++) k = hash(k, (uint8_t)*p);
  }
  if (typing()) {
    for (const char *p = keys.url; *p; p++) k = hash(k, (uint8_t)*p);
    k = hash(k, keys.wrong);
    for (const char *p = keys.ssid; *p; p++) k = hash(k, (uint8_t)*p);
    for (const char *p = keys.pass; *p; p++) k = hash(k, (uint8_t)*p);
    k = hash(k, (uint32_t)strlen(keys.pass)), k = hash(k, keys.page), k = hash(k, keys.locked), k = hash(k, keys.hidden);
    k = hash(k, keys.down ? (uint32_t)keys.at + 1 : 0);
  }
  int ax, ay;
  apps_at(now, &ax, &ay);
  k = hash(k, (uint32_t)ax), k = hash(k, (uint32_t)ay), k = hash(k, apps.dragging);
  k = hash(k, slide.on ? (uint32_t)slide_pos(now) + 1 : 0);
  k = hash(k, (uint32_t)screen_s), k = hash(k, (uint32_t)off_s), k = hash(k, saver);
  k = hash(k, (toast.text || toast.words[0]) && now < toast.until);
  for (const char *p = toast.words; *p; p++) k = hash(k, (uint8_t)*p);
  k = hash(k, find.on ? (now - find.since) / 500 + 1 : 0);
  k = hash(k, pk_queue_rev()), k = hash(k, shown.seq), k = hash(k, shown.step), k = hash(k, band.q ? band.seq : 0);
  k = hash(k, st->cloud.update), k = hash(k, (uint32_t)st->cloud.update_pct), k = hash(k, (uint32_t)st->cloud.update_size);
  for (const char *p = st->cloud.update_version; *p; p++) k = hash(k, (uint8_t)*p);
  k = hash_note(k, &st->cloud.update_why);
  for (const char *p = st->cloud.rolled_back; *p; p++) k = hash(k, (uint8_t)*p);
  k = hash(k, sw_ms(now) / (screen == S_STOPWATCH ? 10 : 1000)), k = hash(k, sw.laps), k = hash(k, sw.running);
  k = hash(k, timer_left(now) / 1000), k = hash(k, tm_.st), k = hash(k, (uint32_t)tm_.minutes);
  k = hash(k, pomo_left(now) / 1000), k = hash(k, pomo.running), k = hash(k, pomo.phase), k = hash(k, pomo.round);
  k = hash(k, plug.i), k = hash(k, plug.screen), k = hash(k, plug.page);
  if (plugin_shows()) k = hash(k, plugins_rev);
  k = hash(k, (uint32_t)home_plug);
  k = hash(k, st->cloud.no_internet), k = hash(k, st->cloud.day_rev), k = hash(k, st->cloud.days);
  k = hash(k, (uint32_t)plan_id), k = hash(k, (uint32_t)list_id), k = hash(k, (uint32_t)memo_id), k = hash(k, (uint32_t)said_id), k = hash(k, trying_again(now));
  k = hash(k, st->cloud.works_rev), k = hash(k, (uint32_t)st->cloud.works), k = hash(k, (uint32_t)work_at);
  if (screen == S_WORK || (screen == S_CLOUD && (st->cloud.state == PK_CLOUD_CONNECTING || (st->cloud.state == PK_CLOUD_UNPAIRED && !st->cloud.code[0])))) k = hash(k, now / 300 % 3);
  for (int i = 0; screen == S_MEMORY && i < 3; i++) k = hash(k, (uint32_t)(mem[i].free >> 10));
  pk_plugin_info_t p;
  for (int i = 0; pk_plugins_get(i, &p); i++) k = hash(k, p.state * 2 + p.slow + 1);
  k = hash(k, (uint32_t)pk_plugins_count());
  k = hash(k, rec.state), k = hash(k, (uint32_t)rec.seconds);
  if (screen == S_REC) {
    k = hash(k, rec_view()), k = hash(k, reco.stopped), k = hash(k, rec.away), k = hash(k, rec.pending), k = hash(k, (uint32_t)rec.room_min);
    k = hash(k, mins_had), k = hash(k, st->cloud.records), k = hash(k, st->cloud.linked);
    for (int i = 0; i < PK_TALK_LEVELS; i++) k = hash(k, rec.level[i]);
  }
  if (asks_here()) k = hash(k, mine.picks), k = hash(k, st->cloud.hears), k = hash(k, voice.on);
  if (screen == S_TALK || hearing_answer()) {
    k = hash(k, tk.state), k = hash(k, tk.rev), k = hash(k, (uint32_t)tk.at), k = hash(k, (uint32_t)tk.said);
    k = hash(k, talk.cancel), k = hash(k, st->cloud.talks);
    if (tk.state == PK_TALK_LISTENING) {
      for (int i = 0; i < PK_TALK_LEVELS; i++) k = hash(k, tk.level[i]);
      if (tk.left_s <= 10) k = hash(k, (uint32_t)tk.left_s);
    } else if (tk.state == PK_TALK_SENDING || tk.state == PK_TALK_THINKING) {
      k = hash(k, now / 300 % 3), k = hash(k, (now - talk.since) / 1000);
    }
  }
  bool relit = run_power(st, now);
  bool changed = k != last_key;
  last_key = k;
  if (lit == PK_SCREEN_OFF) return false;  // nothing to draw: the board sends nothing to a sleeping panel
  if (changed || relit) return true;
  if (!some || !plugin_shows()) return false;
  y0 = P(y0) - 1, y1 = P(y1) + 1;  // a unit is not a whole number of pixels on every panel
  fresh.y0 = y0 < 0 ? 0 : y0, fresh.y1 = y1 > H ? H : y1;
  return fresh.y1 > fresh.y0;
}

// The mark at the bottom that says "drag me up": to the apps, from them to Home, or the quick access away. Everywhere
// the drag works but on Home, which has its page dots there. A list ends above it (LIST_FOOT).
static void grip(pk_fb_t *fb) {
  if (first_start || (screen == S_PAGER && !page) || screen == S_FIND || typing() || must_pick() ||
      (screen == S_TIMER && tm_.st == T_DONE) || (screen == S_TALK && tk.state == PK_TALK_LISTENING))
    return;
  int w = P(36), h = P(3), y = H - ALT(P(5), P(16));
  pk_rect(fb, W / 2 - w / 2, y, w, h, C(DIM));
}

static void draw_screen(pk_fb_t *fb, const pk_ui_status_t *st, uint32_t now) {
  pk_fill(fb, C(BLACK));  // black is off on an AMOLED (decision #41)
  switch (screen) {
    case S_PAGER:
      if (page == 0 && home_plug >= 0) scr_plugin_app(fb);
      else if (page == 0) scr_home(fb, st, now);
      else scr_apps(fb, now);
      if (page == 0) page_dots(fb, PAGES, page, home_plug < 0 ? ALT(P(228), P(312)) : ALT(P(232), P(330)));  // under a plugin's button
      break;
    case S_QUICK: scr_quick(fb, st); break;
    case S_LOCK: scr_lock(fb, st, now); break;
    case S_LANGUAGE: scr_language(fb); break;
    case S_APP_STYLE: scr_app_style(fb); break;
    case S_SETTINGS: scr_settings(fb, st); break;
    case S_WIFI: scr_wifi(fb, st); break;
    case S_WIFI_NET: scr_wifi_net(fb, st); break;
    case S_WIFI_ADD: scr_wifi_add(fb, st); break;
    case S_NETS: scr_nets(fb); break;
    case S_NET_NAME: case S_NET_PASS: case S_PANEL_KEYS: scr_keys(fb); break;
    case S_JOIN: scr_join(fb, st); break;
    case S_CLOUD: scr_cloud(fb, st, now); break;
    case S_NO_PANEL: scr_no_panel(fb); break;
    case S_PANELS: scr_panels(fb, st); break;
    case S_PANEL: scr_panel(fb); break;
    case S_PANEL_NEW: scr_panel_new(fb); break;
    case S_FIND: scr_find(fb, now); break;
    case S_MESSAGE: scr_message(fb); break;
    case S_UPDATE: scr_update(fb, st); break;
    case S_BRIGHT: level_screen(fb, T(BRIGHTNESS_TITLE), "brightness", brightness, C(YELLOW)); break;
    case S_SCREEN_TIME: option_screen(fb, T(SCREEN_OFF_TITLE), "sleep", SCREEN_OPTS, NOPTS(SCREEN_OPTS), screen_s); break;
    case S_AUTO_OFF: option_screen(fb, T(AUTO_OFF_TITLE), "timer", OFF_OPTS, NOPTS(OFF_OPTS), off_s); break;
    case S_VOLUME: level_screen(fb, T(VOLUME_TITLE), volume ? "speaker" : "mute", volume, C(PAPER)); break;
    case S_ABOUT: scr_about(fb, st); break;
    case S_POWER: scr_power(fb); break;
    case S_STOPWATCH: scr_stopwatch(fb, now); break;
    case S_TIMER: scr_timer(fb, now); break;
    case S_POMODORO: scr_pomodoro(fb, now); break;
    case S_NOTICES: scr_notices(fb); break;
    case S_INFO: scr_info(fb); break;
    case S_TALK: scr_talk(fb, st, now); break;
    case S_REC: scr_rec(fb, st); break;
    case S_REC_STOP: scr_rec_stop(fb); break;
    case S_PLUGINS: scr_plugins(fb); break;
    case S_PLUGIN: scr_plugin(fb); break;
    case S_PLUGIN_REMOVE: scr_plugin_remove(fb); break;
    case S_PLUGIN_ASK: scr_permissions(fb, true); break;
    case S_PLUGIN_CAN: scr_permissions(fb, false); break;
    case S_PLUGIN_APP: scr_plugin_app(fb); break;
    case S_MEMORY: scr_memory(fb); break;
    case S_WORK: scr_work(fb, st, now); break;
    case S_DAY: scr_day(fb, st); break;
    case S_AGENDA: scr_agenda(fb, st); break;
    case S_ROUTINE: scr_routine(fb); break;
    case S_LISTS: scr_lists(fb, st); break;
    case S_LIST: scr_list(fb); break;
    case S_MEMOS: scr_memos(fb, st); break;
    case S_MEMO: scr_memo(fb); break;
    case S_SAID: scr_said(fb, st); break;
    case S_SAID_ONE: scr_said_one(fb); break;
    case S_NO_NET: scr_no_net(fb, st, now); break;
  }
  if (paging()) fb->ox = 0;
  grip(fb);
}

// One of the two screens of a slide: moved by ox, oy, inside its part of the glass, and `far` away (0 in front, 256
// gone: smaller and darker, down to black). Only the screen the person is on leaves its targets and its scroll.
#define BESIDE -1  // not in front nor behind: whole, as it is
static void draw_view(pk_fb_t *fb, const pk_ui_status_t *st, uint32_t now, const view_t *v, int far, int ox, int oy,
                      int x, int y, int w, int h) {
  bool here = v->screen == screen && (screen != S_PAGER || v->page == page) &&
              (screen != S_PLUGIN_APP || (v->plug.screen == plug.screen && v->plug.page == plug.page));
  pk_window(fb, ox, oy, x, y, w, h);
  if (far >= 256 && far != BESIDE) pk_fill(fb, C(BLACK));  // else draw_screen does it
  if (far != BESIDE) pk_depth(fb, 256 - far * 80 / 256, 256 - far, P(24));
  if (!here && (fb->wx0 >= fb->wx1 || fb->wy0 >= fb->wy1)) return;  // nothing of it in this strip
  view_t was = {screen, page, scroll, plug};
  int was_max = scroll_max, was_targets = ntargets;
  screen = v->screen, page = v->page, plug = v->plug;
  if (!here) scroll = v->scroll;
  draw_screen(fb, st, now);
  screen = was.screen, page = was.page, plug = was.plug;
  if (!here) scroll = was.scroll, scroll_max = was_max, ntargets = was_targets;
}

// The screen left goes to the back, smaller and darker until it is gone, and the other comes over it with the finger;
// the other way round, the screen behind comes back to the front. No line between them: the edge is soft.
static void draw_slide(pk_fb_t *fb, const pk_ui_status_t *st, uint32_t now) {
  int p = slide_pos(now), part = p * 256 / (vertical(slide.kind) ? H : W);
  int gone = part * 5 / 4 > 256 ? 256 : part * 5 / 4, coming = 256 - part;  // `gone`: before the other covers it all
  int back = 256 - part * 5 / 4 < 0 ? 0 : 256 - part * 5 / 4;
  const view_t *a = &slide.still, *b = &slide.moving;
  if (paging()) part = coming = BESIDE;  // with no depth, which also draws faster
  switch (slide.kind) {
    case SL_QUICK:
      draw_view(fb, st, now, a, gone, 0, 0, 0, p, W, H - p);
      draw_view(fb, st, now, b, 0, 0, p - H, 0, 0, W, p);
      break;
    case SL_CLOSE:
      draw_view(fb, st, now, a, back, 0, 0, 0, H - p, W, p);
      draw_view(fb, st, now, b, 0, 0, -p, 0, 0, W, H - p);
      break;
    case SL_APPS:
      draw_view(fb, st, now, a, gone, 0, 0, 0, 0, W, H - p);
      draw_view(fb, st, now, b, 0, 0, H - p, 0, H - p, W, p);
      break;
    case SL_NEXT:
      draw_view(fb, st, now, a, part, -p, 0, 0, 0, W - p, H);
      draw_view(fb, st, now, b, coming, W - p, 0, W - p, 0, p, H);
      break;
    case SL_PREV:
      draw_view(fb, st, now, a, part, p, 0, p, 0, W - p, H);
      draw_view(fb, st, now, b, coming, p - W, 0, 0, 0, p, H);
      break;
    case SL_BACK:
      draw_view(fb, st, now, a, back, 0, 0, 0, 0, p, H);
      draw_view(fb, st, now, b, 0, p, 0, p, 0, W - p, H);
      break;
  }
  pk_window(fb, 0, 0, 0, 0, W, H);
}

void pk_ui_draw(pk_fb_t *fb, uint32_t now) {
  static uint32_t was_now;
  static int was_y0;
  if (now != was_now || fb->y0 <= was_y0) pk_picture++;  // its strips come from the top down
  was_now = now, was_y0 = fb->y0;
  const pk_ui_status_t *st = status_now();
  int keep = pressed;  // targets are rebuilt below; the pressed one keeps its place
  target_t was = keep >= 0 ? targets[keep] : (target_t){0};
  ntargets = 0;
  fb->step = D(3);  // the corners' steps
  pk_window(fb, 0, 0, 0, 0, W, H);
  if (slide.on && !(slide.settling && now - slide.t0 >= slide.ms)) draw_slide(fb, st, now);
  else draw_screen(fb, st, now), draw_focus(fb);
  focus.drawn = true;
  draw_band(fb), draw_toast(fb, now);
  pressed = -1;
  if (keep >= 0)
    for (int i = 0; i < ntargets; i++)
      if (targets[i].x == was.x && targets[i].y == was.y && targets[i].act == was.act) pressed = i;
}

// Every screen by name: for pk_ui_open (tests, previews, the debug console) and pk_ui_screen_name. `opens`: false for
// the screens that only something else opens (the found network, ringing).
static const struct { const char *name; screen_t s; int page; bool opens; } SCREENS[] = {
    {"home", S_PAGER, 0, true},          {"apps", S_PAGER, 1, true},           {"app-style", S_APP_STYLE, 0, true},
    {"settings", S_SETTINGS, 0, true},   {"wifi", S_WIFI, 0, true},            {"brightness", S_BRIGHT, 0, true},
    {"volume", S_VOLUME, 0, true},       {"about", S_ABOUT, 0, true},          {"power", S_POWER, 0, true},
    {"stopwatch", S_STOPWATCH, 0, true}, {"timer", S_TIMER, 0, true},          {"pomodoro", S_POMODORO, 0, true},
    {"notices", S_NOTICES, 0, true},     {"assistant", S_TALK, 0, true},       {"recorder", S_REC, 0, true},
    {"recorder-stop", S_REC_STOP, 0, false}, {"wifi-add", S_WIFI_ADD, 0, true},
    {"cloud", S_CLOUD, 0, true},         {"update", S_UPDATE, 0, true},        {"screen-time", S_SCREEN_TIME, 0, true},
    {"auto-off", S_AUTO_OFF, 0, true},   {"quick", S_QUICK, 0, true},      {"language", S_LANGUAGE, 0, true},
    {"plugins", S_PLUGINS, 0, true},     {"plugin", S_PLUGIN, 0, false},       {"plugin-remove", S_PLUGIN_REMOVE, 0, false},
    {"plugin-app", S_PLUGIN_APP, 0, false}, {"plugin-ask", S_PLUGIN_ASK, 0, false}, {"plugin-permissions", S_PLUGIN_CAN, 0, false},
    {"memory", S_MEMORY, 0, true},          {"work", S_WORK, 0, false},
    {"networks", S_NETS, 0, true},         {"network-name", S_NET_NAME, 0, false}, {"network-password", S_NET_PASS, 0, false},
    {"network-join", S_JOIN, 0, false},     {"wifi-network", S_WIFI_NET, 0, false}, {"find", S_FIND, 0, false},
    {"message", S_MESSAGE, 0, false}, {"lock", S_LOCK, 0, false},
    {"reminders", S_DAY, 0, true}, {"agenda", S_AGENDA, 0, true}, {"routine", S_ROUTINE, 0, false}, {"lists", S_LISTS, 0, true},
    {"list", S_LIST, 0, false}, {"notes", S_MEMOS, 0, true}, {"note", S_MEMO, 0, false}, {"talks", S_SAID, 0, false}, {"talk", S_SAID_ONE, 0, false}, {"no-internet", S_NO_NET, 0, false}, {"no-dashboard", S_NO_PANEL, 0, true},
    {"dashboards", S_PANELS, 0, true}, {"dashboard", S_PANEL, 0, false}, {"dashboard-new", S_PANEL_NEW, 0, true}, {"dashboard-address", S_PANEL_KEYS, 0, false}};

static void open_at(screen_t s, int p, plug_t pl) {
  first_start = false;
  leave_all();
  slide.on = false;
  screen = opened(s, pl), page = p, plug = pl, scroll = 0;
  focus.at.on = focus.first = false;
  entering(screen);
}

static bool opens(const char *name) {
  for (size_t i = 0; i < sizeof SCREENS / sizeof SCREENS[0]; i++)
    if (SCREENS[i].opens && !strcmp(SCREENS[i].name, name)) return true;
  return plug_named(name) != NULL;
}

bool pk_ui_open(const char *name, uint32_t now) {
  pk_ui_wake(now);
  for (size_t i = 0; i < sizeof SCREENS / sizeof SCREENS[0]; i++)
    if (SCREENS[i].opens && !strcmp(SCREENS[i].name, name)) return open_at(SCREENS[i].s, SCREENS[i].page, plug), true;
  pk_plugin_info_t p;
  for (int i = 0; pk_plugins_get(i, &p); i++)  // a plugin's, by its id
    if (p.state == PK_PLUGIN_ON && !strcmp(p.id, name)) return open_at(S_PLUGIN_APP, 0, (plug_t){(uint16_t)i, 0, 0}), true;
  return false;
}

const char *pk_ui_screen_name(void) {
  if (screen == S_INFO) return "alarm";
  for (size_t i = 0; i < sizeof SCREENS / sizeof SCREENS[0]; i++)
    if (SCREENS[i].s == screen && (screen != S_PAGER || SCREENS[i].page == page)) return SCREENS[i].name;
  return "?";
}

pk_screen_t pk_ui_screen_state(void) { return lit; }

int pk_ui_timer_minutes(void) { return tm_.minutes; }
