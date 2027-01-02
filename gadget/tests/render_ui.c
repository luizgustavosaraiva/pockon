// Renders Pockon's screens on the host, as the gadget would draw them, to PPM files: for checking them against the
// design previews (design/out/) without a gadget. Every screen is drawn and every flow is driven on the square panel, or
// on the round one with "round"; in Portuguese, or in the language given. Usage: render_ui <out dir> [square|round] [en]
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#include "plugin_port.h"
#include "pockon/drain.h"
#include "pockon/ui.h"
#include "pockon/wifi.h"

#define draw dice_draw
#include "../../plugins/dice/main.c"  // the sample plugin, as it is
#undef draw

// One that opens a screen of its own, and says where it was tapped.
static const pk_api_t *other;
static bool other_init(const pk_api_t *a) { return other = a, true; }
static int other_screen, other_x, other_y;
static char other_saw[32], other_id[40];
static int other_did = -1;
static pk_notice_t other_tells;  // on any message
static void other_event(const pk_event_t *ev) {
  if (ev->kind == PK_EV_OPEN || ev->kind == PK_EV_CLOSE) other_saw[strlen(other_saw)] = (ev->kind == PK_EV_OPEN ? '0' : 'a') + ev->screen;
  if (ev->kind == PK_EV_NOTICE) snprintf(other_id, sizeof other_id, "%s", ev->data), other_did = ev->id;
  if (ev->kind == PK_EV_MESSAGE) other->notify(&other_tells);
  if (ev->kind == PK_EV_TAP) other_x = ev->x, other_y = ev->y;
  if (ev->kind == PK_EV_ACTION && ev->id == 1) other->push(1);
  if (ev->kind == PK_EV_ACTION && ev->id == 2) other->pop();
  if (ev->kind == PK_EV_ACTION && ev->id == 3) other->toast("Guardado para mais tarde, sem pressa");
  if (ev->kind != PK_EV_DRAW) return;
  other_screen = ev->screen;
  other->title(ev->screen ? "MAIS" : "CLIMA");
  if (ev->screen) {  // a picture of its own, in the panel's pixels
    static pk_color_t own[48 * 48];
    int side = other->pixels(20);
    for (int i = 0; i < side * side; i++) own[i] = (pk_color_t)(i + 1);
    other->image(110, 52, side, side, own);
  }
  other->paragraph(PK_SIZE_BODY, 100, 2, other->tone(PK_TONE_SILVER), "Uma frase que ocupa mais de uma linha na tela.");
  other->button(PK_PLACE_LEFT, PK_BUTTON_PLAIN, ev->screen ? "Voltar" : "Mais", ev->screen ? 2 : 1);
  other->button(PK_PLACE_RIGHT, PK_BUTTON_MAIN, "Salvar", 3);
}
#define pockon_plugin other_main
PK_PLUGIN(other_init, other_event)
#undef pockon_plugin
static const t_code_t PLUGINS[] = {{"dice", pockon_plugin}, {"other", other_main}, {0}};

static pk_setup_phase_t phase = PK_SETUP_WAITING;
static int battery = 80;
static uint32_t slept_ms;
static bool usb;  // on a cable: no dozing, no turning off by itself
static pk_join_t joined = PK_JOIN_OK;  // how the network from the phone went
static bool typed;
static char picked[33];
static bool picking;
static pk_note_t pick_why;
static void wifi_connect(const char *ssid) { snprintf(picked, sizeof picked, "%s", ssid), picking = true; }
// Adding a network on the gadget itself.
static pk_heard_t around[] = {{"Rede_da_Sala_5G", -48, 1, false}, {"Casa_Visitas", -61, 6, false}, {"Cafe Aberto", -70, 6, true},
                              {"Vizinho_do_Andar_de_Cima_2.4GHz", -88, 11, false}};
static int around_n, looks;
static bool looking_now, joins_here;
static struct { char ssid[33], pass[65]; bool typed; int n; } joining;
static void wifi_look(void) { looks++, looking_now = true; }
static int wifi_heard(pk_heard_t out[PK_HEARD_MAX], bool *still) {
  memcpy(out, around, (size_t)around_n * sizeof *out), *still = looking_now;
  return around_n;
}
static void wifi_join(const char *ssid, const char *pass, bool by_name) {
  snprintf(joining.ssid, sizeof joining.ssid, "%s", ssid), snprintf(joining.pass, sizeof joining.pass, "%s", pass);
  joining.typed = by_name, joining.n++, joins_here = true, phase = PK_SETUP_TRYING;
}
// The dashboards kept, as the link gives them: the one in use first.
static char kept[PK_PANELS_MAX][96], used[96];
static int kept_n;
static bool panel_n(int i, char *out, size_t n) { return i < kept_n && snprintf(out, n, "%s", kept[i]); }
static bool panel_use(const char *url, pk_tx_t *why) {
  if (!strchr(url, '.')) return *why = TX_SERVER_ONLY_ADDRESS, false;
  return snprintf(used, sizeof used, "%s", url), true;
}
static void panel_forget(const char *url) {
  for (int i = 0; i < kept_n; i++)
    if (!strcmp(kept[i], url)) memmove(kept[i], kept[i + 1], (size_t)(--kept_n - i) * sizeof kept[0]);
}
static int nets = 3, saved_lang, saved_apps = -1;
static pk_wifi_state_t wifi = PK_WIFI_CONNECTED;
static pk_note_t wifi_why;
static bool time_ok = true;
static pk_cloud_t cloud = {.state = PK_CLOUD_UNPAIRED, .code = "820629", .code_left_min = 9,
                          .host = "pockon.cubo.company"};

static void status(pk_ui_status_t *st) {
  *st = (pk_ui_status_t){.time_ok = time_ok, .hour = 9, .min = 41, .wday = 6, .mday = 20, .mon = 11, .battery = battery, .slept_ms = slept_ms,
                         .wifi = wifi, .wifi_why = wifi_why, .ssid = "Rede_da_Sala_5G", .ip = "192.168.0.42", .version = "0.1.0",
                         .board = "Waveshare ESP32-S3-Touch-LCD-1.54", .saved = nets,
                         .saved_ssid = {"Rede_da_Sala_5G", "Casa_Visitas", "Escritório"},
                         .setup = {.phase = phase, .ap_ssid = "Pockon-AFC4", .ap_pass = "k7m2p9qx",
                                   .ssid = "Casa_Visitas"}};
  st->cloud = cloud;
  memcpy(st->picked, picked, sizeof picked), st->picking = picking, st->pick_why = pick_why;
  st->usb = usb;
  st->setup.here = joins_here;
  if (phase == PK_SETUP_DONE) pk_setup_result(&st->setup, joined, 8, typed);
}

// A stand-in for the board's QR encoder: a 29 x 29 pattern with the three finder squares, enough to check layout.
static int fake_qr(const char *text, uint8_t *m, int max) {
  (void)text;
  int n = 29;
  if (n > max) return 0;
  for (int y = 0; y < n; y++)
    for (int x = 0; x < n; x++) {
      int fx = x < 7 ? x : x >= n - 7 ? x - (n - 7) : -1, fy = y < 7 ? y : y >= n - 7 ? y - (n - 7) : -1;
      bool finder = fx >= 0 && fy >= 0 && !(x >= n - 7 && y >= n - 7);
      m[y * n + x] = finder ? (fx == 0 || fx == 6 || fy == 0 || fy == 6 || (fx >= 2 && fx <= 4 && fy >= 2 && fy <= 4))
                            : ((x * 7 + y * 13 + x * y) % 5 < 2);
    }
  return n;
}

static int rings, notice_sounds, ask_sounds;
static char found_how[12];
static int clicks;
static void sound(pk_sound_t s) {
  clicks += s == PK_SOUND_CLICK;
  rings += s == PK_SOUND_FIND, notice_sounds += s == PK_SOUND_NOTICE, ask_sounds += s == PK_SOUND_ASK;
}

// Notices and approvals as the link holds them: each is offered, what the person did is recorded.
static pk_msg_t inbox[PK_MSG_MAX];
static int inbox_n;
static char done_id[40];
static int done_choice = -2;
static void sync_inbox(void) {
  cloud.messages = inbox_n;
  cloud.messages_rev++;
}
static void push_message(pk_msg_t m) { inbox[inbox_n++] = m, sync_inbox(); }
static bool message(int i, pk_msg_t *out) {
  if (i >= inbox_n) return false;
  *out = inbox[i];
  return true;
}
static void message_done(const char *id, int choice) {
  snprintf(done_id, sizeof done_id, "%s", id), done_choice = choice;
  int i = 0;
  while (i < inbox_n && strcmp(inbox[i].id, id)) i++;
  if (i < inbox_n) memmove(inbox + i, inbox + i + 1, (size_t)(--inbox_n - i) * sizeof *inbox);
  sync_inbox();
}
// The answers of the questions in the inbox, and the last one given.
static pk_question_t asked_;
static int answers_, picked_;
static char own_words[PK_SAID_LEN];
static bool question(const char *id, pk_question_t *out) { return (void)id, *out = asked_, true; }
static void answer(const char *id, uint8_t picks, const char *text) {
  message_done(id, 0), answers_++, picked_ = picks, snprintf(own_words, sizeof own_words, "%s", text ? text : "");
}
static void cloud_found(const char *id, const char *how) {
  (void)id;
  snprintf(found_how, sizeof found_how, "%s", how);
}
static pk_power_t power;
static int offs;  // times the core asked to turn off
static void on_power(const pk_power_t *p) { power = *p; }
static void power_off(void) { offs++; }
static int updates;
static void update_start(void) { updates++; }
static int radio = 1;
static bool setup_open;
static void wifi_setup(bool on) { setup_open = on; }
static void wifi_power(bool on) { radio = on; }
static int saves, saved_bright;
static void save_setting(const char *key, int v) {
  if (!strcmp(key, "bright")) saves++, saved_bright = v;
  if (!strcmp(key, "lang")) saved_lang = v;
  if (!strcmp(key, "apps")) saved_apps = v;
}
// The talk (pockon/talk.h) as the test says it is, and what the screen asked of it.
static pk_talk_t said;
static char talked[64];  // b begin, B begin without a voice, s send, c cancel, x stop
static void note(char c) { talked[strlen(talked)] = c; }
static void talk_begin(bool voice) { note(voice ? 'b' : 'B'), said = (pk_talk_t){.state = PK_TALK_LISTENING, .left_s = 60, .rev = said.rev + 1}; }
static void talk_end(bool send) { note(send ? 's' : 'c'), said.state = send ? PK_TALK_SENDING : PK_TALK_IDLE; }
static void talk_hear(void) { note('h'), said = (pk_talk_t){.state = PK_TALK_LISTENING, .left_s = 60, .rev = said.rev + 1}; }
static void talk_stop(void) { note('x'), said.state = PK_TALK_IDLE; }
static void talk_now(pk_talk_t *out) { *out = said; }
static char reading[40];
static void talk_read(const char *id, bool voice) {
  snprintf(reading, sizeof reading, "%s", id), note(voice ? 'r' : 'R');
  said = (pk_talk_t){.state = PK_TALK_THINKING, .rev = said.rev + 1, .heard = "Comparar voos"};
}
// The brain: its works, what it asks for, and what the screen said back.
static pk_work_t jobs[PK_WORK_MAX];
static int stopped;
static bool work_n(int i, pk_work_t *out) { return i < cloud.works && (*out = jobs[i], true); }
static void work_stop(int id) {
  stopped = id, cloud.works--, cloud.works_rev++;
  memmove(jobs, jobs + 1, sizeof jobs - sizeof *jobs);
}
// The recorder, and the minutes the service has.
static pk_rec_t rec_now;
static pk_tx_t rec_refuses;
static int rec_starts;
static pk_tx_t rec_start(void) {
  if (rec_refuses) return rec_refuses;
  return rec_starts++, rec_now.state = PK_REC_LIVE, rec_now.seconds = 0, TX_NONE;
}
static void rec_pause(bool on) { rec_now.state = on ? PK_REC_PAUSED : PK_REC_LIVE; }
static void rec_stop(void) { rec_now.state = PK_REC_IDLE; }
static void rec_status(pk_rec_t *out) { *out = rec_now; }
static pk_minutes_t minutes_now;
static char minutes_id[40];
static int minutes_did = -1;
static bool minutes(pk_minutes_t *out) { return cloud.minutes && (*out = minutes_now, true); }
static void minutes_done(const char *id, pk_minutes_do_t what) {
  snprintf(minutes_id, sizeof minutes_id, "%s", id), minutes_did = what, cloud.minutes = false, cloud.minutes_rev++;
}
static void minutes_come(pk_minutes_t m) { minutes_now = m, cloud.minutes = true, cloud.minutes_rev++; }
static void talk_minutes(const char *id, bool voice) {
  (void)voice, snprintf(reading, sizeof reading, "m:%s", id);
  said = (pk_talk_t){.state = PK_TALK_THINKING, .rev = said.rev + 1, .heard = "Reunião de vendas"};
}
// "Meu dia", and what the person did there.
static pk_plan_t plans[PK_PLAN_MAX];
static pk_list_t lists[2];
static pk_memo_t memos[2];
static struct { int n, id; pk_day_do_t what; char msg[40]; bool full; } dayed;
static int read_memo, read_turn;
static pk_said_t before_[PK_SAID_MAX];
static int copies;
static bool said_n(int i, pk_said_t *out) { return copies++, i < cloud.said && (*out = before_[i], true); }
static bool plan_n(int i, pk_plan_t *out) { return i < cloud.day_n[PK_DAY_AGENDA] && (*out = plans[i], true); }
static bool list_n(int i, pk_list_t *out) { return i < cloud.day_n[PK_DAY_LISTS] && (*out = lists[i], true); }
static bool memo_n(int i, pk_memo_t *out) { return i < cloud.day_n[PK_DAY_NOTES] && (*out = memos[i], true); }
static bool day_do(pk_day_do_t what, int id, const char *msg) {
  if (dayed.full) return false;
  dayed.n++, dayed.what = what, dayed.id = id, snprintf(dayed.msg, sizeof dayed.msg, "%s", msg ? msg : "");
  if (what == PK_DAY_PAUSE || what == PK_DAY_RESUME)
    for (int i = 0; i < PK_PLAN_MAX; i++) plans[i].paused = plans[i].id == id ? what == PK_DAY_PAUSE : plans[i].paused;
  if (what == PK_DAY_TICK || what == PK_DAY_UNTICK)
    for (int i = 0; i < lists[0].n; i++) lists[0].items[i].done = lists[0].items[i].id == id ? what == PK_DAY_TICK : lists[0].items[i].done;
  if (what == PK_DAY_ERASE) memos[0] = memos[1], cloud.day_n[PK_DAY_NOTES]--;
  if (what == PK_DAY_CANCEL) memmove(plans, plans + 1, sizeof plans - sizeof *plans), cloud.day_n[PK_DAY_AGENDA]--;
  if (what == PK_DAY_FORGET) memmove(before_, before_ + 1, sizeof before_ - sizeof *before_), cloud.said--;
  return cloud.day_rev++, true;
}
static void talk_memo(int id, bool voice) {
  (void)voice, read_memo = id;
  said = (pk_talk_t){.state = PK_TALK_THINKING, .rev = said.rev + 1, .heard = "Sua nota"};
}
static void talk_turn(int id, bool voice) {
  (void)voice, read_turn = id;
  said = (pk_talk_t){.state = PK_TALK_THINKING, .rev = said.rev + 1, .heard = "Os domínios"};
}
static int retries;
static void retry(void) { retries++; }
static pk_order_t wanted;
static pk_order_done_t went;
static bool order(pk_order_t *out) { return wanted.id[0] && (*out = wanted, true); }
static void order_done(const pk_order_done_t *how) { went = *how, wanted.id[0] = 0; }
static int load_setting(const char *key, int fallback) {
  if (!strcmp(key, "apps") && saved_apps >= 0) return saved_apps;
  return strcmp(key, "lang") || saved_lang < 0 ? fallback : saved_lang;
}
static const pk_ui_host_t HOST = {.update_start = update_start, .save = save_setting, .load = load_setting, .wifi_power = wifi_power, .wifi_setup = wifi_setup, .wifi_connect = wifi_connect, .wifi_look = wifi_look, .wifi_heard = wifi_heard, .wifi_join = wifi_join, .status = status, .qr = fake_qr, .sound = sound, .cloud_found = cloud_found,
                                  .power = on_power, .power_off = power_off, .message = message,
                                  .message_done = message_done, .question = question, .answer = answer, .talk_hear = talk_hear, .talk_begin = talk_begin, .talk_end = talk_end,
                                  .talk_stop = talk_stop, .talk = talk_now, .talk_read = talk_read,
                                  .work = work_n, .work_stop = work_stop, .order = order, .order_done = order_done,
                                  .rec_start = rec_start, .rec_pause = rec_pause, .rec_stop = rec_stop, .rec = rec_status,
                                  .minutes = minutes, .minutes_done = minutes_done, .talk_minutes = talk_minutes,
                                  .plan = plan_n, .list = list_n, .memo = memo_n, .day_do = day_do, .talk_memo = talk_memo, .said = said_n, .talk_turn = talk_turn, .retry = retry,
                                  .panel = panel_n, .panel_use = panel_use, .panel_forget = panel_forget};

#define EXPECT(cond, ...) \
  if (!(cond)) return fprintf(stderr, "render_ui: " __VA_ARGS__), fprintf(stderr, "\n"), 1
static const pk_panel_t SQUARE = {240, 240, 866, false, &pk_fonts_100};   // the 1.54" boards
static const pk_panel_t ROUND = {466, 466, 1048, true, &pk_fonts_121};    // Waveshare AMOLED 1.75C
static const pk_panel_t *panel = &SQUARE;
static uint16_t px[466 * 466];

// Where a person taps for each thing, on the square panel and on the round one.
typedef enum { LEFT_BTN, FILE_SECOND, FILE_LAST, RIGHT_BTN, OK_BTN, MINUS, FIRST_NET, MIDDLE, SPOTS } spot_t;
static const struct { int x, y, rx, ry; } SPOT[SPOTS] = {
    [FILE_SECOND] = {120, 134, 233, 225}, [FILE_LAST] = {120, 195, 233, 345},
    [LEFT_BTN] = {60, 197, 160, 345}, [RIGHT_BTN] = {170, 197, 306, 345}, [OK_BTN] = {120, 197, 233, 345},
    [MINUS] = {60, 200, 70, 232},     [FIRST_NET] = {120, 158, 233, 236}, [MIDDLE] = {120, 120, 233, 233}};

// Words and icons (pixels of paper) where the round glass does not show them. A plate's corner may reach there, in a
// list on its way in or out.
static int hidden_paper(const pk_fb_t *fb) {
  int n = 0, r = fb->w / 2;
  for (int y = 0; y < fb->h; y++)
    for (int x = 0; x < fb->w; x++) {
      int dx = 2 * x + 1 - fb->w, dy = 2 * y + 1 - fb->h;
      if (dx * dx + dy * dy > 4 * r * r && fb->px[y * fb->w + x] == pk_palette[PK_PAPER]) n++;
    }
  return n;
}

static void save(pk_fb_t *fb, const char *dir, const char *name) {
  if (pk_missing_glyph) {  // a character the fonts don't have shows as "?" on the gadget
    fprintf(stderr, "%s: the fonts have no U+%04X\n", name, (unsigned)pk_missing_glyph);
    exit(1);
  }
  // A screen on its way in or out passes behind the glass.
  int hidden = panel->round && strncmp(name, "slide-", 6) ? hidden_paper(fb) : 0;
  if (hidden) {
    fprintf(stderr, "%s: %d pixels of words or icons outside the round glass\n", name, hidden);
    exit(1);
  }
  char path[256];
  snprintf(path, sizeof path, "%s/%s.ppm", dir, name);
  FILE *f = fopen(path, "wb");
  if (!f) { perror(path); return; }
  fprintf(f, "P6\n%d %d\n255\n", fb->w, fb->h);
  for (int i = 0; i < fb->w * fb->h; i++) {
    uint16_t c = fb->px[i];
    unsigned char rgb[3] = {(unsigned char)((c >> 11) * 255 / 31), (unsigned char)(((c >> 5) & 63) * 255 / 63),
                            (unsigned char)((c & 31) * 255 / 31)};
    fwrite(rgb, 1, 3, f);
  }
  fclose(f);
}

// Draws a screen whole, and again in strips of 48 rows as a board does: both must be the same. On the board every letter
// looked up costs time, for each strip of each picture: a list that measured ten answers whole took 285 thousand of them,
// and the finger felt it. A screen of words needs less than 9 thousand.
#define LETTERS_MOST 9000
static void draw(pk_fb_t *fb, uint32_t now) {
  static uint16_t strip[466 * 48];
  pk_ui_draw(fb, now);
  pk_fb_t part;
  pk_fb_init(&part, strip, fb->w, fb->h);
#ifdef PK_COUNT
  pk_letters = 0;
#endif
  for (int y = 0; y < fb->h; y += 48) {
    int rows = y + 48 < fb->h ? 48 : fb->h - y;
    pk_fb_strip(&part, strip, y, rows);
    pk_ui_draw(&part, now);
    if (memcmp(strip, fb->px + y * fb->w, (size_t)rows * fb->w * sizeof *strip)) {
      fprintf(stderr, "%s: rows %d..%d differ when drawn as a strip\n", pk_ui_screen_name(), y, y + rows);
      exit(1);
    }
  }
#ifdef PK_COUNT
  static unsigned most;
  if (pk_letters > most) most = pk_letters, printf("letters: %u on %s\n", pk_letters, pk_ui_screen_name());
  if (pk_letters > LETTERS_MOST) fprintf(stderr, "%s: %u letters looked up for a picture\n", pk_ui_screen_name(), pk_letters), exit(1);
#endif
}

static void tap(spot_t s, uint32_t t) {
  pk_ui_touch(true, panel->round ? SPOT[s].rx : SPOT[s].x, panel->round ? SPOT[s].ry : SPOT[s].y, t);
  pk_ui_touch(false, 0, 0, t + 50);
}
static void touch_at(int x, int y, uint32_t t) { pk_ui_touch(true, x, y, t), pk_ui_touch(false, 0, 0, t + 50); }
// A drag straight up or down, in small moves as a finger makes; `x` and the heights in parts of 240.
static void drag(int x, int y0, int y1, uint32_t t) {
  for (int k = 0; k <= 10; k++)
    pk_ui_touch(true, x * panel->w / 240, (y0 + (y1 - y0) * k / 10) * panel->h / 240, t + k * 15);
  pk_ui_touch(false, 0, 0, t + 170);
}
// The band of a notice, over what the person is using.
#define BAND panel->w / 2, pk_px(panel, panel->round ? 240 : 202)
#define ON(name) EXPECT(!strcmp(pk_ui_screen_name(), name), "line %d: on %s, not %s", __LINE__, pk_ui_screen_name(), name)
// A finger down the middle of the screen, at a height of the square panel.
// The screen went off: lights it with a touch, then drags the lock up.
static void unlock(pk_fb_t *fb, uint32_t t) {
  tap(MIDDLE, t), pk_ui_tick(t + 60), draw(fb, t + 60);
  drag(120, 200, 90, t + 100), pk_ui_tick(t + 800), draw(fb, t + 800);
}
static void press(pk_key_t k, uint32_t ms, uint32_t t) {  // a button held for ms, the loop running
  pk_ui_key(k, true, t);
  for (uint32_t at = 0; at < ms; at += 20) pk_ui_tick(t + at);
  pk_ui_key(k, false, t + ms), pk_ui_tick(t + ms);
}
static void slide(int y, uint32_t t) { pk_ui_touch(true, panel->w / 2, y * panel->h / 240, t); }


// A picture lands pixel by pixel, the same in strips as whole, cut at the edges, and smaller on a screen on its way.
static int check_image(void) {
  enum { W = 60, H = 50, PW = 40, PH = 30 };
  static uint16_t pic[PW * PH], whole[W * H], strips[W * H];
  for (int i = 0; i < PW * PH; i++) pic[i] = (uint16_t)(i + 1);
  static const int AT[][2] = {{7, 9}, {-13, -11}, {33, 35}, {200, 0}, {0, -200}};
  for (size_t k = 0; k < sizeof AT / sizeof AT[0]; k++) {
    pk_fb_t fb;
    int x = AT[k][0], y = AT[k][1];
    memset(whole, 0, sizeof whole), memset(strips, 0, sizeof strips);
    pk_fb_init(&fb, whole, W, H), pk_image(&fb, x, y, PW, PH, pic);
    for (int top = 0; top < H; top += 16) {
      int rows = H - top < 16 ? H - top : 16;
      pk_fb_strip(&fb, strips + top * W, top, rows), pk_image(&fb, x, y, PW, PH, pic);
    }
    EXPECT(!memcmp(whole, strips, sizeof whole), "a picture at %d, %d is not the same in strips", x, y);
    for (int yy = 0; yy < H; yy++)
      for (int xx = 0; xx < W; xx++) {
        bool in = xx >= x && xx < x + PW && yy >= y && yy < y + PH;
        EXPECT(whole[yy * W + xx] == (in ? pic[(yy - y) * PW + xx - x] : 0), "a picture at %d, %d is wrong at %d, %d", x, y, xx, yy);
      }
  }
  pk_fb_t fb;
  memset(whole, 0, sizeof whole), memset(pic, 0xFF, sizeof pic);
  pk_fb_init(&fb, whole, W, H), pk_window(&fb, 0, 0, 0, 0, W, H), pk_depth(&fb, 128, 128, 0);
  pk_image(&fb, 10, 10, PW, PH, pic);  // half its size about the middle: 20..40 x 17..32, at half the light
  int seen = 0;
  for (int i = 0; i < W * H; i++)
    if (whole[i]) {
      seen++;
      EXPECT(whole[i] != 0xFFFF && i % W >= 20 && i % W < 40 && i / W >= 17 && i / W < 32, "a small picture is wrong at %d, %d", i % W, i / W);
    }
  EXPECT(seen == 20 * 15, "a small picture has %d px", seen);
  return 0;
}

// ---------------------------------------------------------------- the keyboard, on a glass with room for one

static uint32_t kt;  // the time as it types
static bool key_tap(const char *key) {
  int x, y;
  if (!pk_ui_key_spot(key, &x, &y)) return false;
  touch_at(x, y, kt += 200), pk_ui_tick(kt += 100);
  return true;
}
// Types as a person would: goes to the page that has each character.
static bool key_type(const char *s) {
  for (; *s; s++) {
    char key[2] = {*s, 0};
    if (*s == ' ') { key_tap("space"); continue; }
    int tries = 0;
    for (; tries < 5 && !key_tap(key); tries++) key_tap(tries % 2 ? "left" : "shift"), kt += 1000;
    if (tries == 5) return false;
  }
  return true;
}
static void look_at(pk_fb_t *fb, const char *dir, const char *name) { pk_ui_tick(kt), draw(fb, kt), save(fb, dir, name); }

static int keyboard(pk_fb_t *fb, const char *dir) {
  int row = pk_px(panel, 67), first = 128;  // the list's rows, by their middle
  kt = 100000;
  if (!panel->round) {  // no room: straight to the phone
    around_n = 0, pk_ui_open("wifi", kt), draw(fb, kt);
    for (int i = 0; i < 12; i++) drag(120, 200, 60, kt += 500), pk_ui_tick(kt += 400), draw(fb, kt);
    nets = 1, pk_ui_open("wifi", kt += 500), draw(fb, kt), touch_at(120, 226, kt), pk_ui_tick(kt), draw(fb, kt);
    ON("wifi-add");
    nets = 3;
    return 0;
  }
  phase = PK_SETUP_OFF;
  pk_ui_open("networks", kt), look_at(fb, dir, "networks-looking");
  EXPECT(looks == 1, "the list of networks did not look for them");
  around_n = 4, looking_now = false;
  look_at(fb, dir, "networks");
  drag(120, 200, 40, kt += 100), pk_ui_tick(kt += 400), draw(fb, kt), drag(120, 200, 40, kt += 100), pk_ui_tick(kt += 400);
  look_at(fb, dir, "networks-end");
  // A protected one: its password, with every kind of character, and what lifting outside the letters does.
  pk_ui_open("networks", kt += 500), pk_ui_tick(kt), draw(fb, kt), touch_at(233, first + row, kt += 200);
  look_at(fb, dir, "keys-empty");
  ON("network-password");
  key_tap("ok");
  EXPECT(joining.n == 0, "OK worked with no password");
  int x, y, x2, y2;
  pk_ui_key_spot("g", &x, &y), pk_ui_key_spot("p", &x2, &y2);
  pk_ui_touch(true, x, y, kt += 200), pk_ui_touch(true, x2, y2, kt += 60);
  look_at(fb, dir, "keys-pressed");
  pk_ui_touch(false, 0, 0, kt += 60);
  EXPECT(key_type("ass word"), "a letter is on no page");
  key_tap("ok");
  EXPECT(joining.n == 1 && !strcmp(joining.pass, "pass word") && !strcmp(joining.ssid, "Casa_Visitas") && !joining.typed,
         "joining \"%s\" with \"%s\"", joining.ssid, joining.pass);
  look_at(fb, dir, "keys-joining");
  ON("network-join");
  // Refused: back to the password as it was, to correct it.
  phase = PK_SETUP_DONE, joined = PK_JOIN_PASSWORD, look_at(fb, dir, "keys-refused");
  tap(OK_BTN, kt += 200), pk_ui_tick(kt += 100), draw(fb, kt);
  ON("network-password");
  pk_ui_key_spot("erase", &x, &y);
  pk_ui_touch(true, x, y, kt += 100);  // held: it goes on erasing by itself
  for (int i = 0; i < 40; i++) pk_ui_touch(true, x, y, kt += 50), pk_ui_tick(kt);
  pk_ui_touch(false, 0, 0, kt += 50);
  for (int c = 33; c < 127; c++) {  // every character a password may have
    char all[2] = {(char)c, 0};
    EXPECT(key_type(all), "no key for \"%s\"", all);
    if (c - 33 == 62) break;  // 63 is the longest
  }
  key_tap("ok");
  for (int i = 0; i < 63; i++) EXPECT(joining.pass[i] == 33 + i, "typed \"%s\"", joining.pass);
  phase = PK_SETUP_DONE, joined = PK_JOIN_PASSWORD, pk_ui_tick(kt), draw(fb, kt), tap(OK_BTN, kt += 200), pk_ui_tick(kt += 100);
  look_at(fb, dir, "keys-long");
  pk_ui_button(PK_BTN_BACK, kt += 100), pk_ui_tick(kt);
  ON("networks");
  draw(fb, kt), touch_at(233, first + row, kt += 200), pk_ui_tick(kt += 100), draw(fb, kt);
  EXPECT(key_type("zzzzzzz"), "no z");
  int n = joining.n;
  key_tap("ok");
  EXPECT(joining.n == n, "the password before was kept, or seven characters are enough");
  // Shift once is for one letter; twice in a row stays.
  key_tap("left"), key_tap("left"), key_tap("shift");
  EXPECT(pk_ui_key_spot("A", &x, &y) && key_tap("A") && !pk_ui_key_spot("A", &x, &y), "shift did not end after a letter");
  kt += 1000, key_tap("shift"), key_tap("shift");
  EXPECT(key_tap("A") && key_tap("B"), "shift twice did not stay");
  touch_at(355, 104, kt += 200), look_at(fb, dir, "keys-capitals");
  key_tap("left"), look_at(fb, dir, "keys-numbers"), key_tap("shift"), look_at(fb, dir, "keys-symbols");
  // A drag that begins on the keyboard never leaves the screen; the back mark does.
  drag(20, 160, 60, kt += 500), pk_ui_tick(kt += 400), draw(fb, kt);
  ON("network-password");
  touch_at(233, 20, kt += 500), pk_ui_tick(kt += 100), draw(fb, kt);
  ON("networks");
  // An open one needs no password.
  touch_at(233, first + 2 * row, kt += 500), pk_ui_tick(kt += 100), draw(fb, kt);
  EXPECT(!strcmp(joining.ssid, "Cafe Aberto") && !joining.pass[0], "joining \"%s\"", joining.ssid);
  phase = PK_SETUP_DONE, joined = PK_JOIN_OK, look_at(fb, dir, "keys-joined");
  tap(OK_BTN, kt += 200), pk_ui_tick(kt += 100), draw(fb, kt);
  ON("home");  // nothing was behind the list; never the password again
  // By its name: the last rows of the list.
  around_n = 0, pk_ui_open("networks", kt += 500), looking_now = false, pk_ui_tick(kt), look_at(fb, dir, "networks-none");
  touch_at(233, first + 2 * row, kt += 200), pk_ui_tick(kt += 100), draw(fb, kt);
  ON("network-name");
  EXPECT(key_type("Casa 2"), "a key is missing");
  look_at(fb, dir, "keys-name"), key_tap("ok"), draw(fb, kt);
  ON("network-password");
  key_tap("ok");
  EXPECT(joining.typed && !strcmp(joining.ssid, "Casa 2") && !joining.pass[0], "a typed network without a password");
  phase = PK_SETUP_WAITING, joined = PK_JOIN_OK, joins_here = false;
  return 0;
}

// The dashboards kept, like the networks: the list, one of them, and a new one by the phone or typed here.
static int dashboards(pk_fb_t *fb, const char *dir) {
  int mid = panel->w / 2, first = panel->round ? 105 * 466 / 385 : 71, row = pk_px(panel, panel->round ? 68 : 66);
  int left = panel->w * 3 / 10, right = panel->w * 7 / 10, low = panel->round ? 342 : 197;
  pk_cloud_t was = cloud;
  kt += 10000, kept_n = 2;
  strcpy(kept[0], "https://pockon.exemplo.com"), strcpy(kept[1], "https://painel-da-oficina.exemplo.com.br");
  cloud = (pk_cloud_t){.state = PK_CLOUD_PAIRED, .linked = true, .owner = "Luiz", .host = "pockon.exemplo.com"};
  pk_ui_open("dashboards", kt), look_at(fb, dir, "panels");
  touch_at(mid, first, kt += 500), pk_ui_tick(kt += 100), draw(fb, kt);
  ON("cloud");  // the one in use: how it is
  pk_ui_button(PK_BTN_BACK, kt += 500), pk_ui_tick(kt += 100), draw(fb, kt);
  touch_at(mid, first + row, kt += 500), look_at(fb, dir, "panels-saved");
  ON("dashboard");
  touch_at(right, low, kt += 500), pk_ui_tick(kt += 100), draw(fb, kt);
  ON("cloud");
  EXPECT(!strcmp(used, kept[1]), "went to \"%s\"", used);
  pk_ui_button(PK_BTN_BACK, kt += 500), pk_ui_tick(kt += 100), draw(fb, kt);
  ON("dashboards");
  touch_at(mid, first + row, kt += 500), pk_ui_tick(kt += 100), draw(fb, kt);
  touch_at(left, low, kt += 500), look_at(fb, dir, "panels-forgotten");
  ON("dashboards");
  EXPECT(kept_n == 1, "it was not forgotten");
  kt += 5000, pk_ui_tick(kt), draw(fb, kt), touch_at(mid, first + row, kt += 500), pk_ui_tick(kt += 100), draw(fb, kt);
  if (panel->round) {
    ON("dashboard-new");
    look_at(fb, dir, "panels-new"), touch_at(mid, first + row, kt += 500), look_at(fb, dir, "keys-address-empty");
    ON("dashboard-address");
    EXPECT(key_type("painel"), "no key for a letter");
    key_tap("ok"), look_at(fb, dir, "keys-address-wrong");
    ON("dashboard-address");
    key_tap("space"), kt += 5000;
    EXPECT(key_type("exemplo") && key_tap("space") && key_type("com"), "no key for a letter");
    look_at(fb, dir, "keys-address"), key_tap("ok"), pk_ui_tick(kt += 100), draw(fb, kt);
    ON("cloud");
    EXPECT(!strcmp(used, "painel.exemplo.com"), "typed \"%s\"", used);
    pk_ui_button(PK_BTN_BACK, kt += 500), pk_ui_tick(kt += 100), draw(fb, kt);
    ON("dashboards");
    touch_at(mid, first + row, kt += 500), pk_ui_tick(kt += 100), draw(fb, kt), touch_at(mid, first, kt += 500), pk_ui_tick(kt += 100);
  }
  ON("wifi-add");
  phase = PK_SETUP_WAITING, look_at(fb, dir, "panels-phone");
  phase = PK_SETUP_PHONE, look_at(fb, dir, "panels-phone-in");
  phase = PK_SETUP_DONE, joined = PK_JOIN_OK, pk_ui_tick(kt += 100), pk_ui_tick(kt += 4500), draw(fb, kt);
  ON("cloud");
  pk_ui_button(PK_BTN_BACK, kt += 500), pk_ui_tick(kt += 100), draw(fb, kt);
  ON("dashboards");
  for (kept_n = 0; kept_n < PK_PANELS_MAX; kept_n++) snprintf(kept[kept_n], sizeof kept[0], "https://casa%d.exemplo.com", kept_n);
  cloud.state = PK_CLOUD_UNPAIRED, cloud.linked = false, pk_ui_open("dashboards", kt += 500), look_at(fb, dir, "panels-unlinked");
  for (int i = 0; i < 8; i++) drag(120, 200, 60, kt += 500), pk_ui_tick(kt += 400), draw(fb, kt);
  look_at(fb, dir, "panels-full");
  kept_n = 0, phase = PK_SETUP_WAITING, cloud = was;
  return 0;
}

int main(int argc, char **argv) {
  setenv("TZ", "<-03>3", 1), tzset();
  if (check_image()) return 1;
  const char *dir = argc > 1 ? argv[1] : ".";
  pk_fb_t fb;
  if (argc > 2 && !strcmp(argv[2], "round")) panel = &ROUND;
  pk_fb_init(&fb, px, panel->w, panel->h);
  if (argc > 3)
    for (int i = 0; i < PK_LANGS; i++)
      if (!strcmp(argv[3], pk_language_codes[i])) saved_lang = i;
  pk_ui_init(&HOST, panel, 70, 60, true);
  EXPECT((int)pk_language() == saved_lang, "the saved language is not in use");
  // The core's own toasts fit whole: only a plugin's words are cut short.
  static const pk_tx_t TOASTS[] = {TX_TOAST_WORK_STOPPED, TX_TOAST_FOCUS, TX_TOAST_BREAK, TX_TOAST_POMODORO_OVER, TX_TOAST_APPROVAL_OVER,
                                   TX_TOAST_ANSWERED, TX_TOAST_WIFI_ON, TX_TOAST_WIFI_OFF, TX_TOAST_SOUND_ON, TX_TOAST_QUIET, TX_TOAST_FORGOTTEN, TX_TOAST_PANEL_FORGOTTEN, TX_TOAST_ADDRESS};
  int room, from, high = pk_px(panel, panel->round ? 212 : 176);
  pk_span(panel, high, high + pk_px(panel, 52), 0, &from, &room);
  for (size_t i = 0; i < sizeof TOASTS / sizeof TOASTS[0]; i++) {
    int wide = pk_text_width(pk_t(TOASTS[i]), panel->fonts->f16_600), most = room - pk_px(panel, 36) - 9 * pk_dot(panel, 3);
    EXPECT(wide <= most, "the toast \"%s\" is %d px wide, of %d", pk_t(TOASTS[i]), wide, most);
  }
  const char *names[] = {"home", "apps", "app-style", "settings", "wifi", "brightness", "volume", "about", "power",
                         "stopwatch", "timer", "pomodoro", "notices", "assistant", "recorder", "language", "plugins"};
  for (size_t i = 0; i < sizeof names / sizeof names[0]; i++) {
    pk_ui_open(names[i], 0);
    draw(&fb, 0);
    save(&fb, dir, names[i]);
  }
  if (keyboard(&fb, dir)) return 1;
  if (dashboards(&fb, dir)) return 1;
  // Running states, driven by taps as a person would.
  pk_ui_open("pomodoro", 0), draw(&fb, 0), tap(RIGHT_BTN, 1000);
  draw(&fb, 1000 + 400000), save(&fb, dir, "pomodoro-running");
  pk_ui_open("stopwatch", 0), draw(&fb, 0), tap(RIGHT_BTN, 2000), draw(&fb, 30000), tap(LEFT_BTN, 30000);
  draw(&fb, 134370), save(&fb, dir, "stopwatch-running");
  pk_ui_open("home", 0), draw(&fb, 401000), save(&fb, dir, "home-card");
  pk_ui_open("settings", 0), draw(&fb, 0);
  slide(200, 0), slide(150, 50), slide(80, 100);
  draw(&fb, 100), save(&fb, dir, "settings-scrolled"), pk_ui_touch(false, 0, 0, 150);
  pk_ui_open("wifi-add", 0), draw(&fb, 0), save(&fb, dir, "wifi-add");
  phase = PK_SETUP_DONE, draw(&fb, 0), save(&fb, dir, "wifi-add-done");
  joined = PK_JOIN_PASSWORD, draw(&fb, 0), save(&fb, dir, "wifi-add-failed");
  joined = PK_JOIN_SECURITY, draw(&fb, 0), save(&fb, dir, "wifi-add-security");
  joined = PK_JOIN_ABSENT, typed = true, draw(&fb, 0), save(&fb, dir, "wifi-add-later");
  joined = PK_JOIN_OK, typed = false;
  pk_ui_open("wifi", 0), draw(&fb, 0), tap(FIRST_NET, 0), draw(&fb, 0);
  save(&fb, dir, "wifi-net");
  // A saved one that is not in use: Conectar asks for it, says how it goes, and why when it does not work.
  wifi = PK_WIFI_FAILED;
  pk_ui_open("wifi", 0), draw(&fb, 0), tap(FIRST_NET, 0), draw(&fb, 0), save(&fb, dir, "wifi-net-saved");
  tap(RIGHT_BTN, 1000), draw(&fb, 1100), save(&fb, dir, "wifi-net-connecting");
  EXPECT(!strcmp(picked, "Rede_da_Sala_5G"), "asked to connect to \"%s\"", picked);
  picked[0] = 0, picking = true, tap(RIGHT_BTN, 1200);
  EXPECT(!picked[0], "asked twice while it connects");
  snprintf(picked, sizeof picked, "Rede_da_Sala_5G"), picking = false;
  pk_ui_tick(1300), pk_join_why(&pick_why, PK_JOIN_ABSENT, picked, 0);
  EXPECT(pk_ui_tick(1400), "the reason is not drawn");
  draw(&fb, 1400), save(&fb, dir, "wifi-net-failed");
  pk_join_why(&pick_why, PK_JOIN_PASSWORD, picked, 0), draw(&fb, 1500), save(&fb, dir, "wifi-net-password");
  picked[0] = 0, pick_why = (pk_note_t){0}, wifi = PK_WIFI_CONNECTED;
  // Without a network: each reason on the Wi-Fi screen, and Home without the time.
  static const struct { const char *name; pk_wifi_state_t wifi; int nets; pk_join_t how; } REASONS[] = {
      {"wifi-none", PK_WIFI_NONE, 0, PK_JOIN_OK},          {"wifi-connecting", PK_WIFI_CONNECTING, 1, PK_JOIN_OK},
      {"wifi-absent", PK_WIFI_FAILED, 1, PK_JOIN_ABSENT},  {"wifi-password", PK_WIFI_FAILED, 1, PK_JOIN_PASSWORD},
      {"wifi-security", PK_WIFI_FAILED, 1, PK_JOIN_SECURITY}, {"wifi-refused", PK_WIFI_FAILED, 1, PK_JOIN_REFUSED},
      {"wifi-silent", PK_WIFI_FAILED, 1, PK_JOIN_SILENT}, {"wifi-full", PK_WIFI_CONNECTED, PK_WIFI_MAX, PK_JOIN_OK}};
  for (size_t i = 0; i < sizeof REASONS / sizeof REASONS[0]; i++) {
    wifi = REASONS[i].wifi, nets = REASONS[i].nets;
    pk_join_why(&wifi_why, REASONS[i].how, "Casa_Visitas", 8);
    pk_ui_open("wifi", 0), draw(&fb, 0), save(&fb, dir, REASONS[i].name);
  }
  wifi = PK_WIFI_NONE, time_ok = false, pk_ui_open("home", 0), draw(&fb, 0), save(&fb, dir, "home-no-time");
  wifi = PK_WIFI_CONNECTED, draw(&fb, 0), save(&fb, dir, "home-setting-clock");
  time_ok = true, nets = 3, pk_note_plain(&wifi_why, TX_NONE);
  pk_ui_open("cloud", 0), draw(&fb, 0), save(&fb, dir, "cloud-code");
  cloud = (pk_cloud_t){.state = PK_CLOUD_PAIRED, .owner = "Luiz", .name = "Mesa do escritório",
                       .host = "pockon.cubo.company"};
  draw(&fb, 0), save(&fb, dir, "cloud-paired");
  // Linked like a TV (design/first.py): no address yet, the way to have one, the code, and the end of it.
  {
    uint32_t g = 700000;
    pk_cloud_t was = cloud;
    int asked = retries;
#define LSHOW(name) pk_ui_tick(g += 100), draw(&fb, g), save(&fb, dir, name)
#define LTAP(x, y) pk_ui_touch(true, x, y, g += 700), pk_ui_touch(false, 0, 0, g += 50), pk_ui_tick(g += 50), draw(&fb, g)
    int left = panel->w * 3 / 10, right = panel->w * 7 / 10, low = panel->round ? 342 : 197;
    cloud = (pk_cloud_t){.state = PK_CLOUD_NONE};
    pk_ui_wake(g), pk_ui_open("update", g), LSHOW("update-no-dashboard");
    pk_ui_open("cloud", g += 100), LSHOW("link-ask");
    LTAP(left, low), LSHOW("link-create");
    ON("no-dashboard");
    pk_ui_button(PK_BTN_BACK, g += 500), LSHOW("link-ask-again");
    ON("cloud");
    phase = PK_SETUP_WAITING, LTAP(right, low);
    if (panel->round) { ON("dashboard-new"); LTAP(panel->w / 2, 128); }  // typed here, or by the phone
    LSHOW("link-address");
    ON("wifi-add");
    phase = PK_SETUP_DONE, joined = PK_JOIN_OK, LSHOW("link-address-saved");
    pk_ui_tick(g += 3000);
    ON("wifi-add");  // the phone is still asking how it went
    cloud = (pk_cloud_t){.state = PK_CLOUD_UNPAIRED, .host = "pockon.exemplo.com", .code = "820629", .code_left_min = 9};
    pk_ui_tick(g += 1500), LSHOW("link-code");
    ON("cloud");
    cloud = (pk_cloud_t){.state = PK_CLOUD_PAIRED, .owner = "Luiz", .host = "pockon.exemplo.com"}, LSHOW("link-done");
    LTAP(panel->w / 2, low);
    ON("home");
    pk_ui_open("cloud", g += 100), LSHOW("cloud-linked-before");  // opened later: only how it is
    static const struct { const char *name; pk_note_t why; } BAD[] = {{"link-silent", {.id = TX_CLOUD_SILENT, .values = "pockon.exemplo.com"}},
        {"link-refused", {.id = TX_CLOUD_REFUSED, .values = "403"}}, {"link-broken", {.id = TX_CLOUD_BROKEN, .values = "pockon.exemplo.com\0ESP_ERR_HTTP_CONNECT"}}};
    for (int i = 0; i < 3; i++) cloud = (pk_cloud_t){.state = PK_CLOUD_FAILED, .host = "pockon.exemplo.com", .why = BAD[i].why}, LSHOW(BAD[i].name);
    LTAP(right, low), LSHOW("link-trying");
    EXPECT(retries == asked + 1, "Tentar did not try again");
    LTAP(right, low);
    EXPECT(retries == asked + 1, "it tried twice at once");
    phase = PK_SETUP_WAITING, LTAP(left, low);
    if (panel->round) { ON("dashboard-new"); LTAP(panel->w / 2, 128); }  // typed here, or by the phone
    ON("wifi-add");
    phase = PK_SETUP_OFF, cloud = was, pk_ui_open("cloud", 0), pk_ui_tick(0);
  }
  cloud = (pk_cloud_t){.state = PK_CLOUD_FAILED, .host = "pockon.cubo.company",
                       .why = {.id = TX_CLOUD_SILENT, .values = "pockon.cubo.company"}};
  draw(&fb, 0), save(&fb, dir, "cloud-failed");
  cloud = (pk_cloud_t){.state = PK_CLOUD_OFFLINE, .host = "pockon.cubo.company"};
  draw(&fb, 0), save(&fb, dir, "cloud-offline");
  cloud = (pk_cloud_t){.state = PK_CLOUD_CONNECTING, .host = "pockon.cubo.company"};
  draw(&fb, 0), save(&fb, dir, "cloud-connecting");
  EXPECT(pk_ui_tick(300), "the dots stand still while it connects");
  draw(&fb, 300);
  pk_ui_open("settings", 0), draw(&fb, 0), save(&fb, dir, "settings-cloud");
  // Updates: offered (icon on Home, row in Settings), downloading, restarting, failed, rolled back, up to date.
  cloud = (pk_cloud_t){.state = PK_CLOUD_PAIRED, .owner = "Luiz", .update = PK_UPDATE_AVAILABLE,
                       .update_version = "0.2.0", .update_size = 1234567};
  pk_ui_open("home", 0), draw(&fb, 0), save(&fb, dir, "home-update");
  // The Atualizar row, scrolled into view as a finger does.
  pk_ui_open("settings", 0), draw(&fb, 0);
  slide(210, 0), slide(130, 50), slide(45, 100);
  pk_ui_touch(false, 0, 0, 150);
  slide(210, 200), slide(130, 250), slide(45, 300);
  draw(&fb, 300), save(&fb, dir, "settings-update"), pk_ui_touch(false, 0, 0, 350);
  pk_ui_open("update", 0), draw(&fb, 0), save(&fb, dir, "update-available");
  cloud.update = PK_UPDATE_DOWNLOADING, cloud.update_pct = 42;
  draw(&fb, 0), save(&fb, dir, "update-downloading");
  cloud.update = PK_UPDATE_RESTARTING;
  draw(&fb, 0), save(&fb, dir, "update-restarting");
  cloud.update = PK_UPDATE_FAILED;
  pk_note_plain(&cloud.update_why, TX_UPDATE_MISMATCH);
  draw(&fb, 0), save(&fb, dir, "update-failed");
  cloud = (pk_cloud_t){.state = PK_CLOUD_PAIRED, .rolled_back = "0.2.0"};
  draw(&fb, 0), save(&fb, dir, "update-rolled-back");
  // Still offered after going back: it says so, and offers to try again quietly.
  cloud = (pk_cloud_t){.state = PK_CLOUD_PAIRED, .rolled_back = "0.2.0", .update = PK_UPDATE_AVAILABLE,
                       .update_version = "0.2.0", .update_size = 1234567};
  draw(&fb, 0), save(&fb, dir, "update-rolled-back-offered");
  cloud = (pk_cloud_t){.state = PK_CLOUD_PAIRED};
  draw(&fb, 0), save(&fb, dir, "update-none");
  // Find the gadget: the dashboard asks, the screen opens over anything and rings; a touch stops it and reports.
  cloud = (pk_cloud_t){.state = PK_CLOUD_PAIRED, .owner = "Luiz", .find_id = "f1", .find_by = "Luiz"};
  pk_ui_open("home", 0), pk_ui_tick(1000), draw(&fb, 1000), save(&fb, dir, "find");
  if (rings != 1) return fprintf(stderr, "find: expected one ring, got %d\n", rings), 1;
  slide(120, 1200), pk_ui_touch(false, 120, 120, 1250);
  if (strcmp(found_how, "touch")) return fprintf(stderr, "find: the touch was not reported\n"), 1;
  cloud.find_id[0] = 0, pk_ui_tick(1300);
  draw(&fb, 1300), save(&fb, dir, "find-stopped");

  // Every screen pk_ui_open takes is named back the same (the debug console's "state", docs/debug.md).
  for (size_t i = 0; i < sizeof names / sizeof names[0]; i++)
  {
    pk_ui_open(names[i], 0);
    EXPECT(!strcmp(pk_ui_screen_name(), names[i]), "screen name %s", names[i]);
  }
  EXPECT(!pk_ui_open("find", 0) && !pk_ui_open("nada", 0), "only screens a person can open");

  // Notices and approvals (docs/api.md): they open over what is on screen, with their sound, and come back with what
  // the person did.
  {
    cloud = (pk_cloud_t){.state = PK_CLOUD_PAIRED, .owner = "Luiz"};
    uint32_t m = 50000;
    pk_ui_open("apps", m);
    push_message((pk_msg_t){.id = "n1", .from = "Claude Code", .title = "Testes terminaram",
                            .text = "142 passaram, nenhum falhou, em 2 min 10 s."});
    pk_ui_tick(m);
    EXPECT(!strcmp(pk_ui_screen_name(), "message") && notice_sounds == 1, "a notice opens with its sound");
    draw(&fb, m), save(&fb, dir, "notice");
    tap(OK_BTN, m + 600);
    EXPECT(!strcmp(done_id, "n1") && done_choice == -1 && !strcmp(pk_ui_screen_name(), "apps"), "OK marks it seen");
    push_message((pk_msg_t){.id = "a1", .ask = true, .from = "Claude Code", .title = "Rodar npm publish?",
                            .text = "Publica a versão 1.4.0 do pacote no registro.", .options = {"Negar", "Aprovar"},
                            .noptions = 2});
    pk_ui_tick(m + 1000), draw(&fb, m + 1000), save(&fb, dir, "approval");
    EXPECT(ask_sounds == 1, "an approval has its own sound");
    pk_ui_button(PK_BTN_BACK, m + 1100), pk_ui_button(PK_BTN_HOME, m + 1200);
    EXPECT(!strcmp(pk_ui_screen_name(), "message"), "an approval waits for a choice");
    drag(120, 4, 100, m + 1100), drag(120, 236, 150, m + 1150);
    EXPECT(!strcmp(pk_ui_screen_name(), "message") && inbox_n == 1, "no gesture closes or covers an approval");
    draw(&fb, m + 1550), tap(RIGHT_BTN, m + 1550);
    EXPECT(!strcmp(done_id, "a1") && done_choice == 1, "Aprovar answers 1");
    pk_ui_tick(m + 1650), draw(&fb, m + 1650), save(&fb, dir, "approval-answered");
    // Long text scrolls between the title bar and the buttons, which stay.
    push_message((pk_msg_t){.id = "a2", .ask = true, .from = "ERP", .title = "Liberar o pedido 4812 da Distribuidora Sul?",
                            .text = "Cliente novo, 38 itens, R$ 12.480,00 à vista. O limite de crédito aprovado é de "
                                    "R$ 10.000,00 e o pedido passa dele em R$ 2.480,00. O vendedor pediu a liberação "
                                    "para faturar ainda hoje.",
                            .options = {"Recusar", "Liberar"}, .noptions = 2});
    pk_ui_tick(m + 2000), draw(&fb, m + 2000), save(&fb, dir, "approval-long");
    for (int i = 0; i <= 10; i++) pk_ui_touch(true, 120, 150 - i * 10, m + 2100 + i * 20);
    pk_ui_touch(false, 0, 0, m + 2400);
    draw(&fb, m + 2400), save(&fb, dir, "approval-long-scrolled");
    // Answered on another gadget: it leaves this one.
    inbox_n = 0, sync_inbox();
    pk_ui_tick(m + 3000);
    EXPECT(strcmp(pk_ui_screen_name(), "message"), "an approval that ended elsewhere leaves");
    // With the screen off, an approval lights it and keeps it lit past the screen time.
    pk_ui_tick(m + 60000);
    EXPECT(power.screen == PK_SCREEN_OFF, "off before the approval");
    push_message((pk_msg_t){.id = "a3", .ask = true, .from = "Claude Code", .title = "Rodar rm -rf build?",
                            .options = {"Negar", "Aprovar"}, .noptions = 2});
    pk_ui_tick(m + 61000);
    EXPECT(power.screen == PK_SCREEN_ON, "an approval lights the screen");
    pk_ui_tick(m + 120000);
    EXPECT(power.screen == PK_SCREEN_ON, "and keeps it lit");
    draw(&fb, m + 120000), tap(LEFT_BTN, m + 120000);
    EXPECT(!strcmp(done_id, "a3") && done_choice == 0, "Negar answers 0");
    cloud = (pk_cloud_t){.state = PK_CLOUD_UNPAIRED, .code = "820629", .code_left_min = 9, .host = "pockon.cubo.company"};
    pk_ui_open("home", m + 121000);
  }

  // The one queue (docs/notices.md): what comes together sounds once, and shows one at a time, the decision first.
  {
    cloud = (pk_cloud_t){.state = PK_CLOUD_PAIRED, .owner = "Luiz", .messages_rev = cloud.messages_rev};
    uint32_t m = 1200000;
    pk_ui_open("home", m), pk_ui_wake(m), pk_ui_tick(m);
    int before = notice_sounds, asked = ask_sounds;
    push_message((pk_msg_t){.id = "k1", .from = "ERP", .title = "Pedido faturado", .text = "4812, da Distribuidora Sul."});
    push_message((pk_msg_t){.id = "k2", .from = "Pockon", .whole = true, .title = "Comparar voos", .text = "O melhor é o de terça."});
    push_message((pk_msg_t){.id = "k3", .ask = true, .from = "Claude Code", .title = "Rodar npm publish?", .text = "Publica a versão 1.4.0.",
                            .options = {"Negar", "Aprovar"}, .noptions = 2});
    pk_ui_tick(m += 100), draw(&fb, m), save(&fb, dir, "queue-ask");
    EXPECT(notice_sounds == before && ask_sounds == asked + 1, "three together made %d sounds", notice_sounds - before + ask_sounds - asked);
    tap(RIGHT_BTN, m += 600), pk_ui_tick(m += 100), draw(&fb, m), save(&fb, dir, "queue-next");
    EXPECT(!strcmp(done_id, "k3") && done_choice == 1, "the decision was not first: %s", done_id);
    ON("message");
    tap(LEFT_BTN, m += 600), pk_ui_tick(m += 100), draw(&fb, m);
    EXPECT(!strcmp(done_id, "k2"), "the answer was not before the news: %s", done_id);
    ON("message");
    tap(OK_BTN, m += 600), pk_ui_tick(m += 100);
    EXPECT(!strcmp(done_id, "k1") && notice_sounds == before && ask_sounds == asked + 1, "the last one: %s", done_id);
    ON("home");

    // In the middle of something: a band, which goes by itself, and one that comes up under a finger opens nothing.
    pk_ui_open("timer", m += 5000), pk_ui_wake(m), pk_ui_tick(m);
    push_message((pk_msg_t){.id = "k4", .ask = true, .from = "Claude Code", .title = "Rodar as migrações?", .options = {"Negar", "Aprovar"}, .noptions = 2});
    pk_ui_tick(m += 100), draw(&fb, m), save(&fb, dir, "queue-band");
    ON("timer");
    EXPECT(ask_sounds == asked + 2, "the band was silent");
    touch_at(BAND, m += 100), pk_ui_tick(m += 100), draw(&fb, m);
    ON("timer");
    push_message((pk_msg_t){.id = "k5", .from = "ERP", .title = "Pedido faturado"}), pk_ui_tick(m += 6500), draw(&fb, m);
    pk_ui_tick(m += 6500), draw(&fb, m), save(&fb, dir, "queue-band-gone");
    ON("timer");
    pk_ui_tick(m += 20000);  // nobody touched it for a while: they come up
    ON("message");
    draw(&fb, m), tap(LEFT_BTN, m += 600), pk_ui_tick(m += 100), draw(&fb, m), tap(OK_BTN, m += 600), pk_ui_tick(m += 100);
    EXPECT(!inbox_n, "%d were left", inbox_n);
    ON("timer");
    // It comes up by itself just as the person taps, or leaves: no answer to it, and it is not taken for read.
    pk_ui_open("home", m += 5000), pk_ui_wake(m);
    push_message((pk_msg_t){.id = "s1", .ask = true, .from = "ERP", .title = "Pagar?", .options = {"Não", "Sim"}, .noptions = 2});
    push_message((pk_msg_t){.id = "s2", .ask = true, .from = "ERP", .title = "Apagar?", .options = {"Não", "Sim"}, .noptions = 2});
    pk_ui_tick(m += 100), draw(&fb, m), tap(RIGHT_BTN, m += 100), pk_ui_tick(m += 100);
    EXPECT(inbox_n == 2, "a tap meant for what was there before answered %s", done_id);
    draw(&fb, m), tap(RIGHT_BTN, m += 600), pk_ui_tick(m += 60), draw(&fb, m), tap(RIGHT_BTN, m += 100), pk_ui_tick(m += 100);
    EXPECT(inbox_n == 1, "a double tap answered the next one too");
    draw(&fb, m), tap(LEFT_BTN, m += 600), pk_ui_tick(m += 100);
    pk_ui_open("home", m += 5000), pk_ui_wake(m);
    push_message((pk_msg_t){.id = "s3", .from = "ERP", .title = "Pedido pago"}), pk_ui_tick(m += 100), draw(&fb, m);
    ON("message");
    pk_ui_button(PK_BTN_HOME, m += 100), pk_ui_tick(m += 100), draw(&fb, m), save(&fb, dir, "queue-kept");
    ON("home");
    EXPECT(inbox_n == 1, "nobody had read it");
    inbox_n = 0, sync_inbox(), pk_ui_tick(m += 100);
    // A file gets to the person: it holds neither the screen nor its light, and only a tap on a service sends it.
    {
      pk_msg_t file = {.id = "f1", .from = "Pockon", .title = "Vendas de dezembro", .text = "Pronto.", .look = PK_LOOK_FILE, .sheet = true, .code = "pockon.exemplo.com/a/k7m2p9qxw4",
                       .note = "Planilha · 24 KB", .options = {"Depois", "Google Drive", "Gmail", "No painel"}, .noptions = 4};
      inbox_n = 0, sync_inbox(), pk_ui_open("home", m += 5000), pk_ui_wake(m), done_id[0] = 0;
      push_message(file), pk_ui_tick(m += 100), draw(&fb, m), save(&fb, dir, "file-ready");
      ON("message");
      tap(RIGHT_BTN, m += 600), pk_ui_tick(m += 100), draw(&fb, m), save(&fb, dir, "file-where");
      EXPECT(!done_id[0], "choosing where answered already: %s", done_id);
      pk_ui_button(PK_BTN_BACK, m += 100), pk_ui_tick(m += 100), draw(&fb, m);
      ON("message");
      tap(RIGHT_BTN, m += 600), pk_ui_tick(m += 100), draw(&fb, m), tap(FILE_SECOND, m += 600), pk_ui_tick(m += 100);
      EXPECT(!strcmp(done_id, "f1") && done_choice == 2, "Gmail answered %s %d", done_id, done_choice);
      ON("home");
      // Four places: the list scrolls, and the last row is the dashboard.
      memcpy(file.id, "f2", 3), snprintf(file.options[3], sizeof file.options[3], "Notion"), snprintf(file.options[4], sizeof file.options[4], "Dropbox da empresa inteira"), snprintf(file.options[5], sizeof file.options[5], "No painel"), file.noptions = 6;
      push_message(file), pk_ui_tick(m += 100), draw(&fb, m), tap(RIGHT_BTN, m += 600), pk_ui_tick(m += 100), draw(&fb, m);
      for (int i = 0; i < 3; i++) drag(120, 200, 60, m += 1500), pk_ui_tick(m += 1500);
      draw(&fb, m), save(&fb, dir, "file-where-end");
      done_id[0] = 0, tap(FILE_LAST, m += 600), pk_ui_tick(m += 100), draw(&fb, m), save(&fb, dir, "file-link");
      EXPECT(!done_id[0], "the last row is the dashboard, and it answered %s %d", done_id, done_choice);
      tap(OK_BTN, m += 600), pk_ui_tick(m += 100);
      EXPECT(!strcmp(done_id, "f2") && done_choice == 5, "the address left with %s %d", done_id, done_choice);
      // Nothing connected: the dashboard at once. Left alone, the screen goes off and the card stays in the list.
      memcpy(file.id, "f3", 3), snprintf(file.options[1], sizeof file.options[1], "No painel"), file.noptions = 2, file.sheet = false;
      done_id[0] = 0, push_message(file), pk_ui_tick(m += 100), draw(&fb, m), save(&fb, dir, "file-alone");
      tap(RIGHT_BTN, m += 600), pk_ui_tick(m += 100), draw(&fb, m), save(&fb, dir, "file-alone-link");
      pk_ui_tick(m += 60000);
      EXPECT(power.screen == PK_SCREEN_OFF, "a file kept the screen on");
      pk_ui_button(PK_BTN_HOME, m += 100), pk_ui_tick(m += 100), draw(&fb, m), pk_ui_button(PK_BTN_HOME, m += 600), pk_ui_tick(m += 100);  // the first press only lights it
      ON("message");  // nobody answered: it comes up once more, and leaving it keeps it in the list
      pk_ui_button(PK_BTN_HOME, m += 600), pk_ui_tick(m += 100);
      ON("home");
      EXPECT(inbox_n == 1 && !done_id[0], "a file that was left is gone");
      inbox_n = 0, sync_inbox(), pk_ui_tick(m += 100);
      push_message((pk_msg_t){.id = "f4", .from = "Pockon", .title = "Não foi enviado", .look = PK_LOOK_FAILED, .code = "pockon.exemplo.com/a/k7m2p9qxw4", .note = "Vendas de dezembro\nEstá guardado no painel", .options = {"No painel", "Tentar"}, .noptions = 2});
      pk_ui_tick(m += 100), draw(&fb, m), save(&fb, dir, "file-failed"), tap(RIGHT_BTN, m += 600), pk_ui_tick(m += 100);
      EXPECT(!strcmp(done_id, "f4") && done_choice == 1, "trying again answered %s %d", done_id, done_choice);
      push_message((pk_msg_t){.id = "f5", .from = "Pockon", .title = "Vendas de dezembro", .text = "Enviado: Google Drive", .look = PK_LOOK_SENT, .whole = true, .note = "Enviado: Google Drive"});
      pk_ui_tick(m += 100), draw(&fb, m), save(&fb, dir, "file-sent"), tap(OK_BTN, m += 600), pk_ui_tick(m += 100);
      EXPECT(!strcmp(done_id, "f5") && done_choice == -1, "sent was seen: %s %d", done_id, done_choice);
    }
    // Answered on another gadget while the next one waits.
    pk_ui_open("home", m += 5000), pk_ui_wake(m);
    push_message((pk_msg_t){.id = "k6", .ask = true, .from = "ERP", .title = "Liberar?", .options = {"Não", "Sim"}, .noptions = 2});
    push_message((pk_msg_t){.id = "k7", .from = "ERP", .title = "Estoque baixo"});
    pk_ui_tick(m += 100), inbox[0] = inbox[1], inbox_n = 1, sync_inbox(), pk_ui_tick(m += 100), draw(&fb, m);
    ON("message");
    tap(OK_BTN, m += 600), pk_ui_tick(m += 100);
    EXPECT(!strcmp(done_id, "k7"), "the one on the screen was not the next: %s", done_id);
    ON("home");
    // A question of an agent: a list of any number of answers, or the person's own words (docs/notices.md).
    {
#define AT(sq, rd) pk_px(panel, panel->round ? (rd) : (sq))
#define MID (panel->w / 2)
#define ROW1 MID, AT(120, 160)
#define BAR AT(180, 210), AT(208, 284)
#define SHOW(name) (pk_ui_tick(m += 100), draw(&fb, m), save(&fb, dir, name))
      pk_msg_t q = {.id = "q1", .ask = true, .question = true, .from = "Claude Code", .title = "Qual banco de dados?", .text = "Qual banco de dados?"};
      cloud.hears = true, cloud.state = PK_CLOUD_PAIRED;
      asked_ = (pk_question_t){.say = true, .n = 5, .label = {"Postgres", "SQLite", "MySQL", "O que já existe no servidor", "Decida você"}, .note = {[3] = "Só cria uma tabela nova, e nada muda para quem usa"}};
      int rang_ = ask_sounds;
      pk_ui_open("home", m += 5000), pk_ui_wake(m), push_message(q), SHOW("question");
      ON("message");
      EXPECT(ask_sounds == rang_ + 1, "a question made no sound");
      touch_at(ROW1, m += 100), pk_ui_tick(m += 100);
      EXPECT(!answers_, "a tap meant for what was there before answered");
      drag(MID, AT(170, 230), AT(60, 100), m += 600), SHOW("question-more");
      drag(MID, AT(170, 230), AT(20, 40), m += 600), drag(MID, AT(170, 230), AT(20, 40), m += 600), SHOW("question-end");
      EXPECT(!answers_ && inbox_n == 1, "scrolling answered");
      drag(MID, AT(60, 100), AT(230, 300), m += 600), drag(MID, AT(60, 100), AT(230, 300), m += 600), SHOW("question-again");
      pk_ui_touch(true, ROW1, m += 100), draw(&fb, m += 50), save(&fb, dir, "question-picked"), pk_ui_touch(false, 0, 0, m += 50);
      EXPECT(answers_ == 1 && picked_ == 1 && !own_words[0] && !inbox_n, "picked %d, %d times", picked_, answers_);
      pk_ui_tick(m += 100);
      ON("home");

      // The next of the series comes at once and in silence; more than one may be picked, and none sends nothing.
      rang_ = ask_sounds;
      asked_ = (pk_question_t){.say = true, .many = true, .part = "2 de 3", .n = 4, .label = {"Login", "Carrinho", "Relatórios", "Avisos"}};
      memcpy(q.id, "q2", 3), snprintf(q.text, sizeof q.text, "O que testar?"), q.follows = true;
      push_message(q), SHOW("question-many");
      ON("message");
      EXPECT(ask_sounds == rang_, "the second of a series sounded");
      touch_at(BAR, m += 600), pk_ui_tick(m += 100);
      EXPECT(answers_ == 1, "nothing was ticked, and it went");
      draw(&fb, m), touch_at(ROW1, m += 100), SHOW("question-ticked");
      EXPECT(answers_ == 1, "a tick sent it");
      drag(MID, AT(170, 230), AT(20, 40), m += 600), SHOW("question-many-end");
      touch_at(MID, AT(150, 215), m += 100), SHOW("question-ticked-two");
      touch_at(BAR, m += 100), pk_ui_tick(m += 100);
      EXPECT(answers_ == 2 && picked_ == 9, "ticked %x", (unsigned)picked_);

      // In the person's own words: held anywhere, over an answer too; seen before it goes; said again; not heard.
      asked_ = (pk_question_t){.say = true, .n = 2, .label = {"Sim", "Não"}};
      memcpy(q.id, "q3", 3), snprintf(q.text, sizeof q.text, "%s", "O arquivo de configuração antigo ainda é usado por dois serviços. Posso apagar e mudar os dois para o novo?");
      push_message(q), SHOW("question-long");
      drag(MID, AT(170, 230), AT(20, 40), m += 600), SHOW("question-long-end"), memset(talked, 0, sizeof talked), pk_ui_touch(true, MID, AT(150, 215), m += 600), pk_ui_tick(m += 300);
      EXPECT(!talked[0], "a slow tap listened");
      pk_ui_tick(m += 300);
      EXPECT(!strcmp(talked, "h"), "a held answer did not listen: %s", talked);
      memset(said.level, 40, sizeof said.level), SHOW("question-listening");
      pk_ui_touch(false, 0, 0, m += 500), SHOW("question-hearing");
      EXPECT(answers_ == 2 && !strcmp(talked, "hs"), "let go: %s, %d answers", talked, answers_);
      said.state = PK_TALK_DONE, snprintf(said.heard, sizeof said.heard, "%s", "Nenhum dos dois. Usa o que já existe no servidor e só cria uma tabela nova.");
      pk_ui_tick(m += 100), SHOW("question-said");
      EXPECT(answers_ == 2, "it went before the person saw it");
      tap(LEFT_BTN, m += 100), SHOW("question-redo");
      pk_ui_touch(true, BAR, m += 100), pk_ui_tick(m += 300), pk_ui_touch(false, 0, 0, m += 500);
      said.state = PK_TALK_FAILED, snprintf(said.why, sizeof said.why, "Não ouvi nada. Fale mais perto."), pk_ui_tick(m += 100), SHOW("question-not-heard");
      EXPECT(answers_ == 2, "nothing was heard, and it went");
      pk_ui_touch(true, MID, AT(120, 150), m += 100), pk_ui_tick(m += 300), pk_ui_touch(false, 0, 0, m += 500);
      said.state = PK_TALK_DONE, snprintf(said.heard, sizeof said.heard, "Pode apagar"), pk_ui_tick(m += 100), draw(&fb, m);
      tap(RIGHT_BTN, m += 100), pk_ui_tick(m += 100);
      EXPECT(answers_ == 3 && !strcmp(own_words, "Pode apagar") && !picked_, "said: %s", own_words);

      // Left for later it waits in the list. With no account that hears there is no bar, and BOOT listens where there is.
      pk_ui_open("home", m += 20000), pk_ui_wake(m), q.follows = false, cloud.hears = false;
      memcpy(q.id, "q4", 3), push_message(q), SHOW("question-no-voice");
      memset(talked, 0, sizeof talked), pk_ui_touch(true, MID, AT(70, 110), m += 600), pk_ui_tick(m += 900), pk_ui_touch(false, 0, 0, m += 100);
      EXPECT(!talked[0], "it listened with no account that hears");
      pk_ui_button(PK_BTN_BACK, m += 100), pk_ui_tick(m += 100);
      ON("home");
      EXPECT(inbox_n == 1, "leaving it answered it");
      pk_ui_open("notices", m += 100), draw(&fb, m), touch_at(MID, AT(70, 110), m += 600), pk_ui_tick(m += 100), draw(&fb, m);
      ON("message");
      cloud.hears = true, pk_ui_tick(m += 600), draw(&fb, m);
      press(PK_KEY_BOOT, 400, m += 100);
      EXPECT(!strcmp(talked, "hs"), "BOOT: %s", talked);
      m += 1000, pk_ui_button(PK_BTN_BACK, m), pk_ui_tick(m += 100), draw(&fb, m);
      ON("message");  // that only gave up what was being heard
      // The buttons go down a long question, and come to its answers before the bar.
      for (int i = 0; i < (panel->round ? 1 : 2); i++) press(PK_KEY_PLUS, 60, m += 200), SHOW("question-keys");
      SHOW("question-keys-end"), press(PK_KEY_BOOT, 60, m += 100), pk_ui_tick(m += 100);
      EXPECT(answers_ == 4 && picked_ == 1, "the buttons answered %x, %d times", (unsigned)picked_, answers_);
      inbox_n = 0, sync_inbox(), pk_ui_tick(m += 100), draw(&fb, m);
      memcpy(q.id, "q5", 3), asked_ = (pk_question_t){.say = true}, pk_ui_open("home", m += 20000), pk_ui_wake(m);
      push_message(q), SHOW("question-only-words");
      cloud.hears = false, SHOW("question-no-way");
      inbox_n = 0, sync_inbox(), pk_ui_tick(m += 100), draw(&fb, m);
      ON("home");
#undef AT
#undef MID
#undef ROW1
#undef BAR
#undef SHOW
    }
    cloud = (pk_cloud_t){.state = PK_CLOUD_UNPAIRED, .code = "820629", .code_left_min = 9, .host = "pockon.cubo.company", .messages_rev = cloud.messages_rev};
  }

  // Saving power (docs/power.md), with the default 30 s screen time, on the battery.
  pk_ui_open("screen-time", 0), draw(&fb, 0), save(&fb, dir, "screen-time");
  pk_ui_open("auto-off", 0), draw(&fb, 0), save(&fb, dir, "auto-off");
  // Holding - or +: it repeats and speeds up, and the end of the hold is not one more tap.
  {
    static const int HOLD_MS[] = {400, 1100, 2450};
    static const int MINUTES[] = {6, 10, 60};  // from 5: a tap; by ones; then fives and tens, always on round numbers
    uint32_t h = 20000;
    for (int i = 0; i < 3; i++, h += 10000) {
      pk_ui_open("timer", h), draw(&fb, h);
      for (uint32_t at = 0; at <= (uint32_t)HOLD_MS[i]; at += 15) {
        pk_ui_touch(true, panel->round ? 396 : 198, panel->round ? 232 : 197, h + at);
        if (pk_ui_tick(h + at)) draw(&fb, h + at);
      }
      pk_ui_touch(false, 0, 0, h + HOLD_MS[i] + 15);
      EXPECT(pk_ui_timer_minutes() == MINUTES[i], "held %d ms: %d minutes, not %d", HOLD_MS[i], pk_ui_timer_minutes(),
             MINUTES[i]);
      // Back down to 5, held long enough to reach the end, then up by taps.
      for (uint32_t at = 0; at <= 6000; at += 15) {
        pk_ui_touch(true, panel->round ? 70 : 42, panel->round ? 232 : 197, h + 4000 + at);
        if (pk_ui_tick(h + 4000 + at)) draw(&fb, h + 4000 + at);
      }
      pk_ui_touch(false, 0, 0, h + 10015);
      EXPECT(pk_ui_timer_minutes() == 1, "held -: stops at 1 minute, not %d", pk_ui_timer_minutes());
      h += 5000;
      for (int k = 0; k < 4; k++) {
        draw(&fb, h + 6000 + k * 200);
        pk_ui_touch(true, panel->round ? 396 : 198, panel->round ? 232 : 197, h + 6000 + k * 200);
        pk_ui_touch(false, 0, 0, h + 6050 + k * 200);
      }
      EXPECT(pk_ui_timer_minutes() == 5, "taps still go one by one: %d", pk_ui_timer_minutes());
    }
  }
  // The edge gestures, on every kind of screen, and the quick access.
  {
    uint32_t g = 900000;
    pk_ui_open("home", g), draw(&fb, g);
    drag(120, 4, 100, g), pk_ui_tick(g + 900), draw(&fb, g + 900), save(&fb, dir, "quick-open");
    ON("quick");
    drag(120, 4, 100, g += 1000);  // again: it is already there
    drag(120, 236, 150, g += 1000);
    ON("home");  // closed, back to where it was opened
    drag(120, 236, 150, g += 1000);
    ON("apps");
    pk_ui_open("settings", g += 1000), draw(&fb, g), drag(120, 200, 90, g), draw(&fb, g);
    pk_ui_tick(g + 400), draw(&fb, g + 400);
    static uint16_t kept[466 * 466];
    memcpy(kept, fb.px, (size_t)fb.w * fb.h * 2);
    drag(120, 4, 100, g + 500), drag(120, 236, 150, g + 1000), pk_ui_tick(g + 1500), draw(&fb, g + 1500);
    EXPECT(!memcmp(kept, fb.px, (size_t)fb.w * fb.h * 2), "the list lost its place under the quick access");
    g += 1000;
    ON("settings");  // a scroll that starts away from the edge stays a scroll
    drag(120, 4, 100, g += 1000);
    ON("quick");
    pk_ui_button(PK_BTN_BACK, g += 1000);
    ON("settings");
    drag(120, 236, 150, g += 1000);
    ON("apps");
    pk_ui_open("timer", g += 1000), draw(&fb, g), drag(120, 70, 160, g);
    ON("timer");  // down, but not from the edge
    drag(120, 4, 23, g += 1000);
    ON("timer");  // too short
    // The pomodoro can be ended at any point: skipping on and on was the only button there.
    {
      static uint16_t idle[466 * 466];
      size_t bytes = sizeof *idle * (size_t)fb.w * fb.h;
      pk_ui_open("pomodoro", g += 4000), pk_ui_tick(g), draw(&fb, g), tap(LEFT_BTN, g += 100);  // one left running
      pk_ui_tick(g += 4000), draw(&fb, g), memcpy(idle, fb.px, bytes);
      tap(OK_BTN, g += 100), pk_ui_tick(g), draw(&fb, g), tap(RIGHT_BTN, g += 100), pk_ui_tick(g), draw(&fb, g);
      save(&fb, dir, "pomodoro-break");
      EXPECT(memcmp(idle, fb.px, bytes), "the pomodoro did not start");
      tap(LEFT_BTN, g += 100), pk_ui_tick(g += 4000), draw(&fb, g);
      EXPECT(!memcmp(idle, fb.px, bytes), "the pomodoro was not ended");
      pk_ui_tick(g += 60000), unlock(&fb, g += 1000), g += 4000, draw(&fb, g);
      EXPECT(!memcmp(idle, fb.px, bytes), "the pomodoro still runs after it was ended");
      ON("pomodoro");
    }
    // - and + take a finger at the glass's corner, beside where they are drawn, and one that rolls a little.
    {
      bool o = panel->round;
      int px = o ? 455 : 237, py = o ? 233 : 237, mx = o ? 10 : 2, m0;
      pk_ui_open("timer", g += 1000), pk_ui_tick(g), draw(&fb, g), m0 = pk_ui_timer_minutes();
      for (int k = 0; k < 5; k++) pk_ui_touch(true, px, py, g += 100), pk_ui_touch(false, 0, 0, g += 40);
      EXPECT(pk_ui_timer_minutes() == m0 + 5, "+ at the edge of the glass: %d of 5 taps", pk_ui_timer_minutes() - m0);
      for (int k = 0; k < 3; k++) pk_ui_touch(true, mx, py, g += 100), pk_ui_touch(false, 0, 0, g += 40);
      EXPECT(pk_ui_timer_minutes() == m0 + 2, "- at the edge of the glass");
      pk_ui_touch(true, px, py, g += 100), pk_ui_touch(true, px - panel->w / 18, py - panel->w / 28, g += 30);
      pk_ui_touch(false, 0, 0, g += 30);
      EXPECT(pk_ui_timer_minutes() == m0 + 3, "+ lost a tap whose finger rolled");
      ON("timer");
      // At 1 minute - is off, and a tap on it is not a tap on Iniciar beside it.
      for (int k = 0; k < 120; k++) pk_ui_tick(g), draw(&fb, g), pk_ui_touch(true, mx, py, g += 60), pk_ui_touch(false, 0, 0, g += 20);
      EXPECT(pk_ui_timer_minutes() == 1, "- did not stop at 1");
      pk_ui_tick(g), draw(&fb, g), pk_ui_touch(true, o ? 100 : 72, py, g += 60), pk_ui_touch(false, 0, 0, g += 20);
      pk_ui_tick(g + 3000);
      ON("timer");
    }
    // PWR: back, up to Home, and there it turns the screen off; again (or a touch) lights it, on Home.
    pk_ui_open("apps", g += 4000), pk_ui_tick(g), pk_ui_button(PK_BTN_BACK, g += 100);
    ON("home");
    pk_ui_tick(g);
    EXPECT(pk_ui_screen_state() == PK_SCREEN_ON, "PWR turned the screen off away from Home");
    pk_ui_button(PK_BTN_BACK, g += 500), pk_ui_tick(g);
    EXPECT(pk_ui_screen_state() == PK_SCREEN_OFF, "PWR on Home did not turn the screen off");
    pk_ui_tick(g += 5000);
    EXPECT(pk_ui_screen_state() == PK_SCREEN_OFF, "the screen lit by itself");
    pk_ui_button(PK_BTN_BACK, g += 500), pk_ui_tick(g);
    EXPECT(pk_ui_screen_state() == PK_SCREEN_ON, "PWR did not light the screen");
    ON("lock");
    draw(&fb, g), save(&fb, dir, "lock");
    // On the lock a tap does nothing, nor does any drag but up; up opens what was there.
    tap(MIDDLE, g += 200), drag(120, 4, 120, g += 400), drag(120, 60, 180, g += 1000);
    ON("lock");
    pk_ui_touch(true, panel->w / 6, panel->h / 2, g += 1000), pk_ui_touch(true, panel->w * 5 / 6, panel->h / 2, g + 80);
    pk_ui_touch(false, 0, 0, g += 100);
    ON("lock");
    drag(120, 200, 90, g += 1000), pk_ui_tick(g += 800);
    ON("home");
    pk_ui_open("timer", g += 1000), pk_ui_tick(g), pk_ui_tick(g += 31000);
    EXPECT(pk_ui_screen_state() == PK_SCREEN_OFF, "still lit after 31 s");
    ON("lock");
    unlock(&fb, g += 1000), g += 1000;
    ON("timer");  // back where the person was
    pk_ui_tick(g += 32000), pk_ui_button(PK_BTN_BACK, g += 100), pk_ui_tick(g), pk_ui_button(PK_BTN_BACK, g += 500), pk_ui_tick(g);
    EXPECT(pk_ui_screen_state() == PK_SCREEN_OFF, "PWR on the lock did not turn the screen off");
    pk_ui_button(PK_BTN_BACK, g += 500), pk_ui_tick(g);
    // A notice opens over it, and its OK goes back to the lock.
    push_message((pk_msg_t){.id = "lk", .title = "Aviso", .text = "Sobre o bloqueio"});
    pk_ui_tick(g += 100);
    ON("message");
    draw(&fb, g), pk_ui_button(PK_BTN_BACK, g += 500), pk_ui_tick(g += 100);
    ON("lock");
    // The three ways to show the apps, picked on their screen and saved.
    const int k = panel->w;
    #define PICK(i) (pk_ui_open("app-style", g += 1000), pk_ui_tick(g), draw(&fb, g), \
                     touch_at(120 * k / 240, (panel->round ? 78 + (i) * 45 : 71 + (i) * 66) * k / 240, g += 100), pk_ui_tick(g += 100), draw(&fb, g))
    for (int style = 1; style <= 2; style++) {
      PICK(style);
      ON("app-style");
      EXPECT(saved_apps == style, "style %d saved as %d", style, saved_apps);
      save(&fb, dir, style == 1 ? "app-style-grid" : "app-style-list");
      pk_ui_open("apps", g += 1000), pk_ui_tick(g), draw(&fb, g), save(&fb, dir, style == 1 ? "apps-grid" : "apps-list");
      static uint16_t top[466 * 466];
      size_t bytes = sizeof *top * (size_t)fb.w * fb.h;
      memcpy(top, fb.px, bytes);
      drag(120, 180, 60, g += 100), pk_ui_tick(g += 400), draw(&fb, g), save(&fb, dir, style == 1 ? "apps-grid-mid" : "apps-list-mid");
      ON("apps");  // it scrolls, and is not the way Home
      EXPECT(memcmp(top, fb.px, bytes), "the apps did not scroll");
      for (int n = 0; n < 6; n++) drag(120, 180, 50, g += 600), pk_ui_tick(g += 400), draw(&fb, g);
      save(&fb, dir, style == 1 ? "apps-grid-end" : "apps-list-end");
      drag(120, 236, 130, g += 600), pk_ui_tick(g += 900);
      ON("home");  // from the mark it is
      // By the buttons, one by one to the last, which opens; back is where it was. Past the last, Home.
      press(PK_KEY_BOOT, 60, g += 1000), draw(&fb, g += 100), pk_ui_tick(g += 20), draw(&fb, g);
      for (int n = 0; n < 8; n++) press(PK_KEY_PLUS, 60, g += 200), draw(&fb, g += 100), pk_ui_tick(g += 20), draw(&fb, g);
      save(&fb, dir, style == 1 ? "apps-grid-keys" : "apps-list-keys");
      press(PK_KEY_BOOT, 60, g += 200), draw(&fb, g += 100);
      ON("settings");
      pk_ui_button(PK_BTN_BACK, g += 200), pk_ui_tick(g), draw(&fb, g);
      ON("apps");
      press(PK_KEY_PLUS, 60, g += 200), pk_ui_tick(g += 100), draw(&fb, g);
      ON("home");
    }
    // Endless: they go on in every direction and always stop with one in the middle.
    PICK(0);
    EXPECT(saved_apps == 0, "endless saved as %d", saved_apps);
    {
      static uint16_t first[466 * 466];
      size_t size = sizeof *first * (size_t)fb.w * fb.h;
      pk_ui_open("apps", g += 1000), pk_ui_tick(g), draw(&fb, g), save(&fb, dir, "apps-endless");
      memcpy(first, fb.px, size);
      for (int n = 0; n < 12; n++) {  // far to one side: never an end
        for (int j = 0; j <= 10; j++) {
          pk_ui_touch(true, (380 - j * 28) * k / 466, (250 - j * 9) * k / 466, g + j * 20), pk_ui_tick(g + j * 20);
          if (n == 1 && j == 6) draw(&fb, g + j * 20), save(&fb, dir, "apps-moving");
        }
        pk_ui_touch(false, 0, 0, g += 210);
        EXPECT(pk_ui_tick(g += 100), "the apps stop dead");
        pk_ui_tick(g += 400), draw(&fb, g);
        static uint16_t rest[466 * 466];
        memcpy(rest, fb.px, size), pk_ui_tick(g += 200), draw(&fb, g);
        EXPECT(!memcmp(rest, fb.px, size), "the apps do not rest");
        ON("apps");
        EXPECT(n || memcmp(first, fb.px, size), "the apps did not move");
      }
      save(&fb, dir, "apps-far");
      pk_ui_touch(true, k / 2, k * 221 / 466, g += 100), pk_ui_touch(false, 0, 0, g += 60), pk_ui_tick(g);
      EXPECT(strcmp(pk_ui_screen_name(), "apps"), "the app in the middle did not open");
      pk_ui_open("apps", g += 1000), pk_ui_tick(g), draw(&fb, g), drag(120, 236, 130, g), pk_ui_tick(g += 900);
      ON("home");  // up from the mark
      // By the buttons each app comes to the middle, all of them in turn.
      const char *order[] = {"assistant", "recorder", "notices", "pomodoro", "stopwatch", "timer", "alarm", "reminders", "settings"};
      // From wherever the finger left them to the last, and out: the next time they start again from the first.
      press(PK_KEY_BOOT, 60, g += 1000), draw(&fb, g += 100), pk_ui_tick(g += 20);
      for (int n = 0; n < 10 && !strcmp(pk_ui_screen_name(), "apps"); n++) press(PK_KEY_PLUS, 60, g += 200), pk_ui_tick(g += 400), draw(&fb, g);
      ON("home");
      pk_ui_open("apps", g += 200), pk_ui_tick(g), draw(&fb, g), press(PK_KEY_PLUS, 60, g += 100), pk_ui_tick(g += 100), draw(&fb, g);
      for (int i = 0; i < 9; i++) {
        if (i == 3) save(&fb, dir, "apps-endless-keys");
        press(PK_KEY_BOOT, 60, g += 200), pk_ui_tick(g += 20), draw(&fb, g);
        ON(order[i]);
        pk_ui_button(PK_BTN_BACK, g += 200), pk_ui_tick(g), draw(&fb, g);
        ON("apps");
        press(PK_KEY_PLUS, 60, g += 200), pk_ui_tick(g += 400), draw(&fb, g);
      }
      ON("home");
    }
    PICK(panel->round ? 0 : 1);  // back to the board's own
    // Everything by the buttons, without the glass.
    pk_ui_open("home", g += 1000), pk_ui_tick(g), draw(&fb, g);
    press(PK_KEY_BOOT, 60, g += 1000);
    ON("apps");
    draw(&fb, g += 100), pk_ui_tick(g += 20), draw(&fb, g), save(&fb, dir, "keys-apps");
    if (!panel->round) {
      press(PK_KEY_PLUS, 60, g += 200), draw(&fb, g += 100), press(PK_KEY_BOOT, 60, g += 200);
      ON("recorder");  // the second one
      pk_ui_button(PK_BTN_BACK, g += 200), pk_ui_tick(g), draw(&fb, g);
      ON("apps");
      press(PK_KEY_PLUS, 700, g += 200);
      ON("settings");
      draw(&fb, g += 800), pk_ui_tick(g += 20), draw(&fb, g), save(&fb, dir, "keys-settings");
      for (int n = 0; n < 8; n++) press(PK_KEY_PLUS, 60, g += 200), draw(&fb, g += 100);
      save(&fb, dir, "keys-settings-down");
      pk_ui_open("home", g += 1000), pk_ui_tick(g), draw(&fb, g), press(PK_KEY_BOOT, 700, g += 200);
      ON("assistant");
      // On a level they are + and -, faster while held, saved once.
      g += 1000, saves = 0;
      pk_ui_open("brightness", g), pk_ui_tick(g), draw(&fb, g), press(PK_KEY_BOOT, 60, g += 200);
      int less = saved_bright;
      EXPECT(saves == 1, "a press on the brightness saved %d times", saves);
      press(PK_KEY_PLUS, 60, g += 200);
      EXPECT(saves == 2 && saved_bright == less + 10, "plus: %d%% after %d%%", saved_bright, less);
      press(PK_KEY_BOOT, 1500, g += 200);
      EXPECT(saves == 3 && saved_bright < less, "held: %d%%, %d saves", saved_bright, saves);
      ON("brightness");
      press(PK_KEY_PLUS, 3000, g += 2000);
      EXPECT(saved_bright == 100, "held up: %d%%", saved_bright);
      for (int n = 0; n < 3; n++) press(PK_KEY_BOOT, 60, g += 3100);  // 70 again, for the tests below
      // An approval is answered only on the button in focus, never by a press that came before it was seen.
      push_message((pk_msg_t){.id = "ka", .title = "Pode?", .text = "Rodar", .ask = true});
      pk_ui_open("home", g += 4000), pk_ui_tick(g), draw(&fb, g);
      ON("message");
      done_id[0] = 0;
      press(PK_KEY_BOOT, 60, g += 200), draw(&fb, g += 100);
      EXPECT(!done_id[0], "a blind press answered %d", done_choice);
      press(PK_KEY_PLUS, 700, g += 200);
      ON("message");  // a hold does not leave it either
      draw(&fb, g += 800), pk_ui_tick(g += 20), draw(&fb, g), save(&fb, dir, "keys-ask");
      press(PK_KEY_BOOT, 60, g += 200);
      EXPECT(!strcmp(done_id, "ka"), "BOOT did not answer the approval");
      pk_ui_tick(g += 100);
      // A press with nothing in focus only shows the focus: it never starts an update the person did not choose.
      cloud = (pk_cloud_t){.state = PK_CLOUD_PAIRED, .update = PK_UPDATE_AVAILABLE, .update_version = "9.9.9", .update_size = 1500000};
      int started = updates;
      pk_ui_open("update", g += 1000), pk_ui_tick(g), draw(&fb, g), press(PK_KEY_BOOT, 60, g += 200);
      EXPECT(updates == started, "a blind press started an update");
      draw(&fb, g += 100), pk_ui_tick(g += 20), draw(&fb, g), press(PK_KEY_BOOT, 60, g += 200);
      EXPECT(updates == started + 1, "BOOT on the button in focus did not start it");
      cloud = (pk_cloud_t){0};
      // With the screen off a press lights it, the next one unlocks, and neither does anything more.
      pk_ui_open("home", g += 1000), pk_ui_tick(g), pk_ui_tick(g += 31000);
      press(PK_KEY_BOOT, 60, g += 100);
      ON("lock");
      press(PK_KEY_BOOT, 60, g += 300);
      ON("home");
    }
    // Halfway, both screens are on the glass; the finger going back gives up; the end is the screen itself.
    static const struct { const char *name, *from, *to; int x0, y0, x1, y1; } SLIDES[] = {
        {"slide-quick", "home", "quick", 120, 100, 120, 220}, {"slide-close", "quick", "home", 120, 220, 120, 110},
        {"slide-apps", "home", "apps", 120, 200, 120, 80},   {"slide-next", "home", "apps", 200, 120, 90, 120},
        {"slide-prev", "apps", "home", 4, 120, 150, 120},   {"slide-back", "settings", "home", 60, 120, 170, 120},
        {"slide-over", "settings", "quick", 120, 5, 120, 130}};
    static uint16_t want[466 * 466];
    size_t bytes = (size_t)fb.w * fb.h * sizeof *want;
    for (size_t i = 0; i < sizeof SLIDES / sizeof SLIDES[0]; i++)
      for (int give_up = 1; give_up >= 0; give_up--) {
        const char *end = give_up ? SLIDES[i].from : SLIDES[i].to;
        g += 5000;
        pk_ui_open(SLIDES[i].from, g), pk_ui_tick(g), draw(&fb, g);
        int k = panel->w, x0 = SLIDES[i].x0 * k / 240, y0 = SLIDES[i].y0 * k / 240, x1 = SLIDES[i].x1 * k / 240,
            y1 = SLIDES[i].y1 * k / 240;
        for (int j = 0; j <= 10; j++) {
          pk_ui_touch(true, x0 + (x1 - x0) * j / 10, y0 + (y1 - y0) * j / 10, g + j * 20);
          EXPECT(pk_ui_tick(g + j * 20) || j < 2, "%s: the picture does not follow the finger", SLIDES[i].name);
        }
        draw(&fb, g + 200);
        if (!give_up) save(&fb, dir, SLIDES[i].name);
        EXPECT(!strcmp(pk_ui_screen_name(), SLIDES[i].from), "%s: changed before letting go", SLIDES[i].name);
        if (give_up) pk_ui_touch(true, x0 + (x1 - x0) / 3, y0 + (y1 - y0) / 3, g + 220), pk_ui_tick(g + 220);
        pk_ui_touch(false, 0, 0, g + 240);
        ON(end);
        pk_ui_tick(g + 300), draw(&fb, g + 300);  // finishing by itself
        memcpy(want, fb.px, bytes);
        EXPECT(pk_ui_tick(g + 600), "%s: the last picture is not drawn", SLIDES[i].name);
        draw(&fb, g + 600);
        EXPECT(memcmp(want, fb.px, bytes), "%s: jumped to the end", SLIDES[i].name);
        memcpy(want, fb.px, bytes);
        pk_ui_open(end, g + 600), draw(&fb, g + 600);
        EXPECT(!memcmp(want, fb.px, bytes), "%s: did not end on %s as it is", SLIDES[i].name, end);
      }
    // Its switches: Wi-Fi off and on, Som. The places are the design's: the first and second of the first row.
    int wx = panel->round ? 154 : 45, wy = panel->round ? 103 : 64, sx = panel->round ? 312 : 120;
    pk_ui_open("quick", g += 1000), draw(&fb, g);
    pk_ui_touch(true, wx, wy, g), pk_ui_touch(false, 0, 0, g + 50);
    EXPECT(!radio, "Wi-Fi did not turn off");
    draw(&fb, g + 100);
    int before = clicks;
    pk_ui_touch(true, sx, wy, g + 200), pk_ui_touch(false, 0, 0, g + 250);
    EXPECT(clicks == before, "Som off still clicks");
    draw(&fb, g + 6000), save(&fb, dir, "quick-off");
    pk_ui_touch(true, sx, wy, g + 6100), pk_ui_touch(false, 0, 0, g + 6150);
    EXPECT(clicks == before + 1, "Som on again does not click");
    pk_ui_touch(true, wx, wy, g + 6200), pk_ui_touch(false, 0, 0, g + 6250);
    EXPECT(radio, "Wi-Fi did not turn on");
    // Adding a network turns the radio on by itself.
    draw(&fb, g + 7000), pk_ui_touch(true, wx, wy, g + 7000), pk_ui_touch(false, 0, 0, g + 7050);
    EXPECT(!radio, "Wi-Fi did not turn off again");
    pk_ui_open("wifi-add", g + 8000);
    EXPECT(radio, "adding a network left the radio off");
    pk_ui_open("home", g + 9000);
  }
  // Recording a conversation (docs/recorder.md), from the first tap to what becomes of its sound.
  {
#define SHOT(name) pk_ui_tick(g += 100), draw(&fb, g), save(&fb, dir, name)
#define PRESS(spot) tap(spot, g += 200), pk_ui_tick(g += 100), draw(&fb, g)
    uint32_t g = 2500000;
    const pk_cloud_t was = cloud;
    const int had = battery;
    const bool plugged = usb;
    static const uint8_t LOUD[PK_TALK_LEVELS] = {3, 8, 20, 35, 60, 42, 30, 55, 80, 66, 40, 25, 50, 90, 74, 38, 60, 84, 45, 30, 52, 70, 33, 12};
    cloud = (pk_cloud_t){.state = PK_CLOUD_UNPAIRED};
    pk_ui_open("recorder", g), SHOT("rec-unlinked"), PRESS(OK_BTN);
    cloud = (pk_cloud_t){.state = PK_CLOUD_PAIRED, .linked = true, .talks = true, .hears = true};
    SHOT("rec-old"), PRESS(OK_BTN);
    EXPECT(!rec_starts, "it recorded with nobody to send to");
    cloud = (pk_cloud_t){.state = PK_CLOUD_OFFLINE, .linked = true};  // no internet since it was turned on
    pk_ui_tick(g += 100), draw(&fb, g), PRESS(OK_BTN);
    EXPECT(rec_starts == 1, "without internet it did not record");
    rec_now.state = PK_REC_IDLE, pk_ui_tick(g += 100), draw(&fb, g);
    cloud = (pk_cloud_t){.state = PK_CLOUD_PAIRED, .linked = true, .talks = true, .hears = true}, rec_starts = 0;
    cloud.records = true;
    rec_now.pending = rec_now.away = true, SHOT("rec-last-waits"), rec_now.pending = rec_now.away = false;
    SHOT("rec"), rec_refuses = TX_REC_NO_ROOM, PRESS(OK_BTN), SHOT("rec-no-room"), PRESS(OK_BTN);
    rec_refuses = TX_NONE, PRESS(OK_BTN);
    EXPECT(rec_starts == 1, "it did not start");
    rec_now.seconds = 754, memcpy(rec_now.level, LOUD, sizeof LOUD);
    SHOT("rec-live");
    rec_now.away = true, rec_now.room_min = 28, wifi = PK_WIFI_OFF, SHOT("rec-offline"), wifi = PK_WIFI_CONNECTED, SHOT("rec-away"), rec_now.away = false;
    rec_now.seconds = 6130, SHOT("rec-hours"), rec_now.seconds = 754;
    PRESS(RIGHT_BTN);
    EXPECT(rec_now.state == PK_REC_PAUSED, "it did not pause");
    SHOT("rec-paused"), PRESS(RIGHT_BTN);
    EXPECT(rec_now.state == PK_REC_LIVE, "it did not go on");
    // On other screens: the mark and the time, which come back here. No sound that the microphone would hear.
    int quiet_before = clicks + notice_sounds;
    pk_ui_open("home", g), SHOT("rec-home");
    push_message((pk_msg_t){.id = "r0", .from = "Bia", .title = "Cheguei"}), pk_ui_tick(g += 100), draw(&fb, g);
    ON("message");
    g += 600, PRESS(OK_BTN);
    EXPECT(clicks + notice_sounds == quiet_before, "a sound while it records");
    pk_ui_touch(true, panel->w / 2, panel->round ? 300 : 180, g += 200), pk_ui_touch(false, 0, 0, g += 50), pk_ui_tick(g += 50);
    ON("recorder");
    cloud.hears = cloud.talks = true, pk_ui_open("assistant", g), SHOT("rec-talk");
    // The screen may go off; the gadget itself stays awake.
    battery = 50, usb = false, pk_ui_open("recorder", g += 100), pk_ui_tick(g), pk_ui_tick(g += 40000);
    EXPECT(power.screen == PK_SCREEN_OFF && !power.doze, "off %d, dozing %d", power.screen == PK_SCREEN_OFF, power.doze);
    pk_ui_button(PK_BTN_BACK, g += 100), SHOT("rec-lock");
    // Stopping asks first.
    pk_ui_open("recorder", g += 100), pk_ui_tick(g), draw(&fb, g), PRESS(LEFT_BTN);
    ON("recorder-stop");
    SHOT("rec-stop"), PRESS(LEFT_BTN);
    EXPECT(rec_now.state == PK_REC_LIVE, "Voltar stopped it");
    ON("recorder");
    PRESS(LEFT_BTN), PRESS(RIGHT_BTN);
    EXPECT(rec_now.state == PK_REC_IDLE, "it did not stop");
    ON("recorder");
    SHOT("rec-writing"), rec_now.pending = rec_now.away = true, SHOT("rec-waiting"), rec_now.pending = rec_now.away = false;
    // The notice's button opens the minutes; they scroll, are read aloud, and on the way out the sound is asked about.
    pk_ui_open("home", g += 100);
    const pk_minutes_t MINUTES = {.id = "rec-1", .ok = true, .ask = true, .at = 1766235900, .seconds = 754, .title = "Reunião de vendas da loja nova",
        .text = "# Decisões\nLançar a loja nova na sexta, só com Pix.\nO frete grátis fica para janeiro.\n# Tarefas\nBia: revisar os preços\nRui: avisar a equipe e o fornecedor da embalagem\nMarcar a próxima reunião"};
    minutes_come(MINUTES);
    push_message((pk_msg_t){.id = "r1", .from = "Pockon", .title = "Reunião de vendas", .text = "A loja nova sai na sexta.", .minutes = true});
    SHOT("rec-notice"), PRESS(RIGHT_BTN);
    ON("recorder");
    EXPECT(!strcmp(done_id, "r1"), "the notice is still there");
    SHOT("rec-minutes"), drag(120, 130, 60, g += 100), draw(&fb, g += 400), save(&fb, dir, "rec-minutes-end");
    PRESS(OK_BTN);
    ON("assistant");
    EXPECT(!strcmp(reading, "m:rec-1"), "read %s", reading);
    pk_ui_button(PK_BTN_BACK, g += 100), pk_ui_tick(g), draw(&fb, g);
    ON("recorder");
    EXPECT(minutes_did < 0, "seen before the question");
    for (int i = 0; i <= 10; i++) pk_ui_touch(true, 60 + i * 12, 100, g += 20);  // the way back by hand asks too
    pk_ui_touch(false, 0, 0, g += 20), SHOT("rec-keep"), PRESS(LEFT_BTN);
    EXPECT(!strcmp(minutes_id, "rec-1") && minutes_did == PK_MINUTES_DROP, "did %d", minutes_did);
    SHOT("rec-dropped");
    ON("home");
    // Answered already: leaving only marks them seen.
    minutes_come(MINUTES), minutes_now.ask = false, minutes_did = -1;
    pk_ui_open("recorder", g += 5000), pk_ui_tick(g), draw(&fb, g), pk_ui_button(PK_BTN_BACK, g += 100);
    EXPECT(minutes_did == PK_MINUTES_SEEN, "leaving did %d", minutes_did);
    // No minutes: why, and once more.
    minutes_come((pk_minutes_t){.id = "rec-2", .text = "A conta de voz está sem crédito. Coloque crédito nela, ou escolha outra em IA, no painel."});
    pk_ui_open("recorder", g += 100), SHOT("rec-failed"), PRESS(OK_BTN);
    EXPECT(minutes_did == PK_MINUTES_AGAIN, "again did %d", minutes_did);
    SHOT("rec-again");
    // It ended by itself, on any screen, dark or not: it says so.
    pk_ui_open("home", g += 100), rec_now.ended++, rec_now.why = TX_REC_FULL, pk_ui_tick(g += 60000), pk_ui_tick(g += 100);
    ON("recorder");
    EXPECT(power.screen == PK_SCREEN_ON, "it ended in the dark");
    SHOT("rec-full"), PRESS(OK_BTN), SHOT("rec-over");
    // Asked to install a new version meanwhile: after the recording.
    int before_updates = updates;
    rec_now.state = PK_REC_LIVE, cloud.update = PK_UPDATE_AVAILABLE, snprintf(cloud.update_version, sizeof cloud.update_version, "9.9.9"), cloud.update_size = 1500000;
    pk_ui_open("update", g += 100), pk_ui_tick(g), draw(&fb, g), PRESS(OK_BTN);
    EXPECT(updates == before_updates, "an update started while it records");
    rec_now = (pk_rec_t){.ended = rec_now.ended}, cloud = was, battery = had, usb = plugged;
    pk_ui_open("home", g += 100), pk_ui_tick(g);
  }

  // Talking to the Assistant: every state, then a finger, BOOT and what ends it.
  {
    uint32_t g = 3000000;
    const pk_cloud_t was = cloud;
    int mx = panel->w / 2, my = panel->h / 2;
#define SHOW(name) pk_ui_tick(g += 100), draw(&fb, g), save(&fb, dir, name)
    static const struct { const char *name; pk_cloud_state_t state; } CANNOT[] = {
        {"talk-offline", PK_CLOUD_OFFLINE}, {"talk-linking", PK_CLOUD_CONNECTING}, {"talk-unlinked", PK_CLOUD_UNPAIRED},
        {"talk-failed-link", PK_CLOUD_FAILED}, {"talk-setup", PK_CLOUD_PAIRED}};
    pk_ui_open("assistant", g);
    talked[0] = 0, memset(talked, 0, sizeof talked);
    for (size_t i = 0; i < sizeof CANNOT / sizeof CANNOT[0]; i++) {
      cloud = (pk_cloud_t){.state = CANNOT[i].state};
      if (cloud.state == PK_CLOUD_FAILED) pk_note(&cloud.why, TX_CLOUD_SILENT, "pockon.cubo.company");
      SHOW(CANNOT[i].name);
      pk_ui_touch(true, mx, my, g += 100), pk_ui_tick(g += 600), pk_ui_touch(false, 0, 0, g += 50);
      EXPECT(!talked[0], "%s: it listened", CANNOT[i].name);
    }
    cloud = (pk_cloud_t){.state = PK_CLOUD_PAIRED, .owner = "Luiz", .talks = true};
    SHOW("talk");
    pk_ui_touch(true, mx, my, g += 100), pk_ui_tick(g += 100), pk_ui_touch(false, 0, 0, g += 50);
    EXPECT(!talked[0], "a tap listened");
    pk_ui_touch(true, mx, my, g += 100), pk_ui_tick(g += 300);
    EXPECT(!strcmp(talked, "b"), "a held finger did not listen: %s", talked);
    static const uint8_t LOUD[PK_TALK_LEVELS] = {3, 8, 20, 35, 60, 42, 30, 55, 80, 66, 40, 25, 50, 90, 74, 38, 60, 84, 45, 30, 52, 70, 33, 12};
    memcpy(said.level, LOUD, sizeof LOUD);
    SHOW("talk-listening");
    said.left_s = 9;
    SHOW("talk-listening-last");
    said.left_s = 40;
    pk_ui_touch(true, mx + panel->w / 3, my, g += 100);
    SHOW("talk-cancel");
    ON("assistant");  // the finger that speaks slides nothing
    pk_ui_touch(true, mx + 5, my, g += 100), pk_ui_touch(false, 0, 0, g += 50);
    EXPECT(!strcmp(talked, "bs"), "back in place, letting go did not send: %s", talked);
    SHOW("talk-sending");
    snprintf(said.heard, sizeof said.heard, "%s", saved_lang == PK_LANG_EN ? "What time is the meeting tomorrow?" : "Que horas é a reunião de amanhã?");
    said.state = PK_TALK_THINKING, said.rev++;
    SHOW("talk-thinking");
    snprintf(said.step, sizeof said.step, "%s", saved_lang == PK_LANG_EN ? "Looking for the domains" : "Buscando os domínios"), snprintf(said.where, sizeof said.where, "Cloudflare"), said.rev++;
    pk_ui_tick(g += 12000), SHOW("talk-step");
    said.step[0] = said.where[0] = 0, said.rev++, pk_ui_tick(g);
    {  // a question of a whole minute is cut with "…": what is under it stays as it was
      const pk_talk_t kept = said;
      static uint16_t was[466 * 466];
      draw(&fb, g), memcpy(was, fb.px, (size_t)panel->w * panel->h * sizeof *was);
      while (strlen(said.heard) + 40 < sizeof said.heard) strcat(said.heard, " e depois me lembra de ligar pra ela");
      said.rev++;
      pk_ui_tick(g), draw(&fb, g), save(&fb, dir, "talk-thinking-long");
      for (int i = pk_px(panel, panel->round ? 176 : 124) * panel->w; i < panel->w * panel->h; i++)
        if (fb.px[i] != was[i]) { EXPECT(false, "a long question runs over what is under it, at line %d", i / panel->w); break; }
      uint32_t rev = said.rev + 1;
      said = kept, said.rev = rev;
      pk_ui_tick(g), draw(&fb, g);
    }
    // A notice waits for the end of the talk, and the screen stays lit.
    push_message((pk_msg_t){.id = "talk-n", .title = "Testes", .text = "Passaram"});
    snprintf(said.reply, sizeof said.reply, "%s", "A reunião com a equipe é amanhã às dez da manhã. Quer que eu avise quinze minutos antes, "
             "para você chegar com calma? Também vi que a sala mudou: agora é a do segundo andar, ao lado da copa.");
    said.state = PK_TALK_REPLY, said.voice = true, said.said = 40, said.at = (int)(strstr(said.reply, "Quer") - said.reply), said.rev++;
    pk_ui_tick(g += 40000);
    EXPECT(pk_ui_screen_state() == PK_SCREEN_ON, "the screen went off in a talk");
    ON("assistant");
    for (int i = 0; i < 60; i++) pk_ui_tick(g += 16), draw(&fb, g);
    SHOW("talk-reply");
    if (panel->round) {  // a long question and full lines stay clear of the ring that shows how far the voice is
      const pk_talk_t kept = said;
      static uint16_t bare[466 * 466];
      memset(said.heard, 0, sizeof said.heard), memset(said.reply, ' ', 1), said.reply[1] = 0, said.at = 0, said.rev++;
      pk_ui_tick(g += 16), draw(&fb, g), memcpy(bare, fb.px, sizeof bare);
      for (size_t i = 0; i < 90; i++) said.heard[i] = 'l', said.reply[i] = i % 3 == 2 ? ' ' : 'm';
      for (size_t i = 90; i < 300; i++) said.reply[i] = i % 3 == 2 ? ' ' : 'm';
      said.heard[90] = said.reply[300] = 0, said.rev++;
      pk_ui_tick(g += 16), draw(&fb, g), save(&fb, dir, "talk-reply-long");
      int in = panel->w / 2 - pk_px(panel, 6) - 3 * pk_dot(panel, 3);  // the ring's inner edge
      for (int y = 0; y < panel->h; y++)
        for (int x = 0; x < panel->w; x++) {
          int dx = x - panel->w / 2, dy = y - panel->h / 2;
          EXPECT(fb.px[y * panel->w + x] == bare[y * panel->w + x] || dx * dx + dy * dy < in * in, "the answer's words touch the ring at %d,%d", x, y);
        }
      uint32_t rev = said.rev + 1;
      said = kept, said.rev = rev;
      pk_ui_tick(g += 16), draw(&fb, g);
    }
    said.voice = false, said.at = 0, said.rev++;
    snprintf(said.why, sizeof said.why, "Acabou o crédito de ElevenLabs. Confira a conta lá.");
    for (int i = 0; i < 60; i++) pk_ui_tick(g += 16), draw(&fb, g);
    drag(120, 190, 20, g += 100), g += 200;
    SHOW("talk-reply-mute");
    done_id[0] = 0, said.state = PK_TALK_DONE;
    pk_ui_tick(g += 50), pk_ui_tick(g += 50);
    ON("assistant");  // in the middle of it: only told, at the bottom
    draw(&fb, g), save(&fb, dir, "talk-notice");
    touch_at(BAND, g += 700), pk_ui_tick(g += 100);
    ON("message");
    draw(&fb, g), tap(OK_BTN, g += 100), pk_ui_tick(g += 100);
    ON("assistant");
    SHOW("talk-done");
    // Held on the answer, it listens again; the other button cancels.
    memset(talked, 0, sizeof talked);
    pk_ui_touch(true, mx, my, g += 100), pk_ui_tick(g += 550);
    pk_ui_key(PK_KEY_PLUS, true, g += 50), pk_ui_key(PK_KEY_PLUS, false, g += 50), pk_ui_touch(false, 0, 0, g += 50);
    EXPECT(!strcmp(talked, "bc"), "PLUS did not cancel: %s", talked);
    said = (pk_talk_t){.state = PK_TALK_FAILED, .rev = said.rev + 1};
    snprintf(said.why, sizeof said.why, "%s", "A chave de ElevenLabs não tem permissão para ouvir. Troque em IA, no painel.");
    SHOW("talk-failed");
    // BOOT, from anywhere: held it listens, let go it sends; leaving stops.
    memset(talked, 0, sizeof talked);
    pk_ui_open("home", g += 100), pk_ui_tick(g), draw(&fb, g);
    EXPECT(!strcmp(talked, "x"), "leaving did not stop: %s", talked);
    press(PK_KEY_BOOT, 900, g += 100), pk_ui_tick(g += 1000);
    ON("assistant");
    EXPECT(!strcmp(talked, "xbs"), "BOOT: %s", talked);
    pk_ui_button(PK_BTN_BACK, g += 100);
    EXPECT(!strcmp(talked, "xbsx"), "PWR did not stop: %s", talked);
    pk_ui_tick(g += 100);
    cloud = was, said = (pk_talk_t){.rev = said.rev + 1};
    pk_ui_tick(g += 100);
  }
  // "Meu dia": the agenda, the lists and the notes, and a network without internet.
  {
    uint32_t g = 3600000;
    const pk_cloud_t was = cloud;
    bool en = saved_lang == PK_LANG_EN;
#define ROW_AT(n) touch_at(panel->w / 2, pk_px(panel, (panel->round ? 74 + 31 : 40 + 31) + (n) * (panel->round ? 68 : 66)), g += 600)
#define SAYS(to, pt, us) snprintf(to, sizeof(to), "%s", en ? us : pt)
    inbox_n = 0, sync_inbox();
    cloud = (pk_cloud_t){.state = PK_CLOUD_UNPAIRED};
    pk_ui_open("reminders", g), SHOW("day-unlinked");
    cloud = (pk_cloud_t){.state = PK_CLOUD_PAIRED, .talks = true};
    SHOW("day-old");
    cloud.days = true, cloud.day_rev = 1;
    SHOW("day-loading");
    cloud.day = true, SAYS(cloud.day_line[0], "Nada marcado", "Nothing set"), SAYS(cloud.day_line[1], "Nenhuma ainda", "None yet"), SAYS(cloud.day_line[2], "Nenhuma ainda", "None yet");
    cloud.day_rev++;
    SHOW("day-empty");
    pk_ui_open("agenda", g += 100), SHOW("agenda-empty"), pk_ui_open("lists", g += 100), SHOW("lists-empty"), pk_ui_open("notes", g += 100), SHOW("notes-empty");
    memset(plans, 0, sizeof plans), memset(lists, 0, sizeof lists), memset(memos, 0, sizeof memos);
    plans[0] = (pk_plan_t){.id = 11, .today = true}, plans[1] = (pk_plan_t){.id = 12, .act = true, .news = true}, plans[2] = (pk_plan_t){.id = 13, .act = true, .paused = true};
    plans[3] = (pk_plan_t){.id = 14, .act = true, .news = true};
    SAYS(plans[0].name, "Tomar o remédio", "Take the medicine"), SAYS(plans[0].when, "Hoje, às 18:00", "Today, 18:00");
    SAYS(plans[1].name, "Notícias do dia", "News of the day"), SAYS(plans[1].when, "Seg a sex, às 08:00", "Mon to Fri, 08:00");
    SAYS(plans[2].name, "Preço do dólar", "Price of the dollar"), SAYS(plans[2].when, "Todo dia, às 10:00", "Every day, 10:00");
    SAYS(plans[3].name, "Passagens de avião para Lisboa em promoção", "Flights to Lisbon that are on sale now"), SAYS(plans[3].when, "Seg, qua e sex, a cada 2 h, 08:00 às 18:00", "Mon, Wed and Fri, every 2 h, 08:00 to 18:00");
    lists[0] = (pk_list_t){.id = 21, .n = 5, .items = {{.id = 1}, {.id = 2}, {.id = 3, .done = true}, {.id = 4}, {.id = 5}}}, lists[1] = (pk_list_t){.id = 22};
    SAYS(lists[0].name, "Mercado", "Shopping"), SAYS(lists[1].name, "Férias à praia", "Holiday at the beach");
    SAYS(lists[0].items[0].text, "Leite", "Milk"), SAYS(lists[0].items[1].text, "Café", "Coffee"), SAYS(lists[0].items[2].text, "Pão", "Bread");
    SAYS(lists[0].items[3].text, "Queijo minas meia cura", "A big piece of old cheese"), SAYS(lists[0].items[4].text, "Ovos", "Eggs");
    memos[0] = (pk_memo_t){.id = 31}, memos[1] = (pk_memo_t){.id = 32};
    SAYS(memos[0].text, "O portão novo abre com a tag azul. Pegar outra com o síndico.", "The new gate opens with the blue tag. Get another from the doorman."), SAYS(memos[0].when, "Hoje, às 14:02", "Today, 14:02");
    SAYS(memos[1].text, "Ideias para o aniversário: bolo de laranja, chamar o pessoal do trabalho, ver se o salão do prédio está livre no sábado, e pedir a caixa de som emprestada antes de sexta. Comprar velas.",
         "Ideas for the birthday: orange cake, ask the people from work, see whether the room downstairs is free on Saturday, and borrow the speaker before Friday. Buy candles.");
    SAYS(memos[1].when, "Ontem, às 21:40", "Yesterday, 21:40");
    cloud.day_n[0] = 4, cloud.day_n[1] = cloud.day_n[2] = 2, cloud.day_all[0] = 4, cloud.day_all[1] = 2, cloud.day_all[2] = 7;
    SAYS(cloud.day_line[0], "Próximo às 18:00", "Next, 18:00"), SAYS(cloud.day_line[1], "Mercado, Viagem", "Shopping, Holiday"), SAYS(cloud.day_line[2], "Última: hoje", "Last: today");
    cloud.day_rev++;
    pk_ui_open("reminders", g += 100), SHOW("day");
    ROW_AT(0), SHOW("agenda");
    ON("agenda");
    ROW_AT(1), SHOW("routine");
    ON("routine");
    tap(RIGHT_BTN, g += 600);
    EXPECT(dayed.n == 1 && dayed.what == PK_DAY_RUN && dayed.id == 12, "run: %d of %d", dayed.what, dayed.id);
    SHOW("routine-run");
    pk_ui_tick(g += 3000), draw(&fb, g), tap(LEFT_BTN, g += 600), SHOW("routine-paused");
    EXPECT(dayed.what == PK_DAY_PAUSE && plans[1].paused, "pause: %d", dayed.what);
    dayed.full = true, tap(LEFT_BTN, g += 600), SHOW("day-slow"), dayed.full = false;
    EXPECT(plans[1].paused, "it did what could not be told");
    pk_ui_tick(g += 3000), draw(&fb, g), tap(LEFT_BTN, g += 600), pk_ui_tick(g += 100), draw(&fb, g);
    EXPECT(dayed.what == PK_DAY_RESUME && !plans[1].paused, "resume: %d", dayed.what);
    pk_ui_button(PK_BTN_BACK, g += 100), pk_ui_tick(g += 100), draw(&fb, g), ROW_AT(0), SHOW("routine-reminder");
    tap(LEFT_BTN, g += 600), SHOW("reminder-gone");
    EXPECT(dayed.what == PK_DAY_CANCEL && dayed.id == 11, "cancel: %d of %d", dayed.what, dayed.id);
    ON("agenda");
    plans[0] = plans[2], cloud.day_rev++;  // the long one
    pk_ui_tick(g += 3000), draw(&fb, g), ROW_AT(0), SHOW("routine-long");
    cloud.day_n[0] = 0, cloud.day_rev++, pk_ui_tick(g += 100);  // erased somewhere else, under the person's eyes
    ON("agenda");
    pk_ui_open("lists", g += 100), SHOW("lists");
    ROW_AT(0), SHOW("list");
    ON("list");
    ROW_AT(1), SHOW("list-ticked");
    EXPECT(dayed.what == PK_DAY_TICK && dayed.id == 2 && lists[0].items[1].done, "tick: %d of %d", dayed.what, dayed.id);
    ROW_AT(1), pk_ui_tick(g += 100), draw(&fb, g);
    EXPECT(dayed.what == PK_DAY_UNTICK && !lists[0].items[1].done, "untick: %d", dayed.what);
    drag(120, 180, 60, g += 600), g += 400;
    SHOW("list-end");
    ON("list");
    pk_ui_button(PK_BTN_BACK, g += 100), pk_ui_tick(g += 100), draw(&fb, g), ROW_AT(1), SHOW("list-empty");
    ON("list");
    pk_ui_open("notes", g += 100), SHOW("notes");
    ROW_AT(1), SHOW("note-long"), drag(120, 130, 60, g += 100), pk_ui_tick(g += 400), draw(&fb, g), save(&fb, dir, "note-long-end");
    pk_ui_button(PK_BTN_BACK, g += 100), pk_ui_tick(g += 100), draw(&fb, g), ROW_AT(0), SHOW("note");
    tap(RIGHT_BTN, g += 600), pk_ui_tick(g += 100), draw(&fb, g);
    EXPECT(read_memo == 31, "read note %d", read_memo);
    ON("assistant");
    said.state = PK_TALK_IDLE, said.rev++, pk_ui_button(PK_BTN_BACK, g += 100), pk_ui_tick(g += 100), draw(&fb, g);
    ON("note");
    tap(LEFT_BTN, g += 600), pk_ui_tick(g += 100), draw(&fb, g);
    EXPECT(dayed.what == PK_DAY_ERASE && dayed.id == 31, "erase: %d of %d", dayed.what, dayed.id);
    ON("notes");
    // What came from the internet says from where, and can be watched.
    pk_ui_open("home", g += 4000), pk_ui_tick(g += 31000);
    pk_msg_t found = {.id = "a1", .from = "Pockon", .whole = true, .watch = true, .web = "valemoney.com.br"};
    SAYS(found.title, "Dólar a R$ 5,65", "Dollar at R$ 5.65"), SAYS(found.text, "Subiu 0,09% hoje. No ano, alta de 3,15%.", "Up 0.09% today. This year it went up 3.15%.");
    push_message(found), SHOW("answer");
    tap(LEFT_BTN, g += 600), SHOW("answer-watched");
    EXPECT(dayed.what == PK_DAY_WATCH && !strcmp(dayed.msg, "a1") && !strcmp(done_id, "a1"), "watch: %d %s", dayed.what, dayed.msg);
    found.watch = false, snprintf(found.id, sizeof found.id, "a2");
    SAYS(found.text, "O dólar comercial fechou em alta de 0,09% nesta segunda, cotado a R$ 5,65 na venda, depois de oscilar entre R$ 5,61 e R$ 5,68 ao longo do dia, com o mercado de olho nos juros.",
         "The dollar closed 0.09% higher this Monday, at R$ 5.65, after moving between R$ 5.61 and R$ 5.68 during the day, with the market watching the interest rates.");
    pk_ui_tick(g += 3000), push_message(found), SHOW("answer-long");
    tap(LEFT_BTN, g += 600), pk_ui_tick(g += 100), draw(&fb, g);
    EXPECT(!strcmp(done_id, "a2") && dayed.what == PK_DAY_WATCH && !strcmp(dayed.msg, "a1"), "OK on an answer of a routine");
    // The network has no internet.
    for (int what = PK_DO_TIMER; what <= PK_DO_POMODORO; what++) wanted = (pk_order_t){.id = "o", .what = (pk_do_t)what, .act = PK_ACT_STOP}, pk_ui_tick(g += 100);
    // Nor a dashboard: the card on Home opens its screen, and back is for later.
    cloud.state = PK_CLOUD_NONE;
    pk_ui_open("home", g += 3000), SHOW("home-no-dashboard");
    pk_ui_touch(true, panel->w / 2, panel->round ? 285 : 181, g += 100), pk_ui_touch(false, 0, 0, g += 50), pk_ui_tick(g += 50);
    ON("cloud");
    pk_ui_button(PK_BTN_BACK, g += 500), pk_ui_tick(g += 50);
    ON("home");
    cloud.state = PK_CLOUD_FAILED, cloud.no_internet = true;
    pk_ui_open("home", g += 3000), SHOW("no-internet-home");
    pk_ui_touch(true, panel->w / 2, panel->round ? 285 : 181, g += 100), pk_ui_touch(false, 0, 0, g += 50), SHOW("no-internet");
    ON("no-internet");
    int before = retries;
    tap(LEFT_BTN, g += 600), SHOW("no-internet-trying");
    EXPECT(retries == before + 1, "it did not try again");
    tap(LEFT_BTN, g += 600), pk_ui_tick(g += 100);
    EXPECT(retries == before + 1, "it tried twice");
    pk_ui_tick(g += 9000), draw(&fb, g), tap(RIGHT_BTN, g += 600), SHOW("no-internet-wifi");
    ON("wifi");
    pk_ui_open("assistant", g += 100), SHOW("no-internet-assistant");
    pk_ui_open("reminders", g += 100), cloud.day = false, SHOW("no-internet-day");
    pk_ui_open("home", g += 100), pk_ui_tick(g += 100), draw(&fb, g);
    pk_ui_touch(true, panel->w / 2, panel->round ? 285 : 181, g += 100), pk_ui_touch(false, 0, 0, g += 50), pk_ui_tick(g += 100), draw(&fb, g);
    cloud.state = PK_CLOUD_PAIRED, cloud.no_internet = false, SHOW("no-internet-back");
    ON("home");
    cloud = was, pk_ui_open("home", g += 4000), pk_ui_tick(g);
  }

  // The brain on the gadget: its works, a silent notice, a result to hear, and what it asks for.
  {
    uint32_t g = 4000000;
    const pk_cloud_t was = cloud;
    bool en = saved_lang == PK_LANG_EN;
    cloud = (pk_cloud_t){.state = PK_CLOUD_PAIRED, .talks = true, .works = 1, .works_rev = 1};
    jobs[0] = (pk_work_t){.id = 7}, jobs[1] = (pk_work_t){.id = 8, .title = "Resumo das notícias de tecnologia desta semana"};
    snprintf(jobs[0].title, sizeof jobs[0].title, "%s", en ? "Compare flights" : "Comparar voos");
    snprintf(jobs[0].doing, sizeof jobs[0].doing, "%s", en ? "Recife to Lisbon in March" : "Recife a Lisboa em março");
#define ASK(...) wanted = (pk_order_t){.id = "o", __VA_ARGS__}, went = (pk_order_done_t){0}, pk_ui_tick(g += 100)
    inbox_n = 0, sync_inbox();  // what was closed at once above still waits
    // A clock that runs keeps its place on Home: off with the ones of the tests before.
    for (int what = PK_DO_TIMER; what <= PK_DO_POMODORO; what++) ASK(.what = (pk_do_t)what, .act = PK_ACT_STOP);
    pk_ui_open("home", g += 3000);
    SHOW("work-home");
    pk_ui_touch(true, panel->w / 2, panel->round ? 285 : 181, g += 100), pk_ui_touch(false, 0, 0, g += 50);
    ON("work");
    SHOW("work");
    pk_ui_button(PK_BTN_BACK, g += 100);
    ON("home");
    pk_ui_open("assistant", g += 100);
    SHOW("work-assistant");
    pk_ui_touch(true, panel->w / 2, panel->round ? 285 : 181, g += 100), pk_ui_touch(false, 0, 0, g += 50);
    ON("work");
    cloud.works = 2, cloud.works_rev++;
    SHOW("works");
    tap(RIGHT_BTN, g += 100);
    SHOW("works-long");  // the second: two lines, and nothing done yet
    tap(RIGHT_BTN, g += 100), pk_ui_tick(g += 100), draw(&fb, g);
    tap(LEFT_BTN, g += 100);
    EXPECT(stopped == 7 && cloud.works == 1, "stopped %d", stopped);
    SHOW("work-stopped");
    draw(&fb, g += 3000), tap(OK_BTN, g += 100), pk_ui_tick(g += 100);
    ON("assistant");  // none left: the screen goes with it
    // A silent notice waits in the dark, without a sound.
    pk_ui_open("home", g += 100), pk_ui_tick(g), pk_ui_tick(g += 31000);
    EXPECT(pk_ui_screen_state() == PK_SCREEN_OFF, "still lit");
    int heard_before = notice_sounds;
    push_message((pk_msg_t){.id = "q1", .from = "Pockon", .quiet = true, .title = "Resumo do dia", .text = "Dentista às 15h."});
    pk_ui_tick(g += 100), pk_ui_tick(g += 9000);
    EXPECT(pk_ui_screen_state() == PK_SCREEN_OFF && notice_sounds == heard_before, "a silent notice lit the screen or made a sound");
    pk_ui_button(PK_BTN_BACK, g += 100), pk_ui_tick(g += 100), draw(&fb, g);
    ON("message");
    tap(OK_BTN, g += 100);
    EXPECT(!strcmp(done_id, "q1"), "the silent notice was not seen");
    // A result, whole by voice; the volume at zero reads it only in writing.
    push_message((pk_msg_t){.id = "w1", .from = "Pockon", .whole = true, .title = "Comparar voos",
                            .text = "O melhor é o de terça, direto, por R$ 3.120."});
    SHOW("work-result");
    EXPECT(notice_sounds == heard_before + 1, "a result arrives with a sound");
    memset(talked, 0, sizeof talked);
    tap(RIGHT_BTN, g += 100);
    ON("assistant");
    EXPECT(!strcmp(reading, "w1") && !strcmp(done_id, "w1") && strchr(talked, 'r'), "it reads '%s' after '%s': %s", reading, done_id, talked);
    SHOW("work-reading");
    // What the brain asks for in a talk: done, shown, and told back.
    ASK(.what = PK_DO_VOLUME, .value = 30);
    EXPECT(went.ok && went.now == 30, "volume %d", went.now);
    SHOW("order-volume");
    ASK(.what = PK_DO_VOLUME, .by = true, .value = -50);
    EXPECT(went.ok && went.now == 0, "volume %d", went.now);
    ASK(.what = PK_DO_VOLUME, .value = 60);
    ASK(.what = PK_DO_BRIGHTNESS, .by = true, .value = -100);
    EXPECT(went.ok && went.now == 10, "brightness %d", went.now);
    ASK(.what = PK_DO_BRIGHTNESS, .value = 70);
    ASK(.what = PK_DO_TIMER, .act = PK_ACT_PAUSE);
    EXPECT(!went.ok && went.clock == PK_CLOCK_IDLE, "paused a timer that is not running");
    int minutes = pk_ui_timer_minutes();
    ASK(.what = PK_DO_TIMER, .act = PK_ACT_START, .value = 90);
    EXPECT(went.ok && went.now == 90 && went.clock == PK_CLOCK_RUNNING, "timer %d", went.now);
    SHOW("order-timer");
    ASK(.what = PK_DO_TIMER, .act = PK_ACT_PAUSE);
    EXPECT(went.ok && went.clock == PK_CLOCK_PAUSED, "timer not paused");
    ASK(.what = PK_DO_TIMER, .act = PK_ACT_RESUME);
    ASK(.what = PK_DO_TIMER, .act = PK_ACT_STOP);
    EXPECT(went.ok && went.clock == PK_CLOCK_IDLE && pk_ui_timer_minutes() == minutes, "the timer lost its minutes");
    ASK(.what = PK_DO_POMODORO, .act = PK_ACT_START);
    EXPECT(went.ok && went.now == 1500, "pomodoro %d", went.now);
    ASK(.what = PK_DO_POMODORO, .act = PK_ACT_STOP);
    ASK(.what = PK_DO_STOPWATCH, .act = PK_ACT_START);
    ASK(.what = PK_DO_STOPWATCH, .act = PK_ACT_LOOK);
    EXPECT(went.ok && went.clock == PK_CLOCK_RUNNING, "stopwatch");
    ASK(.what = PK_DO_STOPWATCH, .act = PK_ACT_STOP);
    EXPECT(went.ok && went.clock == PK_CLOCK_IDLE, "the stopwatch did not stop");
    ASK(.what = PK_DO_STOPWATCH, .act = PK_ACT_START);  // it runs in the tests below
    ASK(.what = PK_DO_UNKNOWN);
    EXPECT(!went.ok, "did something it does not know");
    ASK(.what = PK_DO_OPEN, .app = "nothing");
    EXPECT(!went.ok, "opened an app that is not here");
    // The app waits for the answer to end; a finger on the screen means that the person went on by themselves.
    ASK(.what = PK_DO_OPEN, .app = "timer");
    EXPECT(went.ok, "the timer did not open");
    pk_ui_tick(g += 5000);
    ON("assistant");
    said.state = PK_TALK_DONE, said.rev++;
    pk_ui_tick(g += 100), pk_ui_tick(g += 1000);
    ON("assistant");
    pk_ui_tick(g += 600);
    ON("timer");
    pk_ui_open("assistant", g += 100), said.state = PK_TALK_DONE;
    ASK(.what = PK_DO_OPEN, .app = "timer");
    pk_ui_touch(true, 120, 120, g += 100), pk_ui_tick(g += 50), pk_ui_touch(false, 0, 0, g += 50), pk_ui_tick(g += 3000);
    ON("assistant");
    pk_ui_open("home", g += 100);
    cloud = was, said = (pk_talk_t){.rev = said.rev + 1};
    pk_ui_tick(g += 100);
  }
  // The Assistant at work: its steps, the answer in the same screen, what was said before, and a screen that stays lit.
  {
    uint32_t g = 5000000;
    const pk_cloud_t was = cloud;
    bool en = saved_lang == PK_LANG_EN;
    cloud = (pk_cloud_t){.state = PK_CLOUD_PAIRED, .talks = true, .works = 1, .works_rev = 50};
    inbox_n = 0, sync_inbox();
    for (int what = PK_DO_TIMER; what <= PK_DO_POMODORO; what++) wanted = (pk_order_t){.id = "o", .what = (pk_do_t)what, .act = PK_ACT_STOP}, pk_ui_tick(g += 100);
    jobs[0] = (pk_work_t){.id = 9};
    SAYS(jobs[0].title, "Relatório dos domínios", "Report on the domains"), SAYS(jobs[0].doing, "Montando a planilha", "Making the sheet");
    SAYS(jobs[0].steps[0], "Buscando os domínios", "Looking for the domains"), SAYS(jobs[0].steps[1], "Vendo as datas", "Going through the dates");
    pk_ui_open("assistant", g += 3000), SHOW("assistant-works");
    // It stays lit while the work goes on, and only then; a hand turns it off all the same.
    for (int i = 0; i < 200; i++) pk_ui_tick(g += 1000);
    EXPECT(pk_ui_screen_state() == PK_SCREEN_ON, "it went dark while the Assistant worked");
    pk_ui_button(PK_BTN_BACK, g += 100), pk_ui_tick(g += 100), pk_ui_button(PK_BTN_BACK, g += 100), pk_ui_tick(g += 100);
    EXPECT(pk_ui_screen_state() == PK_SCREEN_OFF, "a button does not turn it off");
    pk_ui_open("assistant", g += 100), pk_ui_wake(g), pk_ui_tick(g);
    for (int i = 0; i < 1900; i++) pk_ui_tick(g += 1000);
    EXPECT(pk_ui_screen_state() == PK_SCREEN_OFF, "lit for longer than half an hour with nobody there");
    pk_ui_open("assistant", g += 100), pk_ui_wake(g), pk_ui_tick(g), draw(&fb, g);
    pk_ui_touch(true, panel->w / 2, panel->round ? 285 : 181, g += 100), pk_ui_touch(false, 0, 0, g += 50), SHOW("work-steps");
    ON("work");
    // Its answer: no other screen, no sound but the voice.
    int heard_before = notice_sounds;
    memset(talked, 0, sizeof talked), reading[0] = done_id[0] = 0;
    push_message((pk_msg_t){.id = "in-place", .from = "Pockon", .whole = true, .title = "Domínios", .text = "São 14."});
    pk_ui_tick(g += 100);
    ON("assistant");
    EXPECT(!strcmp(reading, "in-place") && !strcmp(done_id, "in-place") && notice_sounds == heard_before, "the answer did not come in its place: '%s'", reading);
    // Another one waits for the first to be read, and an approval still comes over all.
    said.state = PK_TALK_DONE, said.rev++, pk_ui_tick(g += 100);
    push_message((pk_msg_t){.id = "second", .from = "Pockon", .whole = true, .title = "Outro", .text = "Pronto."});
    pk_ui_tick(g += 1000);
    EXPECT(strcmp(reading, "second"), "it took the place of one being read");
    pk_ui_tick(g += 6000);
    EXPECT(!strcmp(reading, "second"), "the second never came");
    said.state = PK_TALK_IDLE, said.rev++, cloud.works = 0, cloud.works_rev++, pk_ui_tick(g += 100);
    // Nothing goes on: it sleeps, whatever the screen.
    for (int i = 0; i < 40; i++) pk_ui_tick(g += 1000);
    EXPECT(pk_ui_screen_state() == PK_SCREEN_OFF, "lit with nothing going on");
    pk_ui_open("settings", g += 100), pk_ui_wake(g);
    for (int i = 0; i < 40; i++) pk_ui_tick(g += 1000);
    EXPECT(pk_ui_screen_state() == PK_SCREEN_OFF, "Settings keeps it lit");
    static const struct { pk_do_t what; const char *screen; int value; } CLOCKS[] = {{PK_DO_STOPWATCH, "stopwatch", 0}, {PK_DO_TIMER, "timer", 600}, {PK_DO_POMODORO, "pomodoro", 0}};
    for (int i = 0; i < 3; i++) {
      pk_ui_open(CLOCKS[i].screen, g += 100), pk_ui_wake(g), pk_ui_tick(g);
      wanted = (pk_order_t){.id = "o", .what = CLOCKS[i].what, .act = PK_ACT_START, .value = CLOCKS[i].value}, pk_ui_tick(g += 100);
      for (int n = 0; n < 120; n++) pk_ui_tick(g += 1000);
      EXPECT(pk_ui_screen_state() == PK_SCREEN_ON, "%s went dark while it ran", CLOCKS[i].screen);
      wanted = (pk_order_t){.id = "o", .what = CLOCKS[i].what, .act = PK_ACT_STOP}, pk_ui_tick(g += 100);
      for (int n = 0; n < 40; n++) pk_ui_tick(g += 1000);
      EXPECT(pk_ui_screen_state() == PK_SCREEN_OFF, "%s is lit and does not run", CLOCKS[i].screen);
    }
    // The last talks: a drag to the left, one of them, heard, and erased; without any, the drag does nothing.
    pk_ui_open("assistant", g += 100), pk_ui_wake(g), SHOW("assistant-first");
#define LEFT() for (int i = 0; i <= 10; i++) pk_ui_touch(true, panel->w - 40 - i * (panel->w - 80) / 10, panel->h / 2, g += 16), pk_ui_tick(g), draw(&fb, g); \
    pk_ui_touch(false, 0, 0, g += 16); for (int i = 0; i < 30; i++) pk_ui_tick(g += 16), draw(&fb, g)
    LEFT();
    ON("assistant");
    static const char *const ASKED[2][3] = {{"Quais são os meus domínios e quando cada um deles vence?", "Me lembra do remédio às 20h", "Como fica o tempo amanhã?"},
                                            {"Which are my domains, and when does each of them expire?", "Remind me of the pill at 8 pm", "What is the weather tomorrow?"}};
    static const char *const ANSWERED[2][3] = {{"São 14. Três vencem em janeiro: o primeiro é o da loja, no dia 9, depois o do blog, no dia 17, e o da empresa, no dia 30. Os outros onze só vencem no segundo semestre, e todos estão com a renovação automática ligada.", "Certo, eu aviso às 20h.", "Chuva à tarde, 24 graus."},
                                               {"There are 14. Three expire in January: first the one of the shop, on the 9th, then the blog's, on the 17th, and the company's, on the 30th. The other eleven only expire in the second half of the year, and all of them renew by themselves.", "Right, I will tell you at 8 pm.", "Rain in the afternoon, 24 degrees."}};
    for (int i = 0; i < PK_SAID_MAX; i++) {
      before_[i] = (pk_said_t){.id = 100 + i};
      snprintf(before_[i].asked, sizeof before_[i].asked, "%s", ASKED[en][i % 3]), snprintf(before_[i].answer, sizeof before_[i].answer, "%s", ANSWERED[en][i % 3]);
      snprintf(before_[i].when, sizeof before_[i].when, "%s", i < 2 ? "11:20" : en ? "Yesterday, 18:05" : "Ontem, 18:05");
    }
    cloud.said = PK_SAID_MAX, cloud.day = cloud.days = true, cloud.day_rev++;
    pk_ui_tick(g += 100), draw(&fb, g), SHOW("assistant-idle");
    LEFT();
    ON("talks");
    SHOW("talks");
    // The finger only draws what is already there: nothing is copied again, neither opening it nor in the list.
    copies = 0;
    pk_ui_button(PK_BTN_BACK, g += 500), pk_ui_tick(g += 500), draw(&fb, g);
    ON("assistant");
    for (int x = 200; x >= 40; x -= 8) pk_ui_touch(true, x * panel->w / 240, panel->h / 2, g += 16), pk_ui_tick(g), draw(&fb, g);
    pk_ui_touch(false, 0, 0, g += 16);
    for (int i = 0; i < 25; i++) pk_ui_tick(g += 16), draw(&fb, g);
    ON("talks");
    EXPECT(!copies, "the talks were copied %d times under the finger", copies);
    EXPECT(!pk_ui_tick(g += 16), "the list is drawn again at rest");
    drag(120, 200, 150, g += 100), pk_ui_tick(g += 400), draw(&fb, g), save(&fb, dir, "talks-down");
    drag(120, 100, 200, g += 400), pk_ui_tick(g += 400), draw(&fb, g);
    pk_ui_touch(true, panel->w / 2, panel->round ? 150 : 80, g += 500), pk_ui_touch(false, 0, 0, g += 50), SHOW("talk-one");
    ON("talk");
    tap(RIGHT_BTN, g += 600), pk_ui_tick(g += 100), draw(&fb, g);
    ON("assistant");
    int first = before_[0].id;
    EXPECT(read_turn >= 100 && read_turn <= 101, "heard talk %d", read_turn);
    said.state = PK_TALK_IDLE, said.rev++, pk_ui_button(PK_BTN_BACK, g += 100), pk_ui_tick(g += 100), draw(&fb, g);
    ON("talk");
    tap(LEFT_BTN, g += 600), pk_ui_tick(g += 100), draw(&fb, g);
    EXPECT(dayed.what == PK_DAY_FORGET && dayed.id == read_turn && before_[0].id != first, "erase: %d of %d", dayed.what, dayed.id);
    ON("talks");
    cloud.said = 0, cloud.day_rev++, pk_ui_tick(g += 100);
    ON("assistant");
    cloud = was, said = (pk_talk_t){.rev = said.rev + 1};
    inbox_n = 0, sync_inbox(), pk_ui_open("home", g += 100), pk_ui_wake(g), pk_ui_tick(g);
    wanted = (pk_order_t){.id = "o", .what = PK_DO_STOPWATCH, .act = PK_ACT_START}, pk_ui_tick(g += 100);  // it runs in the tests below
  }
  // A hold is saved once at its end, also when a button takes the screen away in the middle of it.
  for (int button = 0; button < 2; button++) {
    uint32_t h = 80000 + button * 5000;
    saves = 0;
    pk_ui_open("brightness", h), draw(&fb, h);
    for (uint32_t at = 0; at <= 700; at += 15) {
      pk_ui_touch(true, panel->round ? 70 : 60, panel->round ? 232 : 200, h + at);
      if (pk_ui_tick(h + at)) draw(&fb, h + at);
    }
    EXPECT(saves == 0, "saved %d times while held", saves);
    if (button) pk_ui_button(PK_BTN_HOME, h + 710);
    pk_ui_touch(false, 0, 0, h + 720);
    EXPECT(saves == 1 && saved_bright == (button ? 30 : 50), "held brightness: %d saves, %d%%", saves, saved_bright);
    EXPECT(!button || !strcmp(pk_ui_screen_name(), "home"), "the finger that was holding opened %s", pk_ui_screen_name());
  }
  pk_ui_init(&HOST, panel, 70, 60, true);
  uint32_t t = 100000;
  pk_ui_open("home", t), pk_ui_tick(t);
  EXPECT(power.screen == PK_SCREEN_ON && power.backlight == 70 && power.radio == PK_RADIO_SAVE, "lit at first");
  phase = PK_SETUP_WAITING;  // a phone on the gadget's own network: a radio that saves does not hear it
  pk_ui_open("wifi-add", t), pk_ui_tick(t);
  EXPECT(power.radio == PK_RADIO_AWAKE, "the radio saves with the gadget's network open");
  pk_ui_open("home", t), pk_ui_tick(t);
  EXPECT(power.radio == PK_RADIO_SAVE, "the radio stays awake after the setup");
  pk_ui_tick(t + 21000);
  EXPECT(power.screen == PK_SCREEN_ON, "dim too early");
  pk_ui_tick(t + 22000);
  EXPECT(power.screen == PK_SCREEN_DIM && power.backlight == 18, "dims 8 s before (backlight %d)", power.backlight);
  EXPECT(pk_ui_tick(t + 30000) == false && power.screen == PK_SCREEN_OFF && power.backlight == 0, "off at 30 s");
  EXPECT(power.doze && power.radio == PK_RADIO_DEEP, "dozes with the radio deep, reachable");
  pk_ui_button(PK_BTN_HOME, t + 31000);
  EXPECT(pk_ui_tick(t + 31000) && power.screen == PK_SCREEN_ON && !power.doze, "a press lights it and redraws");
  EXPECT(!strcmp(pk_ui_screen_name(), "lock"), "lit on %s", pk_ui_screen_name());
  pk_ui_open("settings", t + 32000), pk_ui_tick(t + 32000), pk_ui_tick(t + 63000);
  EXPECT(power.screen == PK_SCREEN_OFF, "off again");
  tap(MIDDLE, t + 64000), pk_ui_tick(t + 64100), draw(&fb, t + 64100);
  EXPECT(power.screen == PK_SCREEN_ON, "a touch lights it");
  save(&fb, dir, "power-lit-by-touch");  // the lock: the touch that lit it did nothing else
  // In a pocket: what rests on the dark screen, or slides over it, lights nothing; nor does a button's light last
  // longer because of it. A finger at rest on a lit screen does not keep it lit either.
  {
    uint32_t k = t + 64100;
    pk_ui_tick(k += 31000);
    EXPECT(power.screen == PK_SCREEN_OFF, "off before the pocket");
    for (int i = 0; i < 1200; i++) pk_ui_touch(true, (panel->w / 2), (panel->w / 2), k += 50), pk_ui_tick(k);
    EXPECT(power.screen == PK_SCREEN_OFF && power.doze, "a contact at rest lit the screen");
    pk_ui_touch(false, 0, 0, k += 50), pk_ui_tick(k);
    EXPECT(power.screen == PK_SCREEN_OFF, "a contact at rest lit the screen as it left");
    for (int i = 0; i < 6; i++) pk_ui_touch(true, (panel->w / 2) + i * panel->w / 16, (panel->w / 2), k += 50), pk_ui_tick(k);
    pk_ui_touch(false, 0, 0, k += 50), pk_ui_tick(k);
    EXPECT(power.screen == PK_SCREEN_OFF, "a slide lit the screen");
    pk_ui_touch(true, (panel->w / 2), (panel->w / 2), k += 50), pk_ui_button(PK_BTN_HOME, k), pk_ui_tick(k);
    EXPECT(power.screen == PK_SCREEN_ON, "a button did not light it");
    for (int i = 0; i < 620; i++) pk_ui_touch(true, (panel->w / 2), (panel->w / 2), k += 50), pk_ui_tick(k);
    EXPECT(power.screen == PK_SCREEN_OFF, "the contact kept a button's light on");
    pk_ui_touch(false, 0, 0, k += 50), pk_ui_tick(k += 50);
    pk_ui_open("home", k += 100), pk_ui_tick(k);
    for (int i = 0; i < 700; i++) pk_ui_touch(true, (panel->w / 2), panel->h / 2, k += 50), pk_ui_tick(k);
    EXPECT(power.screen != PK_SCREEN_OFF, "off too early under a finger");
    for (int i = 0; i < 150; i++) pk_ui_touch(true, (panel->w / 2), panel->h / 2, k += 50), pk_ui_tick(k);
    EXPECT(power.screen == PK_SCREEN_OFF, "a finger at rest kept the screen lit");
    pk_ui_touch(false, 0, 0, k += 50), pk_ui_tick(k);
    EXPECT(power.screen == PK_SCREEN_OFF, "lit as it left");
    t = k;
  }
  // Where the battery went: from the cable's leaving, one row for each 5%.
  {
    pk_drain_row_t r;
    usb = true, pk_ui_tick(t += 1000), usb = false, pk_ui_tick(t += 1000), pk_ui_tick(t += 31000);
    slept_ms = 0, pk_ui_tick(t += 1);
    EXPECT(pk_drain_get(0, &r) == 1 && r.from == 80 && !r.dark_s, "the log did not start again with the cable off");
    for (int i = 0; i < 100; i++) slept_ms += 900, pk_ui_tick(t += 1000);
    tap(MIDDLE, t), pk_ui_tick(t += 100);
    for (int i = 0; i < 10; i++) pk_ui_tick(t += 1000);
    battery = 76, pk_ui_tick(t += 1000);
    EXPECT(pk_drain_get(0, &r) == 1, "a row for less than 5%%");
    battery = 75, pk_ui_tick(t += 1000);
    EXPECT(pk_drain_get(0, &r) == 2 && r.from == 80 && r.to == 75, "%d%% to %d%%", r.from, r.to);
    EXPECT(r.dark_s == 100 && r.doze_s == 100 && r.slept_s == 90 && r.lit_s == 12, "dark %u doze %u slept %u lit %u",
           (unsigned)r.dark_s, (unsigned)r.doze_s, (unsigned)r.slept_s, (unsigned)r.lit_s);
    EXPECT(r.lit[PK_LIT_BY_TOUCH] == 1 && !r.lit[PK_LIT_BY_BUTTON] && !r.lit[PK_LIT_BY_NEWS] && !r.ignored, "lit by the wrong thing");
    usb = true, pk_ui_tick(t += 1000), pk_drain_print(), usb = false;
    pk_ui_tick(t += 1000), usb = true, pk_ui_tick(t += 40000);  // a cable that seems gone for a moment
    EXPECT(pk_drain_get(0, &r) == 2 && r.from == 80, "the cable took the log away");
    usb = false;
    battery = 80;
  }
  // News while off: "find the gadget" lights it at once, and the radio stays awake while it rings.
  pk_ui_tick(t + 100000);
  EXPECT(power.screen == PK_SCREEN_OFF, "off before the news");
  cloud = (pk_cloud_t){.state = PK_CLOUD_PAIRED, .owner = "Luiz", .find_id = "f2", .find_by = "Luiz"};
  pk_ui_tick(t + 101000);
  EXPECT(power.screen == PK_SCREEN_ON && power.radio == PK_RADIO_AWAKE && !power.doze, "find lights the screen");
  pk_ui_tick(t + 160000);
  EXPECT(power.screen == PK_SCREEN_ON, "stays lit while ringing");
  pk_ui_button(PK_BTN_BACK, t + 161000), cloud.find_id[0] = 0;
  // On a cable: the screen still turns off, the chip does not doze and nothing turns off by itself.
  usb = true, pk_ui_tick(t + 200000);
  EXPECT(power.screen == PK_SCREEN_OFF && !power.doze && power.radio == PK_RADIO_SAVE, "on a cable, no doze");
  pk_ui_open("auto-off", t + 201000), pk_ui_tick(t + 201000);
  for (int i = 0; i < 4; i++)  // Nunca -> 1 h -> 30 -> 15 -> 5 min
    draw(&fb, t + 201000 + i * 200), tap(MINUS, t + 201000 + i * 200);
  draw(&fb, t + 202000), save(&fb, dir, "auto-off-5");
  pk_ui_tick(t + 202000 + 400000);
  EXPECT(offs == 0, "turned off on a cable");
  usb = false, pk_ui_tick(t + 202000 + 401000);
  EXPECT(offs == 0, "turned off with the stopwatch running");
  uint32_t u = t + 700000;  // pause it, then a full 5 min without use
  pk_ui_open("home", u), pk_ui_tick(u);
  pk_ui_open("stopwatch", u + 100), draw(&fb, u + 100), tap(RIGHT_BTN, u + 100);
  pk_ui_tick(u + 200 + 299000);
  EXPECT(offs == 0, "turned off before 5 min");
  pk_ui_tick(u + 200 + 301000);
  EXPECT(offs == 1, "turns off by itself on the battery after 5 min");

  // A network that failed, and the screen goes off: the gadget's own network closes, or it would stay off the others.
  uint32_t f = u + 1000000;
  usb = true, phase = PK_SETUP_DONE, joined = PK_JOIN_PASSWORD;
  pk_ui_open("wifi", f), pk_ui_tick(f), pk_ui_open("wifi-add", f += 100), pk_ui_tick(f), draw(&fb, f);
  EXPECT(setup_open, "adding a network did not open the setup");
  pk_ui_tick(f += 31000);
  EXPECT(pk_ui_screen_state() == PK_SCREEN_OFF && !setup_open, "the setup stays open with the screen off");
  unlock(&fb, f += 1000);
  ON("wifi");
  phase = PK_SETUP_WAITING, joined = PK_JOIN_OK;
  // The language: changed in Settings at once, by touch or by the buttons, staying there; the other row and back.
  usb = true;  // it does not turn off by itself any more
  uint32_t l = u + 20000000;
  int was = pk_language(), row_y[2] = {panel->round ? 128 : 71, panel->round ? 211 : 137};
  pk_ui_open("language", l), pk_ui_tick(l), draw(&fb, l);
  pk_ui_touch(true, panel->w / 2, row_y[!was], l += 100), pk_ui_touch(false, 0, 0, l += 50);
  EXPECT((int)pk_language() == !was && saved_lang == !was, "the language did not change");
  EXPECT(pk_ui_tick(l += 50), "the new language is not drawn");
  ON("language");
  draw(&fb, l), press(PK_KEY_PLUS, 60, l += 200), draw(&fb, l += 100);
  if (was) press(PK_KEY_PLUS, 60, l += 200), draw(&fb, l += 100);
  save(&fb, dir, "keys-language");
  press(PK_KEY_BOOT, 60, l += 200);
  EXPECT((int)pk_language() == was && saved_lang == was, "BOOT did not pick the row in focus");
  // Out of the box: it asks before anything else, and nothing leads around it.
  for (int by_button = 0; by_button < 2; by_button++) {
    saved_lang = -1, nets = 0, cloud = (pk_cloud_t){.state = PK_CLOUD_OFFLINE};
    pk_ui_init(&HOST, panel, 70, 60, true);
    pk_ui_wake(l += 5000), pk_ui_tick(l), draw(&fb, l);
    ON("language");
    save(&fb, dir, "first-start");
    if (PK_LANGS > 4) {  // more than fit on either glass: a finger reaches the last one, and the globe picks nothing
      drag(120, 200, 60, l += 1000), pk_ui_tick(l += 1000), draw(&fb, l), save(&fb, dir, "first-start-end");
      pk_ui_touch(true, panel->w / 2, panel->round ? 45 : 18, l += 500), pk_ui_touch(false, 0, 0, l += 50);
      EXPECT(saved_lang == -1, "a tap on the globe picked %d", saved_lang);
      drag(120, 60, 200, l += 1000), pk_ui_tick(l += 1000), draw(&fb, l);
    }
    pk_ui_button(PK_BTN_HOME, l += 100), press(PK_KEY_BOOT, 700, l += 1000), press(PK_KEY_PLUS, 700, l += 1000);
    draw(&fb, l += 800), drag(120, 4, 100, l += 100), drag(120, 236, 150, l += 1000);
    for (int k = 0; k <= 10; k++) pk_ui_touch(true, panel->w * (k + 1) / 12, panel->h / 5, l + 1000 + k * 15);
    pk_ui_touch(false, 0, 0, l += 1200);
    ON("language");
    pk_ui_button(PK_BTN_BACK, l += 500), pk_ui_tick(l);
    EXPECT(pk_ui_screen_state() == PK_SCREEN_OFF, "PWR did not turn the screen off");
    pk_ui_button(PK_BTN_BACK, l += 500), pk_ui_tick(l), draw(&fb, l);
    EXPECT(pk_ui_screen_state() == PK_SCREEN_ON, "PWR did not light the screen");
    ON("language");  // no lock over it
    pk_ui_tick(l += 40000);
    EXPECT(pk_ui_screen_state() == PK_SCREEN_OFF, "the question keeps the screen lit");
    tap(MIDDLE, l += 500), pk_ui_tick(l += 100), draw(&fb, l);
    ON("language");  // the touch that lit it chose nothing
    EXPECT(saved_lang == -1, "a language was saved before a person picked it");
    if (by_button) {
      press(PK_KEY_PLUS, 60, l += 200), draw(&fb, l += 100), save(&fb, dir, "first-start-keys");
      press(PK_KEY_BOOT, 60, l += 200);
    } else {
      pk_ui_touch(true, panel->w / 2, panel->round ? 211 : 137, l += 200), pk_ui_touch(false, 0, 0, l += 50);
    }
    EXPECT(saved_lang == (by_button ? PK_LANG_PT_BR : PK_LANG_EN) && (int)pk_language() == saved_lang,
           "picked %d on the first start", saved_lang);
    ON("wifi-add");  // the first of the two steps
    phase = PK_SETUP_WAITING, draw(&fb, l), save(&fb, dir, "first-start-wifi");
    if (by_button) {
      phase = PK_SETUP_DONE, joined = PK_JOIN_OK, cloud = (pk_cloud_t){.state = PK_CLOUD_NONE};
      pk_ui_tick(l += 100), pk_ui_tick(l += 5000), draw(&fb, l), save(&fb, dir, "first-start-panel");
      ON("cloud");
    }
    pk_ui_button(PK_BTN_BACK, l += 500), pk_ui_tick(l += 50);  // for later
    ON("home");
    phase = PK_SETUP_OFF;
  }
  // From before there was a choice: a network or an account, and no language. It goes on in Portuguese, unasked.
  for (int account = 0; account < 2; account++) {
    pk_set_language(PK_LANG_EN);
    saved_lang = -1, nets = !account, cloud.known = account;
    pk_ui_init(&HOST, panel, 70, 60, true);
    ON("home");
    EXPECT(saved_lang == PK_LANG_PT_BR && pk_language() == PK_LANG_PT_BR, "a gadget in use changed language");
  }
  // Plugins: with the apps, on their own screens, turned off, removed, and one that hung.
  int lang = argc > 3 && !strcmp(argv[3], "en") ? PK_LANG_EN : PK_LANG_PT_BR;
  char icon[257] = "", row[32];
  FILE *art = fopen("plugins/dice/icon.txt", "r");
  EXPECT(art, "run it from the repository");
  while (fscanf(art, "%31s", row) == 1) strncat(icon, row, 16);
  fclose(art);
  static const char EN[] = "name\0Dice\0title\0DICE\0roll\0Roll", PT[] = "name\0Dado\0title\0DADO\0roll\0Jogar";
  const t_part_t dice[] = {{PK_PART_CODE, "", "dice", 4}, {PK_PART_TEXT, "en", EN, sizeof EN}, {PK_PART_TEXT, "pt-BR", PT, sizeof PT},
                           {PK_PART_ICON, "", icon, 256}, {PK_PART_PERMISSION, "home:replace", "", 0},
                           {PK_PART_PERMISSION, "settings:add", "", 0}};
  const t_part_t weather[] = {{PK_PART_CODE, "", "other", 5}, {PK_PART_ICON, "", icon, 256}, {PK_PART_PERMISSION, "notices:show", "", 0}};
  t_code = PLUGINS, saved_lang = lang, nets = 1, l += 100000;
  memset(area, 0xFF, sizeof area);
  t_sign(t_put(0, "dice", "?", dice, 6)), t_seal(t_put(PK_PACKAGE_STEP, "weather", "Clima", weather, 3));
#define AT(ms) (l += (ms), clock_us = l * 1000LL, pk_ui_wake(l), pk_ui_tick(l), draw(&fb, l))
  // Both ask first, one after the other; allowed, they are with the apps.
  saved_apps = 1, pk_ui_init(&HOST, panel, 70, 60, true), AT(100);
  ON("plugin-ask");
  save(&fb, dir, "plugin-ask"), tap(LEFT_BTN, l), AT(100);
  EXPECT(pk_plugins_count() == 1, "refused, and still here");
  t_sign(t_put(0, "dice", "?", dice, 6)), memset(kv, 0, sizeof kv), pk_ui_init(&HOST, panel, 70, 60, true), AT(100);
  tap(RIGHT_BTN, l);
  ON("plugin");
  AT(100);
  ON("plugin-ask");  // the next one
  save(&fb, dir, "plugin-ask-unsigned"), tap(RIGHT_BTN, l), AT(100);
  static const char *const STYLE[] = {"endless", "grid", "list"};
  for (saved_apps = 0; saved_apps < 3; saved_apps++) {
    pk_ui_init(&HOST, panel, 70, 60, true), pk_ui_open("apps", l), AT(100);
    char name[32];
    snprintf(name, sizeof name, "plugin-apps-%s", STYLE[saved_apps]);
    if (saved_apps) drag(120, 200, 60, l), AT(300), drag(120, 200, 60, l), AT(300);
    save(&fb, dir, name);
  }
  // One that is being installed: dark, with how much of it came, and it does not open until it is in.
  cloud.job = PK_JOB_INSTALLING, cloud.job_n++, cloud.job_pct = 0;
  snprintf(cloud.job_name, sizeof cloud.job_name, "Tucano");
  for (int fresh = 0; fresh < 2; fresh++) {
    snprintf(cloud.job_plugin, sizeof cloud.job_plugin, "%s", fresh ? "tucano" : "dice");
    for (saved_apps = 0; saved_apps < 3; saved_apps++) {
      static uint16_t none[466 * 466];
      char name[40];
      cloud.job_pct = 0;
      pk_ui_init(&HOST, panel, 70, 60, true), pk_ui_open("apps", l), AT(3500);
      if (saved_apps) for (int n = 0; n < 6; n++) drag(120, 180, 50, l += 600), AT(400);
      else if (fresh) for (int n = 0; n < 2; n++) drag(120, 150, 90, l += 600), AT(600);
      memcpy(none, fb.px, sizeof *none * (size_t)fb.w * fb.h);
      cloud.job_pct = 78, l += 100, clock_us = l * 1000LL;
      EXPECT(pk_ui_tick(l), "style %d: it does not say how much more came", saved_apps);
      draw(&fb, l);
      EXPECT(memcmp(none, fb.px, sizeof *none * (size_t)fb.w * fb.h), "style %d: 78%% looks as 0%%", saved_apps);
      snprintf(name, sizeof name, "plugin-%s-%s", fresh ? "installing" : "updating", STYLE[saved_apps]), save(&fb, dir, name);
    }
  }
  // By the buttons, from Lembretes on: the plugin there says so in place of opening, and so does the one still to come.
  for (int fresh = 0; fresh < 2; fresh++) {
    snprintf(cloud.job_plugin, sizeof cloud.job_plugin, "%s", fresh ? "tucano" : "dice");
    saved_apps = 1, pk_ui_init(&HOST, panel, 70, 60, true), pk_ui_open("apps", l), AT(3500);
    press(PK_KEY_BOOT, 60, l), AT(100);
    for (int n = 0; n < 8 + (fresh ? pk_plugins_count() : pk_plugins_find("dice")); n++) press(PK_KEY_PLUS, 60, l += 200), AT(100);
    press(PK_KEY_BOOT, 60, l += 200), AT(100);
    save(&fb, dir, fresh ? "plugin-installing-tap" : "plugin-updating-tap");
    ON("apps");
  }
  cloud.job = PK_JOB_INSTALLED, cloud.job_n++, AT(4000);
  // The buttons reach every app, the plugins between Lembretes and Ajustes.
  saved_apps = 1, pk_ui_init(&HOST, panel, 70, 60, true), pk_ui_open("apps", l), AT(100);
  for (int i = 0; i < 9; i++) press(PK_KEY_PLUS, 60, l), AT(500);
  save(&fb, dir, "plugin-keys"), press(PK_KEY_BOOT, 60, l), AT(100);
  ON("plugin-app");
  save(&fb, dir, "plugin-app");
  tap(OK_BTN, l), AT(100), save(&fb, dir, "plugin-app-rolling");
  int faces = 0;
  for (int i = 0; i < 100 && turns; i++) AT(20), faces++;
  EXPECT(!turns && faces > 20, "the die did not roll and stop");
  AT(20), save(&fb, dir, "plugin-app-done");
  // Its own second screen; back by its button and by the gesture; a tap where there is nothing; a toast.
  pk_ui_open("apps", l), AT(100);
  for (int i = 0; i < 10; i++) press(PK_KEY_PLUS, 60, l), AT(500);
  press(PK_KEY_BOOT, 60, l), AT(100);
  tap(LEFT_BTN, l), AT(100), AT(20);
  EXPECT(other_screen == 1, "push did not open its screen");
  int side = pk_px(panel, 20), px0 = pk_px(panel, 110), py0 = pk_px(panel, 52);
  for (int i = 0; i < side * side; i++)
    EXPECT(px[(py0 + i / side) * panel->w + px0 + i % side] == (uint16_t)(i + 1), "the plugin's picture is wrong at %d, %d", i % side, i / side);
  tap(LEFT_BTN, l), AT(100), AT(20);
  EXPECT(other_screen == 0, "pop did not go back");
  ON("plugin-app");
  tap(LEFT_BTN, l), AT(100), AT(20), tap(MIDDLE, l), AT(100);
  EXPECT(other_x >= 105 && other_x <= 195 && other_y == other_x, "tapped at %d, %d", other_x, other_y);
  for (int k = 0; k <= 5; k++) pk_ui_touch(true, panel->w * (k + 1) / 12, panel->h / 5, l + k * 15);
  draw(&fb, l + 80), save(&fb, dir, "slide-plugin-back");
  for (int k = 6; k <= 10; k++) pk_ui_touch(true, panel->w * (k + 1) / 12, panel->h / 5, l + k * 15);
  pk_ui_touch(false, 0, 0, l + 160), AT(800);
  EXPECT(other_screen == 0 && !strcmp(other_saw, "01b1b"), "it saw %s", other_saw);
  tap(RIGHT_BTN, l), AT(100), save(&fb, dir, "plugin-toast");
  // Its notices in the queue: several answers become one, Depois keeps it, and what it asks is decided right there.
  {
    const pk_event_t tell = {.kind = PK_EV_MESSAGE};
    static const char *const WHO[] = {"Lia", "Theo", "Bento"};
    int before = notice_sounds, w = pk_plugins_find("weather");
    AT(3000), pk_ui_open("home", l), AT(100), pk_plugins_open(w);
    other_tells = (pk_notice_t){.id = "one", .kind = PK_NOTICE_REPLY, .who = "Lia", .title = "Lia respondeu", .text = "As vendas subiram 12%."};
    pk_plugins_send(w, tell), AT(100), save(&fb, dir, "queue-plugin");
    ON("message");
    AT(700);
    tap(LEFT_BTN, l), AT(100);
    ON("home");
    AT(2500);
    for (int i = 0; i < 3; i++) {
      other_tells = (pk_notice_t){.id = WHO[i], .kind = PK_NOTICE_REPLY, .who = WHO[i], .title = "Respondeu", .text = "x", .many = "%d respostas"};
      pk_plugins_open(w), pk_plugins_send(w, tell), AT(100);
    }
    save(&fb, dir, "queue-plugin-many");
    other_tells = (pk_notice_t){.id = "ask", .kind = PK_NOTICE_ASK, .who = "Lia", .title = "Enviar o relatório?", .text = "Vai para 12 clientes.", .option = {"Recusar", "Aprovar"}};
    pk_plugins_open(w), pk_plugins_send(w, tell), AT(2500);
    tap(LEFT_BTN, l), AT(100), save(&fb, dir, "queue-plugin-ask");  // Depois; the decision came after them
    ON("message");
    AT(700);
    EXPECT(notice_sounds == before + 2, "%d sounds", notice_sounds - before);
    tap(RIGHT_BTN, l), AT(100);
    EXPECT(other_did == 2 && !strcmp(other_id, "ask"), "it heard %d of %s", other_did, other_id);
    ON("home");
    other_tells.id = "later", other_tells.option[0] = NULL;
    pk_plugins_open(w), pk_plugins_send(w, tell), AT(3000), save(&fb, dir, "queue-plugin-decide"), AT(700);
    tap(LEFT_BTN, l), AT(3000), save(&fb, dir, "queue-home");
    ON("home");
    touch_at(panel->w / 2, pk_px(panel, panel->round ? 247 : 181), l), AT(100), save(&fb, dir, "queue-list");
    ON("notices");
    touch_at(panel->w / 2, pk_px(panel, panel->round ? 105 : 71), l), AT(100), tap(RIGHT_BTN, l), AT(100);
    ON("plugin-app");
    EXPECT(other_did == 0 && !strcmp(other_id, "later"), "opened, it heard %d of %s", other_did, other_id);
    pk_ui_button(PK_BTN_HOME, l), AT(100);
    ON("home");  // its answers were seen there; what it asked still waits
    save(&fb, dir, "queue-home-one");
    pk_plugins_turn(w, false), AT(100), AT(100), pk_ui_open("notices", l), AT(100), save(&fb, dir, "queue-empty");
    pk_plugins_turn(w, true), AT(100);
  }
  // Settings: the list, one of them, off, on again, removed.
  AT(3000), pk_ui_open("plugins", l), AT(100), save(&fb, dir, "plugins-list");
  int first_y = panel->round ? 124 : 71;
  touch_at(panel->w / 2, first_y, l), AT(100);
  ON("plugin");
  save(&fb, dir, "plugin-on");
#define ROW(n) panel->w / 2, panel->round ? 240 + 80 * (n) : 135 + 66 * (n)
  pk_plugin_info_t info;
  touch_at(ROW(0), l), AT(100), save(&fb, dir, "plugin-off");
  EXPECT(pk_plugins_get(0, &info) && info.state == PK_PLUGIN_OFF, "it is not off");
  touch_at(ROW(0), l), AT(100);
  EXPECT(pk_plugins_get(0, &info) && info.state == PK_PLUGIN_ON, "it is not on again");
  // In the place of Home, with its button working there, and back.
  touch_at(ROW(1), l), AT(100);
  EXPECT(pk_plugins_home() == 0, "it is not Home");
  save(&fb, dir, "plugin-is-home"), pk_ui_open("home", l), AT(100), save(&fb, dir, "home-plugin");
  tap(OK_BTN, l), AT(100);
  EXPECT(turns, "its button does nothing on Home");
  for (int i = 0; i < 100 && turns; i++) AT(20);
  pk_ui_open("plugins", l), AT(100), touch_at(panel->w / 2, first_y, l), AT(100), touch_at(ROW(1), l), AT(100);
  EXPECT(pk_plugins_home() == -1, "Home did not come back");
  // The rest of its rows, scrolled: what it may use, its settings, and removing it.
  for (int i = 0; i < 4; i++) drag(120, 180, 60, l), AT(500);
  save(&fb, dir, "plugin-end");
  int last = panel->round ? 336 : 193;
  touch_at(panel->w / 2, last - (panel->round ? 160 : 132), l), AT(100);
  ON("plugin-permissions");
  save(&fb, dir, "plugin-permissions"), pk_ui_button(PK_BTN_BACK, l), AT(100);
  touch_at(panel->w / 2, last - (panel->round ? 80 : 66), l), AT(100);
  ON("plugin-app");
  pk_ui_button(PK_BTN_BACK, l), AT(100);
  EXPECT(pk_plugins_get(0, &info) && !info.loaded, "closed, and still in the memory");
  touch_at(panel->w / 2, last, l), AT(100);
  ON("plugin-remove");
  save(&fb, dir, "plugin-remove");
  tap(LEFT_BTN, l), AT(100);
  ON("plugin");
  EXPECT(pk_plugins_count() == 2, "Cancelar removed it");
  pk_ui_open("memory", l), AT(100), save(&fb, dir, "memory");
  // It hangs: the gadget starts again on its screen, with what to do. What each state says fits too.
  pk_ui_open("home", l), AT(100), pk_plugins_open(0), hangs = true;
  pk_plugins_send(0, (pk_event_t){.kind = PK_EV_DRAW});
  EXPECT(restarted, "a plugin that hung did not restart the gadget");
  pk_ui_init(&HOST, panel, 70, 60, true), AT(100);
  ON("plugin");
  save(&fb, dir, "plugin-hung");
  pk_package_t *head = (pk_package_t *)area;
#define NOT_NOW for (int k = 0; k < 2; k++) if (!strcmp(pk_ui_screen_name(), "plugin-ask")) pk_ui_button(PK_BTN_BACK, l), AT(100)
  static const char *const WHY[] = {"new", "chip", "damaged"};
  for (int i = 0; i < 3; i++) {
    memset(kv, 0, sizeof kv);
    head->api_minor = i == 0 ? PK_API_MINOR + 1 : 0, head->chip = i == 1 ? PK_CHIP_ESP32S3 : PK_CHIP_HOST;
    if (i == 2) area[head->size - 16] ^= 1;
    t_seal(head), pk_ui_init(&HOST, panel, 70, 60, true), pk_ui_open("plugins", l), AT(100);
    NOT_NOW;
    if (!i) save(&fb, dir, "plugins-failed");
    touch_at(panel->w / 2, first_y, l);
    if (i == 2) AT(100), tap(RIGHT_BTN, l);
    AT(100);
    ON("plugin");
    char name[32];
    snprintf(name, sizeof name, "plugin-%s", WHY[i]), save(&fb, dir, name);
  }
  for (int i = 0; i < 4; i++) drag(120, 180, 60, l), AT(500);
  touch_at(panel->w / 2, last, l), AT(100), tap(RIGHT_BTN, l), AT(100);
  NOT_NOW;
  ON("plugins");
  EXPECT(pk_plugins_count() == 1 && pk_plugins_get(0, &info) && !strcmp(info.id, "weather"), "the wrong one is gone");
  return 0;
}
