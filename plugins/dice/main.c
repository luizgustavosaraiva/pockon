// The sample plugin: a die. A whole plugin in one file, to copy from (docs/creating-a-plugin.md): a screen in the
// gadget's own look, a button, a timer, a sound, texts in two languages and a value that survives a restart.
#include "pockon/plugin.h"

enum { ROLL = 1, TURN = 1 };  // the button; the timer
#define TURNS 9               // faces shown before it stops

static const pk_api_t *api;
static uint8_t face = 5;
static int turns;  // left

static bool init(const pk_api_t *a) {
  api = a;
  return true;
}

static void draw(void) {
  static const bool PIP[7][9] = {{0}, {0, 0, 0, 0, 1}, {0, 0, 1, 0, 0, 0, 1}, {0, 0, 1, 0, 1, 0, 1},
                                 {1, 0, 1, 0, 0, 0, 1, 0, 1}, {1, 0, 1, 0, 1, 0, 1, 0, 1}, {1, 0, 1, 1, 0, 1, 1, 0, 1}};
  const pk_canvas_t *c = api->canvas();
  api->title(api->t("title"));
  int step = (c->bottom - c->top) / 11, side = 9 * step;  // 9 steps, and one free over and under it
  int x = (c->w - side) / 2, y = c->top + (c->bottom - c->top - side) / 2;
  api->rect(x, y, side, side, true, api->tone(PK_TONE_PAPER));
  for (int i = 0; i < 9; i++)
    if (PIP[face][i])
      api->rect(x + (1 + 3 * (i % 3)) * step, y + (1 + 3 * (i / 3)) * step, step, step, false,
                api->tone(turns ? PK_TONE_SILVER : PK_TONE_ORANGE));
  api->button(PK_PLACE_ONE, turns ? PK_BUTTON_OFF : PK_BUTTON_MAIN, api->t("roll"), ROLL);
}

static void turn(void) {
  uint8_t next = 1 + api->random() % 6;
  if (turns && next == face) next = next % 6 + 1;  // while it rolls, every turn is seen
  face = next;
  if (turns && --turns) {
    api->timer(TURN, 60 + (TURNS - turns) * 15, false);  // slower and slower
  } else {
    api->set("face", &face, 1);
    api->cue(PK_CUE_DONE);
  }
  api->redraw();
}

static void on_event(const pk_event_t *ev) {
  switch (ev->kind) {
    case PK_EV_START:
      if (!api->get("face", &face, 1) || face < 1 || face > 6) face = 5;
      break;
    case PK_EV_DRAW: draw(); break;
    case PK_EV_ACTION:
      if (!turns) turns = TURNS, turn();
      break;
    case PK_EV_TIMER: turn(); break;
    default: break;
  }
}

PK_PLUGIN(init, on_event)
