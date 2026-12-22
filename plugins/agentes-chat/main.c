// agentes.chat on the gadget (docs/agentes-chat.md): who answers when the person holds to talk, and changing it. The
// conversation itself and the approvals are the core's: this is only the choice. Its other half on the service is
// service/server/src/clients/plugin.ts, and they talk in lines:
//
//   up    "list", or "pick" and the agent's id after a tab (none: Pockon's own assistant)
//   down  "off", "ended", "error <tab> why", or "ok <tab> tasks going on" and a line per agent:
//         1 if it is the one that answers, else 0 <tab> id <tab> name <tab> role
#include <string.h>

#include "pockon/plugin.h"

enum { CHANGE = 1, MORE, RETRY, ROW };  // buttons; ROW and up: a row of the list
enum { AGAIN = 1 };                     // the timer
enum { MAIN, LIST };                    // screens
#define AGENTS 60
#define TEXT 4096
#define EVERY_MS 15000                  // while an agent works, its screen is kept up to date

typedef enum { LOADING, READY, OFF, ENDED, FAILED } state_t;
typedef struct { const char *id, *name, *role; } agent_t;

static const pk_api_t *api;
static state_t state;
static char *text;              // the last answer, cut into the strings below
static agent_t agent[AGENTS];   // 0 is Pockon's own
static int count, now, page, tasks;
static bool open, asked;        // asked: an answer is on its way
static char want[80];           // what to ask as soon as nothing else is

static bool init(const pk_api_t *a) {
  api = a;
  return true;
}

// Sends what is wanted, or tries again in a moment: the way to the service is one for the whole gadget.
static void flush(void) {
  if (asked || !want[0]) return;
  asked = api->ask(want, strlen(want));
  if (asked) want[0] = 0;
  else api->timer(AGAIN, 500, false);
}

static void ask(const char *what, const char *id) {
  if (want[0] == 'p' && !id) return;  // a choice waits to be sent, and its answer brings the list too
  size_t n = strlen(what), m = id ? strlen(id) : 0;
  if (n + m + 2 > sizeof want) return;
  memcpy(want, what, n + 1);
  if (id) want[n] = '\t', memcpy(want + n + 1, id, m + 1);
  flush();
}

// ---------------------------------------------------------------- the answer

// Cuts `*at` at `mark` or at its end, and moves on. NULL when nothing is left.
static char *cut(char **at, char mark) {
  char *from = *at;
  if (!from) return NULL;
  char *end = strchr(from, mark);
  if (end) *end = 0;
  *at = end ? end + 1 : NULL;
  return from;
}

static void take(const char *data, size_t len, bool bad) {
  if (len >= TEXT) len = TEXT - 1;
  memcpy(text, data, len), text[len] = 0;
  count = now = 0;
  if (bad) {
    state = FAILED;
    return;
  }
  char *rest = text, *head = cut(&rest, '\n'), *word = cut(&head, '\t');
  if (!strcmp(word, "off")) {
    state = OFF;
  } else if (!strcmp(word, "ended")) {
    state = ENDED;
  } else if (!strcmp(word, "ok")) {
    tasks = head ? *head - '0' : 0;
    agent[0] = (agent_t){"", api->t("pockon"), api->t("pockon_role")}, count = 1;
    for (char *line; count < AGENTS && (line = cut(&rest, '\n'));) {
      char *on = cut(&line, '\t'), *id = cut(&line, '\t'), *name = cut(&line, '\t');
      if (!name) continue;
      if (*on == '1') now = count;
      agent[count++] = (agent_t){id, name, line ? line : ""};
    }
    state = READY;
    if (tasks && open) api->timer(AGAIN, EVERY_MS, false);
  } else {
    state = FAILED;
    const char *why = !strcmp(word, "error") && head ? head : api->t("old");
    memmove(text, why, strlen(why) + 1);
  }
}

// ---------------------------------------------------------------- the screens

static void notice(const char *title, const char *help, bool retry) {
  const pk_canvas_t *c = api->canvas();
  int y = c->top + (c->bottom - c->top) / 3;
  api->text(PK_SIZE_TITLE, c->w / 2, y, PK_ALIGN_CENTER, api->tone(PK_TONE_PAPER), title);
  if (help) api->paragraph(PK_SIZE_BODY, y + 24, 4, api->tone(PK_TONE_SILVER), help);
  if (retry) api->button(PK_PLACE_ONE, PK_BUTTON_MAIN, api->t("retry"), RETRY);
}

// `text` in at most `w`, cut with "…" on a whole character.
static void fitted(pk_size_t size, int x, int y, pk_align_t align, pk_tone_t tone, const char *words, int w) {
  char buf[64];
  size_t n = strlen(words);
  bool whole = n < sizeof buf - 4;
  if (!whole) n = sizeof buf - 4;
  memcpy(buf, words, n), buf[n] = 0;
  while (n && (!whole || api->text_width(size, buf) > w)) {
    do n--; while (n && (words[n] & 0xC0) == 0x80);
    memcpy(buf + n, "…", 4);
    whole = api->text_width(size, buf) <= w;
  }
  api->text(size, x, y, align, api->tone(tone), buf);
}

static void draw_main(void) {
  static const char *const FACE[] = {"...yy...", "...##...", "########", "#......#", "#.o..o.#", "#......#", "########", ".##....."};
  const pk_canvas_t *c = api->canvas();
  api->title(api->t("title"));
  if (state == LOADING) return notice(api->t("loading"), NULL, false);
  if (state == OFF) return notice(api->t("off"), api->t("off_help"), true);
  if (state == ENDED) return notice(api->t("ended"), api->t("ended_help"), true);
  if (state == FAILED) return notice(api->t("failed"), text, true);
  const agent_t *a = &agent[now];
  int y = c->top + (c->bottom - c->top - 118) / 2, w = c->w - 20;
  api->art(c->w / 2 - 20, y, 5, FACE, 8, api->tone(PK_TONE_PAPER));
  fitted(PK_SIZE_TITLE, c->w / 2, y + 66, PK_ALIGN_CENTER, PK_TONE_PAPER, a->name, w);
  fitted(PK_SIZE_SMALL, c->w / 2, y + 86, PK_ALIGN_CENTER, PK_TONE_SILVER, a->role, w);
  bool works = tasks && now;
  fitted(PK_SIZE_SMALL, c->w / 2, y + 110, PK_ALIGN_CENTER, works ? PK_TONE_ORANGE : PK_TONE_YELLOW,
         api->t(works ? "working" : "answers"), w);
  api->button(PK_PLACE_ONE, PK_BUTTON_MAIN, api->t("change"), CHANGE);
}

static int rows(const pk_canvas_t *c) {  // on a page
  int n = (c->bottom - c->top + 2) / (c->touch + 2);
  return n < 1 ? 1 : n;
}

static void draw_list(void) {
  const pk_canvas_t *c = api->canvas();
  api->title(api->t("who"));
  int room = c->bottom - c->top, per = rows(c), step = room / per, from = page * per;
  if (step > c->touch + 6) step = c->touch + 6;
  int top = c->top + (room - per * step) / 2;  // together, in the middle
  for (int i = from; i < from + per && i < count; i++) {
    int16_t x, w, y = (int16_t)(top + (i - from) * step);
    api->span(y, y + c->touch, &x, &w);
    bool held = api->area(x, y, w, c->touch, (uint16_t)(ROW + i)), on = i == now;
    api->rect(x, y, w, c->touch, true, api->tone(held ? PK_TONE_RAISED : PK_TONE_GRAPHITE));
    fitted(PK_SIZE_BODY, x + 14, y + 26, PK_ALIGN_LEFT, on ? PK_TONE_YELLOW : PK_TONE_PAPER, agent[i].name, w - (on ? 52 : 28));
    fitted(PK_SIZE_SMALL, x + 14, y + 46, PK_ALIGN_LEFT, PK_TONE_SILVER, agent[i].role, w - (on ? 52 : 28));
    if (on) api->icon("check", x + w - 32, y + c->touch / 2 - 9, 2, api->tone(PK_TONE_YELLOW));
  }
  if (count > per) api->button(PK_PLACE_ONE, PK_BUTTON_PLAIN, api->t("more"), MORE);
}

// ---------------------------------------------------------------- what happens

static void act(uint16_t id) {
  if (id == CHANGE) {
    page = now / rows(api->canvas());
    api->push(LIST);
  } else if (id == MORE) {
    page = (page + 1) * rows(api->canvas()) < count ? page + 1 : 0;
  } else if (id == RETRY) {
    state = LOADING;
    ask("list", NULL);
  } else if (id >= ROW && id - ROW < count) {
    if (id - ROW != now) ask("pick", agent[id - ROW].id);
    now = id - ROW, tasks = 0;  // shown at once; the answer sets it right if it could not be
    api->pop();
  }
  api->redraw();
}

static void on_event(const pk_event_t *ev) {
  switch (ev->kind) {
    case PK_EV_START: text = api->alloc(TEXT); break;
    case PK_EV_OPEN:
      if (!text || ev->screen != MAIN) break;
      open = true;
      if (state != READY) state = LOADING;
      ask("list", NULL);
      break;
    case PK_EV_CLOSE:
      if (ev->screen == MAIN) open = false;
      break;
    case PK_EV_DRAW: ev->screen == LIST ? draw_list() : draw_main(); break;
    case PK_EV_ACTION: act(ev->id); break;
    case PK_EV_ANSWER:
      asked = false;
      if (want[0]) {  // something newer was asked meanwhile: this answer is already old
        flush();
        break;
      }
      take(ev->data, ev->len, ev->id);
      if (page * rows(api->canvas()) >= count) page = 0;
      api->redraw();
      break;
    case PK_EV_TIMER:
      if (want[0]) flush();
      else if (open) ask("list", NULL);
      break;
    case PK_EV_LANGUAGE:
      if (count) agent[0].name = api->t("pockon"), agent[0].role = api->t("pockon_role");
      break;
    default: break;
  }
}

PK_PLUGIN(init, on_event)
