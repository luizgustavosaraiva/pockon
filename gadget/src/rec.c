// See pockon/rec.h. The state is under the talk's lock. A part has a number of its own, `n`, that only grows: a task keeps
// that number, never a pointer, over the time without the lock.
//
//   microphone -> OPEN -> RAM -> sent, and gone
//                          \-> WRITING -> FLASH -> SENT (its place is still to be marked) -> gone
//
// In the flash a part has a place of 64 KB: a head, then the packets. The head's last two words are written later, each
// over erased flash: `ready` once the rest is there, and `sent` once the service has it. So a power cut at any moment
// leaves a part that is whole or one that does not count, and nothing is erased while somebody may be recording.
#include "pockon/rec.h"

#include <opus.h>
#include <stdio.h>
#include <string.h>
#include <time.h>

#include "pockon/cloud.h"
#include "pockon/plugins.h"
#include "pockon/port.h"

#ifndef PK_SLOW_RAM
#define PK_SLOW_RAM
#endif

#define IN_MS 40
#define IN_SAMPLES (PK_TALK_RATE / 1000 * IN_MS)
#define BITRATE 16000
#define PACKET_MAX 1275
#define SECTOR 4096
#define PLACE (64 * 1024)
#define HEAD 128
#define PART_MAX (PLACE - HEAD)  // half a minute is about 62 KB
#define BUFS 8                   // parts in the big memory: 4 minutes for the flash or the service to take them
#define BUFS_LEAST 3
#define WAITING 3                // with this many waiting the service is too slow: into the flash
#define PLACES 128
#define PARTS (PLACES + BUFS)
#define RECS 8
#define MAGIC 0x43524B50u  // "PKRC"
#define READY 0x59444552u
#define BLANK 0xFFFFFFFFu

typedef struct {
  uint32_t magic, n, seq, at, ms, started, len, crc;
  char id[32];
  uint32_t head_crc;  // of all the above
  uint32_t ready, sent;
} head_t;
_Static_assert(sizeof(head_t) <= HEAD, "the head's room");

typedef enum { P_OPEN, P_RAM, P_WRITING, P_FLASH, P_SENT } step_t;
typedef struct {
  step_t step;
  uint32_t n, seq, at, ms, len;
  uint8_t rec;
  int16_t place;  // P_FLASH and P_SENT
  uint8_t *ram;   // until then
} part_t;

static PK_SLOW_RAM struct {
  pk_rec_t shown;
  bool taking;       // the audio task is at it
  int now;           // the recording being made, in `rec`
  uint32_t at, seq;  // of it: ms recorded, parts opened
  struct { bool used, over, dead; char id[32]; uint32_t started; } rec[RECS];  // dead: nobody wants it
  part_t part[PARTS];  // in the order they were made
  int parts;
  uint32_t next_n;
  uint8_t *buf[BUFS];
  bool buf_used[BUFS];
  uint32_t sending;  // the part on its way, 0 for none
  int64_t again_at;  // when to try the service again
  int tries;
  bool closing;      // turning off: the net task lets go
  char told[34];     // the settings' key "rec": see tell_settings
  struct { bool used, off, dirty; } place[PLACES];
  int places, own;   // the first `own` are in the recorder's own partition, the rest from the end of the packages'
  const uint8_t *own_area, *area;
  size_t area_size;
  int free_places;
} r;

static uint32_t crc32(uint32_t crc, const void *data, size_t len) {
  static const uint32_t T[16] = {0x00000000, 0x1db71064, 0x3b6e20c8, 0x26d930ac, 0x76dc4190, 0x6b6b51f4,
                                 0x4db26158, 0x5005713c, 0xedb88320, 0xf00f9344, 0xd6d6a3e8, 0xcb61b38c,
                                 0x9b64c2b0, 0x86d3d2d4, 0xa00ae278, 0xbdbdf21c};
  const uint8_t *p = data;
  for (crc = ~crc; len--; p++) crc ^= *p, crc = crc >> 4 ^ T[crc & 15], crc = crc >> 4 ^ T[crc & 15];
  return ~crc;
}

// ---------------------------------------------------------------- the places in the flash

static size_t offset_of(int i) { return i < r.own ? (size_t)i * PLACE : r.area_size / PLACE * PLACE - (size_t)(i - r.own + 1) * PLACE; }
static const uint8_t *at_place(int i) { return (i < r.own ? r.own_area : r.area) + offset_of(i); }
static bool erase_at(int i, size_t from, size_t len) {
  return i < r.own ? pk_port_rec_erase(offset_of(i) + from, len) : pk_port_plugin_erase(offset_of(i) + from, len);
}
static bool write_at(int i, size_t from, const void *data, size_t len) {
  return i < r.own ? pk_port_rec_write(offset_of(i) + from, data, len) : pk_port_plugin_write(offset_of(i) + from, data, len);
}
static uint32_t head_crc(const head_t *h) { return crc32(0, h, offsetof(head_t, head_crc)); }
static const head_t *kept_at(int i) {
  const head_t *h = (const head_t *)at_place(i);
  bool ok = h->magic == MAGIC && h->ready == READY && h->sent == BLANK && h->len <= PART_MAX && h->id[0] && !h->id[31] && h->head_crc == head_crc(h);
  return ok ? h : NULL;
}

// The places a package has now are not the recorder's.
static void look_for_room(void) {
  static PK_SLOW_RAM bool taken[PLACES];
  pk_plugins_taken(PLACE, taken, PLACES);
  int n = 0;
  pk_port_talk_lock();
  for (int i = 0; i < r.places; i++) n += !r.place[i].used && !r.place[i].off && (i < r.own || !taken[offset_of(i) / PLACE]);
  r.free_places = n;
  pk_port_talk_unlock();
}

size_t pk_rec_holds(size_t at) {
  for (int i = r.own; i < r.places; i++)
    if (r.place[i].used && at >= offset_of(i) && at < offset_of(i) + PLACE) return offset_of(i) + PLACE;
  return 0;
}

// A sector at a time, and only what is not blank: while the flash is erased nothing else on the chip runs, the
// microphone's queue is 40 ms deep, and a sector takes about that.
static bool make_blank(int i) {
  for (size_t s = 0; s < PLACE; s += SECTOR) {
    const uint32_t *w = (const uint32_t *)(at_place(i) + s);
    size_t k = 0;
    while (k < SECTOR / 4 && w[k] == BLANK) k++;
    if (k == SECTOR / 4) continue;
    if (!erase_at(i, s, SECTOR)) return false;
    pk_port_sleep_ms(r.taking ? 100 : 5);
  }
  return true;
}

static int free_place(void) {
  static PK_SLOW_RAM bool taken[PLACES];
  pk_plugins_taken(PLACE, taken, PLACES);
  int first = -1;
  for (int i = 0; i < r.places; i++)
    if (!r.place[i].used && !r.place[i].off && (i < r.own || !taken[offset_of(i) / PLACE])) {
      if (!r.place[i].dirty) return i;
      if (first < 0) first = i;
    }
  return first;
}

static bool write_part(int i, const part_t *p, const char *id, uint32_t started) {
  if (!make_blank(i)) return false;
  head_t h = {.magic = MAGIC, .n = p->n, .seq = p->seq, .at = p->at, .ms = p->ms, .started = started, .len = p->len,
              .crc = crc32(0, p->ram, p->len), .ready = BLANK, .sent = BLANK};
  snprintf(h.id, sizeof h.id, "%s", id);
  h.head_crc = head_crc(&h);
  if (!write_at(i, 0, &h, sizeof h)) return false;
  for (size_t at = 0; at < p->len; at += SECTOR) {
    if (!write_at(i, HEAD + at, p->ram + at, p->len - at < SECTOR ? p->len - at : SECTOR)) return false;
    pk_port_sleep_ms(2);
  }
  if (crc32(0, at_place(i) + HEAD, p->len) != h.crc) return false;
  uint32_t ready = READY;
  return write_at(i, offsetof(head_t, ready), &ready, 4) && kept_at(i);
}

// ---------------------------------------------------------------- the parts, under the lock

static part_t *part_n(uint32_t n) {
  for (int i = 0; i < r.parts; i++)
    if (r.part[i].n == n) return &r.part[i];
  return NULL;
}
static void drop(part_t *p) {
  for (int i = 0; i < BUFS; i++)
    if (p->ram && r.buf[i] == p->ram) r.buf_used[i] = false;
  int i = (int)(p - r.part);
  memmove(p, p + 1, (size_t)(--r.parts - i) * sizeof *p);
}
static int count(step_t s) {
  int n = 0;
  for (int i = 0; i < r.parts; i++) n += r.part[i].step == s;
  return n;
}
static bool has_parts(int rec) {
  for (int i = 0; i < r.parts; i++)
    if (r.part[i].rec == rec && r.part[i].step != P_SENT) return true;
  return false;
}
static bool away(void) { return !pk_port_online() || r.tries > 0; }

// What the service has, or never will: in the flash its place is still to be marked, in the link's task.
static void delivered(part_t *p) {
  if (p->step == P_FLASH) p->step = P_SENT;
  else if (p->step == P_RAM) drop(p);
}
static void forget(int rec) {
  if (rec == r.now) {  // once the audio task lets go of it
    r.rec[rec].dead = true;
    return;
  }
  for (int i = r.parts - 1; i >= 0; i--)
    if (r.part[i].rec == rec) delivered(&r.part[i]);
  r.rec[rec].used = false;
}

// The one being made is over; with nothing in it there is nothing to send.
static void over(void) {
  int rec = r.now;
  if (rec < 0) return;
  r.now = -1, r.rec[rec].over = true;
  if (r.at && !r.rec[rec].dead) return;
  forget(rec);
  if (!r.shown.why) r.shown.why = TX_REC_NOTHING, r.shown.ended++;
}
static void end(pk_tx_t why) {
  if (r.shown.state == PK_REC_IDLE) return;
  r.shown.state = PK_REC_IDLE, r.shown.why = why;
  if (why) r.shown.ended++;
  if (!r.taking) over();
}

static bool pending(void) {
  for (int i = 0; i < RECS; i++)
    if (r.rec[i].used) return true;
  return false;
}

// ---------------------------------------------------------------- the screen's side

pk_tx_t pk_rec_start(void) {
  pk_talk_stop();
  pk_tx_t why = TX_NONE;
  for (int i = 0; i < 25 && r.taking; i++) pk_port_sleep_ms(20);  // the last one's end
  pk_port_talk_lock();
  if (r.shown.state != PK_REC_IDLE || r.taking) {
    pk_port_talk_unlock();
    return TX_NONE;
  }
  int bufs = 0, rec = 0;
  for (int i = 0; i < BUFS; i++) {
    if (!r.buf[i]) r.buf[i] = pk_port_big(PART_MAX), r.buf_used[i] = false;
    bufs += r.buf[i] != NULL;
  }
  while (rec < RECS && r.rec[rec].used) rec++;
  if (bufs < BUFS_LEAST) why = TX_REC_NO_MEMORY;
  else if (rec == RECS || (away() && r.free_places <= count(P_RAM))) why = TX_REC_NO_ROOM;
  if (!why) {
    time_t now = time(NULL);
    r.rec[rec].used = true, r.rec[rec].over = r.rec[rec].dead = false;
    r.rec[rec].started = now > 1700000000 ? (uint32_t)now : 0;  // before the clock is set the service's counts
    snprintf(r.rec[rec].id, sizeof r.rec[rec].id, "%08lx%08lx%08lx", (unsigned long)pk_port_random(), (unsigned long)pk_port_random(), (unsigned long)pk_port_random());
    r.now = rec, r.at = r.seq = 0;
    r.shown.state = PK_REC_LIVE, r.shown.seconds = 0, r.shown.why = TX_NONE;
    memset(r.shown.level, 0, sizeof r.shown.level);
  }
  pk_port_talk_unlock();
  if (why) return why;
  pk_port_talk_wake(), pk_port_cloud_wake();
  return TX_NONE;
}

void pk_rec_pause(bool on) {
  pk_port_talk_lock();
  if (r.shown.state != PK_REC_IDLE) r.shown.state = on ? PK_REC_PAUSED : PK_REC_LIVE;
  if (on) memset(r.shown.level, 0, sizeof r.shown.level);
  pk_port_talk_unlock();
  if (!on) pk_port_talk_wake();
}

void pk_rec_stop(void) {
  pk_port_talk_lock();
  end(TX_NONE);
  pk_port_talk_unlock();
  pk_port_talk_wake(), pk_port_cloud_wake();
}

void pk_rec_status(pk_rec_t *out) {
  pk_port_talk_lock();
  r.shown.seconds = (int)(r.at / 1000);
  r.shown.away = away(), r.shown.pending = pending();
  int left = r.free_places - count(P_RAM) - count(P_WRITING);
  r.shown.room_min = left > 0 ? left * PK_REC_PART_MS / 60000 : 0;
  *out = r.shown;
  pk_port_talk_unlock();
}

bool pk_rec_on(void) { return r.shown.state != PK_REC_IDLE || r.taking; }

void pk_rec_forget(void) {
  pk_port_talk_lock();
  if (pending()) {
    for (int i = 0; i < RECS; i++)
      if (r.rec[i].used) forget(i);
    end(TX_REC_UNLINKED);
  }
  pk_port_talk_unlock();
}

// ---------------------------------------------------------------- recording: the audio task

bool pk_rec_wants(void) {
  pk_port_talk_lock();
  bool yes = r.shown.state == PK_REC_LIVE;
  pk_port_talk_unlock();
  return yes;
}

// Under the lock. The next part, or why there is none.
static pk_tx_t open_part(uint32_t *n) {
  int b = 0;
  while (b < BUFS && (!r.buf[b] || r.buf_used[b])) b++;
  if (r.at >= PK_REC_MAX_MS) return TX_REC_LONGEST;
  if (b == BUFS || r.parts == PARTS || (away() && r.free_places <= count(P_RAM) + count(P_WRITING))) return TX_REC_FULL;
  r.buf_used[b] = true;
  r.part[r.parts++] = (part_t){.step = P_OPEN, .n = *n = r.next_n++, .seq = ++r.seq, .at = r.at, .rec = (uint8_t)r.now, .place = -1, .ram = r.buf[b]};
  return TX_NONE;
}
static void close_part(uint32_t n) {
  part_t *p = n ? part_n(n) : NULL;
  if (!p) return;
  if (p->ms) p->step = P_RAM;
  else drop(p), r.seq--;
}

void pk_rec_take(struct OpusEncoder *enc, int16_t *pcm) {
  static PK_SLOW_RAM uint8_t packet[PACKET_MAX];
  pk_port_talk_lock();
  r.taking = true;
  pk_port_talk_unlock();
  bool open = pk_port_mic_open(), on = open;
  opus_int32 rate = 0;
  opus_encoder_ctl(enc, OPUS_GET_BITRATE(&rate));
  opus_encoder_ctl(enc, OPUS_RESET_STATE);
  opus_encoder_ctl(enc, OPUS_SET_BITRATE(BITRATE));
  uint32_t n = 0;
  bool closed = false;
  while (on) {
    if (!pk_port_mic_read(pcm, IN_SAMPLES)) {
      open = false;
      break;
    }
    int loud = pk_loudness(pcm, IN_SAMPLES);
    int len = opus_encode(enc, pcm, IN_SAMPLES, packet, sizeof packet);
    pk_port_talk_lock();
    on = r.shown.state == PK_REC_LIVE;
    part_t *p = n ? part_n(n) : NULL;
    if (on && (!p || p->ms + IN_MS > PK_REC_PART_MS || p->len + 2 + (uint32_t)(len > 0 ? len : 0) > PART_MAX)) {
      closed |= p != NULL;
      close_part(n), n = 0;
      pk_tx_t why = open_part(&n);
      if (why) end(why), on = false;
      p = n ? part_n(n) : NULL;
    }
    if (on && p && len > 0) {
      p->ram[p->len] = (uint8_t)(len >> 8), p->ram[p->len + 1] = (uint8_t)len;
      memcpy(p->ram + p->len + 2, packet, (size_t)len);
      p->len += 2 + (uint32_t)len, p->ms += IN_MS, r.at += IN_MS;
      if (r.at % (2 * IN_MS) == 0) memmove(r.shown.level, r.shown.level + 1, PK_TALK_LEVELS - 1), r.shown.level[PK_TALK_LEVELS - 1] = (uint8_t)loud;
      else if (loud > r.shown.level[PK_TALK_LEVELS - 1]) r.shown.level[PK_TALK_LEVELS - 1] = (uint8_t)loud;
    }
    pk_port_talk_unlock();
    if (closed) closed = false, pk_port_talk_wake(), pk_port_cloud_wake();
  }
  pk_port_mic_close();
  opus_encoder_ctl(enc, OPUS_SET_BITRATE(rate));
  pk_port_talk_lock();
  close_part(n);
  if (!open) end(TX_TALK_NO_MIC);
  r.taking = false;
  if (r.shown.state == PK_REC_IDLE) over();
  pk_port_talk_unlock();
  pk_port_talk_wake(), pk_port_cloud_wake();
}

// ---------------------------------------------------------------- sending: the net task

// 200 when the service has it; -1 when it was not reached; 0 when somebody wants the connection.
static int post(const char *path, const uint8_t *data, size_t len, bool (*busy)(void)) {
  char url[256], token[64];
  if (!pk_cloud_link(url, sizeof url, path, token, sizeof token)) return -1;
  bool ok = pk_port_stream_open(url, token);
  memset(token, 0, sizeof token);
  int status = ok ? 1 : -1;
  for (size_t at = 0; status > 0 && at < len; at += 4096) {
    if (busy() || r.closing) status = 0;
    else if (!pk_port_stream_send(data + at, len - at < 4096 ? len - at : 4096)) status = -1;
  }
  if (status > 0) status = pk_port_stream_finish();
  pk_port_stream_close();
  return status;
}

static bool gone(int status) { return status == 409 || status == 410; }

// Under the lock: how it went, for the next try.
static void reached(int status) {
  if (!status) return;
  bool ok = status == 200 || status == 400 || gone(status);
  r.tries = ok ? 0 : r.tries < 4 ? r.tries + 1 : 4;
  r.again_at = ok ? 0 : pk_port_now_us() + (5000LL << (r.tries - 1)) * 1000;
}

uint32_t pk_rec_send(bool (*busy)(void)) {
  const uint32_t NOTHING = 60000;
  char path[160];
  pk_port_talk_lock();
  int64_t wait = r.again_at - pk_port_now_us();
  if (!pending() || !pk_port_online() || r.closing || wait > 0) {
    bool later = pending() && pk_port_online() && !r.closing;  // back online, the link's task wakes this one
    pk_port_talk_unlock();
    return later ? (uint32_t)(wait / 1000) + 1 : NOTHING;
  }
  // One that is over and all delivered: the service may write.
  for (int i = 0; i < RECS; i++)
    if (r.rec[i].used && r.rec[i].over && !has_parts(i)) {
      snprintf(path, sizeof path, "/api/device/rec/end?id=%s", r.rec[i].id);
      pk_port_talk_unlock();
      int status = post(path, NULL, 0, busy);
      pk_port_talk_lock();
      reached(status);
      if (status == 200 || status == 400 || gone(status)) r.rec[i].used = false;
      pk_port_talk_unlock();
      pk_port_cloud_wake();
      return 0;
    }
  part_t *p = NULL;
  for (int i = 0; i < r.parts && !p; i++)
    if (r.part[i].step != P_SENT) p = &r.part[i];
  if (!p || p->step == P_OPEN || p->step == P_WRITING) {
    bool soon = p && p->step == P_WRITING;
    pk_port_talk_unlock();
    return soon ? 200 : NOTHING;
  }
  part_t s = *p;
  int n = snprintf(path, sizeof path, "/api/device/rec?id=%s&seq=%lu&at=%lu", r.rec[s.rec].id, (unsigned long)s.seq, (unsigned long)s.at);
  if (r.rec[s.rec].started) snprintf(path + n, sizeof path - (size_t)n, "&started=%lu", (unsigned long)r.rec[s.rec].started);
  r.sending = s.n;
  pk_port_talk_unlock();

  const uint8_t *data = s.ram;
  bool whole = true;
  if (s.step == P_FLASH) {
    data = at_place(s.place) + HEAD;
    whole = crc32(0, data, s.len) == ((const head_t *)at_place(s.place))->crc;
  }
  int status = whole ? post(path, data, s.len, busy) : 400;
  if (status != 200) printf("UI rec: part %lu, %d\n", (unsigned long)s.seq, status);

  pk_port_talk_lock();
  r.sending = 0;
  reached(status);
  p = part_n(s.n);
  if (p && (status == 200 || status == 400)) delivered(p);
  if (p && gone(status)) {
    int rec = p->rec;
    bool live = rec == r.now;
    forget(rec);
    if (live) end(TX_REC_GONE);
  }
  pk_port_talk_unlock();
  pk_port_cloud_wake();
  return 0;
}

// ---------------------------------------------------------------- keeping: the link's task

// Puts one part of the big memory in the flash. False when there is none to put, or no place for it.
static bool put_one(bool all) {
  pk_port_talk_lock();
  part_t *p = NULL;
  if (all || away() || count(P_RAM) >= WAITING)
    for (int i = 0; i < r.parts && !p; i++)
      if (r.part[i].step == P_RAM && r.part[i].n != r.sending) p = &r.part[i];
  if (!p) {
    pk_port_talk_unlock();
    return false;
  }
  p->step = P_WRITING;
  part_t s = *p;
  char id[32];
  uint32_t started = r.rec[s.rec].started;
  memcpy(id, r.rec[s.rec].id, sizeof id);
  pk_port_talk_unlock();
  int i;
  while ((i = free_place()) >= 0) {
    r.place[i].dirty = true;
    if (write_part(i, &s, id, started)) break;
    printf("UI rec: place %d is not good\n", i);
    r.place[i].off = true;  // until the next start
  }
  pk_port_talk_lock();
  if (i >= 0) r.place[i].used = true;
  if ((p = part_n(s.n))) {
    if (i < 0) p->step = P_RAM;
    else {
      for (int b = 0; b < BUFS; b++)
        if (r.buf[b] == p->ram) r.buf_used[b] = false;
      p->step = P_FLASH, p->place = (int16_t)i, p->ram = NULL;
      if (!r.rec[p->rec].used) p->step = P_SENT;  // forgotten meanwhile
    }
  }
  pk_port_talk_unlock();
  return i >= 0;
}

static void mark_sent(void) {
  for (;;) {
    int i = 0, place = -1;
    pk_port_talk_lock();
    while (i < r.parts && r.part[i].step != P_SENT) i++;
    if (i < r.parts) place = r.part[i].place, drop(&r.part[i]);
    pk_port_talk_unlock();
    if (place < 0) return;
    uint32_t sent = 0;
    write_at(place, offsetof(head_t, sent), &sent, 4);
    r.place[place].used = false;
  }
}

// The settings know the one being made, "+" and its id: a restart cuts it, and with all of its parts delivered nothing
// else says that it is to be ended. "-" and its id: it was over, and nobody needs to be told.
static void tell_settings(void) {
  char now[sizeof r.told] = "";
  pk_port_talk_lock();
  if (r.now >= 0) snprintf(now, sizeof now, "+%s", r.rec[r.now].id);
  for (int i = 0; r.now < 0 && r.told[0] && i < RECS; i++)
    if (r.rec[i].used && !strcmp(r.rec[i].id, r.told + 1)) snprintf(now, sizeof now, "-%s", r.rec[i].id);
  pk_port_talk_unlock();
  if (strcmp(now, r.told)) pk_port_kv_set("rec", now), memcpy(r.told, now, sizeof now);
}

void pk_rec_keep(void) {
  if (r.closing || (!r.places && !pending())) return;
  tell_settings();
  mark_sent();
  while (put_one(false)) {}
  look_for_room();
  pk_port_talk_lock();
  bool waits = pending(), ready = waits && pk_port_online() && r.again_at <= pk_port_now_us();
  if (!waits && !r.taking && r.shown.state == PK_REC_IDLE)
    for (int i = 0; i < BUFS; i++)
      if (r.buf[i] && !r.buf_used[i]) pk_port_big_free(r.buf[i]), r.buf[i] = NULL;
  pk_port_talk_unlock();
  if (ready) pk_port_talk_wake();
  // With nothing going on, the recorder's own places are made ready, one at a time: the next recording without internet
  // finds them blank.
  for (int i = 0; !waits && i < r.own; i++)
    if (r.place[i].dirty && !r.place[i].used && !r.place[i].off) {
      if (make_blank(i)) r.place[i].dirty = false;
      else r.place[i].off = true;
      break;
    }
}

void pk_rec_save(void) {
  if (!pending()) return;
  if (!r.closing) tell_settings();  // one being made stays there as cut: the next start says so
  pk_port_talk_lock();
  r.closing = true;
  end(TX_NONE);
  pk_port_talk_unlock();
  for (int i = 0; i < 100 && (r.taking || r.sending || count(P_WRITING)); i++) pk_port_sleep_ms(20);
  while (put_one(true)) {}
  mark_sent();
}

// ---------------------------------------------------------------- after a start

static int rec_named(const char *id, uint32_t started) {
  int empty = -1;
  for (int i = RECS - 1; i >= 0; i--) {
    if (r.rec[i].used && !strcmp(r.rec[i].id, id)) return i;
    if (!r.rec[i].used) empty = i;
  }
  if (empty < 0) return -1;
  r.rec[empty].used = r.rec[empty].over = true, r.rec[empty].dead = false, r.rec[empty].started = started;
  snprintf(r.rec[empty].id, sizeof r.rec[empty].id, "%s", id);
  return empty;
}

void pk_rec_init(void) {
  size_t own = 0;
  memset(&r, 0, sizeof r);
  r.now = -1, r.next_n = 1;
  r.own_area = pk_port_rec_area(&own), r.area = pk_port_plugin_area(&r.area_size);
  r.own = r.own_area ? (int)(own / PLACE) : 0;
  r.places = r.own + (r.area ? (int)(r.area_size / PLACE) : 0);
  if (r.places > PLACES) r.places = PLACES;
  for (int i = 0; i < r.places; i++) {
    r.place[i].dirty = true;
    const head_t *h = kept_at(i);
    int rec = h && r.parts < PARTS ? rec_named(h->id, h->started) : -1;
    if (rec < 0) continue;
    r.place[i].used = true;
    if (h->n >= r.next_n) r.next_n = h->n + 1;
    int k = r.parts++;  // in the order they were made
    for (; k && r.part[k - 1].n > h->n; k--) r.part[k] = r.part[k - 1];
    r.part[k] = (part_t){.step = P_FLASH, .n = h->n, .seq = h->seq, .at = h->at, .ms = h->ms, .len = h->len, .rec = (uint8_t)rec, .place = (int16_t)i};
  }
  if (pk_port_kv_get("rec", r.told, sizeof r.told) && r.told[0]) {
    rec_named(r.told + 1, 0);
    if (r.told[0] == '+') r.shown.why = TX_REC_RESTARTED, r.shown.ended++;
  }
  if (r.places) look_for_room();
}
