// See pockon/plugins.h. The packages stay in the flash; what is made here is in the external memory.
#include "pockon/plugins.h"

#include <stdio.h>
#include <string.h>

#include "pockon/ask.h"
#include "pockon/package.h"
#include "pockon/port.h"

#define LIMIT_MS 3000  // an event that takes longer hangs the gadget: it restarts without the plugin
#define DRAW_US 33000
#define EVENT_US 20000
#define SLOW_AFTER 5   // events in a row over their time
#define TIMERS 8
#define OFFERS 16
#define KEEP_MAX 512   // what a plugin remembers, whole
#define KEEP_AFTER_MS 1000  // saved this long after a change, all the changes together
#define ART 16

typedef struct block {
  struct block *next;
  size_t size;
  _Alignas(8) uint8_t data[];
} block_t;

typedef struct {
  const pk_package_t *head;  // in the flash
  const pk_part_t *parts;
  size_t at;                 // in the plugin area
  char key[12];              // its names in the settings: "g" and a number made of its id
  pk_plugin_state_t state;
  pk_tx_t why;
  pk_art_t icon;
  char icon_rows[ART][ART + 1];
  const char *icon_row[ART];
  // while it is on
  void *code;
  const pk_plugin_t *plugin;
  block_t *blocks;
  size_t used;
  struct { bool on, repeat; uint16_t id; uint32_t ms; int64_t at; } timer[TIMERS];
  pk_plugin_ask_t ask;
  uint16_t ask_screen;
  int late;                  // events in a row over their time
  bool slow;
  uint8_t keep[KEEP_MAX];    // name, zero, size (2 bytes), value, again and again
  size_t keep_len;
  int64_t keep_at;           // when to save it, 0 for nothing to save
} slot_t;

static struct {
  slot_t *slot[PK_PLUGINS_MAX];
  int count;
  const uint8_t *area;
  size_t area_size;
  uint32_t rev;              // changes with every redraw asked for
  bool waiting;              // not loaded yet: a new firmware is on trial (see pk_plugins_start)
  int broke;                 // one to show the person, or -1
  bool dead;                 // one hung: nothing runs until the restart
  struct { char name[32]; uint16_t version; const void *functions; slot_t *by; } offer[OFFERS];
} all;
static pk_api_t api;
static slot_t *cur;          // whose code is running

static int64_t now_ms(void) { return pk_port_now_us() / 1000; }

// ---------------------------------------------------------------- the packages

static uint32_t crc32(uint32_t crc, const void *data, size_t len) {
  static const uint32_t T[16] = {0x00000000, 0x1db71064, 0x3b6e20c8, 0x26d930ac, 0x76dc4190, 0x6b6b51f4,
                                 0x4db26158, 0x5005713c, 0xedb88320, 0xf00f9344, 0xd6d6a3e8, 0xcb61b38c,
                                 0x9b64c2b0, 0x86d3d2d4, 0xa00ae278, 0xbdbdf21c};
  const uint8_t *p = data;
  for (crc = ~crc; len--; p++) crc ^= *p, crc = crc >> 4 ^ T[crc & 15], crc = crc >> 4 ^ T[crc & 15];
  return ~crc;
}

// The head at `at`, when a whole package may start there.
static const pk_package_t *head_at(size_t at) {
  const pk_package_t *h = (const pk_package_t *)(all.area + at);
  size_t left = all.area_size - at;
  if (left < sizeof *h || h->magic != PK_PACKAGE_MAGIC || h->format != PK_PACKAGE_FORMAT) return NULL;
  size_t table = h->entries * sizeof(pk_part_t);
  if (h->size > left || h->entries > 64 || sizeof *h + table > h->size) return NULL;
  pk_package_t copy = *h;
  copy.crc = 0;
  if (crc32(crc32(0, &copy, sizeof copy), h + 1, table) != h->crc) return NULL;
  if (!h->id[0] || h->id[sizeof h->id - 1] || h->version[sizeof h->version - 1] || h->name[sizeof h->name - 1]) return NULL;
  const pk_part_t *p = (const pk_part_t *)(h + 1);
  for (int i = 0; i < h->entries; i++)
    if (p[i].name[sizeof p->name - 1] || p[i].offset > h->size || p[i].size > h->size - p[i].offset || p[i].offset & 15)
      return NULL;
  return h;
}

static const pk_part_t *part(const slot_t *s, pk_part_kind_t kind, const char *name) {
  for (int i = 0; i < s->head->entries; i++)
    if (s->parts[i].kind == kind && (!name || !strcmp(s->parts[i].name, name))) return &s->parts[i];
  return NULL;
}
static const uint8_t *body(const slot_t *s, const pk_part_t *p) { return (const uint8_t *)s->head + p->offset; }

static const char *words(const slot_t *s, const char *lang, const char *key) {
  const pk_part_t *p = part(s, PK_PART_TEXT, lang);
  if (!p || !p->size || body(s, p)[p->size - 1]) return NULL;
  for (const char *c = (const char *)body(s, p), *end = c + p->size; c < end;) {
    const char *text = c + strlen(c) + 1;
    if (text >= end) return NULL;
    if (!strcmp(c, key)) return text;
    c = text + strlen(text) + 1;
  }
  return NULL;
}

static const char *say(const slot_t *s, const char *key) {
  const char *t = words(s, pk_language_codes[pk_language()], key);
  return t ? t : words(s, "en", key);
}

static void take_icon(slot_t *s) {
  const pk_part_t *p = part(s, PK_PART_ICON, NULL);
  bool ok = p && p->size == ART * ART;
  for (int r = 0; r < ART; r++) {
    for (int c = 0; c < ART; c++) {
      char ch = ok ? (char)body(s, p)[r * ART + c] : '.';
      s->icon_rows[r][c] = ch && strchr("#dsyorkg", ch) ? ch : '.';
    }
    s->icon_row[r] = s->icon_rows[r];
  }
  s->icon = (pk_art_t){"", ART, ART, s->icon_row};
}

static void find(void) {
  for (size_t at = 0; at + sizeof(pk_package_t) <= all.area_size && all.count < PK_PLUGINS_MAX;) {
    const pk_package_t *h = head_at(at);
    if (!h) {
      at += PK_PACKAGE_STEP;
      continue;
    }
    slot_t *s = pk_port_big(sizeof *s);
    if (!s) return;
    all.slot[all.count++] = s;
    s->head = h, s->parts = (const pk_part_t *)(h + 1), s->at = at;
    snprintf(s->key, sizeof s->key, "g%08lx", (unsigned long)crc32(0, h->id, strlen(h->id)));
    take_icon(s);
    at += (h->size + PK_PACKAGE_STEP - 1) / PK_PACKAGE_STEP * PK_PACKAGE_STEP;
  }
}

// ---------------------------------------------------------------- running it

static void keep_key(const slot_t *s, char out[16]) { snprintf(out, 16, "%s.v", s->key); }

// What the settings say of it: nothing (on), "off", "hung" or "broke".
static void remember(const slot_t *s, const char *state) { pk_port_kv_set(s->key, state); }

typedef struct { slot_t *s; pk_event_t ev; } send_t;
static void run_event(void *arg) {
  send_t *r = arg;
  r->s->plugin->on_event(&r->ev);
}

// Runs a piece of the plugin under watch. False when it hung: the gadget restarts, and it starts turned off.
static bool guarded(slot_t *s, void (*fn)(void *), void *arg) {
  if (all.dead) return false;
  cur = s;
  bool ok = pk_port_plugin_run(fn, arg, LIMIT_MS, s->head->id);
  if (ok) {
    cur = NULL;
    return true;
  }
  all.dead = true;
  remember(s, "hung!");
  pk_port_restart();
  return false;
}

static void give(slot_t *s, pk_event_t ev) {
  if (!s->plugin) return;
  ev.now_ms = now_ms();
  send_t r = {s, ev};
  int64_t t0 = pk_port_now_us();
  if (!guarded(s, run_event, &r)) return;
  int64_t took = pk_port_now_us() - t0;
  s->late = took > (ev.kind == PK_EV_DRAW ? DRAW_US : EVENT_US) ? s->late + 1 : 0;
  if (s->late >= SLOW_AFTER) s->slow = true;
}

static void run_load(void *arg) {
  slot_t *s = arg;
  const pk_part_t *p = part(s, PK_PART_CODE, NULL);
  if (!p) {
    s->why = TX_PLUGIN_DAMAGED;
    return;
  }
  int (*entry)(int, char **) = NULL;
  pk_note_t why = {0};
  s->code = pk_port_plugin_load(body(s, p), p->size, &entry, &why);
  if (!s->code) {
    s->why = why.id ? (pk_tx_t)why.id : TX_PLUGIN_DAMAGED;
    return;
  }
  const pk_plugin_t *plugin = NULL;
  char *argv[] = {(char *)&plugin};
  if (entry(1, argv) || !plugin || !plugin->init || !plugin->on_event || !plugin->init(&api)) {
    s->why = TX_PLUGIN_REFUSED;
    return;
  }
  s->plugin = plugin;
}

static void unload(slot_t *s) {
  if (all.dead) return;  // its code is still running
  pk_ask_drop(s->head->id);
  if (s->code) pk_port_plugin_unload(s->code);
  for (block_t *b = s->blocks, *next; b; b = next) next = b->next, pk_port_big_free(b);
  for (int i = 0; i < OFFERS; i++)
    if (all.offer[i].by == s) all.offer[i].by = NULL;
  memset(s->timer, 0, sizeof s->timer);
  s->code = NULL, s->plugin = NULL, s->blocks = NULL, s->used = 0, s->late = 0, s->slow = false;
  s->ask = PK_ASK_NOTHING;
}

static void save(slot_t *s) {
  if (!s->keep_at) return;
  char key[16];
  keep_key(s, key);
  pk_port_blob_set(key, s->keep, s->keep_len);
  s->keep_at = 0;
}

static void load(slot_t *s) {
  const pk_package_t *h = s->head;
  s->why = TX_NONE, s->state = PK_PLUGIN_FAILED;
  if (h->chip != pk_port_plugin_chip()) s->why = TX_PLUGIN_CHIP;
  else if ((int)h->api_major - PK_API_MAJOR < 0) s->why = TX_PLUGIN_OLD;
  else if (h->api_major > PK_API_MAJOR || h->api_minor > PK_API_MINOR) s->why = TX_PLUGIN_NEW;
  for (int i = 0; !s->why && i < h->entries; i++)
    if (crc32(0, body(s, &s->parts[i]), s->parts[i].size) != s->parts[i].crc) s->why = TX_PLUGIN_DAMAGED;
  if (s->why) return;
  char key[16];
  keep_key(s, key);
  s->keep_len = pk_port_blob_get(key, s->keep, sizeof s->keep), s->keep_at = 0;
  if (!guarded(s, run_load, s)) return;
  if (s->plugin) s->state = PK_PLUGIN_ON;
  else unload(s);
}

static void stop(slot_t *s) {
  if (s->state != PK_PLUGIN_ON) return;
  give(s, (pk_event_t){.kind = PK_EV_STOP});
  save(s);
  unload(s);
  if (!all.dead) s->state = PK_PLUGIN_OFF;
}

// ---------------------------------------------------------------- the API's half that is not the screen

static void a_log(const char *text) { printf("PLUGIN %s: %s\n", cur ? cur->head->id : "?", text ? text : ""); }

static void *a_alloc(size_t bytes) {
  if (!cur || !bytes || bytes > cur->head->ram_kb * 1024u - cur->used) return NULL;
  block_t *b = pk_port_big(sizeof *b + bytes);
  if (!b) return NULL;
  b->next = cur->blocks, b->size = bytes, cur->blocks = b, cur->used += bytes;
  return b->data;
}

static void a_free(void *ptr) {
  if (!cur || !ptr) return;
  for (block_t **at = &cur->blocks; *at; at = &(*at)->next)
    if ((*at)->data == ptr) {
      block_t *b = *at;
      *at = b->next, cur->used -= b->size;
      pk_port_big_free(b);
      return;
    }
}

// The entry of `name`, or the end; `size`: of its value.
static size_t kept(slot_t *s, const char *name, size_t *size) {
  size_t at = 0;
  while (at < s->keep_len) {
    size_t n = strnlen((const char *)s->keep + at, s->keep_len - at);
    if (at + n + 3 > s->keep_len) break;
    size_t len = s->keep[at + n + 1] | s->keep[at + n + 2] << 8;
    if (at + n + 3 + len > s->keep_len) break;
    if (!strcmp((const char *)s->keep + at, name)) {
      *size = len;
      return at;
    }
    at += n + 3 + len;
  }
  *size = 0;
  return s->keep_len = at;  // what is after a broken entry is dropped
}

static size_t a_get(const char *name, void *out, size_t len) {
  if (!cur || !name) return 0;
  size_t size, at = kept(cur, name, &size);
  if (at < cur->keep_len) memcpy(out, cur->keep + at + strlen(name) + 3, size < len ? size : len);
  return size;
}

static bool a_set(const char *name, const void *data, size_t len) {
  if (!cur || !name || !name[0] || strlen(name) > 15) return false;
  size_t n = strlen(name), size, at = kept(cur, name, &size);
  size_t was = at < cur->keep_len ? n + 3 + size : 0, now = len ? n + 3 + len : 0;
  if (cur->keep_len - was + now > KEEP_MAX) return false;
  if (was && size == len && !memcmp(cur->keep + at + n + 3, data, len)) return true;  // the flash is spared
  memmove(cur->keep + at, cur->keep + at + was, cur->keep_len - at - was);
  cur->keep_len -= was;
  if (now) {
    uint8_t *e = cur->keep + cur->keep_len;
    memcpy(e, name, n + 1);
    e[n + 1] = (uint8_t)len, e[n + 2] = (uint8_t)(len >> 8);
    memcpy(e + n + 3, data, len);
    cur->keep_len += now;
  }
  if (was || now) cur->keep_at = now_ms() + KEEP_AFTER_MS;
  return true;
}

static void a_timer_stop(uint16_t id) {
  for (int i = 0; cur && i < TIMERS; i++)
    if (cur->timer[i].id == id) cur->timer[i].on = false;
}

static bool a_timer(uint16_t id, uint32_t ms, bool repeat) {
  if (!cur) return false;
  a_timer_stop(id);
  for (int i = 0; i < TIMERS; i++)
    if (!cur->timer[i].on) {
      if (ms < 15) ms = 15;  // a pass of the main loop
      cur->timer[i].on = true, cur->timer[i].repeat = repeat, cur->timer[i].id = id, cur->timer[i].ms = ms;
      cur->timer[i].at = now_ms() + ms;
      return true;
    }
  return false;
}

static const char *a_t(const char *key) {
  const char *t = cur && key ? say(cur, key) : NULL;
  return t ? t : key ? key : "";
}
static const char *a_language(void) { return pk_language_codes[pk_language()]; }

static const void *a_asset(const char *name, size_t *size) {
  const pk_part_t *p = cur && name ? part(cur, PK_PART_ASSET, name) : NULL;
  if (size) *size = p ? p->size : 0;
  return p ? body(cur, p) : NULL;
}

static bool a_ask(const void *data, size_t len) { return cur && pk_ask_start(cur->head->id, data, len); }

static void a_redraw(void) { all.rev++; }
static void a_push(uint16_t screen) {
  if (cur) cur->ask = PK_ASK_PUSH, cur->ask_screen = screen;
}
static void a_pop(void) {
  if (cur) cur->ask = PK_ASK_POP;
}

static bool a_provide(const char *name, uint16_t version, const void *functions) {
  if (!cur || !name || !functions || !name[0] || strlen(name) >= sizeof all.offer[0].name) return false;
  int room = -1;
  for (int i = 0; i < OFFERS; i++) {
    if (!all.offer[i].by) room = room < 0 ? i : room;
    else if (!strcmp(all.offer[i].name, name) && all.offer[i].version == version) return false;  // the first one keeps it
  }
  if (room < 0) return false;
  snprintf(all.offer[room].name, sizeof all.offer[room].name, "%s", name);
  all.offer[room].version = version, all.offer[room].functions = functions, all.offer[room].by = cur;
  return true;
}

static const void *a_capability(const char *name, uint16_t version) {
  for (int i = 0; name && i < OFFERS; i++)
    if (all.offer[i].by && !strcmp(all.offer[i].name, name) && all.offer[i].version == version)
      return all.offer[i].functions;
  return NULL;
}

// ---------------------------------------------------------------- pockon/plugins.h

static void load_all(void) {
  char state[8];
  for (int i = 0; i < all.count; i++) {
    slot_t *s = all.slot[i];
    if (!pk_port_kv_get(s->key, state, sizeof state) || !state[0]) {
      load(s);
    } else if (!strcmp(state, "off")) {
      s->state = PK_PLUGIN_OFF;
    } else {
      s->state = PK_PLUGIN_FAILED, s->why = state[0] == 'h' ? TX_PLUGIN_HUNG : TX_PLUGIN_BROKE;
      // "!": the person has not seen it yet; it is shown once.
      if (state[strlen(state) - 1] == '!') all.broke = i, remember(s, state[0] == 'h' ? "hung" : "broke");
    }
    printf("PLUGIN %s %s: %s\n", s->head->id, s->head->version, s->state == PK_PLUGIN_ON ? "on"
           : s->state == PK_PLUGIN_OFF ? "off" : pk_texts[PK_LANG_EN][s->why]);
  }
  for (int i = 0; i < all.count; i++)  // all are there: they may look for each other
    if (all.slot[i]->state == PK_PLUGIN_ON) give(all.slot[i], (pk_event_t){.kind = PK_EV_START});
}

void pk_plugins_start(const pk_api_t *screen) {
  memset(&all, 0, sizeof all), cur = NULL;
  api = *screen;
  api.major = PK_API_MAJOR, api.minor = PK_API_MINOR;
  api.log = a_log, api.now_ms = now_ms, api.random = pk_port_random, api.alloc = a_alloc, api.free = a_free;
  api.get = a_get, api.set = a_set, api.timer = a_timer, api.timer_stop = a_timer_stop, api.t = a_t;
  api.language = a_language, api.asset = a_asset, api.redraw = a_redraw, api.push = a_push, api.pop = a_pop;
  api.provide = a_provide, api.capability = a_capability, api.ask = a_ask;
  all.area = pk_port_plugin_area(&all.area_size);
  all.broke = -1;
  if (!all.area) return;
  find();
  char broke[24] = "";
  if (pk_port_plugin_crashed(broke, sizeof broke))
    for (int i = 0; i < all.count; i++)
      if (!strcmp(all.slot[i]->head->id, broke)) remember(all.slot[i], "broke!");
  // A new firmware on trial goes back to the one before if it breaks: a plugin that breaks must not look like that, so
  // they wait until it is kept, at most a minute (docs/updates.md).
  all.waiting = pk_port_ota_pending();
  if (!all.waiting) load_all();
}

int pk_plugins_broke(void) {
  int i = all.broke;
  all.broke = -1;
  return i;
}

void pk_plugins_stop(void) {
  for (int i = 0; i < all.count; i++) stop(all.slot[i]);
}

void pk_plugins_resume(void) {
  if (!all.waiting) load_all();
}

int pk_plugins_count(void) { return all.count; }

bool pk_plugins_get(int i, pk_plugin_info_t *out) {
  if (i < 0 || i >= all.count) return false;
  const slot_t *s = all.slot[i];
  const char *name = say(s, "name");
  *out = (pk_plugin_info_t){.id = s->head->id, .version = s->head->version, .name = name ? name : s->head->name,
                            .size = s->head->size, .state = s->state, .why = s->why, .slow = s->slow, .icon = &s->icon};
  return true;
}

void pk_plugins_turn(int i, bool on) {
  if (i < 0 || i >= all.count || all.dead || all.waiting) return;
  slot_t *s = all.slot[i];
  if (on == (s->state == PK_PLUGIN_ON)) return;
  if (on) {
    remember(s, "");
    load(s);
    give(s, (pk_event_t){.kind = PK_EV_START});
  } else {
    stop(s);
    if (!all.dead) remember(s, "off");
  }
}

void pk_plugins_remove(int i) {
  if (i < 0 || i >= all.count) return;
  slot_t *s = all.slot[i];
  stop(s);
  if (all.dead) return;
  char key[16];
  keep_key(s, key);
  pk_port_blob_set(key, NULL, 0);
  remember(s, "");
  pk_port_plugin_erase(s->at, 4096);  // the head: the rest is free from here on
  pk_port_big_free(s);
  all.count--;
  for (int k = i; k < all.count; k++) all.slot[k] = all.slot[k + 1];
}

bool pk_plugins_send(int i, pk_event_t ev) {
  if (i < 0 || i >= all.count || !all.slot[i]->plugin) return false;
  give(all.slot[i], ev);
  return !all.dead;
}

pk_plugin_ask_t pk_plugins_asked(int i, uint16_t *screen) {
  if (i < 0 || i >= all.count) return PK_ASK_NOTHING;
  pk_plugin_ask_t ask = all.slot[i]->ask;
  *screen = all.slot[i]->ask_screen, all.slot[i]->ask = PK_ASK_NOTHING;
  return ask;
}

uint32_t pk_plugins_tick(void) {
  int64_t now = now_ms();
  static int64_t asked;
  if (all.waiting && now - asked > 1000) {
    asked = now;
    if (!pk_port_ota_pending()) all.waiting = false, all.rev++, load_all();
  }
  pk_answer_t a;
  if (!all.dead && pk_ask_answer(&a)) {
    for (int i = 0; i < all.count; i++)
      if (!strcmp(all.slot[i]->head->id, a.id))
        give(all.slot[i], (pk_event_t){.kind = PK_EV_ANSWER, .id = !a.ok, .data = a.data, .len = a.len});
    pk_ask_done();
  }
  for (int i = 0; i < all.count && !all.dead; i++) {
    slot_t *s = all.slot[i];
    for (int k = 0; k < TIMERS && s->plugin; k++) {
      if (!s->timer[k].on || now < s->timer[k].at) continue;
      if (s->timer[k].repeat) s->timer[k].at = now + s->timer[k].ms;
      else s->timer[k].on = false;
      give(s, (pk_event_t){.kind = PK_EV_TIMER, .id = s->timer[k].id});
    }
    if (s->keep_at && now >= s->keep_at && !all.dead) save(s);
  }
  return all.rev;
}
