// src/rec.c on the computer, with the real Opus: a microphone, a flash that keeps the rules of a real one (a write needs
// erased flash, a power cut stops it anywhere) and a service that may be away. The three tasks take turns here: while
// the microphone records, the link's and the net's run between its frames.
#include "pockon/rec.h"

#include <opus.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "pockon/cloud.h"
#include "pockon/plugins.h"
#include "pockon/port.h"

#define PLACE 65536
#define OWN 4   // places in the recorder's own area
#define SHARED 3
#define EXPECT(cond, ...) \
  ((cond) ? (void)0 : (fprintf(stderr, "test_rec: line %d: ", __LINE__), fprintf(stderr, __VA_ARGS__), fputs("\n", stderr), exit(1)))

static _Alignas(16) uint8_t own[OWN * PLACE], shared[SHARED * PLACE];
static bool package_there;             // a package takes the last of the shared places
static int64_t clock_us;
static int locked, cut = -1, erased_live;  // `cut`: writes until the power goes
static bool mic_on, online = true, mic_dead, silent_service;
static char kv[40];
static int answer = 200;               // the service's, when it is there

static bool power(void) { return cut < 0 || cut-- > 0; }
static bool put(uint8_t *at, const void *data, size_t len) {
  if (!power()) return false;
  const uint8_t *d = data;
  for (size_t i = 0; i < len; i++) EXPECT((at[i] & d[i]) == d[i], "written over what was there");
  return memcpy(at, data, len), true;
}
static bool wipe(uint8_t *at, size_t len) {
  if (!power()) return false;
  EXPECT(!locked, "erased under the lock");
  erased_live += mic_on;
  return memset(at, 0xFF, len), true;
}
const uint8_t *pk_port_rec_area(size_t *size) { return *size = sizeof own, own; }
bool pk_port_rec_erase(size_t at, size_t len) { return wipe(own + at, len); }
bool pk_port_rec_write(size_t at, const void *d, size_t len) { return put(own + at, d, len); }
const uint8_t *pk_port_plugin_area(size_t *size) { return *size = sizeof shared, shared; }
bool pk_port_plugin_erase(size_t at, size_t len) { return wipe(shared + at, len); }
bool pk_port_plugin_write(size_t at, const void *d, size_t len) { return put(shared + at, d, len); }
void pk_plugins_taken(size_t block, bool *taken, int n) {
  for (int i = 0; i < n; i++) taken[i] = package_there && (size_t)i == sizeof shared / block - 1;
}
void pk_port_talk_lock(void) { EXPECT(!locked++, "locked twice"); }
void pk_port_talk_unlock(void) { EXPECT(!--locked, "not locked"); }
void pk_port_talk_wake(void) {}
void pk_port_cloud_wake(void) {}
void pk_talk_stop(void) {}
void pk_port_sleep_ms(uint32_t ms) { clock_us += ms * 1000; }
int64_t pk_port_now_us(void) { return clock_us; }
uint32_t pk_port_random(void) { return (uint32_t)rand(); }
void *pk_port_big(size_t n) { return malloc(n); }
void pk_port_big_free(void *p) { free(p); }
bool pk_port_online(void) { return online; }
bool pk_port_kv_get(const char *k, char *out, size_t n) { return EXPECT(!strcmp(k, "rec"), "key"), snprintf(out, n, "%s", kv), kv[0]; }
void pk_port_kv_set(const char *k, const char *v) { (void)k, snprintf(kv, sizeof kv, "%s", v); }
int pk_loudness(const int16_t *pcm, int n) { return (void)pcm, (void)n, 50; }

// ---------------------------------------------------------------- the service

static struct { char id[40]; int seq[400], n; uint32_t at, ms; bool ended; } got[8];
static int gots;
static char url_now[256];
static size_t body;
bool pk_cloud_link(char *url, size_t n, const char *path, char *token, size_t tn) { return snprintf(url, n, "%s", path), snprintf(token, tn, "t"), true; }
bool pk_port_stream_open(const char *url, const char *token) {
  (void)token, EXPECT(!locked, "sent under the lock");
  body = 0;
  return snprintf(url_now, sizeof url_now, "%s", url), online && !silent_service;
}
static uint8_t sent[70000];
bool pk_port_stream_send(const uint8_t *d, size_t n) { return memcpy(sent + body, d, n), body += n, true; }
void pk_port_stream_close(void) {}
int pk_port_stream_finish(void) {
  if (answer != 200) return answer;
  char id[40];
  int seq = 0, g = 0;
  unsigned long at = 0;
  bool end = sscanf(url_now, "/api/device/rec/end?id=%39s", id) == 1;
  if (!end) EXPECT(sscanf(url_now, "/api/device/rec?id=%39[^&]&seq=%d&at=%lu", id, &seq, &at) == 3, "url %s", url_now);
  EXPECT(strlen(id) == 24, "id %s", id);
  while (g < gots && strcmp(got[g].id, id)) g++;
  if (g == gots) snprintf(got[gots++].id, sizeof got->id, "%s", id);
  EXPECT(!got[g].ended, "news of one that ended");
  if (end) return got[g].ended = true, 200;
  int frames = 0;
  for (size_t p = 0; p < body; frames++) p += 2 + (sent[p] << 8 | sent[p + 1]), EXPECT(p <= body, "a packet is cut");
  EXPECT(frames && frames <= 750 && (!got[g].n || seq == got[g].seq[got[g].n - 1] + 1) && at == got[g].ms, "part %d at %lu, after %d of %u ms", seq, at, got[g].n, got[g].ms);
  got[g].seq[got[g].n++] = seq, got[g].ms += (uint32_t)frames * 40;
  return 200;
}

// ---------------------------------------------------------------- the tasks

static bool idle(void) { return false; }
static void others(int times) {
  for (int i = 0; i < times; i++) pk_rec_keep(), pk_rec_send(idle), clock_us += 1000000;
}
static int frames_left;
static bool slow;  // the others get no turn while it records
static void (*at_end)(void);
bool pk_port_mic_open(void) { return mic_on = !mic_dead; }
void pk_port_mic_close(void) { mic_on = false; }
bool pk_port_mic_read(int16_t *pcm, int n) {
  EXPECT(!locked, "listened under the lock");
  for (int i = 0; i < n; i++) pcm[i] = (int16_t)(rand() % 6000 - 3000);  // the most Opus can be asked for
  clock_us += 40000;
  if (!--frames_left) at_end();
  else if (!slow && frames_left % 25 == 0) pk_rec_keep(), pk_rec_send(idle);
  return true;
}
static OpusEncoder *enc;
static void pause_it(void) { pk_rec_pause(true); }
static void record(int seconds, void (*end)(void)) {
  static int16_t pcm[960];
  frames_left = seconds * 25, at_end = end;
  EXPECT(pk_rec_wants(), "it does not record");
  pk_rec_take(enc, pcm);
}
static pk_rec_t now(void) {
  pk_rec_t s;
  return pk_rec_status(&s), s;
}
static void fresh(void) {
  memset(own, 0xFF, sizeof own), memset(shared, 0xFF, sizeof shared), memset(got, 0, sizeof got);
  gots = 0, kv[0] = 0, answer = 200, cut = -1, online = true, mic_dead = silent_service = slow = package_there = false;
  pk_rec_init(), pk_rec_keep();
}

int main(void) {
  int err;
  enc = opus_encoder_create(PK_TALK_RATE, 1, OPUS_APPLICATION_VOIP, &err);
  opus_encoder_ctl(enc, OPUS_SET_BITRATE(24000)), opus_encoder_ctl(enc, OPUS_SET_COMPLEXITY(0));

  // With internet: whole, in order, and then its end. The talk's bitrate comes back.
  fresh();
  EXPECT(!pk_rec_start() && pk_rec_on(), "it did not start");
  record(100, pause_it);
  EXPECT(now().state == PK_REC_PAUSED && now().seconds == 99, "paused at %d s", now().seconds);
  others(3);
  EXPECT(!got[0].ended, "ended while paused");
  pk_rec_pause(false), record(10, pk_rec_stop), others(4);
  EXPECT(gots == 1 && got[0].ended && got[0].ms > 109000 && got[0].n == 5, "arrived %u ms in %d parts", got[0].ms, got[0].n);
  EXPECT(!now().pending && !kv[0] && !pk_rec_on(), "something is left");
  opus_int32 rate;
  opus_encoder_ctl(enc, OPUS_GET_BITRATE(&rate));
  EXPECT(rate == 24000, "the talk's bitrate is %d", (int)rate);

  // Without internet: into the flash, over a restart, and all of it arrives when it is back.
  fresh(), online = false, pk_rec_keep();
  EXPECT(now().room_min == 3, "%d min fit", now().room_min);
  EXPECT(!pk_rec_start(), "it did not start");
  record(80, pk_rec_stop), others(2);
  EXPECT(now().pending && now().away && !gots, "not kept");
  pk_rec_init(), others(2), online = true, clock_us += 60000000, others(6);
  EXPECT(gots == 1 && got[0].ended && got[0].ms > 79000 && got[0].n == 3, "after the restart %u ms", got[0].ms);
  EXPECT(!now().why, "a whole one is no news");
  pk_rec_init();
  EXPECT(!now().pending, "delivered twice");

  // Restarted while recording, on purpose: what was in memory is kept too; and nobody is told twice.
  fresh(), online = false, pk_rec_keep(), slow = true;
  pk_rec_start(), record(20, pk_rec_save);
  pk_rec_save(), pk_rec_init();
  EXPECT(now().why == TX_REC_RESTARTED && now().ended == 1, "the cut is not told");
  online = true, others(4);
  EXPECT(gots == 1 && got[0].ended && got[0].ms > 19000, "saved %u ms", got[0].ms);
  pk_rec_init();
  EXPECT(!now().ended, "the cut is told again");

  // The power goes at each step of keeping a part: what comes back is whole, and the recorder works.
  for (int steps = 0; steps < 40; steps++) {
    fresh(), online = false, slow = true;
    memset(own, 0, sizeof own);  // used before: it is to be erased
    pk_rec_init(), pk_rec_keep();
    pk_rec_start(), record(35, pk_rec_stop);
    cut = steps, others(1);
    cut = -1, pk_rec_init(), online = true, others(5);
    EXPECT(!now().pending && gots <= 1 && (!gots || got[0].ended), "cut at %d", steps);
    pk_rec_start(), record(5, pk_rec_stop), others(4);
    EXPECT(got[gots - 1].ended && got[gots - 1].ms > 4000, "after a cut at %d it does not record", steps);
  }

  // Full: it stops by itself and says why, what a package holds is not touched, and all the rest arrives.
  fresh(), online = false, package_there = true;
  memset(shared + (SHARED - 1) * PLACE, 0x5A, PLACE), pk_rec_init(), pk_rec_keep();
  pk_rec_start(), record(1000, pk_rec_stop);
  EXPECT(now().state == PK_REC_IDLE && now().why == TX_REC_FULL && frames_left > 0, "it did not stop when full");
  others(8);
  for (int i = 0; i < PLACE; i++) EXPECT(shared[(SHARED - 1) * PLACE + i] == 0x5A, "over a package");
  EXPECT(pk_rec_start() == TX_REC_NO_ROOM, "one more started");
  EXPECT(pk_rec_holds(0) == PLACE && !pk_rec_holds(2 * PLACE), "the packages are not told");
  int full = now().seconds;
  online = true, others(20);
  EXPECT(got[0].ended && (int)(got[0].ms / 1000) == full && full >= 120, "%d s of %u arrived", full, got[0].ms / 1000);
  package_there = false;

  // Two hours are the most.
  fresh(), pk_rec_start(), record(3 * 3600, pk_rec_stop);
  EXPECT(now().why == TX_REC_LONGEST && now().seconds == 7200, "stopped at %d s", now().seconds);
  others(4);
  EXPECT(got[0].ended && got[0].ms == PK_REC_MAX_MS && !erased_live, "of two hours %u ms arrived, %d erased", got[0].ms, erased_live);

  // The service does not answer: tried again, later and later. Erased there: it stops here. Unlinked: all is forgotten.
  fresh(), silent_service = true, pk_rec_start(), record(40, pk_rec_stop), others(1);
  EXPECT(now().away && now().pending, "not away");
  silent_service = false, others(60);
  EXPECT(got[0].ended, "never tried again");
  fresh(), answer = 410, pk_rec_start(), record(60, pk_rec_stop);
  EXPECT(now().why == TX_REC_GONE && frames_left > 0, "it goes on");
  others(3), answer = 200, others(3);
  EXPECT(!now().pending && !gots, "what was erased came back");
  fresh(), online = false, pk_rec_start(), record(50, pk_rec_stop), others(2), pk_rec_forget(), others(2), pk_rec_init();
  EXPECT(!now().pending, "it is still here after leaving the account");
  fresh(), online = false, pk_rec_start(), record(50, pk_rec_forget), others(2);
  EXPECT(now().why == TX_REC_UNLINKED && !now().pending, "unlinked while recording");

  // Nothing to keep: no microphone, or stopped before a sound.
  fresh(), mic_dead = true, pk_rec_start(), record(5, pk_rec_stop), others(2);
  EXPECT(now().why == TX_TALK_NO_MIC && !now().pending && !gots, "no microphone");
  fresh(), pk_rec_start(), pk_rec_stop(), others(2);
  EXPECT(now().why == TX_REC_NOTHING && !now().pending && !gots, "nothing recorded");
  puts("test_rec: ok");
  return 0;
}
