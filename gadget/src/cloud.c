// The link to the Pockon service (pockon/cloud.h). The gadget's token lives in the key "dev_token" and never goes to a
// log. The service's address is the key "server"; without it, the port's default, which may be none. The key "panels" keeps the
// services where this gadget was linked, each with its own token, to go back to one without a new code.
//
// While the gadget has no owner it asks every minute, and every 5 seconds with the Painel screen open, so the pairing
// shows up at once. Once it has an owner, each request waits at the service for up to WAIT_S seconds: a request from
// the dashboard (find the gadget) is answered as soon as it is made.
//
// Notices and approvals (docs/api.md) come in the same answers: the service sends the open ones, the gadget says
// which it holds, so a waiting request answers as soon as one arrives or leaves. What the person does is reported
// in the next request, which goes at once. While an approval is open the gadget asks every 2 seconds instead of
// waiting at the service, so the tap reaches whoever asked within that.
//
// Updates (docs/updates.md): the service says when a newer firmware for this board is out and where it is (the
// project's release on GitHub). The gadget installs it only when asked, on its screen or from the dashboard: it
// downloads straight from the release, checks its SHA-256, writes it into the other slot and restarts. The new
// firmware is on trial until it reaches the service or runs a minute; if it restarts before, the gadget goes back
// to the one before and says so.
//
// Plugins (docs/plugins.md): the gadget tells the service which ones it has, whenever that changes, and the service answers
// a status with one to install or remove. It downloads the package from the service, checks its SHA-256 and says how it went.
#include "pockon/cloud.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>

#include "cJSON.h"
#include "pockon/plugins.h"
#include "pockon/port.h"
#include "pockon/rec.h"
#include "pockon/sha256.h"

#ifndef PK_SLOW_RAM
#define PK_SLOW_RAM
#endif
#define PAIRING_EVERY_MS 5000
#define RETRY_MS 60000
#define WAIT_S 20
#define RINGING_EVERY_MS 2000  // while ringing: short requests, so a stop on either side shows on the other at once
#define TRIAL_US (60 * 1000000LL)  // a new firmware that runs this long without restarting is kept

static const char *version_, *board_, *model_;
static void (*fill_)(pk_ui_status_t *st);
static PK_SLOW_RAM char base[96], token[64];
static PK_SLOW_RAM char own_base[96], next_base[96];  // the firmware's own address, or none; and one to change to, under the port's lock
static bool moving;                       // next_base waits, which may be none
// Where this gadget is linked, the last one first, under the port's lock. A token is only ever used with its own address.
static PK_SLOW_RAM struct { char url[sizeof base], token[sizeof token]; } panels[PK_PANELS_MAX];
static volatile bool panels_new;  // to write down, in the link's own task
// Until 0.3.19 this was the firmware's own address, and nobody's choice was written down.
#define FORMER_BASE "https://pockon.cubo.company"
static volatile bool pairing, attentive;  // a screen waits on the service: no long waits

static pk_cloud_t cloud;       // what the screen shows, under the port's lock
static int64_t code_until_us;  // when the code on screen stops working
static char found_id[40], found_how[12];  // a stop to report

// The update the service offers: where it is and what it must hash to.
static PK_SLOW_RAM char update_url[512], update_sha[65];
static volatile bool install;  // asked to install (screen or dashboard)
static bool on_trial;          // this firmware is new and not yet kept
static char report_failed[24];
static pk_note_t report_why;  // an update that failed, to tell the service once

// The notices and approvals held, in the big memory (pk_port_big), and what the person did with them, to tell.
static pk_msg_t *inbox;
static pk_question_t *asks;  // of the message at the same place, when it is a question
static int inbox_n;
#define DONE_MAX 8
static PK_SLOW_RAM struct {
  char id[40];
  int choice;      // -1: a notice seen
  bool question;   // answered with `picks` or `said`
  uint8_t picks;
  char said[PK_SAID_LEN];
} done_[DONE_MAX];
static int ndone;
// What a plugin's platform sent, one at a time: here until the screen's task gives it to the plugin, then told to the
// service, which sends the next one.
static enum { EVENT_NONE, EVENT_HERE, EVENT_TAKEN } event_step;
static struct { char id[40], plugin[24]; char *data; size_t len; } event;
// The works of the owner's brain that show here, the service's tag of that list, and the ones the person stopped, to tell.
static PK_SLOW_RAM pk_work_t works[PK_WORK_MAX];
static char works_tag[16];
static int stops[PK_WORK_MAX], nstops;
// The minutes to see, the service's tag of them, and what the person did with some, to tell.
static PK_SLOW_RAM pk_minutes_t minutes;
static char minutes_tag[16];
static struct { char id[sizeof minutes.id]; pk_minutes_do_t what; } minutes_did;

// Something the person did, to tell at once: a request that is only waiting for news is left, and the next one tells it.
static volatile bool waits;
static volatile unsigned hurries, hurries_told;
static void hurry(void) { hurries++, pk_port_cloud_wake(); }
bool pk_cloud_cut(void) { return waits && hurries != hurries_told; }

// "Meu dia": what the service sent, the tag of it, and what the person did there, to tell one by one. `n` is another each
// time, so one that is told twice is done once.
static PK_SLOW_RAM pk_plan_t plans[PK_PLAN_MAX];
static PK_SLOW_RAM pk_list_t lists[PK_LIST_MAX];
static PK_SLOW_RAM pk_memo_t memos[PK_MEMO_MAX];
static PK_SLOW_RAM pk_said_t said[PK_SAID_MAX];
static char day_tag[16];
#define DID_MAX 16
typedef struct { char n[20], msg[40]; pk_day_do_t what; int id; } day_did_t;
static PK_SLOW_RAM day_did_t day_did[DID_MAX];
static int ndid;
// What the brain asked for, one at a time: here until the screen's task did it, then told until the service heard it.
static enum { ORDER_NONE, ORDER_HERE, ORDER_DONE } order_step;
static PK_SLOW_RAM pk_order_t order;
static pk_order_done_t order_how;
// The service's answer: big with notices or an event in it, so in the big memory too.
#define REPLY_LEN 24576
static char *reply;

// The plugin to install or remove, one at a time, and how the last one went until the service knows.
static PK_SLOW_RAM struct { char id[64], plugin[24], sha[65]; bool remove, allowed; size_t size; } job;
static PK_SLOW_RAM struct { char id[64]; bool ok; pk_note_t why; } job_done;
static uint32_t plugins_told;  // the list the service has

static const char *host_of(const char *url) {
  return url + (strncmp(url, "https://", 8) ? (strncmp(url, "http://", 7) ? 0 : 7) : 8);
}

static void set(pk_cloud_state_t s, const pk_note_t *why) {
  pk_port_cloud_lock();
  cloud.state = s;
  cloud.why = why ? *why : (pk_note_t){0};
  if (s != PK_CLOUD_UNPAIRED) cloud.code[0] = 0;
  if (s != PK_CLOUD_PAIRED) cloud.find_id[0] = 0;
  pk_port_cloud_unlock();
}

static void keep_panels(void) {
  if (!panels_new) return;
  size_t room = sizeof panels + PK_PANELS_MAX * 2, n = 0;
  char *out = pk_port_big(room);
  if (!out) return;  // the next exchange tries again
  out[0] = 0;
  pk_port_cloud_lock();
  panels_new = false;
  for (int i = 0; i < PK_PANELS_MAX && panels[i].url[0]; i++) n += (size_t)snprintf(out + n, room - n, "%s\t%s\n", panels[i].url, panels[i].token);
  pk_port_cloud_unlock();
  pk_port_kv_set("panels", out);
  memset(out, 0, n), pk_port_big_free(out);
}

static void read_panels(void) {
  size_t room = sizeof panels + PK_PANELS_MAX * 2;
  char *in = pk_port_big(room);
  if (!in) return;
  if (!pk_port_kv_get("panels", in, room)) in[0] = 0;
  char *at = in;
  for (int i = 0; i < PK_PANELS_MAX && *at; i++) {
    char *tab = strchr(at, '\t'), *end = strchr(at, '\n');
    if (!tab || !end || tab > end || (size_t)(tab - at) >= sizeof panels[i].url || (size_t)(end - tab) > sizeof panels[i].token) break;
    *tab = *end = 0;
    snprintf(panels[i].url, sizeof panels[i].url, "%s", at), snprintf(panels[i].token, sizeof panels[i].token, "%s", tab + 1);
    at = end + 1;
  }
  memset(in, 0, room), pk_port_big_free(in);
}

// Under the lock.
static int panel_at(const char *url) {
  for (int i = 0; i < PK_PANELS_MAX && panels[i].url[0]; i++) if (!strcmp(panels[i].url, url)) return i;
  return -1;
}

static void drop_panel(const char *url) {
  int i = panel_at(url);
  if (i < 0) return;
  memmove(&panels[i], &panels[i + 1], (size_t)(PK_PANELS_MAX - 1 - i) * sizeof panels[0]);
  memset(&panels[PK_PANELS_MAX - 1], 0, sizeof panels[0]), panels_new = true;
}

// The service said whether this gadget is somebody's there: then it is one to come back to, or no longer. The oldest leaves a full list.
static void know_panel(bool on) {
  pk_port_cloud_lock();
  if (!on) {
    drop_panel(base);
  } else if (panel_at(base) != 0 || strcmp(panels[0].token, token)) {
    drop_panel(base);
    memmove(&panels[1], &panels[0], (PK_PANELS_MAX - 1) * sizeof panels[0]);
    memcpy(panels[0].url, base, sizeof base), memcpy(panels[0].token, token, sizeof token), panels_new = true;
  }
  pk_port_cloud_unlock();
  keep_panels();
}

// Written only when it changes: every answer comes through here.
static void set_linked(bool on) {
  know_panel(on);
  if (cloud.linked == on) return;
  pk_port_cloud_lock();
  cloud.linked = on;
  pk_port_cloud_unlock();
  pk_port_kv_set("linked", on ? "1" : "");
}

static void save_token(const char *t) {
  set_linked(false);  // the service says it again
  pk_port_cloud_lock();  // a talk reads it too (pk_cloud_link)
  snprintf(token, sizeof token, "%s", t);
  pk_port_cloud_unlock();
  pk_port_kv_set("dev_token", t);
}

static int post(const char *path, const char *body, int timeout_ms, char *out, size_t out_len,
                pk_note_t *why) {
  char url[160];
  snprintf(url, sizeof url, "%s%s", base, path);
  return pk_port_http_post(url, token, body, timeout_ms, out, out_len, why);
}

static const char *str(cJSON *o, const char *k) {
  const char *v = cJSON_GetStringValue(cJSON_GetObjectItem(o, k));
  return v ? v : "";
}

static bool do_register(pk_note_t *why) {
  char body[256], out[256];
  snprintf(body, sizeof body, "{\"board\":\"%s\",\"model\":\"%s\",\"version\":\"%s\",\"language\":\"%s\"}",
           board_, model_, version_, pk_language_codes[pk_language()]);
  int st = post("/api/device/register", body, 15000, out, sizeof out, why);
  if (st != 201) {
    if (st > 0) pk_note(why, TX_CLOUD_REFUSED, PK_NUM(st));
    return false;
  }
  cJSON *j = cJSON_Parse(out);
  const char *t = str(j, "token");
  bool ok = t[0] && strlen(t) < sizeof token;
  if (ok) save_token(t), printf("UI cloud: registered as %s\n", str(j, "id"));
  else pk_note_plain(why, TX_CLOUD_STRANGE);
  memset(out, 0, sizeof out);
  cJSON_Delete(j);
  return ok;
}

static void copy_(char *dst, size_t n, cJSON *o, const char *k) { snprintf(dst, n, "%s", str(o, k)); }

// The open notices and approvals the service sent, under the lock. One the person already handled (its report still
// on the way) is left out.
// False when there would be no way to answer it.
static bool take_question(cJSON *m, cJSON *q, pk_msg_t *x, pk_question_t *to) {
  memset(to, 0, sizeof *to);
  copy_(to->part, sizeof to->part, q, "part");
  to->many = cJSON_IsTrue(cJSON_GetObjectItem(q, "many")), to->say = cJSON_IsTrue(cJSON_GetObjectItem(q, "say"));
  cJSON *o, *notes = cJSON_GetObjectItem(q, "notes");
  cJSON_ArrayForEach(o, cJSON_GetObjectItem(m, "options")) {
    if (to->n == PK_PICK_MAX || !cJSON_IsString(o)) break;
    cJSON *note = cJSON_GetArrayItem(notes, to->n);
    snprintf(to->note[to->n], sizeof to->note[0], "%s", cJSON_IsString(note) ? note->valuestring : "");
    snprintf(to->label[to->n++], sizeof to->label[0], "%s", o->valuestring);
  }
  x->question = true, x->follows = atoi(to->part) > 1;
  return to->n || to->say;
}

static void take_messages(cJSON *list) {
  if (!inbox || !asks) return;
  inbox_n = 0;
  cJSON *m;
  cJSON_ArrayForEach(m, list) {
    if (inbox_n == PK_MSG_MAX) break;
    const char *id = str(m, "id");
    bool handled = false;
    for (int i = 0; i < ndone; i++) handled |= !strcmp(done_[i].id, id);
    if (!id[0] || strlen(id) >= sizeof inbox->id || handled) continue;
    pk_msg_t *x = &inbox[inbox_n];
    memset(x, 0, sizeof *x);
    copy_(x->id, sizeof x->id, m, "id");
    copy_(x->from, sizeof x->from, m, "from");
    copy_(x->title, sizeof x->title, m, "title");
    copy_(x->text, sizeof x->text, m, "text");
    x->ask = !strcmp(str(m, "kind"), "ask");
    x->urgent = cJSON_IsTrue(cJSON_GetObjectItem(m, "urgent"));
    x->quiet = !x->ask && cJSON_IsTrue(cJSON_GetObjectItem(m, "quiet"));
    x->minutes = !x->ask && cJSON_IsTrue(cJSON_GetObjectItem(m, "minutes"));
    copy_(x->web, sizeof x->web, m, "web"), x->watch = x->web[0] && cJSON_IsTrue(cJSON_GetObjectItem(m, "watch"));
    x->whole = !x->ask && cJSON_IsTrue(cJSON_GetObjectItem(m, "whole"));
    cJSON *question = cJSON_GetObjectItem(m, "question");
    if (x->ask && cJSON_IsObject(question)) {
      inbox_n += take_question(m, question, x, &asks[inbox_n]);
      continue;
    }
    const char *look = str(m, "look");
    // A file may wait for a day in the list: it is no approval, which stays on the screen, with it lit, until the answer.
    uint8_t file = !strcmp(look, "file") ? PK_LOOK_FILE : !strcmp(look, "failed") ? PK_LOOK_FAILED : !strcmp(look, "sent") ? PK_LOOK_SENT : 0;
    cJSON *o;
    cJSON_ArrayForEach(o, cJSON_GetObjectItem(m, "options")) {
      if (x->noptions == (file ? PK_OPTION_MAX : 2) || !cJSON_IsString(o)) break;
      snprintf(x->options[x->noptions++], sizeof x->options[0], "%s", o->valuestring);
    }
    if (file && (file == PK_LOOK_SENT || x->noptions >= 2)) x->look = file, x->ask = false, x->sheet = cJSON_IsTrue(cJSON_GetObjectItem(m, "sheet"));
    if (x->ask) x->look = !strcmp(look, "command") ? PK_LOOK_COMMAND : !strcmp(look, "danger") ? PK_LOOK_DANGER : !strcmp(look, "blocked") ? PK_LOOK_BLOCKED : PK_LOOK_NONE;
    if (x->look) copy_(x->code, sizeof x->code, m, "code"), copy_(x->note, sizeof x->note, m, "note");
    if (x->ask && !x->noptions) continue;  // an approval with nothing to pick
    inbox_n++;
  }
  cloud.messages = inbox_n;
  cloud.messages_rev++;
}

static void take_event(cJSON *e) {
  const char *data = str(e, "data");
  size_t len = strlen(data);
  if (event_step == EVENT_HERE || !str(e, "id")[0] || !event.data || len > PK_EVENT_MAX) return;
  copy_(event.id, sizeof event.id, e, "id"), copy_(event.plugin, sizeof event.plugin, e, "plugin");
  memcpy(event.data, data, len + 1), event.len = len, event_step = EVENT_HERE;
}

static int num(cJSON *o, const char *k) {
  cJSON *v = cJSON_GetObjectItem(o, k);
  return cJSON_IsNumber(v) ? v->valueint : 0;
}

static void take_works(cJSON *w) {
  if (!cJSON_IsObject(w) || !strcmp(str(w, "tag"), works_tag)) return;
  copy_(works_tag, sizeof works_tag, w, "tag");
  cloud.works = 0, cloud.works_rev++;
  cJSON *x;
  cJSON_ArrayForEach(x, cJSON_GetObjectItem(w, "list")) {
    if (cloud.works == PK_WORK_MAX) break;
    pk_work_t *to = &works[cloud.works++];
    to->id = num(x, "id");
    copy_(to->title, sizeof to->title, x, "title"), copy_(to->doing, sizeof to->doing, x, "doing");
    cJSON *steps = cJSON_GetObjectItem(x, "steps");
    for (int i = 0; i < 2; i++) {
      cJSON *s = cJSON_GetArrayItem(steps, i);
      snprintf(to->steps[i], sizeof to->steps[i], "%s", cJSON_IsString(s) ? s->valuestring : "");
    }
  }
}

static void no_works(void) { cloud.works = 0, cloud.works_rev++, works_tag[0] = 0, nstops = 0; }

static void take_minutes(cJSON *m) {
  if (!cJSON_IsObject(m) || !strcmp(str(m, "tag"), minutes_tag)) return;
  copy_(minutes_tag, sizeof minutes_tag, m, "tag");
  minutes = (pk_minutes_t){0}, cloud.minutes_rev++;
  copy_(minutes.id, sizeof minutes.id, m, "id"), copy_(minutes.title, sizeof minutes.title, m, "title"), copy_(minutes.text, sizeof minutes.text, m, "text");
  minutes.ok = cJSON_IsTrue(cJSON_GetObjectItem(m, "ok")), minutes.ask = cJSON_IsTrue(cJSON_GetObjectItem(m, "ask"));
  cJSON *at = cJSON_GetObjectItem(m, "at");
  minutes.at = cJSON_IsNumber(at) ? (uint32_t)at->valuedouble : 0, minutes.seconds = num(m, "seconds");
  cloud.minutes = minutes.id[0] != 0;
}
static void no_minutes(void) { cloud.minutes = false, cloud.minutes_rev++, minutes_tag[0] = minutes_did.id[0] = 0; }

static void no_day(void) {
  memset(cloud.day_n, 0, sizeof cloud.day_n), memset(cloud.day_all, 0, sizeof cloud.day_all), memset(cloud.day_line, 0, sizeof cloud.day_line);
  cloud.said = 0, cloud.day = cloud.days = false, cloud.day_rev++, day_tag[0] = 0, ndid = 0;
}

// The next part of a line, which ends at a tab or with the line; what is after it is left in `at`.
static char *part_of(char **at) {
  char *s = *at, *end = strchr(s, '\t');
  if (end) *end = 0, *at = end + 1;
  else *at = s + strlen(s);
  return s;
}
#define PUT(to, s) snprintf(to, sizeof(to), "%s", s)

// Under the lock: what service/server/src/brain/day.ts wrote (`wire`), read where it is. One cut on the way has no dot at
// the end, and is not taken.
static void take_day(char *s) {
  size_t len = strlen(s);
  if (len < 2 || strcmp(s + len - 2, "\n.")) return;
  int *n = cloud.day_n, part = 0;
  memset(cloud.day_n, 0, sizeof cloud.day_n), cloud.said = 0;
  for (char *line = s, *next; line; line = next) {
    if ((next = strchr(line, '\n'))) *next++ = 0;
    char *at = line;
    const char *kind = part_of(&at), *first = part_of(&at);
    int id = atoi(first);
    if (*kind == 'T') PUT(day_tag, first);
    else if (*kind == 'S' && part < PK_DAY_PARTS) cloud.day_all[part] = id, PUT(cloud.day_line[part], part_of(&at)), part++;
    else if (*kind == 'A' && n[PK_DAY_AGENDA] < PK_PLAN_MAX) {
      pk_plan_t *p = &plans[n[PK_DAY_AGENDA]++];
      const char *f = part_of(&at);
      *p = (pk_plan_t){.id = id, .act = strchr(f, 'a'), .paused = strchr(f, 'p'), .news = strchr(f, 'n'), .today = strchr(f, 't')};
      PUT(p->name, part_of(&at)), PUT(p->when, part_of(&at));
    } else if (*kind == 'L') {
      if (n[PK_DAY_LISTS] == PK_LIST_MAX) break;  // its items would go to the one before
      pk_list_t *l = &lists[n[PK_DAY_LISTS]++];
      l->id = id, l->n = 0, PUT(l->name, part_of(&at));
    } else if (*kind == 'I' && n[PK_DAY_LISTS] && lists[n[PK_DAY_LISTS] - 1].n < PK_ITEM_MAX) {
      pk_list_t *l = &lists[n[PK_DAY_LISTS] - 1];
      pk_item_t *i = &l->items[l->n++];
      i->id = id, i->done = *part_of(&at) == 'x', PUT(i->text, part_of(&at));
    } else if (*kind == 'N' && n[PK_DAY_NOTES] < PK_MEMO_MAX) {
      pk_memo_t *m = &memos[n[PK_DAY_NOTES]++];
      m->id = id, PUT(m->when, part_of(&at)), PUT(m->text, part_of(&at));
    } else if (*kind == 'C' && cloud.said < PK_SAID_MAX) {
      pk_said_t *p = &said[cloud.said++];
      p->id = id, PUT(p->when, part_of(&at)), PUT(p->asked, part_of(&at)), PUT(p->answer, part_of(&at));
    }
  }
  cloud.day = true, cloud.day_rev++;
}

static void fetch_day(void) {
  pk_note_t why = {0};
  if (post("/api/device/day", "{\"said\":true}", 15000, reply, REPLY_LEN, &why) != 200) return;  // the next status asks for it again
  pk_port_cloud_lock();
  if (!ndid && cloud.state == PK_CLOUD_PAIRED) take_day(reply);  // else it is from before what the person has just done
  pk_port_cloud_unlock();
}

#define DAY_GET(name, type, list_, count)                 \
  bool name(int i, type *out) {                           \
    pk_port_cloud_lock();                                 \
    bool some = i >= 0 && i < (count);                    \
    if (some) *out = list_[i];                            \
    pk_port_cloud_unlock();                               \
    return some;                                          \
  }
DAY_GET(pk_cloud_plan, pk_plan_t, plans, cloud.day_n[PK_DAY_AGENDA])
DAY_GET(pk_cloud_list, pk_list_t, lists, cloud.day_n[PK_DAY_LISTS])
DAY_GET(pk_cloud_memo, pk_memo_t, memos, cloud.day_n[PK_DAY_NOTES])
DAY_GET(pk_cloud_said, pk_said_t, said, cloud.said)

// It shows now; the service hears of it at once, and sends what came of it.
bool pk_cloud_day_do(pk_day_do_t what, int id, const char *msg) {
  static unsigned count;
  pk_port_cloud_lock();
  bool room = ndid < DID_MAX;
  if (room) {
    day_did_t *d = &day_did[ndid++];
    *d = (day_did_t){.what = what, .id = id};
    snprintf(d->n, sizeof d->n, "%llx-%x", (unsigned long long)pk_port_now_us() & 0xffffffffffull, count++ & 0xffff);
    if (msg) PUT(d->msg, msg);
    int *n = cloud.day_n;
    for (int i = 0; i < n[PK_DAY_AGENDA] && what <= PK_DAY_CANCEL; i++)
      if (plans[i].id == id) {
        if (what == PK_DAY_PAUSE || what == PK_DAY_RESUME) plans[i].paused = what == PK_DAY_PAUSE;
        if (what == PK_DAY_CANCEL) memmove(plans + i, plans + i + 1, (size_t)(--n[PK_DAY_AGENDA] - i) * sizeof *plans), cloud.day_all[PK_DAY_AGENDA]--;
      }
    for (int l = 0; l < n[PK_DAY_LISTS] && (what == PK_DAY_TICK || what == PK_DAY_UNTICK); l++)
      for (int i = 0; i < lists[l].n; i++)
        if (lists[l].items[i].id == id) lists[l].items[i].done = what == PK_DAY_TICK;
    for (int i = 0; i < n[PK_DAY_NOTES] && what == PK_DAY_ERASE; i++)
      if (memos[i].id == id) memmove(memos + i, memos + i + 1, (size_t)(--n[PK_DAY_NOTES] - i) * sizeof *memos), cloud.day_all[PK_DAY_NOTES]--;
    for (int i = 0; i < cloud.said && what == PK_DAY_FORGET; i++)
      if (said[i].id == id) memmove(said + i, said + i + 1, (size_t)(--cloud.said - i) * sizeof *said);
    strcpy(day_tag, "-");  // nothing has this tag: what comes is taken, also when the service could not do it
    cloud.day_rev++;
  }
  pk_port_cloud_unlock();
  if (room) hurry();
  return room;
}

bool pk_cloud_minutes(pk_minutes_t *out) {
  pk_port_cloud_lock();
  bool some = cloud.minutes;
  if (some) *out = minutes;
  pk_port_cloud_unlock();
  return some;
}

// They leave the gadget now; the service hears of it at once.
void pk_cloud_minutes_done(const char *id, pk_minutes_do_t what) {
  pk_port_cloud_lock();
  snprintf(minutes_did.id, sizeof minutes_did.id, "%s", id), minutes_did.what = what;
  if (!strcmp(id, minutes.id)) cloud.minutes = false, cloud.minutes_rev++;
  strcpy(minutes_tag, "-");  // nothing has this tag: the next answer says what there is
  pk_port_cloud_unlock();
  hurry();
}

static int which(const char *s, const char *const *names, int n) {
  for (int i = 0; i < n; i++)
    if (!strcmp(s, names[i])) return i;
  return -1;
}

static void take_order(cJSON *o) {
  static const char *const DO[] = {"", "volume", "brightness", "timer", "stopwatch", "pomodoro", "open"};
  static const char *const ACT[] = {"look", "start", "pause", "resume", "stop"};
  const char *id = str(o, "id");
  if (!id[0] || strlen(id) >= sizeof order.id || order_step == ORDER_HERE) return;
  if (!strcmp(id, order.id)) {  // done, and the service did not hear it: never twice
    order_step = ORDER_DONE;
    return;
  }
  order = (pk_order_t){0};
  copy_(order.id, sizeof order.id, o, "id"), copy_(order.app, sizeof order.app, o, "app");
  int what = which(str(o, "do"), DO, 7), act = which(str(o, "act"), ACT, 5);
  order.by = cJSON_IsNumber(cJSON_GetObjectItem(o, "by"));
  order.value = num(o, order.by ? "by" : what == PK_DO_TIMER ? "seconds" : "to");
  order.what = what > 0 ? what : PK_DO_UNKNOWN, order.act = act > 0 ? act : PK_ACT_LOOK;
  order_step = ORDER_HERE;
}

bool pk_cloud_work(int i, pk_work_t *out) {
  pk_port_cloud_lock();
  bool some = i >= 0 && i < cloud.works;
  if (some) *out = works[i];
  pk_port_cloud_unlock();
  return some;
}

// It leaves the screen now; the service hears of it at once.
void pk_cloud_work_stop(int id) {
  pk_port_cloud_lock();
  for (int i = 0; i < cloud.works; i++)
    if (works[i].id == id) {
      memmove(works + i, works + i + 1, (size_t)(cloud.works - i - 1) * sizeof *works);
      cloud.works--, cloud.works_rev++;
      break;
    }
  if (nstops < PK_WORK_MAX) stops[nstops++] = id;
  strcpy(works_tag, "-");  // no list has this tag: the next answer brings it whole
  pk_port_cloud_unlock();
  hurry();
}

bool pk_cloud_order(pk_order_t *out) {
  pk_port_cloud_lock();
  bool some = order_step == ORDER_HERE;
  if (some) *out = order;
  pk_port_cloud_unlock();
  return some;
}

void pk_cloud_order_done(const pk_order_done_t *how) {
  pk_port_cloud_lock();
  if (order_step == ORDER_HERE) order_how = *how, order_step = ORDER_DONE;
  pk_port_cloud_unlock();
  pk_port_cloud_wake();
}

bool pk_cloud_event(pk_platform_event_t *out) {
  pk_port_cloud_lock();
  bool some = event_step == EVENT_HERE;
  if (some) *out = (pk_platform_event_t){.plugin = event.plugin, .data = event.data, .len = event.len};
  pk_port_cloud_unlock();
  return some;
}

void pk_cloud_event_done(void) {
  pk_port_cloud_lock();
  if (event_step == EVENT_HERE) event_step = EVENT_TAKEN;
  pk_port_cloud_unlock();
  pk_port_cloud_wake();
}

// How long to wait after an exchange that failed. The service is away for seconds while it is updated: soon at first, then
// once a minute, which the battery bears.
static int misses;  // in a row
static uint32_t retry_in(void) {
  static const uint8_t soon[] = {2, 5, 15, 30};
  return misses < (int)sizeof soon ? soon[misses++] * 1000u : RETRY_MS;
}

// An exchange that failed. Nobody answered, twice: is it the service that is away, or has the network no internet?
static uint32_t failed_with(const pk_note_t *why, int code) {
  uint32_t next = retry_in();
  bool none = code <= 0 && misses > 1 && pk_port_online() && !pk_port_internet();
  set(PK_CLOUD_FAILED, why);
  pk_port_cloud_lock();
  cloud.no_internet = none;
  pk_port_cloud_unlock();
  return next;
}

// Sends the status and reads what the service wants; returns how long to wait for the next exchange.
static uint32_t send_status(void) {
  if (!reply || !inbox) {
    set(PK_CLOUD_FAILED, &(pk_note_t){.id = TX_CLOUD_NO_MEMORY_START});
    return RETRY_MS;
  }
  static pk_ui_status_t st;  // big: kept off the task's stack
  fill_(&st);
  int rssi = pk_port_wifi_rssi();
  pk_port_cloud_lock();
  bool want = pairing;
  bool paired = cloud.state == PK_CLOUD_PAIRED;
  bool need_code = want && !paired && (!cloud.code[0] || code_until_us - pk_port_now_us() < 60 * 1000000LL);
  char ringing[40];
  snprintf(ringing, sizeof ringing, "%s", cloud.find_id);
  char found[40], how[12];
  snprintf(found, sizeof found, "%s", found_id);
  snprintf(how, sizeof how, "%s", found_how);
  char updating[24] = "", failed[24], failed_why[160];
  bool recording = pk_rec_on();  // an update restarts the gadget: it waits for the end
  if (install && !recording && cloud.update == PK_UPDATE_AVAILABLE) snprintf(updating, sizeof updating, "%s", cloud.update_version);
  snprintf(failed, sizeof failed, "%s", report_failed);
  pk_note_words(&report_why, failed_why, sizeof failed_why);
  bool talks = cloud.talks, hears = cloud.hears;
  // Taken: the service forgets it. While one is still here no other is asked for.
  char taken[sizeof event.id] = "";
  bool wants_event = event_step != EVENT_HERE;
  if (event_step == EVENT_TAKEN) memcpy(taken, event.id, sizeof taken);
  char tag[sizeof works_tag], order_id[sizeof order.id] = "";
  memcpy(tag, works_tag, sizeof tag);
  int stopped = nstops ? stops[0] : 0;
  char m_tag[sizeof minutes_tag], m_id[sizeof minutes_did.id];
  pk_minutes_do_t m_what = minutes_did.what;
  memcpy(m_tag, minutes_tag, sizeof m_tag), memcpy(m_id, minutes_did.id, sizeof m_id);
  char d_tag[sizeof day_tag];
  hurries_told = hurries;
  static PK_SLOW_RAM day_did_t did;
  did = ndid ? day_did[0] : (day_did_t){0};
  memcpy(d_tag, day_tag, sizeof d_tag);
  pk_order_done_t how_it_went = order_how;
  if (order_step == ORDER_DONE) memcpy(order_id, order.id, sizeof order_id);
  // What the person did, and what the gadget still holds.
  int told_n = ndone;
  bool asking = false;
  cJSON *have = cJSON_CreateArray(), *seen = cJSON_CreateArray(), *answers = cJSON_CreateArray();
  for (int i = 0; i < inbox_n; i++) cJSON_AddItemToArray(have, cJSON_CreateString(inbox[i].id)), asking |= inbox[i].ask;
  for (int i = 0; i < told_n; i++) {
    if (done_[i].choice < 0) {
      cJSON_AddItemToArray(seen, cJSON_CreateString(done_[i].id));
    } else {
      cJSON *a = cJSON_CreateObject();
      cJSON_AddStringToObject(a, "id", done_[i].id);
      if (!done_[i].question) cJSON_AddNumberToObject(a, "choice", done_[i].choice);
      else {
        cJSON *picks = cJSON_AddArrayToObject(a, "picks");
        for (int k = 0; k < PK_PICK_MAX; k++)
          if (done_[i].picks >> k & 1) cJSON_AddItemToArray(picks, cJSON_CreateNumber(k));
        if (done_[i].said[0]) cJSON_AddStringToObject(a, "said", done_[i].said);
      }
      cJSON_AddItemToArray(answers, a);
    }
  }
  pk_port_cloud_unlock();

  cJSON *b = cJSON_CreateObject();
  cJSON_AddStringToObject(b, "version", version_);
  cJSON_AddStringToObject(b, "model", model_);
  cJSON_AddStringToObject(b, "language", pk_language_codes[pk_language()]);
  if (updating[0]) cJSON_AddStringToObject(b, "updating", updating);
  if (failed[0]) {
    cJSON *f = cJSON_AddObjectToObject(b, "updateFailed");
    cJSON_AddStringToObject(f, "version", failed);
    cJSON_AddStringToObject(f, "why", failed_why);
  }
  if (st.battery >= 0) cJSON_AddNumberToObject(b, "battery", st.battery);
  cJSON_AddBoolToObject(b, "charging", st.charging);
  cJSON_AddStringToObject(b, "ssid", st.ssid);
  if (rssi) cJSON_AddNumberToObject(b, "rssi", rssi);
  cJSON_AddStringToObject(b, "ip", st.ip);
  cJSON_AddBoolToObject(b, "wantCode", need_code);
  if (ringing[0]) cJSON_AddStringToObject(b, "ringing", ringing);
  cJSON_AddBoolToObject(b, "talks", talks), cJSON_AddBoolToObject(b, "hears", hears), cJSON_AddTrueToObject(b, "picks");
  if (wants_event) cJSON_AddStringToObject(b, "event", taken);
  cJSON_AddStringToObject(b, "works", tag);
  if (stopped) cJSON_AddNumberToObject(b, "stop", stopped);
  static const char *const DID[] = {"seen", "again", "keep", "drop"};
  cJSON *rec = cJSON_AddObjectToObject(b, "rec");
  cJSON_AddStringToObject(rec, "tag", m_tag);
  if (m_id[0]) cJSON_AddStringToObject(rec, "id", m_id), cJSON_AddStringToObject(rec, "do", DID[m_what]);
  cJSON *day = cJSON_AddObjectToObject(b, "day");
  cJSON_AddStringToObject(day, "tag", d_tag), cJSON_AddTrueToObject(day, "said");
  if (did.n[0]) {
    static const char *const DO[] = {"pause", "resume", "run", "cancel", "tick", "untick", "erase", "watch", "forget"};
    cJSON *x = cJSON_AddObjectToObject(day, "did");
    cJSON_AddStringToObject(x, "n", did.n), cJSON_AddStringToObject(x, "do", DO[did.what]);
    if (did.msg[0]) cJSON_AddStringToObject(x, "id", did.msg);
    else cJSON_AddNumberToObject(x, "id", did.id);
  }
  if (order_id[0]) {
    static const char *const CLOCK[] = {"", "idle", "running", "paused"};
    cJSON *o = cJSON_AddObjectToObject(b, "order");
    cJSON_AddStringToObject(o, "id", order_id);
    cJSON_AddBoolToObject(o, "ok", how_it_went.ok);
    cJSON_AddNumberToObject(o, "now", how_it_went.now);
    if (how_it_went.clock) cJSON_AddStringToObject(o, "state", CLOCK[how_it_went.clock]);
  }
  cJSON_AddItemToObject(b, "have", have);
  cJSON_AddItemToObject(b, "seen", seen);
  cJSON_AddItemToObject(b, "answers", answers);
  if (found[0]) {
    cJSON *f = cJSON_AddObjectToObject(b, "found");
    cJSON_AddStringToObject(f, "id", found);
    cJSON_AddStringToObject(f, "how", how);
  }
  // With an owner, the request waits at the service for news. Not while ringing: then the gadget asks often, so a
  // touch here or a Stop in the dashboard reaches the other side within RINGING_EVERY_MS.
  // Atualização just opened: one answer at once, then it waits like any other screen, so an approval is not late there.
  static bool looked;
  bool look = attentive && !looked;
  looked = attentive;
  bool wait = paired && !look && !found[0] && !ringing[0] && !updating[0] && !failed[0] && !asking && !told_n && wants_event &&
              !stopped && !order_id[0] && !m_id[0] && !did.n[0];
  // While an update waits to be installed or a work goes on, shorter waits: a tap on "Atualizar" or "Parar" reaches the
  // other side within seconds.
  int wait_s = cloud.works || cloud.update == PK_UPDATE_AVAILABLE || cloud.update == PK_UPDATE_FAILED ? 5 : WAIT_S;
  if (wait) cJSON_AddNumberToObject(b, "wait", wait_s);
  char *body = cJSON_PrintUnformatted(b);
  cJSON_Delete(b);
  char *out = reply;
  pk_note_t why = {0};
  int64_t sent = pk_port_now_us();
  static int quick;  // waited requests answered at once, in a row (see the end)
  waits = wait;
  int code = body ? post("/api/device/status", body, (wait ? wait_s + 15 : 15) * 1000, out, REPLY_LEN, &why) : -1;
  waits = false;
  cJSON_free(body);
  if (code == PK_HTTP_CUT) return quick = 0, 1;  // it was waiting: this service does wait
  if (code == 401) {  // the service no longer knows this gadget: register again
    save_token("");
    set(PK_CLOUD_CONNECTING, NULL);
    return 1000;
  }
  if (code != 200) {
    if (code > 0) pk_note(&why, TX_CLOUD_ERROR, PK_NUM(code));
    else if (!why.id) pk_note_plain(&why, TX_CLOUD_NO_MEMORY);
    return failed_with(&why, code);
  }
  misses = 0, cloud.no_internet = false;
  cJSON *j = cJSON_Parse(out);
  cJSON *every = cJSON_GetObjectItem(j, "statusEvery");
  uint32_t next = cJSON_IsNumber(every) ? (uint32_t)every->valueint * 1000 : 60000;
  pk_port_cloud_lock();
  if (found[0] && !strcmp(found, found_id)) found_id[0] = 0;  // reported
  // Told: those leave the list; any done while the request was out stay for the next one.
  memmove(done_, done_ + told_n, (size_t)(ndone - told_n) * sizeof done_[0]);
  ndone -= told_n;
  take_messages(cJSON_GetObjectItem(j, "messages"));
  if (wants_event && event_step == EVENT_TAKEN) event_step = EVENT_NONE;
  take_event(cJSON_GetObjectItem(j, "event"));
  bool event_here = event_step == EVENT_HERE;
  if (order_id[0] && order_step == ORDER_DONE && !strcmp(order_id, order.id)) order_step = ORDER_NONE;
  if (stopped && nstops) memmove(stops, stops + 1, (size_t)--nstops * sizeof *stops);
  // Stopped while the request was out: this list still has it.
  if (!nstops) take_works(cJSON_GetObjectItem(j, "works"));
  if (m_id[0] && !strcmp(m_id, minutes_did.id) && m_what == minutes_did.what) minutes_did.id[0] = 0;
  if (!minutes_did.id[0]) take_minutes(cJSON_GetObjectItem(j, "rec"));
  take_order(cJSON_GetObjectItem(j, "order"));
  if (did.n[0] && ndid && !strcmp(did.n, day_did[0].n)) memmove(day_did, day_did + 1, (size_t)--ndid * sizeof *day_did);
  const char *new_day = str(j, "day");
  bool day_news = !ndid && new_day[0] && strcmp(new_day, day_tag);
  cloud.days = new_day[0] != 0;
  bool order_here = order_step == ORDER_HERE, tell_now = order_step == ORDER_DONE || nstops || minutes_did.id[0] || ndid;
  bool told = failed[0] && !strcmp(failed, report_failed);
  if (told) report_failed[0] = 0;
  // An update for this board: offered until installed. The dashboard's "install" starts it here.
  cJSON *up = cJSON_GetObjectItem(j, "update");
  const char *uv = str(up, "version"), *uu = str(up, "url"), *us = str(up, "sha256");
  cJSON *usize = cJSON_GetObjectItem(up, "size");
  bool busy = cloud.update == PK_UPDATE_DOWNLOADING || cloud.update == PK_UPDATE_RESTARTING;
  if (!busy) {
    if (uv[0] && uu[0] && strlen(us) == 64 && strlen(uu) < sizeof update_url && cJSON_IsNumber(usize)) {
      bool same = !strcmp(uv, cloud.update_version);
      if (!same || cloud.update == PK_UPDATE_NONE) cloud.update = PK_UPDATE_AVAILABLE, cloud.update_why.id = 0;
      snprintf(cloud.update_version, sizeof cloud.update_version, "%s", uv);
      snprintf(update_url, sizeof update_url, "%s", uu);
      snprintf(update_sha, sizeof update_sha, "%s", us);
      cloud.update_size = usize->valueint;
      if (cJSON_IsTrue(cJSON_GetObjectItem(j, "install")) && cloud.update == PK_UPDATE_AVAILABLE) install = true;
    } else {
      cloud.update = PK_UPDATE_NONE, cloud.update_version[0] = 0;
    }
  }
  cJSON *pl = cJSON_GetObjectItem(j, "plugin"), *psize = cJSON_GetObjectItem(pl, "size");
  const char *what = str(pl, "do");
  memset(&job, 0, sizeof job);
  job.remove = !strcmp(what, "remove");
  if (job.remove || (!strcmp(what, "install") && cJSON_IsNumber(psize) && psize->valueint > 0)) {
    copy_(job.id, sizeof job.id, pl, "id"), copy_(job.plugin, sizeof job.plugin, pl, "plugin");
    copy_(job.sha, sizeof job.sha, pl, "sha256"), job.allowed = cJSON_IsTrue(cJSON_GetObjectItem(pl, "allowed"));
    job.size = job.remove ? 0 : (size_t)psize->valueint;
    if (job.id[0]) copy_(cloud.job_name, sizeof cloud.job_name, pl, "name");
  }
  cloud.why.id = 0;
  if (cJSON_IsTrue(cJSON_GetObjectItem(j, "paired"))) {
    cloud.state = PK_CLOUD_PAIRED, cloud.code[0] = 0;
    snprintf(cloud.owner, sizeof cloud.owner, "%s", str(j, "owner"));
    snprintf(cloud.name, sizeof cloud.name, "%s", str(j, "name"));
    cJSON *find = cJSON_GetObjectItem(j, "find");
    snprintf(cloud.find_id, sizeof cloud.find_id, "%s", str(find, "id"));
    snprintf(cloud.find_by, sizeof cloud.find_by, "%s", str(find, "by"));
    cloud.talks = cJSON_IsTrue(cJSON_GetObjectItem(j, "voice")), cloud.hears = cJSON_IsTrue(cJSON_GetObjectItem(j, "hears"));
    cloud.records = cJSON_IsObject(cJSON_GetObjectItem(j, "rec"));
  } else {
    cloud.state = PK_CLOUD_UNPAIRED, cloud.owner[0] = cloud.name[0] = cloud.find_id[0] = 0;
    inbox_n = 0, cloud.messages = 0, cloud.messages_rev++;
    no_works(), no_minutes(), no_day(), order_step = ORDER_NONE;
    const char *c = str(j, "code");
    cJSON *left = cJSON_GetObjectItem(j, "codeExpiresIn");
    if (strlen(c) == 6 && cJSON_IsNumber(left)) {
      memcpy(cloud.code, c, 7);
      code_until_us = pk_port_now_us() + (int64_t)left->valueint * 1000000;
    }
    if (!want) cloud.code[0] = 0;
  }
  bool now_paired = cloud.state == PK_CLOUD_PAIRED, now_ringing = cloud.find_id[0] != 0;
  bool now_asking = false;
  for (int i = 0; i < inbox_n; i++) now_asking |= inbox[i].ask;
  bool now_install = install && !pk_rec_on();
  bool told_rollback = told && !strcmp(failed, cloud.rolled_back);
  pk_port_cloud_unlock();
  set_linked(now_paired);
  if (!now_paired) pk_rec_forget();  // whoever recorded it is not the owner any more
  cJSON_Delete(j);
  if (now_paired && day_news && !now_ringing) fetch_day();
  // The next request waits at the service. A service that keeps answering at once without waiting (an older
  // one) gets a pause, so the gadget never asks in a tight loop. One quick answer is only news that came right after the
  // request: pausing there would hold the next approval for 5 s.
  if (wait) quick = !event_here && !order_here && pk_port_now_us() - sent < 1000000 ? quick + 1 : 0;
  if (told_rollback) pk_port_kv_set("ota_told", failed);  // the service knows: never told again
  if (on_trial) pk_port_ota_confirm(), on_trial = false;  // reached the service: this firmware is good
  if (now_install) return 0;
  if (tell_now) return 0;
  if (event_here || order_here) return 1000;  // pk_cloud_event_done and pk_cloud_order_done wake it before that
  if (now_ringing || now_asking) return RINGING_EVERY_MS;
  if (ndone) return 0;  // done while the request was out: tell it now
  if (now_paired) return quick > 4 ? 5000 : 0;
  return want || attentive ? PAIRING_EVERY_MS : next;
}

// ---------------------------------------------------------------- installing an update

typedef struct {
  pk_sha256_t sha;
  size_t got, size;
  pk_note_t why;
} download_t;

static bool take_piece(const uint8_t *data, size_t len, void *arg) {
  download_t *d = arg;
  if (d->got + len > d->size) {
    pk_note_plain(&d->why, TX_UPDATE_TOO_LONG);
    return false;
  }
  if (!pk_port_ota_write(data, len, &d->why)) return false;
  pk_sha256_update(&d->sha, data, len);
  d->got += len;
  pk_port_cloud_lock();
  cloud.update_pct = (int)(d->got * 100 / d->size);
  pk_port_cloud_unlock();
  return true;
}

static void update_failed(const char *version, const pk_note_t *why) {
  char words[160];
  printf("UI update: %s failed: %s\n", version, pk_note_words_in(PK_LANG_EN, why, words, sizeof words));
  pk_port_cloud_lock();
  cloud.update = PK_UPDATE_FAILED;
  cloud.update_why = report_why = *why;
  snprintf(report_failed, sizeof report_failed, "%s", version);
  pk_port_cloud_unlock();
}

static void do_update(void) {
  static download_t d;  // the hash state and messages: kept off the task's stack
  char version[24], url[512], want[65];
  pk_port_cloud_lock();
  install = false;
  snprintf(version, sizeof version, "%s", cloud.update_version);
  snprintf(url, sizeof url, "%s", update_url);
  snprintf(want, sizeof want, "%s", update_sha);
  d = (download_t){.size = (size_t)cloud.update_size};
  cloud.update = PK_UPDATE_DOWNLOADING, cloud.update_pct = 0, cloud.update_why.id = 0;
  pk_port_cloud_unlock();
  printf("UI update: downloading %s (%u bytes)\n", version, (unsigned)d.size);
  pk_sha256_init(&d.sha);
  if (!pk_port_ota_begin(d.size, version, &d.why)) return update_failed(version, &d.why);
  int64_t length = -1;
  int st = pk_port_http_get(url, NULL, 30000, take_piece, &d, &length, &d.why);
  if (st != 200 || d.got != d.size) {
    pk_port_ota_abort();
    if (st > 0 && st != 200) pk_note(&d.why, TX_UPDATE_GITHUB, PK_NUM(st), version);
    else if (!d.why.id) pk_note(&d.why, TX_UPDATE_STOPPED, PK_NUM((int)(d.got / 1024)), PK_NUM((int)(d.size / 1024)));
    return update_failed(version, &d.why);
  }
  char got[65];
  pk_sha256_hex(&d.sha, got);
  if (strcmp(got, want)) {
    pk_port_ota_abort();
    return update_failed(version, &(pk_note_t){.id = TX_UPDATE_MISMATCH});
  }
  if (!pk_port_ota_end(&d.why)) return update_failed(version, &d.why);
  printf("UI update: %s written and checked, restarting\n", version);
  pk_port_cloud_lock();
  cloud.update = PK_UPDATE_RESTARTING;
  pk_port_cloud_unlock();
  pk_port_sleep_ms(1500);  // the screen shows "Restarting" first
  pk_port_restart();
}

// ---------------------------------------------------------------- plugins from the dashboard

static void job_is(int state, const pk_note_t *why) {
  pk_port_cloud_lock();
  if (state == PK_JOB_INSTALLING) cloud.job_pct = 0, snprintf(cloud.job_plugin, sizeof cloud.job_plugin, "%s", job.plugin);
  cloud.job = state, cloud.job_why = why ? *why : (pk_note_t){0}, cloud.job_n++;
  pk_port_cloud_unlock();
}

typedef struct {
  pk_sha256_t sha;
  size_t got;
  pk_note_t why;
} fetch_t;

static bool take_package(const uint8_t *data, size_t len, void *arg) {
  fetch_t *f = arg;
  pk_sha256_update(&f->sha, data, len), f->got += len;
  int pct = job.size ? (int)((uint64_t)f->got * 100 / job.size) : 0;
  if (pct > 99) pct = 99;  // it is still checked, and then takes its place
  if (pct != cloud.job_pct) pk_port_cloud_lock(), cloud.job_pct = pct, pk_port_cloud_unlock();
  return pk_plugins_put(data, len, &f->why);
}

// A gadget that restarts in the middle of an install is asked for it again. After a few times it stops trying and says so,
// instead of never being at rest. Kept until the service heard how it went.
#define TRIES 3
#define TRY_KEY "job_try"
static int tried;         // times this install began
static bool before_left;  // the version before had to leave for it
static void keep_try(void) {
  char now[80];
  snprintf(now, sizeof now, "%d %d %s", tried, before_left, job.id);
  pk_port_kv_set(TRY_KEY, now);
}
static bool may_try(void) {
  char was[80];
  int left = 0, id = 0;
  if (!pk_port_kv_get(TRY_KEY, was, sizeof was) || sscanf(was, "%d %d %n", &tried, &left, &id) != 2 || strcmp(was + id, job.id))
    tried = left = 0;
  before_left = left;
  if (tried >= TRIES) return false;
  tried++, keep_try();
  return true;
}

static bool fetch_plugin(pk_note_t *why) {
  static fetch_t f;
  char path[96], url[200], bearer[sizeof token], sha[65];
  memset(&f, 0, sizeof f);
  bool out = false, room = pk_plugins_put_begin(job.plugin, job.size, &out, why);
  if (out) before_left = true, keep_try();
  if (!room) return false;
  snprintf(path, sizeof path, "/api/device/plugins/%s", job.id);
  if (!pk_cloud_link(url, sizeof url, path, bearer, sizeof bearer)) return pk_note_plain(why, TX_TALK_UNLINKED_HELP), false;
  pk_sha256_init(&f.sha);
  int64_t length = -1;
  int st = pk_port_http_get(url, bearer, 30000, take_package, &f, &length, &f.why);
  memset(bearer, 0, sizeof bearer);
  pk_sha256_hex(&f.sha, sha);
  *why = f.why;
  if (st > 0 && st != 200) return pk_note(why, TX_CLOUD_ERROR, PK_NUM(st)), false;
  if (st < 0 || why->id) return false;
  if (f.got != job.size)
    return pk_note(why, TX_UPDATE_STOPPED, PK_NUM((int)(f.got / 1024)), PK_NUM((int)(job.size / 1024))), false;
  if (strcmp(sha, job.sha)) return pk_note_plain(why, TX_PLUGIN_DAMAGED), false;
  return pk_plugins_put_end(job.allowed, why);
}

static void do_job(void) {
  pk_note_t why = {0};
  printf("UI plugin: %s %s\n", job.remove ? "removing" : "installing", job.plugin);
  if (!job.remove) job_is(PK_JOB_INSTALLING, NULL);
  bool ok;
  if (job.remove) ok = pk_plugins_drop(job.plugin);
  else if (!(ok = may_try())) pk_note(&why, TX_PLUGIN_GAVE_UP, PK_NUM(TRIES));
  else ok = fetch_plugin(&why);
  if (!ok && !why.id) pk_note_plain(&why, TX_PLUGIN_NOT_WRITTEN);
  if (!ok && !job.remove && before_left) why.then = TX_PLUGIN_BEFORE_LEFT;
  char words[160];
  if (!ok) printf("UI plugin: %s failed: %s\n", job.plugin, pk_note_words_in(PK_LANG_EN, &why, words, sizeof words));
  memcpy(job_done.id, job.id, sizeof job_done.id), job_done.ok = ok, job_done.why = why;
  job.id[0] = 0;
  job_is(!ok ? PK_JOB_FAILED : job.remove ? PK_JOB_REMOVED : PK_JOB_INSTALLED, &why);
}

// Tells the service which plugins there are, and how the last one asked for went. False when it has to be tried again.
static bool tell_plugins(void) {
  static char *list;  // the last one read, until it was told
  char *newer = pk_plugins_text(&plugins_told);
  if (newer) pk_port_big_free(list), list = newer;
  if (!list) return true;
  static bool again;  // `list` was not told yet
  again |= newer != NULL;
  if (!again && !job_done.id[0]) return true;
  size_t room = strlen(list) + 512, n;
  char *body = pk_port_big(room), out[128], words[160], why_[200];
  if (!body) return true;
  n = (size_t)snprintf(body, room, "{%s", list);
  if (job_done.id[0]) {
    pk_note_words(&job_done.why, words, sizeof words), pk_json_put(why_, sizeof why_, words);
    n += (size_t)snprintf(body + n, room - n, ",\"done\":{\"id\":\"%s\",\"ok\":%s%s%s%s}", job_done.id, job_done.ok ? "true" : "false",
                          job_done.ok ? "" : ",\"why\":\"", job_done.ok ? "" : why_, job_done.ok ? "" : "\"");
  }
  snprintf(body + n, room - n, "}");
  pk_note_t why = {0};
  int st = post("/api/device/plugins", body, 15000, out, sizeof out, &why);
  pk_port_big_free(body);
  // An older service does not know this address, and asks for nothing.
  if (st != 200 && st != 404 && st != 400) return false;
  if (job_done.id[0]) pk_port_kv_set(TRY_KEY, "");
  again = false, job_done.id[0] = 0;
  return true;
}

// ---------------------------------------------------------------- the service's address

// Only at home may the address be plain http: the token goes with every request.
static bool at_home(const char *host) {
  size_t n = strcspn(host, ":");
  if ((n == 9 && !strncmp(host, "localhost", 9)) || (n > 6 && !strncmp(host + n - 6, ".local", 6))) return true;
  int a, b, c, d, used = 0;
  if (strspn(host, "0123456789.") != n || sscanf(host, "%3d.%3d.%3d.%3d%n", &a, &b, &c, &d, &used) != 4 ||
      (size_t)used != n)
    return false;
  return a == 10 || a == 127 || (a == 192 && b == 168) || (a == 172 && b >= 16 && b < 32);
}

bool pk_cloud_set_server(const char *url, pk_tx_t *why) {
  char to[sizeof base], host[64];
  while (*url == ' ') url++;
  size_t n = strlen(url);
  while (n && (url[n - 1] == ' ' || url[n - 1] == '/')) n--;
  if (!n) {
    snprintf(to, sizeof to, "%s", own_base);
  } else {
    bool plain = n > 7 && !strncasecmp(url, "http://", 7), secure = n > 8 && !strncasecmp(url, "https://", 8);
    const char *h = url + (secure ? 8 : plain ? 7 : 0);
    n -= (size_t)(h - url);
    *why = TX_SERVER_ONLY_ADDRESS;
    if (n >= sizeof host || strspn(h, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.-:") < n) return false;
    snprintf(host, sizeof host, "%.*s", (int)n, h);
    char *port = strchr(host, ':');
    if (!host[0] || port == host || (port && (!port[1] || strlen(port + 1) > 5 || strspn(port + 1, "0123456789") != strlen(port + 1)))) return false;
    bool home = at_home(host);
    if (!home && !strchr(host, '.')) return false;
    *why = TX_SERVER_HTTPS;
    if (plain && !home) return false;
    snprintf(to, sizeof to, "%s://%s", secure || !home ? "https" : "http", host);
  }
  *why = TX_NONE;
  pk_port_cloud_lock();
  moving = strcmp(to, base) != 0;
  memcpy(next_base, to, sizeof next_base);
  pk_port_cloud_unlock();
  hurry();  // a request may be waiting for news at the one it leaves
  return true;
}

void pk_cloud_server(char *out, size_t len) {
  pk_port_cloud_lock();
  snprintf(out, len, "%s", moving ? next_base : base);
  pk_port_cloud_unlock();
}

bool pk_cloud_panel(int i, char *out, size_t len) {
  pk_port_cloud_lock();
  const char *now = moving ? next_base : base;
  if (now[0] && !i--) {
    snprintf(out, len, "%s", now);
  } else {
    int k = 0;
    for (; k < PK_PANELS_MAX && panels[k].url[0]; k++) if (strcmp(panels[k].url, now) && !i--) break;
    snprintf(out, len, "%s", k < PK_PANELS_MAX ? panels[k].url : "");
  }
  pk_port_cloud_unlock();
  return out[0] != 0;
}

void pk_cloud_panel_forget(const char *url) {
  pk_port_cloud_lock();
  drop_panel(url);
  pk_port_cloud_unlock();
  hurry();
}

bool pk_cloud_link(char *url, size_t url_len, const char *path, char *bearer, size_t len) {
  pk_port_cloud_lock();
  snprintf(url, url_len, "%s%s", base, path);
  snprintf(bearer, len, "%s", token);
  pk_port_cloud_unlock();
  return base[0] && bearer[0];
}

// Between two exchanges, in the link's own task. The old token is erased first, and the new service gets its own, if it was
// kept, or registers the gadget: cut off here, the start finds the address without a token and does the same.
static void change_server(void) {
  char to[sizeof base];
  pk_port_cloud_lock();
  bool move = moving;
  memcpy(to, next_base, sizeof to), moving = false;
  pk_port_cloud_unlock();
  if (!move) return;
  keep_panels();
  pk_port_kv_set("dev_token", ""), pk_port_kv_set("linked", "");
  pk_port_kv_set("server", strcmp(to, own_base) ? to : "");
  pk_port_cloud_lock();
  int kept = to[0] ? panel_at(to) : -1;
  if (kept < 0) token[0] = 0;
  else memcpy(token, panels[kept].token, sizeof token);
  char rolled[sizeof cloud.rolled_back];
  memcpy(rolled, cloud.rolled_back, sizeof rolled);
  memcpy(base, to, sizeof base);
  cloud = (pk_cloud_t){.state = PK_CLOUD_CONNECTING, .known = kept >= 0, .linked = kept >= 0};
  memcpy(cloud.rolled_back, rolled, sizeof rolled);
  snprintf(cloud.host, sizeof cloud.host, "%.47s", host_of(base));
  inbox_n = 0, ndone = 0, install = false, event_step = EVENT_NONE;
  order_step = ORDER_NONE, no_works(), no_minutes(), no_day();
  job.id[0] = job_done.id[0] = 0, plugins_told = 0;
  found_id[0] = report_failed[0] = update_url[0] = 0;
  pk_port_cloud_unlock();
  if (kept >= 0) pk_port_kv_set("dev_token", token), pk_port_kv_set("linked", "1");
  pk_rec_forget();
}

uint32_t pk_cloud_step(void) {
  change_server();
  keep_panels();
  pk_rec_keep();
  if (on_trial && pk_port_now_us() > TRIAL_US) pk_port_ota_confirm(), on_trial = false;  // ran a minute: kept
  if (!base[0]) {  // until the person gives one, which wakes this
    set(PK_CLOUD_NONE, NULL);
    return 30000;
  }
  if (!pk_port_online()) {
    set(PK_CLOUD_OFFLINE, NULL);
    return 2000;
  }
  pk_port_cloud_lock();
  if (cloud.state == PK_CLOUD_OFFLINE || cloud.state == PK_CLOUD_NONE) cloud.state = PK_CLOUD_CONNECTING;
  pk_port_cloud_unlock();
  pk_note_t why = {0};
  if (!token[0] && !do_register(&why)) return failed_with(&why, why.id == TX_CLOUD_REFUSED || why.id == TX_CLOUD_STRANGE);
  if (cloud.state == PK_CLOUD_PAIRED) (void)tell_plugins();  // when it fails, the status below says why on the screen
  uint32_t next = send_status();
  if (cloud.state != PK_CLOUD_PAIRED) plugins_told = 0;  // the next account hears it all
  bool update = install && !pk_rec_on();
  if (job.id[0] && !update) {
    if (!strcmp(job.id, job_done.id)) return 2000;  // done, and the service did not hear it yet
    do_job();
    return 0;
  }
  if (update) {
    do_update();  // returns only when it failed
    return 0;     // tell the service at once
  }
  return next;
}

void pk_cloud_status(pk_cloud_t *out) {
  pk_port_cloud_lock();
  *out = cloud;
  // Chosen, and not left the other yet: what is known is of that one.
  if (moving) {
    out->state = next_base[0] ? PK_CLOUD_CONNECTING : PK_CLOUD_NONE;
    out->code[0] = out->find_id[0] = out->host[0] = 0, out->why.id = 0;
    if (next_base[0]) snprintf(out->host, sizeof out->host, "%.47s", host_of(next_base));
  }
  // Without a network the screen says so at once, even while a request still waits at the service.
  if (out->state != PK_CLOUD_NONE && !pk_port_online()) out->state = PK_CLOUD_OFFLINE, out->code[0] = out->find_id[0] = 0, out->why.id = 0, out->no_internet = false;
  int64_t left = code_until_us - pk_port_now_us();
  out->code_left_min = left > 0 ? (int)((left + 59999999) / 60000000) : 0;
  pk_port_cloud_unlock();
}

void pk_cloud_pairing(bool on) {
  pairing = on;
  pk_port_cloud_wake();
}

void pk_cloud_found(const char *find_id, const char *how) {
  pk_port_cloud_lock();
  snprintf(found_id, sizeof found_id, "%s", find_id);
  snprintf(found_how, sizeof found_how, "%s", how);
  if (!strcmp(cloud.find_id, find_id)) cloud.find_id[0] = 0;
  pk_port_cloud_unlock();
  pk_port_cloud_wake();
}

void pk_cloud_retry(void) {
  if (cloud.state == PK_CLOUD_FAILED) pk_port_cloud_wake();
}

void pk_cloud_attentive(bool on) {
  attentive = on;
  pk_port_cloud_wake();
}

bool pk_cloud_message(int i, pk_msg_t *out) {
  pk_port_cloud_lock();
  bool any = inbox && i >= 0 && i < inbox_n;
  if (any) *out = inbox[i];
  pk_port_cloud_unlock();
  return any;
}

bool pk_cloud_question(const char *id, pk_question_t *out) {
  bool any = false;
  pk_port_cloud_lock();
  for (int i = 0; i < inbox_n && !any; i++)
    if (inbox[i].question && !strcmp(inbox[i].id, id)) *out = asks[i], any = true;
  pk_port_cloud_unlock();
  return any;
}

static void message_over(const char *id, int choice, uint8_t picks, const char *said) {
  pk_port_cloud_lock();
  for (int i = 0; i < inbox_n; i++)
    if (!strcmp(inbox[i].id, id)) {
      if (ndone < DONE_MAX) {
        snprintf(done_[ndone].id, sizeof done_[0].id, "%s", id);
        snprintf(done_[ndone].said, sizeof done_[0].said, "%s", said ? said : "");
        done_[ndone].question = inbox[i].question, done_[ndone].picks = picks;
        done_[ndone++].choice = inbox[i].noptions || inbox[i].question ? choice : -1;
        if (inbox[i].noptions && !inbox[i].ask) hurries++;  // a request may be waiting at the service: a choice does not wait for its end
      }
      memmove(inbox + i, inbox + i + 1, (size_t)(inbox_n - i - 1) * sizeof *inbox);
      memmove(asks + i, asks + i + 1, (size_t)(inbox_n - i - 1) * sizeof *asks);
      inbox_n--;
      break;
    }
  cloud.messages = inbox_n;
  cloud.messages_rev++;
  pk_port_cloud_unlock();
  pk_port_cloud_wake();
}

void pk_cloud_message_done(const char *id, int choice) { message_over(id, choice, 0, NULL); }
void pk_cloud_answer(const char *id, uint8_t picks, const char *said) { message_over(id, 0, picks, said); }

void pk_cloud_update_start(void) {
  pk_port_cloud_lock();
  if (cloud.update == PK_UPDATE_AVAILABLE || cloud.update == PK_UPDATE_FAILED)
    install = true, cloud.update = PK_UPDATE_AVAILABLE, cloud.update_why.id = 0;
  pk_port_cloud_unlock();
  pk_port_cloud_wake();
}

void pk_cloud_init(const char *default_url, const char *version, const char *board, const char *model,
                   void (*fill)(pk_ui_status_t *st)) {
  version_ = version, board_ = board, model_ = model, fill_ = fill;
  inbox = pk_port_big(PK_MSG_MAX * sizeof *inbox), asks = pk_port_big(PK_MSG_MAX * sizeof *asks);
  reply = pk_port_big(REPLY_LEN);
  event.data = pk_port_big(PK_EVENT_MAX + 1);
  on_trial = pk_port_ota_pending();
  // An update that did not start well: shown on screen, and told to the service once.
  char rb[24], told[24] = "";
  if (pk_port_ota_rolled_back(rb, sizeof rb)) {
    snprintf(cloud.rolled_back, sizeof cloud.rolled_back, "%s", rb);
    pk_port_kv_get("ota_told", told, sizeof told);
    if (strcmp(told, rb)) {
      snprintf(report_failed, sizeof report_failed, "%s", rb);
      pk_note(&report_why, TX_UPDATE_TOLD_BACK, rb, version);
    }
  }
  snprintf(own_base, sizeof own_base, "%s", default_url);
  if (!pk_port_kv_get("server", base, sizeof base)) base[0] = 0;
  if (!pk_port_kv_get("dev_token", token, sizeof token)) token[0] = 0;
  if (!base[0]) snprintf(base, sizeof base, "%s", default_url);
  // Registered, with no address written: it is at the one that older firmware had built in, and stays there.
  if (!base[0] && token[0]) snprintf(base, sizeof base, FORMER_BASE), pk_port_kv_set("server", base);
  read_panels();
  if (!token[0]) {  // it was cut off while changing to one that is kept
    int kept = base[0] ? panel_at(base) : -1;
    if (kept >= 0) memcpy(token, panels[kept].token, sizeof token), pk_port_kv_set("dev_token", token), pk_port_kv_set("linked", "1");
  }
  cloud.known = token[0] != 0;
  char is[4] = "";
  cloud.linked = cloud.known && pk_port_kv_get("linked", is, sizeof is) && is[0] == '1';
  if (cloud.linked) know_panel(true);  // linked by a firmware that kept only one
  snprintf(cloud.host, sizeof cloud.host, "%.47s", host_of(base));
  cloud.state = base[0] ? PK_CLOUD_OFFLINE : PK_CLOUD_NONE;
  pk_rec_init();
}
