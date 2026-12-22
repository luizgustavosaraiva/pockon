// A bubble level: the first plugin that uses something of the gadget with a permission (motion:read). Lay the Pockon on
// something flat; the bubble goes to the side that is higher, and turns yellow when it is level.
#include <math.h>
#include <stdio.h>
#include <stdlib.h>

#include "pockon/plugin.h"

enum { LOOK = 1 };
#define EVERY_MS 40
#define WELL 27  // the well's side, in steps; the bubble has 7 and moves 9 to each side
#define FAR 9

static const pk_api_t *api;
static float x, y, z = 1000;  // smoothed
static int seen;              // readings so far; under 0, how many did not come
static int dx, dy, tenths;    // what is on the screen

static bool init(const pk_api_t *a) {
  api = a;
  return true;
}

static int whole(float v) { return (int)(v < 0 ? v - 0.5f : v + 0.5f); }
static int to_steps(float g) {  // about 2 degrees a step
  int s = whole(-g / 35);
  return s > FAR ? FAR : s < -FAR ? -FAR : s;
}

static void look(void) {
  pk_motion_t m;
  if (!api->motion(&m)) {
    if (seen <= 0 && seen > -10 && --seen == -10) api->redraw();  // the sensor takes a moment to wake
    return;
  }
  float k = seen > 0 ? 0.2f : 1;
  seen = 1;
  x += (m.x - x) * k, y += (m.y - y) * k, z += (m.z - z) * k;
  int nx = to_steps(x), ny = to_steps(y);
  int t = whole(atan2f(sqrtf(x * x + y * y), z < 0 ? -z : z) * 572.9578f);
  if (nx == dx && ny == dy && abs(t - tenths) < 2) return;  // still: nothing to draw
  dx = nx, dy = ny, tenths = t;
  api->redraw();
}

static void draw(void) {
  const pk_canvas_t *c = api->canvas();
  api->title(api->t("title"));
  if (seen == -10) {
    api->paragraph(PK_SIZE_BODY, (int16_t)(c->h / 2), 2, api->tone(PK_TONE_SILVER), api->t("none"));
    return;
  }
  int u = c->round ? 7 : 5, side = WELL * u, left = (c->w - side) / 2, top = c->top + 4;
  api->rect(left, top, side, side, true, api->tone(PK_TONE_GRAPHITE));
  for (int i = 0; i < 2; i++) {  // the cross, open in the middle
    int at = i ? 18 * u : 0;
    api->rect(left + 13 * u, top + at, u, 9 * u, false, api->tone(PK_TONE_RAISED));
    api->rect(left + at, top + 13 * u, 9 * u, u, false, api->tone(PK_TONE_RAISED));
  }
  api->rect(left + 9 * u, top + 9 * u, 9 * u, 9 * u, true, api->tone(PK_TONE_RAISED));
  bool level = tenths < 10;
  api->rect(left + (10 + dx) * u, top + (10 + dy) * u, 7 * u, 7 * u, true, api->tone(level ? PK_TONE_YELLOW : PK_TONE_PAPER));
  char words[20];
  snprintf(words, sizeof words, "%d.%d°", tenths / 10, tenths % 10);
  api->pixel_text(c->w / 2, top + side + 12, 4, PK_ALIGN_CENTER, api->tone(level ? PK_TONE_YELLOW : PK_TONE_PAPER), words);
}

static void on_event(const pk_event_t *ev) {
  switch (ev->kind) {
    case PK_EV_OPEN: api->timer(LOOK, EVERY_MS, true); break;
    case PK_EV_CLOSE: api->timer_stop(LOOK); break;
    case PK_EV_TIMER: look(); break;
    case PK_EV_DRAW: draw(); break;
    default: break;
  }
}

PK_PLUGIN(init, on_event)
