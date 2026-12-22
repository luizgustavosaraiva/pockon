// What a plugin asks its other half on the Pockon service (docs/core-api.md): one short request and its answer, over the
// talk's connection and in its task (pockon/talk.h), so it costs no task and no internal RAM of its own.
#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define PK_ASK_MAX 1024     // what is asked, in bytes
#define PK_ANSWER_MAX 4096  // what comes back

// Sends `data` for the plugin `id`. False when it is too long, or another request is on its way.
bool pk_ask_start(const char *id, const void *data, size_t len);
// The answer, once: false while there is none. `ok` false: `data` is why, in words. `data` ends in a zero that `len` does
// not count, and stays until pk_ask_done().
typedef struct { char id[24]; bool ok; const char *data; size_t len; } pk_answer_t;
bool pk_ask_answer(pk_answer_t *out);
void pk_ask_done(void);
// Nobody waits for the answer to this plugin any more.
void pk_ask_drop(const char *id);

// In the talk's network task: does what was asked, if anything. `busy` true ends it, to be done again later: a person
// who wants to talk goes first.
void pk_ask_run(bool (*busy)(void));
