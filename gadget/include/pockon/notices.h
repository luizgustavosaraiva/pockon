// The one queue of what waits for the person (docs/notices.md): the notices and approvals of the service, and those of
// the plugins. It keeps and orders them; ui.c shows them. Nothing here draws, sounds or waits.
#pragma once
#include "pockon/plugin.h"
#include "pockon/port.h"
#include "pockon/ui.h"

#define PK_QUEUE_PLUGINS 12  // of the plugins; the service's have their own places, and none takes another's
#define PK_QUEUE_MAX (PK_MSG_MAX + PK_QUEUE_PLUGINS)

typedef struct {
  pk_msg_t m;           // of a plugin: `from` is its name, `ask` when it has options, `id` its own (or none)
  bool used, local;     // local: not the service's
  char plugin[24];      // whose; "" the core's own
  pk_notice_kind_t kind;
  int count;            // how many became this one
  char who[120];        // the names of who they are from, each once, with a line break between; "" none
  char many[40];        // the title for several, with %d; "" the core's
  bool told;            // it was announced
  bool later;           // the person left it for later: it waits in the list, and does not come up again by itself
  bool own;             // `clip` is its sound; else the core's
  pk_clip_t clip;
  int rings;            // of an urgent one
  uint32_t rang, seq;
} pk_queued_t;

// `n`, already checked, from plugin `id` with the name `from`. Several news, or several answers, of one plugin become one.
// NULL when there is no room.
pk_queued_t *pk_queue_put(const char *id, const char *from, const pk_notice_t *n);
// The service's, as it says them now: get(i, out) gives each. The ones that it no longer has leave.
void pk_queue_sync(bool (*get)(int i, pk_msg_t *out));
void pk_queue_drop(pk_queued_t *q);
// Of plugin `id`: the one with its own name `ref` leaves.
void pk_queue_over(const char *id, const char *ref);
// The person opened plugin `id`: what it told is seen, and what waits for a decision is in its hands.
void pk_queue_opened(const char *id);
// Those whose plugin `gone` says is no longer here.
void pk_queue_clean(bool (*gone)(const char *id));

// In the order they are for the person: a decision, what is urgent, an answer, news; the oldest first in each.
pk_queued_t *pk_queue_at(int n);  // NULL past the last
int pk_queue_place(const pk_queued_t *q);  // which one it is, however the order changes
pk_queued_t *pk_queue_in(int place);       // and back: NULL when it left
// The first that comes up by itself, but for the decisions of plugin `except` (or NULL).
pk_queued_t *pk_queue_next(const char *except);
int pk_queue_count(void), pk_queue_waiting(void);  // all of them; those that wait for a decision
int pk_queue_after(const pk_queued_t *q);          // how many come up after this one
int pk_queue_rank(const pk_queued_t *q);           // 0 first
bool pk_queue_waits(const pk_queued_t *q);         // for a decision
uint32_t pk_queue_rev(void);                       // another number whenever something changed
void pk_queue_changed(void);

// The title of several: "3 answers". `many` is the core's words when the plugin gave none.
void pk_queue_title(const pk_queued_t *q, const char *many, char *out, size_t n);
// Who they are from: "Lia, Theo and Bento".
void pk_queue_who(const pk_queued_t *q, const char *and_, char *out, size_t n);
void pk_queue_clear(void);  // for the tests
