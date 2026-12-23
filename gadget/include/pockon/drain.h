// Where the battery goes (docs/power.md): since the cable came off, what the gadget did for each 5% it lost. Kept in the
// settings, so it is still there after a restart. The person who asks why a charge lasted so little gets an answer.
#pragma once
#include <stdbool.h>
#include <stdint.h>

#include "pockon/ui.h"

typedef enum { PK_LIT_BY_TOUCH, PK_LIT_BY_BUTTON, PK_LIT_BY_NEWS, PK_LIT_BYS } pk_lit_by_t;

// All of it adds up from the start of the row to its end.
typedef struct {
  uint8_t from, to;           // battery, %
  uint8_t restarts;
  uint8_t version;            // of this layout
  uint32_t lit_s, dark_s;     // the screen on (or dim), and off
  uint32_t doze_s;            // of the dark, how long the chip was allowed to doze
  uint32_t slept_s;           // of that, how long it really slept, as the board measured it
  uint16_t lit[PK_LIT_BYS];   // times the screen lit, by what
  uint16_t ignored;           // contacts on the dark screen that were no tap: a pocket, a hand
} pk_drain_row_t;

#define PK_DRAIN_ROWS 21

void pk_drain_step(int battery, bool on_battery, bool lit, bool doze, uint32_t slept_ms, uint32_t now);
void pk_drain_lit(pk_lit_by_t by);
void pk_drain_ignored(void);
int pk_drain_get(int i, pk_drain_row_t *out);  // how many rows there are; `out` gets row i, when it is one of them
void pk_drain_print(void);                     // to the log, one line each
