// SPDX-License-Identifier: Apache-2.0
#include "motion.h"

#include "num.h"
#include "shape.h"

static float wave(float t, float period, float phase) {
  t = t / period + phase / TAU;
  return sinf((t - (float)floori(t)) * TAU);
}
static float part_of(float t, float period) {  // 0..1 of the turn it is in
  t /= period;
  return t - (float)floori(t);
}

// ---------------------------------------------------------------- Open Bot Avatar's

static float blink_at(uint32_t seed, float t) {
  float shut = 0;
  int slot = floori(t / 4.2f);
  for (int s = slot - 1; s <= slot; s++) {
    float start = (float)s * 4.2f + .5f + noise(seed, s * 2) * 2.9f;
    for (int twice = 0; twice < (noise(seed, s * 2 + 1) > .8f ? 2 : 1); twice++) {
      float u = (t - start - (float)twice * .34f) / .19f;
      if (u > 0 && u < 1) shut = maxf(shut, sinf(PI * u));
    }
  }
  return shut;
}

static void wander(uint32_t seed, float t, pose_t *p) {  // short stops between quick looks
  int s = floori(t / 1.9f);
  float at[2][2] = {{0, 0}, {0, 0}}, e = smooth01((t - (float)s * 1.9f) / .16f);
  for (int i = 0; i < 2; i++) {
    int k = (s - 1 + i) * 3;
    if (noise(seed, 1000 + k) < .4f) continue;
    at[i][0] = (noise(seed, 1001 + k) * 2 - 1) * .6f, at[i][1] = (noise(seed, 1002 + k) * 2 - 1) * .35f;
  }
  p->gx = mixf(at[0][0], at[1][0], e), p->gy = mixf(at[0][1], at[1][1], e);
}
static void dart(uint32_t seed, float t, pose_t *p) {  // from one thing to the next, mostly down at the work
  int s = floori(t / .62f);
  float e = smooth01((t - (float)s * .62f) / .12f), at[2][2];
  for (int i = 0; i < 2; i++) at[i][0] = (noise(seed, 2001 + (s - 1 + i) * 3) * 2 - 1) * .8f, at[i][1] = .1f + noise(seed, 2002 + (s - 1 + i) * 3) * .5f;
  p->gx = mixf(at[0][0], at[1][0], e), p->gy = mixf(at[0][1], at[1][1], e);
}

#define TURN_S 1.5f
static float turn_into(uint32_t seed, float age) {  // seconds into a turn of the ribbons; -1 between them
  float first = 1.2f + 1.2f * noise(seed, 41);
  if (age < first) return -1;
  int n = (int)((age - first) / 7.5f);
  for (int k = n; k >= 0 && k >= n - 1; k--) {
    float start = first + (float)k * 7.5f + (k ? 1.5f * noise(seed, 60 + k) : 0);
    if (age >= start && age < start + TURN_S) return age - start;
  }
  return -1;
}

static void breathe(uint32_t seed, float t, float pace, pose_t *p) {
  float breath = wave(t, 3.4f * pace, -PI / 2);
  p->yaw = .07f * wave(t, 6.1f * pace, 0), p->pitch = .04f * wave(t, 4.7f * pace, 1), p->roll = 1.6f * wave(t, 5.3f * pace, 2);
  p->lift = -.45f * (1 + breath), p->sy = 1 + .012f * breath, p->sx = 1 - .008f * breath;
  p->blink = blink_at(seed, t), wander(seed, t, p);
}

static void drawn(act_t act, uint32_t seed, float t, float since, float loud, pose_t *p) {
  t += noise(seed, 7) * 10;  // two of them never move together
  if (act == WORK) {
    float beat = wave(t, .7f, 0), into = turn_into(seed, since);
    p->yaw = .08f * wave(t, 2.3f, .4f), p->pitch = -.05f, p->roll = 3 + .6f * beat, p->lift = -.3f * (.5f + .5f * beat);
    p->sy = .99f - .008f * beat, p->sx = 1.005f + .005f * beat, p->squint = .25f;
    dart(seed, t, p), p->blink = blink_at(seed, t * 1.3f);
    if (into < 0) return;
    float e = 6.2f * into, turn = TAU * (1 - (1 + e) * exp_of(-e)), swell = sinf(turn / 2);
    p->ribbons = clampf(into / .16f, 0, 1) * clampf((TURN_S - into) / .5f, 0, 1), p->sweep = turn;
    p->yaw += .22f * swell, p->roll += 3 * swell, p->lift -= 1.2f * swell;
    p->gx = clampf(p->gx * (1 - swell) - .85f * sinf(turn), -1, 1), p->gy = p->gy * (1 - swell) - .3f * swell;
  } else if (act == CHEER) {
    float u = part_of(t, .92f), air = 4 * u * (1 - u), land = clampf(1 - minf(u, 1 - u) / .12f, 0, 1);
    p->lift = -3.2f * air, p->sy = 1 - .09f * land + .03f * air, p->sx = 1 + .07f * land - .015f * air;
    p->roll = 4.5f * wave(t, 1.84f, 0), p->yaw = .1f * wave(t, 1.84f, .6f), p->arc = 1;
  } else if (act == SLEEP) {
    breathe(seed, t, 1.7f, p), p->gx = 0, p->gy = 1, p->blink = 1, p->roll = 4 + p->roll * .5f, p->pitch -= .06f;
  } else {
    breathe(seed, t, act == ASK ? .8f : 1, p);
    if (act == REST) return;
    // It turns to the person and looks at them, as when the library's looks at what it is shown.
    p->yaw = p->yaw * .3f + .24f, p->pitch = p->pitch * .3f - .08f, p->gx *= .25f, p->gy *= .25f;
    if (act == LISTEN) p->lift -= 1.2f, p->roll = p->roll * .3f - 3 - loud * 1.5f, p->sy += .01f + .015f * loud;
    if (act == SPEAK) p->sy += .05f * loud, p->sx -= .025f * loud, p->lift -= 1.6f * loud, p->roll *= .6f, p->squint = .15f * loud;
    if (act == ASK) {  // a little hop to call, now and then
      float u = part_of(since, 3) / .3f, air = u < 1 ? 4 * u * (1 - u) : 0;
      p->lift -= 4 * air, p->sy += .03f * air, p->roll -= 4;
    }
  }
}

// ---------------------------------------------------------------- Tucano's plush

enum { CALM, CURIOUS, WINK, PUZZLED, NOTICING, EXCITED, WIDE, SLEEPY };
static const eyelook_t LOOK[][2] = {
    {{7.4f, 16, 0, 0, 0}, {7.4f, 16, 0, 0, 0}},          {{8, 17, -9, 0, 0}, {6.6f, 12.5f, -9, 0, -2}},
    {{7.6f, 16, 5, 0, 0}, {13.5f, 4, -7, 0, 1}},         {{7.4f, 16, -6, 0, 0}, {10, 6.6f, 22, 0, 1}},
    {{9, 19, 0, 0, -1}, {9, 19, 0, 0, -1}},              {{11.5f, 15, -5, 0, 0}, {11.5f, 15, 8, 0, 0}},
    {{11, 14, 8, 0, 0}, {14, 14, 0, 1, -1}},             {{13, 4.4f, 6, 0, 0}, {13, 4.4f, -6, 0, 0}}};
static void look(pose_t *p, int which, float k) {
  for (int e = 0; e < 2; e++) {
    eyelook_t *o = &p->eye[e];
    const eyelook_t *l = &LOOK[which][e];
    *o = (eyelook_t){mixf(o->w, l->w, k), mixf(o->h, l->h, k), mixf(o->tilt, l->tilt, k), mixf(o->x, l->x, k), mixf(o->y, l->y, k)};
  }
}

// Between the steps of a movement, each {when 0..1, value}, eased as CSS does in between.
typedef struct { float at, v; } key_t;
static float keys(const key_t *k, int n, float u) {
  for (int i = 1; i < n; i++)
    if (u <= k[i].at) return mixf(k[i - 1].v, k[i].v, smooth01((u - k[i - 1].at) / (k[i].at - k[i - 1].at)));
  return k[n - 1].v;
}
#define KEYS(u, ...) keys((const key_t[]){__VA_ARGS__}, sizeof((const key_t[]){__VA_ARGS__}) / sizeof(key_t), u)

static void hop(pose_t *p, float u) {
  p->lift += KEYS(u, {0, 0}, {.15f, 0}, {.45f, -11}, {.75f, 0}, {1, 0}), p->roll += KEYS(u, {0, 0}, {.15f, 0}, {.45f, 5}, {.75f, 0}, {1, 0});
  p->sx *= KEYS(u, {0, 1}, {.15f, 1.05f}, {.45f, 1}, {.75f, 1.05f}, {1, 1}), p->sy *= KEYS(u, {0, 1}, {.15f, .93f}, {.45f, 1}, {.75f, .94f}, {1, 1});
}
static void jump(pose_t *p, float u) {
  p->lift += KEYS(u, {0, 0}, {.12f, 0}, {.34f, -15}, {.56f, 0}, {.74f, -4.5f}, {.88f, 0}, {1, 0});
  p->roll += KEYS(u, {0, 0}, {.12f, 0}, {.34f, -6}, {.56f, 0}, {.74f, 3}, {1, 0});
  p->sx *= KEYS(u, {0, 1}, {.12f, 1.08f}, {.34f, .96f}, {.56f, 1.07f}, {.74f, 1}, {.88f, 1.02f}, {1, 1});
  p->sy *= KEYS(u, {0, 1}, {.12f, .88f}, {.34f, 1.05f}, {.56f, .9f}, {.74f, 1}, {.88f, .97f}, {1, 1});
}
static float held(float s, float len) { return smooth01(s / .18f) * smooth01((len - s) / .18f); }  // in, there and out

static void plush(act_t act, uint32_t seed, float t, float since, float loud, pose_t *p) {
  t += noise(seed, 7) * 10;
  look(p, CALM, 1);
  if (act == SLEEP) {
    float u = part_of(t, 3.6f);
    look(p, SLEEPY, 1), p->lift += KEYS(u, {0, 0}, {.55f, 2}, {.7f, -.6f}, {1, 0}), p->sx = KEYS(u, {0, 1}, {.55f, 1.03f}, {.7f, 1}, {1, 1});
    p->sy = KEYS(u, {0, 1}, {.55f, .95f}, {.7f, 1}, {1, 1});
    return;
  }
  float shut = part_of(t, 4.6f);
  p->blink = shut > .95f ? 1 - absf(shut - .975f) / .025f : 0;
  if (act == WORK) {
    float u = .5f - .5f * wave(t, .64f, PI / 2), read = part_of(t, 1.3f);
    p->lift = -2 * u, p->sx = 1 + .01f * u, p->sy = 1 - .015f * u;
    p->ex = KEYS(read, {0, -4}, {.75f, 4}, {1, -4}), p->ey = 3;
  } else if (act == CHEER) {
    look(p, EXCITED, 1), p->blink = 0;
    hop(p, part_of(since, .75f));
  } else if (act == ASK) {
    float u = part_of(since, 3);
    look(p, WIDE, 1), p->roll = -5;
    p->lift += KEYS(u, {0, 0}, {.08f, -9}, {.15f, 0}, {.22f, -5}, {.3f, 0}, {1, 0});
    p->sx = KEYS(u, {0, 1}, {.08f, 1}, {.15f, 1.04f}, {.22f, 1}, {1, 1}), p->sy = KEYS(u, {0, 1}, {.08f, 1}, {.15f, .94f}, {.22f, 1}, {1, 1});
  } else {
    float in = .5f - .5f * wave(t, 3.6f, PI / 2);
    p->sx = 1 - .008f * in, p->sy = 1 + .014f * in;
    if (act == LISTEN) look(p, NOTICING, 1), p->lift -= 3 + loud * 1.5f, p->sy += .015f * loud;
    if (act == SPEAK) p->sy += .05f * loud, p->sx -= .02f * loud, p->lift -= 1.5f * loud, p->roll = 1.5f * wave(t, 2.6f, 0), look(p, NOTICING, .5f * loud);
    if (act != REST) return;
    // A moment every six seconds or so.
    int n = floori(t / 6);
    float s = t - (float)n * 6 - 2 * noise(seed, 300 + n);
    int what = (int)(noise(seed, 700 + n) * 7);
    if (s < 0) return;
    if (what < 2 && s < 1.5f) p->ex = (what ? 4.5f : -4.5f) * held(s, 1.5f), p->ey = -held(s, 1.5f);
    if (what == 2 && s < .7f) p->blink = absf(sinf(s / .7f * TAU));
    if (what == 3 && s < 1.2f) look(p, WINK, held(s, 1.2f)), p->roll += 7 * held(s, 1.2f);
    if (what == 4 && s < 1.9f) look(p, CURIOUS, held(s, 1.9f)), p->roll += 7 * held(s, 1.9f);
    if (what == 5 && s < 1.1f) look(p, EXCITED, held(s, 1.1f)), hop(p, s / 1.1f);
    if (what == 6 && s < 2.2f) look(p, SLEEPY, held(s, 2.2f)), p->lift += 2 * held(s, 2.2f), p->sy -= .04f * held(s, 2.2f);
  }
}

// ---------------------------------------------------------------- the plain square and the Tuca

static void simple(finish_t finish, act_t act, uint32_t seed, float t, float since, float loud, pose_t *p) {
  t += noise(seed, 7) * 10;
  float breath = wave(t, act == SLEEP ? 5 : 3.6f, 0), every = 4.4f + 2.7f * noise(seed, 8), shut = part_of(t, every);
  p->sy = 1 + .007f * breath, p->sx = 1 - .004f * breath, p->lift = -.3f * (1 + breath);
  p->blink = shut > .94f ? 1 - absf(shut - .97f) / .03f : 0;
  if (act == WORK) {
    p->jaw = .5f - .5f * wave(t, 1.2f, PI / 2);
    float u = part_of(t, 1.8f);  // it reads
    p->gx = KEYS(u, {0, -1}, {.45f, 1}, {.55f, 1}, {1, -1}), p->gy = 1;
  }
  if (act == CHEER) p->arc = 1, p->blink = 0, hop(p, part_of(since, .75f));
  if (act == SLEEP) p->blink = 1;
  if (act == LISTEN) p->lift -= 1.5f + loud, p->roll = -3 - loud, p->gy = -.4f;
  if (act == SPEAK) p->jaw = loud, p->sy += (finish == TUCA ? .02f : .045f) * loud, p->sx -= .02f * loud, p->lift -= 1.4f * loud, p->roll = 1.2f * wave(t, 2.6f, 0);
  if (act == ASK) {
    float u = part_of(since, 3);
    p->roll = -4, p->lift += KEYS(u, {0, 0}, {.08f, -8}, {.15f, 0}, {.22f, -4}, {.3f, 0}, {1, 0}), p->jaw = KEYS(u, {0, 0}, {.08f, 1}, {.15f, 0}, {.22f, .8f}, {.3f, 0}, {1, 0});
  }
}

pose_t pose_of(finish_t finish, act_t act, uint32_t seed, float t, float since, float loud) {
  pose_t p = {.sx = 1, .sy = 1};
  if (finish == FLAT || finish == GLASS) drawn(act, seed, t, since, loud, &p);
  else if (finish == PLUSH) plush(act, seed, t, since, loud, &p);
  else simple(finish, act, seed, t, since, loud, &p);
  return p;
}

pose_t pose_arriving(finish_t finish, uint32_t seed, float t, float since) {
  pose_t p = pose_of(finish, REST, seed, t, 0, 0);
  float u = clampf(since / ARRIVE_S, 0, 1), in = smooth01(u / .3f);
  p.sx *= .55f + .45f * in, p.sy *= .55f + .45f * in, p.blink *= 0;
  if (finish == PLUSH) look(&p, EXCITED, 1 - smooth01((u - .7f) / .3f));
  else p.arc = 1 - smooth01((u - .6f) / .4f);
  jump(&p, u);
  return p;
}

void pose_mix(pose_t *to, const pose_t *from, float k) {
  // The ribbons stay where whoever shows them has taken them, or they would wind back while they fade.
  float sweep = to->ribbons > 0 ? to->sweep : from->sweep;
  float *a = (float *)to;
  const float *b = (const float *)from;
  for (size_t i = 0; i < sizeof *to / sizeof(float); i++) a[i] = mixf(b[i], a[i], k);
  to->sweep = sweep;
}
