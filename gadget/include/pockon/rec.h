// Recording a conversation, whose minutes the Pockon service writes (docs/recorder.md), in the portable core. The sound
// is Opus, 24 kHz mono at 16 kbit/s, cut in parts of up to half a minute. Each part goes to the service as soon as it is
// closed; without internet the parts wait in the flash, and go when it is back, also after a restart.
//
// Who does what: the talk's audio task records (pk_rec_take), its net task sends (pk_rec_send), and the link's task keeps
// parts in the flash (pk_rec_keep): the stacks of the talk's tasks are in the PSRAM, which is away during a write.
#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "pockon/talk.h"
#include "pockon/text.h"

#define PK_REC_PART_MS 30000
#define PK_REC_MAX_MS (2 * 60 * 60 * 1000)

typedef enum { PK_REC_IDLE, PK_REC_LIVE, PK_REC_PAUSED } pk_rec_state_t;

typedef struct {
  pk_rec_state_t state;
  int seconds;                    // recorded, pauses left out
  uint8_t level[PK_TALK_LEVELS];  // how loud, 0..100, the newest last
  bool away;                      // the parts do not reach the service now
  bool pending;                   // something recorded was not delivered yet
  int room_min;                   // minutes that still fit here without the service
  uint32_t ended;                 // another number each time one ended by itself, for the reason `why`
  pk_tx_t why;
} pk_rec_t;

void pk_rec_init(void);  // once the port's locks are there; finds what a restart left behind
// TX_NONE when it started; else why not. A talk going on ends.
pk_tx_t pk_rec_start(void);
void pk_rec_pause(bool on);
void pk_rec_stop(void);
void pk_rec_status(pk_rec_t *out);
bool pk_rec_on(void);  // recording or paused: nobody else has the microphone
// Everything here belongs to an account that is no longer this gadget's: forgets it.
void pk_rec_forget(void);
// Before a restart or turning off, from a task whose stack is in the internal RAM: ends it and keeps every part.
void pk_rec_save(void);

// In the talk's audio task: records while it should. `enc` and `pcm` are the talk's.
bool pk_rec_wants(void);
struct OpusEncoder;
void pk_rec_take(struct OpusEncoder *enc, int16_t *pcm);
// In the talk's net task: sends the next part, if any. Returns the ms until there is something to do again.
uint32_t pk_rec_send(bool (*busy)(void));
// In the link's task, at every step.
void pk_rec_keep(void);

// For the packages, which share a part of the flash: whether a recording is at `at` there, and where that place ends.
size_t pk_rec_holds(size_t at);
