// SPDX-License-Identifier: Apache-2.0
// Orca's agents and bots on the gadget: who works, who waits, what they ask, and talking to them. The screens are the approved
// ones of design/orca.py; the mascots are Orca's own.
//
// The platform's side is translator.js: `ask` lists, says and decides; what happens in Orca comes as messages.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "face.h"
#include "json.h"
#include "num.h"
#include "scene.h"
#include "words.h"

const pk_api_t *api;

enum { S_MAIN, S_WORK, S_CARD, S_READ, S_WAITS, S_NEW, S_SPEAK };  // its screens
enum { T_FRAME = 1, T_ASK };                                        // its timers
enum { B_ROW = 0, B_OPTION = 32, B_LEFT = 100, B_RIGHT, B_TEXT, B_NEW, B_AGENTS, B_BOTS };  // its buttons
#define FRAME_MS 40
#define WORKS 16
#define BOTS 16
#define PLACES 16
#define CHOICES 8
#define TEXT_MAX 2800
#define ANSWERS_MAX 1500  // of a card, together, in what one request takes
#define FREE_MS 15000     // after the last touch, who needs the person may take the screen
#define T(key) api->t(key)

#define SKY 0xB3DBF4
#define WHITE PK_RGB(240, 240, 240)
#define WAIT PK_RGB(245, 181, 68)
#define DONE PK_RGB(74, 222, 128)
#define BAD PK_RGB(255, 101, 104)
#define PAPER api->tone(PK_TONE_PAPER)
#define SILVER api->tone(PK_TONE_SILVER)
#define DIM api->tone(PK_TONE_DIM)
#define PLATE api->tone(PK_TONE_GRAPHITE)
#define RAISED api->tone(PK_TONE_RAISED)

// ---------------------------------------------------------------- what it knows

typedef enum { WORKS_NOW, WAITS, IS_DONE, IS_STOPPED } state_t;
typedef struct { char id[104], title[64], who[24]; state_t state; int64_t at; } work_t;
typedef enum { CALM, THINKS, ANSWERED } does_t;
typedef struct {
  char id[40], name[40], face[6];
  uint32_t color;
  state_t state;
  does_t does;     // of what the person asked it here
  int64_t since;
  char note[40];   // THINKS: with what
  char *text;      // ANSWERED: what it said, waiting for the person
} bot_t;
typedef struct { char id[40], title[48], who[24]; } place_t;

typedef enum { APPROVAL, QUESTION, ELSEWHERE } kind_t;
static struct {                          // the one on the screen
  bool here, over, read, many, free, long_;
  kind_t kind;
  char id[72], work[104], bot[40], title[64], who[24], does[8], tool[48];
  char *raw, *answers;                   // QUESTION: as it came, and what was answered so far
  int at, of, n;
  char choice[CHOICES][204];
  unsigned chosen;
} card;
static struct {                          // S_WORK
  bool here, gone, chat, mine, more;
  char id[104], bot[40], title[64], who[24];
  state_t state;
  int64_t at;
  int took;
} work;
static struct { char id[104], place[40], title[64], who[24]; bool sent; } target;  // S_SPEAK: a work, or a project for a new one
typedef struct { char nid[12], work[104], bot[40], card[72]; } told_t;              // a notice: what it is about
#define TOLD 12
static told_t *told;
static int ntold;
static uint32_t serial;

static work_t *works;
static bot_t *bots;
static place_t *places;
static struct { char id[104], title[64], asks[10]; } *waits;
static int nworks, nbots, nplaces, nwaits, waiting;
static bool places_here, waits_here;
static int npages(void) { return nbots ? 1 + nbots : 2; }  // with no bots, a page that says so
static int cur;  // the page of the main screen: 0 the agents, then each bot

typedef enum { LOADING, HOME, LISTENING, THINKING, REPLY, AWAY } show_t;
static show_t mode;
static int64_t mode_at, touched_at = -FREE_MS, looked_at, retry_at, quiet_at;
static int retry_s = 5;
static bool listed, speaks, offline;
static int said;
static char away_why[120];

typedef enum { ASK_HOME, ASK_WORK, ASK_CARD, ASK_WAITS, ASK_SAY, ASK_STOP, ASK_DECIDE, ASK_ANSWER, ASK_PLACES, ASK_NEW } ask_t;
typedef struct { ask_t what; bool yes; char about[104]; char body[2048]; } request_t;
#define REQUESTS 4
static request_t *requests;
static int nrequests;
static bool asking;

static uint16_t up[8];  // the screens that are open, the last one on top
static int nup;
static words_t box, head;     // the text of a work, a card or an answer, and a title over it
static char *box_text, *head_text, scratch[TEXT_MAX + 80];
static int64_t heard_at, picked_at;
static int picked = -1;
static char open_work[104], open_bot[40];  // what a notice opens
static int opens = -1;

static int64_t now(void) { return api->now_ms(); }
static float since(int64_t at) { return (float)(int32_t)(now() - at) / 1000.0f; }
static bool shows(uint16_t s) { return nup && up[nup - 1] == s; }
static bool is_open(uint16_t s) {
  for (int i = 0; i < nup; i++)
    if (up[i] == s) return true;
  return false;
}
static bot_t *me(void) { return cur > 0 && cur <= nbots ? &bots[cur - 1] : NULL; }
static bot_t *bot_of(const char *id) {
  for (int i = 0; i < nbots && id[0]; i++)
    if (!strcmp(bots[i].id, id)) return &bots[i];
  return NULL;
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

// {"op":"<op>", then up to three texts under their keys, then what is already JSON.
static bool ask(ask_t what, const char *op, const char *const pairs[6], const char *more) {
  if (nrequests == REQUESTS) return false;
  request_t *r = &requests[nrequests++];
  size_t room = sizeof r->body, n = (size_t)snprintf(r->body, room, "{\"op\":\"%s\"", op);
  r->what = what, r->yes = false, r->about[0] = 0;
  for (int i = 0; i < 6 && pairs && pairs[i]; i += 2) {
    if (!pairs[i + 1][0]) continue;
    if (!r->about[0]) snprintf(r->about, sizeof r->about, "%s", pairs[i + 1]);
    n += (size_t)snprintf(r->body + n, room - n, ",\"%s\":\"", pairs[i]);
    n += json_quote(r->body + n, room - n - 4, pairs[i + 1]), r->body[n++] = '"', r->body[n] = 0;
  }
  size_t extra = more ? strlen(more) : 0;
  if (n + extra + 2 > room) return nrequests--, false;
  if (extra) memcpy(r->body + n, more, extra), n += extra;
  memcpy(r->body + n, "}", 2);
  pump();
  return true;
}
#define PAIRS(...) (const char *const[6]){__VA_ARGS__}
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
  return json_is(value, "works") ? WORKS_NOW : json_is(value, "waits") ? WAITS : json_is(value, "stopped") ? IS_STOPPED : IS_DONE;
}

// ---------------------------------------------------------------- pictures

static face_t big, small, around[2];  // who talks, who is in a header, and the ones beside who is here
static face_t home;                   // who is here
static pic_t stage, strip, logo;
static int home_side(void) { return sc(104, 184); }
static int talk_side(void) { return sc(132, 230); }
static int head_side(void) { return sc(48, 74); }

static void drop_all(void) {
  face_drop(&big), face_drop(&small), face_drop(&home), face_drop(&around[0]), face_drop(&around[1]);
  pic_drop(&stage), pic_drop(&strip), pic_drop(&logo);
}
static bool face_for(face_t *f, const bot_t *b, int side, int ms) { return face_is(f, b->face, side, b->color) && face_read(f, ms); }

// The face of who is on a page at home, if it is ready or was beside.
static face_t *home_face(int page) {
  const bot_t *b = &bots[page - 1];
  face_t *all[3] = {&home, &around[0], &around[1]};
  for (int i = 0; i < 3; i++)
    if (all[i]->ready && all[i]->side == home_side() && !strcmp(all[i]->name, b->face) && all[i]->ground == color_of(b->color)) return all[i];
  return NULL;
}
static void turn_page(int page) {  // who was beside comes to the middle, and the other way around
  if (page > 0 && page <= nbots) {
    face_t *f = home_face(page);
    if (f && f != &home) {
      face_t t = home;
      home = *f, *f = t;
    }
  }
  cur = page;
}

// Its eyes shut for a moment, now and then, each one in its own time.
static bool blinks(const char *id) {
  uint32_t seed = 7;
  for (const char *c = id; *c; c++) seed = seed * 31 + (uint8_t)*c;
  int64_t t = now() + seed % 3000;
  int part = (int)(t % 3700);
  return part < 130 || ((t / 3700) % 3 == 1 && part > 260 && part < 380);
}

// ---------------------------------------------------------------- where it is

static void hear_here(void) {
  bool can = shows(S_MAIN) ? me() && mode != LOADING && mode != AWAY : shows(S_SPEAK) ? !target.sent : shows(S_WORK) ? work.here && work.chat && !work.gone : shows(S_CARD) && card.here && !card.over && card.kind == QUESTION && card.free && picked < 0;
  api->listen(can);
}
static void set_mode(show_t m) {
  mode = m, mode_at = now(), stage.w = strip.w = 0;
  hear_here(), api->redraw();
}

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
#define BODY_BOX area_at(sc(54, 124), sc(102, 176))
#define CARD_BOX area_at(sc(54, 124), sc(80, 134))
#define READ_BOX area_at(sc(40, 98), sc(188, 270))

static void cut_box(const char *text, rect_t r) {
  if (text != box_text) snprintf(box_text, TEXT_MAX + 80, "%s", text);
  box.s = box_text, words_cut(&box, PK_SIZE_BODY, (int16_t)(un(r.w) - 32)), api->scroll_to(0, true);
}

static void speak(const char *text, const char *who) {
  said = 0, speaks = who ? api->say_as(text, who) : api->say(text);
  if (!speaks) api->play("done.wav");
  quiet_at = speaks ? 0 : now() + 2500 + (int)strlen(text) * 55;
}

static void start_reply(bot_t *b) {
  snprintf(box_text, TEXT_MAX + 80, "%s", b->text);
  box.s = box_text, words_cut(&box, PK_SIZE_STRONG, width_at(sc(172, 316), sc(220, 392), 4)), api->scroll_to(0, true);
  b->does = CALM, api->free(b->text), b->text = NULL;
  api->notice_over(b->id);
  set_mode(REPLY), speak(box_text, b->id);
}
static void settle(void) {
  bot_t *b = me();
  if (offline) set_mode(AWAY);
  else if (!listed) set_mode(LOADING);
  else if (b && b->does == ANSWERED && b->text && shows(S_MAIN)) start_reply(b);
  else set_mode(b && b->does == THINKS ? THINKING : HOME);
}

static void bot_gone(bot_t *b) { api->free(b->text), memset(b, 0, sizeof *b); }

static void took_home(const char *data) {
  char id[40], here[40] = "", color[10];
  if (me()) snprintf(here, sizeof here, "%s", me()->id);
  nworks = waiting = 0;
  for (const char *w = json_first(json_get(data, "works")); w && nworks < WORKS; w = json_next(w)) {
    work_t *k = &works[nworks++];
    json_text(json_get(w, "id"), k->id, sizeof k->id);
    take(json_get(w, "title"), k->title, sizeof k->title), take(json_get(w, "who"), k->who, sizeof k->who);
    k->state = state_of(json_get(w, "state")), k->at = now() - (int64_t)number(json_get(w, "for")) * 1000;
    waiting += k->state == WAITS;
  }
  static bot_t was[BOTS];
  int before = nbots;
  memcpy(was, bots, sizeof was), memset(bots, 0, BOTS * sizeof *bots), nbots = 0;
  for (const char *v = json_first(json_get(data, "bots")); v && nbots < BOTS; v = json_next(v)) {
    bot_t *b = &bots[nbots++];
    json_text(json_get(v, "id"), id, sizeof id);
    for (int i = 0; i < before; i++)
      if (!strcmp(was[i].id, id)) *b = was[i], was[i].text = NULL, was[i].id[0] = 0;
    memcpy(b->id, id, sizeof id);
    take(json_get(v, "name"), b->name, sizeof b->name), json_text(json_get(v, "face"), b->face, sizeof b->face);
    b->color = json_text(json_get(v, "color"), color, sizeof color) == 7 ? (uint32_t)strtol(color + 1, NULL, 16) : SKY;
    b->state = state_of(json_get(v, "state")), waiting += b->state == WAITS;
    if (b->state == WAITS && b->does == THINKS) b->does = CALM;
  }
  for (int i = 0; i < before; i++) bot_gone(&was[i]);
  bool first = !listed;
  listed = true, offline = false, retry_s = 5;
  int at = cur >= npages() ? npages() - 1 : cur;
  for (int i = 0; i < nbots && here[0]; i++)
    if (!strcmp(bots[i].id, here)) at = i + 1;
  if (first && opens < 0) at = nworks || !nbots ? 0 : 1;
  if (open_bot[0] && bot_of(open_bot)) at = (int)(bot_of(open_bot) - bots) + 1, open_bot[0] = 0;
  cur = at, api->pages(S_MAIN, npages(), cur);
  if (mode == LOADING || mode == AWAY || (mode == THINKING && me() && me()->does == CALM)) settle();
  api->redraw();
}

static void gone_away(const char *why) {
  offline = true, retry_at = now() + retry_s * 1000, retry_s = retry_s < 40 ? retry_s * 2 : 60;
  snprintf(away_why, sizeof away_why, "%s", why ? why : "");
  if (mode != AWAY) set_mode(AWAY);
  api->redraw();
}

// ---------------------------------------------------------------- a work and its words

static void open_a_work(const char *id, const char *bot, const char *title, const char *who, state_t state) {
  memset(&work, 0, sizeof work);
  snprintf(work.id, sizeof work.id, "%s", id), snprintf(work.bot, sizeof work.bot, "%s", bot);
  snprintf(work.title, sizeof work.title, "%s", title), snprintf(work.who, sizeof work.who, "%s", who);
  work.state = state, work.at = now(), box.n = 0;
}
static void ask_work(void) { ask(ASK_WORK, "work", work.bot[0] ? PAIRS("bot", work.bot) : PAIRS("id", work.id), NULL); }

static void words_of(const char *data) {
  json_text(json_get(data, "text"), scratch, sizeof scratch);
  words_plain(scratch), api->readable(scratch, sizeof scratch, scratch);
  if (!scratch[0]) snprintf(scratch, sizeof scratch, "\1%s", T("no_words"));
  else if (json_true(json_get(data, "more"))) {
    size_t n = strlen(scratch);
    if (n > TEXT_MAX) n = TEXT_MAX;
    snprintf(scratch + n, sizeof scratch - n, "\n\1%s", T("more_in_orca"));
  }
}

static bool load_card(const char *data);
static void took_work(const char *data) {
  if (json_true(json_get(data, "gone"))) {
    work.gone = work.here = true, api->redraw();
    return;
  }
  const char *k = json_get(data, "card");
  json_text(json_get(data, "work"), work.id, sizeof work.id);
  take(json_get(data, "title"), work.title, sizeof work.title), take(json_get(data, "who"), work.who, sizeof work.who);
  work.state = state_of(json_get(data, "state")), work.at = now() - (int64_t)number(json_get(data, "for")) * 1000;
  work.chat = json_true(json_get(data, "chat")), work.here = true;
  words_of(data), cut_box(scratch, BODY_BOX), hear_here(), api->redraw();
  if (k && *k == '{' && shows(S_WORK) && load_card(k)) api->push(S_CARD);
}

// ---------------------------------------------------------------- cards

static void drop_card(void) {
  api->free(card.raw), api->free(card.answers), memset(&card, 0, sizeof card);
  picked = -1;
}

static void load_question(void) {
  const char *q = json_first(json_get(card.raw, "questions"));
  for (int i = 0; i < card.at && q; i++) q = json_next(q);
  card.n = 0, card.chosen = 0, picked = -1;
  card.many = json_true(json_get(q, "many")), card.free = json_true(json_get(q, "free"));
  take(json_get(q, "text"), head_text, 1200);
  for (const char *c = json_first(json_get(q, "choices")); c && card.n < CHOICES; c = json_next(c)) take(c, card.choice[card.n++], sizeof card.choice[0]);
  head.s = head_text, words_cut(&head, PK_SIZE_LEAD, width_at(sc(56, 126), sc(100, 180), 2));
  api->scroll_to(0, true), hear_here(), api->redraw();
}

static bool load_card(const char *data) {
  const char *type = json_get(data, "type");
  drop_card(), card.at = 0;
  json_text(json_get(data, "id"), card.id, sizeof card.id), json_text(json_get(data, "work"), card.work, sizeof card.work), json_text(json_get(data, "bot"), card.bot, sizeof card.bot);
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
  json_text(json_get(data, "does"), card.does, sizeof card.does), take(json_get(data, "tool"), card.tool, sizeof card.tool);
  if (card.kind == APPROVAL) {
    // As it is, with nothing taken off: what is accepted is what is read.
    json_text(json_get(data, "body"), scratch, sizeof scratch);
    char *o = box_text;
    if (card.tool[0]) o += snprintf(o, 80, "%s\n", card.tool);
    snprintf(o, (size_t)(TEXT_MAX + 80 - (o - box_text)), "%s", scratch);
    api->readable(box_text, TEXT_MAX + 80, box_text);
  } else {
    take(json_get(data, "text"), scratch, sizeof scratch);
    snprintf(box_text, TEXT_MAX + 80, "%.800s%s\1%s", scratch, scratch[0] ? "\n" : "", T("in_orca_help"));
  }
  cut_box(box_text, CARD_BOX);
  card.long_ = box.n * 22 + 12 > un(CARD_BOX.h) || !box.whole, card.read = !card.long_, card.here = true;
  api->redraw();
  return true;
}

static void open_card(const char *id) {  // of a work that waits: it is asked for, as it stands now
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
  if (is_open(S_READ)) api->pop();
  mode_at = now(), hear_here(), api->redraw();
}

static void decide(bool yes) {
  if (!ask(ASK_DECIDE, "decide", PAIRS("id", card.id, "work", card.work), yes ? ",\"yes\":true" : ",\"yes\":false")) return api->toast(T("failed"));
  requests[nrequests - 1].yes = yes;
  bot_t *b = bot_of(card.bot);
  if (b) b->state = WORKS_NOW, b->does = THINKS, b->since = now(), b->note[0] = 0;
  api->play(yes ? "send.wav" : "stop.wav"), unnotice(card.id, false), card_over();
}

static void answer(int pick, const char *said_) {
  size_t n = strlen(card.answers), room = ANSWERS_MAX;
  n += (size_t)snprintf(card.answers + n, room - n, "%s{", n ? "," : "");
  if (said_) {
    n += (size_t)snprintf(card.answers + n, room - n, "\"picks\":[],\"text\":\"");
    size_t left = (room - n - 4) / (size_t)(card.of - card.at);
    n += json_quote(card.answers + n, left, said_), memcpy(card.answers + n, "\"}", 3);
  } else {
    n += (size_t)snprintf(card.answers + n, room - n, "\"picks\":[");
    if (!card.many) n += (size_t)snprintf(card.answers + n, room - n, "%d", pick);
    else
      for (int i = 0, any = 0; i < card.n; i++)
        if (card.chosen >> i & 1) n += (size_t)snprintf(card.answers + n, room - n, any++ ? ",%d" : "%d", i);
    snprintf(card.answers + n, room - n, "]}");
  }
  if (++card.at < card.of) return api->play("send.wav"), load_question();
  static char all[ANSWERS_MAX + 20];
  snprintf(all, sizeof all, ",\"answers\":[%s]", card.answers);
  if (!ask(ASK_ANSWER, "answer", PAIRS("id", card.id, "work", card.work), all)) {
    card.at = 0, card.answers[0] = 0, load_question();
    return api->toast(T("failed"));
  }
  bot_t *b = bot_of(card.bot);
  if (b) b->state = WORKS_NOW, b->does = THINKS, b->since = now(), b->note[0] = 0;
  api->play("send.wav"), unnotice(card.id, false), card_over();
}

// ---------------------------------------------------------------- what comes by itself

static told_t *new_told(const char *work_, const char *bot, const char *card_) {
  told_t *t = &told[ntold < TOLD ? ntold++ : (int)(serial % TOLD)];
  snprintf(t->nid, sizeof t->nid, "n%lu", (unsigned long)serial++);
  snprintf(t->work, sizeof t->work, "%s", work_), snprintf(t->bot, sizeof t->bot, "%s", bot), snprintf(t->card, sizeof t->card, "%s", card_);
  return t;
}

static bool idle(void) { return now() - touched_at >= FREE_MS; }
static const char *asks_word(const char *asks) {
  static char key[16];
  snprintf(key, sizeof key, "ask_%s", asks);
  const char *t = T(key);
  return strcmp(t, key) ? t : T("ask_other");
}

#define NOTICE_FITS 70
static void on_card(const char *data) {
  char id[72], w[104], bot[40], title[64], who[24], line[120], does[8];
  json_text(json_get(data, "id"), id, sizeof id), json_text(json_get(data, "work"), w, sizeof w), json_text(json_get(data, "bot"), bot, sizeof bot);
  take(json_get(data, "title"), title, sizeof title), take(json_get(data, "who"), who, sizeof who), json_text(json_get(data, "does"), does, sizeof does);
  bot_t *b = bot_of(bot);
  work_t *k = work_of(w);
  if (b) b->state = WAITS, b->does = CALM, b->note[0] = 0;
  if (k) k->state = WAITS;
  if (b && b == me() && mode == THINKING) set_mode(HOME);
  api->sound_for(PK_WHEN_NOTICE, "call.wav");
  pk_voice_t v;
  api->voice(&v);
  // On its own screens, with the person not in the middle of anything there, the card comes up.
  if (nup && api->show(up[nup - 1])) {
    bool mine = (b && b == me() && shows(S_MAIN)) || (shows(S_WORK) && !strcmp(work.id, w));
    if ((mine || (idle() && (shows(S_MAIN) || shows(S_WORK)))) && v.state == PK_VOICE_IDLE && load_card(data)) return api->play("call.wav"), api->push(S_CARD);
    snprintf(line, sizeof line, T("notice_waits"), words_fit(scratch, 64, PK_SIZE_BODY, 100, title));
    return api->play("call.wav"), api->toast(line), looked_at = 0, api->redraw();
  }
  if (!nup && load_card(data) && api->show(S_CARD)) return (void)api->play("call.wav");
  told_t *t = new_told(w, bot, id);
  const char *type = json_get(data, "type"), *key = json_is(type, "question") ? "asks" : json_is(type, "approval") ? does : "";
  if (key[0]) snprintf(line, sizeof line, T(key), b ? title : who);
  else snprintf(line, sizeof line, T("notice_waits"), b ? title : who);
  if (json_is(type, "question")) take(json_get(json_first(json_get(data, "questions")), "text"), scratch, sizeof scratch);
  else if (json_is(type, "approval")) {
    char *o = scratch;
    size_t n = take(json_get(data, "tool"), o, 60);
    if (n) o[n++] = '\n', o[n] = 0;
    take(json_get(data, "body"), o + n, sizeof scratch - n);
  } else take(json_get(data, "text"), scratch, sizeof scratch);
  bool here = json_is(type, "approval") && strlen(scratch) < NOTICE_FITS;  // decided right there only when all of it shows
  scratch[300] = 0, api->readable(scratch, sizeof scratch, scratch);
  api->notify(&(pk_notice_t){.id = t->nid, .kind = PK_NOTICE_ASK, .who = title, .title = line, .text = scratch, .option = {here ? T("deny") : NULL, here ? T("allow") : NULL}});
}

static void on_done(const char *data) {
  char w[104], bot[40], title[64], who[24], line[100];
  json_text(json_get(data, "work"), w, sizeof w), json_text(json_get(data, "bot"), bot, sizeof bot);
  take(json_get(data, "title"), title, sizeof title), take(json_get(data, "who"), who, sizeof who);
  bool mine = json_true(json_get(data, "mine")), ok = json_true(json_get(data, "ok"));
  bot_t *b = bot_of(bot);
  work_t *k = work_of(w);
  words_of(data), unnotice(w, true);
  if (k) k->state = ok ? IS_DONE : IS_STOPPED, k->at = now();
  api->sound_for(PK_WHEN_NOTICE, "done.wav");
  bool lit = nup && api->show(up[nup - 1]);
  pk_voice_t v;
  api->voice(&v);
  if (b) {
    b->state = IS_DONE, b->does = CALM, b->note[0] = 0;
    if (mine && (b->text || (b->text = api->alloc(TEXT_MAX + 80)))) snprintf(b->text, TEXT_MAX + 80, "%s", scratch), b->does = ANSWERED, b->since = now();
    if (lit && shows(S_MAIN) && b == me() && mode != LISTENING && mode != REPLY && v.state == PK_VOICE_IDLE) return settle();
    if (lit && shows(S_WORK) && !strcmp(work.bot, bot)) return b->does = CALM, ask_work();
    if (mine && !nup) {
      cur = (int)(b - bots) + 1;
      if (api->show(S_MAIN)) return;
    }
  } else if (lit && shows(S_WORK) && !strcmp(work.id, w)) {
    work.state = ok ? IS_DONE : IS_STOPPED, work.at = now(), work.took = number(json_get(data, "took")), work.here = true;
    cut_box(scratch, BODY_BOX), hear_here(), api->redraw();
    if (mine && v.state == PK_VOICE_IDLE) speak(scratch, NULL);
    else api->play("done.wav");
    return;
  } else if (mine && !nup) {
    open_a_work(w, "", title, who, ok ? IS_DONE : IS_STOPPED);
    work.here = work.chat = work.mine = true, work.took = number(json_get(data, "took"));
    snprintf(box_text, TEXT_MAX + 80, "%s", scratch);
    if (api->show(S_WORK)) return;
  }
  snprintf(line, sizeof line, T(ok ? "notice_done" : "notice_failed"), title);
  if (lit) return api->toast(line), api->play("done.wav"), looked_at = 0, api->redraw();
  told_t *t = new_told(w, bot, "");
  char *say = scratch[0] == '\1' ? scratch + 1 : scratch;
  for (char *c = say; *c; c++)
    if (*c == '\1') *c = 0;
  api->notify(&(pk_notice_t){.id = t->nid, .kind = mine ? PK_NOTICE_REPLY : PK_NOTICE_NEWS, .who = title, .title = line, .text = say, .many = T("new_answers")});
}

static void on_message(const char *data) {
  const char *type = json_get(data, "type");
  char id[104];
  if (json_is(type, "question") || json_is(type, "approval") || json_is(type, "elsewhere")) return on_card(data);
  if (json_is(type, "done")) return on_done(data);
  if (json_is(type, "decided")) {
    json_text(json_get(data, "id"), id, sizeof id), unnotice(id, false), looked_at = 0;
    if (card.here && !card.over && !strcmp(card.id, id) && (shows(S_CARD) || shows(S_READ))) api->toast(T("gone")), card_over();
    return;
  }
  if (!json_is(type, "progress")) return;
  json_text(json_get(data, "bot"), id, sizeof id);
  bot_t *b = bot_of(id);
  if (b) take(json_get(data, "text"), b->note, sizeof b->note);
  if (shows(S_MAIN) && mode == THINKING) api->redraw();
}

static void go_to(const told_t *t) {  // what a notice was about: the main screen comes up, and goes on to it
  if (t->card[0]) snprintf(open_work, sizeof open_work, "%s", t->work), opens = 1;
  else if (t->bot[0]) {
    bot_t *b = bot_of(t->bot);
    if (b) cur = (int)(b - bots) + 1;
    else snprintf(open_bot, sizeof open_bot, "%s", t->bot);
    opens = b && b->does == ANSWERED ? 0 : 3;
    snprintf(open_bot, sizeof open_bot, "%s", t->bot);
  } else snprintf(open_work, sizeof open_work, "%s", t->work), opens = 2;
}

static void on_notice(const char *nid, int option) {
  for (int i = 0; i < ntold; i++) {
    if (strcmp(told[i].nid, nid)) continue;
    if (!option) return go_to(&told[i]);
    if (!ask(ASK_DECIDE, "decide", PAIRS("id", told[i].card, "work", told[i].work), option == 2 ? ",\"yes\":true" : ",\"yes\":false")) return api->toast(T("failed"));
    requests[nrequests - 1].yes = option == 2;
    return;
  }
}

static void took_said(const char *data) {
  if (json_true(json_get(data, "gone"))) return api->toast(T("gone_work"));
  if (shows(S_SPEAK)) {
    api->pop();
    if (is_open(S_WORK)) work.state = WORKS_NOW, work.at = now(), work.took = 0;
  }
}

static void on_answer(bool ok, const char *data) {
  asking = false;
  if (!nrequests) return;
  ask_t what = requests[0].what;
  bool yes = requests[0].yes;
  char about[104];
  memcpy(about, requests[0].about, sizeof about);
  memmove(requests, requests + 1, (size_t)--nrequests * sizeof *requests);
  bool away = ok && json_true(json_get(data, "away"));
  if (ok && !away) offline = false;
  if (!ok || away) {
    bot_t *b = what == ASK_SAY ? bot_of(about) : NULL;
    if (b) b->does = CALM;
    if (what == ASK_HOME) gone_away(ok ? "" : data);
    else {
      if (what == ASK_SAY || what == ASK_NEW) target.sent = false;
      api->play("error.wav"), api->toast(T(away ? "away" : "failed"));
      if (what == ASK_CARD && shows(S_CARD)) api->pop();
      if (what == ASK_WORK && !work.here && shows(S_WORK)) api->pop();
      if (shows(S_MAIN) && mode == THINKING) settle();
      hear_here(), api->redraw();
    }
    return pump();
  }
  switch (what) {
    case ASK_HOME: took_home(data); break;
    case ASK_WORK:
      if (is_open(S_WORK)) took_work(data);
      break;
    case ASK_CARD:
      if (!shows(S_CARD)) break;
      if (json_true(json_get(data, "gone")) || !load_card(data)) api->toast(T("gone")), looked_at = 0, api->pop();
      break;
    case ASK_WAITS:
      nwaits = 0, waits_here = true;
      for (const char *w = json_first(json_get(data, "waits")); w && nwaits < WORKS; w = json_next(w), nwaits++)
        json_text(json_get(w, "id"), waits[nwaits].id, sizeof waits[0].id), take(json_get(w, "title"), waits[nwaits].title, sizeof waits[0].title), json_text(json_get(w, "asks"), waits[nwaits].asks, sizeof waits[0].asks);
      if (!nwaits && shows(S_WAITS)) api->pop();
      api->redraw();
      break;
    case ASK_SAY: took_said(data); break;
    case ASK_NEW:
      looked_at = 0;
      if (!shows(S_SPEAK)) break;
      take(json_get(data, "title"), target.title, sizeof target.title);
      api->play("done.wav"), api->toast(T("created")), opens = 4;  // back to the list, where it is
      break;
    case ASK_PLACES:
      nplaces = 0, places_here = true;
      for (const char *p = json_first(json_get(data, "places")); p && nplaces < PLACES; p = json_next(p), nplaces++)
        json_text(json_get(p, "id"), places[nplaces].id, sizeof places[0].id), take(json_get(p, "title"), places[nplaces].title, sizeof places[0].title), take(json_get(p, "who"), places[nplaces].who, sizeof places[0].who);
      api->redraw();
      break;
    case ASK_DECIDE: api->toast(T(json_true(json_get(data, "gone")) ? "gone" : yes ? "allowed" : "denied")), looked_at = 0; break;
    case ASK_ANSWER: api->toast(T(json_true(json_get(data, "gone")) ? "gone" : "sent")), looked_at = 0; break;
    case ASK_STOP: looked_at = 0; break;
  }
  pump();
}

// ---------------------------------------------------------------- what the person does

static void stop_bot(bot_t *b) {
  if (ask(ASK_STOP, "stop", PAIRS("bot", b->id), NULL)) b->does = CALM, api->play("stop.wav"), settle();
}

static void on_heard(bool ok, const char *words) {
  touched_at = now();
  if (!ok || !words[0]) {
    api->play("error.wav"), api->toast(ok ? T("not_heard") : words);
    if (shows(S_MAIN)) settle();
    return;
  }
  if (shows(S_CARD)) return answer(-1, words);
  bot_t *b = shows(S_MAIN) ? me() : shows(S_WORK) ? bot_of(work.bot) : NULL;
  if (b) {
    if (!ask(ASK_SAY, "say", PAIRS("bot", b->id, "text", words), NULL)) return api->toast(T("failed")), settle();
    api->play("send.wav"), b->does = THINKS, b->since = now(), b->note[0] = 0, b->state = WORKS_NOW;
    if (shows(S_WORK)) api->pop();
    else settle();
    return;
  }
  if (shows(S_SPEAK) && target.place[0]) {
    if (!ask(ASK_NEW, "new", PAIRS("place", target.place, "text", words), NULL)) return api->toast(T("failed"));
  } else {
    const char *id = shows(S_SPEAK) ? target.id : work.id;
    if (!ask(ASK_SAY, "say", PAIRS("id", id, "text", words), NULL)) return api->toast(T("failed"));
    if (shows(S_WORK)) work.state = WORKS_NOW, work.at = now(), work.took = 0;
  }
  api->play("send.wav"), target.sent = true, mode_at = now(), hear_here(), api->redraw();
}

static void row_used(int i) {
  if (i >= nworks) return;
  work_t *w = &works[i];
  if (w->state == WAITS) return open_card(w->id);
  open_a_work(w->id, "", w->title, w->who, w->state), work.at = w->at, api->push(S_WORK);
}

static void on_action(uint16_t screen, uint16_t id) {
  touched_at = now();
  if (id == B_AGENTS || id == B_BOTS) {
    int to = id == B_AGENTS ? 0 : 1;
    if (!to == !cur) return;
    turn_page(to), api->pages(S_MAIN, npages(), cur), api->hush(), settle();
    return;
  }
  if (screen == S_MAIN && id == B_NEW) return api->push(S_NEW);
  if (screen == S_MAIN) return row_used(id);
  if (screen == S_WAITS && id < nwaits) return open_card(waits[id].id);
  if (screen == S_NEW && id < nplaces) {
    memset(&target, 0, sizeof target);
    memcpy(target.place, places[id].id, sizeof target.place), snprintf(target.title, sizeof target.title, "%s", places[id].title), memcpy(target.who, places[id].who, sizeof target.who);
    return api->push(S_SPEAK);
  }
  if (screen == S_WORK && id == B_LEFT) {
    if (work.gone || work.state != WORKS_NOW) return api->hush(), api->pop();
    if (!ask(ASK_STOP, "stop", work.bot[0] ? PAIRS("bot", work.bot) : PAIRS("id", work.id), NULL)) return api->toast(T("failed"));
    bot_t *b = bot_of(work.bot);
    if (b) b->does = CALM;
    return api->play("stop.wav"), work.state = IS_STOPPED, work.at = now(), api->redraw();
  }
  if (screen == S_WORK && id == B_RIGHT) {
    api->hush();
    if (work.bot[0]) return api->pop();  // its own page is where one speaks to it
    memset(&target, 0, sizeof target);
    memcpy(target.id, work.id, sizeof target.id), memcpy(target.title, work.title, sizeof target.title), memcpy(target.who, work.who, sizeof target.who);
    return api->push(S_SPEAK);
  }
  if ((screen != S_CARD && screen != S_READ) || !card.here || card.over) return;
  if (id == B_TEXT) return screen == S_CARD ? api->push(S_READ) : (void)0;
  if (card.kind == ELSEWHERE) return card_over();
  if (card.kind == APPROVAL) {
    if (id == B_LEFT) decide(false);
    else if (id == B_RIGHT && !card.read && screen == S_CARD) api->push(S_READ);
    else if (id == B_RIGHT && (card.read || api->scroll_rest() == 0)) decide(true);
    return;
  }
  if (picked >= 0) return;
  if (id == B_RIGHT && card.many && card.chosen) return answer(-1, NULL);
  int i = id - B_OPTION;
  if (i < 0 || i >= card.n) return;
  if (card.many) card.chosen ^= 1u << i;
  else picked = i, picked_at = now(), hear_here();
  api->redraw();
}

static void on_tap(uint16_t screen) {
  touched_at = now();
  bot_t *b = me();
  if (screen == S_CARD && card.here && card.over) return api->pop();
  if (screen != S_MAIN) return;
  if (mode == AWAY) return retry_at = 0, set_mode(LOADING), look();
  if (!b) return;
  if (mode == THINKING) return stop_bot(b);
  if (mode == REPLY) {
    api->hush(), settle();
    return;
  }
  if (mode != HOME) return;
  open_a_work("", b->id, b->name, "", b->state), api->push(S_WORK);
}

// ---------------------------------------------------------------- pictures that move

static bool hearing(pk_voice_t *v) {
  api->voice(v);
  return v->state == PK_VOICE_LISTENING || v->state == PK_VOICE_HEARING;
}
static void paint_wave(const pk_voice_t *v, int y, int high, pk_color_t color) {
  const int n = 13, b = dot(3) * 2;
  if (!pic_room(&strip, sc(220, 420), sc(64, 110)) || !pic_at(&strip, CX - n * b, y - high / 2 - b, 2 * n * b, high + 2 * b, 0)) return;
  static const uint8_t WINDOW[7] = {100, 94, 76, 52, 38, 28, 20};  // the voice comes out of the middle
  for (int i = 0; i < n; i++) {
    int off = i < n / 2 ? n / 2 - i : i - n / 2, level = v->level[PK_VOICE_LEVELS - 1 - off] * WINDOW[off] / 100;
    int tall = (level * high / 100 + b / 2) / b * b;
    if (tall < b) tall = b;
    pic_rect(&strip, CX + (int)(((float)i - (float)n / 2) * (float)b * 1.75f + 1000.5f) - 1000, y - tall / 2, b, tall, v->cancel ? RAISED : color);
  }
}
static void paint_steps(int y, pk_color_t color) {  // three squares, the one that jumps lit
  int d = dot(3) * 2, on = (int)(since(mode_at) * 4) % 3, jump = px(5);
  if (!pic_room(&strip, sc(220, 420), sc(64, 110)) || !pic_at(&strip, CX - 5 * d, y - d - jump, 10 * d, 2 * d + jump, 0)) return;
  for (int i = 0; i < 3; i++) pic_rect(&strip, CX + (i - 1) * 3 * d - d, y - d - (i == on ? jump : 0), 2 * d, 2 * d, i == on ? color : RAISED);
}
static void moved(const pic_t *p) {
  if (p->w) api->redraw_rows(p->uy, (int16_t)(un(p->h) + 2));
}
static void paint_mascot(const face_t *f, int x, int y, float tall, const char *id) {
  if (f->ready && pic_room(&stage, sc(134, 232), sc(134, 232)) && pic_at(&stage, x, y, f->side, f->side, 0)) face_paint(f, &stage, x, y, tall, blinks(id));
}

static void frame_bot(bot_t *b) {
  pk_voice_t v;
  bool hears = hearing(&v);
  static uint32_t tick;
  tick++;
  if (mode == HOME) {
    bool ready = face_for(&home, b, home_side(), 12);
    // It breathes while the person is at it, and only blinks after that: each picture costs battery.
    static bool was_shut;
    static int drawn;
    bool shut = blinks(b->id), awake = now() - touched_at < 8000;
    if (!ready) return;
    if (!awake && was_shut == shut && drawn == cur && stage.w) {
      for (int i = 0; i < 2; i++) {  // who is beside, for the next swipe
        int page = i ? cur - 1 : cur + 1;
        if (page > 0 && page <= nbots && !home_face(page) && !face_for(&around[i], &bots[page - 1], home_side(), 6)) return;
      }
      return;
    }
    for (int i = 0; i < 2; i++) {
      int page = i ? cur - 1 : cur + 1;
      if (page > 0 && page <= nbots && !home_face(page) && !face_for(&around[i], &bots[page - 1], home_side(), 8)) break;
    }
    if (awake && (tick & 1) && stage.w && drawn == cur) return;
    paint_mascot(&home, CX - home_side() / 2, sc(68, 126), awake ? .985f + .015f * sinf(since(mode_at) * 2.2f) : 1, b->id);
    if (drawn != cur) api->redraw();
    else moved(&stage);
    was_shut = shut, drawn = cur;
    return;
  }
  if (mode != LISTENING && mode != THINKING && mode != REPLY) return;
  bool ready = face_for(&big, b, talk_side(), 14);
  float t = since(mode_at), tall = 1;
  if (v.state == PK_VOICE_LISTENING) tall = .97f + .05f * (float)v.level[PK_VOICE_LEVELS - 1] / 100;
  else if (v.state == PK_VOICE_SPEAKING) tall = .96f + .06f * minf((float)v.loud / 60, 1);
  else tall = .985f + .015f * sinf(t * 3);
  if (ready) paint_mascot(&big, CX - talk_side() / 2, sc(30, 72), tall, b->id);
  if (hears && v.state == PK_VOICE_LISTENING) paint_wave(&v, sc(184, 336), sc(30, 52), color_of(b->color));
  else if (mode != REPLY) paint_steps(sc(184, 336), color_of(b->color));
  api->redraw();
}

static void frame_main(void) {
  bot_t *b = me();
  pk_voice_t v;
  api->voice(&v);
  if (opens >= 0 && listed) {
    int what = opens;
    opens = -1;
    if (what == 1) {
      if (waiting > 1) return api->push(S_WAITS);
      return open_card(open_work);
    }
    if (what == 2) return open_a_work(open_work, "", work_of(open_work) ? work_of(open_work)->title : "", "", IS_DONE), api->push(S_WORK);
    if (what == 3 && bot_of(open_bot)) {
      bot_t *o = bot_of(open_bot);
      cur = (int)(o - bots) + 1, api->pages(S_MAIN, npages(), cur), open_bot[0] = 0;
      return open_a_work("", o->id, o->name, "", o->state), api->push(S_WORK);
    }
    open_bot[0] = 0;
  }
  if (b && v.state == PK_VOICE_LISTENING && mode != LISTENING) set_mode(LISTENING);
  if (mode == LISTENING && v.state == PK_VOICE_IDLE) api->play("discard.wav"), settle();  // too short, or thrown away
  if (mode == REPLY) {
    if (v.state == PK_VOICE_SPEAKING) said = v.said;
    if (speaks) api->scroll_to((int16_t)((box.n * said / 100 - 1) * 23), false);
    if (quiet_at && now() > quiet_at) return settle();
  }
  if (mode == AWAY && now() > retry_at && !nrequests) look(), retry_at = now() + 20000;
  if (mode == LOADING && !listed && !nrequests && now() - looked_at > 3000) look();
  // Who works changes by itself: looked at while somebody is there, and now and then after.
  if (listed && (mode == HOME || mode == THINKING) && !nrequests && now() - looked_at > (!looked_at ? 0 : now() - touched_at < 60000 ? 12000 : 90000)) look();
  if (mode == THINKING && b && b->does == THINKS && now() - b->since > 600000) b->does = CALM, settle();  // it goes on in Orca, and tells when it is over
  if (mode == HOME && b && b->does == ANSWERED) return settle();
  if (mode == LOADING) return paint_steps(sc(128, 232), color_of(SKY)), moved(&strip);
  if (mode == AWAY && !logo.w) face_logo(&logo, "logo", CX - sc(92, 150) / 2, sc(42, 96), sc(92, 150), 0), api->redraw();
  if (b) return frame_bot(b);
  static int64_t minute;
  if (now() / 30000 != minute) minute = now() / 30000, api->redraw();  // "4 min"
}

static void frame(void) {
  static bool talking;
  if (opens == 4) {
    if (!shows(S_MAIN)) return api->pop();
    opens = -1, cur = 0, api->pages(S_MAIN, npages(), 0), looked_at = 0, settle();
  }
  hear_here();
  if (shows(S_MAIN)) return frame_main();
  pk_voice_t v;
  if (hearing(&v)) {
    if (!heard_at) heard_at = mode_at = now();
    talking = true;
    bot_t *b = shows(S_CARD) ? bot_of(card.bot) : shows(S_WORK) ? bot_of(work.bot) : NULL;
    pk_color_t color = b ? color_of(b->color) : WHITE;
    if (b && face_for(&big, b, talk_side(), 14)) paint_mascot(&big, CX - talk_side() / 2, sc(30, 72), .97f + .05f * (float)v.level[PK_VOICE_LEVELS - 1] / 100, b->id);
    if (v.state == PK_VOICE_LISTENING) paint_wave(&v, b ? sc(184, 336) : sc(130, 236), b ? sc(30, 52) : sc(56, 96), color);
    else paint_steps(b ? sc(184, 336) : sc(130, 236), color);
    return api->redraw();
  }
  if (talking) talking = false, heard_at = 0, stage.w = strip.w = 0, api->redraw();
  if (shows(S_CARD)) {
    if (picked >= 0 && now() - picked_at > 260) {
      int i = picked;
      picked = -1, answer(i, NULL);
    }
    if (!card.here) return paint_steps(sc(128, 232), WHITE), moved(&strip);
    if (card.over && now() - mode_at > 350) {
      waits_here = false;
      if (nup > 1 && up[nup - 2] != S_WAITS && waiting > 2) looked_at = 0;
      return api->pop();
    }
    bot_t *b = bot_of(card.bot);
    if (b && !small.ready && face_for(&small, b, head_side(), 14)) api->redraw();
  } else if (shows(S_WORK)) {
    if (quiet_at && now() > quiet_at) quiet_at = 0;
    bot_t *b = bot_of(work.bot);
    if (b && !small.ready && face_for(&small, b, head_side(), 14)) api->redraw();
    if (!work.here) return paint_steps(sc(105, 212), WHITE), moved(&strip);
    if (work.state == WORKS_NOW && !work.gone && !nrequests && now() - looked_at > 10000) looked_at = now(), ask_work();
  } else if ((shows(S_WAITS) && !waits_here) || (shows(S_NEW) && !places_here) || (shows(S_SPEAK) && target.sent)) {
    paint_steps(sc(130, 236), WHITE), moved(&strip);
  }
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
static bool plate(rect_t r, pk_color_t color, pk_color_t held, uint16_t id) {
  bool on = id != 0xFFFF && api->area((int16_t)un(r.x), (int16_t)un(r.y), (int16_t)un(r.w), (int16_t)un(r.h), id);
  api->rect((int16_t)un(r.x), (int16_t)un(r.y), (int16_t)un(r.w), (int16_t)un(r.h), true, on ? held : color);
  return on;
}
static void button(rect_t r, const char *label, bool main, bool on, uint16_t id) {
  plate(r, main && on ? WHITE : PLATE, main ? SILVER : RAISED, on ? id : 0xFFFF);
  write_(PK_SIZE_LEAD, r.x + r.w / 2, r.y + r.h / 2 + px(7), PK_ALIGN_CENTER, !on ? DIM : main ? api->tone(PK_TONE_LEAD) : PAPER, label);
}
static void buttons(const char *left, const char *right, bool main, bool on) {
  rect_t r = area_at(sc(167, 318), px(61));
  if (!right) return button(r, left, main, on, B_LEFT);
  int bw = (r.w - px(8)) / 2;
  button((rect_t){r.x, r.y, bw, r.h}, left, false, true, B_LEFT);
  button((rect_t){r.x + r.w - bw, r.y, bw, r.h}, right, main, on, B_RIGHT);
}
static pk_color_t light(state_t s) { return s == WAITS ? WAIT : s == WORKS_NOW ? color_of(SKY) : s == IS_DONE ? DONE : BAD; }
static void square(int x, int y, pk_color_t color) { api->rect((int16_t)un(x), (int16_t)un(y), 9, 9, false, color); }

// A picture as it was read, still, in a window with stepped corners as face_paint's.
static void tile(const face_t *f, int x, int y) {
  api->image((int16_t)un(x), (int16_t)un(y), f->side, f->side, f->open);
  int n = un(dot(3)), s = un(f->side);
  for (int i = 0; i < 4; i++) {
    int left = un(x), top = un(y), right = i & 1, foot = i >> 1;
    for (int k = 0; k < 2; k++) {  // two steps: 2 x 1, then 1 x 2
      int w = n * (2 - k), h = n * (1 + k);
      api->rect((int16_t)(right ? left + s - w : left), (int16_t)(foot ? top + s - h : top), (int16_t)w, (int16_t)h, false, 0);
    }
  }
}

static void span_text(int s, char *out, size_t room) {
  if (s < 5400) snprintf(out, room, T("min"), s < 90 ? 1 : (s + 30) / 60);
  else if (s < 129600) snprintf(out, room, T("hour"), (s + 1800) / 3600);
  else snprintf(out, room, T("day"), (s + 43200) / 86400);
}

// A row of a list that scrolls: on the round board, as wide as the glass is where it is now.
#define STEP (px(61) + px(6))
static void draw_row(int y, int at, uint16_t id, pk_color_t mark, bool plus, const char *title, const char *note, pk_color_t tint) {
  char text[96];
  int h = px(61), seen = y - px(at);
  rect_t r = {sc(12, 0), y, sc(216, 0), h};
  if (ROUND) {
    int top = seen < sc(0, 96) ? sc(0, 96) : seen, foot = top + h > H - sc(0, 36) ? H - sc(0, 36) : top + h;
    int w = px(width_at(foot - h, foot, 0));
    r.x = CX - w / 2, r.w = w;
  }
  plate(r, PLATE, RAISED, id);
  int x = r.x + px(12), wide = un(r.w) - 44;
  if (plus) api->icon("plus", (int16_t)un(x - px(4)), (int16_t)un(y + h / 2 - px(9)), 2, mark);
  else square(x, y + h / 2 - px(4), mark);
  if (!note) return write_(PK_SIZE_STRONG, r.x + px(32), y + h / 2 + px(6), PK_ALIGN_LEFT, PAPER, words_fit(text, sizeof text, PK_SIZE_STRONG, (int16_t)wide, title));
  write_(PK_SIZE_STRONG, r.x + px(32), y + h / 2 - px(4), PK_ALIGN_LEFT, PAPER, words_fit(text, sizeof text, PK_SIZE_STRONG, (int16_t)wide, title));
  write_(PK_SIZE_SMALL, r.x + px(32), y + h / 2 + px(15), PK_ALIGN_LEFT, tint, words_fit(text, sizeof text, PK_SIZE_SMALL, (int16_t)wide, note));
}
static int list_from(int top, int n) { return api->scroll((int16_t)un(top), (int16_t)un(H), (int16_t)un(n * STEP + sc(8, 90))); }

static void draw_tabs(bool agents) {
  int y = sc(30, 74), h = px(30), w = sc(216, 250), x = CX - w / 2;
  api->rect((int16_t)un(x), (int16_t)un(y), (int16_t)un(w), (int16_t)un(h), true, PLATE);
  api->rect((int16_t)un(agents ? x : CX), (int16_t)un(y), (int16_t)un(w / 2), (int16_t)un(h), true, WHITE);
  for (int i = 0; i < 2; i++) {
    bool on = agents == !i;
    write_(PK_SIZE_LABEL, x + w / 4 + i * w / 2, y + h / 2 + px(5), PK_ALIGN_CENTER, on ? api->tone(PK_TONE_LEAD) : SILVER, T(i ? "bots" : "agents"));
    api->area((int16_t)un(x + i * w / 2), (int16_t)un(y - px(14)), (int16_t)un(w / 2), 50, i ? B_BOTS : B_AGENTS);  // as tall as there is room for
  }
}

static void draw_agents(void) {
  char for_[24], note[64];
  int top = sc(68, 122), at = list_from(top, nworks + 1);
  for (int i = 0; i < nworks; i++) {
    const work_t *w = &works[i];
    if (w->state == WORKS_NOW) span_text((int)((now() - w->at) / 1000), for_, sizeof for_), snprintf(note, sizeof note, T("works_for"), for_);
    else snprintf(note, sizeof note, "%s", T(w->state == WAITS ? "waits" : w->state == IS_DONE ? "done" : "stopped"));
    draw_row(top + i * STEP, at, (uint16_t)(B_ROW + i), light(w->state), false, w->title, note, w->state == WAITS ? WAIT : SILVER);
  }
  draw_row(top + nworks * STEP, at, B_NEW, WHITE, true, T("new_task"), nworks ? NULL : T("no_works"), SILVER);
  api->scroll_end();
}

static void draw_dots(void) {
  int n = nbots > 9 ? 9 : nbots, d = 6, here = cur - 1, first = 0;
  if (n < 2) return;
  if (nbots > n) first = here < n / 2 ? 0 : here > nbots - 1 - n / 2 ? nbots - n : here - n / 2;
  for (int i = 0; i < n; i++) api->rect((int16_t)(un(CX) + (2 * i - n) * d + d / 2), (int16_t)un(sc(225, 396)), (int16_t)d, (int16_t)d, false, first + i == here ? color_of(bots[here].color) : RAISED);
}

static void draw_bot(int page) {
  const bot_t *b = &bots[page - 1];
  if (page == cur && stage.w && mode == HOME) pic_show(&stage);
  else {  // beside, during a swipe: as it was read, if it was
    const face_t *f = home_face(page);
    int s = un(home_side());
    if (f) tile(f, CX - home_side() / 2, sc(68, 126));
    else api->rect((int16_t)(un(CX) - s / 2), (int16_t)un(sc(68, 126)), (int16_t)s, (int16_t)s, true, color_of(b->color));
  }
  if (!face_known(b->face)) {  // a picture of the person's own: its first letter
    char one[8] = "";
    size_t n = 1;
    while (n < 4 && ((uint8_t)b->name[n] & 0xC0) == 0x80) n++;
    memcpy(one, b->name, n), one[n] = 0;
    write_(PK_SIZE_DISPLAY, CX, sc(68, 126) + home_side() / 2 + px(8), PK_ALIGN_CENTER, api->tone(PK_TONE_LEAD), one);
  }
  middle(PK_SIZE_HEAD, 194, 344, PAPER, b->name);
  middle(PK_SIZE_SMALL, 213, 370, b->state == WAITS ? WAIT : SILVER, T(b->state == WAITS ? "waits" : b->does == THINKS ? "works" : "hold"));
}

static void draw_listening(const pk_voice_t *v, int square_, int round_) {
  char note[64];
  if (v->state != PK_VOICE_LISTENING) return middle(PK_SIZE_STRONG, square_, round_, PAPER, T("hearing"));
  snprintf(note, sizeof note, T("sends_in"), v->left_s);
  middle(PK_SIZE_STRONG, square_, round_, PAPER, v->cancel ? T("let_go_cancel") : v->left_s <= 10 ? note : T("listening"));
}

static void draw_main(int page) {
  char line[256];
  pk_voice_t v;
  if (mode == LOADING) {
    pic_show(&strip), api->status();
    return middle(PK_SIZE_BODY, 170, 300, SILVER, T("looking"));
  }
  if (mode == AWAY) {
    pic_show(&logo), api->status();
    middle(PK_SIZE_LEAD, 134, 232, PAPER, T("away"));
    if (away_why[0]) api->paragraph(PK_SIZE_SMALL, (int16_t)un(sc(156, 260)), 2, SILVER, away_why);
    else middle(PK_SIZE_SMALL, 158, 262, SILVER, T("away_1")), middle(PK_SIZE_SMALL, 176, 286, SILVER, T("away_2"));
    return middle(PK_SIZE_SMALL, 214, 344, DIM, T("away_3"));
  }
  bot_t *b = me();
  if (page == cur && b && (mode == LISTENING || mode == THINKING || mode == REPLY)) {
    if (stage.w) pic_show(&stage);
    else api->rect((int16_t)un(CX - talk_side() / 2), (int16_t)un(sc(30, 72)), (int16_t)un(talk_side()), (int16_t)un(talk_side()), true, color_of(b->color));
    api->status();
    if (mode == REPLY) {
      int y0 = sc(170, 310), y1 = y0 + px(23 * sc(2, 3) + 6);
      api->scroll((int16_t)un(y0), (int16_t)un(y1), (int16_t)(box.n * 23 + 6));
      for (int i = 0; i < box.n; i++) words_line(&box, i, line, sizeof line), api->text(PK_SIZE_STRONG, (int16_t)un(CX), (int16_t)(un(y0) + 19 + i * 23), PK_ALIGN_CENTER, box.tone[i] ? SILVER : PAPER, line);
      return api->scroll_end();
    }
    pic_show(&strip), api->voice(&v);
    if (mode == LISTENING) return draw_listening(&v, 219, 386);
    middle(PK_SIZE_STRONG, 211, 378, PAPER, b->note[0] ? b->note : T("thinking"));
    return middle(PK_SIZE_SMALL, 228, 402, DIM, T("tap_stop"));
  }
  if (!page) draw_agents();
  else if (page <= nbots) draw_bot(page);
  else {
    middle(PK_SIZE_HEAD, 126, 226, PAPER, T("no_bots"));
    api->paragraph(PK_SIZE_BODY, (int16_t)un(sc(152, 258)), 3, SILVER, T("no_bots_help"));
  }
  api->fixed(true);
  api->status();
  draw_tabs(!cur);
  if (cur) draw_dots();
  api->fixed(false);
}

// Which work it is about, and what for. With a bot, its face.
static void draw_who(const char *bot, pk_color_t mark, const char *title, const char *note) {
  char text[96];
  const bot_t *b = bot_of(bot);
  int y = sc(24, 74), x = sc(12, 122), in = px(18);
  if (b) {
    int side = head_side(), top = sc(4, 42);
    x = sc(12, 124), in = side + px(10), y = top + side / 2 - px(2);
    if (small.ready) tile(&small, x, top);
    else api->rect((int16_t)un(x), (int16_t)un(top), (int16_t)un(side), (int16_t)un(side), true, color_of(b->color));
  } else square(x, y - px(9), mark);
  int wide = un(sc(228, 372) - x - in);
  write_(PK_SIZE_STRONG, x + in, y, PK_ALIGN_LEFT, PAPER, words_fit(text, sizeof text, PK_SIZE_STRONG, (int16_t)wide, title));
  write_(PK_SIZE_SMALL, x + in, y + px(18), PK_ALIGN_LEFT, SILVER, words_fit(text, sizeof text, PK_SIZE_SMALL, (int16_t)wide, note));
}

static void draw_box(rect_t r, bool scrolls, uint16_t id) {
  char line[256];
  int step = 22, y = un(r.y), h = un(r.h), all = box.n * step + 4, at = 0, view = h - 12;
  plate(r, PLATE, RAISED, id);
  if (scrolls) at = api->scroll((int16_t)(y + 6), (int16_t)(y + 6 + view), (int16_t)all);
  int fits = scrolls ? box.n : view / step, down = all < view ? (view - all) / 2 : 0;
  for (int i = 0; i < box.n && i < fits; i++) {
    if (scrolls && ((i + 1) * step < at || i * step > at + view)) continue;
    words_line(&box, i, line, sizeof line);
    api->text(PK_SIZE_BODY, (int16_t)(un(r.x) + 14), (int16_t)(y + 6 + down + 17 + i * step), PK_ALIGN_LEFT, box.tone[i] ? SILVER : PAPER, line);
  }
  if (!scrolls) return;
  api->scroll_end();
  if (all <= view) return;
  int bar = h - 20, part = bar * view / all < 10 ? 10 : bar * view / all, to = (bar - part) * at / (all - view);
  api->rect((int16_t)(un(r.x + r.w) - 9), (int16_t)(y + 10 + to), 3, (int16_t)part, false, SILVER);
}

static bool draw_hearing(const char *bot, const char *title) {  // over what it answers
  pk_voice_t v;
  if (!hearing(&v)) return false;
  if (stage.w && bot_of(bot)) pic_show(&stage);
  else if (!bot_of(bot)) middle(PK_SIZE_STRONG, 60, 120, SILVER, title);
  pic_show(&strip), draw_listening(&v, 219, 386);
  return true;
}

static void draw_work(void) {
  char for_[24], note[80];
  if (draw_hearing(work.bot, work.title)) return;
  if (work.state == WORKS_NOW || !work.took) span_text((int)((now() - work.at) / 1000), for_, sizeof for_);
  else span_text(work.took, for_, sizeof for_);
  if (work.bot[0]) snprintf(note, sizeof note, "%s", T(work.state == WORKS_NOW ? "works" : work.state == WAITS ? "waits" : "done"));
  else if (work.state == WORKS_NOW) snprintf(note, sizeof note, "%s, %s", work.who, for_);
  else if (work.state == WAITS) snprintf(note, sizeof note, T("notice_waits"), work.who);
  else if (work.state == IS_STOPPED) snprintf(note, sizeof note, T("failed_work"), work.who);
  else if (work.took) snprintf(note, sizeof note, T("ended_in"), work.who, for_);
  else snprintf(note, sizeof note, T("ended"), work.who);
  draw_who(work.bot, light(work.state), work.title, work.who[0] || work.bot[0] ? note : "");
  if (!work.here) return pic_show(&strip);
  if (work.gone) {
    middle(PK_SIZE_LEAD, 112, 216, PAPER, T("gone_work"));
    return buttons(T("close"), NULL, false, true);
  }
  draw_box(BODY_BOX, true, 0xFFFF);
  buttons(T(work.state == WORKS_NOW ? "stop" : "close"), work.chat ? T("speak") : NULL, true, true);
}

static void draw_question(void) {
  char line[256], note[64];
  int step = 24, top = sc(52, 122), rows = card.n * STEP, content = head.n * step + 10 + un(rows) + (card.many ? un(STEP) : 0) + 34;
  if (card.of > 1) snprintf(note, sizeof note, T("asks_of"), card.at + 1, card.of);
  else snprintf(note, sizeof note, T(card.bot[0] ? "bot_asks" : "asks"), card.who);
  int at = api->scroll((int16_t)un(top), (int16_t)un(H), (int16_t)(content + (ROUND ? 50 : 0)));
  for (int i = 0; i < head.n; i++) words_line(&head, i, line, sizeof line), api->text(PK_SIZE_LEAD, (int16_t)un(CX), (int16_t)(un(top) + 20 + i * step), PK_ALIGN_CENTER, PAPER, line);
  int y = top + px(head.n * step + 10);
  for (int i = 0; i < card.n; i++, y += STEP) {
    int h = px(61), seen = y - px(at);
    rect_t r = {sc(12, 0), y, sc(216, 0), h};
    if (ROUND) {
      int t = seen < sc(0, 120) ? sc(0, 120) : seen, foot = t + h > H - sc(0, 36) ? H - sc(0, 36) : t + h, w = px(width_at(foot - h, foot, 0));
      r.x = CX - w / 2, r.w = w;
    }
    bool on = picked == i || (card.many && card.chosen >> i & 1);
    plate(r, on ? WHITE : PLATE, RAISED, (uint16_t)(B_OPTION + i));
    static words_t cut;
    cut.s = card.choice[i], words_cut(&cut, PK_SIZE_STRONG, (int16_t)(un(r.w) - 30));
    int n = cut.n > 2 ? 2 : cut.n;
    for (int k = 0; k < n; k++) {
      words_line(&cut, k, line, sizeof line);
      if (k == 1 && cut.n > 2) snprintf(scratch, 300, "%s…", line), words_fit(line, sizeof line, PK_SIZE_STRONG, (int16_t)(un(r.w) - 30), scratch);
      write_(PK_SIZE_STRONG, r.x + px(16), y + h / 2 + px(6) + (2 * k - n + 1) * px(10), PK_ALIGN_LEFT, on ? api->tone(PK_TONE_LEAD) : PAPER, line);
    }
  }
  if (card.many) {
    rect_t r = area_at(sc(167, 300), px(61));
    r.y = y, button(r, T("send"), true, card.chosen != 0, B_RIGHT), y += STEP;
  }
  if (card.free) write_(PK_SIZE_SMALL, CX, y + px(card.n ? 12 : 60), PK_ALIGN_CENTER, card.n ? DIM : PAPER, T(card.n ? "or_speak" : "hold_screen"));
  api->scroll_end();
  draw_who(card.bot, WAIT, card.title, note);
}

static void draw_card(void) {
  char note[96], key[16];
  if (draw_hearing(card.bot, card.title)) return;
  if (!card.here) return pic_show(&strip);
  if (card.over) return;
  if (card.kind == QUESTION) return draw_question();
  if (card.kind == ELSEWHERE) snprintf(note, sizeof note, "%s", T("in_orca"));
  else if (card.bot[0]) snprintf(key, sizeof key, "bot_%s", card.does), snprintf(note, sizeof note, "%s", T(key));
  else snprintf(note, sizeof note, T(card.does), card.who);
  draw_who(card.bot, WAIT, card.title, note);
  draw_box(CARD_BOX, false, card.long_ ? B_TEXT : 0xFFFF);
  if (card.long_) middle(PK_SIZE_SMALL, 153, 290, DIM, T("see_all"));
  if (card.kind == ELSEWHERE) return buttons(T("ok"), NULL, true, true);
  buttons(T("deny"), T(card.read ? "allow" : "read"), true, true);
}

// All that is accepted, and only at its end the way to accept it.
static void draw_read(void) {
  if (!card.here || card.over) return;
  rect_t r = area_at(sc(40, 98), sc(120, 212));
  draw_box(r, true, 0xFFFF);
  if (card.kind == APPROVAL) buttons(T("deny"), T("allow"), true, card.read);
  api->title(T("read"));
}

static void draw_waits(void) {
  char title[64];
  if (!waits_here) pic_show(&strip);
  else {
    int top = sc(72, 122), at = list_from(top, nwaits);
    for (int i = 0; i < nwaits; i++) draw_row(top + i * STEP, at, (uint16_t)i, WAIT, false, waits[i].title, asks_word(waits[i].asks), WAIT);
    api->scroll_end();
  }
  snprintf(title, sizeof title, T("many_wait"), waits_here ? nwaits : waiting);
  middle(PK_SIZE_HEAD, 56, 100, PAPER, title), api->status();
}
static void draw_new(void) {
  if (!places_here) pic_show(&strip);
  else if (!nplaces) middle(PK_SIZE_BODY, 130, 236, SILVER, T("no_places"));
  else {
    int top = sc(72, 122), at = list_from(top, nplaces);
    for (int i = 0; i < nplaces; i++) draw_row(top + i * STEP, at, (uint16_t)i, WHITE, false, places[i].title, places[i].who, SILVER);
    write_(PK_SIZE_BODY, CX, top + nplaces * STEP + px(20), PK_ALIGN_CENTER, SILVER, T("touch_speak"));
    api->scroll_end();
  }
  middle(PK_SIZE_HEAD, 56, 100, PAPER, T("new_task")), api->status();
}
#define MIC 5
static void draw_speak(void) {
  char note[64];
  if (draw_hearing("", target.title)) return;
  api->status();
  middle(PK_SIZE_STRONG, 60, 120, SILVER, target.title);
  if (target.sent) return pic_show(&strip), middle(PK_SIZE_STRONG, 219, 386, PAPER, T(target.place[0] ? "creating" : "sent"));
  snprintf(note, sizeof note, T("task"), target.who);
  api->icon("mic", (int16_t)(un(CX) - 9 * MIC / 2), (int16_t)un(sc(84, 160)), MIC, WHITE);
  middle(PK_SIZE_LEAD, 170, 296, PAPER, T("hold_screen"));
  if (target.place[0] && target.who[0]) middle(PK_SIZE_SMALL, 194, 328, SILVER, note);
}

// ---------------------------------------------------------------- events

static void opened(uint16_t s) {
  if (!nup) scene_measure(), api->timer(T_FRAME, FRAME_MS, true);
  if (nup < 8) up[nup++] = s;
  quiet_at = 0, stage.w = strip.w = 0;
  if (s == S_MAIN) {
    api->pages(S_MAIN, npages(), cur), looked_at = 0, settle(), look();
  } else if (s == S_WORK) {
    face_drop(&small), looked_at = now();
    if (work.here) {
      cut_box(box_text, BODY_BOX);
      if (work.mine) speak(box_text, NULL);
    } else ask_work();
  } else if (s == S_CARD) {
    face_drop(&small), mode_at = now();
    if (card.here && card.kind != QUESTION) cut_box(box_text, CARD_BOX);
  } else if (s == S_READ) {
    cut_box(box_text, area_at(sc(40, 98), sc(120, 212)));
  } else if (s == S_WAITS) {
    waits_here = false, mode_at = now(), ask(ASK_WAITS, "waiting", NULL, NULL);
  } else if (s == S_NEW) {
    places_here = false, mode_at = now(), ask(ASK_PLACES, "places", NULL, NULL);
  }
  hear_here(), frame(), api->redraw();
}
static void closed(uint16_t s) {
  if (nup) nup--;
  stage.w = strip.w = 0;
  if (s == S_READ && shows(S_CARD) && card.here) cut_box(box_text, CARD_BOX);
  if (s == S_CARD) drop_card();
  if (s == S_CARD && shows(S_WAITS)) waits_here = false, mode_at = now(), ask(ASK_WAITS, "waiting", NULL, NULL);
  if (s == S_CARD && shows(S_WORK)) ask_work();
  if (s == S_SPEAK && shows(S_WORK)) cut_box(box_text, BODY_BOX);
  if (shows(S_MAIN)) looked_at = 0, settle();
  if (nup) return hear_here();
  api->timer_stop(T_FRAME), drop_all(), opens = -1;
}

static bool init(const pk_api_t *a) {
  api = a;
  return true;
}

// The screen stays lit while somebody works for the person: only a change is told.
static bool told_busy;
static void tell_busy(void) {
  bool works_on = false;
  for (int i = 0; works && i < nworks; i++) works_on |= works[i].state == WORKS_NOW;
  for (int i = 0; bots && i < nbots; i++) works_on |= bots[i].does == THINKS;
  if (works_on != told_busy) api->busy(told_busy = works_on);
}

static void on_event(const pk_event_t *ev) {
  switch (ev->kind) {
    case PK_EV_START:
      works = api->alloc(WORKS * sizeof *works), bots = api->alloc(BOTS * sizeof *bots), places = api->alloc(PLACES * sizeof *places), waits = api->alloc(WORKS * sizeof *waits);
      requests = api->alloc(REQUESTS * sizeof *requests), told = api->alloc(TOLD * sizeof *told), box_text = api->alloc(TEXT_MAX + 80), head_text = api->alloc(1200);
      api->sound_for(PK_WHEN_TOUCH, ""), api->sound_for(PK_WHEN_LISTEN, "record.wav");
      scene_measure();
      break;
    case PK_EV_STOP: drop_all(), drop_card(), nrequests = ntold = nworks = nbots = 0, asking = listed = false; break;
    case PK_EV_OPEN: opened(ev->screen); break;
    case PK_EV_CLOSE: closed(ev->screen); break;
    case PK_EV_DRAW:
      switch (ev->screen) {
        case S_MAIN: draw_main(ev->id); break;
        case S_WORK: draw_work(); break;
        case S_CARD: draw_card(); break;
        case S_READ: draw_read(); break;
        case S_WAITS: draw_waits(); break;
        case S_NEW: draw_new(); break;
        case S_SPEAK: draw_speak(); break;
        default: break;
      }
      break;
    case PK_EV_PAGE: touched_at = now(), api->hush(), turn_page(ev->id), settle(); break;
    case PK_EV_ACTION: on_action(ev->screen, ev->id); break;
    case PK_EV_TAP: on_tap(ev->screen); break;
    case PK_EV_TIMER:
      if (ev->id != T_FRAME) pump();
      else {
        if (shows(S_READ) && card.here && !card.read && since(mode_at) > .3f && api->scroll_rest() == 0) card.read = true, api->redraw();
        frame();
      }
      break;
    case PK_EV_HEARD: on_heard(!ev->id, ev->data); break;
    case PK_EV_SAID: said = ev->id ? said : 100, speaks = false, quiet_at = now() + (ev->id ? 2500 + box.n * 1200 : 1800); break;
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
