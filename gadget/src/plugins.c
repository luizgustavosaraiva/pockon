// See pockon/plugins.h. The packages stay in the flash; what is made here is in the external memory.
#include "pockon/plugins.h"
#include "pockon/script.h"

#include <stdio.h>
#include <string.h>

#include "pockon/ask.h"
#include "pockon/cloud.h"
#include "pockon/package.h"
#include "pockon/port.h"
#include "pockon/rec.h"
#include "pockon/sha256.h"
#include "pockon/signing_key.h"

#define LIMIT_MS 3000  // an event that takes longer hangs the gadget: it restarts without the plugin
#define DRAW_US 33000
#define EVENT_US 20000
#define SLOW_AFTER 5   // events in a row over their time
#define TIMERS 8
#define OFFERS 16
#define KEEP_MAX 512   // what a plugin remembers, whole
#define KEEP_AFTER_MS 1000  // saved this long after a change, all the changes together
#define ART 16
#define PICTURES 6
#define SECTOR 4096
#define HOME_KEY "plugin_home"  // the setting with the id of the one in the place of Home
_Static_assert(PK_CANS <= 32, "a bit each");

const pk_can_info_t pk_can_info[PK_CANS] = {
#define PK_PERMISSION(id, name, icon, words) {name, icon, words},
#include "pockon/permissions.h"
#undef PK_PERMISSION
};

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
  struct { uint16_t *px, under; int side; } picture[PICTURES];  // the icon's, for the sizes on the screens
  int picture_next;
  uint32_t can;              // what it wants to use
  bool newer;                // it wants something this core does not know
  bool sign;                 // the project's signature, checked
  bool told;                 // the person was asked about it since the start
  bool whole;                // its parts were checked since the start
  // while it is on
  void *code;
  const pk_plugin_t *plugin;
  void *script;              // of one in Lua: what script.c keeps of it
  block_t *blocks;
  size_t used;
  struct { bool on, repeat; uint16_t id; uint32_t ms; int64_t at; } timer[TIMERS];
  pk_plugin_ask_t ask;
  uint16_t ask_screen;
  struct { bool own; pk_clip_t clip; } sound[PK_WHENS];
  bool busy;
  int late;                  // events in a row over their time
  bool slow;
  uint8_t keep[KEEP_MAX];    // name, zero, size (2 bytes), value, again and again
  size_t keep_len;
  int64_t keep_at;           // when to save it, 0 for nothing to save
} slot_t;

static struct {
  slot_t **slot;
  int count, room;
  const uint8_t *area;
  size_t area_size;
  uint32_t rev;              // changes with every redraw asked for
  int rows_y0, rows_y1;      // of the ones asked for by rows
  bool waiting;              // not loaded yet: a new firmware is on trial (see pk_plugins_start)
  int broke;                 // one to show the person, or -1
  volatile size_t arrived;   // a new package is whole at arrived - 1; 0 for none
  char home[24];             // the one in the place of Home
  volatile bool arrived_allowed;  // the person accepted it in the dashboard
  char evict[24];            // one to take out of the flash, under the link's lock
  bool forget;               // evict: for good, with what it kept
  volatile bool settled;     // nothing of the above waits, and `text` is of now
  uint32_t seen;             // what `text` was made from, folded
  char *text;                // pk_plugins_text, under the link's lock
  uint32_t text_rev;
  bool dead;                 // one hung: nothing runs until the restart
  struct { char name[32]; uint16_t version; const void *functions; slot_t *by; } offer[OFFERS];
} all;
static pk_api_t api;
static slot_t *cur;          // whose code is running
static const pk_plugin_t *engine;  // runs the ones in Lua, in a firmware that has it
void pk_plugins_engine(const pk_plugin_t *lua) { engine = lua; }
void **pk_plugins_script(void) { return &cur->script; }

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
  if (!h->id[0] || h->id[sizeof h->id - 1] || h->version[sizeof h->version - 1] || h->name[sizeof h->name - 1] ||
      h->author[sizeof h->author - 1] || h->size & 15 || (h->tail && h->tail != sizeof(pk_signature_t)) || h->tail > left - h->size)
    return NULL;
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

// A square one, whole; its side, or 0.
static int picture_of(const slot_t *s, const uint16_t **px) {
  const pk_part_t *p = part(s, PK_PART_PICTURE, "gadget");
  if (!p || p->size < 4) return 0;
  const uint16_t *at = (const uint16_t *)body(s, p);
  if (at[0] != at[1] || at[0] < 16 || at[0] > 256 || p->size != 4 + 2u * at[0] * at[0]) return 0;
  *px = at + 2;
  return at[0];
}

// How much of the pixel at `x`, `y` is inside a square of `side` with round corners, 0..16.
static int inside(int x, int y, int side) {
  int r = side * 22 / 100, n = 0;
  if ((x >= r && x < side - r) || (y >= r && y < side - r)) return 16;
  for (int k = 0; k < 16; k++) {  // in eighths of a pixel, from the corner's center
    int dx = 8 * x + 2 * (k & 3) + 1, dy = 8 * y + 2 * (k >> 2) + 1, far = 8 * (side - r), near = 8 * r;
    dx = dx < near ? near - dx : dx > far ? dx - far : 0, dy = dy < near ? near - dy : dy > far ? dy - far : 0;
    n += dx * dx + dy * dy <= near * near;
  }
  return n;
}

const uint16_t *pk_plugins_picture(int i, int side, uint16_t under) {
  if (i < 0 || i >= all.count || side < 8 || side > 256) return NULL;
  slot_t *s = all.slot[i];
  for (int k = 0; k < PICTURES; k++)
    if (s->picture[k].px && s->picture[k].side == side && s->picture[k].under == under) return s->picture[k].px;
  const uint16_t *from;
  int n = picture_of(s, &from);
  uint16_t *px = n ? pk_port_big((size_t)side * side * sizeof *px) : NULL;
  if (!px) return NULL;
  for (int y = 0; y < side; y++)
    for (int x = 0; x < side; x++) {  // the mean of what it covers, by how much
      uint32_t r = 0, g = 0, b = 0, sum = 0;
      for (int v = y * n, vn; v < (y + 1) * n; v = vn) {
        vn = (v / side + 1) * side, vn = vn < (y + 1) * n ? vn : (y + 1) * n;
        for (int u = x * n, un; u < (x + 1) * n; u = un) {
          un = (u / side + 1) * side, un = un < (x + 1) * n ? un : (x + 1) * n;
          uint16_t c = from[v / side * n + u / side];
          uint32_t part = (uint32_t)((vn - v) * (un - u));
          r += (c >> 11) * part, g += (c >> 5 & 63) * part, b += (c & 31) * part, sum += part;
        }
      }
      int in = inside(x, y, side), out = 16 - in;
      r = (r + sum / 2) / sum, g = (g + sum / 2) / sum, b = (b + sum / 2) / sum;
      r = (r * in + (under >> 11) * out + 8) / 16, g = (g * in + (under >> 5 & 63) * out + 8) / 16, b = (b * in + (under & 31) * out + 8) / 16;
      px[y * side + x] = (uint16_t)(r << 11 | g << 5 | b);
    }
  int k = s->picture_next++ % PICTURES;
  if (s->picture[k].px) pk_port_big_free(s->picture[k].px);
  s->picture[k].px = px, s->picture[k].side = side, s->picture[k].under = under;
  return px;
}
static void slot_free(slot_t *s) {
  for (int k = 0; k < PICTURES; k++)
    if (s->picture[k].px) pk_port_big_free(s->picture[k].px);
  pk_port_big_free(s);
}

// A .wav as tools/plugin.py lets in: the plain 44 bytes of head, 16-bit mono at PK_CLIP_RATE.
static bool clip_of(const slot_t *s, const char *name, pk_clip_t *out) {
  const pk_part_t *p = part(s, PK_PART_ASSET, name);
  if (!p || p->size < 44) return false;
  const uint8_t *b = body(s, p);
  uint32_t rate, len;
  uint16_t kind[2];
  memcpy(kind, b + 20, 4), memcpy(&rate, b + 24, 4), memcpy(&len, b + 40, 4);
  if (memcmp(b, "RIFF", 4) || memcmp(b + 8, "WAVEfmt ", 8) || memcmp(b + 36, "data", 4) || kind[0] != 1 || kind[1] != 1 ||
      b[34] != 16 || rate != PK_CLIP_RATE || len > p->size - 44)
    return false;
  *out = (pk_clip_t){(const int16_t *)(b + 44), len / 2, p->name};
  return true;
}

static size_t taken_by(const pk_package_t *h) {  // in the area, whole steps
  return (h->size + h->tail + PK_PACKAGE_STEP - 1) / PK_PACKAGE_STEP * PK_PACKAGE_STEP;
}

// The first free place for `size` bytes, as if `without` were not there; -1 when none. Also what is free, and the most
// in one piece.
static long place(size_t size, const char *without, size_t *free, size_t *largest) {
  long at = -1;
  size_t start = 0, sum = 0, most = 0;
  for (size_t p = 0;;) {
    const pk_package_t *h = p + sizeof(pk_package_t) <= all.area_size ? head_at(p) : NULL;
    bool end = p + sizeof(pk_package_t) > all.area_size;
    size_t held = h || end ? 0 : pk_rec_holds(p);
    if (held) {  // a recording that waits for the internet: as taken as by a package
      size_t gap = p - start;
      sum += gap, most = gap > most ? gap : most;
      if (at < 0 && gap >= size) at = (long)start;
      start = p = held;
      continue;
    }
    if (!h && !end) {
      p += PK_PACKAGE_STEP;
      continue;
    }
    if (h && without && !strcmp(h->id, without)) {
      p += taken_by(h);
      continue;
    }
    size_t gap = (end ? all.area_size : p) - start;
    sum += gap, most = gap > most ? gap : most;
    if (at < 0 && gap >= size) at = (long)start;
    if (end) break;
    start = p += taken_by(h);
  }
  if (free) *free = sum;
  if (largest) *largest = most;
  return at;
}

static void state_key(const slot_t *s, char what, char out[16]) { snprintf(out, 16, "%s.%c", s->key, what); }

// The signature is checked once for each package and the answer kept with its checksum: all of a big one takes a while.
static bool check_sign(const slot_t *s) {
  const pk_package_t *h = s->head;
  if (h->tail != sizeof(pk_signature_t)) return false;
  char key[16], was[12], now[12];
  state_key(s, 's', key), snprintf(now, sizeof now, "%08lx", (unsigned long)h->crc);
  if (pk_port_kv_get(key, was, sizeof was) && !strcmp(was, now)) return true;
  pk_signature_t sign;
  memcpy(&sign, (const uint8_t *)h + h->size, sizeof sign);
  if (sign.magic != PK_SIGNATURE_MAGIC || memcmp(sign.key, PK_SIGNING_KEY, sizeof sign.key)) return false;
  pk_sha256_t sha;
  uint8_t hash[32];
  pk_sha256_init(&sha), pk_sha256_update(&sha, h, h->size), pk_sha256_raw(&sha, hash);
  if (!pk_port_verify(hash, sign.rs, PK_SIGNING_KEY)) return false;
  // Every part is what the head says, so the head's checksum is enough from now on.
  for (int i = 0; i < h->entries; i++)
    if (crc32(0, body(s, &s->parts[i]), s->parts[i].size) != s->parts[i].crc) return false;
  pk_port_kv_set(key, now);
  return true;
}

// What the person allowed: the permissions, in hex, and whether it was signed ("s") when they did.
static bool allowed_before(const slot_t *s) {
  char key[16], v[16];
  unsigned long can;
  char sign;
  state_key(s, 'a', key);
  if (!pk_port_kv_get(key, v, sizeof v) || sscanf(v, "%lx%c", &can, &sign) != 2) return false;
  return !(s->can & ~(uint32_t)can) && (sign != 's' || s->sign);
}

static void allowed_now(const slot_t *s) {
  char key[16], v[16];
  state_key(s, 'a', key), snprintf(v, sizeof v, "%lx%c", (unsigned long)s->can, s->sign ? 's' : 'n');
  pk_port_kv_set(key, v);
}

static slot_t *slot_make(size_t at, const pk_package_t *h) {
  slot_t *s = pk_port_big(sizeof *s);
  if (!s) return NULL;
  s->head = h, s->parts = (const pk_part_t *)(h + 1), s->at = at;
  snprintf(s->key, sizeof s->key, "g%08lx", (unsigned long)crc32(0, h->id, strlen(h->id)));
  take_icon(s);
  for (int i = 0; i < h->entries; i++) {
    if (s->parts[i].kind != PK_PART_PERMISSION) continue;
    int c = 0;
    while (c < PK_CANS && strcmp(pk_can_info[c].name, s->parts[i].name)) c++;
    if (c < PK_CANS) s->can |= 1u << c;
    else s->newer = true;
  }
  s->sign = check_sign(s);
  return s;
}

static bool slot_add(slot_t *s) {
  if (!s || all.count == PK_PLUGINS_MAX) return false;
  if (all.count == all.room) {
    int room = all.room ? all.room * 2 : 8;
    slot_t **more = pk_port_big((size_t)room * sizeof *more);
    if (!more) return false;
    if (all.slot) memcpy(more, all.slot, (size_t)all.count * sizeof *more), pk_port_big_free(all.slot);
    all.slot = more, all.room = room;
  }
  all.slot[all.count++] = s;
  return true;
}

static void find(void) {
  for (size_t at = 0; at + sizeof(pk_package_t) <= all.area_size;) {
    const pk_package_t *h = head_at(at);
    if (!h) {
      at += PK_PACKAGE_STEP;
      continue;
    }
    if (!slot_add(slot_make(at, h))) return;
    at += taken_by(h);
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
  if (!strcmp(p->name, PK_CODE_LUA)) {
    if (engine && engine->init(&api)) s->plugin = engine;
    else s->why = TX_PLUGIN_NEW;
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
  s->code = NULL, s->plugin = NULL, s->script = NULL, s->blocks = NULL, s->used = 0, s->late = 0, s->slow = false;
  s->ask = PK_ASK_NOTHING;
  memset(s->sound, 0, sizeof s->sound), s->busy = false;
}

const char *pk_plugins_source(size_t *size) {
  const pk_part_t *p = part(cur, PK_PART_CODE, PK_CODE_LUA);
  *size = p ? p->size : 0;
  return p ? (const char *)body(cur, p) : NULL;
}

static void save(slot_t *s) {
  if (!s->keep_at) return;
  char key[16];
  keep_key(s, key);
  pk_port_blob_set(key, s->keep, s->keep_len);
  s->keep_at = 0;
}

// Every part is as it was made.
static bool intact(slot_t *s) {
  for (int i = 0; !s->whole && i < s->head->entries; i++)
    if (crc32(0, body(s, &s->parts[i]), s->parts[i].size) != s->parts[i].crc) return false;
  return s->whole = true;
}

// Whether it can run here at all.
static bool fits(slot_t *s) {
  const pk_package_t *h = s->head;
  s->why = TX_NONE;
  if (h->chip != pk_port_plugin_chip() && !(engine && h->chip == PK_CHIP_ANY)) s->why = TX_PLUGIN_CHIP;
  else if ((int)h->api_major - PK_API_MAJOR < 0) s->why = TX_PLUGIN_OLD;
  else if (h->api_major > PK_API_MAJOR || h->api_minor > PK_API_MINOR || s->newer) s->why = TX_PLUGIN_NEW;
  if (s->why) s->state = PK_PLUGIN_FAILED;
  return !s->why;
}

// Into the memory, and started. On when it worked; else failed, and why.
static void load(slot_t *s) {
  if (s->plugin || !fits(s)) return;
  s->state = PK_PLUGIN_FAILED;
  if (!intact(s)) s->why = TX_PLUGIN_DAMAGED;
  if (s->why) return;
  char key[16];
  keep_key(s, key);
  s->keep_len = pk_port_blob_get(key, s->keep, sizeof s->keep), s->keep_at = 0;
  if (!guarded(s, run_load, s)) return;
  if (!s->plugin) return unload(s);
  s->state = PK_PLUGIN_ON;
  give(s, (pk_event_t){.kind = PK_EV_START});
}

static bool can(const slot_t *s, pk_can_t what) { return s && s->can >> what & 1; }

// On: with the apps. The code comes when it is opened, or now if it may run closed.
static void turn_on(slot_t *s) {
  if (!fits(s)) return;
  s->state = PK_PLUGIN_ON;
  if (can(s, PK_CAN_BACKGROUND_RUN)) load(s);
}

// Out of the memory; it stays on.
static void rest(slot_t *s) {
  if (!s->plugin) return;
  give(s, (pk_event_t){.kind = PK_EV_STOP});
  save(s);
  unload(s);
}

static void stop(slot_t *s) {
  rest(s);
  if (!all.dead && s->state == PK_PLUGIN_ON) s->state = PK_PLUGIN_OFF;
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

void *pk_plugins_memory(void *p, size_t had, size_t want) {
  void *q = NULL;
  if (want) {
    if (p && want <= had) return cur->used -= had - want, p;
    if (want - had > cur->head->ram_kb * 1024u - cur->used || !(q = pk_port_big(want))) return NULL;
    if (p) memcpy(q, p, had);
  }
  if (p) pk_port_big_free(p);
  cur->used += want - had;
  return q;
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

// Without the permission nothing happens, and the console says which one is missing.
static bool may(pk_can_t what) {
  if (can(cur, what)) return true;
  printf("PLUGIN %s: it did not ask for %s\n", cur ? cur->head->id : "?", pk_can_info[what].name);
  return false;
}

static bool a_ask(const void *data, size_t len) {
  return may(PK_CAN_MESSAGES_SEND) && pk_ask_start(cur->head->id, data, len);
}

static bool a_allowed(const char *name) {
  for (int i = 0; name && i < PK_CANS; i++)
    if (!strcmp(pk_can_info[i].name, name)) return can(cur, i);
  return false;
}

static bool a_motion(pk_motion_t *out) {
  int16_t v[3];
  if (!out || !may(PK_CAN_MOTION_READ) || !pk_port_motion(v)) return false;
  *out = (pk_motion_t){v[0], v[1], v[2]};
  return true;
}

static const pk_plugins_screen_t *does;  // the screen's half (ui.c)
static int number(const slot_t *s) {
  int i = 0;
  while (i < all.count && all.slot[i] != s) i++;
  return i;
}
int pk_plugins_now(void) { return cur ? number(cur) : -1; }

static bool a_notice(const char *title, const char *text) {
  if (!title || !title[0] || !may(PK_CAN_NOTICES_SHOW)) return false;
  const char *name = say(cur, "name");
  return does->notice(number(cur), name ? name : cur->head->name, &(pk_notice_t){.title = title, .text = text});
}
static bool a_notify(const pk_notice_t *n) {
  if (!n || !n->title || !n->title[0] || n->kind > PK_NOTICE_ASK || !may(PK_CAN_NOTICES_SHOW)) return false;
  const char *name = say(cur, "name");
  return does->notice(number(cur), name ? name : cur->head->name, n);
}
static void a_notice_over(const char *id) {
  if (cur && id && id[0]) does->notice_over(number(cur), id);
}

static bool a_show(uint16_t screen) {
  pk_show_t is = may(PK_CAN_NOTICES_SHOW) ? does->show(number(cur), screen) : PK_SHOW_NO;
  if (is == PK_SHOW_COMES) cur->ask = PK_ASK_SHOW, cur->ask_screen = screen;
  return is != PK_SHOW_NO;
}
static void a_pages(uint16_t screen, int count, int at) {
  if (cur) does->pages(number(cur), screen, count, at);
}
static void a_listen(bool on) {
  if (cur && (!on || may(PK_CAN_TALK_ANSWER))) does->listen(number(cur), on);
}
static bool a_say_as(const char *text, const char *who) {
  if (!text || !text[0] || !may(PK_CAN_VOICE_PLAY)) return false;
  // It goes in an address: anything else than an id is as nobody, in the usual voice.
  char as[80] = "";
  size_t n = who ? strspn(who, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-") : 0;
  if (n && n <= 40 && !who[n]) snprintf(as, sizeof as, "%s/%s", cur->head->id, who);
  return does->say(number(cur), text, as);
}
static bool a_say(const char *text) { return a_say_as(text, NULL); }
static void a_hush(void) {
  if (cur) does->hush(number(cur));
}
static void a_voice(pk_voice_t *out) {
  if (!out) return;
  *out = (pk_voice_t){0};
  if (cur) does->voice(number(cur), out);
}

static void a_busy(bool on) {
  if (cur) cur->busy = on;
}

static void a_redraw(void) { all.rev++; }
static void a_redraw_rows(int16_t y, int16_t h) {
  if (h <= 0) return;
  if (all.rows_y1 <= all.rows_y0) all.rows_y0 = y, all.rows_y1 = y + h;
  if (y < all.rows_y0) all.rows_y0 = y;
  if (y + h > all.rows_y1) all.rows_y1 = y + h;
}
bool pk_plugins_rows(int *y0, int *y1) {
  *y0 = all.rows_y0, *y1 = all.rows_y1;
  all.rows_y0 = all.rows_y1 = 0;
  return *y1 > *y0;
}
static void a_push(uint16_t screen) {
  if (cur) cur->ask = PK_ASK_PUSH, cur->ask_screen = screen;
}
static void a_pop(void) {
  if (cur) cur->ask = PK_ASK_POP;
}

static bool a_play(const char *asset) {
  pk_clip_t c;
  return cur && asset && clip_of(cur, asset, &c) && does->play(number(cur), &c, cur->ask == PK_ASK_SHOW);
}
static void a_sound_for(pk_when_t when, const char *asset) {
  if (!cur || (unsigned)when >= PK_WHENS) return;
  pk_clip_t c = {0};
  bool own = asset && (!asset[0] || clip_of(cur, asset, &c));
  cur->sound[when].own = own, cur->sound[when].clip = c;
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

// What a plugin found in the flash does now: asks, stays off, says why it failed, or is on.
static void settle(int i) {
  slot_t *s = all.slot[i];
  char state[8];
  bool has = pk_port_kv_get(s->key, state, sizeof state) && state[0];
  if (!allowed_before(s)) {
    if (fits(s)) s->state = PK_PLUGIN_ASKS;
  } else if (!has) {
    turn_on(s);
  } else if (!strcmp(state, "off")) {
    s->state = PK_PLUGIN_OFF;
  } else {
    s->state = PK_PLUGIN_FAILED, s->why = state[0] == 'h' ? TX_PLUGIN_HUNG : TX_PLUGIN_BROKE;
    // "!": the person has not seen it yet; it is shown once.
    if (state[strlen(state) - 1] == '!') all.broke = i, remember(s, state[0] == 'h' ? "hung" : "broke");
  }
  printf("PLUGIN %s %s: %s, %s\n", s->head->id, s->head->version, s->sign ? "signed" : "not signed",
         s->state == PK_PLUGIN_ON ? "on" : s->state == PK_PLUGIN_OFF ? "off" : s->state == PK_PLUGIN_ASKS ? "asks"
         : pk_texts[PK_LANG_EN][s->why]);
}

static void load_all(void) {
  for (int i = 0; i < all.count; i++) settle(i);
}

uint32_t pk_picture;
bool pk_script_takes;
void pk_plugins_fade(int y, int h) {
  if (does->fade) does->fade(y, h);
}
bool pk_plugins_drag(int i, pk_event_t ev) {
  ev.kind = PK_EV_DRAG, pk_script_takes = false;
  pk_plugins_send(i, ev);  // a plugin in C does not know it, and does nothing
  return pk_script_takes;
}
void pk_plugins_lens(int x, int y, int scale, int fade) {
  if (does->lens) does->lens(x, y, scale, fade);
}
void pk_plugins_device(pk_device_t *out) {
  static int8_t moves = -1;  // the sensor is asked once: a plugin may call this for each picture
  int16_t xyz[3];
  if (moves < 0) moves = pk_port_motion(xyz);
  *out = (pk_device_t){.board = "", .version = "", .battery = -1};
  if (does->device) does->device(out);
  out->motion = moves;
  out->ram = cur->head->ram_kb * 1024u, out->ram_used = cur->used;
}

void pk_plugins_start(const pk_api_t *screen, const pk_plugins_screen_t *screen_does) {
  memset(&all, 0, sizeof all), cur = NULL;
  does = screen_does;
  if (!pk_port_kv_get(HOME_KEY, all.home, sizeof all.home)) all.home[0] = 0;
  api = *screen;
  api.major = PK_API_MAJOR, api.minor = PK_API_MINOR;
  api.log = a_log, api.now_ms = now_ms, api.random = pk_port_random, api.alloc = a_alloc, api.free = a_free;
  api.get = a_get, api.set = a_set, api.timer = a_timer, api.timer_stop = a_timer_stop, api.t = a_t;
  api.language = a_language, api.asset = a_asset, api.redraw = a_redraw, api.push = a_push, api.pop = a_pop;
  api.provide = a_provide, api.capability = a_capability, api.ask = a_ask;
  api.allowed = a_allowed, api.motion = a_motion, api.notice = a_notice, api.notify = a_notify, api.notice_over = a_notice_over, api.busy = a_busy;
  api.show = a_show, api.pages = a_pages, api.listen = a_listen, api.say = a_say, api.say_as = a_say_as, api.hush = a_hush, api.voice = a_voice;
  api.redraw_rows = a_redraw_rows;
  api.play = a_play, api.sound_for = a_sound_for;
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
                            .size = s->head->size, .state = s->state, .why = s->why, .slow = s->slow, .icon = &s->icon,
                            .author = s->head->author, .is_signed = s->sign, .can = s->can, .loaded = s->plugin != NULL};
  out->size += s->head->tail;
  const pk_part_t *code = s->plugin ? part(s, PK_PART_CODE, NULL) : NULL;
  if (code) out->memory = code->size + (uint32_t)s->used;
  return true;
}

void pk_plugins_turn(int i, bool on) {
  if (i < 0 || i >= all.count || all.dead || all.waiting) return;
  slot_t *s = all.slot[i];
  if (on == (s->state == PK_PLUGIN_ON)) return;
  if (on) {
    if (!allowed_before(s)) return;
    remember(s, "");
    turn_on(s);
  } else {
    stop(s);
    if (!all.dead) remember(s, "off");
  }
}

static void erase(slot_t *s) { pk_port_plugin_erase(s->at, SECTOR); }  // the head: the rest is free from here on

void pk_plugins_remove(int i) {
  if (i < 0 || i >= all.count) return;
  slot_t *s = all.slot[i];
  stop(s);
  if (all.dead) return;
  char key[16];
  keep_key(s, key), pk_port_blob_set(key, NULL, 0);
  state_key(s, 'a', key), pk_port_kv_set(key, "");
  state_key(s, 's', key), pk_port_kv_set(key, "");
  remember(s, "");
  erase(s);
  slot_free(s);
  all.count--;
  for (int k = i; k < all.count; k++) all.slot[k] = all.slot[k + 1];
}

void pk_plugins_answer(int i, bool allow) {
  if (i < 0 || i >= all.count || all.slot[i]->state != PK_PLUGIN_ASKS) return;
  slot_t *s = all.slot[i];
  if (!allow) return pk_plugins_remove(i);
  allowed_now(s);
  settle(i);
  if (s->state == PK_PLUGIN_ON && !intact(s)) s->state = PK_PLUGIN_FAILED, s->why = TX_PLUGIN_DAMAGED;  // told now, not later
}

int pk_plugins_asks(void) {
  for (int i = 0; i < all.count; i++)
    if (all.slot[i]->state == PK_PLUGIN_ASKS && !all.slot[i]->told) return all.slot[i]->told = true, i;
  return -1;
}

int pk_plugins_find(const char *id) {
  for (int i = 0; i < all.count; i++)
    if (!strcmp(all.slot[i]->head->id, id)) return i;
  return -1;
}

int pk_plugins_home(void) {
  int i = all.home[0] ? pk_plugins_find(all.home) : -1;
  return i >= 0 && all.slot[i]->state == PK_PLUGIN_ON && can(all.slot[i], PK_CAN_HOME_REPLACE) ? i : -1;
}
void pk_plugins_home_set(int i) {
  snprintf(all.home, sizeof all.home, "%s", i >= 0 && i < all.count ? all.slot[i]->head->id : "");
  pk_port_kv_set(HOME_KEY, all.home);
}

bool pk_plugins_busy(int i) { return i >= 0 && i < all.count && all.slot[i]->busy; }
bool pk_plugins_sound(int i, pk_when_t when, pk_clip_t *out) {
  if (i < 0 || i >= all.count || !all.slot[i]->sound[when].own) return false;
  *out = all.slot[i]->sound[when].clip;
  return true;
}

bool pk_plugins_can(int i, pk_can_t what) { return i >= 0 && i < all.count && can(all.slot[i], what); }

bool pk_plugins_open(int i) {
  if (i < 0 || i >= all.count || all.dead || all.slot[i]->state != PK_PLUGIN_ON) return false;
  load(all.slot[i]);
  return all.slot[i]->plugin != NULL;
}

void pk_plugins_close(int i) {
  if (i >= 0 && i < all.count && !all.dead && !can(all.slot[i], PK_CAN_BACKGROUND_RUN)) rest(all.slot[i]);
}

bool pk_plugins_message(int i, const char *data, size_t len) {
  if (!pk_plugins_can(i, PK_CAN_MESSAGES_RECEIVE)) return false;
  bool was = all.slot[i]->plugin != NULL;
  if (!pk_plugins_open(i)) return false;
  give(all.slot[i], (pk_event_t){.kind = PK_EV_MESSAGE, .data = data, .len = len});
  if (!was && all.slot[i]->ask != PK_ASK_SHOW) pk_plugins_close(i);
  return !all.dead;
}

bool pk_plugins_noticed(int i, const char *id, int what) {
  if (i < 0 || i >= all.count) return false;
  bool was = all.slot[i]->plugin != NULL;
  if (!pk_plugins_open(i)) return false;
  give(all.slot[i], (pk_event_t){.kind = PK_EV_NOTICE, .id = (uint16_t)what, .data = id, .len = strlen(id)});
  if (what && !was && all.slot[i]->ask != PK_ASK_SHOW) pk_plugins_close(i);  // 0: its screen comes next
  return !all.dead;
}

void pk_plugins_room(size_t *free, size_t *largest, size_t *total) {
  *total = all.area_size, *free = *largest = 0;
  if (all.area) place(1, NULL, free, largest);
}

void pk_plugins_taken(size_t block, bool *taken, int n) {
  for (int i = 0; i < n; i++) taken[i] = !all.area;
  for (size_t p = 0; all.area && p + sizeof(pk_package_t) <= all.area_size;) {
    const pk_package_t *h = head_at(p);
    size_t end = p + (h ? taken_by(h) : PK_PACKAGE_STEP);
    for (size_t b = p / block; h && b * block < end && b < (size_t)n; b++) taken[b] = true;
    p = end;
  }
}

// ---------------------------------------------------------------- a package that comes from the internet

static struct { size_t at, size, got; char id[24]; uint8_t *first; } put;  // `first`: the head's sector, written last

// Whether the screen's task did what was asked of it.
static bool wait_settled(void) {
  all.settled = false;
  for (int i = 0; i < 100 && !all.settled; i++) pk_port_sleep_ms(50);
  return all.settled;
}

static void ask_out(const char *id, bool forget) {
  pk_port_cloud_lock();
  all.forget = forget, snprintf(all.evict, sizeof all.evict, "%s", id);
  pk_port_cloud_unlock();
}

bool pk_plugins_drop(const char *id) {
  ask_out(id, true);
  return wait_settled();
}

bool pk_plugins_put_begin(const char *id, size_t size, pk_note_t *why) {
  size_t most = 0, free;
  pk_port_big_free(put.first), memset(&put, 0, sizeof put);
  snprintf(put.id, sizeof put.id, "%s", id), put.size = size;
  long at = all.area ? place(size, NULL, NULL, NULL) : -1;
  if (at < 0 && all.area && (at = place(size, id, &free, &most)) >= 0) {
    // Only without the version before: the screen's task stops it and takes it out.
    ask_out(id, false);
    if (!wait_settled()) at = -1;
  }
  if (at < 0) {
    pk_note(why, TX_PLUGIN_NO_ROOM, PK_NUM((int)((size - most + 1023) / 1024)));
    return false;
  }
  put.at = (size_t)at, put.first = pk_port_big(SECTOR);
  if (!put.first) pk_note_plain(why, TX_PLUGIN_NO_MEMORY);
  return put.first != NULL;
}

bool pk_plugins_put(const uint8_t *data, size_t len, pk_note_t *why) {
  if (!put.first || len > put.size - put.got) return pk_note_plain(why, TX_PLUGIN_DAMAGED), false;
  while (len) {
    size_t in = put.got % SECTOR, n = SECTOR - in < len ? SECTOR - in : len;
    if (put.got < SECTOR) {
      memcpy(put.first + in, data, n);
    } else {
      if ((!in && !pk_port_plugin_erase(put.at + put.got, SECTOR)) || !pk_port_plugin_write(put.at + put.got, data, n))
        return pk_note_plain(why, TX_PLUGIN_NOT_WRITTEN), false;
    }
    put.got += n, data += n, len -= n;
  }
  return true;
}

bool pk_plugins_put_end(bool allowed, pk_note_t *why) {
  const pk_package_t *h = (const pk_package_t *)put.first;
  size_t head = put.size < SECTOR ? put.size : SECTOR;
  bool ok = h && put.got == put.size && pk_port_plugin_erase(put.at, SECTOR), wrote = ok;
  ok = ok && h->magic == PK_PACKAGE_MAGIC && h->size <= put.size && h->tail <= put.size - h->size &&
       h->size + h->tail == put.size && !strncmp(h->id, put.id, sizeof h->id);
  for (size_t p = SECTOR; ok && p < put.size; p += SECTOR) ok = *(const uint32_t *)(all.area + put.at + p) != PK_PACKAGE_MAGIC;
  if (ok) wrote = pk_port_plugin_write(put.at, h, head);
  const pk_package_t *there = ok && wrote ? head_at(put.at) : NULL;
  for (int i = 0; there && i < there->entries; i++) {
    const pk_part_t *p = (const pk_part_t *)(there + 1) + i;
    if (crc32(0, (const uint8_t *)there + p->offset, p->size) != p->crc) there = NULL;
  }
  pk_port_big_free(put.first), put.first = NULL;
  if (!there) {
    if (wrote) pk_port_plugin_erase(put.at, SECTOR);
    pk_note_plain(why, wrote ? TX_PLUGIN_DAMAGED : TX_PLUGIN_NOT_WRITTEN);
    return false;
  }
  all.arrived_allowed = allowed, all.arrived = put.at + 1;
  wait_settled();  // so the dashboard is told with it in the list; a new firmware on trial makes it wait longer
  return true;
}

// In the screen's task: the new one takes its place in the list, that of the version before when there was one.
static void take_arrived(void) {
  size_t at = all.arrived - 1;
  all.arrived = 0;
  slot_t *s = slot_make(at, (const pk_package_t *)(all.area + at));
  if (!s) return;
  int i = pk_plugins_find(s->head->id);
  char state[8];
  // The version before froze or broke: this one has its own chance.
  if (pk_port_kv_get(s->key, state, sizeof state) && strcmp(state, "off")) remember(s, "");
  if (i >= 0) {
    rest(all.slot[i]);
    if (all.dead) return;
    erase(all.slot[i]), pk_port_big_free(all.slot[i]);
    all.slot[i] = s;
  } else {
    if (!slot_add(s)) return pk_port_big_free(s);
    i = all.count - 1;
  }
  if (all.arrived_allowed && s->sign) allowed_now(s);
  settle(i), all.rev++;
}

static void evict(void) {
  int i = pk_plugins_find(all.evict);
  if (i >= 0 && all.forget) {
    pk_plugins_remove(i);
    if (all.dead) return;
  } else if (i >= 0) {
    rest(all.slot[i]);
    if (all.dead) return;
    erase(all.slot[i]), pk_port_big_free(all.slot[i]);
    all.count--;
    for (int k = i; k < all.count; k++) all.slot[k] = all.slot[k + 1];
  }
  all.rev++;
  pk_port_cloud_lock(), all.evict[0] = 0, pk_port_cloud_unlock();
}

// ---------------------------------------------------------------- what the dashboard is told

size_t pk_json_put(char *out, size_t room, const char *text) {
  size_t n = 0;
  for (size_t len; *text; text += len) {
    for (len = 1; (text[len] & 0xC0) == 0x80;) len++;
    if ((uint8_t)*text < ' ') continue;
    bool slash = *text == '"' || *text == '\\';
    if (n + len + slash >= room) break;
    if (slash) out[n++] = '\\';
    memcpy(out + n, text, len), n += len;
  }
  if (room) out[n] = 0;
  return n;
}

static void write_text(void) {
  static const char *const STATE[] = {"off", "on", "failed", "asks"};
  size_t room = 128 + (size_t)all.count * 256, n, free, largest, total;
  char *t = pk_port_big(room);
  if (!t) return;
  pk_plugins_room(&free, &largest, &total);
  n = (size_t)snprintf(t, room, "\"chip\":%d,\"api\":[%d,%d],\"free\":%u,\"largest\":%u,\"list\":[", pk_port_plugin_chip(),
                       PK_API_MAJOR, PK_API_MINOR, (unsigned)free, (unsigned)largest);
  for (int i = 0; i < all.count; i++) {
    pk_plugin_info_t p;
    char name[80], version[34];
    pk_plugins_get(i, &p);
    pk_json_put(name, sizeof name, p.name), pk_json_put(version, sizeof version, p.version);
    n += (size_t)snprintf(t + n, room - n, "%s{\"id\":\"%s\",\"version\":\"%s\",\"name\":\"%s\",\"state\":\"%s\",\"signed\":%s,\"size\":%u}",
                          i ? "," : "", p.id, version, name, STATE[p.state], p.is_signed ? "true" : "false", (unsigned)p.size);
  }
  snprintf(t + n, room - n, "]");
  pk_port_cloud_lock();
  char *was = all.text;
  all.text = t, all.text_rev++;
  pk_port_cloud_unlock();
  pk_port_big_free(was);
}

char *pk_plugins_text(uint32_t *rev) {
  char *out = NULL;
  pk_port_cloud_lock();
  if (all.text && all.text_rev != *rev) {
    size_t n = strlen(all.text) + 1;
    out = pk_port_big(n);
    if (out) memcpy(out, all.text, n), *rev = all.text_rev;
  }
  pk_port_cloud_unlock();
  return out;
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
  if (all.arrived && !all.waiting && !all.dead) take_arrived();
  if (all.evict[0] && !all.dead) evict();
  pk_answer_t a;
  if (!all.dead && pk_ask_answer(&a)) {
    for (int i = 0; i < all.count; i++)
      if (!strcmp(all.slot[i]->head->id, a.id))
        give(all.slot[i], (pk_event_t){.kind = PK_EV_ANSWER, .id = !a.ok, .data = a.data, .len = a.len});
    pk_ask_done();
  }
  // From its platform. For one that is off, not allowed to or not here any more it is only let go.
  pk_platform_event_t e;
  if (!all.dead && !all.waiting && pk_cloud_event(&e)) {
    pk_plugins_message(pk_plugins_find(e.plugin), e.data, e.len);
    if (!all.dead) pk_cloud_event_done();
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
  // What the dashboard is told follows what is here: a sum of it shows when it changed.
  uint32_t now_is = (uint32_t)pk_language() + 1;
  for (int i = 0; i < all.count; i++) now_is = (now_is * 31 + all.slot[i]->head->crc) * 31 + all.slot[i]->state;
  if (now_is != all.seen && !all.waiting && !all.dead) all.seen = now_is, write_text();
  if (!all.arrived && !all.evict[0]) all.settled = true;
  return all.rev;
}
