// Talking to the gadget (pockon/talk.h, docs/voice.md). Two tasks and the screen share the state `t` under the port's
// lock. Each talk has a number, `t.talk`: a task works for the number it started with and stops as soon as it is
// another, so a new talk, or leaving the screen, ends the old one wherever it was.
//
//   audio: microphone -> Opus -> `up` ...................... `down` -> Opus -> speaker
//   net:                         `up` -> service -> frames -> `down`, heard, reply
//
// `up` and `down` hold a whole talk in the big memory. So the connection may take its time while the person already
// speaks, one that breaks before the answer is tried again from the start, and an answer that comes in jumps still
// plays smoothly. Both hold [length, 2 bytes, big endian][Opus packet], as on the wire; in `down` a length with its top
// bit set is no packet: from here on the voice says that sentence.
#include "pockon/talk.h"

#include <math.h>
#include <opus.h>
#include <stdio.h>
#include <string.h>

#include "pockon/ask.h"
#include "pockon/cloud.h"
#include "pockon/port.h"
#include "pockon/rec.h"
#include "pockon/text.h"

#ifndef PK_SLOW_RAM
#define PK_SLOW_RAM
#endif

#define LISTEN_MS 60000
#define SHORT_MS 400         // less than this is a finger that did not mean to speak
#define TAIL_MS 160          // people let go on the last syllable
#define IN_MS 20
#define IN_SAMPLES (PK_TALK_RATE / 1000 * IN_MS)
#define OUT_SAMPLES (PK_TALK_RATE / 1000 * 120)  // the longest an Opus packet can be
#define BITRATE 24000
#define COMPLEXITY 3         // as good as 10 to the ear at this rate, for a third of the work (bench/voice)
#define PACKET_MAX 1275
#define UP_MAX (256 * 1024)
#define DOWN_MAX (512 * 1024)
#define START_MS 240         // of the answer's voice, before it starts to play
#define SILENT_MS 45000      // nothing from the service for this long: it is not coming
#define SENTENCES 64
#define MARK 0x8000

static PK_SLOW_RAM struct {
  pk_talk_t shown;
  uint32_t talk;
  bool voice;                   // the answer should come with one
  enum { TALK, READ, HEAR, SAY, MINUTES, MEMO, TURN } what;
  char read[80];                // the notice or the minutes to read, or who says it
  uint8_t *up, *down;
  size_t up_len, down_len, down_at;
  bool whole;                   // the last packet of what was said is in `up`
  int down_ms, played_ms;       // of voice, arrived and played
  bool over;                    // the whole answer arrived
  int sentence[SENTENCES], sentences;  // where each starts in the reply
} t;

static bool mine(uint32_t talk) { return t.talk == talk; }  // under the lock
// Under the lock: one that a task has to take. `talk` is the last one it took.
static bool fresh_one(uint32_t talk) {
  return !mine(talk) && (t.shown.state == PK_TALK_LISTENING || ((t.what != TALK && t.what != HEAR) && t.shown.state >= PK_TALK_THINKING && t.shown.state <= PK_TALK_REPLY));
}

static void set_why(pk_tx_t id) { snprintf(t.shown.why, sizeof t.shown.why, "%s", pk_t(id)); }

// Under the lock.
static void fail(void) { t.shown.state = PK_TALK_FAILED, t.shown.rev++; }

static void fail_with(uint32_t talk, pk_tx_t why) {
  pk_port_talk_lock();
  if (mine(talk)) set_why(why), fail();
  pk_port_talk_unlock();
}

// ---------------------------------------------------------------- the screen's side

static void begin(int what, bool voice, const char *text, const char *of) {
  bool listens = what == TALK || what == HEAR;
  pk_port_talk_lock();
  if (!t.up) t.up = pk_port_big(UP_MAX);
  if (!t.down) t.down = pk_port_big(DOWN_MAX);
  uint32_t rev = t.shown.rev + 1;
  memset(&t.shown, 0, sizeof t.shown);
  t.shown.rev = rev, t.shown.left_s = LISTEN_MS / 1000;
  t.talk++, t.voice = voice, t.what = what;
  snprintf(t.read, sizeof t.read, "%s", of);
  t.up_len = t.down_len = t.down_at = 0, t.down_ms = t.played_ms = 0, t.over = false, t.whole = !listens, t.sentences = 0;
  t.shown.state = listens ? PK_TALK_LISTENING : PK_TALK_THINKING;
  if (pk_rec_on()) set_why(TX_TALK_RECORDING_HELP), fail();  // the microphone and the room are the recording's
  else if (!t.up || !t.down) set_why(TX_TALK_NO_MEMORY), fail();
  else if (what == SAY) memcpy(t.up, text, t.up_len = strnlen(text, UP_MAX));
  pk_port_talk_unlock();
  pk_port_talk_wake();
}

void pk_talk_begin(bool voice) { begin(TALK, voice, "", ""); }
void pk_talk_read(const char *id, bool voice) { begin(READ, voice, "", id); }
void pk_talk_minutes(const char *id, bool voice) { begin(MINUTES, voice, "", id); }
static void numbered(int what, int id, bool voice) {
  char of[12];
  snprintf(of, sizeof of, "%d", id);
  begin(what, voice, "", of);
}
void pk_talk_memo(int id, bool voice) { numbered(MEMO, id, voice); }
void pk_talk_turn(int id, bool voice) { numbered(TURN, id, voice); }
void pk_talk_hear(void) { begin(HEAR, false, "", ""); }
void pk_talk_say(const char *text, const char *as) { begin(SAY, true, text, as); }

void pk_talk_end(bool send) {
  pk_port_talk_lock();
  if (t.shown.state == PK_TALK_LISTENING) {
    if (send) t.shown.state = PK_TALK_SENDING;
    else t.talk++, t.shown.state = PK_TALK_IDLE;
    t.shown.rev++;
  }
  pk_port_talk_unlock();
}

void pk_talk_stop(void) {
  pk_port_talk_lock();
  if (t.shown.state != PK_TALK_IDLE) t.talk++, t.shown.state = PK_TALK_IDLE, t.shown.rev++;
  pk_port_talk_unlock();
}

void pk_talk_status(pk_talk_t *out) {
  pk_port_talk_lock();
  if (out->rev != t.shown.rev) *out = t.shown;
  else memcpy(out, &t.shown, offsetof(pk_talk_t, heard));  // no text changed: only what comes before them
  pk_port_talk_unlock();
}

// ---------------------------------------------------------------- the audio task

// -52 dBFS is 0, -12 is 100: the room's noise stays low and a voice at an arm's length moves the bars.
int pk_loudness(const int16_t *pcm, int n) {
  float sum = 0;
  for (int i = 0; i < n; i++) sum += (float)pcm[i] * pcm[i];
  int v = (int)((10 * log10f(sum / n / (32768.0f * 32768.0f) + 1e-9f) + 52) * 2.5f);
  return v < 0 ? 0 : v > 100 ? 100 : v;
}

static void listen(uint32_t talk, int16_t *pcm, OpusEncoder *enc) {
  if (!pk_port_mic_open()) {
    fail_with(talk, TX_TALK_NO_MIC);
    return;
  }
  opus_encoder_ctl(enc, OPUS_RESET_STATE);
  uint8_t packet[2 + PACKET_MAX];
  int ms = 0, tail = 0, peak = 0;
  for (bool on = true; on;) {
    if (!pk_port_mic_read(pcm, IN_SAMPLES)) {
      fail_with(talk, TX_TALK_NO_MIC);
      break;
    }
    int loud = pk_loudness(pcm, IN_SAMPLES);
    if (loud > peak) peak = loud;
    int n = opus_encode(enc, pcm, IN_SAMPLES, packet + 2, PACKET_MAX);
    ms += IN_MS;
    pk_port_talk_lock();
    on = mine(talk);
    if (on && n > 0 && t.up_len + 2 + n <= UP_MAX) {
      packet[0] = n >> 8, packet[1] = n & 255;
      memcpy(t.up + t.up_len, packet, 2 + n), t.up_len += 2 + n;
    }
    if (on && t.shown.state == PK_TALK_LISTENING) {
      t.shown.left_s = (LISTEN_MS - ms + 999) / 1000;
      if (ms % (3 * IN_MS) == 0) {
        memmove(t.shown.level, t.shown.level + 1, PK_TALK_LEVELS - 1);
        t.shown.level[PK_TALK_LEVELS - 1] = peak, peak = 0;
      }
      if (ms >= LISTEN_MS) t.shown.state = PK_TALK_SENDING, t.shown.rev++;
    } else if (on) {
      tail += IN_MS;
      if (ms - tail < SHORT_MS) t.talk++, t.shown.state = PK_TALK_IDLE, t.shown.rev++, on = false;
      else if (tail >= TAIL_MS) on = false, t.whole = true;
    }
    pk_port_talk_unlock();
  }
  pk_port_mic_close();
}

static void say(uint32_t talk, int16_t *pcm, OpusDecoder *dec) {
  uint8_t packet[PACKET_MAX];
  bool open = false, on = true;
  opus_decoder_ctl(dec, OPUS_RESET_STATE);
  while (on) {
    int n = 0;
    pk_port_talk_lock();
    on = mine(talk) && t.shown.state != PK_TALK_FAILED;
    bool ready = on && (open || t.over || t.down_ms >= START_MS);
    while (ready && t.down_at < t.down_len && !n) {
      const uint8_t *d = t.down + t.down_at;
      int len = d[0] << 8 | d[1];
      t.down_at += 2;
      if (len & MARK) t.shown.at = t.sentence[len & ~MARK];
      else memcpy(packet, d + 2, len), t.down_at += len, n = len;
    }
    if (on && !n && t.over) {
      if (!open && (t.shown.state == PK_TALK_REPLY || t.what == HEAR)) t.shown.state = PK_TALK_DONE, t.shown.rev++;  // no voice came
      on = false;
    }
    pk_port_talk_unlock();
    if (!on) break;
    if (!n) {  // nothing arrived yet
      pk_port_talk_wait(10);
      continue;
    }
    if (!open && !(open = pk_port_voice_open())) {  // the text stays; the voice can't play
      pk_port_talk_lock();
      if (mine(talk)) set_why(TX_TALK_NO_SPEAKER), t.shown.voice = false, t.shown.rev++;
      pk_port_talk_unlock();
      break;
    }
    int samples = opus_decode(dec, packet, n, pcm, OUT_SAMPLES, 0);
    if (samples <= 0) continue;
    int loud = pk_loudness(pcm, samples);
    pk_port_voice_write(pcm, samples);
    pk_port_talk_lock();
    if (mine(talk)) {
      t.shown.loud = loud;
      t.played_ms += samples * 1000 / PK_TALK_RATE;
      // While it still arrives its length is a guess from the text (15 characters a second); it never goes back.
      int whole = t.down_ms, guess = (int)strlen(t.shown.reply) * 66;
      if (!t.over && guess > whole) whole = guess;
      int said = whole ? t.played_ms * 100 / whole : 0;
      if (said > 100) said = 100;
      if (said > t.shown.said) t.shown.said = said;
    }
    pk_port_talk_unlock();
  }
  if (open) {
    pk_port_talk_lock();
    bool stopped = !mine(talk);
    pk_port_talk_unlock();
    pk_port_voice_close(stopped);
  }
  // Without a speaker the answer may still be arriving: done only when it is whole.
  for (;;) {
    pk_port_talk_lock();
    bool wait = mine(talk) && t.shown.state == PK_TALK_REPLY && !t.over;
    if (mine(talk) && t.shown.state == PK_TALK_REPLY && t.over)
      t.shown.state = PK_TALK_DONE, t.shown.said = 100, t.shown.rev++;
    pk_port_talk_unlock();
    if (!wait) break;
    pk_port_talk_wait(50);
  }
}

void pk_talk_audio(void) {
  static OpusEncoder *enc;
  static OpusDecoder *dec;
  int e = 0;
  int16_t *pcm = pk_port_big(OUT_SAMPLES * sizeof *pcm);
  for (uint32_t talk = 0;;) {
    pk_port_talk_lock();
    bool fresh = fresh_one(talk), reading = t.what != TALK && t.what != HEAR;
    if (fresh) talk = t.talk;
    pk_port_talk_unlock();
    bool record = !fresh && pk_rec_wants();
    if (!fresh && !record) {
      pk_port_talk_wait(60000);
      continue;
    }
    if (!enc && (enc = opus_encoder_create(PK_TALK_RATE, 1, OPUS_APPLICATION_VOIP, &e))) {
      opus_encoder_ctl(enc, OPUS_SET_BITRATE(BITRATE));
      opus_encoder_ctl(enc, OPUS_SET_COMPLEXITY(COMPLEXITY));
      opus_encoder_ctl(enc, OPUS_SET_SIGNAL(OPUS_SIGNAL_VOICE));
    }
    if (!dec) dec = opus_decoder_create(PK_TALK_RATE, 1, &e);
    if (record && enc && pcm) {
      pk_rec_take(enc, pcm);
      continue;
    }
    if (record) {
      pk_rec_stop();
      continue;
    }
    if (!enc || !dec || !pcm) {
      fail_with(talk, TX_TALK_NO_MEMORY);
      continue;
    }
    if (!reading) listen(talk, pcm, enc);
    say(talk, pcm, dec);
  }
}

// ---------------------------------------------------------------- the net task

// One piece of the answer. Returns false when it ends the talk.
static bool take(uint32_t talk, char kind, const uint8_t *data, int len) {
  bool more = true;
  pk_port_talk_lock();
  if (!mine(talk)) more = false;
  else switch (kind) {
      case 'h':
        snprintf(t.shown.heard, sizeof t.shown.heard, "%.*s", len, (const char *)data);
        t.shown.state = PK_TALK_THINKING, t.shown.rev++;
        break;
      case 't': {
        size_t have = strlen(t.shown.reply);
        if (have + len + 2 > sizeof t.shown.reply) break;  // the service keeps it shorter than this
        if (have) t.shown.reply[have++] = ' ';
        if (t.sentences < SENTENCES) t.sentence[t.sentences++] = (int)have;
        memcpy(t.shown.reply + have, data, len), t.shown.reply[have + len] = 0;
        t.shown.state = PK_TALK_REPLY, t.shown.rev++;
        break;
      }
      case 'd': {  // what it does now: words, a tab, and with what
        const char *tab = memchr(data, '\t', (size_t)len);
        int words = tab ? (int)(tab - (const char *)data) : len;
        snprintf(t.shown.step, sizeof t.shown.step, "%.*s", words, (const char *)data);
        snprintf(t.shown.where, sizeof t.shown.where, "%.*s", tab ? len - words - 1 : 0, tab ? tab + 1 : "");
        t.shown.rev++;
        break;
      }
      case 's':  // the voice of sentence data[0] starts
        if (len == 1 && data[0] < t.sentences && t.down_len + 2 <= DOWN_MAX) {
          t.down[t.down_len++] = MARK >> 8, t.down[t.down_len++] = data[0];
        }
        break;
      case 'a': {
        int samples = len <= PACKET_MAX ? opus_packet_get_nb_samples(data, len, PK_TALK_RATE) : 0;
        if (samples <= 0 || t.down_len + 2 + len > DOWN_MAX) break;
        t.down[t.down_len++] = len >> 8, t.down[t.down_len++] = len & 255;
        memcpy(t.down + t.down_len, data, len), t.down_len += len;
        t.down_ms += samples * 1000 / PK_TALK_RATE;
        if (!t.shown.voice) t.shown.voice = true, t.shown.rev++;
        break;
      }
      case 'v':
        snprintf(t.shown.why, sizeof t.shown.why, "%.*s", len, (const char *)data), t.shown.rev++;
        break;
      case 'f':
        snprintf(t.shown.why, sizeof t.shown.why, "%.*s", len, (const char *)data), fail();
        more = false;
        break;
      case 'e': t.over = true, more = false; break;
      default: break;  // a kind from a newer service
    }
  pk_port_talk_unlock();
  return more;
}

// The answer, from the first byte to the end.
static void receive(uint32_t talk) {
  static PK_SLOW_RAM uint8_t buf[4096];
  size_t have = 0;
  int64_t last = pk_port_now_us();
  for (;;) {
    int n = pk_port_stream_read(buf + have, sizeof buf - have);
    pk_port_talk_lock();
    bool on = mine(talk);
    pk_port_talk_unlock();
    if (!on) return;
    if (n == PK_STREAM_WAIT && pk_port_now_us() - last < SILENT_MS * 1000LL) continue;
    if (n <= 0) break;  // cut off before its end
    last = pk_port_now_us(), have += n;
    size_t at = 0;
    while (have - at >= 3) {
      size_t len = buf[at + 1] << 8 | buf[at + 2];
      if (len + 3 > sizeof buf) return fail_with(talk, TX_CLOUD_STRANGE);
      if (have - at < 3 + len) break;
      if (!take(talk, (char)buf[at], buf + at + 3, (int)len)) return;
      at += 3 + len;
    }
    memmove(buf, buf + at, have - at), have -= at;
  }
  pk_port_talk_lock();
  if (mine(talk)) {
    bool some = t.shown.reply[0];
    set_why(some ? TX_TALK_CUT : TX_TALK_SILENT);
    if (some) t.over = true, t.shown.rev++;
    else fail();
  }
  pk_port_talk_unlock();
}

// Sends what is said, as it is said. Returns the HTTP status, 0 when the talk ended meanwhile, -1 when it broke.
static int send_up(uint32_t talk) {
  uint8_t part[1024];
  for (size_t sent = 0;;) {
    pk_port_talk_lock();
    bool on = mine(talk), whole = t.whole;
    size_t n = on ? t.up_len - sent : 0;
    if (n > sizeof part) n = sizeof part;
    if (n) memcpy(part, t.up + sent, n);
    pk_port_talk_unlock();
    if (!on) return 0;
    if (n) {
      if (!pk_port_stream_send(part, n)) return -1;
      sent += n;
    } else if (whole) {
      return pk_port_stream_finish();
    } else {
      pk_port_talk_wait(20);
    }
  }
}

static void converse(uint32_t talk, int what, const char *read, bool voice) {
  char url[256], token[64], path[128];
  if (what == HEAR) snprintf(path, sizeof path, "/api/device/hear");
  else if (what == SAY) snprintf(path, sizeof path, "/api/device/say%s%s", read[0] ? "?as=" : "", read);
  else if (what == MINUTES) snprintf(path, sizeof path, "/api/device/read?rec=%s&voice=%d", read, voice);
  else if (what == MEMO) snprintf(path, sizeof path, "/api/device/read?note=%s&voice=%d", read, voice);
  else if (what == READ) snprintf(path, sizeof path, "/api/device/read?id=%s&voice=%d", read, voice);
  else if (what == TURN) snprintf(path, sizeof path, "/api/device/read?turn=%s&voice=%d", read, voice);
  else snprintf(path, sizeof path, "/api/device/talk?hands=1&steps=1&voice=%d", voice);  // hands: it does what the brain asks; steps: it shows each
  int status = -1;
  for (int tries = 0; tries < 2 && status < 0; tries++) {
    if (!pk_cloud_link(url, sizeof url, path, token, sizeof token)) break;
    bool open = pk_port_stream_open(url, token);
    memset(token, 0, sizeof token);
    if (open && (status = send_up(talk)) == 200) receive(talk);
    pk_port_stream_close();
  }
  if (!status || status == 200) return;
  pk_port_talk_lock();
  if (mine(talk)) {
    if (status < 0) set_why(TX_TALK_SILENT);
    else if (status == 404) set_why(TX_TALK_OLD);
    else pk_say(t.shown.why, sizeof t.shown.why, TX_TALK_ERROR, PK_NUM(status));
    fail();
  }
  pk_port_talk_unlock();
}

static uint32_t at_talk;  // the last one the net task took

// Somebody started to talk: the connection is theirs.
static bool wanted(void) {
  pk_port_talk_lock();
  bool yes = fresh_one(at_talk);
  pk_port_talk_unlock();
  return yes;
}

void pk_talk_net(void) {
  for (;;) {
    pk_port_talk_lock();
    bool fresh = fresh_one(at_talk), voice = t.voice;
    int what = t.what;
    char read[sizeof t.read];
    memcpy(read, t.read, sizeof read);
    uint32_t talk = t.talk;
    if (fresh) at_talk = talk;
    pk_port_talk_unlock();
    if (fresh) {
      converse(talk, what, read, voice);
    } else {
      pk_ask_run(wanted);
      uint32_t wait = pk_rec_send(wanted);
      if (wait && !wanted()) pk_port_talk_wait(wait);
    }
  }
}
