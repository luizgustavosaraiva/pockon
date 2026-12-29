// SPDX-License-Identifier: AGPL-3.0-only (see this folder's LICENSE and the repository's NOTICE)
// The person's agents of agentes.chat on the gadget: hold the screen, speak, and the agent answers, alive. The screens are
// the design's (design/chat.py), number by number; the agents are drawn as they move, 25 times a second.
//
// The platform's side is its /api/pockon: `ask` says, decides and lists; what the agents do comes as messages.
#include <math.h>
#include <stdio.h>
#include <string.h>

#include "json.h"
#include "scene.h"
#include "words.h"

const pk_api_t *api;

enum { S_MAIN, S_AGENTS, S_CARD, S_OPTIONS, S_LAST };   // its screens
enum { T_FRAME = 1, T_ASK };                    // its timers
enum { B_ROW = 0, B_NO = 100, B_YES, B_OK, B_DROP };  // its buttons; the rows of a list are 0 to 23
#define FRAME_MS 40
#define AGENTS 24
#define CARDS 6
#define OPTIONS 8
#define FACES 3  // of a team, on its card
#define ANSWERS_MAX 1900  // of a card, together, in what one request takes
#define TEXT_MAX 4200
#define THINK_MS 300000  // of thinking: after it the person is told that it still did not answer
#define T(key) api->t(key)

// ---------------------------------------------------------------- what it knows

typedef enum { CALM, WORKING, ANSWERED } does_t;
typedef struct { char color[16], eyes[12], wear[16]; uint32_t top, bottom; } look_t;  // as the platform tells it
typedef struct {
  char id[40], name[40], role[72];
  look_t is;
  bot_look_t look;
  does_t does;
  int64_t since;
  char note[72];     // WORKING: what it says it is doing
  char *text;        // ANSWERED: what it said, waiting for the person
  const char *mood;
} agent_t;

typedef enum { APPROVAL, PROPOSAL, IN_APP, QUESTION, EVENT, RUN, SETTINGS, TEAM } kind_t;
typedef struct {
  kind_t kind;
  char id[40], agent[40], title[640], name[40];
  look_t is;
  bot_look_t look;   // PROPOSAL: the new agent's
  bool decide, seen;
  bool vote;         // QUESTION: by its options only
  bool away;         // its answer does not go on in this conversation: nothing to wait for here
  bool drops;        // QUESTION: it can be left with no answer
  char note[64];     // under the agent's name, when it is not the usual
  char day[16], date[4], when[64], with[96];  // EVENT
  look_t faces[FACES];                        // TEAM
  int team;
  bool more;                                  // EVENT: it says more than when and with whom
  bool long_;        // read in the box, whole, before it can be accepted
  char *text;
  char *raw, *answers;  // QUESTION: the card as it came, and what was answered so far, as it goes back
  int at, of;           // which of its questions is on the screen
} card_t;

typedef enum { ARRIVING, HOME, LISTENING, THINKING, STOPPING, REPLY, MOOD, ASLEEP, LOADING, TROUBLE } mode_t;

typedef enum { ASK_AGENTS, ASK_SAY, ASK_DECIDE, ASK_CREATE, ASK_STOP, ASK_ANSWER, ASK_DROP, ASK_CARD, ASK_LAST } ask_t;  // CREATE: who the agents are changes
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
static const char *mood;  // MOOD: which
static char mood_words[64], trouble[96], trouble_help[200];
static bool mood_card;    // MOOD on the card's screen
static words_t reply, box, help, head;

// The answers to pick of the question on the screen.
static struct { char text[420]; words_t words; int y, h; } option[OPTIONS];
static int noptions, options_high;
// The last words with the agent here (S_LAST).
static struct { char *text; char note[48]; bool here, none, answered; } last;
static bool back;          // on the main screen again: it goes on with what its agent has
static bool suggests;      // what is under the question is only the answer the agent would pick
static bool two;           // both fit as buttons under the question
static int picked = -1;    // the one just touched: it shows for a moment
static int64_t picked_at, heard_at;

static int64_t now(void) { return api->now_ms(); }
static float since(int64_t at) { return (float)(int32_t)(now() - at) / 1000.0f; }
static bool shows(uint16_t s) { return nup && up[nup - 1] == s; }
static agent_t *me(void) { return cur < count ? &agents[cur] : NULL; }

static void look_of(bot_look_t *l, const look_t *is) { *l = (bot_look_t){.color = is->color, .eyes = is->eyes, .accessory = is->wear, .top = is->top, .bottom = is->bottom}; }

static int find(const char *id) {
  for (int i = 0; i < count; i++)
    if (!strcmp(agents[i].id, id)) return i;
  return -1;
}

// ---------------------------------------------------------------- pictures

static struct { pic_t hero, dots; int page; int64_t at; float t; bool on; bot_pose_t pose; } side[3];  // the agent here and the ones beside it
static int64_t slid_at, held_at;  // two pages were drawn: the person is between them, and the agents hold still
static int64_t touched_at;        // the last thing the person did
static pic_t stage, strip, plate, act[4];  // what else moves, what is under it, and the buttons in the agent's color
static pic_t rows[5];                      // of the list
static int row_page[5];
static int list_at;                        // how far the list went, in units
static bool plated;                        // `plate` and `act` are made

static void drop_all(void) {
  for (int i = 0; i < 3; i++) pic_drop(&side[i].hero), pic_drop(&side[i].dots), side[i].on = false;
  for (int i = 0; i < 5; i++) pic_drop(&rows[i]);
  pic_drop(&stage), pic_drop(&strip), pic_drop(&plate);
  for (int i = 0; i < 4; i++) pic_drop(&act[i]);
  plated = false;
}

static void stop_sides(void) {
  for (int i = 0; i < 3; i++) side[i].on = false;
}

static void paint_dots(pic_t *p, int page) {
  int n = count > 9 ? 9 : count, d = dot(3) * 2, first = 0;
  p->w = 0;
  if (n < 2 || !pic_room(p, 19 * d, 2 * d)) return;
  if (count > n) first = page < n / 2 ? 0 : page > count - 1 - n / 2 ? count - n : page - n / 2;
  if (!pic_at(p, CX - n * d, sc(222, 408), 2 * n * d + d, d, 0)) return;
  for (int i = 0; i < n; i++)
    pic_rect(p, CX + (2 * i - n) * d + d / 2, sc(222, 408), d, d, first + i == page ? light_of(&agents[page].look) : api->tone(PK_TONE_RAISED));
}

static float step_of(float v, float steps) {
  int i = (int)(v * steps + (v < 0 ? -.5f : .5f));
  return (float)i / steps;
}
static bool same_pose(const bot_pose_t *a, const bot_pose_t *b) {
  return a->turn_x == b->turn_x && a->turn_y == b->turn_y && a->squash == b->squash && a->lift == b->lift && a->formed == b->formed &&
         a->blink == b->blink && a->expression == b->expression;
}

// False when it would look the same as it is: at rest most pictures do, and each one painted costs battery.
static bool paint_hero(int slot, float t) {
  agent_t *a = &agents[side[slot].page];
  spot_t s = hero_spot(&a->look);
  bot_pose_t p = bot_idle(t, (float)(side[slot].page % 24) * 1.7f, false);
  side[slot].t = t;
  p.turn_x = step_of(p.turn_x, 40), p.turn_y = step_of(p.turn_y, 40);
  p.squash = step_of(p.squash, (float)s.side * .045f), p.lift = step_of(p.lift, (float)s.side);  // whole pixels
  if (mode == ARRIVING && side[slot].page == cur) {
    float k = .15f + since(mode_at) * .75f;
    if (k < 1) p = (bot_pose_t){.formed = k};
  }
  if (side[slot].hero.w && same_pose(&p, &side[slot].pose)) return false;
  if (!pic_room(&side[slot].hero, sc(190, 330), sc(172, 340)) || !hero_at(&side[slot].hero, s, &a->look, 0)) return false;
  pic_bot(&side[slot].hero, &a->look, s.x, s.y, s.side, &p);
  side[slot].pose = p;
  return true;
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
  side[s].on = true, side[s].page = page, side[s].at = now(), side[s].hero.w = 0;
  paint_dots(&side[s].dots, page);
  return s;
}

// The ones beside it, still, ready for a swipe: one in each frame.
static void prepare_sides(void) {
  for (int d = -1; d <= 1; d += 2) {
    int page = cur + d;
    if (page < 0 || page >= count || slot_of(page) >= 0) continue;
    paint_hero(slot_for(page), 0);
    return;
  }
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

// The end of a request, with the gadget's clock: the hours shown are the ones of its place, and the platform may be in another.
static void with_clock(request_t *r, int n) {
  pk_clock_t c;
  if (api->clock(&c)) n += snprintf(r->body + n, sizeof r->body - n, ",\"clock\":%d", (c.weekday * 24 + c.hour) * 60 + c.min);
  snprintf(r->body + n, sizeof r->body - n, "}");
}

static void ask_agents(void) {
  for (int i = 0; i < nrequests; i++)
    if (requests[i].what == ASK_AGENTS) return;
  request_t *r = request(ASK_AGENTS, false, NULL);
  if (r) with_clock(r, snprintf(r->body, sizeof r->body, "{\"op\":\"agents\"")), pump();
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

static void ask_last(const agent_t *a) {
  request_t *r = request(ASK_LAST, false, a->id);
  if (r) with_clock(r, snprintf(r->body, sizeof r->body, "{\"op\":\"last\",\"agent\":\"%s\"", a->id)), pump();
}

static uint32_t take_end(const char *value) {
  char hex[8];
  uint32_t v = 0;
  if (json_text(value, hex, sizeof hex) != 7) return 0;
  for (int i = 1; i < 7; i++) v = v << 4 | (uint32_t)(hex[i] <= '9' ? hex[i] - '0' : (hex[i] | 32) - 'a' + 10);
  return v & 0xFFFFFF;
}

// The two ends of its color come when its name is not enough: a color of one's own, or the workspace's.
// What the person asked of it stops there too, as with Stop in the app.
static void ask_stop(const agent_t *a) {
  request_t *r = request(ASK_STOP, false, a->id);
  if (r) snprintf(r->body, sizeof r->body, "{\"op\":\"stop\",\"agent\":\"%s\"}", a->id), pump();
}

static void take_look(const char *look, look_t *is) {
  *is = (look_t){0};
  if (!json_text(json_get(look, "color"), is->color, sizeof is->color)) memcpy(is->color, "sky", 4);
  if (!json_text(json_get(look, "eyes"), is->eyes, sizeof is->eyes)) memcpy(is->eyes, "round", 6);
  if (!json_text(json_get(look, "accessory"), is->wear, sizeof is->wear)) memcpy(is->wear, "none", 5);
  const char *top = json_first(json_get(look, "ends"));
  if (top) is->top = take_end(top), is->bottom = take_end(json_next(top));
}

// A text of the platform, as the gadget can show it.
static size_t take_text(const char *value, char *out, size_t room) {
  json_text(value, out, room);
  return api->readable(out, room, out);
}

static void set_mode(mode_t m);
static void frame_main(void);
static void settle(void);

// Remembers the one it was on, so it is there as soon as the app opens.
static void keep_agent(void) {
  agent_t *a = me();
  if (!a) return;
  char keep[200];
  int n = snprintf(keep, sizeof keep, "%s\n%s\n%s\n%s\n%s\n#%06lx\n#%06lx", a->id, a->name, a->is.color, a->is.eyes, a->is.wear, (unsigned long)a->is.top, (unsigned long)a->is.bottom);
  api->set("agent", keep, (size_t)(n < (int)sizeof keep ? n : (int)sizeof keep - 1));
}

static void recall_agent(void) {
  char keep[201];
  size_t n = api->get("agent", keep, sizeof keep - 1);
  if (!n || n >= sizeof keep) return;
  keep[n] = 0;
  agent_t *a = &agents[0];
  char *part[5] = {a->id, a->name, a->is.color, a->is.eyes, a->is.wear};
  const size_t room[5] = {sizeof a->id, sizeof a->name, sizeof a->is.color, sizeof a->is.eyes, sizeof a->is.wear};
  uint32_t *end_of[2] = {&a->is.top, &a->is.bottom};
  char *c = keep;
  for (int i = 0; i < 7 && c; i++) {
    char *end = strchr(c, '\n');
    if (!end && i < 4) return;
    if (end) *end = 0;
    if (i < 5) snprintf(part[i], room[i], "%s", c);
    else for (const char *h = c + 1; *h; h++) *end_of[i - 5] = *end_of[i - 5] << 4 | (uint32_t)(*h <= '9' ? *h - '0' : *h - 'a' + 10);
    c = end ? end + 1 : NULL;
  }
  look_of(&a->look, &a->is);
  count = 1, cur = 0;
}

static void took_agents(const char *data) {
  static agent_t was;  // one at a time, swapped into its place
  char here[40] = "", id[40];
  look_t is;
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
      else at = count - 1, api->free(agents[at].text), memset(&agents[at], 0, sizeof agents[at]);
    }
    if (at != n) was = agents[n], agents[n] = agents[at], agents[at] = was;
    agent_t *a = &agents[n++];
    memcpy(a->id, id, sizeof a->id);
    take_text(json_get(v, "name"), a->name, sizeof a->name), take_text(json_get(v, "role"), a->role, sizeof a->role);
    take_look(json_get(v, "look"), &is);
    other |= !strcmp(id, here) && memcmp(&is, &a->is, sizeof is);
    a->is = is;
  }
  for (int i = n; i < count; i++) api->free(agents[i].text), agents[i].text = NULL;
  count = n, listed = true;
  for (int i = 0; i < n; i++) look_of(&agents[i].look, &agents[i].is);
  int at = find(here);
  cur = at < 0 ? 0 : at;
  int slot = slot_of(cur);
  int64_t since_when = slot < 0 || strcmp(here, cur < count ? agents[cur].id : "") ? now() : side[slot].at;
  stop_sides(), plated = false;
  api->pages(S_MAIN, count, cur);
  if (mode == LOADING && count && shows(S_MAIN)) api->play("done.wav");
  if (mode == LOADING || mode == TROUBLE || !count || at < 0) settle();
  if ((at < 0 || other) && mode == HOME) set_mode(ARRIVING);  // a new look comes together dot by dot, as who arrives
  if (mode == HOME && me()) slot = slot_for(cur), side[slot].at = since_when, paint_hero(slot, since(since_when));
  keep_agent();
  api->redraw();
}

// ---------------------------------------------------------------- what is on the main screen

static bool dropping;   // a question the person may take back: are they sure?
static bool card_over;  // the one on the screen: its screens, which may be two, leave
static bool asks(void) { return ncards && !card_over && cards[0].kind == QUESTION && !mood_card && (shows(S_CARD) || shows(S_OPTIONS)); }

// Where holding the screen is speaking: to the agent here, or in answer to its question.
static void hear_here(void) {
  api->listen(shows(S_MAIN) ? mode != LOADING && count > 0 : shows(S_LAST) ? count > 0 : asks() && picked < 0 && !cards[0].vote);
}

static void set_mode(mode_t m) {
  mode = m, mode_at = now();
  stage.w = strip.w = 0, plated = false;
  int here = slot_of(cur);  // what is on the glass stays, and moves on from where it was: black in between is a blink
  if (here >= 0 && m == HOME) side[here].at = now() - (int32_t)(side[here].t * 1000);
  if (here >= 0 && m == ARRIVING) side[here].at = now(), side[here].hero.w = 0;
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
  mood = a->mood;
  a->does = CALM;
  set_mode(REPLY);
  api->scroll_to(0, true);
  speaks = api->say_as(a->text, a->id), said = 0;
  if (!speaks) api->play("reply.wav");  // the voice, when there is one, is the announcement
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

static void show_mood(const char *which, const char *words, bool on_card) {
  mood = which, mood_card = on_card;
  snprintf(mood_words, sizeof mood_words, "%s", words);
  if (!on_card) set_mode(MOOD);
  else mode_at = now(), stage.w = 0, api->redraw();
}

static void mood_said(const char *which) {
  char key[24];
  snprintf(key, sizeof key, "mood_%s", which);
  show_mood(which, T(key), false);
}

// The answer was said, or read.
static void reply_over(void) {
  if (mood) mood_said(mood);
  else settle();
}

// ---------------------------------------------------------------- cards

static void card_gone(int i) {
  api->notice_over(cards[i].id);
  api->free(cards[i].text), api->free(cards[i].raw), api->free(cards[i].answers);
  for (; i + 1 < ncards; i++) cards[i] = cards[i + 1];
  if (ncards) memset(&cards[--ncards], 0, sizeof *cards);
  for (int k = 0; k < ncards; k++) look_of(&cards[k].look, &cards[k].is);
}
// Of whom a card is; one of nobody on the list is anybody's, or nobody would see it.
static bool card_of(const card_t *c, const agent_t *a) { return a && (!strcmp(c->agent, a->id) || find(c->agent) < 0); }
static void front(int i) {  // the card at 0 is the one on the screen
  card_t c = cards[i];
  for (; i > 0; i--) cards[i] = cards[i - 1];
  cards[0] = c;
  for (int k = 0; k < ncards; k++) look_of(&cards[k].look, &cards[k].is);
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

static const bot_look_t *card_look(const card_t *c) {
  int i = find(c->agent);
  return c->kind == PROPOSAL ? &c->look : i >= 0 ? &agents[i].look : &c->look;
}
static const char *card_agent(const card_t *c) {
  int i = find(c->agent);
  return i >= 0 ? agents[i].name : T("name");
}

typedef struct { int x, y, w, h; } rect_t;  // pixels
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
static int16_t question_width(void) {
  int16_t x, w;
  if (!ROUND) return 216;
  api->span((int16_t)un(sc(0, 156)), (int16_t)un(sc(0, 270)), &x, &w);
  return (int16_t)(w - 12);
}

static rect_t button_right(void);
enum { PLAIN, QUIET, YELLOW };  // of a paragraph
static void add(card_t *c, int tone, const char *text);
static void vote_says(card_t *c);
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
  if (c->vote) vote_says(c);
  char at[8] = "";
  json_text(json_get(q, "suggested"), at, sizeof at);
  int suggested = at[0] >= '0' && at[0] <= '9' && !at[1] ? at[0] - '0' : -1;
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
  two &= noptions == 2;
}

static int16_t event_width(void) { return (int16_t)un(sc(240, 466) - sc(100, 218) - sc(12, 40)); }
// Beside its day: what, when and with whom. One that says more is read in the box.
static void event_fits(card_t *c) {
  words_cut(&head, PK_SIZE_STRONG, event_width());
  c->long_ = c->more || head.n > 2 || !head.whole || api->text_width(PK_SIZE_BODY, c->when) > event_width() || api->text_width(PK_SIZE_SMALL, c->with) > event_width();
}

static void open_card(void) {
  if (!ncards) return;
  card_t *c = &cards[0];
  card_over = dropping = false, c->seen = true, plated = false, mood_card = false, stage.w = 0;
  if (c->kind == QUESTION) load_question(c);
  // What fits as a question is one; anything longer is read in the box, whole.
  bool question = c->kind == QUESTION;
  help.s = c->text, words_cut(&help, PK_SIZE_BODY, question_width());
  head.s = c->title, words_cut(&head, ROUND ? PK_SIZE_DISPLAY : PK_SIZE_HEAD, question_width());
  // A question may take two lines, and with answers to pick the line on speaking is under it.
  int most = 4 - (head.n > 1) - (question && noptions && !c->vote);
  if (question && suggests && help.n >= most) c->text[0] = 0, help.n = 0;  // only a help: the question comes first
  c->long_ = c->kind == PROPOSAL || c->kind == RUN || c->kind == SETTINGS || c->kind == TEAM || help.n >= most || head.n > (question || c->kind == IN_APP ? 2 : 1) || !head.whole;
  if (c->kind == EVENT) event_fits(c);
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
  take_look(json_get(data, "look"), &c->is), look_of(&c->look, &c->is);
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
  // In the box the title goes first: beside the agent it may not fit whole.
  take_text(json_get(data, "detail"), piece, sizeof piece);
  if (body) {
    if (strcmp(words_fit(name, sizeof name, PK_SIZE_SMALL, 140, c->title), c->title)) add(c, PLAIN, c->title);
    add(c, QUIET, piece), add(c, PLAIN, scratch);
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
  take_text(json_get(data, "role"), scratch, sizeof scratch), add(c, PLAIN, scratch);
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
    add(c, PLAIN, scratch);
  }
  if (json_text(json_get(data, "instructions"), scratch, sizeof scratch)) add(c, QUIET, T("is_told")), add(c, PLAIN, scratch);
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

// Under a vote: how many voted, and until when it takes one.
static void vote_says(card_t *c) {
  const char *vote = json_get(c->raw, "vote");
  if (json_get(vote, "voted")) {
    int n = number(json_get(vote, "voted"));
    snprintf(piece, sizeof piece, T(n == 0 ? "voted_none" : n == 1 ? "voted_one" : "voted"), n), add(c, QUIET, piece);
  }
  if (!json_get(vote, "until")) return;
  moment_t m = moment(json_get(vote, "until"));
  char hour[16], day[32];
  hour_of(&m, hour, sizeof hour), day_of(&m, day, sizeof day);
  if (m.in) snprintf(piece, sizeof piece, T("until_day"), day, hour);
  else snprintf(piece, sizeof piece, T("until"), hour);
  add(c, QUIET, piece);
}

static void make_event(card_t *c, const char *data) {
  char from[16], to[16], day[32], end[32];
  moment_t a = moment(json_get(data, "start")), b = moment(json_get(data, "end"));
  take_text(json_get(data, "title"), c->title, sizeof c->title);
  snprintf(c->note, sizeof c->note, "%s", T("wants_event"));
  part_of(T(a.in >= 0 && a.in < 7 ? "week" : "months"), a.in >= 0 && a.in < 7 ? a.weekday : a.month - 1, c->day, sizeof c->day);
  snprintf(c->date, sizeof c->date, "%d", a.day % 100);
  hour_of(&a, from, sizeof from), hour_of(&b, to, sizeof to), day_of(&a, day, sizeof day), day_of(&b, end, sizeof end);
  snprintf(c->when, sizeof c->when, T("from_to"), from, to);
  c->with[0] = 0;
  bool all = true;
  piece[0] = 0;
  for (const char *who = json_first(json_get(data, "with")), *next; who; who = next) {
    char name[80];
    next = json_next(who), take_text(who, name, sizeof name);
    append(piece, name), append(piece, !next ? "" : json_next(next) ? ", " : T("and"));
  }
  if (strlen(piece) < sizeof c->with) memcpy(c->with, piece, strlen(piece) + 1);
  else all = false;
  // All of it, for the box.
  add(c, PLAIN, c->title);
  if (a.in == b.in) snprintf(scratch, sizeof scratch, "%s, %s", day, c->when);
  else snprintf(scratch, sizeof scratch, T("from_to_days"), day, from, end, to);
  add(c, YELLOW, scratch), add(c, PLAIN, piece);
  c->more = !all || a.in != b.in;
  static const char *const MORE[] = {"place", "note"};
  for (int i = 0; i < 2; i++)
    if (take_text(json_get(data, MORE[i]), scratch, sizeof scratch)) add(c, QUIET, scratch), c->more = true;
}

static void make_run(card_t *c, const char *data) {
  char name[64];
  take_text(json_get(data, "title"), name, sizeof name), snprintf(c->note, sizeof c->note, T("mission"), name);
  if (take_text(json_get(data, "on"), name, sizeof name)) snprintf(c->title, sizeof c->title, T("wants_run_on"), name);
  else snprintf(c->title, sizeof c->title, "%s", T("wants_run"));
  json_text(json_get(data, "body"), scratch, sizeof scratch);
  add(c, QUIET, c->title), add(c, PLAIN, scratch);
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
    take_setting(json_get(v, "from"), value, sizeof value), snprintf(piece, sizeof piece, T("was"), value), add(c, PLAIN, piece);
    take_setting(json_get(v, "to"), value, sizeof value), snprintf(piece, sizeof piece, T("will_be"), value), add(c, YELLOW, piece);
  }
}

static void make_team(card_t *c, const char *data) {
  for (const char *a = json_first(json_get(data, "agents")); a; a = json_next(a), c->team++) {
    if (c->team < FACES) take_look(json_get(a, "look"), &c->faces[c->team]);
    json_text(json_get(a, "name"), scratch, sizeof scratch), append(scratch, ": ");
    json_text(json_get(a, "does"), piece, sizeof piece), append(scratch, piece), add(c, PLAIN, scratch);
  }
  snprintf(c->title, sizeof c->title, T("create_team"), c->team);
  const char *gets = json_first(json_get(data, "gets"));
  if (gets) add(c, QUIET, T("they_use"));
  for (; gets; gets = json_next(gets)) json_text(gets, scratch, sizeof scratch), add(c, PLAIN, scratch);
  if (json_text(json_get(data, "approvals"), scratch, sizeof scratch)) add(c, QUIET, T("they_ask")), add(c, PLAIN, scratch);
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
  const char *shown_mood = words_mood(scratch);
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
  a->mood = shown_mood, a->does = ANSWERED, a->since = now();
  char toast[80];
  if (!a->text[0]) {  // only a picture: its mood is the answer
    a->does = CALM;
    if (!shown_mood) snprintf(toast, sizeof toast, T("new_answer"), a->name), api->toast(toast);
    if (a != me() || !shows(S_MAIN)) return;
    if (shown_mood) mood_said(shown_mood);
    else settle();
    return;
  }
  bool here = nup && api->show(up[nup - 1]);  // the light may have gone off over it, or the person be in the quick access
  if (here && shows(S_MAIN) && a == me() && mode != LISTENING && mode != REPLY) return settle();
  if (here && a == me() && (shows(S_CARD) || shows(S_OPTIONS))) return;  // its words come by themselves once the card is over
  if (here) {  // the person is with another one, or reads something: its words come after (next_answer)
    snprintf(toast, sizeof toast, T("new_answer"), a->name);
    api->toast(toast), api->play("reply.wav"), api->redraw();
    return;
  }
  api->sound_for(PK_WHEN_NOTICE, "reply.wav");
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
static void on_card(kind_t kind, const char *data) {
  char open[40] = "";  // the one on the screen
  if (ncards && (shows(S_CARD) || shows(S_OPTIONS))) memcpy(open, cards[0].id, sizeof open);
  int before = ncards;
  if (kind >= EVENT && !json_true(json_get(data, "decide"))) kind = IN_APP;  // what cannot be decided here is not half shown
  card_t *c = new_card(kind, data);
  if (!c) return;
  c->away = json_true(json_get(data, "away"));
  if (kind == EVENT) make_event(c, data);
  else if (kind == RUN) make_run(c, data);
  else if (kind == SETTINGS) make_settings(c, data);
  else if (kind == TEAM) make_team(c, data);
  else if (kind == PROPOSAL) make_proposal(c, data);
  else if (kind == APPROVAL) make_approval(c, data);
  else if (kind == QUESTION) {
    size_t n = strlen(data) + 1;
    for (const char *q = json_first(json_get(data, "questions")); q; q = json_next(q)) c->of++;
    c->drops = json_true(json_get(data, "drop"));
    c->raw = api->alloc(n), c->answers = api->alloc(ANSWERS_MAX), c->decide = true;
    if (!c->of || !c->raw || !c->answers) return card_gone(ncards - 1);
    memcpy(c->raw, data, n), c->answers[0] = 0;
    char title[56];
    if (json_get(data, "vote")) c->vote = c->away = true, snprintf(c->note, sizeof c->note, "%s", T("vote"));
    else if (take_text(json_get(data, "mission"), title, sizeof title)) snprintf(c->note, sizeof c->note, T("mission"), title);
    take_text(json_get(json_first(json_get(data, "questions")), "text"), c->title, sizeof c->title);  // for a notice
  } else {
    snprintf(c->title, sizeof c->title, "%s", T("open_app"));
    json_text(json_get(data, "text"), scratch, sizeof scratch), words_plain(scratch), api->readable(scratch, sizeof scratch, scratch);
    add(c, QUIET, scratch[0] ? scratch : T("open_app_help"));
  }
  int i = find(c->agent);
  bool holds = kind <= QUESTION && !c->away;  // the others do not stop it: it goes on, and tells when it is over
  if (holds && i >= 0 && agents[i].does == WORKING) {
    agents[i].does = CALM;
    if (i == cur && (mode == THINKING || mode == STOPPING)) settle();  // put aside, it says that it waits, not that it thinks
  }
  if (open[0] && ncards == before && !strcmp(open, c->id)) {  // it takes the place of the one the person had there
    front(ncards - 1);
    api->play("attention.wav"), picked = -1;
    if (shows(S_OPTIONS)) api->pop();  // which opens the card under it
    else open_card();
    return;
  }
  api->sound_for(PK_WHEN_NOTICE, "attention.wav");
  if (nup) {  // the main screen opens it, once the person is free
    if (!api->show(up[nup - 1])) notify_card(c);
    return;
  }
  front(ncards - 1), c = &cards[0];
  if (api->show(S_CARD)) api->play("attention.wav");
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

static void on_ended(const char *data) {
  agent_t *a = agent_of(data);
  if (!a) return;
  char code[48];
  const char *status = json_get(data, "status");
  json_text(json_get(data, "code"), code, sizeof code);
  if (a->does == WORKING) a->does = CALM;
  if (a != me() || (mode != THINKING && mode != STOPPING)) return api->redraw();
  if (json_is(status, "moved")) {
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

static void on_message(const char *data) {
  const char *type = json_get(data, "type");
  if (json_is(type, "reply")) on_words(data, false);
  else if (json_is(type, "progress")) on_words(data, true);
  else if (json_is(type, "open_app")) on_card(IN_APP, data);
  else if (json_is(type, "approval")) on_card(APPROVAL, data);
  else if (json_is(type, "proposal")) on_card(PROPOSAL, data);
  else if (json_is(type, "question")) on_card(QUESTION, data);
  else if (json_is(type, "event")) on_card(EVENT, data);
  else if (json_is(type, "run")) on_card(RUN, data);
  else if (json_is(type, "settings")) on_card(SETTINGS, data);
  else if (json_is(type, "team")) on_card(TEAM, data);
  else if (json_is(type, "decided")) on_decided(data);
  else if (json_is(type, "ended")) on_ended(data);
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
  stage.w = strip.w = 0, plated = false;
  api->scroll_to(0, true), api->redraw();
}
// What it said, without the person's words, for the voice.
static const char *last_answer(void) {
  const char *end = last.text[0] == '\2' ? strchr(last.text, '\n') : NULL;
  return end ? end + 1 : last.text;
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
    bool said_ = what == ASK_SAY || what == ASK_ANSWER;
    if (said_ && i >= 0) agents[i].does = CALM;
    if (said_ && i == cur && (mode == THINKING || mode == STOPPING)) api->play("error.wav"), trouble_is(T("failed"), why), set_mode(ASLEEP);
    else if (what == ASK_AGENTS && (mode == LOADING || mode == TROUBLE)) trouble_is(T("no_link"), why), set_mode(TROUBLE);
    else if (what != ASK_AGENTS) api->toast(why);
    if (what == ASK_LAST && shows(S_LAST) && !last.here) api->pop();
  } else if (what == ASK_AGENTS) {
    list_failed_at = 0, list_wait = 5, took_agents(data);
  } else if (what == ASK_LAST) {
    if (me() && !strcmp(me()->id, agent)) took_last(data);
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
  if (pick >= 0) {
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

static void on_heard(bool ok, const char *words) {
  hand_at = now();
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

// What the two buttons of a card say, and the picture when the person says yes.
static const struct { const char *no, *yes, *refused, *mood, *done; } SAYS[] = {
    [APPROVAL] = {"no", "yes", "refused", "deal", "mood_deal"}, [PROPOSAL] = {"no", "create", "refused", "celebrate", "born"},
    [EVENT] = {"not_now", "mark", "not_marked", "deal", "marked"}, [RUN] = {"no", "run", "refused", "deal", "mood_deal"},
    [SETTINGS] = {"keep", "change", "kept", "deal", "changed"},    [TEAM] = {"no", "create", "refused", "celebrate", "team_born"}};

static void decide(bool yes) {
  if (!ncards || mood_card) return;
  card_t *c = &cards[0];
  kind_t kind = c->kind;
  char words[64], name[40];
  if (nrequests == REQUESTS) return api->toast(T("failed"));
  if (kind == PROPOSAL) ask_yes_no(ASK_CREATE, "create", c->id, yes, c->agent);
  else if (kind == APPROVAL) ask_yes_no(ASK_DECIDE, "decide", c->id, yes, c->agent);
  else ask_yes_no(kind == TEAM || kind == SETTINGS ? ASK_CREATE : ASK_CARD, "card", c->id, yes, c->agent);
  if (!yes) {
    api->play("discard.wav"), api->toast(T(SAYS[kind].refused)), card_next();
    return;
  }
  api->play("approved.wav");
  if (kind == PROPOSAL) snprintf(words, sizeof words, T("born"), words_fit(name, sizeof name, PK_SIZE_LEAD, 110, c->name));
  else snprintf(words, sizeof words, "%s", T(SAYS[kind].done));
  show_mood(SAYS[kind].mood, words, true);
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

static bool may_accept(void) { return ncards && cards[0].decide && (!cards[0].long_ || api->scroll_rest() == 0); }

static void on_action(uint16_t screen, uint16_t id) {
  hand_at = now();
  if (screen == S_AGENTS && id < count) {
    api->pop(), to_agent(id);
  } else if (screen == S_OPTIONS) {
    if (asks() && picked < 0 && id < noptions) picked = id, picked_at = now(), pic_drop(&rows[0]), rows[0].w = 0, api->redraw();  // its size is not that of an agent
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

static void paint_blocks(int active, int y, const bot_look_t *look) {
  int b = dot(3) * 3;
  if (!pic_at(&strip, CX - b * 3, y, b * 6, b, 0)) return;
  for (int i = 0; i < 3; i++) pic_rect(&strip, CX - b / 2 + (i - 1) * 2 * b, y, b, b, i == active ? light_of(look) : PK_RGB(62, 65, 72));
}

static void paint_bars(const pk_voice_t *v, const bot_look_t *look) {
  const int n = 13, b = dot(3) * 2, y = sc(184, 350), h = sc(26, 44);
  if (!pic_at(&strip, CX - n * b, y - h / 2 - b, 2 * n * b, h + 2 * b, 0)) return;
  static const uint8_t WINDOW[7] = {100, 94, 76, 52, 38, 28, 20};  // the voice comes out of the middle
  for (int i = 0; i < n; i++) {
    int off = i < n / 2 ? n / 2 - i : i - n / 2, level = v->level[PK_VOICE_LEVELS - 1 - off] * WINDOW[off] / 100;
    int tall = (level * h / 100 + b / 2) / b * b;
    if (tall < b) tall = b;
    pic_rect(&strip, CX + (int)(((float)i - (float)n / 2) * (float)b * 1.75f + 1000.5f) - 1000, y - tall / 2, b, tall,
             v->cancel ? api->tone(PK_TONE_RAISED) : light_of(look));
  }
}

static void paint_sticker(const bot_look_t *look, const char *which, float t, int x, int y, int size) {
  if (!pic_at(&stage, x, y, size, size, 0)) return;
  bot_image_t im = {stage.px, stage.w, stage.h};
  bot_sticker(&im, look, which, t, x - stage.x, y - stage.y, size);
}

static bot_pose_t facing(float t, float seed) {
  bot_pose_t p = bot_idle(t, seed, false);
  p.expression = NULL, p.shadow = false, p.lift = 0;
  return p;
}

static void make_plates(const bot_look_t *look, bool one, bool header);

// The agent while it is spoken to, and while the words are made out.
static void paint_talk(const bot_look_t *look, const pk_voice_t *v, float t) {
  if (v->state != PK_VOICE_LISTENING) {
    int size = sc(152, 290);
    paint_sticker(look, "thinking", t, CX - size / 2 - sc(4, 6), sc(22, 48), size);
    paint_blocks((int)(t * 4) % 3, sc(182, 350), look);
    return;
  }
  bot_look_t wide = *look;
  wide.eyes = "wide";
  bot_pose_t p = {.squash = sinf(t * 2.4f) * .3f, .lift = .02f, .shadow = true, .look_y = -.01f, .turn_y = .12f * sinf(t * 1.7f), .blink = t - (float)(int)(t / 3.1f) * 3.1f < .12f};
  spot_t s = hero_spot(&wide);
  if (hero_at(&stage, s, &wide, 0)) pic_bot(&stage, &wide, s.x, s.y, s.side, &p);
  paint_bars(v, look);
}

// The same over a question or the last words: true while the person speaks.
static bool talks(pk_voice_t *v) {
  api->voice(v);
  return (asks() || shows(S_LAST)) && (v->state == PK_VOICE_LISTENING || v->state == PK_VOICE_HEARING);
}
static bool frame_talk(void) {
  pk_voice_t v;
  if (!talks(&v)) {
    if (heard_at) heard_at = 0, stage.w = strip.w = 0;
    return false;
  }
  if (!heard_at) heard_at = now(), stage.w = strip.w = 0;
  paint_talk(shows(S_LAST) && me() ? &me()->look : card_look(&cards[0]), &v, since(heard_at)), api->redraw();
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
      api->play("attention.wav");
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
      if (t > 1.14f) set_mode(HOME);
      break;
    case THINKING:
    case STOPPING:
      if (a && now() - a->since > THINK_MS) a->does = CALM, trouble_is(T("slow"), T("slow_help")), set_mode(ASLEEP);
      break;
    case REPLY:
      if (quiet_at && now() > quiet_at) reply_over();
      break;
    case MOOD:
      if (t > 2.6f) mood = NULL, settle();
      break;
    default: break;
  }
  a = me(), t = since(mode_at);
  if (!a) {
    static const bot_look_t NOBODY = {.color = "slate", .eyes = "round", .accessory = "none"};
    paint_blocks((int)(t * 4) % 3, sc(150, 290), &NOBODY);
    api->redraw();
    return;
  }
  bot_pose_t p;
  if (slid_at && now() - slid_at < 120 && (mode == HOME || mode == ARRIVING || stage.w)) {  // a swipe: all the time there is goes to moving them
    int slot = slot_of(cur);
    if (slot >= 0 && held_at) side[slot].at += now() - held_at;
    held_at = now();
    return;
  }
  held_at = 0;
  switch (mode) {
    case ARRIVING:
    case HOME: {
      int slot = slot_for(cur);
      bool painted = paint_hero(slot, mode == HOME ? since(side[slot].at) : 0);
      if (mode == HOME) prepare_sides();
      static int said_was;  // the words under it
      int says = cur * 8 + (int)a->does * 2 + waits(a);
      if (painted || says != said_was) {
        said_was = says;
        break;
      }
      return;
    }
    case LISTENING:
    case THINKING: paint_talk(&a->look, &v, t); break;
    case REPLY: {
      p = bot_idle(t, .4f, false);
      if (v.state == PK_VOICE_SPEAKING) said = v.said;
      bot_speak(&p, v.state == PK_VOICE_SPEAKING ? .6f * (float)v.loud / 100 : 0);
      p.expression = NULL;
      spot_t at = {ROUND ? CX - sc(0, 60) : sc(16, 0), sc(20, 70), sc(64, 120)};
      at = under(at, &a->look);
      if (hero_at(&stage, at, &a->look, 0)) pic_bot(&stage, &a->look, at.x, at.y, at.side, &p);
      if (reply.n && speaks) api->scroll_to((int16_t)((reply.n * said / 100 - 1) * (ROUND ? 26 : 24)), false);
      if (!ROUND && pic_at(&strip, sc(40, 0), sc(219, 0), sc(188, 0), sc(8, 0), 0))
        for (int i = 0; i < 25; i++) {
          int w = sc(188, 0), g = sc(2, 0), x0 = (i * (w + g) * 2 + 25) / 50, x1 = ((i + 1) * (w + g) * 2 + 25) / 50 - g;
          pic_rect(&strip, sc(40, 0) + x0, sc(219, 0), x1 - x0, sc(8, 0), i < (said * 25 + 50) / 100 ? light_of(&a->look) : api->tone(PK_TONE_RAISED));
        }
      break;
    }
    case STOPPING: {
      make_plates(&a->look, false, false);
      p = bot_idle(t, .4f, false), p.expression = NULL;
      spot_t at = {sc(80, 161), sc(34, 74), sc(80, 144)};
      at = under(at, &a->look);
      if (hero_at(&stage, at, &a->look, 0)) pic_bot(&stage, &a->look, at.x, at.y, at.side, &p);
      break;
    }
    case MOOD: {
      int size = sc(190, 340);
      paint_sticker(&a->look, mood ? mood : "love", t, CX - size / 2, sc(4, 44), size);
      break;
    }
    case ASLEEP: {
      p = bot_sleeping(t);
      spot_t at = {sc(78, 153), sc(66, 134), sc(84, 160)};
      at = under(at, &a->look);
      if (hero_at(&stage, at, &a->look, 0)) pic_bot(&stage, &a->look, at.x, at.y, at.side, &p);
      break;
    }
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

static rect_t event_block(void) { return (rect_t){sc(12, 84), sc(74, 160), sc(76, 116), sc(76, 116)}; }

// The button in the agent's color, as it is and under a finger, and the plate of the header.
static void make_plates(const bot_look_t *look, bool one, bool header) {
  if (plated) return;
  bool wide = shows(S_LAST);
  rect_t r = wide ? button_wide() : one ? button_one() : button_right();
  for (int i = 0; i < 2; i++)
    if (pic_room(&act[i], wide ? r.w + 4 : sc(220, 224), px(61) + 4) && pic_at(&act[i], r.x, r.y, r.w, r.h, 0)) pic_plate(&act[i], look, r.x, r.y, r.w, r.h, i ? 180 : 256);
  if (header) {
    rect_t h = {sc(12, 0), sc(18, 62), sc(216, 280), sc(44, 58)};
    if (ROUND) h.x = CX - h.w / 2;
    if (pic_room(&plate, h.w + 4, h.h + 4) && pic_at(&plate, h.x, h.y, h.w, h.h, 0)) pic_plate(&plate, look, h.x, h.y, h.w, h.h, 256);
  }
  const card_t *c = shows(S_CARD) && ncards ? &cards[0] : NULL;
  if (c && c->kind == EVENT && !c->long_) {
    rect_t e = event_block();
    if (pic_at(&strip, e.x, e.y, e.w, sc(24, 34), 0)) pic_plate(&strip, look, e.x, e.y, e.w, sc(24, 34), 256);
  }
  if (asks() && two) {  // two answers of the same weight: the color must not push the person to one of them
    r = button_left();
    for (int i = 2; i < 4; i++)
      if (pic_room(&act[i], sc(220, 224), px(61) + 4) && pic_at(&act[i], r.x, r.y, r.w, r.h, 0)) pic_plate(&act[i], look, r.x, r.y, r.w, r.h, i & 1 ? 180 : 256);
  }
  plated = true;
}

// The agent in the header.
static void paint_head(const bot_look_t *look, const bot_pose_t *p) {
  spot_t at = under((spot_t){ROUND ? CX - sc(0, 124) : sc(22, 0), sc(14, 48), sc(44, 64)}, look);
  if (hero_at(&stage, at, look, 0)) pic_copy(&stage, &plate), pic_bot(&stage, look, at.x, at.y, at.side, p);
}

// The new ones of a team, side by side.
static void paint_team(const card_t *c, float t) {
  int n = c->team < FACES ? c->team : FACES, side = sc(48, 84), step = sc(68, 112), y = sc(20, 70), w = (n - 1) * step + side * 3 / 2;
  if (!pic_at(&stage, CX - w / 2, sc(2, 44), w, y + side + sc(4, 8) - sc(2, 44), 0)) return;
  for (int i = 0; i < n; i++) {
    bot_look_t look;
    look_of(&look, &c->faces[i]);
    bot_pose_t p = bot_idle(t, (float)i * 1.3f, false);
    p.shadow = false, p.lift = 0;
    spot_t at = under((spot_t){CX - side / 2 + (2 * i - n + 1) * step / 2, y, side}, &look);
    pic_bot(&stage, &look, at.x, at.y, at.side, &p);
  }
}

static void frame_card(void) {
  float t = since(mode_at);
  if (mood_card) {
    const card_t *c = &cards[0];
    int size = sc(190, 340);
    if (t > 1.9f) {
      mood_card = false, mood = NULL, set_mode(me() && me()->does == WORKING ? THINKING : me() ? HOME : LOADING), card_next();
      return;
    }
    paint_sticker(card_look(c), mood, t, CX - size / 2, sc(4, 44), size), api->redraw();
    return;
  }
  if (!ncards || card_over) return api->pop();
  if (frame_talk()) return;
  const card_t *c = &cards[0];
  const bot_look_t *look = card_look(c);
  t = (float)(int32_t)(now() % 3600000) / 1000;
  make_plates(look, !c->decide || (c->kind == QUESTION && !two), c->kind != PROPOSAL && c->kind != TEAM);
  if (c->kind == TEAM) {
    paint_team(c, t);
  } else if (c->kind == PROPOSAL) {
    bot_pose_t p = bot_idle(t, 2.2f, false);
    p.shadow = false, p.lift = 0;
    spot_t at = {ROUND ? CX - sc(0, 48) : sc(18, 0), sc(28, 62), sc(56, 96)};
    at = under(at, look);
      if (hero_at(&stage, at, look, 0)) pic_bot(&stage, look, at.x, at.y, at.side, &p);
  } else {
    bot_pose_t p = facing(t, .4f);
    paint_head(look, &p);
  }
  api->redraw();
}

static void frame_last(void) {
  const agent_t *a = me();
  if (!a) return api->pop();
  if (frame_talk()) return;
  float t = (float)(int32_t)(now() % 3600000) / 1000;
  if (last.none) {
    bot_pose_t p = bot_idle(t, .4f, false);
    spot_t at = hero_spot(&a->look);
    if (hero_at(&stage, at, &a->look, 0)) pic_bot(&stage, &a->look, at.x, at.y, at.side, &p);
  } else {
    bot_pose_t p = facing(t, .4f);
    make_plates(&a->look, false, true), paint_head(&a->look, &p);
    if (!last.here) paint_blocks((int)(t * 4) % 3, sc(130, 230), &a->look);
  }
  api->redraw();
}

#define ROW_TOP sc(40, 98)
#define ROW_STEP sc(66, 92)
static rect_t row_of(int i) { return (rect_t){sc(12, 56), ROW_TOP + i * ROW_STEP, sc(210, 354), sc(62, 86)}; }

static void frame_agents(void) {
  float t = (float)(int32_t)(now() % 3600000) / 1000;
  int off = px(list_at);
  for (int i = 0; i < 5; i++) row_page[i] = -1;
  for (int i = 0; i < count; i++) {
    rect_t r = row_of(i);
    if (r.y + r.h < ROW_TOP + off || r.y > H + off) continue;
    pic_t *p = &rows[i % 5];
    int size = sc(38, 52);
    const agent_t *a = &agents[i];
    spot_t at = {r.x + sc(14, 20), (r.h - size) / 2 + sc(5, 7), size};
    // Painted as if the row were at the top of the panel: the core moves it with the list.
    if (!pic_room(p, size * 2, sc(62, 86)) || !pic_at(p, at.x - size / 4, 0, size * 7 / 4, r.h, api->tone(PK_TONE_GRAPHITE))) continue;
    bot_pose_t pose = bot_idle(t, (float)i * 1.3f, a->does == WORKING);
    pose.shadow = false, pose.lift = 0;
    pic_bot(p, &a->look, at.x, at.y, size, &pose);
    row_page[i % 5] = i;
  }
  api->redraw();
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
  if (rows[0].w) return;
  rect_t r = row_of_option(picked);
  if (pic_room(&rows[0], sc(212, 358), r.h) && pic_at(&rows[0], r.x, 0, r.w, r.h, 0)) pic_plate(&rows[0], card_look(&cards[0]), r.x, 0, r.w, r.h, 256);
  api->redraw();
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
  if (calm()) return;
  hear_here();
  if (shows(S_MAIN)) frame_main();
  else if (shows(S_AGENTS)) frame_agents();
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
#define SILVER api->tone(PK_TONE_SILVER)

static void draw_page(int page) {
  const agent_t *a = &agents[page];
  char name[48];
  int s = slot_for(page);
  if (!side[s].hero.w && !(mode == ARRIVING && page == cur)) paint_hero(s, 0);  // a swipe faster than it was made ready
  pic_show(&side[s].hero), api->fixed(true), pic_show(&side[s].dots), api->fixed(false);
  api->status();
  if (mode == ARRIVING && page == cur) return;
  middle(PK_SIZE_DISPLAY, 186, 354, PAPER, words_fit(name, sizeof name, PK_SIZE_DISPLAY, 190, a->name));
  bool needs = a->does != WORKING && waits(a);
  middle(PK_SIZE_BODY, 206, 382, needs ? light_of(&a->look) : SILVER, a->does == WORKING ? T("thinking") : T(needs ? "needs_hint" : "hold"));
}

static void draw_trouble(int title_y, int title_yr) {
  middle(PK_SIZE_HEAD, title_y, title_yr, PAPER, trouble);
  api->paragraph(PK_SIZE_SMALL, (int16_t)un(sc(title_y + 22, title_yr + 28)), 2, SILVER, trouble_help);
}

static void draw_reply(void) {
  const agent_t *a = me();
  char line[256], name[48];
  pk_color_t light = light_of(&a->look);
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
    if (speaks) api->ring(40, 0, (said * 40 + 50) / 100, 135, 270, light);
  } else {
    write_(PK_SIZE_HEAD, sc(98, 0), sc(50, 0), PK_ALIGN_LEFT, PAPER, words_fit(name, sizeof name, PK_SIZE_HEAD, 128, a->name));
    write_(PK_SIZE_SMALL, sc(98, 0), sc(70, 0), PK_ALIGN_LEFT, light, T("answering"));
    if (speaks) pic_show(&strip);
  }
  int d = dot(2);
  api->icon(speaks ? "speaker" : "mute", (int16_t)un(ROUND ? CX - 9 * d / 2 : sc(12, 0)), (int16_t)un(sc(214, 382)), 2, speaks ? light : api->tone(PK_TONE_DIM));
}

// Text on the button in the agent's color; true while a finger is on it.
static void draw_act_of(const pic_t *pair, rect_t r, const char *label, uint16_t id) {
  bool held = id && api->area((int16_t)un(r.x), (int16_t)un(r.y), (int16_t)un(r.w), (int16_t)un(r.h), id);
  pic_show(&pair[held]);
  if (label) write_(PK_SIZE_LEAD, r.x + r.w / 2, r.y + r.h / 2 + px(7), PK_ALIGN_CENTER, PAPER, label);
}
static void draw_act(rect_t r, const char *label, uint16_t id) { draw_act_of(act, r, label, id); }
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
  draw_plain(button_left(), T("wait"), true, B_NO), draw_act(button_right(), T("stop"), B_YES);
}

static void draw_talk(const pk_voice_t *v, const char *after) {
  char note[96];
  pic_show(&stage), pic_show(&strip), api->status();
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

static void draw_agents(void) {
  char text[64];
  int16_t end = (int16_t)un(H);
  list_at = api->scroll((int16_t)un(ROW_TOP), end, (int16_t)un(count * ROW_STEP + sc(10, 80)));
  for (int i = 0; i < count; i++) {
    const agent_t *a = &agents[i];
    rect_t r = row_of(i);
    if (r.y + r.h < ROW_TOP + px(list_at) || r.y > H + px(list_at)) continue;
    pk_color_t light = light_of(&a->look);
    bool held = api->area((int16_t)un(r.x), (int16_t)un(r.y), (int16_t)un(r.w), (int16_t)un(r.h), (uint16_t)(B_ROW + i));
    api->rect((int16_t)un(r.x), (int16_t)un(r.y), (int16_t)un(r.w), (int16_t)un(r.h), true, api->tone(PK_TONE_GRAPHITE));
    pic_t p = rows[i % 5];
    if (row_page[i % 5] == i && p.w) api->image(p.ux, (int16_t)un(r.y), p.w, p.h, p.px);
    int x = r.x + sc(66, 92), room = un(r.w - sc(66, 92)) - 8;
    bool needs = false;
    for (int k = 0; k < ncards; k++) needs |= !strcmp(cards[k].agent, a->id);
    const char *note = needs ? T("needs_you") : a->does == ANSWERED ? T("answered") : a->does == WORKING ? T("thinking") : a->role;
    write_(PK_SIZE_LEAD, x, r.y + r.h / 2 - px(3), PK_ALIGN_LEFT, held ? light : PAPER, words_fit(text, sizeof text, PK_SIZE_LEAD, (int16_t)room, a->name));
    write_(PK_SIZE_SMALL, x, r.y + r.h / 2 + px(16), PK_ALIGN_LEFT, needs || a->does ? light : SILVER, words_fit(text, sizeof text, PK_SIZE_SMALL, (int16_t)room, note));
  }
  api->scroll_end();
  api->title(T("agents"));
}

static pk_color_t tone_of(int tone) { return tone == QUIET ? SILVER : tone == YELLOW ? api->tone(PK_TONE_YELLOW) : PAPER; }

static void draw_box(rect_t r, const bot_look_t *look) {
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
  api->rect((int16_t)(x + w - 9), (int16_t)(y + 8 + down), 3, (int16_t)part, false, light_of(look));
}

// Under a question: its two answers, the way to the list of them, or only the voice, which works on all.
static void draw_answers(const card_t *c) {
  char label[48];
  if (noptions && !c->long_ && !c->vote) middle(PK_SIZE_SMALL, 157, 300, SILVER, T("or_speak"));
  if (!noptions) return draw_act(button_one(), T("hold"), 0);  // no button: a finger held on it speaks
  if (two) return draw_act_of(act + 2, button_left(), option[0].text, B_NO), draw_act(button_right(), option[1].text, B_YES);
  snprintf(label, sizeof label, T(c->vote ? "to_vote" : "see_options"), noptions);
  draw_act(button_one(), label, B_OK);
}

static void draw_options(void) {
  static const char *const CHECK[] = {"......##", ".....##.", "#...##..", "##.##...", ".###....", "..#....."};
  char line[256];
  pk_voice_t v;
  if (!asks()) return;
  if (talks(&v)) return draw_talk(&v, T("hearing"));
  list_at = api->scroll((int16_t)un(ROW_TOP), (int16_t)un(H), (int16_t)un(options_high - px(12) + sc(19, 80)));
  for (int i = 0; i < noptions; i++) {
    rect_t r = row_of_option(i);
    if (r.y + r.h < ROW_TOP + px(list_at) || r.y > H + px(list_at)) continue;
    bool mine = i == picked && rows[0].w, held = false;
    if (mine) {
      r.x = rows[0].x, r.w = rows[0].w;
      api->image(rows[0].ux, (int16_t)un(r.y), rows[0].w, rows[0].h, rows[0].px);
      int d = dot(3);
      api->art((int16_t)un(r.x + r.w - sc(14, 24) - 8 * d), (int16_t)un(r.y + (r.h - 6 * d) / 2), 3, CHECK, 6, PAPER);
    } else {
      held = picked < 0 && api->area((int16_t)un(r.x), (int16_t)un(r.y), (int16_t)un(r.w), (int16_t)un(r.h), (uint16_t)i);
      api->rect((int16_t)un(r.x), (int16_t)un(r.y), (int16_t)un(r.w), (int16_t)un(r.h), true, api->tone(held ? PK_TONE_RAISED : PK_TONE_GRAPHITE));
    }
    const words_t *w = &option[i].words;
    for (int k = 0; k < w->n; k++) {
      words_line(w, k, line, sizeof line);
      write_(PK_SIZE_LEAD, r.x + sc(14, 24), r.y + r.h / 2 + px(6) + (2 * k - w->n + 1) * px(20) / 2, PK_ALIGN_LEFT, PAPER, line);
    }
  }
  api->scroll_end();
  api->title(T("choice"));
}

// Who, in the plate of the header, and what for.
static void draw_head(const char *name, const char *note) {
  char text[64];
  bool drops = shows(S_CARD) && asks() && cards[0].drops;
  int wide = drops ? 108 : 140;
  int x = ROUND ? CX - sc(0, 42) : sc(78, 0);
  pic_show(&plate), pic_show(&stage);
  write_(PK_SIZE_STRONG, x, sc(37, 87), PK_ALIGN_LEFT, PAPER, words_fit(text, sizeof text, PK_SIZE_STRONG, wide, name));
  write_(PK_SIZE_SMALL, x, sc(54, 108), PK_ALIGN_LEFT, PAPER, words_fit(text, sizeof text, PK_SIZE_SMALL, wide, note));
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
  draw_head(a->name, last.note);
  if (!last.here) return pic_show(&strip);
  draw_box(LAST_BOX, &a->look);
  if (last.answered) draw_act(button_wide(), T(v.state == PK_VOICE_SPEAKING || v.state == PK_VOICE_WAITING ? "stop" : "hear"), B_OK);
  else middle(PK_SIZE_BODY, 206, 356, SILVER, T("hold"));
}

// The day as on a wall calendar, and beside it what, when and with whom.
static void draw_event(const card_t *c) {
  char line[256];
  rect_t b = event_block();
  int x = b.x + b.w + sc(12, 18), y = b.y + sc(14, 24), step = sc(20, 28), n = 0;
  api->rect((int16_t)un(b.x), (int16_t)un(b.y), (int16_t)un(b.w), (int16_t)un(b.h), true, api->tone(PK_TONE_GRAPHITE));
  pic_show(&strip);
  write_(PK_SIZE_LABEL, b.x + b.w / 2, b.y + sc(17, 25), PK_ALIGN_CENTER, PAPER, c->day);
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
    pic_show(&stage), middle(PK_SIZE_LEAD, 88, 184, PAPER, c->title);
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
    draw_head(card_agent(c), c->note[0] ? c->note : c->kind == QUESTION ? which : c->long_ ? c->title : T("needs_you"));
  }
  if (dropping && asks()) {
    middle(PK_SIZE_HEAD, 98, 196, PAPER, T("drop_ask"));
    for (int i = 0; i < 2; i++) middle(PK_SIZE_BODY, 124 + i * 20, 236 + i * 28, SILVER, T(i ? "drop_help_2" : "drop_help"));
    return draw_plain(button_left(), T("back"), true, B_NO), draw_act(button_right(), T("drop"), B_YES);
  }
  if (c->long_) {
    draw_box(box_of(c), card_look(c));
  } else if (c->kind == EVENT) {
    draw_event(c);
  } else {
    int x = ROUND ? CX : sc(12, 0);
    pk_align_t at = ROUND ? PK_ALIGN_CENTER : PK_ALIGN_LEFT;
    int down = head.n > 1 ? sc(22, 30) : 0;
    for (int i = 0; i < head.n; i++) words_line(&head, i, text, sizeof text), write_(ROUND ? PK_SIZE_DISPLAY : PK_SIZE_HEAD, x, sc(90, 172) + i * down, at, PAPER, text);
    for (int i = 0; i < help.n; i++) words_line(&help, i, text, sizeof text), write_(PK_SIZE_BODY, x, sc(114, 208) + down + i * sc(20, 26), at, SILVER, text);
  }
  if (c->kind == QUESTION) return draw_answers(c);
  if (!c->decide) return draw_act(button_one(), T("ok"), B_OK);
  draw_plain(button_left(), T(SAYS[c->kind].no), true, B_NO);
  if (may_accept()) draw_act(button_right(), T(SAYS[c->kind].yes), B_YES);
  else draw_plain(button_right(), T("read_all"), false, 0);
}

// ---------------------------------------------------------------- events

static void opened(uint16_t s) {
  if (!nup) {
    scene_measure();
    bool ok = pic_room(&stage, sc(196, 344), sc(196, 344));
    ok &= pic_room(&strip, sc(200, 400), sc(50, 90));
    if (!ok) api->log("no memory for the pictures");
    api->timer(T_FRAME, FRAME_MS, true);
    ask_agents();
  }
  if (nup < 6) up[nup++] = s;
  if (s == S_MAIN) {
    hand_at = -FREE_MS, mood = NULL, api->pages(S_MAIN, count, cur);
    if (me() && me()->does != CALM) settle();
    else set_mode(me() ? ARRIVING : LOADING);
    if (straight && me() && ncards) set_mode(HOME), api->push(S_CARD);
    straight = false;
  }
  if (s == S_CARD) open_card();
  if (s == S_LAST) {
    if (!last.text) last.text = api->alloc(2 * TEXT_MAX);
    last.here = last.none = false, last.note[0] = 0, stage.w = strip.w = 0, plated = false;
    pic_drop(&act[0]), pic_drop(&act[1]);  // its button is wider
    if (last.text && me()) ask_last(me());
    else api->pop();
  }
  if (s == S_OPTIONS) api->scroll_to(0, true);
  frame();
}

static void closed(uint16_t s) {
  if (nup) nup--;
  if (s == S_CARD || s == S_LAST) mood_card = false, plated = false, stage.w = strip.w = 0;
  if (s == S_LAST) pic_drop(&act[0]), pic_drop(&act[1]);
  if (s == S_OPTIONS && shows(S_CARD) && !card_over) picked = -1, open_card();
  back = shows(S_MAIN) && mode != THINKING;  // at the next picture: the core stops the voice of the screen that closes after this
  if (nup) return;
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
      if (agents) recall_agent();
      break;
    case PK_EV_OPEN: opened(ev->screen); break;
    case PK_EV_CLOSE: closed(ev->screen); break;
    case PK_EV_DRAW:
      if (ev->screen == S_MAIN) draw_main(ev->id);
      else if (ev->screen == S_AGENTS) draw_agents();
      else if (ev->screen == S_CARD) draw_card();
      else if (ev->screen == S_LAST) draw_last();
      else draw_options();
      break;
    case PK_EV_PAGE: hand_at = now(), to_agent(ev->id); break;
    case PK_EV_ACTION: on_action(ev->screen, ev->id); break;
    case PK_EV_TAP: on_tap(ev->screen, ev->y); break;
    case PK_EV_TIMER:
      if (ev->id == T_FRAME) frame();
      else pump();
      break;
    case PK_EV_HEARD: on_heard(!ev->id, ev->data); break;
    case PK_EV_SAID:
      if (mode == REPLY && ev->id && !said) api->play("reply.wav");  // not a word of it was heard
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
