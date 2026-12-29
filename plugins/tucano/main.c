// SPDX-License-Identifier: Apache-2.0
// The Tuca and the person's agents of Tucano on the gadget: hold the screen, speak, and the agent answers, alive, with
// the same face it has in Tucano. The screens follow the approved ones of the agentes.chat plugin.
//
// The platform's side is its /api/pockon: `ask` says, decides and lists; what the agents do comes as messages.
#include <stdio.h>
#include <string.h>

#include "figure.h"
#include "json.h"
#include "num.h"
#include "scene.h"
#include "stills.h"
#include "words.h"

const pk_api_t *api;

enum { S_MAIN, S_AGENTS, S_CARD, S_OPTIONS, S_LAST, S_MENU, S_LIST, S_TALK, S_ROUTINE, S_STOPPED };   // its screens
enum { T_FRAME = 1, T_ASK, T_WARM };                    // its timers
enum { B_ROW = 0, B_MENU = 50, B_NO = 100, B_YES, B_OK, B_DROP };  // its buttons; the rows of a list are 0 to 23
#define FRAME_MS 40
#define AGENTS 24
#define CARDS 6
#define OPTIONS 8
#define FACES 3  // of several new agents, on their card
#define WORK_MS 9  // of a frame, for getting faces ready
#define ANSWERS_MAX 1900  // of a card, together, in what one request takes
#define TEXT_MAX 4200
#define THINK_MS 300000  // of thinking: after it the person is told that it still did not answer
#define T(key) api->t(key)

// ---------------------------------------------------------------- what it knows

typedef enum { CALM, WORKING, ANSWERED } does_t;
typedef struct {
  char id[40], name[40], role[72];
  who_t is;
  bool lit;          // the picture kept of it is of its glass
  int poor;          // there was no memory for its picture, from the page before this number
  bool lacks;        // its drawing is not in the package, and has not come
  bool asked;        // for it
  int64_t ask_at;    // not again before this, when it did not come
  does_t does;
  int64_t since;
  char note[72];     // WORKING: what it says it is doing
  char *text;        // ANSWERED: what it said, waiting for the person
  char talk[40];     // and in which conversation
  bool glad;
} agent_t;

typedef enum { APPROVAL, PROPOSAL, IN_APP, QUESTION, ROUTINE, SETTINGS, TEAM } kind_t;
typedef struct {
  kind_t kind;
  char id[40], agent[40], title[640], name[40];
  who_t is;          // PROPOSAL: the new agent's
  bool decide, seen;
  bool many;         // QUESTION: more than one of its options
  bool away;         // its answer does not go on in this conversation: nothing to wait for here
  bool drops;        // QUESTION: it can be left with no answer
  char note[64];     // under the agent's name, when it is not the usual
  char day[16], date[4], when[64], with[96];  // ROUTINE: when it runs next, how often
  who_t faces[FACES];                         // TEAM
  int team;
  bool long_;        // read in the box, whole, before it can be accepted
  char *text;
  char *raw, *answers;  // QUESTION: the card as it came, and what was answered so far, as it goes back
  int at, of;           // which of its questions is on the screen
} card_t;

typedef enum { ARRIVING, HOME, LISTENING, THINKING, STOPPING, REPLY, MOOD, ASLEEP, LOADING, TROUBLE } mode_t;

typedef enum { ASK_AGENTS, ASK_SAY, ASK_DECIDE, ASK_CREATE, ASK_STOP, ASK_ANSWER, ASK_DROP, ASK_CARD, ASK_LAST, ASK_FACE,
               ASK_LIST, ASK_OPEN, ASK_TALK, ASK_ROUTINE, ASK_TURN, ASK_RUN, ASK_GO, ASK_STOPPED } ask_t;  // CREATE: who the agents are changes
typedef struct { ask_t what; bool yes; char agent[40]; char body[2048]; } request_t;
#define REQUESTS 4

static agent_t *agents;   // AGENTS of them
static int count, cur;
static bool listed;       // the platform answered who they are
static card_t *cards;     // CARDS of them, the oldest first
static int ncards;
#define FREE_MS 15000
static int64_t hand_at = -FREE_MS;  // when the person last did something here: long after it, who needs them may take the screen
static request_t *requests;
static int nrequests;
static bool asking;

static uint16_t up[6];    // its screens that are open, the last one on top
static int nup;
static mode_t mode;
static int64_t mode_at;
static int64_t quiet_at;  // REPLY: when the voice, or the reading, ends; 0 while it speaks
static bool speaks;       // REPLY: with a voice
static int said;
static bool glad;         // REPLY: a good one
static char mood_words[96], trouble[96], trouble_help[200];
static bool mood_card;    // MOOD on the card's screen
static words_t reply, box, help, head;

// The answers to pick of the question on the screen.
static struct { char text[420]; words_t words; int y, h; } option[OPTIONS];
static int noptions, options_high;
// The last words with the agent here (S_LAST).
static struct { char *text; char note[48]; bool here, none, answered; } last;
// The menu and what is in it: rows that the platform writes, in the gadget's language.
typedef enum { NO_MARK, M_WAITS, M_TALKS, M_ROUTINES, M_TODAY, M_MENU } mark_t;
typedef enum { PLAIN_ROW, YELLOW_ROW, ORANGE_ROW, RED_ROW, DIM_ROW } row_tone_t;
typedef struct { char id[40], agent[40], title[96], note[96], end[6]; uint8_t mark, tone; } item_t;
#define ITEMS 24
#define MENU 4
static item_t menu[MENU], *items;
static int nmenu, nitems;
static struct { int of; bool here; } list;   // S_LIST: which row of the menu it is, and whether it came
static bool stale;                           // something happened: what the list says may have changed
static struct { char id[40], agent[40], title[48]; bool here, none, sent; } talk;
static struct { char id[40], agent[40], title[200], when[96], was[96]; bool here, on; } routine;
static struct { char id[40], agent[40], why[320]; } stopped;
static bool going;         // back to the main screen, one screen at a time
static bool back;          // on the main screen again: it goes on with what its agent has
static bool suggests;      // what is under the question is only the answer the agent would pick
static bool two;           // both fit as buttons under the question
static int picked = -1;    // the one just touched: it shows for a moment
static unsigned chosen;    // of a question that takes several
static int64_t picked_at, heard_at;

static int64_t now(void) { return api->now_ms(); }
static float since(int64_t at) { return (float)(int32_t)(now() - at) / 1000.0f; }
static bool shows(uint16_t s) { return nup && up[nup - 1] == s; }
static agent_t *me(void) { return cur < count ? &agents[cur] : NULL; }


static int find(const char *id) {
  for (int i = 0; i < count; i++)
    if (!strcmp(agents[i].id, id)) return i;
  return -1;
}

// ---------------------------------------------------------------- pictures

// The agent here and the ones beside it. The one on the screen is alive; the others are a picture, ready for a swipe.
static struct { pic_t hero, dots; int page; pose_t pose; bool on; } side[3];
static fig_t big, small, near;  // who is on the screen, the same or another in a header, and who is being made ready
static fig_t crowd[5];          // of a list, or of a card with several
static int64_t slid_at;         // two pages were drawn: the person is between them, and the agents hold still
static int64_t touched_at;      // the last thing the person did
static pic_t stage, strip;      // what else moves
static pic_t rows[5];           // of the list
static int row_page[5];
static int list_at;             // how far the list went, in units
static const back_t BLACK = {0};
static const who_t NOBODY = {.color = 0xFF8C24};

static pk_color_t light(const who_t *who) { return color_of(light_of(who->color)); }

static spot_t spot(int x, int y, int face) { return (spot_t){(float)x, (float)y, (float)face}; }
#define HERO sc(116, 196)
static spot_t hero_spot(const fig_t *f) { return fig_spot(f, spot(CX - HERO / 2, sc(154, 306) - HERO, HERO)); }
#define SMALL sc(84, 160)

static void drop_crowd(void) {
  for (int i = 0; i < 5; i++) fig_drop(&crowd[i]), pic_drop(&rows[i]);
}
static void drop_all(void) {
  for (int i = 0; i < 3; i++) pic_drop(&side[i].hero), pic_drop(&side[i].dots), side[i].on = false;
  fig_drop(&big), fig_drop(&small), fig_drop(&near), drop_crowd(), pic_drop(&stage), pic_drop(&strip), stills_drop();
}

static bool made(fig_t *f, const who_t *who, int size) {
  fig_is(f, who, size);
  return fig_work(f, WORK_MS);
}

// In a header, or smaller than when it is all there is. Until its picture is ready the big one of the same agent does.
static void paint_small(const who_t *who, act_t act, spot_t at, int size, float loud, const back_t *back) {
  static fig_t *shown;
  bool ok = made(&small, who, size);
  fig_t *f = ok ? &small : big.face && who_same(&big.who, who) ? &big : NULL;
  if (!f || !pic_room(&stage, sc(240, 400), sc(170, 310))) return;
  if (f == &small && shown == &big && who_same(&big.who, who)) fig_from(f, &big.pose);
  shown = f;
  at = fig_spot(f, at);
  fig_does(f, act), fig_paint(f, &stage, at.x, at.y, at.side, loud, back);
}

static void paint_dots(pic_t *p, int page) {
  int n = count > 9 ? 9 : count, d = dot(3) * 2, first = 0;
  p->w = 0;
  if (n < 2 || !pic_room(p, 19 * d, 2 * d)) return;
  if (count > n) first = page < n / 2 ? 0 : page > count - 1 - n / 2 ? count - n : page - n / 2;
  if (!pic_at(p, CX - n * d, sc(222, 408), 2 * n * d + d, d, 0)) return;
  for (int i = 0; i < n; i++)
    pic_rect(p, CX + (2 * i - n) * d + d / 2, sc(222, 408), d, d, first + i == page ? light(&agents[page].is) : api->tone(PK_TONE_RAISED));
}

static int slot_of(int page) {
  for (int i = 0; i < 3; i++)
    if (side[i].on && side[i].page == page) return i;
  return -1;
}

// A slot for `page`: a free one, or the farthest from the agent here.
static int slot_for(int page) {
  int s = slot_of(page), far = -1;
  if (s >= 0) return s;
  for (int i = 0; i < 3; i++) {
    int d = !side[i].on ? 1000 : side[i].page > cur ? side[i].page - cur : cur - side[i].page;
    if (d > far) far = d, s = i;
  }
  side[s].on = true, side[s].page = page, side[s].hero.w = 0;
  paint_dots(&side[s].dots, page);
  return s;
}

static bool paint_in(fig_t *f, int slot) {
  spot_t s = hero_spot(f);
  if (!pic_room(&side[slot].hero, sc(170, 310), sc(170, 320))) return false;
  bool painted = fig_paint(f, &side[slot].hero, s.x, s.y, s.side, 0, &BLACK);
  side[slot].pose = f->pose;
  return painted;
}

// How many swipes away it is.
static int far_from_here(const who_t *who) {
  int least = AGENTS;
  for (int i = 0; i < count; i++) {
    int d = i > cur ? i - cur : cur - i;
    if (d < least && who_same(who, &agents[i].is)) least = d;
  }
  return least;
}

static bool less(void) { return stills_less(far_from_here); }

// Who is on the screen gets ready; true when it can be drawn.
static bool own_glass(const who_t *who) { return who->finish == GLASS && who->path; }
static bool big_is(const who_t *who) {
  // The glass of an own shape takes seconds: it comes in flat when nobody could make its picture before, and is made next.
  static who_t flat;
  const agent_t *a = &agents[cur];
  // It gives up when there is no memory for it: tried again, less and less often, for there may be some later.
  static int64_t fine_at;
  static int tries, tried_on;
  if (tried_on != cur) tried_on = cur, tries = 0;
  if (!fig_gave_up(&big)) fine_at = now();
  else if (now() - fine_at > (int64_t)2000 << tries) fine_at = now(), tries += tries < 5, fig_drop(&big);
  int slot = slot_of(cur);
  bool shown = slot >= 0 && side[slot].hero.w, begun = big.face && who_same(&big.who, who);
  if (own_glass(who) && !begun && !fig_kept(who, HERO) && !(a->lit && still_has(&a->is)) && !(mode == HOME && shown)) flat = *who, flat.finish = FLAT, who = &flat;
  bool other = !big.face || !who_same(&big.who, who);
  if (other) fig_drop(&near);  // the memory of one is for the other
  fig_short = less;  // the glass of an own shape takes 1.3 MB while it is made: the pictures of the others are made again after it
  fig_is(&big, who, HERO);
  if (other && slot >= 0 && side[slot].hero.w && (who == &flat || who_same(who, &agents[cur].is))) fig_from(&big, &side[slot].pose);  // from the picture of it on the glass
  // With a picture of it on the glass there is time; with nothing there, all the time goes to it.
  bool ready = fig_work(&big, shown && !own_glass(who) ? 2 * WORK_MS : 3 * WORK_MS);
  fig_short = NULL;
  static int64_t lacks_at;
  if (other || !fig_lacks(&big)) lacks_at = now();
  if (fig_lacks(&big) && now() - lacks_at < 3000) return false;  // its drawing is on its way: not the face of somebody else before
  return ready && !face_step(big.face);  // never half made
}

// False when it would look the same as it is: each picture painted costs battery.
static bool paint_hero(int slot) {
  if (!big_is(&agents[side[slot].page].is)) return false;
  if (mode != ARRIVING) fig_does(&big, REST);
  if (mode == HOME && !side[slot].hero.w && !big.moved) fig_arrive(&big);  // the person was here before its picture
  if (!paint_in(&big, slot)) return false;
  // An own shape is flat in the picture kept of it, for there is no memory to make its glass beside this one: here it is.
  agent_t *a = &agents[side[slot].page];
  bool rests = mode == HOME && big.act == REST && since(big.born_at) > 2 && since(big.act_at) > 1;  // and not on its way in
  if (rests && own_glass(&a->is) && face_finish(big.face) == GLASS && !(a->lit && still_has(&a->is)))
    a->lit = still_keep(&a->is, &side[slot].hero, &side[slot].pose, far_from_here);
  return true;
}

// The picture of who is on a page, from the ones kept.
static bool from_still(int slot) {
  return pic_room(&side[slot].hero, sc(170, 310), sc(170, 320)) && still_get(&agents[side[slot].page].is, &side[slot].hero, &side[slot].pose);
}

// The picture of who is on `page`, at rest, to be kept. True while there is work; not when it cannot be made from here.
static void ask_face(agent_t *a);
static bool prepare(int page, bool glass) {
  agent_t *a = &agents[page];
  who_t who = a->is;
  if (fig_kept(&who, HERO)) glass = true;
  if (own_glass(&who) && !glass) who.finish = FLAT;
  fig_short = own_glass(&who) ? less : NULL;  // who is farther leaves for a moment
  fig_ahead(&near, &who, HERO);
  bool done = fig_work(&near, (own_glass(&who) ? 3 : 2) * WORK_MS);
  fig_short = NULL;
  if (near.poor) return fig_drop(&near), a->poor = cur + 1, false;  // when it is nearer there will be memory: nobody's face is better than another's
  if (fig_lacks(&near) && !who.path) return fig_drop(&near), a->lacks = true;
  if (!done || face_step(near.face)) return true;  // who is here did not move in this frame: there is time
  if (glass && face_finish(near.face) != GLASS) return fig_drop(&near), a->poor = cur + 1, false;
  int beside = slot_of(page), slot = slot_for(beside >= 0 ? page : cur ? cur - 1 : cur + 1);  // painted in the place of a neighbor, who comes back from its own
  fig_does(&near, REST), side[slot].hero.w = 0;
  bool ok = paint_in(&near, slot) && still_keep(&a->is, &side[slot].hero, &side[slot].pose, far_from_here);
  fig_drop(&near);
  if (beside < 0) side[slot].hero.w = 0;
  if (ok) a->lit = glass;
  else a->poor = cur + 1;
  return ok;
}

// The pictures of who is `from` to `to` steps of the way from here, a step to each side in turn.
static bool prepare_some(int from, int to, bool glass) {
  for (int i = from; i < to; i++) {
    int page = i & 1 ? cur - i / 2 : cur + i / 2;
    if (page < 0 || page >= count) continue;
    agent_t *a = &agents[page];
    if (glass) {
      if (own_glass(&a->is) && still_has(&a->is) && !a->lit && a->poor != cur + 1 && prepare(page, true)) return true;
      continue;
    }
    if (a->lacks && !a->is.path) {
      ask_face(a);
      continue;
    }
    if (!still_has(&a->is)) {
      if (a->poor == cur + 1) continue;
      if (!still_room(&a->is, far_from_here)) break;
      if (prepare(page, false)) return true;
      continue;
    }
    int beside = slot_of(page);
    if (i < 4 && (beside < 0 || !side[beside].hero.w)) return from_still(slot_for(page));
  }
  return false;
}

// Everybody else ready for a swipe, a little in each frame: the two beside first, whole, then the others. The glass of an
// own shape is made here, so that it is there when the person comes. True while there is work.
static bool prepare_others(void) {
  return prepare_some(2, 4, false) || prepare_some(2, 4, true) || prepare_some(4, 2 * count, false) || prepare_some(4, 2 * count, true);
}

// ---------------------------------------------------------------- the platform

static void pump(void) {
  if (asking || !nrequests) return;
  if (api->ask(requests[0].body, strlen(requests[0].body))) asking = true;
  else api->timer(T_ASK, 40, false);  // one at a time in the whole gadget
}

static request_t *request(ask_t what, bool yes, const char *agent) {
  if (nrequests == REQUESTS) return NULL;
  request_t *r = &requests[nrequests++];
  r->what = what, r->yes = yes;
  snprintf(r->agent, sizeof r->agent, "%s", agent ? agent : "");
  return r;
}

static void ask_agents(void) {
  for (int i = 0; i < nrequests; i++)
    if (requests[i].what == ASK_AGENTS) return;
  request_t *r = request(ASK_AGENTS, false, NULL);
  if (r) snprintf(r->body, sizeof r->body, "{\"op\":\"agents\"}"), pump();
}

static bool ask_say(const agent_t *a, const char *words) {
  request_t *r = request(ASK_SAY, false, a->id);
  if (!r) return false;
  int n = snprintf(r->body, sizeof r->body, "{\"op\":\"say\",\"agent\":\"%s\",\"key\":\"%08lx%08lx\",\"text\":\"", a->id, (unsigned long)api->random(), (unsigned long)api->random());
  n += (int)json_quote(r->body + n, sizeof r->body - (size_t)n - 2, words);
  memcpy(r->body + n, "\"}", 3);
  pump();
  return true;
}

static void ask_yes_no(ask_t what, const char *op, const char *id, bool yes, const char *agent) {
  request_t *r = request(what, yes, agent);
  if (!r) return;
  snprintf(r->body, sizeof r->body, "{\"op\":\"%s\",\"id\":\"%s\",\"yes\":%s}", op, id, yes ? "true" : "false");
  pump();
}

// Its drawing: only who is not one of Tucano's own needs it.
static void ask_face(agent_t *a) {
  if (a->asked || now() < a->ask_at || nrequests >= REQUESTS / 2) return;  // the person's own go first
  request_t *r = request(ASK_FACE, false, a->id);
  if (r) a->asked = true, snprintf(r->body, sizeof r->body, "{\"op\":\"face\",\"agent\":\"%s\"}", a->id), pump();
}

static void ask_last(const agent_t *a) {
  request_t *r = request(ASK_LAST, false, a->id);
  if (!r) return;
  int n = snprintf(r->body, sizeof r->body, "{\"op\":\"last\",\"agent\":\"%s\"", a->id);
  pk_clock_t c;  // the hours are the ones of the gadget's place: the platform may run in another
  if (api->clock(&c)) n += snprintf(r->body + n, sizeof r->body - n, ",\"clock\":%d", (c.weekday * 24 + c.hour) * 60 + c.min);
  snprintf(r->body + n, sizeof r->body - n, "}"), pump();
}

// What the person asked of it stops there too, as with Stop in the app.
static void ask_stop(const agent_t *a) {
  request_t *r = request(ASK_STOP, false, a->id);
  if (r) snprintf(r->body, sizeof r->body, "{\"op\":\"stop\",\"agent\":\"%s\"}", a->id), pump();
}

static float real(const char *value, float otherwise) {
  char text[16];
  if (!json_text(value, text, sizeof text)) return otherwise;
  const char *c = text;
  bool less = *c == '-';
  float v = 0, part = 1;
  for (c += less; *c >= '0' && *c <= '9'; c++) v = v * 10 + (float)(*c - '0');
  if (*c == '.')
    for (c++; *c >= '0' && *c <= '9'; c++) part /= 10, v += part * (float)(*c - '0');
  return c == text + less ? otherwise : less ? -v : v;
}

static uint32_t hex_of(const char *c) {
  uint32_t v = 0;
  for (; *c; c++) v = v << 4 | (uint32_t)(*c <= '9' ? *c - '0' : (*c | 32) - 'a' + 10);
  return v & 0xFFFFFF;
}

static int thousandths(float v) { return (int)(v * 1000 + (v < 0 ? -.5f : .5f)); }
static const char *const FINISH[] = {"plain", "tuca", "flat", "glass", "plush"};
static bool ask_with(ask_t what, const char *op, const char *key, const char *id, bool yes) {
  request_t *r = request(what, yes, id);
  if (!r) return api->toast(T("failed")), false;
  int n = snprintf(r->body, sizeof r->body, "{\"op\":\"%s\",\"%s\":\"%s\",\"on\":%s", op, key, id, yes ? "true" : "false");
  pk_clock_t c;  // the hours are the ones of the gadget's place
  if (api->clock(&c)) n += snprintf(r->body + n, sizeof r->body - (size_t)n, ",\"clock\":%d", (c.weekday * 24 + c.hour) * 60 + c.min);
  snprintf(r->body + n, sizeof r->body - (size_t)n, "}"), pump();
  return true;
}
static const char *const LISTS[MENU] = {"waits", "talks", "routines", "today"};
static void ask_list(const char *of) {
  for (int i = 0; i < nrequests; i++)
    if (requests[i].what == ASK_LIST && !strcmp(requests[i].agent, of)) return;
  if (nrequests < REQUESTS) ask_with(ASK_LIST, "list", "of", of, false);
}

static void take_look(const char *look, who_t *is) {
  char text[16];
  *is = (who_t){.finish = PLAIN, .color = 0x3B9EEA, .eyes = {0, 0, 1, 1}};
  for (int i = 0; i < 5; i++)
    if (json_is(json_get(look, "finish"), FINISH[i])) is->finish = (finish_t)i;
  if (json_text(json_get(look, "color"), text, sizeof text) == 7) is->color = hex_of(text + 1);
  if (is->finish < FLAT) return;
  json_text(json_get(look, "id"), is->id, sizeof is->id);
  json_text(json_get(look, "of"), text, sizeof text);
  for (const char *c = text; *c >= '0' && *c <= '9'; c++) is->of = is->of * 10 + (uint32_t)(*c - '0');
  const char *e = json_first(json_get(look, "eyes"));
  if (!e) return;
  float *to[4] = {&is->eyes.x, &is->eyes.y, &is->eyes.spacing, &is->eyes.scale};
  for (int i = 0; i < 4; i++, e = json_next(e)) *to[i] = (float)thousandths(real(e, i > 1)) * .001f;  // as it is remembered, so it is the same one
}

// A text of the platform, as the gadget can show it.
static size_t take_text(const char *value, char *out, size_t room) {
  json_text(value, out, room);
  return api->readable(out, room, out);
}

static void set_mode(mode_t m);
static void frame_main(void);
static void settle(void);

// The outline of the last own shape that was here: a line of text, so it does not have to come again after the gadget was off.
#define OUTLINE 240
static void keep_outline(const who_t *who) {
  char keep[OUTLINE + 12];
  if (!who->path || strlen(who->path) >= OUTLINE) return;
  int n = snprintf(keep, sizeof keep, "%lu\n%s", (unsigned long)who->of, who->path);
  if (n < (int)sizeof keep) api->set("outline", keep, (size_t)n);
}
// Remembers the one it was on, so it is there as soon as the app opens.
static void keep_agent(void) {
  agent_t *a = me();
  if (!a) return;
  char keep[200];
  const eyes_t *e = &a->is.eyes;
  int n = snprintf(keep, sizeof keep, "%s\n%s\n%s\n%d\n%lu\n%lu\n%d\n%d\n%d\n%d", a->id, a->name, a->is.id, (int)a->is.finish, (unsigned long)a->is.color, (unsigned long)a->is.of,
                   thousandths(e->x), thousandths(e->y), thousandths(e->spacing), thousandths(e->scale));
  if (n < (int)sizeof keep) api->set("agent", keep, (size_t)n);
  keep_outline(&a->is);
}

static void recall_outline(who_t *who) {
  char keep[OUTLINE + 13];
  size_t n = who->path || who->finish < FLAT ? 0 : api->get("outline", keep, sizeof keep - 1);
  if (!n || n >= sizeof keep) return;
  keep[n] = 0;
  char *path = strchr(keep, '\n');
  uint32_t of = 0;
  for (const char *c = keep; *c >= '0' && *c <= '9'; c++) of = of * 10 + (uint32_t)(*c - '0');
  if (path && of == who->of && (who->path = api->alloc(strlen(path)))) memcpy(who->path, path + 1, strlen(path));
}
static void recall_agent(void) {
  char keep[201];
  size_t n = api->get("agent", keep, sizeof keep - 1);
  if (!n || n >= sizeof keep) return;
  keep[n] = 0;
  agent_t *a = &agents[0];
  char *part[3] = {a->id, a->name, a->is.id}, *c = keep;
  const size_t room[3] = {sizeof a->id, sizeof a->name, sizeof a->is.id};
  float v[7] = {0};
  uint32_t whole[7] = {0};
  for (int i = 0; i < 10; i++) {
    char *end = strchr(c, '\n');
    if (!end && i < 9) return memset(a, 0, sizeof *a), (void)0;
    if (end) *end = 0;
    if (i < 3) snprintf(part[i], room[i], "%s", c);
    else {
      for (const char *d = c + (*c == '-'); *d >= '0' && *d <= '9'; d++) whole[i - 3] = whole[i - 3] * 10 + (uint32_t)(*d - '0');
      v[i - 3] = (float)(int32_t)whole[i - 3] * (*c == '-' ? -.001f : .001f);
    }
    if (end) c = end + 1;
  }
  a->is.finish = whole[0] <= PLUSH ? (finish_t)whole[0] : PLAIN, a->is.color = whole[1] & 0xFFFFFF, a->is.of = whole[2];
  a->is.eyes = (eyes_t){v[3], v[4], v[5], v[6]};
  recall_outline(&a->is), count = 1, cur = 0;
}

static void agent_gone(agent_t *a) { api->free(a->text), api->free(a->is.path), memset(a, 0, sizeof *a); }

static void took_agents(const char *data) {
  static agent_t was;  // one at a time, swapped into its place
  char here[40] = "", id[40];
  who_t is;
  bool other = false;  // the one on the screen looks different now
  if (me()) memcpy(here, me()->id, sizeof here);
  int n = 0;
  for (const char *v = json_first(json_get(data, "agents")); v && n < AGENTS; v = json_next(v)) {
    if (!json_text(json_get(v, "id"), id, sizeof id)) continue;
    int at = -1;
    for (int i = n; i < count; i++)
      if (!strcmp(agents[i].id, id)) at = i;
    if (at < 0) {  // a new one: the one in its place goes to the end
      if (count < AGENTS) at = count++, memset(&agents[at], 0, sizeof agents[at]);
      else at = count - 1, agent_gone(&agents[at]);
    }
    if (at != n) was = agents[n], agents[n] = agents[at], agents[at] = was;
    agent_t *a = &agents[n++];
    memcpy(a->id, id, sizeof a->id);
    take_text(json_get(v, "name"), a->name, sizeof a->name), take_text(json_get(v, "role"), a->role, sizeof a->role);
    take_look(json_get(v, "look"), &is);
    if (is.of == a->is.of) is.path = a->is.path;
    else api->free(a->is.path), a->lacks = a->asked = false, a->ask_at = 0;
    recall_outline(&is);
    if (!who_same(&is, &a->is)) a->lit = false;
    other |= !strcmp(id, here) && !who_same(&is, &a->is);
    a->is = is;
  }
  for (int i = n; i < count; i++) agent_gone(&agents[i]);
  count = n, listed = true;
  int at = find(here), slot = slot_of(cur);
  cur = at < 0 ? 0 : at;
  if (slot >= 0 && at >= 0) side[slot].page = cur, paint_dots(&side[slot].dots, cur);  // who is on the screen has another place in the list: its picture stays
  else slot = slot_of(cur);
  bool stays = slot >= 0 && !other && !strcmp(here, cur < count ? agents[cur].id : "");
  for (int i = 0; i < 3; i++) side[i].on = stays && i == slot;
  api->pages(S_MAIN, count, cur);
  if (mode == LOADING && count && shows(S_MAIN)) api->play("pronto.wav");
  if (mode == LOADING || mode == TROUBLE || !count || at < 0) settle();
  if ((at < 0 || other) && mode == HOME) set_mode(ARRIVING);  // a new look comes in as who arrives
  if (mode == HOME && me()) slot = slot_for(cur), paint_dots(&side[slot].dots, cur), paint_hero(slot);
  keep_agent();
  api->redraw();
}

// ---------------------------------------------------------------- what is on the main screen

static bool dropping;   // a question the person may take back: are they sure?
static bool card_over;  // the one on the screen: its screens, which may be two, leave
static bool asks(void) { return ncards && !card_over && cards[0].kind == QUESTION && !mood_card && (shows(S_CARD) || shows(S_OPTIONS)); }

// Where holding the screen is speaking: to the agent here, or in answer to its question.
static void hear_here(void) {
  api->listen(shows(S_MAIN) ? mode != LOADING && count > 0 : shows(S_LAST) ? count > 0 : shows(S_TALK) ? talk.here : asks() && picked < 0);
}

static bool arrives;  // it comes in as soon as its picture is ready
static void set_mode(mode_t m) {
  mode = m, mode_at = now();
  strip.w = 0;
  if (m != LISTENING && m != THINKING) stage.w = 0;  // what is on the glass stays, and moves on from where it was: black in between is a blink
  int here = slot_of(cur);
  if (here >= 0 && m == ARRIVING) side[here].hero.w = 0;
  arrives = m == ARRIVING;
  hear_here();
  api->redraw();
}

static void trouble_is(const char *title, const char *why) {
  snprintf(trouble, sizeof trouble, "%s", title), snprintf(trouble_help, sizeof trouble_help, "%s", why);
}

static int16_t reply_width(void) {
  int16_t x, w;
  if (!ROUND) return 216;
  api->span((int16_t)un(sc(0, 216)), (int16_t)un(sc(0, 356)), &x, &w);
  return (int16_t)(w - 16);  // the ring of the voice
}

static void start_reply(agent_t *a) {
  api->notice_over(a->id);
  reply.s = a->text;
  words_cut(&reply, ROUND ? PK_SIZE_HEAD : PK_SIZE_LEAD, reply_width());
  glad = a->glad;
  a->does = CALM;
  set_mode(REPLY);
  api->scroll_to(0, true);
  speaks = api->say_as(a->text, a->id), said = 0;
  if (!speaks) api->play("pronto.wav");  // the voice, when there is one, is the announcement
  int reading = 2500 + (int)strlen(a->text) * 55;
  quiet_at = speaks ? 0 : now() + reading;
}

static void sleeping(const agent_t *a, const char *why) {
  char title[80], name[40];
  snprintf(title, sizeof title, T("sleeps"), words_fit(name, sizeof name, PK_SIZE_HEAD, 110, a->name));
  trouble_is(title, why), set_mode(ASLEEP);
}

// What the agent here is doing now.
static void settle(void) {
  agent_t *a = me();
  if (!a) {
    if (listed) trouble_is(T("nobody"), T("nobody_help"));
    set_mode(listed ? TROUBLE : LOADING);
  } else if (a->does == ANSWERED && a->text && shows(S_MAIN)) {
    start_reply(a);
  } else if (a->does == WORKING) {
    set_mode(THINKING);
  } else {
    set_mode(HOME);
  }
}

static void show_mood(const char *words, bool on_card) {
  mood_card = on_card;
  snprintf(mood_words, sizeof mood_words, "%s", words);
  if (!on_card) set_mode(MOOD);
  else mode_at = now(), stage.w = 0, api->redraw();
}

// The answer was said, or read.
static void reply_over(void) {
  if (glad) show_mood(T("glad"), false);
  else settle();
}

// ---------------------------------------------------------------- cards

static void card_gone(int i) {
  api->notice_over(cards[i].id);
  api->free(cards[i].text), api->free(cards[i].raw), api->free(cards[i].answers);
  for (; i + 1 < ncards; i++) cards[i] = cards[i + 1];
  if (ncards) memset(&cards[--ncards], 0, sizeof *cards);
}
// Of whom a card is; one of nobody on the list is anybody's, or nobody would see it.
static bool card_of(const card_t *c, const agent_t *a) { return a && (!strcmp(c->agent, a->id) || find(c->agent) < 0); }
static void front(int i) {  // the card at 0 is the one on the screen
  card_t c = cards[i];
  for (; i > 0; i--) cards[i] = cards[i - 1];
  cards[0] = c;
}
static bool front_of(const agent_t *a) {
  for (int i = 0; i < ncards; i++)
    if (card_of(&cards[i], a)) return front(i), true;
  return false;
}
static void open_card(void);
// The card on the screen is over: the next one of the same agent, or back to where the person was.
static void card_next(void) {
  char whose[40];
  memcpy(whose, cards[0].agent, sizeof whose);
  card_gone(0);
  int i = find(whose);
  card_over = i < 0 || !front_of(&agents[i]);
  if (!card_over && shows(S_CARD)) open_card();
  else picked = -1, api->pop();
}

static const who_t *card_look(const card_t *c) {
  int i = find(c->agent);
  return c->kind == PROPOSAL || i < 0 ? &c->is : &agents[i].is;
}
static const char *card_agent(const card_t *c) {
  int i = find(c->agent);
  return i >= 0 ? agents[i].name : T("name");
}

static rect_t box_at(int y, int h) {
  rect_t r = {sc(12, 0), y, sc(216, 0), h};
  if (ROUND) {
    int16_t x, w;
    api->span((int16_t)un(r.y), (int16_t)un(r.y + r.h), &x, &w);
    r.x = px(x + 6), r.w = px(w - 12);
  }
  return r;
}
static rect_t box_of(const card_t *c) {
  return c->kind == PROPOSAL ? box_at(sc(92, 204), sc(70, 108)) : c->kind == TEAM ? box_at(sc(96, 200), sc(66, 108)) : box_at(sc(68, 134), sc(94, 172));
}
#define LAST_BOX box_at(sc(68, 134), sc(94, 172))
#define TALK_BOX box_at(sc(38, 98), sc(158, 214))
static int16_t question_width(void) {
  int16_t x, w;
  if (!ROUND) return 216;
  api->span((int16_t)un(sc(0, 156)), (int16_t)un(sc(0, 270)), &x, &w);
  return (int16_t)(w - 12);
}

static rect_t button_right(void);
enum { NORMAL, QUIET, YELLOW };  // of a paragraph
static void add(card_t *c, int tone, const char *text);
static char scratch[TEXT_MAX], piece[TEXT_MAX];

// The question the person is at, out of the card as it came.
static void load_question(card_t *c) {
  const char *q = json_first(json_get(c->raw, "questions"));
  for (int i = 0; q && i < c->at; i++) q = json_next(q);
  take_text(json_get(q, "text"), c->title, sizeof c->title);
  c->text[0] = 0;
  if (!c->at) {  // what the agent wrote goes with the first one
    json_text(json_get(c->raw, "text"), scratch, sizeof scratch), words_plain(scratch), api->readable(scratch, sizeof scratch, scratch);
    add(c, QUIET, scratch);
    if (json_true(json_get(c->raw, "more"))) add(c, QUIET, T("the_rest"));
  }
  char at[8] = "";
  json_text(json_get(q, "suggested"), at, sizeof at);
  int suggested = at[0] >= '0' && at[0] <= '9' && !at[1] ? at[0] - '0' : -1;
  c->many = json_true(json_get(q, "many")), chosen = 0;
  noptions = 0, options_high = 0, two = true, suggests = false, picked = -1;
  for (const char *o = json_first(json_get(q, "choices")); o && noptions < OPTIONS; o = json_next(o), noptions++) {
    int i = noptions;
    take_text(o, option[i].text, sizeof option[i].text);
    option[i].words.s = option[i].text, words_cut(&option[i].words, PK_SIZE_LEAD, (int16_t)un(sc(150, 222)));
    int high = option[i].words.n * px(20) + px(21), least = sc(61, 86);
    option[i].y = options_high, option[i].h = high > least ? high : least;
    options_high += option[i].h + px(12);
    if (api->text_width(PK_SIZE_LEAD, option[i].text) > un(button_right().w) - 8) two = false;
    if (i == suggested && !c->text[0]) {
      snprintf(piece, sizeof piece, T("suggests"), option[i].text);
      add(c, QUIET, piece), suggests = true;
    }
  }
  two &= noptions == 2 && !c->many;
}

static int16_t routine_width(void) { return (int16_t)un(sc(240, 466) - sc(100, 218) - sc(12, 40)); }
// Beside its day: what, how often and when next. One that says more is read in the box.
static void routine_fits(card_t *c) {
  words_cut(&head, PK_SIZE_STRONG, routine_width());
  c->long_ = head.n > 2 || !head.whole || api->text_width(PK_SIZE_BODY, c->when) > routine_width() || api->text_width(PK_SIZE_SMALL, c->with) > routine_width();
}

static void open_card(void) {
  if (!ncards) return;
  card_t *c = &cards[0];
  card_over = dropping = false, c->seen = true, mood_card = false, stage.w = 0;
  if (c->kind == QUESTION) load_question(c);
  // What fits as a question is one; anything longer is read in the box, whole.
  bool question = c->kind == QUESTION;
  help.s = c->text, words_cut(&help, PK_SIZE_BODY, question_width());
  head.s = c->title, words_cut(&head, ROUND ? PK_SIZE_DISPLAY : PK_SIZE_HEAD, question_width());
  // A question may take two lines, and with answers to pick the line on speaking is under it.
  int most = 4 - (head.n > 1) - (question && noptions);
  if (question && suggests && help.n >= most) c->text[0] = 0, help.n = 0;  // only a help: the question comes first
  c->long_ = c->kind == PROPOSAL || c->kind == SETTINGS || c->kind == TEAM || help.n >= most || head.n > (question || c->kind == IN_APP ? 2 : 1) || !head.whole;
  if (c->kind == ROUTINE) routine_fits(c);
  if (c->kind == APPROVAL && c->text[0] && strchr(c->text, '\n')) c->long_ = true;
  if (question && c->long_) {  // all of it goes in the box, the question first
    size_t n = strlen(c->title), rest = strlen(c->text);
    if (n + rest + 2 > TEXT_MAX + 400) rest = 0;
    memmove(c->text + n + 1, c->text, rest), memcpy(c->text, c->title, n);
    c->text[n] = rest ? '\n' : 0, c->text[n + 1 + rest] = 0;
  }
  if (c->long_) box.s = c->text, words_cut(&box, PK_SIZE_SMALL, (int16_t)(un(box_of(c).w) - 26));
  if (c->long_ && !box.whole) c->decide = false;
  api->scroll_to(0, true);
  api->redraw();
}

static card_t *new_card(kind_t kind, const char *data) {
  char id[40];
  if (!json_text(json_get(data, "id"), id, sizeof id)) return NULL;
  for (int i = 0; i < ncards; i++)
    if (!strcmp(cards[i].id, id)) {
      if (kind != QUESTION || !cards[i].raw || !strcmp(cards[i].raw, data)) return NULL;  // it came again
      card_gone(i);  // answered elsewhere, and this is the next one of the same message
      break;
    }
  if (ncards == CARDS) card_gone(shows(S_CARD) || shows(S_OPTIONS));  // the oldest that is not on the screen
  card_t *c = &cards[ncards];
  memset(c, 0, sizeof *c);
  if (!(c->text = api->alloc(TEXT_MAX + 400))) return NULL;
  c->kind = kind, memcpy(c->id, id, sizeof c->id);
  json_text(json_get(data, "agent"), c->agent, sizeof c->agent);
  take_look(json_get(data, "look"), &c->is);
  c->decide = json_true(json_get(data, "decide"));
  ncards++;
  return c;
}

// One more paragraph of the card.
static void add(card_t *c, int tone, const char *text) {
  size_t n = strlen(c->text), room = TEXT_MAX + 400 - n;
  if (!text[0]) return;
  if (strlen(text) * (tone ? 2 : 1) + 8 > room) {
    c->decide = false;
    return;
  }
  n += (size_t)snprintf(c->text + n, room, "%s%s", n ? "\n" : "", tone == QUIET ? "\1" : tone ? "\2" : "");
  if (!tone) {
    snprintf(c->text + n, TEXT_MAX + 400 - n, "%s", text);
    return;
  }
  for (char *o = c->text + n; *text; text++) {
    *o++ = *text, *o = 0;
    if (*text == '\n') *o++ = (char)tone, *o = 0;
  }
}

// `scratch` and `piece` take one text at a time. What the person decides on is shown as it came: a character without a drawing is a "?", never left
// out, and what does not fit whole cannot be accepted here.
static void append(char *to, const char *text) {
  size_t n = strlen(to);
  snprintf(to + n, TEXT_MAX - n, "%s", text);
}

static void make_approval(card_t *c, const char *data) {
  take_text(json_get(data, "title"), c->title, sizeof c->title);
  bool body = json_text(json_get(data, "body"), scratch, sizeof scratch) > 0;
  if (!c->decide) {
    add(c, QUIET, T("in_app"));
    c->kind = IN_APP;
    return;
  }
  char name[40];
  if (json_true(json_get(data, "risk"))) snprintf(c->note, sizeof c->note, "%s", T("risk"));
  // In the box the title goes first: beside the agent it may not fit whole.
  take_text(json_get(data, "detail"), piece, sizeof piece);
  if (body) {
    if (strcmp(words_fit(name, sizeof name, PK_SIZE_SMALL, 140, c->title), c->title)) add(c, NORMAL, c->title);
    add(c, QUIET, piece), add(c, NORMAL, scratch);
    if (!strchr(c->text, '\n')) add(c, QUIET, " ");
  } else {
    add(c, QUIET, piece);
  }
}

static void make_proposal(card_t *c, const char *data) {
  char value[200], name[80];
  take_text(json_get(data, "name"), c->name, sizeof c->name);
  words_fit(name, sizeof name, PK_SIZE_LEAD, ROUND ? 150 : 80, c->name);
  snprintf(c->title, sizeof c->title, T("create_ask"), name);
  take_text(json_get(data, "role"), scratch, sizeof scratch), add(c, NORMAL, scratch);
  take_text(json_get(data, "why"), scratch, sizeof scratch), add(c, QUIET, scratch);
  const char *gets = json_first(json_get(data, "gets"));
  if (gets) add(c, QUIET, T("will_use"));
  for (; gets; gets = json_next(gets)) {
    json_text(json_get(gets, "name"), scratch, sizeof scratch);
    if (json_text(json_get(gets, "level"), value, sizeof value)) {
      char key[32];
      snprintf(key, sizeof key, "level_%.20s", value);
      const char *said_ = T(key);
      append(scratch, ", "), append(scratch, strcmp(said_, key) ? said_ : value);
    }
    static const char *const MORE[] = {"when", "value", "prompt"};
    for (int i = 0; i < 3; i++)
      if (json_text(json_get(gets, MORE[i]), piece, sizeof piece)) append(scratch, ": "), append(scratch, piece);
    add(c, NORMAL, scratch);
  }
  if (json_text(json_get(data, "instructions"), scratch, sizeof scratch)) add(c, QUIET, T("is_told")), add(c, NORMAL, scratch);
  if (!c->decide) add(c, QUIET, T("in_app"));
}

// The part `i` of a text with commas between them: the days of the week, the months.
static void part_of(const char *list, int i, char *out, size_t room) {
  while (i-- > 0 && list) list = strchr(list, ','), list += list != NULL;
  const char *end = list ? strchr(list, ',') : NULL;
  size_t n = end ? (size_t)(end - list) : list ? strlen(list) : 0;
  if (n > room - 1) n = room - 1;
  memcpy(out, list ? list : "", n), out[n] = 0;
}
static int number(const char *value) {
  char text[12];
  int v = 0;
  size_t n = json_text(value, text, sizeof text);
  for (size_t i = text[0] == '-'; i < n && text[i] >= '0' && text[i] <= '9'; i++) v = v * 10 + text[i] - '0';
  return text[0] == '-' && n ? -v : v;
}
typedef struct { int in, day, month, weekday, hour, min; } moment_t;
static moment_t moment(const char *v) {
  char time[8] = "";
  json_text(json_get(v, "time"), time, sizeof time);
  bool ok = strlen(time) == 5;
  return (moment_t){.in = number(json_get(v, "in")), .day = number(json_get(v, "d")), .month = number(json_get(v, "m")), .weekday = number(json_get(v, "weekday")),
                    .hour = ok ? (time[0] - '0') * 10 + time[1] - '0' : 0, .min = ok ? (time[3] - '0') * 10 + time[4] - '0' : 0};
}
static void hour_of(const moment_t *m, char *out, size_t room) { snprintf(out, room, T(m->min ? "hour_min" : "hour"), m->hour, m->min); }
// "SEX 26 DEZ"
static void day_of(const moment_t *m, char *out, size_t room) {
  char week[12], month[12];
  part_of(T("week"), m->weekday, week, sizeof week), part_of(T("months"), m->month - 1, month, sizeof month);
  snprintf(out, room, "%s %d %s", week, m->day, month);
}

// A routine the agent has just set up: it is on, and the person may turn it off here.
static void make_routine(card_t *c, const char *data) {
  char hour[16], day[32];
  moment_t m = moment(json_get(data, "next"));
  take_text(json_get(data, "title"), c->title, sizeof c->title), take_text(json_get(data, "when"), c->when, sizeof c->when);
  snprintf(c->note, sizeof c->note, "%s", T("new_routine"));
  part_of(T("week"), m.weekday, c->day, sizeof c->day), snprintf(c->date, sizeof c->date, "%d", m.day % 100);
  hour_of(&m, hour, sizeof hour);
  if (m.in == 0 || m.in == 1) snprintf(day, sizeof day, "%s", T(m.in ? "tomorrow" : "today_is"));
  else day_of(&m, day, sizeof day);
  snprintf(piece, sizeof piece, T("next_at"), day, hour);
  // All of it, for the box.
  add(c, NORMAL, c->title), add(c, YELLOW, c->when), add(c, QUIET, piece);
  snprintf(c->with, sizeof c->with, T("next_run"), day);
}

// A value of a setting: the platform's words, or one of ours by its name.
static void take_setting(const char *value, char *out, size_t room) {
  char is[24], key[32];
  if (!json_text(json_get(value, "is"), is, sizeof is)) {
    json_text(value, out, room);
    return;
  }
  snprintf(key, sizeof key, "is_%s", is), snprintf(out, room, "%s", T(key));
}
static void make_settings(card_t *c, const char *data) {
  char who[48], field[32], key[40], about[80], value[400];
  snprintf(c->note, sizeof c->note, "%s", T("wants_change")), snprintf(c->title, sizeof c->title, "%s", T("wants_change"));
  for (const char *v = json_first(json_get(data, "changes")); v; v = json_next(v)) {
    take_text(json_get(v, "who"), who, sizeof who), json_text(json_get(v, "field"), field, sizeof field);
    snprintf(key, sizeof key, "set_%s", field);
    const char *name = T(key);
    if (!strcmp(name, key)) name = field;
    if (take_text(json_get(v, "about"), about, sizeof about)) snprintf(piece, sizeof piece, "%s, %s", who, about);
    else snprintf(piece, sizeof piece, T("field_of"), name, who);
    add(c, QUIET, piece);
    take_setting(json_get(v, "from"), value, sizeof value), snprintf(piece, sizeof piece, T("was"), value), add(c, NORMAL, piece);
    take_setting(json_get(v, "to"), value, sizeof value), snprintf(piece, sizeof piece, T("will_be"), value), add(c, YELLOW, piece);
  }
}

static void make_team(card_t *c, const char *data) {
  for (const char *a = json_first(json_get(data, "agents")); a; a = json_next(a), c->team++) {
    if (c->team < FACES) take_look(json_get(a, "look"), &c->faces[c->team]);
    json_text(json_get(a, "name"), scratch, sizeof scratch), append(scratch, ": ");
    json_text(json_get(a, "does"), piece, sizeof piece), append(scratch, piece), add(c, NORMAL, scratch);
  }
  snprintf(c->title, sizeof c->title, T("create_team"), c->team);
  const char *gets = json_first(json_get(data, "gets"));
  if (gets) add(c, QUIET, T("they_use"));
  for (; gets; gets = json_next(gets)) json_text(gets, scratch, sizeof scratch), add(c, NORMAL, scratch);
  if (json_text(json_get(data, "approvals"), scratch, sizeof scratch)) add(c, QUIET, T("they_ask")), add(c, NORMAL, scratch);
  add(c, QUIET, T("told_in_app"));
}

// ---------------------------------------------------------------- what comes from the platform

static agent_t *agent_of(const char *data) {
  char id[40];
  int i = json_text(json_get(data, "agent"), id, sizeof id) ? find(id) : -1;
  if (i < 0) ask_agents();  // a new one
  return i < 0 ? NULL : &agents[i];
}

static void on_words(const char *data, bool progress) {
  agent_t *a = agent_of(data);
  if (!a) return;
  json_text(json_get(data, "text"), scratch, sizeof scratch);
  bool good = words_glad(scratch);
  words_plain(scratch), api->readable(scratch, sizeof scratch, scratch);
  if (progress) {
    a->does = WORKING, a->since = now();
    snprintf(a->note, sizeof a->note, "%.70s", scratch);
    api->readable(a->note, sizeof a->note, a->note);  // a character cut in half goes
    for (char *c = a->note; *c; c++)
      if (*c == '\n') *c = 0;
    if (a == me() && (mode == HOME || mode == ASLEEP)) settle();
    api->redraw();
    return;
  }
  if (!a->text && !(a->text = api->alloc(TEXT_MAX + 80))) return;
  if (json_true(json_get(data, "more"))) snprintf(a->text, TEXT_MAX + 80, "%s\n\1%s", scratch, T("the_rest"));
  else snprintf(a->text, TEXT_MAX + 80, "%s", scratch);
  a->glad = good, a->does = ANSWERED, a->since = now(), a->talk[0] = 0;
  json_text(json_get(data, "talk"), a->talk, sizeof a->talk);
  char toast[80];
  if (!a->text[0]) {  // only a picture: its mood is the answer
    a->does = CALM;
    if (!good) snprintf(toast, sizeof toast, T("new_answer"), a->name), api->toast(toast);
    if (a != me() || !shows(S_MAIN)) return;
    if (good) show_mood(T("glad"), false);
    else settle();
    return;
  }
  bool here = nup && api->show(up[nup - 1]);  // the light may have gone off over it, or the person be in the quick access
  if (here && shows(S_MAIN) && a == me() && mode != LISTENING && mode != REPLY) return settle();
  if (here && a == me() && (shows(S_CARD) || shows(S_OPTIONS))) return;  // its words come by themselves once the card is over
  if (here && shows(S_TALK) && !strcmp(a->talk, talk.id)) return;  // said right there (say_talk)
  if (here) {  // the person is with another one, or reads something: its words come after (next_answer)
    snprintf(toast, sizeof toast, T("new_answer"), a->name);
    api->toast(toast), api->play("pronto.wav"), api->redraw();
    return;
  }
  api->sound_for(PK_WHEN_NOTICE, "pronto.wav");
  if (!nup) {
    cur = (int)(a - agents);
    if (api->show(S_MAIN)) return;
  }
  snprintf(toast, sizeof toast, T("new_answer"), a->name);
  api->notify(&(pk_notice_t){.id = a->id, .kind = PK_NOTICE_REPLY, .who = a->name, .title = toast, .text = scratch, .many = T("new_answers")});
}

// Told in the core's queue, as the person is in the middle of something else. An approval whose words all show in the
// notice is decided right there; the others open here, where nothing is accepted before it was read to the end.
#define NOTICE_FITS 70
static void notify_card(const card_t *c) {
  bool here = c->kind == APPROVAL && c->decide && strlen(c->text) < NOTICE_FITS;
  char *o = scratch;
  for (const char *p = c->text; *p && o < scratch + 500; p++)
    if (*p != '\1' && *p != '\2') *o++ = *p;
  *o = 0;
  api->notify(&(pk_notice_t){.id = c->id, .kind = PK_NOTICE_ASK, .who = find(c->agent) < 0 ? NULL : card_agent(c), .title = c->title, .text = scratch,
                             .option = {here ? T("no") : NULL, here ? T("yes") : NULL}});
}

static bool straight;  // the person opened a card's notice: the main screen goes on to it at once
static card_t *make_card(kind_t kind, const char *data) {
  if (kind >= ROUTINE && !json_true(json_get(data, "decide"))) kind = IN_APP;  // what cannot be decided here is not half shown
  card_t *c = new_card(kind, data);
  if (!c) return NULL;
  c->away = json_true(json_get(data, "away"));
  if (kind == ROUTINE) make_routine(c, data);
  else if (kind == SETTINGS) make_settings(c, data);
  else if (kind == TEAM) make_team(c, data);
  else if (kind == PROPOSAL) make_proposal(c, data);
  else if (kind == APPROVAL) make_approval(c, data);
  else if (kind == QUESTION) {
    size_t n = strlen(data) + 1;
    for (const char *q = json_first(json_get(data, "questions")); q; q = json_next(q)) c->of++;
    c->drops = json_true(json_get(data, "drop"));
    c->raw = api->alloc(n), c->answers = api->alloc(ANSWERS_MAX), c->decide = true;
    if (!c->of || !c->raw || !c->answers) return card_gone(ncards - 1), NULL;
    memcpy(c->raw, data, n), c->answers[0] = 0;
    take_text(json_get(json_first(json_get(data, "questions")), "text"), c->title, sizeof c->title);  // for a notice
    if (!c->title[0]) return card_gone(ncards - 1), NULL;
  } else {
    snprintf(c->title, sizeof c->title, "%s", T("open_app"));
    json_text(json_get(data, "text"), scratch, sizeof scratch), words_plain(scratch), api->readable(scratch, sizeof scratch, scratch);
    add(c, QUIET, scratch[0] ? scratch : T("open_app_help"));
  }
  return c;
}
static void on_card(kind_t kind, const char *data) {
  char open[40] = "";  // the one on the screen
  if (ncards && (shows(S_CARD) || shows(S_OPTIONS))) memcpy(open, cards[0].id, sizeof open);
  int before = ncards;
  card_t *c = make_card(kind, data);
  if (!c) return;
  kind = c->kind;
  int i = find(c->agent);
  bool holds = kind <= QUESTION && !c->away;  // the others do not stop it: it goes on, and tells when it is over
  if (holds && i >= 0 && agents[i].does == WORKING) {
    agents[i].does = CALM;
    if (i == cur && (mode == THINKING || mode == STOPPING)) settle();  // put aside, it says that it waits, not that it thinks
  }
  if (open[0] && ncards == before && !strcmp(open, c->id)) {  // it takes the place of the one the person had there
    front(ncards - 1);
    api->play("chama.wav"), picked = -1;
    if (shows(S_OPTIONS)) api->pop();  // which opens the card under it
    else open_card();
    return;
  }
  api->sound_for(PK_WHEN_NOTICE, "chama.wav");
  if (nup) {  // the main screen opens it, once the person is free
    if (!api->show(up[nup - 1])) notify_card(c);
    return;
  }
  front(ncards - 1), c = &cards[0];
  if (api->show(S_CARD)) api->play("chama.wav");
  else notify_card(c);
}

static void on_decided(const char *data) {
  char id[40];
  json_text(json_get(data, "id"), id, sizeof id);
  for (int i = 0; i < ncards; i++) {
    if (strcmp(cards[i].id, id)) continue;
    if (!i && mood_card) return;  // decided here: it goes with its picture
    bool here = !i && (shows(S_CARD) || shows(S_OPTIONS));
    if (!here) return card_gone(i);
    return api->toast(T("over")), card_next();
  }
}

// What an agent left in the middle: it may go on from here.
static void open_stopped(const char *id, const char *agent, const char *why) {
  snprintf(stopped.id, sizeof stopped.id, "%s", id), snprintf(stopped.agent, sizeof stopped.agent, "%s", agent), snprintf(stopped.why, sizeof stopped.why, "%s", why);
  api->push(S_STOPPED);
}

static void on_ended(const char *data) {
  agent_t *a = agent_of(data);
  if (!a) return;
  char code[48], id[40], why_[320];
  const char *status = json_get(data, "status");
  json_text(json_get(data, "code"), code, sizeof code);
  if (a->does == WORKING) a->does = CALM;
  if (a != me() || (mode != THINKING && mode != STOPPING)) return api->redraw();
  if (shows(S_MAIN) && json_text(json_get(data, "id"), id, sizeof id)) {
    if (!take_text(json_get(data, "why"), why_, sizeof why_))
      snprintf(why_, sizeof why_, "%s", T(json_is(status, "waiting") ? "sleeps_plan" : json_is(status, "paused") ? "paused" : json_is(status, "failed") ? "went_wrong" : "cut"));
    api->play("error.wav"), settle(), open_stopped(id, a->id, why_);
  } else if (json_is(status, "moved")) {
    api->toast(T("moved")), settle();
  } else if (json_is(status, "waiting")) {
    api->play("error.wav");
    sleeping(a, T(strstr(code, "limit") || strstr(code, "plan") || strstr(code, "usage") ? "sleeps_plan" : strstr(code, "provider") ? "sleeps_out" : "sleeps_computer"));
  } else if (json_is(status, "failed")) {
    char why[200], name[40];
    snprintf(why, sizeof why, T("failed_help"), words_fit(name, sizeof name, PK_SIZE_SMALL, 90, a->name));
    api->play("error.wav"), trouble_is(T("failed"), why), set_mode(ASLEEP);
  } else {
    settle();
  }
}

// Something that is not of one agent's talk: the core shows it, and nothing waits here.
static void on_news(const char *data) {
  static unsigned nth;
  char id[16], title[96];
  snprintf(id, sizeof id, "news-%u", nth++);
  if (!json_text(json_get(data, "title"), title, sizeof title)) return;
  json_text(json_get(data, "text"), scratch, sizeof scratch);
  api->readable(title, sizeof title, title), words_plain(scratch), api->readable(scratch, sizeof scratch, scratch);
  api->notify(&(pk_notice_t){.id = id, .kind = PK_NOTICE_NEWS, .title = title, .text = scratch});
}

static int kind_of(const char *data) {
  static const char *const KINDS[] = {[APPROVAL] = "approval", [PROPOSAL] = "proposal", [IN_APP] = "open_app", [QUESTION] = "question", [ROUTINE] = "routine", [SETTINGS] = "settings", [TEAM] = "team"};
  for (int i = 0; i <= TEAM; i++)
    if (json_is(json_get(data, "type"), KINDS[i])) return i;
  return -1;
}
static void on_message(const char *data) {
  const char *type = json_get(data, "type");
  stale = true;
  if (json_is(type, "reply")) on_words(data, false);
  else if (json_is(type, "progress")) on_words(data, true);
  else if (kind_of(data) >= 0) on_card((kind_t)kind_of(data), data);
  else if (json_is(type, "decided")) on_decided(data);
  else if (json_is(type, "ended")) on_ended(data);
  else if (json_is(type, "news")) on_news(data);
  else if (json_is(type, "agents")) ask_agents();  // one of them looks different
}

// The agents it remembers show at once; when the list did not come (the gadget had just started, and the network not
// yet), it is asked for again, each time later, up to a minute.
static int64_t list_failed_at;
static int list_wait = 5;

// The last words with the agent the person is looking at: theirs in yellow, and the answer.
static void took_last(const char *data) {
  if (!shows(S_LAST) || last.here) return;
  last.here = true, last.text[0] = 0, last.note[0] = 0;
  moment_t m = moment(json_get(data, "at"));
  char day[32], time[8] = "";
  json_text(json_get(json_get(data, "at"), "time"), time, sizeof time);
  if (m.in == 0 || m.in == -1) snprintf(last.note, sizeof last.note, T(m.in ? "yesterday" : "today"), time);
  else day_of(&m, day, sizeof day), snprintf(last.note, sizeof last.note, "%s, %s", day, time);
  size_t n = 0;
  if (json_text(json_get(data, "asked"), scratch, sizeof scratch)) {
    words_plain(scratch), api->readable(scratch, sizeof scratch, scratch);
    for (char *c = scratch; *c; c++)
      if (*c == '\n') *c = ' ';  // one paragraph, in one color
    n = (size_t)snprintf(last.text, TEXT_MAX, "\2%s\n", scratch);
  }
  last.answered = json_text(json_get(data, "text"), scratch, sizeof scratch) > 0;
  words_plain(scratch), api->readable(scratch, sizeof scratch, scratch);
  last.answered &= scratch[0] != 0;
  last.none = !n && !last.answered;
  snprintf(last.text + n, 2 * TEXT_MAX - n, "%s%s%s", last.answered ? scratch : last.none ? "" : "\1", last.answered ? json_true(json_get(data, "more")) ? "\n\1" : "" : last.none ? "" : T("no_answer"),
           last.answered && json_true(json_get(data, "more")) ? T("the_rest") : "");
  box.s = last.text, words_cut(&box, PK_SIZE_SMALL, (int16_t)(un(LAST_BOX.w) - 26));
  strip.w = 0;
  api->scroll_to(0, true), api->redraw();
}
// What it said, without the person's words, for the voice.
static const char *last_answer(void) {
  const char *end = last.text[0] == '\2' ? strchr(last.text, '\n') : NULL;
  return end ? end + 1 : last.text;
}

static int take_items(const char *data, item_t *to, int room) {
  static const char *const MARKS[] = {[M_WAITS] = "waits", [M_TALKS] = "talks", [M_ROUTINES] = "routines", [M_TODAY] = "today"};
  static const char *const TONES[] = {[YELLOW_ROW] = "yellow", [ORANGE_ROW] = "orange", [RED_ROW] = "red", [DIM_ROW] = "dim"};
  int n = 0;
  for (const char *v = json_first(json_get(data, "rows")); v && n < room; v = json_next(v)) {
    item_t *t = &to[n];
    memset(t, 0, sizeof *t);
    if (!json_text(json_get(v, "id"), t->id, sizeof t->id)) continue;
    json_text(json_get(v, "agent"), t->agent, sizeof t->agent), json_text(json_get(v, "end"), t->end, sizeof t->end);
    take_text(json_get(v, "title"), t->title, sizeof t->title), take_text(json_get(v, "note"), t->note, sizeof t->note);
    for (int i = M_WAITS; i <= M_TODAY; i++)
      if (json_is(json_get(v, "mark"), MARKS[i])) t->mark = (uint8_t)i;
    for (int i = YELLOW_ROW; i <= DIM_ROW; i++)
      if (json_is(json_get(v, "tone"), TONES[i])) t->tone = (uint8_t)i;
    n++;
  }
  return n;
}
static void took_list(const char *of, const char *data) {
  if (!strcmp(of, "menu")) nmenu = take_items(data, menu, MENU);
  else if (shows(S_LIST) && items && !strcmp(of, LISTS[list.of])) nitems = take_items(data, items, ITEMS), list.here = true, strip.w = 0;
  api->redraw();
}

// What was said there, from the oldest: who, in their color, and the words.
static void took_talk(const char *id, const char *data) {
  if (!shows(S_TALK) || strcmp(id, talk.id)) return;
  size_t n = 0;
  char by[48];
  for (const char *v = json_first(json_get(data, "lines")); v; v = json_next(v)) {
    take_text(json_get(v, "by"), by, sizeof by);
    json_text(json_get(v, "text"), scratch, sizeof scratch), words_plain(scratch), api->readable(scratch, sizeof scratch, scratch);
    if (n + strlen(scratch) + sizeof by + 8 > 2 * TEXT_MAX) break;
    n += (size_t)snprintf(last.text + n, 2 * TEXT_MAX - n, "%s%c%s\n%s%s", n ? "\n" : "", json_true(json_get(v, "me")) ? 2 : 3, by, scratch, json_true(json_get(v, "more")) ? "…" : "");
  }
  if (!n) last.text[0] = 0;
  talk.here = true, talk.none = !n, strip.w = 0;
  box.s = last.text, words_cut(&box, PK_SIZE_SMALL, (int16_t)(un(TALK_BOX.w) - 26));
  api->scroll_to((int16_t)(box.n * 19), true);  // the newest is at the end
  api->redraw();
}

static void took_routine(const char *id, const char *data) {
  if (!shows(S_ROUTINE) || strcmp(id, routine.id)) return;
  take_text(json_get(data, "title"), routine.title, sizeof routine.title), take_text(json_get(data, "when"), routine.when, sizeof routine.when);
  take_text(json_get(data, "was"), routine.was, sizeof routine.was);
  routine.on = json_true(json_get(data, "on")), routine.here = true, strip.w = 0, api->redraw();
}

// A card that the person picked in the list: it opens there, and calls nobody.
static void took_open(const char *data) {
  int kind = kind_of(data);
  if (kind < 0 || !shows(S_LIST) || !make_card((kind_t)kind, data)) return;
  front(ncards - 1), api->push(S_CARD);
}

static void took_face(const char *agent, const char *data) {
  int i = find(agent);
  if (i < 0 || !json_text(json_get(data, "path"), scratch, sizeof scratch)) return;
  char *path = api->alloc(strlen(scratch) + 1);
  if (!path) return;
  memcpy(path, scratch, strlen(scratch) + 1), api->free(agents[i].is.path), agents[i].is.path = path;
  if (i == cur) keep_agent();
  api->redraw();
}

static void on_answer(bool ok, const char *data) {
  asking = false;
  if (!nrequests) return;
  ask_t what = requests[0].what;
  bool yes = requests[0].yes;
  char agent[40];
  memcpy(agent, requests[0].agent, sizeof agent);
  memmove(requests, requests + 1, (size_t)(--nrequests) * sizeof *requests);
  char why[200];
  if (!ok) {
    take_text(NULL, why, sizeof why), api->readable(why, sizeof why, data);
    int i = find(agent);
    if (what == ASK_AGENTS) list_failed_at = now();
    if (what == ASK_FACE && i >= 0) agents[i].asked = false, agents[i].ask_at = now() + 5000;
    bool said_ = what == ASK_SAY || what == ASK_ANSWER;
    if (said_ && i >= 0) agents[i].does = CALM;
    if (said_ && i == cur && (mode == THINKING || mode == STOPPING)) api->play("error.wav"), trouble_is(T("failed"), why), set_mode(ASLEEP);
    else if (what == ASK_AGENTS && (mode == LOADING || mode == TROUBLE)) trouble_is(T("no_link"), why), set_mode(TROUBLE);
    else if (what != ASK_AGENTS && what != ASK_FACE && !(what == ASK_LIST && !strcmp(agent, "menu"))) api->toast(why);
    if ((what == ASK_LAST && shows(S_LAST) && !last.here) || (what == ASK_LIST && shows(S_LIST) && !list.here) || (what == ASK_TALK && shows(S_TALK) && !talk.here) ||
        (what == ASK_ROUTINE && shows(S_ROUTINE) && !routine.here) || (what == ASK_STOPPED && shows(S_STOPPED) && !stopped.why[0]))
      api->pop();
    if (what == ASK_TURN && shows(S_ROUTINE)) routine.on = !yes, api->redraw();
    if (what == ASK_GO && i < 0 && (i = find(stopped.agent)) >= 0 && agents[i].does == WORKING) agents[i].does = CALM, back = shows(S_MAIN);
    if (what == ASK_OPEN) stale = true;
  } else if (what == ASK_AGENTS && json_get(data, "agents")) {
    list_failed_at = 0, list_wait = 5, took_agents(data);
  } else if (what == ASK_LAST) {
    if (me() && !strcmp(me()->id, agent)) took_last(data);
  } else if (what == ASK_LIST) {
    took_list(agent, data);
  } else if (what == ASK_TALK) {
    took_talk(agent, data);
  } else if (what == ASK_ROUTINE) {
    took_routine(agent, data);
  } else if (what == ASK_STOPPED) {
    if (shows(S_STOPPED) && !strcmp(agent, stopped.id) && !take_text(json_get(data, "why"), stopped.why, sizeof stopped.why)) snprintf(stopped.why, sizeof stopped.why, "%s", T("went_wrong"));
    api->redraw();
  } else if (what == ASK_OPEN) {
    took_open(data);
  } else if (what == ASK_TURN || what == ASK_SAY) {
    stale = true;
  } else if (what == ASK_FACE) {
    took_face(agent, data);
  } else if (what == ASK_CREATE && yes) {
    ask_agents();
  }
  pump();
}

// ---------------------------------------------------------------- what the person does

// An answer to the question on the screen: one of its options, or the person's words. All go together after the last.
// Nobody answers it: it leaves the platform too.
static void drop_question(void) {
  request_t *r = request(ASK_DROP, false, cards[0].agent);
  if (!r) return api->toast(T("failed"));
  snprintf(r->body, sizeof r->body, "{\"op\":\"drop\",\"id\":\"%s\"}", cards[0].id), pump();
  api->play("discard.wav"), api->toast(T("dropped")), card_next();
}
static void take_answer(int pick, const char *words) {
  card_t *c = &cards[0];
  size_t n = strlen(c->answers), left = (size_t)(c->of - c->at);
  bool last = left == 1;
  if (last && nrequests == REQUESTS) return api->toast(T("failed"));
  size_t room = (ANSWERS_MAX - n) / left;
  if (c->many && !words) {
    n += (size_t)snprintf(c->answers + n, room, "%s{\"picks\":[", n ? "," : "");
    for (int i = 0, k = 0; i < noptions; i++)
      if (chosen >> i & 1) n += (size_t)snprintf(c->answers + n, 4, "%s%d", k++ ? "," : "", i);
    memcpy(c->answers + n, "]}", 3);
  } else if (pick >= 0) {
    snprintf(c->answers + n, room, "%s{\"pick\":%d}", n ? "," : "", pick);
  } else {
    n += (size_t)snprintf(c->answers + n, room, "%s{\"text\":\"", n ? "," : "");
    n += json_quote(c->answers + n, room - 16, words);
    memcpy(c->answers + n, "\"}", 3);
  }
  api->play("send.wav");
  c->at++;
  if (last) {
    request_t *r = request(ASK_ANSWER, false, c->agent);
    int i = find(c->agent);
    snprintf(r->body, sizeof r->body, "{\"op\":\"answer\",\"id\":\"%s\",\"answers\":[%s]}", c->id, c->answers), pump();
    bool away = c->away;
    if (away) {
      api->toast(T("sent"));
    } else if (i >= 0) {  // it goes on with its work, and the person sees it
      agents[i].note[0] = 0, agents[i].does = WORKING, agents[i].since = now();
      if (i != cur) cur = i, api->pages(S_MAIN, count, cur), keep_agent();
      settle();
    }
  }
  picked = -1;
  if (last) card_next();
  else if (shows(S_CARD)) open_card();
  else api->pop();  // from the list, to the next question
}

// To a conversation of the list: what comes back is said there too.
static bool say_there(const char *words) {
  request_t *r = request(ASK_SAY, false, talk.agent);
  if (!r) return false;
  int n = snprintf(r->body, sizeof r->body, "{\"op\":\"say\",\"talk\":\"%s\",\"key\":\"%08lx%08lx\",\"text\":\"", talk.id, (unsigned long)api->random(), (unsigned long)api->random());
  n += (int)json_quote(r->body + n, sizeof r->body - (size_t)n - 2, words);
  memcpy(r->body + n, "\"}", 3), pump();
  return true;
}

static void on_heard(bool ok, const char *words) {
  hand_at = now();
  if (shows(S_TALK)) {
    if (!ok || !words[0]) return api->toast(ok ? T("not_heard") : words);
    if (say_there(words)) api->play("send.wav"), talk.sent = true, api->redraw();
    else api->toast(T("failed"));
    return;
  }
  if (asks()) {
    if (ok && words[0]) take_answer(-1, words);
    else api->toast(ok ? T("not_heard") : words);
    return;
  }
  agent_t *a = me();
  if (!a) return;
  if (shows(S_LAST) && (!ok || !words[0])) return api->toast(ok ? T("not_heard") : words);
  if (!ok || !words[0]) {
    api->play("error.wav"), trouble_is(T("not_heard"), ok ? "" : words), set_mode(ASLEEP);
    return;
  }
  a->note[0] = 0, a->does = WORKING, a->since = now();
  if (ask_say(a, words)) api->play("send.wav");
  else a->does = CALM;
  settle();
  if (shows(S_LAST)) api->pop();  // the conversation goes on there
}

static void to_agent(int i) {
  if (i < 0 || i >= count) return;
  cur = i;
  api->pages(S_MAIN, count, cur);
  api->hush();
  settle(), keep_agent(), frame_main();  // with its picture, whatever it is doing
}

// What the two buttons of a card say, and the words when the person says yes.
static const struct { const char *no, *yes, *refused, *done; } SAYS[] = {
    [APPROVAL] = {"no", "yes", "refused", "deal"}, [PROPOSAL] = {"no", "create", "refused", "born"},
    [ROUTINE] = {"turn_off", "ok", "turned_off", "deal"}, [SETTINGS] = {"keep", "change", "kept", "changed"}, [TEAM] = {"no", "create", "refused", "team_born"}};

static void decide(bool yes) {
  if (!ncards || mood_card) return;
  card_t *c = &cards[0];
  kind_t kind = c->kind;
  char words[80], name[40];
  if (nrequests == REQUESTS) return api->toast(T("failed"));
  if (kind == PROPOSAL) ask_yes_no(ASK_CREATE, "create", c->id, yes, c->agent);
  else if (kind == APPROVAL) ask_yes_no(ASK_DECIDE, "decide", c->id, yes, c->agent);
  else ask_yes_no(kind == TEAM || kind == SETTINGS ? ASK_CREATE : ASK_CARD, "card", c->id, yes, c->agent);
  if (!yes) {
    api->play("discard.wav"), api->toast(T(SAYS[kind].refused)), card_next();
    return;
  }
  api->play("pronto.wav");
  if (kind == PROPOSAL) snprintf(words, sizeof words, T("born"), words_fit(name, sizeof name, PK_SIZE_LEAD, 110, c->name));
  else snprintf(words, sizeof words, "%s", T(SAYS[kind].done));
  show_mood(words, true);
}

// What the person did with a notice: opened it, and it is what they find here; or decided it there.
static void on_notice(const char *id, int option) {
  int i = 0, a = find(id);
  while (i < ncards && strcmp(cards[i].id, id)) i++;
  if (!option && a >= 0) cur = a, api->pages(S_MAIN, count, cur), keep_agent();
  if (i == ncards) return;
  front(i);
  if (!option) {
    if ((a = find(cards[0].agent)) >= 0) cur = a, api->pages(S_MAIN, count, cur), keep_agent();
    straight = true;
  } else if (nrequests == REQUESTS) {
    api->toast(T("failed")), notify_card(&cards[0]);
  } else {
    ask_yes_no(ASK_DECIDE, "decide", cards[0].id, option == 2, cards[0].agent);
    api->toast(T(option == 2 ? SAYS[APPROVAL].done : SAYS[APPROVAL].refused)), card_gone(0);
  }
}

static void to_talk(const char *id, const char *title) {
  memset(&talk, 0, sizeof talk), snprintf(talk.id, sizeof talk.id, "%s", id), snprintf(talk.title, sizeof talk.title, "%s", title);
  api->push(S_TALK);
}
static void open_item(const item_t *t) {
  if (list.of == M_WAITS - 1) {
    for (int i = 0; i < ncards; i++)
      if (!strcmp(cards[i].id, t->id)) return front(i), api->push(S_CARD);
    ask_with(ASK_OPEN, "open", "id", t->id, false);
  } else if (list.of == M_ROUTINES - 1) {
    memset(&routine, 0, sizeof routine), memcpy(routine.id, t->id, sizeof routine.id), memcpy(routine.agent, t->agent, sizeof routine.agent);
    api->push(S_ROUTINE);
  } else if (t->tone == RED_ROW) {
    open_stopped(t->id, t->agent, "");
  } else {
    int i = find(t->agent);
    to_talk(t->id, t->mark == M_TALKS || i < 0 ? t->title + 2 * !strncmp(t->title, "# ", 2) : agents[i].name);
  }
}
static void act_routine(uint16_t id) {
  if (!routine.here) return;
  if (id == B_NO) {
    if (!ask_with(ASK_TURN, "turn", "id", routine.id, !routine.on)) return;
    routine.on = !routine.on, api->toast(T(routine.on ? "turned_on" : "turned_off")), api->play(routine.on ? "pronto.wav" : "discard.wav"), api->redraw();
  } else if (id == B_YES && ask_with(ASK_RUN, "run", "id", routine.id, false)) {
    api->play("send.wav"), api->toast(T("started")), api->pop();
  }
}
static void act_stopped(uint16_t id) {
  int i = find(stopped.agent);
  if (id == B_NO) return api->pop();
  if (id != B_YES || !ask_with(ASK_GO, "go", "id", stopped.id, false)) return;
  api->play("send.wav");
  if (i < 0) return api->pop();
  agents[i].note[0] = 0, agents[i].does = WORKING, agents[i].since = now();  // it goes on, and the person sees it
  cur = i, api->pages(S_MAIN, count, cur), keep_agent(), going = true;
}

static bool may_accept(void) { return ncards && cards[0].decide && (!cards[0].long_ || api->scroll_rest() == 0); }

static void on_action(uint16_t screen, uint16_t id) {
  hand_at = now();
  if (screen == S_AGENTS && id < count) {
    api->pop(), to_agent(id);
  } else if (screen == S_AGENTS && id == B_MENU) {
    api->push(S_MENU);
  } else if (screen == S_MENU && id < nmenu) {
    list.of = id, api->push(S_LIST);
  } else if (screen == S_LIST && id < nitems) {
    open_item(&items[id]);
  } else if (screen == S_ROUTINE) {
    act_routine(id);
  } else if (screen == S_STOPPED) {
    act_stopped(id);
  } else if (screen == S_OPTIONS) {
    if (!asks() || picked >= 0) return;
    if (cards[0].many && id < noptions) chosen ^= 1u << id, api->redraw();
    else if (cards[0].many && id == B_YES && chosen) take_answer(0, NULL);
    else if (id < noptions) picked = id, picked_at = now(), api->redraw();
  } else if (screen == S_CARD && asks()) {
    if (id == B_DROP) dropping = !dropping, api->redraw();
    else if (dropping && id == B_YES) drop_question();
    else if (dropping) dropping = false, api->redraw();
    else if (id == B_OK) list_at = 0, api->push(S_OPTIONS);
    else if (id == B_NO || id == B_YES) take_answer(id == B_YES, NULL);
  } else if (screen == S_CARD) {
    if (id == B_NO) decide(false);
    else if (id == B_YES && may_accept()) decide(true);
    else if (id == B_OK && ncards) {
      card_next();
    }
  } else if (screen == S_LAST) {
    pk_voice_t v;
    api->voice(&v);
    if (!last.here || !me()) return;
    if (v.state == PK_VOICE_SPEAKING || v.state == PK_VOICE_WAITING) api->hush();
    else if (!api->say_as(last_answer(), me()->id)) api->toast(T("no_voice"));
    api->redraw();
  } else if (mode == STOPPING && me()) {
    if (id == B_YES) me()->does = CALM, ask_stop(me()), api->play("stop.wav");
    settle();
  }
}

static bool waits(const agent_t *a) {  // a card of its own that the person put aside
  for (int i = 0; i < ncards; i++)
    if (cards[i].seen && card_of(&cards[i], a)) return true;
  return false;
}

static void on_tap(uint16_t screen, int y) {
  hand_at = now();
  if (screen != S_MAIN) return;
  switch (mode) {
    case THINKING: set_mode(STOPPING); break;
    case HOME:
      if (waits(me())) front_of(me()), api->push(S_CARD);
      else if (count && y >= un(sc(166, 330))) list_at = 0, api->push(S_AGENTS);  // its name: who else there is
      else if (count) api->push(S_LAST);
      break;
    case REPLY:
      api->hush();
      if (speaks) api->play("stop.wav");
      reply_over();
      break;
    case STOPPING:
    case MOOD:
    case ASLEEP: settle(); break;
    case TROUBLE: listed = false, set_mode(LOADING), ask_agents(); break;
    default: break;
  }
}

// ---------------------------------------------------------------- the screens as they move

static void paint_blocks(int active, int y, const who_t *look) {
  int b = dot(3) * 3;
  if (!pic_at(&strip, CX - b * 3, y, b * 6, b, 0)) return;
  for (int i = 0; i < 3; i++) pic_rect(&strip, CX - b / 2 + (i - 1) * 2 * b, y, b, b, i == active ? light(look) : PK_RGB(62, 65, 72));
}

static void paint_bars(const pk_voice_t *v, const who_t *look) {
  const int n = 13, b = dot(3) * 2, y = sc(184, 350), h = sc(26, 44);
  if (!pic_at(&strip, CX - n * b, y - h / 2 - b, 2 * n * b, h + 2 * b, 0)) return;
  static const uint8_t WINDOW[7] = {100, 94, 76, 52, 38, 28, 20};  // the voice comes out of the middle
  for (int i = 0; i < n; i++) {
    int off = i < n / 2 ? n / 2 - i : i - n / 2, level = v->level[PK_VOICE_LEVELS - 1 - off] * WINDOW[off] / 100;
    int tall = (level * h / 100 + b / 2) / b * b;
    if (tall < b) tall = b;
    pic_rect(&strip, CX + (int)(((float)i - (float)n / 2) * (float)b * 1.75f + 1000.5f) - 1000, y - tall / 2, b, tall,
             v->cancel ? api->tone(PK_TONE_RAISED) : light(look));
  }
}

// All there is on the screen: the agent, doing something.
static void paint_big(const who_t *who, act_t act, float loud) {
  if (!big_is(who) || !pic_room(&stage, sc(240, 400), sc(170, 310))) return;
  spot_t s = hero_spot(&big);
  fig_does(&big, act), fig_paint(&big, &stage, s.x, s.y, s.side, loud, &BLACK);
}

// The agent while it is spoken to, and while the words are made out.
static void paint_talk(const who_t *who, const pk_voice_t *v, float t) {
  bool hears = v->state == PK_VOICE_LISTENING;
  paint_big(who, hears ? LISTEN : WORK, hears ? (float)v->level[PK_VOICE_LEVELS - 1] / 100 : 0);
  if (hears) return paint_bars(v, who);
  paint_blocks((int)(t * 4) % 3, sc(182, 350), who);
  if (big.moved && me() && who == &me()->is) made(&small, who, SMALL);  // the answer comes with a smaller one
}

// The same over a question or the last words: true while the person speaks.
static bool talks(pk_voice_t *v) {
  api->voice(v);
  return (asks() || shows(S_LAST) || shows(S_TALK)) && (v->state == PK_VOICE_LISTENING || v->state == PK_VOICE_HEARING);
}
// Only this picture moved: the rows where it is, and where it was the last time.
static void moved(const pic_t *p) {
  static const pic_t *was;
  static int y0, y1;
  if (!p->w) return;
  int a = p->y, b = p->y + p->h;
  if (was != p) api->redraw();  // another one was moving: whatever that left goes too
  else api->redraw_rows((int16_t)un(a < y0 ? a : y0), (int16_t)(un(b > y1 ? b : y1) - un(a < y0 ? a : y0) + 1));
  was = p, y0 = a, y1 = b;
}

static bool frame_talk(void) {
  pk_voice_t v;
  if (!talks(&v)) {
    if (heard_at) heard_at = 0, stage.w = strip.w = 0;
    return false;
  }
  if (!heard_at) heard_at = now(), stage.w = strip.w = 0;
  int with = shows(S_TALK) ? find(talk.agent) : cur;
  paint_talk((shows(S_LAST) || shows(S_TALK)) && count ? &agents[with < 0 ? 0 : with].is : card_look(&cards[0]), &v, since(heard_at)), api->redraw();
  return true;
}

// Who answered while the person was with another one, the first to do it first: with nobody at the screen, their words
// come when nobody else speaks. What the one here thinks of goes on, and comes after.
#define ANSWER_FREE_MS 4000
static bool next_answer(void) {
  if (mode != HOME && mode != THINKING && mode != ASLEEP) return false;
  int who = -1;
  for (int i = 0; i < count; i++) {
    if (agents[i].does != ANSWERED || !agents[i].text || !agents[i].text[0]) continue;
    if (i == cur) {
      who = i;
      break;
    }
    if (now() - hand_at >= ANSWER_FREE_MS && (who < 0 || agents[i].since < agents[who].since)) who = i;
  }
  if (who < 0 || !api->show(S_MAIN)) return false;
  if (who != cur) cur = who, api->pages(S_MAIN, count, cur), keep_agent();
  settle();
  return true;
}

static void frame_main(void) {
  agent_t *a = me();
  float t = since(mode_at);
  pk_voice_t v;
  api->voice(&v);
  if (v.state == PK_VOICE_LISTENING && mode != LISTENING) set_mode(LISTENING), t = 0;
  if (mode == LISTENING && v.state == PK_VOICE_IDLE) api->play("discard.wav"), settle();  // too short, or thrown away
  if (mode == TROUBLE && t > 5 && !nrequests) mode_at = now(), ask_agents();  // the person is putting it right elsewhere
  if (mode == HOME && list_failed_at && since(list_failed_at) > (float)list_wait && !nrequests) {
    list_failed_at = 0, list_wait = list_wait < 30 ? list_wait * 2 : 60, ask_agents();
  }
  if (a && (mode == HOME || mode == STOPPING || mode == THINKING || mode == ASLEEP))
    for (int i = 0; i < ncards; i++) {
      if (cards[i].seen) continue;
      if (!api->show(S_MAIN)) break;  // the person is elsewhere, and was told there
      int whose = find(cards[i].agent);
      if (whose >= 0 && whose != cur && now() - hand_at >= FREE_MS) {  // nobody is at it: straight to who needs them
        if (mode != HOME) continue;  // once this one has answered
        cur = whose, api->pages(S_MAIN, count, cur), keep_agent();
      }
      api->play("chama.wav");
      if (card_of(&cards[i], me())) {
        front(i), api->push(S_CARD);
      } else {  // somebody else's: said, and the person stays where they are. The list of agents says it too
        char name[48], says[96];
        snprintf(says, sizeof says, T("other_needs"), words_fit(name, sizeof name, PK_SIZE_BODY, 90, agents[whose].name));
        cards[i].seen = true, api->toast(says);
      }
      return;
    }
  if (next_answer()) a = me(), t = 0;
  switch (mode) {
    case ARRIVING:
      if (!arrives && t > ARRIVE_S) set_mode(HOME);
      break;
    case THINKING:
    case STOPPING:
      if (a && now() - a->since > THINK_MS) a->does = CALM, trouble_is(T("slow"), T("slow_help")), set_mode(ASLEEP);
      break;
    case REPLY:
      if (quiet_at && now() > quiet_at) reply_over();
      break;
    case MOOD:
      if (t > 1.9f) glad = false, settle();
      break;
    default: break;
  }
  a = me(), t = since(mode_at);
  if (!a) {
    paint_blocks((int)(t * 4) % 3, sc(150, 290), &NOBODY);
    api->redraw();
    return;
  }
  if (slid_at && now() - slid_at < 120 && (mode == HOME || mode == ARRIVING || stage.w)) return;  // a swipe: all the time there is goes to moving them
  if (fig_lacks(&big) && !a->is.path && who_same(&big.who, &a->is)) a->lacks = true, ask_face(a);
  switch (mode) {
    case ARRIVING:
    case HOME: {
      int slot = slot_for(cur);
      if (arrives) {
        if (!big_is(&a->is)) return;
        arrives = false, mode_at = now(), fig_arrive(&big);
      }
      // Who has a picture kept comes in with it at once, however fast the person swipes.
      for (int i = cur ? cur - 1 : 0; i <= cur + 1 && i < count; i++)
        if ((slot_of(i) < 0 || !side[slot_of(i)].hero.w) && still_has(&agents[i].is)) {
          from_still(slot_for(i));
          break;  // one in each frame
        }
      slot = slot_for(cur);
      bool painted = paint_hero(slot);
      if (mode == HOME && !painted && !face_step(big.face)) prepare_others();
      static int said_was;  // the words under it
      int says = cur * 8 + (int)a->does * 2 + waits(a);
      if (says != said_was) {
        said_was = says;
        break;
      }
      if (painted) moved(&side[slot_for(cur)].hero);
      return;
    }
    case LISTENING:
    case THINKING: paint_talk(&a->is, &v, t); break;
    case REPLY: {
      if (v.state == PK_VOICE_SPEAKING) said = v.said;
      bool aloud = v.state == PK_VOICE_SPEAKING;
      paint_small(&a->is, aloud ? SPEAK : REST, spot(ROUND ? CX - sc(0, 60) : sc(16, 0), sc(20, 70), sc(64, 120)), SMALL, aloud ? (float)v.loud / 100 : 0, &BLACK);
      if (reply.n && speaks) api->scroll_to((int16_t)((reply.n * said / 100 - 1) * (ROUND ? 26 : 24)), false);
      if (!ROUND && pic_at(&strip, sc(40, 0), sc(219, 0), sc(188, 0), sc(8, 0), 0))
        for (int i = 0; i < 25; i++) {
          int w = sc(188, 0), g = sc(2, 0), x0 = (i * (w + g) * 2 + 25) / 50, x1 = ((i + 1) * (w + g) * 2 + 25) / 50 - g;
          pic_rect(&strip, sc(40, 0) + x0, sc(219, 0), x1 - x0, sc(8, 0), i < (said * 25 + 50) / 100 ? light(&a->is) : api->tone(PK_TONE_RAISED));
        }
      break;
    }
    case STOPPING: paint_small(&a->is, ASK, spot(CX - sc(40, 72), sc(34, 74), sc(80, 144)), SMALL, 0, &BLACK); return moved(&stage);
    case MOOD: paint_big(&a->is, CHEER, 0); break;
    case ASLEEP: paint_small(&a->is, SLEEP, spot(CX - sc(42, 80), sc(66, 134), sc(84, 160)), SMALL, 0, &BLACK); return moved(&stage);
    default: break;
  }
  api->redraw();
}

static rect_t button_right(void) {
  rect_t r = {sc(12, 0), sc(168, 318), sc(216, 0), px(61)};
  if (mode == STOPPING && shows(S_MAIN)) r.y = sc(168, 304);
  if (ROUND) {
    int16_t x, w;
    int in = mode == STOPPING && shows(S_MAIN) ? 24 : 4;
    api->span((int16_t)un(r.y), (int16_t)un(r.y + r.h), &x, &w);
    r.x = px(x) + in, r.w = px(w) - 2 * in;
  }
  int bw = (r.w - px(12)) / 2;
  return (rect_t){r.x + r.w - bw, r.y, bw, r.h};
}
static rect_t button_left(void) {
  rect_t r = button_right();
  r.x = W - r.x - r.w;
  return r;
}
static rect_t button_wide(void) {
  rect_t r = button_right();
  return (rect_t){W - r.x - r.w, r.y, 2 * (r.x + r.w) - W, r.h};
}
static rect_t button_one(void) {
  int w = sc(216, 220);
  return (rect_t){CX - w / 2, sc(168, 318), w, px(61)};
}

static rect_t day_block(void) { return (rect_t){sc(12, 84), sc(74, 160), sc(76, 116), sc(76, 116)}; }

#define HEAD_PLATE (rect_t){ROUND ? CX - sc(0, 140) : sc(12, 0), sc(18, 62), sc(216, 280), sc(44, 58)}

static void paint_head(const who_t *who, act_t act) {
  const back_t back = {.plate = HEAD_PLATE, .color = api->tone(PK_TONE_GRAPHITE)};
  int size = sc(44, 64);
  paint_small(who, act, spot(ROUND ? CX - sc(0, 122) : sc(26, 0), sc(13, 46), size), size, 0, &back);
}

// The new ones of several, side by side.
static void paint_team(const card_t *c) {
  int n = c->team < FACES ? c->team : FACES, size = sc(56, 92), step = sc(68, 112), y = sc(12, 62);
  for (int i = 0; i < n; i++) {
    if (!made(&crowd[i], &c->faces[i], size) || !pic_room(&rows[i], size * 3 / 2, size * 3 / 2)) continue;
    if (!crowd[i].act_at) fig_arrive(&crowd[i]);
    spot_t at = fig_spot(&crowd[i], spot(CX - size / 2 + (2 * i - n + 1) * step / 2, y, size));
    fig_paint(&crowd[i], &rows[i], at.x, at.y, at.side, 0, &BLACK);
  }
}

static void frame_card(void) {
  if (mood_card) {
    if (since(mode_at) > 1.9f) {
      mood_card = false, set_mode(me() && me()->does == WORKING ? THINKING : me() ? HOME : LOADING), card_next();
      return;
    }
    paint_big(card_look(&cards[0]), CHEER, 0), api->redraw();
    return;
  }
  if (!ncards || card_over) return api->pop();
  if (frame_talk()) return;
  const card_t *c = &cards[0];
  if (c->kind == TEAM) return paint_team(c), api->redraw();
  if (c->kind == PROPOSAL) paint_small(&c->is, REST, spot(ROUND ? CX - sc(0, 48) : sc(18, 0), sc(28, 62), sc(56, 96)), sc(56, 96), 0, &BLACK);
  else paint_head(card_look(c), ASK);
  moved(&stage);
}

static void frame_last(void) {
  const agent_t *a = me();
  if (!a) return api->pop();
  if (frame_talk()) return;
  if (last.none) paint_big(&a->is, REST, 0);
  else paint_head(&a->is, REST);
  if (last.here) return moved(&stage);
  paint_blocks((int)(since(mode_at) * 4) % 3, sc(130, 230), &a->is), api->redraw();
}

#define ROW_TOP sc(40, 98)
#define ROW_STEP sc(66, 92)
static rect_t row_of(int i) { return (rect_t){sc(12, 56), ROW_TOP + i * ROW_STEP, sc(210, 354), sc(62, 86)}; }

// Who has a face on a row of the list on the screen: the agents come after the way to the menu.
static agent_t *who_at(int row) {
  int i = shows(S_AGENTS) ? row - 1 : shows(S_LIST) && row < nitems ? find(items[row].agent) : -1;
  return i >= 0 && i < count ? &agents[i] : NULL;
}
static int rows_here(void) { return shows(S_AGENTS) ? count + 1 : shows(S_MENU) ? nmenu : nitems; }
static void frame_rows(void) {
  int off = px(list_at), size = sc(42, 60);
  int64_t start = now();
  for (int i = 0; i < 5; i++) row_page[i] = -1;
  for (int i = 0; i < rows_here(); i++) {
    rect_t r = row_of(i);
    agent_t *a = who_at(i);
    if (!a || r.y + r.h < ROW_TOP + off || r.y > H + off) continue;
    fig_t *f = &crowd[i % 5];
    if (f->face && !who_same(&f->who, &a->is)) rows[i % 5].w = 0;
    fig_is(f, &a->is, size);
    if (!(face_ready(f->face) || (now() - start < 2 * WORK_MS && fig_work(f, 2 * WORK_MS)))) continue;  // one after the other
    if (fig_lacks(f)) ask_face(a);
    // Painted as if the row were at the top of the panel: the core moves it with the list.
    const back_t back = {.plate = {r.x + dot(3) * 2, 0, size * 3 / 2, r.h}, .color = api->tone(PK_TONE_GRAPHITE), .inside = true};
    if (!pic_room(&rows[i % 5], size * 3 / 2 + 4, r.h + 4)) continue;
    fig_does(f, a->does == WORKING ? WORK : REST);
    spot_t at = fig_spot(f, spot(r.x + sc(12, 16), (r.h - size) / 2, size));
    fig_paint(f, &rows[i % 5], at.x, at.y, at.side, 0, &back);
    row_page[i % 5] = i;
  }
  api->redraw();
}

// While what a screen asked for is on its way.
static void frame_wait(void) { paint_blocks((int)(since(mode_at) * 4) % 3, sc(130, 230), &NOBODY), api->redraw(); }

static void frame_list(void) {
  if (stale && !nrequests) {
    stale = false;
    if (shows(S_LIST)) ask_list(LISTS[list.of]);
    else ask_list("menu");
  }
  if (shows(S_LIST) ? !list.here : shows(S_MENU) && !nmenu) return frame_wait();
  frame_rows();
}

// What is said in the conversation on the screen while the person is there: heard at once, one after the other.
static void frame_there(void) {
  pk_voice_t v;
  if (frame_talk()) return;
  if (!talk.here) return frame_wait();
  api->voice(&v);
  if (v.state == PK_VOICE_IDLE)
    for (int i = 0; i < count; i++) {
      if (agents[i].does != ANSWERED || !agents[i].text || strcmp(agents[i].talk, talk.id)) continue;
      agents[i].does = CALM, talk.sent = false, stale = true;
      if (!api->say_as(agents[i].text, agents[i].id)) api->play("pronto.wav");
      break;
    }
  if (stale && !nrequests) stale = false, ask_with(ASK_TALK, "talk", "id", talk.id, false);
}

// Under the title: who does the routine, or who stopped.
static void frame_one(const char *agent, bool here, act_t act, spot_t at, int size) {
  int i = find(agent);
  if (!here) return frame_wait();
  if (i >= 0) paint_small(&agents[i].is, act, at, size, 0, &BLACK), moved(&stage);
}

// Where the answer `i` is with the list as far as it went: on a round panel, as wide as it is there.
static rect_t row_of_option(int i) {
  rect_t r = {sc(12, 56), ROW_TOP + option[i].y, sc(210, 354), option[i].h};
  if (!ROUND) return r;
  int y = r.y - px(list_at), last = sc(0, 386) - r.h;
  if (y > last) y = last;
  if (y < ROW_TOP) y = ROW_TOP;
  int16_t x, w;
  api->span((int16_t)un(y), (int16_t)un(y + r.h), &x, &w);
  if (px(x + 7) > r.x) r.x = px(x + 7), r.w = W - 2 * r.x;
  return r;
}

static void frame_options(void) {
  if (!asks()) return api->pop();
  if (frame_talk() || picked < 0) return;
  if (since(picked_at) > .7f) return take_answer(picked, NULL);
}

// Nobody is touching it and nothing is going on: half as many pictures.
static bool calm(void) {
  static bool odd;
  if (now() - touched_at < 5000 || mood_card || heard_at || picked >= 0) return false;
  if (shows(S_MAIN) && mode != HOME && mode != ASLEEP && mode != STOPPING) return false;
  return odd = !odd;
}

static void frame(void) {
  if (back) back = false, settle();
  if (going) {
    if (!shows(S_MAIN)) return api->pop();
    going = false;
  }
  if (calm()) return;
  // Somebody answered while the person had put it down in the middle of a list: back, to hear it.
  if (nup > 1 && !shows(S_CARD) && !shows(S_OPTIONS) && !shows(S_LAST) && now() - hand_at >= FREE_MS) {
    pk_voice_t v;
    api->voice(&v);
    for (int i = 0; i < count && v.state == PK_VOICE_IDLE; i++) going |= agents[i].does == ANSWERED && agents[i].text && agents[i].text[0];
    if (going) return;
  }
  hear_here();
  if (shows(S_MAIN)) frame_main();
  else if (shows(S_AGENTS) || shows(S_MENU) || shows(S_LIST)) frame_list();
  else if (shows(S_TALK)) frame_there();
  else if (shows(S_ROUTINE)) frame_one(routine.agent, routine.here, REST, spot(CX - sc(22, 29), sc(42, 102), sc(44, 58)), sc(44, 58));
  else if (shows(S_STOPPED)) frame_one(stopped.agent, stopped.why[0], SLEEP, spot(CX - sc(40, 50), sc(14, 54), sc(80, 100)), sc(80, 100));
  else if (shows(S_CARD)) frame_card();
  else if (shows(S_OPTIONS)) frame_options();
  else if (shows(S_LAST)) frame_last();
}

// ---------------------------------------------------------------- drawing: only what is ready goes to the screen

static void write_(pk_size_t size, int x, int y, pk_align_t align, pk_color_t color, const char *text) {
  api->text(size, (int16_t)un(x), (int16_t)un(y), align, color, text);
}
static void middle(pk_size_t size, int square, int round_, pk_color_t color, const char *text) {
  write_(size, CX, sc(square, round_), PK_ALIGN_CENTER, color, text);
}
#define PAPER api->tone(PK_TONE_PAPER)
#define INK PK_RGB(20, 18, 16)
#define SILVER api->tone(PK_TONE_SILVER)

static void draw_page(int page) {
  const agent_t *a = &agents[page];
  char name[48];
  int s = slot_for(page);
  if (!side[s].hero.w && !(mode == ARRIVING && page == cur)) from_still(s);
  pic_show(&side[s].hero), api->fixed(true), pic_show(&side[s].dots), api->fixed(false);
  api->status();
  if (mode == ARRIVING && page == cur) return;
  middle(PK_SIZE_DISPLAY, 186, 354, PAPER, words_fit(name, sizeof name, PK_SIZE_DISPLAY, 190, a->name));
  bool needs = a->does != WORKING && waits(a);
  middle(PK_SIZE_BODY, 206, 382, needs ? light(&a->is) : SILVER, a->does == WORKING ? T("thinking") : T(needs ? "needs_hint" : "hold"));
}

static void draw_trouble(int title_y, int title_yr) {
  middle(PK_SIZE_HEAD, title_y, title_yr, PAPER, trouble);
  api->paragraph(PK_SIZE_SMALL, (int16_t)un(sc(title_y + 22, title_yr + 28)), 2, SILVER, trouble_help);
}

static void draw_reply(void) {
  const agent_t *a = me();
  char line[256], name[48];
  pk_color_t tint = light(&a->is);
  pic_show(&stage);
  int y0 = sc(98, 214), y1 = sc(208, 366), step = ROUND ? un(sc(0, 32)) : un(sc(24, 0)), base = un(sc(20, 28));
  int top = un(y0), first;
  api->scroll((int16_t)top, (int16_t)un(y1), (int16_t)(reply.n * step + 4));
  first = 0;
  for (int i = first; i < reply.n; i++) {
    words_line(&reply, i, line, sizeof line);
    api->text(reply.tone[i] ? PK_SIZE_BODY : reply.size, (int16_t)(ROUND ? un(CX) : 12), (int16_t)(top + base + i * step), ROUND ? PK_ALIGN_CENTER : PK_ALIGN_LEFT, reply.tone[i] ? SILVER : PAPER, line);
  }
  api->scroll_end();
  if (ROUND) {
    if (speaks) api->ring(40, 0, (said * 40 + 50) / 100, 135, 270, tint);
  } else {
    write_(PK_SIZE_HEAD, sc(98, 0), sc(50, 0), PK_ALIGN_LEFT, PAPER, words_fit(name, sizeof name, PK_SIZE_HEAD, 128, a->name));
    write_(PK_SIZE_SMALL, sc(98, 0), sc(70, 0), PK_ALIGN_LEFT, tint, T("answering"));
    if (speaks) pic_show(&strip);
  }
  int d = dot(2);
  api->icon(speaks ? "speaker" : "mute", (int16_t)un(ROUND ? CX - 9 * d / 2 : sc(12, 0)), (int16_t)un(sc(214, 382)), 2, speaks ? tint : api->tone(PK_TONE_DIM));
}

// The button in the agent's color.
static void draw_act(const who_t *who, rect_t r, const char *label, uint16_t id) {
  bool held = id && api->area((int16_t)un(r.x), (int16_t)un(r.y), (int16_t)un(r.w), (int16_t)un(r.h), id);
  bool dark;
  uint32_t color = action_of(who->color, &dark);
  api->rect((int16_t)un(r.x), (int16_t)un(r.y), (int16_t)un(r.w), (int16_t)un(r.h), true, color_of(held ? shade_of(color, .7f) : color));
  if (label) write_(PK_SIZE_LEAD, r.x + r.w / 2, r.y + r.h / 2 + px(7), PK_ALIGN_CENTER, dark ? INK : PAPER, label);
}
static void draw_plain(rect_t r, const char *label, bool on, uint16_t id) {
  bool held = on && api->area((int16_t)un(r.x), (int16_t)un(r.y), (int16_t)un(r.w), (int16_t)un(r.h), id);
  api->rect((int16_t)un(r.x), (int16_t)un(r.y), (int16_t)un(r.w), (int16_t)un(r.h), true, api->tone(held ? PK_TONE_RAISED : PK_TONE_GRAPHITE));
  if (label) write_(PK_SIZE_LEAD, r.x + r.w / 2, r.y + r.h / 2 + px(7), PK_ALIGN_CENTER, on ? PAPER : api->tone(PK_TONE_DIM), label);
}

static void draw_stopping(const agent_t *a) {
  char title[80], name[40];
  snprintf(title, sizeof title, T("stop_ask"), words_fit(name, sizeof name, PK_SIZE_HEAD, 120, a->name));
  pic_show(&stage);
  middle(PK_SIZE_HEAD, 146, 274, PAPER, title);
  draw_plain(button_left(), T("wait"), true, B_NO), draw_act(&a->is, button_right(), T("stop"), B_YES);
}

static void draw_talk(const pk_voice_t *v, const char *after) {
  char note[96];
  int here = shows(S_MAIN) && !stage.w ? slot_of(cur) : -1;
  pic_show(here >= 0 ? &side[here].hero : &stage), pic_show(&strip), api->status();
  if (v->state != PK_VOICE_LISTENING) {
    middle(PK_SIZE_BODY, 209, 386, SILVER, after);
    if (mode == THINKING && shows(S_MAIN)) middle(PK_SIZE_SMALL, 228, 412, api->tone(PK_TONE_DIM), T("tap_stop"));
    return;
  }
  if (v->left_s <= 10) snprintf(note, sizeof note, T("sends_in"), v->left_s);
  middle(PK_SIZE_BODY, 222, 404, SILVER, v->cancel ? T("let_go_cancel") : v->left_s <= 10 ? note : T("let_go"));
}

static void draw_main(int page) {
  const agent_t *a = me();
  if (page != cur && page < count) {
    slid_at = now();
    return draw_page(page);
  }
  if (!a) {
    api->status();
    if (mode == TROUBLE) {
      api->icon("warning", (int16_t)(un(CX) - 22), (int16_t)un(sc(52, 110)), 5, SILVER);
      draw_trouble(130, 250), middle(PK_SIZE_SMALL, 212, 380, api->tone(PK_TONE_DIM), T("try_again"));
    } else {
      pic_show(&strip), middle(PK_SIZE_BODY, 190, 350, SILVER, T("looking"));
    }
    return;
  }
  char note[96];
  switch (mode) {
    case REPLY: draw_reply(); return;
    case STOPPING: draw_stopping(a); return;
    case MOOD: pic_show(&stage), middle(PK_SIZE_LEAD, 220, 422, PAPER, mood_words); return;
    case LISTENING:
    case THINKING: {
      pk_voice_t v;
      api->voice(&v);
      if (mode == THINKING) v.state = PK_VOICE_IDLE;
      draw_talk(&v, mode == LISTENING ? T("hearing") : a->note[0] ? words_fit(note, sizeof note, PK_SIZE_BODY, 150, a->note) : T("thinking"));
      return;
    }
    case ASLEEP: pic_show(&stage), api->status(), draw_trouble(178, 336); return;
    default: draw_page(cur);
  }
}

static const char *const MARK_ART[][16] = {
    [M_WAITS] = {"....#....", "...###...", "..#####..", "..#####..", "..#####..", ".#######.", "#########", ".........", "...###..."},
    [M_TALKS] = {"#########", "#.......#", "#.#####.#", "#.......#", "#.###...#", "#.......#", "#########", ".##......", ".#......."},
    [M_ROUTINES] = {"...y............", "y.y..##########.", ".y..............", "................", "...y............", "y.y..##########.", ".y..............",
                    "................", "...y............", "y.y..##########.", ".y.............."},
    [M_TODAY] = {"..yyyyy..", ".yyyyyyy.", "yyyyyyyky", "yyyyyykky", "ykyyykkyy", "ykkykkyyy", "yykkkyyyy", ".yykyyyy.", "..yyyyy.."},
    [M_MENU] = {"####.####", "####.####", "####.####", "####.####", ".........", "####.####", "####.####", "####.####", "####.####"}};

// A row of a list: a face or a mark, what it is, a line under it, and how many at its end.
static void draw_row(int i, int mark, uint16_t id, const char *title, const char *note, pk_color_t name, pk_color_t tint, const char *end) {
  char text[96];
  rect_t r = row_of(i);
  if (r.y + r.h < ROW_TOP + px(list_at) || r.y > H + px(list_at)) return;
  bool held = api->area((int16_t)un(r.x), (int16_t)un(r.y), (int16_t)un(r.w), (int16_t)un(r.h), id);
  api->rect((int16_t)un(r.x), (int16_t)un(r.y), (int16_t)un(r.w), (int16_t)un(r.h), true, api->tone(held && !name ? PK_TONE_RAISED : PK_TONE_GRAPHITE));
  pic_t p = rows[i % 5];
  if (row_page[i % 5] == i && p.w) {
    api->image(p.ux, (int16_t)(un(r.y) + p.uy), p.w, p.h, p.px);
  } else if (mark) {
    int wide = (int)strlen(MARK_ART[mark][0]), high = 0, size = sc(42, 60);
    while (high < 16 && MARK_ART[mark][high]) high++;
    int d = size / px(wide), side = d < 1 ? 1 : d;
    api->art((int16_t)un(r.x + sc(12, 16) + (size - px(wide * side)) / 2), (int16_t)un(r.y + (r.h - px(high * side)) / 2), (uint8_t)side, MARK_ART[mark], high, api->tone(PK_TONE_ORANGE));
  }
  int face = shows(S_AGENTS) ? sc(66, 92) : sc(60, 92), x = r.x + face, room = un(r.w - face) - 6;
  if (end && end[0]) {
    int b = px(26), at = r.x + r.w - b - px(6);
    api->rect((int16_t)un(at), (int16_t)un(r.y + (r.h - b) / 2), 26, 26, true, api->tone(PK_TONE_ORANGE));
    write_(PK_SIZE_LABEL, at + b / 2, r.y + r.h / 2 + px(5), PK_ALIGN_CENTER, INK, end), room -= 28;
  }
  pk_size_t size = ROUND || name || shows(S_AGENTS) ? PK_SIZE_LEAD : PK_SIZE_STRONG;  // names are short, titles are not
  write_(size, x, r.y + r.h / 2 - px(3), PK_ALIGN_LEFT, held && name ? name : PAPER, words_fit(text, sizeof text, size, (int16_t)room, title));
  write_(PK_SIZE_SMALL, x, r.y + r.h / 2 + px(16), PK_ALIGN_LEFT, tint, words_fit(text, sizeof text, PK_SIZE_SMALL, (int16_t)room, note));
}
static void rows_begin(int n) { list_at = api->scroll((int16_t)un(ROW_TOP), (int16_t)un(H), (int16_t)un(n * ROW_STEP + sc(10, 80))); }

static void draw_agents(void) {
  const char *waiting = nmenu ? menu[0].end : "";
  rows_begin(count + 1);
  draw_row(0, M_MENU, B_MENU, T("name"), waiting[0] ? menu[0].title : T("menu_note"), 0, waiting[0] ? api->tone(PK_TONE_YELLOW) : SILVER, waiting);
  for (int i = 0; i < count; i++) {
    const agent_t *a = &agents[i];
    bool needs = false;
    for (int k = 0; k < ncards; k++) needs |= !strcmp(cards[k].agent, a->id);
    const char *note = needs ? T("needs_you") : a->does == ANSWERED ? T("answered") : a->does == WORKING ? T("thinking") : a->role;
    draw_row(i + 1, NO_MARK, (uint16_t)(B_ROW + i), a->name, note, light(&a->is), needs || a->does ? light(&a->is) : SILVER, NULL);
  }
  api->scroll_end();
  api->title(T("agents"));
}

static const char *const TITLES[MENU] = {"waits", "talks", "routines", "today_title"}, *const EMPTY[MENU] = {"no_waits", "no_talks", "no_routines", "no_today"};
static void draw_items(const item_t *of, int n) {
  static const pk_tone_t TONES[] = {[PLAIN_ROW] = PK_TONE_SILVER, [YELLOW_ROW] = PK_TONE_YELLOW, [ORANGE_ROW] = PK_TONE_ORANGE, [RED_ROW] = PK_TONE_RED, [DIM_ROW] = PK_TONE_DIM};
  rows_begin(n);
  for (int i = 0; i < n; i++) draw_row(i, of[i].mark, (uint16_t)(B_ROW + i), of[i].title, of[i].note, 0, api->tone(TONES[of[i].tone]), of[i].end);
  api->scroll_end();
}
static void draw_list(void) {
  if (shows(S_MENU)) {
    if (nmenu) draw_items(menu, nmenu);
    else pic_show(&strip);
    return api->title(T("menu"));
  }
  if (!list.here) pic_show(&strip);
  else if (!nitems) middle(PK_SIZE_LEAD, 126, 240, SILVER, T(EMPTY[list.of]));
  else draw_items(items, nitems);
  api->title(T(TITLES[list.of]));
}

static pk_color_t tone_of(int tone) { return tone == QUIET ? SILVER : tone ? api->tone(tone == YELLOW ? PK_TONE_YELLOW : PK_TONE_ORANGE) : PAPER; }

static void draw_box(rect_t r, const who_t *look) {
  char line[256];
  int16_t x = (int16_t)un(r.x), y = (int16_t)un(r.y), w = (int16_t)un(r.w), h = (int16_t)un(r.h);
  api->rect(x, y, w, h, true, api->tone(PK_TONE_GRAPHITE));
  int view = h - 12, all = box.n * 19 + 2, at = api->scroll((int16_t)(y + 6), (int16_t)(y + 6 + view), (int16_t)all);
  for (int i = 0; i < box.n; i++) {
    if ((i + 1) * 19 < at || i * 19 > at + view) continue;
    words_line(&box, i, line, sizeof line);
    api->text(PK_SIZE_SMALL, (int16_t)(x + 12), (int16_t)(y + 20 + i * 19), PK_ALIGN_LEFT, tone_of(box.tone[i]), line);
  }
  api->scroll_end();
  int bar = h - 16, part = all > view ? bar * view / all : bar;
  if (part < 10) part = 10;
  int down = all > view ? (bar - part) * at / (all - view) : 0;
  api->rect((int16_t)(x + w - 9), (int16_t)(y + 8), 3, (int16_t)bar, false, api->tone(PK_TONE_RAISED));
  api->rect((int16_t)(x + w - 9), (int16_t)(y + 8 + down), 3, (int16_t)part, false, light(look));
}

// Under a question: its two answers, the way to the list of them, or only the voice, which works on all.
static void draw_answers(const card_t *c) {
  char label[48];
  const who_t *who = card_look(c);
  if (noptions && !c->long_) middle(PK_SIZE_SMALL, 157, 300, SILVER, T("or_speak"));
  if (!noptions) return draw_act(who, button_one(), T("hold"), 0);  // no button: a finger held on it speaks
  if (two) return draw_act(who, button_left(), option[0].text, B_NO), draw_act(who, button_right(), option[1].text, B_YES);  // the same weight: the color must not push the person to one of them
  snprintf(label, sizeof label, T(c->many ? "choose_some" : "see_options"), noptions);
  draw_act(who, button_one(), label, B_OK);
}

static void draw_options(void) {
  static const char *const CHECK[] = {"......##", ".....##.", "#...##..", "##.##...", ".###....", "..#....."};
  char line[256];
  pk_voice_t v;
  if (!asks()) return;
  if (talks(&v)) return draw_talk(&v, T("hearing"));
  bool many = cards[0].many;
  bool dark;
  uint32_t color = action_of(card_look(&cards[0])->color, &dark);
  list_at = api->scroll((int16_t)un(ROW_TOP), (int16_t)un(H), (int16_t)un(options_high - px(12) + sc(19, 80) + (many ? px(73) : 0)));
  for (int i = 0; i < noptions; i++) {
    rect_t r = row_of_option(i);
    if (r.y + r.h < ROW_TOP + px(list_at) || r.y > H + px(list_at)) continue;
    bool mine = i == picked || (many && chosen >> i & 1);
    bool held = picked < 0 && api->area((int16_t)un(r.x), (int16_t)un(r.y), (int16_t)un(r.w), (int16_t)un(r.h), (uint16_t)i);
    api->rect((int16_t)un(r.x), (int16_t)un(r.y), (int16_t)un(r.w), (int16_t)un(r.h), true, mine ? color_of(color) : api->tone(held ? PK_TONE_RAISED : PK_TONE_GRAPHITE));
    int d = dot(3);
    if (mine) api->art((int16_t)un(r.x + r.w - sc(14, 24) - 8 * d), (int16_t)un(r.y + (r.h - 6 * d) / 2), 3, CHECK, 6, dark ? INK : PAPER);
    const words_t *w = &option[i].words;
    for (int k = 0; k < w->n; k++) {
      words_line(w, k, line, sizeof line);
      write_(PK_SIZE_LEAD, r.x + sc(14, 24), r.y + r.h / 2 + px(6) + (2 * k - w->n + 1) * px(20) / 2, PK_ALIGN_LEFT, mine && dark ? INK : PAPER, line);
    }
  }
  if (many) {
    rect_t r = {sc(12, 93), ROW_TOP + options_high, sc(210, 280), px(61)};
    if (chosen) draw_act(card_look(&cards[0]), r, T("send"), B_YES);
    else draw_plain(r, T("send"), false, 0);
  }
  api->scroll_end();
  api->title(T(many ? "choices" : "choice"));
}

// Who, in the plate of the header, and what for.
static void draw_head(const who_t *who, const char *name, const char *note) {
  char text[64];
  bool drops = shows(S_CARD) && asks() && cards[0].drops;
  int wide = drops ? 108 : 140;
  int x = ROUND ? CX - sc(0, 42) : sc(78, 0);
  rect_t h = HEAD_PLATE;
  api->rect((int16_t)un(h.x), (int16_t)un(h.y), (int16_t)un(h.w), (int16_t)un(h.h), true, api->tone(PK_TONE_GRAPHITE));
  pic_show(&stage);
  write_(PK_SIZE_STRONG, x, sc(37, 87), PK_ALIGN_LEFT, PAPER, words_fit(text, sizeof text, PK_SIZE_STRONG, wide, name));
  write_(PK_SIZE_SMALL, x, sc(54, 108), PK_ALIGN_LEFT, light(who), words_fit(text, sizeof text, PK_SIZE_SMALL, wide, note));
  if (!drops) return;
  rect_t x_ = {sc(179, 303), sc(0, 58), sc(61, 70), sc(66, 66)};  // a finger's width, with the corner of the screen
  bool held = api->area((int16_t)un(x_.x), (int16_t)un(x_.y), (int16_t)un(x_.w), (int16_t)un(x_.h), B_DROP);
  int dot_ = sc(2, 3);
  api->icon(dropping ? "back" : "close", (int16_t)un(sc(198, 326)), (int16_t)un(sc(31, 78)), (uint8_t)dot_, held ? PAPER : SILVER);
}

static void draw_last(void) {
  const agent_t *a = me();
  pk_voice_t v;
  if (!a) return;
  if (talks(&v)) return draw_talk(&v, T("hearing"));
  if (last.none) {
    char text[80], name[40];
    pic_show(&stage), api->status(), middle(PK_SIZE_HEAD, 186, 354, PAPER, T("no_talk"));
    snprintf(text, sizeof text, T("hold_to"), words_fit(name, sizeof name, PK_SIZE_BODY, 90, a->name));
    return middle(PK_SIZE_BODY, 206, 382, SILVER, text);
  }
  draw_head(&a->is, a->name, last.note);
  if (!last.here) return pic_show(&strip);
  draw_box(LAST_BOX, &a->is);
  if (last.answered) draw_act(&a->is, button_wide(), T(v.state == PK_VOICE_SPEAKING || v.state == PK_VOICE_WAITING ? "stop" : "hear"), B_OK);
  else middle(PK_SIZE_BODY, 206, 356, SILVER, T("hold"));
}

static void draw_there(void) {
  char title[48];
  pk_voice_t v;
  if (talks(&v)) return draw_talk(&v, T("hearing"));
  if (!talk.here) pic_show(&strip);
  else if (talk.none) middle(PK_SIZE_LEAD, 126, 240, SILVER, T("no_talk"));
  else draw_box(TALK_BOX, &NOBODY);
  if (talk.here) middle(PK_SIZE_BODY, 218, 346, SILVER, T(talk.sent ? "sent_there" : "hold_there"));
  api->title(words_fit(title, sizeof title, PK_SIZE_LEAD, 130, talk.title));
}

// The one that goes on is yellow: it is the core's own color for what to do.
static void draw_two(const char *no, const char *yes) {
  rect_t r = button_right();
  draw_plain(button_left(), no, true, B_NO);
  bool held = api->area((int16_t)un(r.x), (int16_t)un(r.y), (int16_t)un(r.w), (int16_t)un(r.h), B_YES);
  api->rect((int16_t)un(r.x), (int16_t)un(r.y), (int16_t)un(r.w), (int16_t)un(r.h), true, api->tone(held ? PK_TONE_ORANGE : PK_TONE_YELLOW));
  write_(PK_SIZE_LEAD, r.x + r.w / 2, r.y + r.h / 2 + px(7), PK_ALIGN_CENTER, INK, yes);
}
static void draw_the_routine(void) {
  char text[200];
  if (routine.here) {
    pic_show(&stage);
    middle(PK_SIZE_HEAD, 104, 184, PAPER, words_fit(text, sizeof text, PK_SIZE_HEAD, 216, routine.title));
    middle(PK_SIZE_BODY, 128, 216, SILVER, words_fit(text, sizeof text, PK_SIZE_BODY, 224, routine.when));
    middle(PK_SIZE_SMALL, 149, 244, api->tone(PK_TONE_DIM), words_fit(text, sizeof text, PK_SIZE_SMALL, 224, routine.was));
    draw_two(T(routine.on ? "turn_off" : "turn_on"), T("run_now"));
  } else pic_show(&strip);
  api->title(T("routine"));
}
static void draw_stopped(void) {
  char text[96], name[40];
  int i = find(stopped.agent);
  if (!stopped.why[0]) return pic_show(&strip);
  pic_show(&stage);
  snprintf(text, sizeof text, T("did_not_end"), words_fit(name, sizeof name, PK_SIZE_HEAD, 100, i < 0 ? T("name") : agents[i].name));
  middle(PK_SIZE_HEAD, 118, 196, PAPER, text);
  api->paragraph(PK_SIZE_SMALL, (int16_t)un(sc(136, 224)), 2, SILVER, stopped.why);
  draw_two(T("leave"), T("go_on"));
}

// The day as on a wall calendar, and beside it what, when and with whom.
static void draw_routine(const card_t *c) {
  bool dark;
  char line[256];
  rect_t b = day_block();
  int x = b.x + b.w + sc(12, 18), y = b.y + sc(14, 24), step = sc(20, 28), n = 0;
  api->rect((int16_t)un(b.x), (int16_t)un(b.y), (int16_t)un(b.w), (int16_t)un(b.h), true, api->tone(PK_TONE_GRAPHITE));
  api->rect((int16_t)un(b.x), (int16_t)un(b.y), (int16_t)un(b.w), (int16_t)un(sc(24, 34)), true, color_of(action_of(card_look(c)->color, &dark)));
  write_(PK_SIZE_LABEL, b.x + b.w / 2, b.y + sc(17, 25), PK_ALIGN_CENTER, dark ? INK : PAPER, c->day);
  write_(PK_SIZE_DISPLAY, b.x + b.w / 2, b.y + sc(58, 86), PK_ALIGN_CENTER, PAPER, c->date);
  for (; n < head.n; n++) words_line(&head, n, line, sizeof line), write_(PK_SIZE_STRONG, x, y + n * step, PK_ALIGN_LEFT, PAPER, line);
  write_(PK_SIZE_BODY, x, y + n++ * step, PK_ALIGN_LEFT, api->tone(PK_TONE_YELLOW), c->when);
  write_(PK_SIZE_SMALL, x, y + n * step, PK_ALIGN_LEFT, SILVER, c->with);
}

static void draw_card(void) {
  char text[256];
  if (mood_card) {
    pic_show(&stage), middle(PK_SIZE_LEAD, 220, 422, PAPER, mood_words);
    return;
  }
  if (!ncards || card_over) return;
  const card_t *c = &cards[0];
  pk_voice_t v;
  if (talks(&v)) return draw_talk(&v, T("hearing"));
  if (c->kind == TEAM) {
    for (int i = 0; i < FACES && i < c->team; i++) pic_show(&rows[i]);
    middle(PK_SIZE_LEAD, 88, 184, PAPER, c->title);
  } else if (c->kind == PROPOSAL) {
    pic_show(&stage);
    if (ROUND) {
      middle(PK_SIZE_LEAD, 0, 192, PAPER, c->title);
    } else {
      write_(PK_SIZE_LEAD, sc(92, 0), sc(48, 0), PK_ALIGN_LEFT, PAPER, c->title);
      snprintf(text, sizeof text, T("idea_of"), card_agent(c));
      char fits[64];
      write_(PK_SIZE_SMALL, sc(92, 0), sc(70, 0), PK_ALIGN_LEFT, SILVER, words_fit(fits, sizeof fits, PK_SIZE_SMALL, 136, text));
    }
  } else {
    char which[48];
    if (c->of > 1) snprintf(which, sizeof which, T("question_of"), c->at + 1, c->of);
    else snprintf(which, sizeof which, "%s", T("question"));
    draw_head(card_look(c), card_agent(c), c->note[0] ? c->note : c->kind == QUESTION ? which : c->long_ ? c->title : T("needs_you"));
  }
  if (dropping && asks()) {
    middle(PK_SIZE_HEAD, 98, 196, PAPER, T("drop_ask"));
    for (int i = 0; i < 2; i++) middle(PK_SIZE_BODY, 124 + i * 20, 236 + i * 28, SILVER, T(i ? "drop_help_2" : "drop_help"));
    return draw_plain(button_left(), T("back"), true, B_NO), draw_act(card_look(c), button_right(), T("drop"), B_YES);
  }
  if (c->long_) {
    draw_box(box_of(c), card_look(c));
  } else if (c->kind == ROUTINE) {
    draw_routine(c);
  } else {
    int x = ROUND ? CX : sc(12, 0);
    pk_align_t at = ROUND ? PK_ALIGN_CENTER : PK_ALIGN_LEFT;
    int down = head.n > 1 ? sc(22, 30) : 0;
    for (int i = 0; i < head.n; i++) words_line(&head, i, text, sizeof text), write_(ROUND ? PK_SIZE_DISPLAY : PK_SIZE_HEAD, x, sc(90, 172) + i * down, at, PAPER, text);
    for (int i = 0; i < help.n; i++) words_line(&help, i, text, sizeof text), write_(PK_SIZE_BODY, x, sc(114, 208) + down + i * sc(20, 26), at, SILVER, text);
  }
  if (c->kind == QUESTION) return draw_answers(c);
  if (!c->decide) return draw_act(card_look(c), button_one(), T("ok"), B_OK);
  draw_plain(button_left(), T(SAYS[c->kind].no), true, B_NO);
  if (may_accept()) draw_act(card_look(c), button_right(), T(SAYS[c->kind].yes), B_YES);
  else draw_plain(button_right(), T("read_all"), false, 0);
}

// ---------------------------------------------------------------- events

// The glass of who will be on the screen first gets made soon after the gadget is on, before anybody opens the app.
#define WARM_AFTER 1500
static void warm(void) {
  static int64_t was;
  const who_t *who = me() ? &me()->is : NULL;
  scene_measure();
  if (nup || !who || !own_glass(who) || fig_kept(who, HERO)) return fig_drop(&near), api->timer_stop(T_WARM);
  bool first = !near.face, dark = !first && now() - was > 400;  // with the screen off its time comes late: more at once, for nobody sees it
  fig_ahead(&near, who, HERO);
  bool done = near.poor || (fig_work(&near, dark ? 200 : 2 * WORK_MS) && !face_step(near.face));
  if (done) fig_drop(&near), api->timer_stop(T_WARM);
  else if (first) api->timer(T_WARM, FRAME_MS, true);
  was = now();
}

static void opened(uint16_t s) {
  if (!nup) {
    api->timer_stop(T_WARM), fig_drop(&near);
    scene_measure();
    bool ok = pic_room(&stage, sc(240, 400), sc(170, 310));
    ok &= pic_room(&strip, sc(200, 400), sc(50, 90));
    if (!ok) api->log("no memory for the pictures");
    api->timer(T_FRAME, FRAME_MS, true);
    ask_agents();
  }
  if (nup < 6) up[nup++] = s;
  if (s == S_MAIN) {
    hand_at = -FREE_MS, glad = false, api->pages(S_MAIN, count, cur);
    if (me() && me()->does != CALM) settle();
    else set_mode(me() ? ARRIVING : LOADING);
    if (straight && me() && ncards) set_mode(HOME), api->push(S_CARD);
    straight = false;
  }
  if (s == S_CARD) open_card();
  if (s == S_LAST) {
    if (!last.text) last.text = api->alloc(2 * TEXT_MAX);
    last.here = last.none = false, last.note[0] = 0, stage.w = strip.w = 0, mode_at = now();
    if (last.text && me()) ask_last(me());
    else api->pop();
  }
  if (s == S_AGENTS || s == S_MENU || s == S_LIST) list_at = 0, stale = true, mode_at = now(), strip.w = 0;
  if (s == S_LIST) {
    list.here = false, nitems = 0;
    if (!items && !(items = api->alloc(ITEMS * sizeof *items))) api->pop();
  }
  if (s == S_TALK) {
    if (!last.text) last.text = api->alloc(2 * TEXT_MAX);
    stage.w = strip.w = 0, mode_at = now(), stale = false;
    if (!last.text || !ask_with(ASK_TALK, "talk", "id", talk.id, false)) api->pop();
  }
  if (s == S_ROUTINE) stage.w = strip.w = 0, mode_at = now(), ask_with(ASK_ROUTINE, "routine", "id", routine.id, false) ? (void)0 : api->pop();
  if (s == S_STOPPED) {
    stage.w = strip.w = 0, mode_at = now();
    if (!stopped.why[0] && !ask_with(ASK_STOPPED, "stopped", "id", stopped.id, false)) api->pop();
  }
  if (s == S_AGENTS) fig_drop(&near), fig_drop(&small), pic_drop(&stage);  // room for the ones of the list
  if (s == S_OPTIONS) api->scroll_to(0, true);
  frame();
}

static void closed(uint16_t s) {
  if (nup) nup--;
  if (s == S_CARD || s >= S_LAST) mood_card = false, stage.w = strip.w = 0;
  if (s == S_CARD || s == S_AGENTS || s == S_LIST) drop_crowd();
  if (s == S_LIST) api->free(items), items = NULL, nitems = 0;
  if (s >= S_LAST || s == S_CARD) stale = true;  // the list under it may say something else now
  if (s == S_OPTIONS && shows(S_CARD) && !card_over) picked = -1, open_card();
  back = shows(S_MAIN) && mode != THINKING;  // at the next picture: the core stops the voice of the screen that closes after this
  if (nup) return;
  going = false;
  for (int k = 0; k < ncards; k++)
    if (!cards[k].seen) notify_card(&cards[k]);  // it came just as the person left: nobody saw it
  api->timer_stop(T_FRAME);
  drop_all();
}

static bool init(const pk_api_t *a) {
  api = a;
  return true;
}

// The screen stays lit while somebody works for the person: only a change is told.
static bool told_busy;
static void tell_busy(void) {
  bool works_on = false;
  for (int i = 0; agents && i < count; i++) works_on |= agents[i].does == WORKING;
  if (works_on != told_busy) api->busy(told_busy = works_on);
}

static void on_event(const pk_event_t *ev) {
  if (ev->kind != PK_EV_DRAW && ev->kind != PK_EV_TIMER) touched_at = now();
  switch (ev->kind) {
    case PK_EV_START:
      agents = api->alloc(AGENTS * sizeof *agents), cards = api->alloc(CARDS * sizeof *cards), requests = api->alloc(REQUESTS * sizeof *requests);
      api->sound_for(PK_WHEN_TOUCH, ""), api->sound_for(PK_WHEN_LISTEN, "record.wav");
      if (agents) memset(agents, 0, AGENTS * sizeof *agents), recall_agent();
      if (me() && own_glass(&me()->is)) api->timer(T_WARM, WARM_AFTER, false);
      break;
    case PK_EV_STOP:  // all of its memory goes, and it may be started again
      drop_all(), api->free(last.text), last.text = NULL, nrequests = nmenu = nitems = 0, asking = listed = false, api->free(items), items = NULL;
      while (fig_shed()) {}
      break;
    case PK_EV_OPEN: opened(ev->screen); break;
    case PK_EV_CLOSE: closed(ev->screen); break;
    case PK_EV_DRAW:
      if (ev->screen == S_MAIN) draw_main(ev->id);
      else if (ev->screen == S_AGENTS) draw_agents();
      else if (ev->screen == S_CARD) draw_card();
      else if (ev->screen == S_LAST) draw_last();
      else if (ev->screen == S_MENU || ev->screen == S_LIST) draw_list();
      else if (ev->screen == S_TALK) draw_there();
      else if (ev->screen == S_ROUTINE) draw_the_routine();
      else if (ev->screen == S_STOPPED) draw_stopped();
      else draw_options();
      break;
    case PK_EV_PAGE: hand_at = now(), to_agent(ev->id); break;
    case PK_EV_ACTION: on_action(ev->screen, ev->id); break;
    case PK_EV_TAP: on_tap(ev->screen, ev->y); break;
    case PK_EV_TIMER:
      if (ev->id == T_FRAME) frame();
      else if (ev->id == T_WARM) warm();
      else pump();
      break;
    case PK_EV_HEARD: on_heard(!ev->id, ev->data); break;
    case PK_EV_SAID:
      if (mode == REPLY && ev->id && !said) api->play("pronto.wav");  // not a word of it was heard
      if (mode == REPLY) said = ev->id ? said : 100, speaks = speaks && !ev->id, quiet_at = now() + (ev->id ? 2500 + reply.n * 1200 : 1800);
      break;
    case PK_EV_ANSWER: on_answer(!ev->id, ev->data); break;
    case PK_EV_MESSAGE: on_message(ev->data); break;
    case PK_EV_NOTICE: on_notice(ev->data, ev->id); break;
    default: break;
  }
  if (ev->kind == PK_EV_STOP) told_busy = false;  // the core forgets it too
  else tell_busy();
}

PK_PLUGIN(init, on_event)
