// The plugins' half of pockon/port.h for the tests on the computer: the plugin area and the settings in memory, and
// "code" that is the name of a function compiled into the test. A hang and a crash are played, not real.
#pragma once
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "pockon/ask.h"
#include "pockon/cloud.h"
#include "pockon/package.h"
#include "pockon/plugins.h"
#include "pockon/port.h"
#include "pockon/sha256.h"
#include "pockon/signing_key.h"

#ifndef T_AREA
#define T_AREA 40  // steps of flash for packages; a test with a bigger one says so before this file
#endif
static _Alignas(16) uint8_t area[T_AREA * PK_PACKAGE_STEP];
static struct { char key[16]; uint8_t v[600]; size_t len; } kv[64];
static int64_t clock_us;
static bool restarted, hangs, trial;  // `hangs`: the next event does not return in time
static char crashed[24];
static int event_us, blob_writes;     // how long each event takes
typedef struct { const char *name; int (*entry)(int, char **); } t_code_t;
static const t_code_t *t_code;        // the test's, up to one without a name

static uint32_t t_crc(uint32_t c, const void *d, size_t n) {
  const uint8_t *p = d;
  for (c = ~c; n--;) {
    c ^= *p++;
    for (int k = 0; k < 8; k++) c = c >> 1 ^ (c & 1 ? 0xedb88320 : 0);
  }
  return ~c;
}

const uint8_t *pk_port_plugin_area(size_t *size) { return *size = sizeof area, area; }
bool pk_port_plugin_erase(size_t at, size_t len) { return memset(area + at, 0xFF, len), true; }
bool pk_port_plugin_write(size_t at, const void *data, size_t len) {
  for (size_t i = 0; i < len; i++)
    if (area[at + i] != 0xFF) return false;  // it was not erased
  return memcpy(area + at, data, len), true;
}
static size_t t_held;  // a recording is there, one step long
size_t pk_rec_holds(size_t at) { return t_held && at >= t_held && at < t_held + PK_PACKAGE_STEP ? t_held + PK_PACKAGE_STEP : 0; }
// A signature is good when it repeats the hash: the real one is checked by the simulator and by tools/test_plugin.py.
bool pk_port_verify(const uint8_t hash[32], const uint8_t rs[64], const uint8_t xy[64]) { return (void)xy, !memcmp(hash, rs, 32); }
static bool no_motion;
bool pk_port_motion(int16_t v[3]) { return v[0] = 120, v[1] = -70, v[2] = 990, !no_motion; }
void pk_port_memory(pk_memory_t *in, pk_memory_t *big) { *in = (pk_memory_t){88 << 10, 342 << 10}, *big = (pk_memory_t){6300 << 10, 8 << 20}; }
void pk_port_cloud_lock(void) {}
void pk_port_cloud_unlock(void) {}
static void (*t_sleep)(void);  // what the screen's task does meanwhile
void pk_port_sleep_ms(uint32_t ms) { if (t_sleep) t_sleep(); clock_us += ms * 1000LL; }
uint16_t pk_port_plugin_chip(void) { return PK_CHIP_HOST; }
void *pk_port_plugin_load(const uint8_t *elf, size_t size, int (**entry)(int, char **), pk_note_t *why) {
  for (int i = 0; t_code[i].name; i++)
    if (strlen(t_code[i].name) == size && !memcmp(t_code[i].name, elf, size)) return *entry = t_code[i].entry, malloc(1);
  pk_note_plain(why, TX_PLUGIN_NO_MEMORY);
  return NULL;
}
void pk_port_plugin_unload(void *code) { free(code); }
bool pk_port_plugin_run(void (*fn)(void *), void *arg, uint32_t ms, const char *id) {
  (void)ms, (void)id;
  if (hangs) return hangs = false;
  fn(arg);
  clock_us += event_us;
  return true;
}
bool pk_port_plugin_crashed(char *id, size_t len) { return snprintf(id, len, "%s", crashed), crashed[0]; }
static int slot_of(const char *key, bool make) {
  int room = -1;
  for (int i = 0; i < 64; i++) {
    if (!strcmp(kv[i].key, key)) return i;
    if (!kv[i].key[0] && room < 0) room = i;
  }
  if (make) snprintf(kv[room].key, sizeof kv[room].key, "%s", key);
  return make ? room : -1;
}
size_t pk_port_blob_get(const char *key, void *out, size_t len) {
  int i = slot_of(key, false);
  if (i < 0 || kv[i].len > len) return 0;
  return memcpy(out, kv[i].v, kv[i].len), kv[i].len;
}
void pk_port_blob_set(const char *key, const void *data, size_t len) {
  int i = slot_of(key, len > 0);
  blob_writes++;
  if (i < 0) return;
  if (!len) kv[i].key[0] = 0;
  else memcpy(kv[i].v, data, len), kv[i].len = len;
}
bool pk_port_kv_get(const char *key, char *out, size_t len) {
  size_t n = pk_port_blob_get(key, out, len - 1);
  out[n] = 0;
  return n;
}
void pk_port_kv_set(const char *key, const char *value) { pk_port_blob_set(key, value, value ? strlen(value) : 0); }
void *pk_port_big(size_t size) { return calloc(1, size); }
void pk_port_big_free(void *p) { free(p); }
uint32_t pk_port_random(void) { return 4; }
static int clock_step_us;  // time that goes by each time it is asked for: a plugin that works by the clock takes some
int64_t pk_port_now_us(void) { return clock_us += clock_step_us; }
void pk_port_restart(void) { restarted = true; }
bool pk_port_ota_pending(void) { return trial; }

// The service's half (src/ask.c): the test gives the answer.
static pk_answer_t t_answer;
static char t_asked[2200];
bool pk_ask_start(const char *id, const void *data, size_t len) {
  if (t_asked[0]) return false;
  return snprintf(t_asked, sizeof t_asked, "%s:%.*s", id, (int)len, (const char *)data), true;
}
bool pk_ask_answer(pk_answer_t *out) { return *out = t_answer, t_answer.data; }
void pk_ask_done(void) { t_answer.data = NULL, t_asked[0] = 0; }
void pk_ask_drop(const char *id) { (void)id; }
// And what a platform sends (src/cloud.c).
static pk_platform_event_t t_event;
bool pk_cloud_event(pk_platform_event_t *out) { return *out = t_event, t_event.plugin; }
void pk_cloud_event_done(void) { t_event.plugin = NULL; }

// Puts a package at `at`; `size` bytes in all, or as few as it needs. Returns its head, to break things in.
typedef struct { pk_part_kind_t kind; const char *name; const void *data; size_t size; } t_part_t;
static pk_package_t *t_put(size_t at, const char *id, const char *name, const t_part_t *parts, int n) {
  pk_package_t *h = (pk_package_t *)(area + at);
  pk_part_t *p = (pk_part_t *)(h + 1);
  size_t off = (sizeof *h + (size_t)n * sizeof *p + 15) & ~(size_t)15;
  *h = (pk_package_t){PK_PACKAGE_MAGIC, PK_PACKAGE_FORMAT, (uint16_t)n, 0, 0, PK_API_MAJOR, PK_API_MINOR, PK_CHIP_HOST, 4, "", "1.0.0", "", "Test", 0};
  snprintf(h->id, sizeof h->id, "%s", id), snprintf(h->name, sizeof h->name, "%s", name);
  for (int i = 0; i < n; i++) {
    p[i] = (pk_part_t){parts[i].kind, "", (uint32_t)off, (uint32_t)parts[i].size, t_crc(0, parts[i].data, parts[i].size)};
    snprintf(p[i].name, sizeof p[i].name, "%s", parts[i].name);
    memcpy(area + at + off, parts[i].data, parts[i].size);
    off = (off + parts[i].size + 15) & ~(size_t)15;
  }
  h->size = (uint32_t)off;
  return h;
}
static void t_seal(pk_package_t *h) {
  h->crc = 0;
  h->crc = t_crc(0, h, sizeof *h + h->entries * sizeof(pk_part_t));
}
// With the project's signature after it (as pk_port_verify above takes it).
static void t_sign(pk_package_t *h) {
  h->tail = sizeof(pk_signature_t), t_seal(h);
  pk_signature_t g = {.magic = PK_SIGNATURE_MAGIC};
  memcpy(g.key, PK_SIGNING_KEY, sizeof g.key);
  pk_sha256_t sha;
  pk_sha256_init(&sha), pk_sha256_update(&sha, h, h->size), pk_sha256_raw(&sha, g.rs);
  memcpy((uint8_t *)h + h->size, &g, sizeof g);
}
