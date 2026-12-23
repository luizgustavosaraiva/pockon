#include "pockon/drain.h"

#include <stdio.h>
#include <string.h>

#include "pockon/port.h"

#ifndef PK_SLOW_RAM
#define PK_SLOW_RAM
#endif

#define KEY "drain"
#define VERSION 1
#define STEP 5  // % of the battery in each row
#define OFF_CABLE_MS 30000  // a cable can seem gone for a second: only this long off it starts a new log

static PK_SLOW_RAM pk_drain_row_t rows[PK_DRAIN_ROWS], add;  // `add`: counted since the last step
static int count;
static bool loaded, stepped, running;
static uint32_t off_since;  // the cable, 0 while it is there
static uint32_t last, last_slept, rest_lit, rest_dark, rest_doze, rest_slept;  // ms under a whole second

static void load(void) {
  loaded = true;
  size_t n = pk_port_blob_get(KEY, rows, sizeof rows);
  count = (int)(n / sizeof *rows);
  if (n % sizeof *rows || (count && rows[0].version != VERSION)) count = 0;
}

static void keep(void) { pk_port_blob_set(KEY, rows, (size_t)count * sizeof *rows); }

static void more(uint32_t *seconds, uint32_t *rest, uint32_t ms) {
  *rest += ms;
  *seconds += *rest / 1000, *rest %= 1000;
}

static void up(uint16_t *n) { *n += *n < UINT16_MAX; }

void pk_drain_step(int battery, bool on_battery, bool lit, bool doze, uint32_t slept_ms, uint32_t now) {
  if (!loaded) load();
  uint32_t passed = now - last, slept = slept_ms - last_slept;
  last = now, last_slept = slept_ms;
  if (battery < 0 && on_battery) return;  // no reading yet
  if (!on_battery) {
    stepped = true;
    if (running && count) keep();  // the cable came back: what is there stays until it goes again
    running = false, off_since = 0, memset(&add, 0, sizeof add);
    return;
  }
  if (!running) {
    if (!off_since) off_since = now ? now : 1;
    if (now - off_since < OFF_CABLE_MS) return;
    running = true;
    // Started on the battery: the same discharge goes on. Else the cable was taken off now, and a new one begins.
    bool same = count && !stepped && battery <= rows[count - 1].to;
    stepped = true;
    if (same) rows[count - 1].restarts++;
    else count = 1, rows[0] = (pk_drain_row_t){.from = (uint8_t)battery, .to = (uint8_t)battery, .version = VERSION};
    rest_lit = rest_dark = rest_doze = rest_slept = 0;
    return;
  }
  pk_drain_row_t *r = &rows[count - 1];
  if (lit) more(&r->lit_s, &rest_lit, passed);
  else more(&r->dark_s, &rest_dark, passed);
  if (doze) more(&r->doze_s, &rest_doze, passed), more(&r->slept_s, &rest_slept, slept);
  for (int i = 0; i < PK_LIT_BYS; i++) r->lit[i] += add.lit[i];
  r->ignored += add.ignored;
  memset(&add, 0, sizeof add);
  if (battery >= r->to) return;  // the gauge can go up a little when the load falls
  r->to = (uint8_t)battery;
  if (r->from - r->to < STEP) return;
  if (count < PK_DRAIN_ROWS) rows[count++] = (pk_drain_row_t){.from = r->to, .to = r->to, .version = VERSION};
  keep();
}

void pk_drain_lit(pk_lit_by_t by) { up(&add.lit[by]); }
void pk_drain_ignored(void) { up(&add.ignored); }

int pk_drain_get(int i, pk_drain_row_t *out) {
  if (!loaded) load();
  if (i >= 0 && i < count) *out = rows[i];
  return count;
}

void pk_drain_print(void) {
  pk_drain_row_t r;
  for (int i = 0; i < pk_drain_get(i, &r); i++)
    printf("UI battery %d%% to %d%%: lit %lu s, dark %lu s, dozing %lu s, asleep %lu s; lit by touch %u, button %u, "
           "news %u; %u contacts ignored; %u restarts\n", r.from, r.to, (unsigned long)r.lit_s, (unsigned long)r.dark_s,
           (unsigned long)r.doze_s, (unsigned long)r.slept_s, r.lit[0], r.lit[1], r.lit[2], r.ignored, r.restarts);
}
