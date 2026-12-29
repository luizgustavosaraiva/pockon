// Talking to the gadget (docs/voice.md), in the portable core: what the person says goes to the Pockon service as it is
// said, and the answer comes back as text and as a voice, played while it still arrives. Both ways the voice is Opus,
// 24 kHz mono at about 24 kbit/s (2.5 KB a second).
//
// The port runs pk_talk_audio() and pk_talk_net() in two tasks of their own, made at the first talk.
#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define PK_TALK_RATE 24000
#define PK_TALK_LEVELS 24

typedef enum {
  PK_TALK_IDLE,
  PK_TALK_LISTENING,  // the person speaks
  PK_TALK_SENDING,    // they let go: the service is hearing it
  PK_TALK_THINKING,   // `heard` is what they said
  PK_TALK_REPLY,      // `reply` grows, and its voice plays
  PK_TALK_DONE,       // the answer is whole, and said
  PK_TALK_FAILED,     // `why` says why
} pk_talk_state_t;

typedef struct {
  pk_talk_state_t state;
  uint32_t rev;                   // another number whenever a text below changed
  uint8_t level[PK_TALK_LEVELS];  // listening: how loud, 0..100, the newest last
  int left_s;                     // listening: seconds until it is sent by itself
  int at;                         // the reply's voice is on the sentence that starts at this byte
  int said;                       // how much of the voice was played, 0..100
  int loud;                       // how loud its voice is now, 0..100
  bool voice;                     // the reply has a voice
  char heard[1504], reply[1536];
  char step[72], where[64];       // thinking: what the brain does now, in a person's words, and with what; or ""
  char why[208];                  // failed: why. Else, when not empty, why the reply has no voice
} pk_talk_t;

// Starts listening; whatever was going on ends. `voice`: false for an answer in text only (the volume is at zero).
void pk_talk_begin(bool voice);
// Reads the whole of a notice (pk_msg_t.whole): the same states from PK_TALK_THINKING on, with nobody speaking.
void pk_talk_read(const char *id, bool voice);
// For a plugin (docs/core-api.md). hear: only what the person says, which ends in PK_TALK_DONE with `heard`, whole. say: its
// words in the owner's voice, from PK_TALK_THINKING on; `as`, when not empty, is who speaks (plugin/who), who may have
// another.
void pk_talk_hear(void);
void pk_talk_say(const char *text, const char *as);
// The person let go: what they said is sent, or forgotten.
void pk_talk_end(bool send);
// Ends it all, the answer's voice too.
void pk_talk_stop(void);
// Keep `out` between calls: its texts are copied only when they changed.
void pk_talk_status(pk_talk_t *out);

// The same, with a recording's minutes (pockon/rec.h).
void pk_talk_memo(int id, bool voice);  // one of the person's notes
void pk_talk_turn(int id, bool voice);  // something said before, with its answer (host->said)
void pk_talk_minutes(const char *id, bool voice);
int pk_loudness(const int16_t *pcm, int samples);  // 0..100, for the bars

// The two tasks; they never return.
void pk_talk_audio(void);
void pk_talk_net(void);
