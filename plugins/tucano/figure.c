// SPDX-License-Identifier: Apache-2.0
#include "figure.h"

#include "num.h"

bool (*fig_short)(void);
static bool refused;  // some memory, since the face was asked for

static void *lend(size_t bytes) {
  void *p = api->alloc(bytes);
  while (!p && ((fig_short && fig_short()) || fig_shed())) p = api->alloc(bytes);
  refused |= !p;
  return p;
}

static const lender_t *lender(void) {
  static lender_t l;
  if (!l.alloc) l = (lender_t){lend, api->free, api->asset};
  return &l;
}

bool fig_shed(void) { return face_shed(lender()); }

static float seconds(int64_t since) { return (float)(int32_t)(api->now_ms() - since) / 1000; }

bool who_same(const who_t *a, const who_t *b) {
  return a->finish == b->finish && a->color == b->color && a->of == b->of && a->path == b->path && !strcmp(a->id, b->id) && !memcmp(&a->eyes, &b->eyes, sizeof a->eyes);
}

#define ROOMY 1.2f
static bool roomy(finish_t finish) { return finish == FLAT || finish == GLASS; }
spot_t fig_spot(const fig_t *f, spot_t s) {
  if (!f->face || !roomy(face_finish(f->face))) return s;
  float more = s.side * (ROOMY - 1);
  return (spot_t){s.x - more / 2, s.y - more * .55f, s.side + more};
}

static look_t look_of(const who_t *who) {
  return (look_t){.finish = who->finish, .color = who->color, .id = who->id, .of = who->of, .path = who->path, .eyes = who->eyes};
}
bool fig_kept(const who_t *who, int side) {
  look_t look = look_of(who);
  return face_kept(&look, roomy(who->finish) ? ceili((float)side * ROOMY) : side);
}

static void opened(fig_t *f, const who_t *who, int side, bool unseen) {
  if (f->face && f->side == side && who_same(&f->who, who)) return;
  fig_drop(f);
  f->who = *who, f->side = side;
  look_t look = look_of(&f->who);
  look.unseen = unseen;
  int grown = ceili((float)side * ROOMY);
  refused = false;
  f->face = face_open(lender(), &look, roomy(who->finish) ? grown : side);
  if (f->face && who->finish == PLUSH && face_finish(f->face) == FLAT) {  // no fur of it here: flat, and as big as those
    face_close(f->face), look.finish = FLAT;
    f->face = face_open(lender(), &look, grown);
  }
  if (!f->face) {  // as Tucano shows who has no character: until its drawing comes, or when there is no memory for it
    const look_t plain = {.finish = PLAIN, .color = who->color, .id = f->who.id};
    f->poor = refused, f->face = face_open(lender(), &plain, side);
  }
}

void fig_is(fig_t *f, const who_t *who, int side) { opened(f, who, side, false); }
void fig_ahead(fig_t *f, const who_t *who, int side) { opened(f, who, side, true); }

void fig_drop(fig_t *f) {
  if (f->face) face_close(f->face);
  *f = (fig_t){0};
}

bool fig_work(fig_t *f, int ms) {
  if (!f->face) return false;
  int64_t start = api->now_ms();
  bool was = face_ready(f->face);
  finish_t finish = face_finish(f->face);
  while (face_step(f->face) && api->now_ms() - start < ms) {}
  if (face_finish(f->face) != finish || was != face_ready(f->face)) f->moved = false;
  return face_ready(f->face);
}

void fig_arrive(fig_t *f) { f->born_at = api->now_ms(), f->act = REST, f->act_at = f->born_at, f->mix_at = 0, f->moved = false; }

void fig_does(fig_t *f, act_t act) {
  if (f->act == act && f->act_at) return;
  if (f->act_at && f->moved) f->from = f->pose, f->mix_at = api->now_ms();
  f->act = act, f->act_at = api->now_ms(), f->born_at = 0;
}

void fig_from(fig_t *f, const pose_t *pose) { f->from = f->pose = *pose, f->mix_at = api->now_ms(), f->moved = false; }

bool fig_lacks(const fig_t *f) { return f->face && !f->poor && f->who.finish >= FLAT && face_finish(f->face) == PLAIN; }

bool fig_gave_up(const fig_t *f) { return f->face && f->who.finish == GLASS && f->who.path && face_finish(f->face) == FLAT && !face_working(f->face); }

// Whether two poses would be told apart: `side` pixels.
static bool still(const pose_t *a, const pose_t *b, float side) {
  float k = side / 100, moved = absf(a->lift - b->lift) * k + absf(a->roll - b->roll) * .012f * side;
  moved = maxf(moved, (absf(a->sx - b->sx) + absf(a->sy - b->sy)) * side * .8f);
  moved = maxf(moved, (absf(a->yaw - b->yaw) + absf(a->pitch - b->pitch)) * side * .15f);
  moved = maxf(moved, (absf(a->gx - b->gx) + absf(a->gy - b->gy)) * 2 * k + (absf(a->ex - b->ex) + absf(a->ey - b->ey)) * k);
  moved = maxf(moved, (absf(a->blink - b->blink) + absf(a->squint - b->squint) + absf(a->arc - b->arc) + absf(a->jaw - b->jaw)) * 12 * k);
  for (int e = 0; e < 2; e++) moved = maxf(moved, (absf(a->eye[e].w - b->eye[e].w) + absf(a->eye[e].h - b->eye[e].h) + absf(a->eye[e].tilt - b->eye[e].tilt) * .1f) * k);
  return moved < .3f && a->ribbons == 0 && b->ribbons == 0;
}

bool fig_paint(fig_t *f, pic_t *p, float x, float y, float side, float loud, const back_t *back) {
  if (!f->face || !face_ready(f->face)) return p->w = 0, false;
  if (!f->act_at) f->act_at = api->now_ms();
  finish_t finish = face_finish(f->face);
  float t = (float)(int32_t)(api->now_ms() % 3600000) / 1000;
  pose_t pose;
  if (f->born_at) {
    pose = pose_arriving(finish, face_seed(f->face), t, seconds(f->born_at));
    if (seconds(f->born_at) >= ARRIVE_S) f->born_at = 0;
  } else {
    pose = pose_of(finish, f->act, face_seed(f->face), t, seconds(f->act_at), loud);
    if (f->mix_at) {
      float k = seconds(f->mix_at) / MIX_S;
      if (k >= 1) f->mix_at = 0;
      else pose_mix(&pose, &f->from, smooth01(k));
    }
  }
  if (p->w && f->on == p && f->moved && f->at[0] == x && f->at[1] == y && f->at[2] == side && still(&pose, &f->pose, side)) return false;
  // Around it: as far as this pose goes.
  float wide = side * (pose.ribbons > .01f ? FACE_RIBBONS : .12f + absf(pose.roll) * .006f + maxf(0, pose.sx - 1)), up = side * (.12f + absf(pose.roll) * .006f + maxf(0, pose.sy - 1) + maxf(0, -pose.lift) / 100);
  float down = side * (.11f + maxf(0, pose.lift) / 100);
  int x0 = floori(x - wide), y0 = floori(y - up), x1 = ceili(x + side + wide), y1 = ceili(y + side + down);
  const rect_t *r = &back->plate;
  if (back->inside) {
    if (x0 < r->x) x0 = r->x;
    if (y0 < r->y) y0 = r->y;
    if (x1 > r->x + r->w) x1 = r->x + r->w;
    if (y1 > r->y + r->h) y1 = r->y + r->h;
  }
  if (r->w && !back->inside && x0 < r->x + 2 * dot(3)) x0 = r->x + 2 * dot(3);  // not over the cut of its corners
  while ((x1 - x0) * (y1 - y0) > p->room && x1 - x0 > 8 && y1 - y0 > 8) x0++, x1--, y0++;
  if (!pic_at(p, x0, y0, x1 - x0, y1 - y0, back->inside ? back->color : back->ground)) return false;
  if (r->w && !back->inside) pic_rect(p, r->x, r->y, r->w, r->h, back->color);
  const canvas_t on = {p->px, p->w, p->h};
  face_draw(f->face, &on, x - (float)p->x, y - (float)p->y, side, &pose);
  f->pose = pose, f->moved = true, f->on = p, f->at[0] = x, f->at[1] = y, f->at[2] = side;
  return true;
}

// ---------------------------------------------------------------- its color, for the rest of the screen

static float shines(uint32_t rgb) {  // as the eye sees it, 0..1
  float l = 0;
  static const float PART[3] = {.2126f, .7152f, .0722f};
  for (int i = 0; i < 3; i++) l += PART[i] * pow_of((float)(rgb >> (16 - 8 * i) & 255) / 255, 2.2f);
  return l;
}
uint32_t light_of(uint32_t color) {  // 6 to 1 on black
  while (shines(color) < .25f)
    for (int s = 0; s < 24; s += 8) {
      uint32_t c = color >> s & 255;
      color = (color & ~(255u << s)) | (c + (255 - c) / 8 + 1) << s;
    }
  return color;
}
uint32_t action_of(uint32_t color, bool *dark) {  // 4.5 to 1 with its words
  if ((*dark = shines(color) > .28f)) return color;
  while (shines(color) > .183f) color = shade_of(color, .95f);
  return color;
}
