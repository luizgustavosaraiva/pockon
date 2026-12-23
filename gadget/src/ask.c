// See pockon/ask.h. The state is under the talk's lock, and each request has a number: one that was dropped, or gave way
// to a talk, writes nothing.
#include "pockon/ask.h"

#include <stdio.h>
#include <string.h>

#include "pockon/cloud.h"
#include "pockon/port.h"
#include "pockon/text.h"

#ifndef PK_SLOW_RAM
#define PK_SLOW_RAM
#endif

#define SILENT_MS 20000

typedef enum { NOTHING, ASKED, ANSWERED } step_t;
static PK_SLOW_RAM struct {
  step_t step;
  uint32_t n;
  char id[24];
  uint8_t out[PK_ASK_MAX];
  size_t out_len;
  bool ok;
  char in[PK_ANSWER_MAX + 1];
  size_t in_len;
} a;

bool pk_ask_start(const char *id, const void *data, size_t len) {
  if (!data || !len || len > PK_ASK_MAX) return false;
  pk_port_talk_lock();
  bool free = a.step == NOTHING;
  if (free) {
    a.step = ASKED, a.n++;
    snprintf(a.id, sizeof a.id, "%s", id);
    memcpy(a.out, data, len), a.out_len = len;
  }
  pk_port_talk_unlock();
  if (free) pk_port_talk_wake();
  return free;
}

// `a.in` is written only while ASKED and read only while ANSWERED: outside the lock it does not change.
bool pk_ask_answer(pk_answer_t *out) {
  pk_port_talk_lock();
  bool some = a.step == ANSWERED;
  if (some) {
    memcpy(out->id, a.id, sizeof out->id);
    out->ok = a.ok, out->data = a.in, out->len = a.in_len;
  }
  pk_port_talk_unlock();
  return some;
}

void pk_ask_done(void) {
  pk_port_talk_lock();
  if (a.step == ANSWERED) a.step = NOTHING;
  pk_port_talk_unlock();
}

void pk_ask_drop(const char *id) {
  pk_port_talk_lock();
  if (a.step != NOTHING && !strcmp(a.id, id)) a.step = NOTHING, a.n++;
  pk_port_talk_unlock();
}

static void answer(uint32_t n, bool ok, const char *data, size_t len) {
  pk_port_talk_lock();
  if (a.step == ASKED && a.n == n) {
    if (len > PK_ANSWER_MAX) len = PK_ANSWER_MAX;
    memcpy(a.in, data, len), a.in[len] = 0;
    a.ok = ok, a.in_len = len, a.step = ANSWERED;
  }
  pk_port_talk_unlock();
}
static void sorry(uint32_t n, const char *why) { answer(n, false, why, strlen(why)); }

void pk_ask_run(bool (*busy)(void)) {
  static PK_SLOW_RAM uint8_t out[PK_ASK_MAX];
  static PK_SLOW_RAM char in[PK_ANSWER_MAX + 1];  // one more than the most, to notice a longer one
  char path[64], url[160], token[64];
  pk_port_talk_lock();
  bool some = a.step == ASKED;
  uint32_t n = a.n;
  size_t len = a.out_len;
  if (some) memcpy(out, a.out, len), snprintf(path, sizeof path, "/api/device/plugin/%s", a.id);
  pk_port_talk_unlock();
  if (!some) return;
  if (!pk_cloud_link(url, sizeof url, path, token, sizeof token)) return sorry(n, pk_t(TX_TALK_UNLINKED_HELP));
  bool open = pk_port_stream_open(url, token);
  memset(token, 0, sizeof token);
  int status = open && pk_port_stream_send(out, len) ? pk_port_stream_finish() : -1;
  size_t got = 0;
  int last = -1;
  for (int64_t t0 = pk_port_now_us(); status > 0 && got < sizeof in;) {
    if (busy()) return pk_port_stream_close();
    last = pk_port_stream_read((uint8_t *)in + got, sizeof in - got);
    if (last == PK_STREAM_WAIT && pk_port_now_us() - t0 < SILENT_MS * 1000LL) continue;
    if (last <= 0) break;
    got += (size_t)last;
  }
  pk_port_stream_close();
  char why[128];
  if (status == 200 && !last) return answer(n, true, in, got);
  if (status == 404) return sorry(n, pk_t(TX_PLUGIN_NO_SERVICE));
  if (status == 409) return sorry(n, pk_t(TX_TALK_UNLINKED_HELP));  // the gadget has no account
  // The service says it in the person's words: not connected, or the platform did not answer.
  if (status > 0 && status != 200 && !last && got && got < sizeof why && in[0] != '{') return answer(n, false, in, got);
  if (status < 0 || status == 200) return sorry(n, pk_t(got > PK_ANSWER_MAX ? TX_CLOUD_STRANGE : TX_TALK_SILENT));
  pk_say(why, sizeof why, TX_TALK_ERROR, PK_NUM(status));
  sorry(n, why);
}
