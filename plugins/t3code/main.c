// SPDX-License-Identifier: Apache-2.0
// T3 Code's threads on the gadget: which work, which wait and for what, and speaking to them. The screens are the approved ones
// of design/t3code.py.
//
// The platform's side is translator.js: `ask` lists, says and decides; what happens in T3 Code comes as messages.
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "json.h"
#include "scene.h"
#include "words.h"

const pk_api_t *api;

enum { S_MAIN, S_THREAD, S_CARD, S_CHOOSE, S_READ, S_WAITS, S_NEW, S_SPEAK };  // its screens
enum { T_FRAME = 1, T_ASK };                                                    // its timers
enum { B_ROW = 0, B_OPTION = 32, B_LEFT = 100, B_RIGHT, B_TEXT, B_NEW, B_YES, B_ALWAYS, B_NO };  // its buttons
#define FRAME_MS 40
#define WORKS 24
#define PLACES 16
#define CHOICES 8
#define TEXT_MAX 2800
#define ANSWERS_MAX 1500  // of a card, together, in what one request takes
#define FREE_MS 15000     // after the last touch, what needs the person may take the screen
#define T(key) api->t(key)

#define BLUE PK_RGB(62, 112, 244)
#define APPROVE PK_RGB(252, 211, 77)
#define ASKS PK_RGB(165, 180, 252)
#define WORKING PK_RGB(125, 211, 252)
#define PLAN PK_RGB(196, 181, 253)
#define DONE PK_RGB(110, 231, 183)
#define BAD PK_RGB(252, 165, 165)
#define PAPER api->tone(PK_TONE_PAPER)
#define SILVER api->tone(PK_TONE_SILVER)
#define DIM api->tone(PK_TONE_DIM)
#define PLATE api->tone(PK_TONE_GRAPHITE)
#define RAISED api->tone(PK_TONE_RAISED)

// ---------------------------------------------------------------- what it knows

typedef enum { IS_WAITING, IS_ASKING, HAS_PLAN, IS_WORKING, HAS_FAILED, IS_DONE, IS_STOPPED } state_t;
static const char *const STATES[] = {"waits", "asks", "plan", "works", "failed", "done", "stopped"};  // the translator's names, and the keys of the words
typedef struct { char id[20], title[92], who[26]; uint8_t place; state_t state; int64_t at; } work_t;
typedef struct { char id[20], title[62], who[26]; } place_t;

typedef enum { APPROVAL, QUESTION, ELSEWHERE } kind_t;
static struct {                          // the request on the screen
  bool here, over, read, many, free, long_, always, bare;
  kind_t kind;
  char id[36], work[20], title[92], who[26], does[8], first[92];
  char *raw, *answers;                   // QUESTION: as it came, and what was answered so far
  int at, of, n, least;
  struct { char text[204], note[124]; uint8_t lines; } choice[CHOICES];
  unsigned chosen;
} card;
static struct {                          // the thread on the screen
  bool here, gone, mine;
  char id[20], title[92], who[26], now[120], back[48];
  state_t state;
  int64_t at;
  int took, files, plus, minus;
} thread;
static struct { char id[20], place[20], title[92], who[26]; bool sent; } target;  // S_SPEAK: a thread, or a project for a new one
typedef struct { char nid[12], work[20], card[36]; } told_t;                       // a notice: what it is about
#define TOLD 12
static told_t *told;
static int ntold;
static uint32_t serial;

static work_t *works;
static place_t *places;
static struct { char id[20], title[92]; state_t asks; } *waits;
static char (*pages)[62];  // each project that has threads is a page
static int nworks, nplaces, nwaits, npages, waiting, cur;
static bool places_here, waits_here, no_model;

typedef enum { LOADING, LIST, AWAY } show_t;
static show_t mode;
static int64_t mode_at, touched_at = -FREE_MS, looked_at, retry_at;
static int retry_s = 5;
static bool listed, offline;
static char away_why[120];

typedef enum { ASK_HOME, ASK_WORK, ASK_CARD, ASK_WAITS, ASK_SAY, ASK_STOP, ASK_DECIDE, ASK_ANSWER, ASK_PLACES, ASK_NEW, ASK_BUILD, ASK_RETRY } ask_t;
typedef struct { ask_t what; bool yes; char body[2048]; } request_t;
#define REQUESTS 4
static request_t *requests;
static int nrequests;
static bool asking;

static uint16_t up[8];  // the screens that are open, the last one on top
static int nup;
static words_t box, head;  // the words in a panel, and a question
static char *box_text, *head_text, *card_text, *thread_text, scratch[TEXT_MAX + 80];
#define ROOM (TEXT_MAX + 80)
static int64_t heard_at, picked_at;
static int picked = -1;
typedef enum { OPEN_NOTHING, OPEN_CARD, OPEN_THREAD, OPEN_LIST } open_t;
static open_t opens;       // what a notice opens, once the main screen is there
static char open_id[20];
static pic_t strip;

static int64_t now(void) { return api->now_ms(); }
static float since(int64_t at) { return (float)(int32_t)(now() - at) / 1000.0f; }
static bool shows(uint16_t s) { return nup && up[nup - 1] == s; }
static bool is_open(uint16_t s) {
  for (int i = 0; i < nup; i++)
    if (up[i] == s) return true;
  return false;
}
static work_t *work_of(const char *id) {
  for (int i = 0; i < nworks; i++)
    if (!strcmp(works[i].id, id)) return &works[i];
  return NULL;
}

// ---------------------------------------------------------------- the platform

static void pump(void) {
  if (asking || !nrequests) return;
  if (api->ask(requests[0].body, strlen(requests[0].body))) asking = true;
  else api->timer(T_ASK, 40, false);  // one at a time in the whole gadget
}

// {"op":"<op>", then up to two texts under their keys, then what is already JSON.
static bool ask(ask_t what, const char *op, const char *const pairs[4], const char *more) {
  if (nrequests == REQUESTS) return false;
  request_t *r = &requests[nrequests++];
  size_t room = sizeof r->body, n = (size_t)snprintf(r->body, room, "{\"op\":\"%s\"", op), extra = more ? strlen(more) : 0;
  r->what = what, r->yes = false;
  for (int i = 0; i < 4 && pairs && pairs[i]; i += 2) {
    n += (size_t)snprintf(r->body + n, room - n, ",\"%s\":\"", pairs[i]);
    n += json_quote(r->body + n, room - n - 4, pairs[i + 1]), r->body[n++] = '"', r->body[n] = 0;
  }
  if (n + extra + 2 > room) return nrequests--, false;
  if (extra) memcpy(r->body + n, more, extra), n += extra;
  memcpy(r->body + n, "}", 2);
  pump();
  return true;
}
#define PAIRS(...) (const char *const[4]){__VA_ARGS__}
static bool pending(ask_t what) {
  for (int i = 0; i < nrequests; i++)
    if (requests[i].what == what) return true;
  return false;
}
static void look(void) {
  if (!pending(ASK_HOME) && ask(ASK_HOME, "home", NULL, NULL)) looked_at = now();
}

static size_t take(const char *value, char *out, size_t room) {
  json_text(value, out, room);
  return api->readable(out, room, out);
}
static int number(const char *value) {
  char text[16];
  json_text(value, text, sizeof text);
  return (int)strtol(text, NULL, 10);
}
static state_t state_of(const char *value) {
  for (int i = 0; i < IS_STOPPED; i++)
    if (json_is(value, STATES[i])) return (state_t)i;
  return IS_STOPPED;
}
static pk_color_t color_for(state_t s) {
  switch (s) {
    case IS_WAITING: return APPROVE;
    case IS_ASKING: return ASKS;
    case HAS_PLAN: return PLAN;
    case IS_WORKING: return WORKING;
    case HAS_FAILED: return BAD;
    case IS_DONE: return DONE;
    default: return SILVER;
  }
}

// ---------------------------------------------------------------- where it is

static void hear_here(void) {
  bool can = shows(S_SPEAK) ? !target.sent : shows(S_THREAD) ? thread.here && !thread.gone : shows(S_CARD) && card.here && !card.over && card.kind == QUESTION && card.free && picked < 0;
  api->listen(can);
}
static void set_mode(show_t m) {
  mode = m, mode_at = now(), strip.w = 0;
  hear_here(), api->redraw();
}
static void settle(void) { set_mode(offline ? AWAY : listed ? LIST : LOADING); }

static int16_t width_at(int y0, int y1, int in) {
  int16_t x, w;
  if (!ROUND) return (int16_t)(un(W) - 24 - 2 * in);
  api->span((int16_t)un(y0), (int16_t)un(y1), &x, &w);
  return (int16_t)(w - 8 - 2 * in);
}
typedef struct { int x, y, w, h; } rect_t;
static rect_t area_at(int y, int h) {
  rect_t r = {sc(12, 0), y, sc(216, 0), h};
  if (ROUND) {
    int w = px(width_at(y, y + h, 0));
    r.x = CX - w / 2, r.w = w;
  }
  return r;
}
#define TALL_BOX area_at(sc(54, 112), sc(104, 186))
#define LOW_BOX area_at(sc(54, 112), sc(88, 150))  // with a line under it
#define READ_BOX area_at(sc(40, 98), sc(120, 212))

// ---------------------------------------------------------------- the words of each panel

#define STEP_OF(size) ((size) == PK_SIZE_STRONG ? 23 : 22)
static void cut_box(rect_t r, pk_size_t size, bool stay) {
  box.s = box_text, words_cut(&box, size, (int16_t)(un(r.w) - 28));
  if (!stay) api->scroll_to(0, true);
}
static void fill_box(void) {
  if (shows(S_CARD) || (shows(S_READ) && card.here)) {
    if (!card.here || card.kind == QUESTION) return;
    rect_t r = shows(S_READ) ? READ_BOX : LOW_BOX;
    if (shows(S_READ) && card.bare) return snprintf(box_text, ROOM, "%.2800s\n\1%s", card_text, T("bare")), cut_box(r, PK_SIZE_STRONG, false);
    snprintf(box_text, ROOM, "%s", card_text);
    cut_box(r, PK_SIZE_STRONG, false);
    if (shows(S_READ)) return;
    card.long_ = !box.whole || box.n * STEP_OF(PK_SIZE_STRONG) + 12 > un(r.h);
    if (!card.long_) card.read = true;
    // Its place under the panel is taken: what else can be answered is told inside, when there is room.
    if (card.bare && card.always && !card.long_ && (box.n + 1) * STEP_OF(PK_SIZE_STRONG) + 12 <= un(r.h)) {
      int n = box.n;
      snprintf(box_text, ROOM, "%.2800s\n\1%s", card_text, T("more_in")), cut_box(r, PK_SIZE_STRONG, false);
      if (box.n > n + 1) snprintf(box_text, ROOM, "%s", card_text), cut_box(r, PK_SIZE_STRONG, false);
    }
    return;
  }
  if (shows(S_READ)) return snprintf(box_text, ROOM, "%s", thread_text), cut_box(READ_BOX, PK_SIZE_BODY, false);
  if (!shows(S_THREAD)) return;
  static char was[24];
  char key[24], line[48];
  snprintf(scratch, sizeof scratch, "%s", thread_text);
  size_t n = strlen(scratch), room = sizeof scratch;
  if (thread.state == IS_WORKING && thread.now[0]) snprintf(scratch + n, room - n, "\n \n\2%s", thread.now);
  else if (thread.state == HAS_FAILED && thread.back[0]) snprintf(scratch + n, room - n, "\n\1%s", thread.back);
  else if (thread.state == IS_DONE && thread.files) snprintf(line, sizeof line, T(thread.files == 1 ? "file" : "files"), thread.files), snprintf(scratch + n, room - n, "\n \n\1%s", line);
  snprintf(key, sizeof key, "%s%d", thread.id, (int)thread.state);
  bool stay = !strcmp(was, key) && box.s == box_text && box.n;
  memcpy(was, key, sizeof was);
  memcpy(box_text, scratch, sizeof scratch), cut_box(thread.state == HAS_PLAN ? LOW_BOX : TALL_BOX, PK_SIZE_BODY, stay);
}

static void took_home(const char *data) {
  char here[62] = "", place[62];
  if (npages) memcpy(here, pages[cur], sizeof here);
  nworks = npages = waiting = 0;
  for (const char *w = json_first(json_get(data, "works")); w && nworks < WORKS; w = json_next(w)) {
    work_t *k = &works[nworks++];
    json_text(json_get(w, "id"), k->id, sizeof k->id);
    take(json_get(w, "title"), k->title, sizeof k->title), take(json_get(w, "who"), k->who, sizeof k->who), take(json_get(w, "place"), place, sizeof place);
    k->state = state_of(json_get(w, "state")), k->at = now() - (int64_t)number(json_get(w, "for")) * 1000;
    waiting += k->state <= HAS_PLAN;
    int p = 0;
    while (p < npages && strcmp(pages[p], place)) p++;
    if (p == npages) memcpy(pages[npages++], place, sizeof place);
    k->place = (uint8_t)p;
  }
  if (!npages) snprintf(pages[npages++], sizeof *pages, "%s", T("name"));
  cur = 0;
  for (int i = 0; i < npages && listed; i++)
    if (!strcmp(pages[i], here)) cur = i;
  listed = true, offline = false, retry_s = 5;
  api->pages(S_MAIN, npages, cur);
  if (mode != LIST) settle();
  api->redraw();
}

static void gone_away(const char *why) {
  offline = true, retry_at = now() + retry_s * 1000, retry_s = retry_s < 40 ? retry_s * 2 : 60;
  snprintf(away_why, sizeof away_why, "%s", why);
  if (mode != AWAY) set_mode(AWAY);
  api->redraw();
}

// ---------------------------------------------------------------- a thread

static void span_text(int s, char *out, size_t room) {
  if (s < 5400) snprintf(out, room, T("min"), s < 90 ? 1 : (s + 30) / 60);
  else if (s < 129600) snprintf(out, room, T("hour"), (s + 1800) / 3600);
  else snprintf(out, room, T("day"), (s + 43200) / 86400);
}

static void open_a_thread(const char *id) {
  const work_t *w = work_of(id);
  memset(&thread, 0, sizeof thread), box.n = 0, thread_text[0] = 0;
  snprintf(thread.id, sizeof thread.id, "%s", id);
  if (w) memcpy(thread.title, w->title, sizeof thread.title), memcpy(thread.who, w->who, sizeof thread.who);
  thread.state = w ? w->state : IS_DONE, thread.at = w ? w->at : now();
}
static void ask_work(void) { ask(ASK_WORK, "work", PAIRS("id", thread.id), NULL); }

static void now_words(const char *does, const char *text) {
  char key[16], what[90], kind[8];
  thread.now[0] = 0;
  take(text, what, sizeof what), json_text(does, kind, sizeof kind), snprintf(key, sizeof key, "now_%s", kind[0] ? kind : "run");
  const char *words = T(key);
  if (strcmp(words, key) && (what[0] || !strcmp(key, "now_search"))) snprintf(thread.now, sizeof thread.now, words, what);
}

// What it wrote, how it ended, and what is new with it, from `work` or from a message.
static void thread_words(const char *data) {
  bool limit = json_true(json_get(data, "limit"));
  json_text(json_get(data, "text"), scratch, sizeof scratch);
  words_plain(scratch), api->readable(scratch, sizeof scratch, scratch);
  if (limit) snprintf(thread_text, ROOM, T("limit"), thread.who);
  else if (!scratch[0]) snprintf(thread_text, ROOM, "\1%s", T(thread.state == HAS_FAILED ? "no_reason" : "no_words"));
  else {
    if (json_true(json_get(data, "more"))) {
      size_t n = strlen(scratch);
      if (n > TEXT_MAX) n = TEXT_MAX;
      snprintf(scratch + n, sizeof scratch - n, "\n\1%s", T("more_there"));
    }
    memcpy(thread_text, scratch, sizeof scratch);
  }
  thread.files = number(json_get(data, "files")), thread.plus = number(json_get(data, "plus")), thread.minus = number(json_get(data, "minus"));
  int back = number(json_get(data, "back"));
  pk_clock_t c;
  thread.back[0] = 0;
  if (back > 0 && back < 72000 && api->clock(&c)) {
    int m = (c.hour * 60 + c.min + (c.sec + back + 59) / 60) % 1440;
    snprintf(thread.back, sizeof thread.back, T("back_at"), m / 60, m % 60);
  } else if (back > 0) {
    char for_[24];
    span_text(back, for_, sizeof for_), snprintf(thread.back, sizeof thread.back, T("back_in"), for_);
  }
}

static bool load_card(const char *data);
static void took_work(const char *data) {
  if (json_true(json_get(data, "gone"))) {
    thread.gone = thread.here = true, hear_here(), api->redraw();
    return;
  }
  const char *k = json_get(data, "card");
  state_t s = state_of(json_get(data, "state"));
  take(json_get(data, "title"), thread.title, sizeof thread.title), take(json_get(data, "who"), thread.who, sizeof thread.who);
  if (s != thread.state) thread.took = 0;
  thread.state = s, thread.at = now() - (int64_t)number(json_get(data, "for")) * 1000, thread.here = true;
  now_words(NULL, json_get(data, "now")), thread_words(data);
  fill_box(), hear_here(), api->redraw();
  if (k && *k == '{' && shows(S_THREAD) && load_card(k)) api->push(S_CARD);
}

// ---------------------------------------------------------------- cards

static void drop_card(void) {
  api->free(card.raw), api->free(card.answers), memset(&card, 0, sizeof card);
  picked = -1;
}

static words_t option;
// The words of an option are cut for the narrowest place where all of its row shows, and the row is as tall as they need.
static int16_t option_wide(void) { return (int16_t)((ROUND ? width_at(sc(0, 112), sc(0, 173), 0) : 216) - (card.many ? 56 : 28)); }
static int option_tall(int i) {
  int h = card.many ? sc(50, 86) : px(61), need = px(card.choice[i].lines * 20 + 18);
  return need > h ? need : h;
}

static void load_question(void) {
  const char *q = json_first(json_get(card.raw, "questions"));
  for (int i = 0; i < card.at && q; i++) q = json_next(q);
  card.n = 0, card.chosen = 0, picked = -1;
  card.many = json_true(json_get(q, "many")), card.free = json_true(json_get(q, "free")), card.least = number(json_get(q, "least"));
  if (card.least < 1) card.least = 1;
  take(json_get(q, "text"), head_text, 1200);
  for (const char *c = json_first(json_get(q, "choices")); c && card.n < CHOICES; c = json_next(c), card.n++) {
    take(json_get(c, "text"), card.choice[card.n].text, sizeof card.choice[0].text), take(json_get(c, "note"), card.choice[card.n].note, sizeof card.choice[0].note);
    option.s = card.choice[card.n].text, words_cut(&option, PK_SIZE_STRONG, option_wide()), card.choice[card.n].lines = (uint8_t)option.n;
  }
  head.s = head_text, words_cut(&head, PK_SIZE_LEAD, width_at(sc(28, 74), sc(48, 98), 0));
  api->scroll_to(0, true), hear_here(), api->redraw();
}

static bool load_card(const char *data) {
  const char *type = json_get(data, "type");
  drop_card();
  json_text(json_get(data, "id"), card.id, sizeof card.id), json_text(json_get(data, "work"), card.work, sizeof card.work);
  take(json_get(data, "title"), card.title, sizeof card.title), take(json_get(data, "who"), card.who, sizeof card.who);
  card.kind = json_is(type, "approval") ? APPROVAL : json_is(type, "question") ? QUESTION : ELSEWHERE;
  if (card.kind == QUESTION) {
    size_t n = strlen(data) + 1;
    card.raw = api->alloc(n), card.answers = api->alloc(ANSWERS_MAX);
    if (!card.raw || !card.answers) return drop_card(), false;
    memcpy(card.raw, data, n), card.answers[0] = 0;
    for (const char *q = json_first(json_get(data, "questions")); q; q = json_next(q)) card.of++;
    if (!card.of) return drop_card(), false;
    card.here = true, load_question();
    return true;
  }
  if (card.kind == APPROVAL) {
    // As it is, with nothing taken off: what is accepted is what is read.
    char key[16], why[320];
    take(json_get(data, "body"), scratch, sizeof scratch);
    if (!scratch[0] || strlen(scratch) > TEXT_MAX) return drop_card(), false;
    json_text(json_get(data, "does"), card.does, sizeof card.does), snprintf(key, sizeof key, "do_%s", card.does);
    const char *does = T(key);
    card.always = json_true(json_get(data, "always")), card.bare = json_true(json_get(data, "bare"));
    snprintf(card_text, ROOM, "\1%.60s\n%.2800s", strcmp(does, key) ? does : T("do_tool"), scratch);
    if (take(json_get(data, "why"), why, sizeof why)) {
      size_t n = strlen(card_text);
      if (n + strlen(why) + 4 < ROOM) snprintf(card_text + n, ROOM - n, "\n\1%s", why);
    }
    size_t n = 0;
    while (scratch[n] && scratch[n] != '\n') n++;
    if (n > sizeof card.first - 1) n = sizeof card.first - 1;
    memcpy(card.first, scratch, n), card.first[n] = 0, api->readable(card.first, sizeof card.first, card.first);
  } else {
    take(json_get(data, "text"), scratch, 700);
    snprintf(card_text, ROOM, "%.700s%s\1%s", scratch, scratch[0] ? "\n" : "", T("there_help"));
  }
  card.here = true, fill_box(), api->redraw();
  return true;
}

static void open_card(const char *id) {  // of a thread that waits: it is asked for, as it stands now
  drop_card();
  snprintf(card.work, sizeof card.work, "%s", id);
  if (ask(ASK_CARD, "card", PAIRS("id", id), NULL)) api->push(S_CARD);
}

static void unnotice(const char *id, bool of_work) {
  for (int i = 0; i < ntold; i++)
    if (id[0] && !strcmp(of_work ? told[i].work : told[i].card, id)) api->notice_over(told[i].nid);
}

static void card_over(void) {
  card.over = true;
  if (shows(S_READ) || shows(S_CHOOSE)) api->pop();
  mode_at = now(), hear_here(), api->redraw();
}

static void decide(bool yes, bool always) {
  if (!ask(ASK_DECIDE, "decide", PAIRS("id", card.id, "work", card.work), !yes ? ",\"yes\":false" : always ? ",\"yes\":true,\"always\":true" : ",\"yes\":true")) return api->toast(T("failed_op"));
  requests[nrequests - 1].yes = yes;
  api->play(yes ? "send.wav" : "stop.wav"), unnotice(card.id, false), card_over();
}

static int chosen(void) {
  int n = 0;
  for (int i = 0; i < card.n; i++) n += (int)(card.chosen >> i & 1);
  return n;
}
static void answer(int pick, const char *said) {
  size_t n = strlen(card.answers), room = ANSWERS_MAX;
  n += (size_t)snprintf(card.answers + n, room - n, "%s{\"picks\":[", n ? "," : "");
  if (pick >= 0) n += (size_t)snprintf(card.answers + n, room - n, "%d", pick);
  else
    for (int i = 0, any = 0; i < card.n; i++)
      if (card.chosen >> i & 1) n += (size_t)snprintf(card.answers + n, room - n, any++ ? ",%d" : "%d", i);
  if (said) {
    n += (size_t)snprintf(card.answers + n, room - n, "],\"text\":\"");
    size_t left = (room - n - 4) / (size_t)(card.of - card.at);
    n += json_quote(card.answers + n, left, said), memcpy(card.answers + n, "\"}", 3);
  } else memcpy(card.answers + n, "]}", 3);
  if (++card.at < card.of) return api->play("send.wav"), load_question();
  static char all[ANSWERS_MAX + 20];
  snprintf(all, sizeof all, ",\"answers\":[%s]", card.answers);
  if (!ask(ASK_ANSWER, "answer", PAIRS("id", card.id, "work", card.work), all)) {
    card.at = 0, card.answers[0] = 0, load_question();
    return api->toast(T("failed_op"));
  }
  api->play("send.wav"), unnotice(card.id, false), card_over();
}

// ---------------------------------------------------------------- what comes by itself

static told_t *new_told(const char *work, const char *card_) {
  told_t *t = &told[ntold < TOLD ? ntold++ : (int)(serial % TOLD)];
  snprintf(t->nid, sizeof t->nid, "n%lu", (unsigned long)serial++);
  snprintf(t->work, sizeof t->work, "%s", work), snprintf(t->card, sizeof t->card, "%s", card_);
  return t;
}
static bool idle(void) { return now() - touched_at >= FREE_MS; }
static bool quiet(void) {
  pk_voice_t v;
  api->voice(&v);
  return v.state == PK_VOICE_IDLE;
}

#define NOTICE_FITS 70
static void on_card(const char *data) {
  char id[36], w[20], title[92], line[140];
  const char *type = json_get(data, "type");
  bool approval = json_is(type, "approval"), question = json_is(type, "question");
  json_text(json_get(data, "id"), id, sizeof id), json_text(json_get(data, "work"), w, sizeof w), take(json_get(data, "title"), title, sizeof title);
  work_t *k = work_of(w);
  if (k) k->state = question ? IS_ASKING : IS_WAITING, k->at = now();
  api->sound_for(PK_WHEN_NOTICE, "call.wav");
  // On its own screens, with the person not in the middle of anything there, the card comes up.
  if (nup && api->show(up[nup - 1])) {
    bool mine = shows(S_THREAD) && !strcmp(thread.id, w);
    if ((mine || (idle() && (shows(S_MAIN) || shows(S_THREAD)))) && quiet() && load_card(data)) return api->play("call.wav"), api->push(S_CARD);
    snprintf(line, sizeof line, T("notice_waits"), words_fit(scratch, 64, PK_SIZE_BODY, ROUND ? 100 : 76, title));
    return (void)api->play("call.wav"), api->toast(line), looked_at = 0, api->redraw();
  }
  if (!nup && load_card(data) && api->show(S_CARD)) return (void)api->play("call.wav");
  told_t *t = new_told(w, id);
  bool here = false;
  if (question) take(json_get(json_first(json_get(data, "questions")), "text"), scratch, sizeof scratch);
  else take(json_get(data, approval ? "body" : "text"), scratch, sizeof scratch);
  if (approval) here = strlen(scratch) < NOTICE_FITS && !json_get(data, "why") && !json_true(json_get(data, "bare"));  // decided right there only when all of it shows
  scratch[300] = 0, api->readable(scratch, sizeof scratch, scratch);
  snprintf(line, sizeof line, "%s", T(question ? "asks" : "waits"));
  api->notify(&(pk_notice_t){.id = t->nid, .kind = PK_NOTICE_ASK, .who = title, .title = line, .text = scratch, .option = {here ? T("deny") : NULL, here ? T("allow") : NULL}});
}

static void speak(const char *text) {
  const char *say = text[0] == '\1' ? text + 1 : text;
  if (!api->say(say)) api->play("done.wav");
}

// A run ended: done, with a plan, or failed.
static void on_over(const char *data, state_t s) {
  char w[20], title[92], line[140];
  bool mine = json_true(json_get(data, "mine"));
  json_text(json_get(data, "work"), w, sizeof w), take(json_get(data, "title"), title, sizeof title);
  const char *sound = s == HAS_FAILED ? "error.wav" : "done.wav";
  work_t *k = work_of(w);
  if (k) k->state = s, k->at = now();
  unnotice(w, true), api->sound_for(PK_WHEN_NOTICE, sound);
  bool lit = nup && api->show(up[nup - 1]), here = lit && shows(S_THREAD) && !strcmp(thread.id, w);
  if (here || (mine && !nup)) {
    if (!here) open_a_thread(w);
    memcpy(thread.title, title, sizeof title), take(json_get(data, "who"), thread.who, sizeof thread.who);
    thread.state = s, thread.at = now(), thread.took = number(json_get(data, "took")), thread.here = true, thread.mine = mine, thread.now[0] = 0;
    thread_words(data);
    if (!here && api->show(S_THREAD)) return;
    if (here) {
      fill_box(), hear_here(), api->redraw();
      if (mine && s == IS_DONE && quiet()) speak(thread_text);
      else api->play(sound);
      return;
    }
  }
  if (lit) {
    snprintf(line, sizeof line, T(s == HAS_FAILED ? "notice_failed" : s == HAS_PLAN ? "notice_plan" : "notice_done"), words_fit(scratch, 64, PK_SIZE_BODY, ROUND ? 100 : 76, title));
    return (void)api->play(sound), api->toast(line), looked_at = 0, api->redraw();
  }
  told_t *t = new_told(w, "");
  json_text(json_get(data, "text"), scratch, sizeof scratch), words_plain(scratch), api->readable(scratch, sizeof scratch, scratch);
  if (!scratch[0]) snprintf(scratch, sizeof scratch, "%s", T(s == HAS_FAILED ? "no_reason" : "no_words"));
  api->notify(&(pk_notice_t){.id = t->nid, .kind = mine ? PK_NOTICE_REPLY : PK_NOTICE_NEWS, .who = title, .title = T(STATES[s]), .text = scratch, .many = T("new_answers")});
}

static void on_message(const char *data) {
  const char *type = json_get(data, "type");
  char id[36];
  if (json_is(type, "question") || json_is(type, "approval") || json_is(type, "elsewhere")) return on_card(data);
  if (json_is(type, "done")) return on_over(data, IS_DONE);
  if (json_is(type, "plan")) return on_over(data, HAS_PLAN);
  if (json_is(type, "failed")) return on_over(data, HAS_FAILED);
  if (json_is(type, "decided")) {
    json_text(json_get(data, "id"), id, sizeof id), unnotice(id, false), looked_at = 0;
    if (card.here && !card.over && !strcmp(card.id, id) && (shows(S_CARD) || shows(S_READ) || shows(S_CHOOSE))) api->toast(T("gone")), card_over();
    return;
  }
  json_text(json_get(data, "work"), id, sizeof id);
  if (!json_is(type, "progress") || !shows(S_THREAD) || !thread.here || strcmp(thread.id, id)) return;
  if (thread.state != IS_WORKING) thread.at = now();
  thread.state = IS_WORKING, now_words(json_get(data, "does"), json_get(data, "text")), fill_box(), api->redraw();
}

static void on_notice(const char *nid, int option) {
  for (int i = 0; i < ntold; i++) {
    if (strcmp(told[i].nid, nid)) continue;
    if (!option) {  // what it was about: the main screen comes up, and goes on to it
      memcpy(open_id, told[i].work, sizeof open_id), opens = told[i].card[0] ? OPEN_CARD : OPEN_THREAD;
      return;
    }
    if (!ask(ASK_DECIDE, "decide", PAIRS("id", told[i].card, "work", told[i].work), option == 2 ? ",\"yes\":true" : ",\"yes\":false")) return api->toast(T("failed_op"));
    requests[nrequests - 1].yes = option == 2;
    return;
  }
}

static void goes_on(void) { thread.state = IS_WORKING, thread.at = now(), thread.took = 0, thread.now[0] = 0, thread.files = 0; }

static void on_answer(bool ok, const char *data) {
  asking = false;
  if (!nrequests) return;
  ask_t what = requests[0].what;
  bool yes = requests[0].yes, away = ok && json_true(json_get(data, "away")), gone = ok && json_true(json_get(data, "gone"));
  memmove(requests, requests + 1, (size_t)--nrequests * sizeof *requests);
  if (ok && !away) offline = false;
  if (!ok || away) {
    if (what == ASK_HOME) gone_away(ok ? "" : data);
    else {
      if (what == ASK_SAY || what == ASK_NEW) target.sent = false;
      api->play("error.wav"), api->toast(T(away ? "away" : "failed_op"));
      if ((what == ASK_CARD && shows(S_CARD)) || (what == ASK_WORK && !thread.here && shows(S_THREAD)) || (what == ASK_PLACES && shows(S_NEW)) || (what == ASK_WAITS && shows(S_WAITS))) api->pop();
      else if ((what == ASK_SAY || what == ASK_BUILD || what == ASK_RETRY || what == ASK_STOP) && shows(S_THREAD)) ask_work();
      hear_here(), api->redraw();
    }
    return pump();
  }
  switch (what) {
    case ASK_HOME: took_home(data); break;
    case ASK_WORK:
      if (is_open(S_THREAD)) took_work(data);
      break;
    case ASK_CARD:
      if (!shows(S_CARD)) break;
      if (gone || !load_card(data)) api->toast(T("gone")), looked_at = 0, api->pop();
      break;
    case ASK_WAITS:
      nwaits = 0, waits_here = true;
      for (const char *w = json_first(json_get(data, "waits")); w && nwaits < WORKS; w = json_next(w), nwaits++)
        json_text(json_get(w, "id"), waits[nwaits].id, sizeof waits[0].id), take(json_get(w, "title"), waits[nwaits].title, sizeof waits[0].title), waits[nwaits].asks = state_of(json_get(w, "asks"));
      if (!nwaits && shows(S_WAITS)) api->toast(T("gone")), api->pop();
      api->redraw();
      break;
    case ASK_SAY:
      if (gone) api->toast(T("gone_thread")), target.sent = false;
      else if (shows(S_SPEAK)) goes_on(), api->pop();
      break;
    case ASK_NEW:
      looked_at = 0;
      if (shows(S_SPEAK)) api->play("done.wav"), api->toast(T("created")), opens = OPEN_LIST;
      break;
    case ASK_PLACES:
      nplaces = 0, places_here = true, no_model = json_true(json_get(data, "first"));
      for (const char *p = json_first(json_get(data, "places")); p && nplaces < PLACES; p = json_next(p), nplaces++)
        json_text(json_get(p, "id"), places[nplaces].id, sizeof places[0].id), take(json_get(p, "title"), places[nplaces].title, sizeof places[0].title), take(json_get(p, "who"), places[nplaces].who, sizeof places[0].who);
      api->redraw();
      break;
    case ASK_DECIDE: api->toast(T(gone ? "gone" : yes ? "allowed" : "denied")), looked_at = 0; break;
    case ASK_ANSWER: api->toast(T(gone ? "gone" : "sent")), looked_at = 0; break;
    case ASK_BUILD:
    case ASK_RETRY:
      looked_at = now();  // T3 Code takes a moment to start: looked at too soon, it would be as before
      if (gone) api->toast(T("gone")), is_open(S_THREAD) ? ask_work() : (void)0;
      break;
    case ASK_STOP: looked_at = now(); break;
  }
  pump();
}

// ---------------------------------------------------------------- what the person does

static void on_heard(bool ok, const char *words) {
  touched_at = now();
  if (!ok || !words[0]) return (void)api->play("error.wav"), api->toast(ok ? T("not_heard") : words);
  if (shows(S_CARD)) return answer(-1, words);
  bool fresh = shows(S_SPEAK) && target.place[0];
  if (!(fresh ? ask(ASK_NEW, "new", PAIRS("place", target.place, "text", words), NULL) : ask(ASK_SAY, "say", PAIRS("id", shows(S_SPEAK) ? target.id : thread.id, "text", words), NULL))) return api->toast(T("failed_op"));
  api->play("send.wav");
  if (shows(S_THREAD)) goes_on(), fill_box(), api->redraw();
  else target.sent = true, mode_at = now(), hear_here(), api->redraw();
}

static void speak_to_thread(void) {
  memset(&target, 0, sizeof target);
  memcpy(target.id, thread.id, sizeof target.id), memcpy(target.title, thread.title, sizeof target.title), memcpy(target.who, thread.who, sizeof target.who);
  api->hush(), api->push(S_SPEAK);
}
static void build(void) {
  if (!ask(ASK_BUILD, "build", PAIRS("id", thread.id), NULL)) return api->toast(T("failed_op"));
  api->play("send.wav"), goes_on(), unnotice(thread.id, true);
  if (shows(S_READ)) api->pop();
  else fill_box(), api->redraw();
}

static void on_thread(uint16_t id) {
  if (id == B_TEXT) return thread.state == HAS_PLAN ? api->push(S_READ) : (void)0;
  if (id == B_LEFT) {
    if (!thread.gone && thread.here && thread.state == HAS_PLAN) return speak_to_thread();
    if (thread.gone || thread.state != IS_WORKING) return api->hush(), api->pop();
    if (!ask(ASK_STOP, "stop", PAIRS("id", thread.id), NULL)) return api->toast(T("failed_op"));
    return (void)api->play("stop.wav"), thread.state = IS_STOPPED, thread.at = now(), thread.now[0] = 0, fill_box(), api->redraw();
  }
  if (id != B_RIGHT) return;
  if (thread.state == HAS_PLAN) return build();
  if (thread.state != HAS_FAILED) return speak_to_thread();
  if (!ask(ASK_RETRY, "retry", PAIRS("id", thread.id), NULL)) return api->toast(T("failed_op"));
  api->play("send.wav"), goes_on(), snprintf(thread_text, ROOM, "\1%s", T("tries")), fill_box(), api->redraw();
}

static void on_action(uint16_t screen, uint16_t id) {
  touched_at = now();
  if (screen == S_MAIN) {
    if (id == B_NEW) return api->push(S_NEW);
    if (id >= nworks) return;
    if (works[id].state <= IS_ASKING) return open_card(works[id].id);
    return open_a_thread(works[id].id), api->push(S_THREAD);
  }
  if (screen == S_WAITS && id < nwaits) return waits[id].asks == HAS_PLAN ? open_a_thread(waits[id].id), api->push(S_THREAD) : open_card(waits[id].id);
  if (screen == S_NEW && id < nplaces) {
    memset(&target, 0, sizeof target);
    memcpy(target.place, places[id].id, sizeof target.place), snprintf(target.title, sizeof target.title, "%s", places[id].title), memcpy(target.who, places[id].who, sizeof target.who);
    return api->push(S_SPEAK);
  }
  if (screen == S_THREAD) return on_thread(id);
  if (screen == S_READ && !card.here) return id == B_LEFT ? api->pop(), speak_to_thread() : id == B_RIGHT ? build() : (void)0;
  if (!card.here || card.over) return;
  if (screen == S_CHOOSE) return id == B_YES || id == B_ALWAYS ? decide(true, id == B_ALWAYS) : id == B_NO ? decide(false, false) : (void)0;
  if (screen != S_CARD && screen != S_READ) return;
  if (card.kind == ELSEWHERE) return id == B_TEXT ? api->push(S_READ) : card_over();
  if (card.kind == APPROVAL) {
    if (id == B_TEXT && screen == S_CARD) return card.long_ ? api->push(S_READ) : api->push(S_CHOOSE);
    if (id == B_LEFT) return decide(false, false);
    if (id != B_RIGHT) return;
    if (!card.read && screen == S_CARD) return api->push(S_READ);
    if (!card.read && api->scroll_rest() != 0) return;
    return screen == S_READ && card.always ? api->push(S_CHOOSE) : decide(true, false);
  }
  if (picked >= 0) return;
  if (id == B_RIGHT && card.many && chosen() >= card.least) return answer(-1, NULL);
  int i = id - B_OPTION;
  if (i < 0 || i >= card.n) return;
  if (card.many) card.chosen ^= 1u << i;
  else picked = i, picked_at = now(), hear_here();
  api->redraw();
}

static void on_tap(uint16_t screen) {
  touched_at = now();
  if (screen == S_CARD && card.here && card.over) return api->pop();
  if (screen == S_MAIN && mode == AWAY) offline = false, retry_at = 0, listed = false, set_mode(LOADING), look();
}

// ---------------------------------------------------------------- what moves

static bool hearing(pk_voice_t *v) {
  api->voice(v);
  return v->state == PK_VOICE_LISTENING || v->state == PK_VOICE_HEARING;
}
static void paint_wave(const pk_voice_t *v) {
  const int n = 17, b = dot(3) * 2, high = px(72), y = sc(126, 236);
  if (!pic_room(&strip, sc(220, 420), sc(88, 120)) || !pic_at(&strip, CX - n * b, y - high / 2 - b, 2 * n * b, high + 2 * b, 0)) return;
  static const uint8_t WINDOW[9] = {100, 98, 90, 78, 64, 50, 38, 28, 20};  // the voice comes out of the middle
  for (int i = 0; i < n; i++) {
    int off = i < n / 2 ? n / 2 - i : i - n / 2, level = v->level[PK_VOICE_LEVELS - 1 - off] * WINDOW[off] / 100;
    int tall = (level * high / 100 + b / 2) / b * b;
    if (tall < b) tall = b;
    pic_rect(&strip, CX + (int)(((float)i - (float)n / 2) * (float)b * 1.75f + 1000.5f) - 1000, y - tall / 2, b, tall, v->cancel ? RAISED : BLUE);
  }
}
static void paint_steps(int y) {  // three squares, the one that jumps lit
  int d = dot(3) * 2, on = (int)(since(mode_at) * 4) % 3, jump = px(5);
  if (!pic_room(&strip, sc(220, 420), sc(88, 120)) || !pic_at(&strip, CX - 5 * d, y - d - jump, 10 * d, 2 * d + jump, 0)) return;
  for (int i = 0; i < 3; i++) pic_rect(&strip, CX + (i - 1) * 3 * d - d, y - d - (i == on ? jump : 0), 2 * d, 2 * d, i == on ? BLUE : RAISED);
}
static void moves(int y) {
  paint_steps(y);
  if (strip.w) api->redraw_rows(strip.uy, (int16_t)(un(strip.h) + 2));
}

static void frame_main(void) {
  if (opens != OPEN_NOTHING && listed) {
    open_t what = opens;
    opens = OPEN_NOTHING;
    if (what == OPEN_CARD) return waiting > 1 ? api->push(S_WAITS) : open_card(open_id);
    if (what == OPEN_THREAD) return open_a_thread(open_id), api->push(S_THREAD);
  }
  if (mode == AWAY && now() > retry_at && !nrequests) look(), retry_at = now() + 20000;
  if (mode == LOADING && !nrequests && now() - looked_at > 3000) look();
  // Who works changes by itself: looked at while somebody is there, and now and then after.
  if (mode == LIST && !nrequests && now() - looked_at > (!looked_at ? 0 : now() - touched_at < 60000 ? 12000 : 90000)) look();
  if (mode == LOADING) return moves(sc(128, 232));
  static int64_t minute;
  if (now() / 30000 != minute) minute = now() / 30000, api->redraw();  // "4 min"
}

static void frame(void) {
  if (opens == OPEN_LIST) {
    if (!shows(S_MAIN)) return api->pop();
    opens = OPEN_NOTHING, looked_at = 0, settle();
  }
  hear_here();
  if (shows(S_MAIN)) return frame_main();
  pk_voice_t v;
  if (hearing(&v)) {
    if (!heard_at) heard_at = mode_at = now();
    if (v.state == PK_VOICE_LISTENING) paint_wave(&v);
    else paint_steps(sc(126, 236));
    return api->redraw();
  }
  if (heard_at) heard_at = 0, strip.w = 0, api->redraw();
  if (shows(S_CARD)) {
    if (picked >= 0 && now() - picked_at > 260) {
      int i = picked;
      picked = -1, answer(i, NULL);
    }
    if (!card.here) return moves(sc(128, 232));
    if (card.over && now() - mode_at > 350) return waits_here = false, api->pop();
  } else if (shows(S_THREAD)) {
    if (!thread.here) return moves(sc(106, 205));
    if (thread.state == IS_WORKING && !thread.gone && !nrequests && now() - looked_at > 10000) looked_at = now(), ask_work();
  } else if (shows(S_READ)) {
    if (card.here && !card.read && since(mode_at) > .3f && api->scroll_rest() == 0) card.read = true, api->redraw();
  } else if ((shows(S_WAITS) && !waits_here) || (shows(S_NEW) && !places_here) || (shows(S_SPEAK) && target.sent)) moves(sc(130, 236));
}

// ---------------------------------------------------------------- drawing

static void write_(pk_size_t size, int x, int y, pk_align_t align, pk_color_t color, const char *text) {
  api->text(size, (int16_t)un(x), (int16_t)un(y), align, color, text);
}
static void middle(pk_size_t size, int square, int round_, pk_color_t color, const char *text) {
  char fits[160];
  int y = sc(square, round_);
  write_(size, CX, y, PK_ALIGN_CENTER, color, words_fit(fits, sizeof fits, size, width_at(y - px(16), y + px(4), -4), text));
}
static void plate(rect_t r, pk_color_t color, pk_color_t held, uint16_t id) {
  bool on = id != 0xFFFF && api->area((int16_t)un(r.x), (int16_t)un(r.y), (int16_t)un(r.w), (int16_t)un(r.h), id);
  api->rect((int16_t)un(r.x), (int16_t)un(r.y), (int16_t)un(r.w), (int16_t)un(r.h), true, on ? held : color);
}
static void button(rect_t r, const char *label, bool main, bool on, uint16_t id) {
  plate(r, main && on ? BLUE : PLATE, RAISED, on ? id : 0xFFFF);
  write_(PK_SIZE_LEAD, r.x + r.w / 2, r.y + r.h / 2 + px(7), PK_ALIGN_CENTER, on ? PAPER : DIM, label);
}
static void buttons(const char *left, const char *right, bool main, bool on) {
  rect_t r = area_at(sc(167, 318), px(61));
  if (!right) return button(r, left, main, on, B_RIGHT);
  int bw = (r.w - px(8)) / 2;
  button((rect_t){r.x, r.y, bw, r.h}, left, false, true, B_LEFT);
  button((rect_t){r.x + r.w - bw, r.y, bw, r.h}, right, main, on, B_RIGHT);
}
static void square(int x, int y, pk_color_t color) { api->rect((int16_t)un(x), (int16_t)un(y), 9, 9, false, color); }

// The state in its color, then what it is about, as on T3 Code's list.
static void draw_state(pk_color_t color, const char *state) {
  int y = sc(21, 58);
  if (!ROUND) return square(sc(12, 0), y - px(9), color), write_(PK_SIZE_LABEL, sc(28, 0), y, PK_ALIGN_LEFT, color, state);
  int wide = px(api->text_width(PK_SIZE_LABEL, state) + 16), x = CX - wide / 2;
  square(x, y - px(9), color), write_(PK_SIZE_LABEL, x + px(16), y, PK_ALIGN_LEFT, color, state);
}
static void draw_head(pk_color_t color, const char *state, const char *title) {
  char text[128];
  int y = sc(42, 92);
  draw_state(color, state);
  words_fit(text, sizeof text, PK_SIZE_LEAD, width_at(y - px(16), y + px(4), -2), title);
  write_(PK_SIZE_LEAD, ROUND ? CX : sc(12, 0), y, ROUND ? PK_ALIGN_CENTER : PK_ALIGN_LEFT, PAPER, text);
}

// A row of a list that scrolls: on the round board, as wide as the glass is where it is now.
#define STEP (px(61) + px(6))
static rect_t row_at(int y, int h, int at, int top) {
  rect_t r = {sc(12, 0), y, sc(216, 0), h};
  if (!ROUND) return r;
  int seen = y - px(at), from = seen < top ? top : seen, foot = from + h > H - sc(0, 36) ? H - sc(0, 36) : from + h;
  r.w = px(width_at(foot - h, foot, 0)), r.x = CX - r.w / 2;
  return r;
}
static void draw_row(int y, int at, uint16_t id, const char *title, const char *note, pk_color_t color) {
  char text[128];
  int h = px(61);
  rect_t r = row_at(y, h, at, sc(0, 100));
  plate(r, PLATE, RAISED, id);
  if (id == B_NEW) {
    api->icon("plus", (int16_t)un(r.x + px(10)), (int16_t)un(y + h / 2 - px(9)), 2, PAPER);
    return write_(PK_SIZE_STRONG, r.x + px(36), y + h / 2 + px(6), PK_ALIGN_LEFT, PAPER, words_fit(text, sizeof text, PK_SIZE_STRONG, (int16_t)(un(r.w) - 48), title));
  }
  write_(PK_SIZE_STRONG, r.x + px(14), y + h / 2 - px(4), PK_ALIGN_LEFT, PAPER, words_fit(text, sizeof text, PK_SIZE_STRONG, (int16_t)(un(r.w) - 26), title));
  square(r.x + px(14), y + h / 2 + px(6), color);
  write_(PK_SIZE_LABEL, r.x + px(30), y + h / 2 + px(15), PK_ALIGN_LEFT, color, words_fit(text, sizeof text, PK_SIZE_LABEL, (int16_t)(un(r.w) - 42), note));
}
static int list_from(int top, int n) { return api->scroll((int16_t)un(top), (int16_t)un(H), (int16_t)un(n * STEP + sc(8, 90))); }

static void state_words(state_t s, int seconds, char *out, size_t room) {
  char for_[24];
  if (seconds < 0) return (void)snprintf(out, room, "%s", T(STATES[s]));
  span_text(seconds, for_, sizeof for_), snprintf(out, room, "%s, %s", T(STATES[s]), for_);
}

static void draw_threads(int page) {
  char note[80];
  int top = sc(56, 118), n = 0, k = 0;
  for (int i = 0; i < nworks; i++) n += works[i].place == page;
  int at = page == cur ? list_from(top, n + 1) : 0;  // beside, during a swipe: from its beginning
  for (int i = 0; i < nworks; i++) {
    const work_t *w = &works[i];
    if (w->place != page) continue;
    state_words(w->state, w->state == IS_WORKING ? (int)((now() - w->at) / 1000) : -1, note, sizeof note);
    draw_row(top + k++ * STEP, at, (uint16_t)(B_ROW + i), w->title, note, color_for(w->state));
  }
  draw_row(top + n * STEP, at, B_NEW, T("new"), "", PAPER);
  if (page == cur) api->scroll_end();
}
static void arrow(int x, int y, int way) {  // there is another project that way
  for (int i = 0; i < 5; i++) api->rect((int16_t)(un(x) + way * (i < 3 ? i : 4 - i) * 3), (int16_t)(un(y) + i * 3), 3, 3, false, DIM);
}

static void draw_main(int page) {
  if (mode == LOADING) return pic_show(&strip), api->status(), middle(PK_SIZE_BODY, 170, 300, SILVER, T("looking"));
  if (mode == AWAY) {
    api->status(), middle(PK_SIZE_DISPLAY, 96, 176, PAPER, T("away_a")), middle(PK_SIZE_DISPLAY, 119, 216, PAPER, T("away_b"));
    if (away_why[0]) api->paragraph(PK_SIZE_BODY, (int16_t)un(sc(150, 268)), 2, SILVER, away_why);
    else middle(PK_SIZE_BODY, 150, 268, SILVER, T("away_1")), middle(PK_SIZE_BODY, 170, 296, SILVER, T("away_2"));
    return middle(PK_SIZE_SMALL, 210, 352, DIM, T("away_3"));
  }
  if (page < 0 || page >= npages) return;
  draw_threads(page);
  api->fixed(true), api->status();
  char name[80];
  int y = sc(46, 100), wide = width_at(y - px(16), y + px(4), 18);
  words_fit(name, sizeof name, PK_SIZE_LEAD, (int16_t)wide, pages[cur]);
  write_(PK_SIZE_LEAD, CX, y, PK_ALIGN_CENTER, PAPER, name);
  int half = px(api->text_width(PK_SIZE_LEAD, name) / 2 + 12);
  if (cur) arrow(CX - half, y - px(13), -1);
  if (cur < npages - 1) arrow(CX + half - px(3), y - px(13), 1);
  api->fixed(false);
}

static void draw_box(rect_t r, bool scrolls, uint16_t id) {
  char line[256];
  int step = STEP_OF(box.size), y = un(r.y), h = un(r.h), all = box.n * step + 4, at = 0, view = h - 12;
  plate(r, PLATE, RAISED, id);
  if (scrolls) at = api->scroll((int16_t)(y + 6), (int16_t)(y + 6 + view), (int16_t)all);
  int fits = scrolls ? box.n : view / step;
  for (int i = 0; i < box.n && i < fits; i++) {
    if (scrolls && ((i + 1) * step < at || i * step > at + view)) continue;
    int base = y + 6 + 17 + i * step;
    words_line(&box, i, line, sizeof line);
    api->text(box.size, (int16_t)(un(r.x) + 14), (int16_t)base, PK_ALIGN_LEFT, box.tone[i] == 2 ? WORKING : box.tone[i] ? SILVER : PAPER, line);
    if (!shows(S_THREAD) || thread.state != IS_DONE || !thread.files || !box.whole || i != box.n - 1) continue;
    snprintf(line, sizeof line, "–%d", thread.minus);
    int x = un(r.x + r.w) - 16;
    api->text(PK_SIZE_STRONG, (int16_t)x, (int16_t)base, PK_ALIGN_RIGHT, BAD, line), x -= api->text_width(PK_SIZE_STRONG, line) + 12;
    snprintf(line, sizeof line, "+%d", thread.plus), api->text(PK_SIZE_STRONG, (int16_t)x, (int16_t)base, PK_ALIGN_RIGHT, DONE, line);
  }
  if (!scrolls) return;
  api->scroll_end();
  if (all <= view) return;
  int bar = h - 20, part = bar * view / all < 10 ? 10 : bar * view / all, to = (bar - part) * at / (all - view);
  api->rect((int16_t)(un(r.x + r.w) - 9), (int16_t)(y + 10 + to), 3, (int16_t)part, false, SILVER);
}

static bool draw_hearing(const char *title) {
  pk_voice_t v;
  char note[64];
  if (!hearing(&v)) return false;
  api->status(), middle(PK_SIZE_LEAD, 66, 128, PAPER, title), pic_show(&strip);
  if (v.state != PK_VOICE_LISTENING) return middle(PK_SIZE_LEAD, 196, 350, PAPER, T("hearing")), true;
  snprintf(note, sizeof note, T("sends_in"), v.left_s);
  middle(PK_SIZE_LEAD, 196, 350, PAPER, T("listening"));
  middle(PK_SIZE_BODY, 217, 380, SILVER, v.cancel ? T("let_go_cancel") : v.left_s <= 10 ? note : T("let_go_send"));
  return true;
}

static void draw_thread(void) {
  char state[80];
  if (draw_hearing(thread.title)) return;
  state_words(thread.state, thread.state == IS_WORKING ? (int)((now() - thread.at) / 1000) : thread.state == IS_DONE && thread.took ? thread.took : -1, state, sizeof state);
  draw_head(color_for(thread.state), state, thread.title);
  if (!thread.here) return pic_show(&strip);
  if (thread.gone) return middle(PK_SIZE_LEAD, 112, 216, PAPER, T("gone_thread")), buttons(T("close"), T("ok"), true, true);
  if (thread.state == HAS_PLAN) {
    draw_box(LOW_BOX, false, B_TEXT), middle(PK_SIZE_SMALL, 160, 293, DIM, T("read_all"));
    return buttons(T("change"), T("build"), true, true);
  }
  draw_box(TALL_BOX, true, 0xFFFF);
  buttons(T(thread.state == IS_WORKING ? "stop" : "close"), T(thread.state == HAS_FAILED ? "retry" : "speak"), true, true);
}

static void draw_option(rect_t r, int i, uint16_t id) {
  char line[256];
  int x = r.x + px(card.many ? 44 : 16), mid = r.y + r.h / 2, n = card.choice[i].lines;
  plate(r, picked == i ? BLUE : PLATE, RAISED, id);
  if (card.many) api->rect((int16_t)un(r.x + px(14)), (int16_t)un(mid - px(9)), 18, 18, false, card.chosen >> i & 1 ? BLUE : RAISED);
  if (n == 1 && card.choice[i].note[0] && !card.many) {
    write_(PK_SIZE_STRONG, x, mid - px(4), PK_ALIGN_LEFT, PAPER, card.choice[i].text);
    return write_(PK_SIZE_SMALL, x, mid + px(15), PK_ALIGN_LEFT, picked == i ? PAPER : SILVER, words_fit(line, sizeof line, PK_SIZE_SMALL, (int16_t)(un(r.x + r.w - x) - 12), card.choice[i].note));
  }
  option.s = card.choice[i].text;
  if (n > 1) words_cut(&option, PK_SIZE_STRONG, option_wide());
  for (int k = 0; k < n; k++) {
    if (n > 1) words_line(&option, k, line, sizeof line);
    write_(PK_SIZE_STRONG, x, mid + px(6) + (2 * k - n + 1) * px(10), PK_ALIGN_LEFT, PAPER, n > 1 ? line : option.s);
  }
}

static void draw_question(void) {
  char line[256], note[64];
  int step = 23, top = sc(26, 66), foot = card.many ? sc(163, 312) : H, gap = px(card.many ? 5 : 6), tall = 0;
  for (int i = 0; i < card.n; i++) tall += option_tall(i) + gap;
  int first = card.n ? (card.many ? sc(54, 112) : sc(54, 116)) : 0, from = top + px((head.n - 1) * step) + (first ? first - top : px(40));
  int content = from - top + tall + (card.free ? px(34) : 0) + (card.many ? 0 : sc(0, 60));
  int at = api->scroll((int16_t)un(top), (int16_t)un(foot), (int16_t)un(content));
  for (int i = 0; i < head.n; i++) words_line(&head, i, line, sizeof line), api->text(PK_SIZE_LEAD, (int16_t)un(ROUND ? CX : sc(12, 0)), (int16_t)(un(sc(42, 92)) + i * step), ROUND ? PK_ALIGN_CENTER : PK_ALIGN_LEFT, PAPER, line);
  int y = from;
  for (int i = 0; i < card.n; i++) {
    int h = option_tall(i);
    draw_option(row_at(y, h, at, sc(0, 112)), i, (uint16_t)(B_OPTION + i)), y += h + gap;
  }
  if (card.free) write_(card.n ? PK_SIZE_SMALL : PK_SIZE_BODY, CX, y + px(card.n ? 20 : 40), PK_ALIGN_CENTER, card.n ? DIM : SILVER, T(card.n ? "or_speak" : "hold_screen"));
  api->scroll_end();
  if (card.of > 1) snprintf(note, sizeof note, T("asks_of"), card.at + 1, card.of);
  else if (card.many && card.least > 1) snprintf(note, sizeof note, T("choose_least"), card.least);
  else snprintf(note, sizeof note, "%s", T(card.many ? "choose_many" : "asks"));
  draw_state(ASKS, note);
  if (card.many) buttons(T("send"), NULL, true, chosen() >= card.least);
}

static void draw_card(void) {
  if (draw_hearing(card.title)) return;
  if (!card.here) return pic_show(&strip);
  if (card.over) return;
  if (card.kind == QUESTION) return draw_question();
  draw_head(APPROVE, T("waits"), card.title);
  bool opens_ = card.long_ || (card.kind == APPROVAL && card.always);
  draw_box(LOW_BOX, false, opens_ ? B_TEXT : 0xFFFF);
  if (card.bare && !card.long_) middle(PK_SIZE_SMALL, 160, 293, SILVER, T("bare"));
  else if (opens_) middle(PK_SIZE_SMALL, 160, 293, DIM, T(card.long_ ? "see_all" : "more_ways"));
  if (card.kind == ELSEWHERE) return buttons(T("ok"), NULL, true, true);
  buttons(T("deny"), T(card.read ? "allow" : "read"), true, true);
}

static void draw_choose(void) {
  if (!card.here || card.over) return;
  draw_head(APPROVE, T("waits"), card.first);
  int h = px(61), y = sc(48, 110), n = 0;
  button(area_at(y, h), T("allow"), true, true, B_YES);
  if (card.always) n++, button(area_at(y + n * (h + px(3)), h), T("always"), false, true, B_ALWAYS);
  n++, button(area_at(y + n * (h + px(3)), h), T("deny"), false, true, B_NO);
}

// All that is accepted, and only at its end the way to accept it. Or a plan.
static void draw_read(void) {
  if (card.here && card.over) return;
  draw_box(READ_BOX, true, 0xFFFF);
  if (!card.here) buttons(T("change"), T("build"), true, true);
  else if (card.kind == APPROVAL) buttons(T("deny"), T(card.always ? "answer" : "allow"), true, card.read);
  else buttons(T("ok"), NULL, true, true);
  api->title(T(card.here ? "read_title" : "plan"));
}

static void draw_waits(void) {
  char title[64];
  if (!waits_here) pic_show(&strip);
  else {
    int top = sc(72, 122), at = list_from(top, nwaits);
    for (int i = 0; i < nwaits; i++) draw_row(top + i * STEP, at, (uint16_t)i, waits[i].title, T(STATES[waits[i].asks]), color_for(waits[i].asks));
    api->scroll_end();
  }
  int n = waits_here ? nwaits : waiting;
  snprintf(title, sizeof title, T(n == 1 ? "one_waits" : "many_wait"), n);
  api->fixed(true), api->status();
  if (n) middle(PK_SIZE_HEAD, 56, 100, PAPER, title);
  api->fixed(false);
}
static void draw_new(void) {
  if (!places_here) pic_show(&strip);
  else if (!nplaces) api->paragraph(PK_SIZE_BODY, (int16_t)un(sc(110, 200)), 4, SILVER, T(no_model ? "no_model" : "no_places"));
  else {
    int top = sc(72, 122), at = list_from(top, nplaces);
    for (int i = 0; i < nplaces; i++) draw_row(top + i * STEP, at, (uint16_t)i, places[i].title, places[i].who, SILVER);
    write_(PK_SIZE_BODY, CX, top + nplaces * STEP + px(20), PK_ALIGN_CENTER, SILVER, T("touch_speak"));
    api->scroll_end();
  }
  api->fixed(true), middle(PK_SIZE_HEAD, 56, 100, PAPER, T("new")), api->status(), api->fixed(false);
}
#define MIC 5
static void draw_speak(void) {
  char note[64];
  if (draw_hearing(target.title)) return;
  api->status(), middle(PK_SIZE_LEAD, 66, 128, PAPER, target.title);
  if (target.sent) return pic_show(&strip), middle(PK_SIZE_LEAD, 196, 350, PAPER, T(target.place[0] ? "creating" : "sent"));
  api->icon("mic", (int16_t)(un(CX) - 9 * MIC / 2), (int16_t)un(sc(92, 172)), MIC, PAPER);
  middle(PK_SIZE_LEAD, 176, 312, PAPER, T("hold_screen"));
  snprintf(note, sizeof note, T("task"), target.who);
  if (target.who[0]) middle(PK_SIZE_BODY, 200, 344, SILVER, note);
}

// ---------------------------------------------------------------- events

static void opened(uint16_t s) {
  if (!nup) scene_measure(), api->timer(T_FRAME, FRAME_MS, true);
  if (nup < 8) up[nup++] = s;
  strip.w = 0;
  if (s == S_MAIN) api->pages(S_MAIN, npages ? npages : 1, cur), looked_at = 0, settle(), look();
  else {
    mode_at = now();
    if (s == S_THREAD) {
      looked_at = now();
      if (!thread.here) ask_work();
      else {
        fill_box();
        if (thread.mine && thread.state == IS_DONE) speak(thread_text);
        else api->play(thread.state == HAS_FAILED ? "error.wav" : "done.wav");
        if (thread.state == HAS_FAILED) ask_work();  // it may have waited a while to come here, and the time that it tells is of when it left
      }
    } else if (s == S_WAITS) waits_here = false, ask(ASK_WAITS, "waiting", NULL, NULL);
    else if (s == S_NEW) places_here = false, ask(ASK_PLACES, "places", NULL, NULL);
    else fill_box();
  }
  hear_here(), frame(), api->redraw();
}
static void closed(uint16_t s) {
  if (nup) nup--;
  strip.w = 0;
  if (s == S_CARD) {
    drop_card();
    if (shows(S_WAITS)) waits_here = false, mode_at = now(), ask(ASK_WAITS, "waiting", NULL, NULL);
    if (shows(S_THREAD)) ask_work();
  }
  if (!nup) return api->timer_stop(T_FRAME), pic_drop(&strip), (void)(opens = OPEN_NOTHING);
  if (shows(S_MAIN)) looked_at = 0, settle();
  else if (!(shows(S_CARD) && card.over)) box.n = 0, fill_box();
  if (s == S_CHOOSE && card.over && shows(S_READ)) return api->pop();
  hear_here(), api->redraw();
}

static bool init(const pk_api_t *a) {
  api = a;
  return true;
}

// The screen stays lit while somebody works for the person: only a change is told.
static bool told_busy;
static void tell_busy(void) {
  bool works_on = false;
  for (int i = 0; works && i < nworks; i++) works_on |= works[i].state == IS_WORKING;
  if (works_on != told_busy) api->busy(told_busy = works_on);
}

static void on_event(const pk_event_t *ev) {
  switch (ev->kind) {
    case PK_EV_START:
      works = api->alloc(WORKS * sizeof *works), places = api->alloc(PLACES * sizeof *places), waits = api->alloc(WORKS * sizeof *waits), pages = api->alloc(WORKS * sizeof *pages);
      requests = api->alloc(REQUESTS * sizeof *requests), told = api->alloc(TOLD * sizeof *told), head_text = api->alloc(1200);
      box_text = api->alloc(ROOM), card_text = api->alloc(ROOM), thread_text = api->alloc(ROOM);
      api->sound_for(PK_WHEN_TOUCH, ""), api->sound_for(PK_WHEN_LISTEN, "record.wav");
      scene_measure();
      break;
    case PK_EV_STOP: pic_drop(&strip), drop_card(), nrequests = ntold = nworks = npages = 0, asking = listed = false; break;
    case PK_EV_OPEN: opened(ev->screen); break;
    case PK_EV_CLOSE: closed(ev->screen); break;
    case PK_EV_DRAW:
      switch (ev->screen) {
        case S_MAIN: draw_main(ev->id); break;
        case S_THREAD: draw_thread(); break;
        case S_CARD: draw_card(); break;
        case S_CHOOSE: draw_choose(); break;
        case S_READ: draw_read(); break;
        case S_WAITS: draw_waits(); break;
        case S_NEW: draw_new(); break;
        case S_SPEAK: draw_speak(); break;
        default: break;
      }
      break;
    case PK_EV_PAGE:
      touched_at = now();
      if (ev->id < npages) cur = ev->id;
      api->scroll_to(0, true), api->redraw();
      break;
    case PK_EV_ACTION: on_action(ev->screen, ev->id); break;
    case PK_EV_TAP: on_tap(ev->screen); break;
    case PK_EV_TIMER: ev->id == T_FRAME ? frame() : pump(); break;
    case PK_EV_HEARD: on_heard(!ev->id, ev->data); break;
    case PK_EV_ANSWER: on_answer(!ev->id, ev->data); break;
    case PK_EV_MESSAGE: on_message(ev->data); break;
    case PK_EV_NOTICE: on_notice(ev->data, ev->id); break;
    case PK_EV_LANGUAGE: api->redraw(); break;
    default: break;
  }
  if (ev->kind == PK_EV_STOP) told_busy = false;  // the core forgets it too
  else tell_busy();
}

PK_PLUGIN(init, on_event)
