// SPDX-License-Identifier: Apache-2.0
#include "glass.h"

#include "num.h"

#define FIELD_ONE 1000.0f
#define PAD 4.5f
#define REACH 4.0f
#define JOIN 1.1f
#define F0 .04f

typedef struct { float x, y, z; } v3;

static inline float dot3(v3 a, v3 b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static inline v3 along(v3 a, v3 d, float t) { return (v3){a.x + d.x * t, a.y + d.y * t, a.z + d.z * t}; }
static inline v3 unit3(v3 a) {
  float k = 1 / sqrtf(maxf(dot3(a, a), 1e-12f));
  return (v3){a.x * k, a.y * k, a.z * k};
}
static inline v3 turn3(const float *m, v3 a) {
  return (v3){m[0] * a.x + m[1] * a.y + m[2] * a.z, m[3] * a.x + m[4] * a.y + m[5] * a.z, m[6] * a.x + m[7] * a.y + m[8] * a.z};
}
static inline v3 back3(const float *m, v3 a) {
  return (v3){m[0] * a.x + m[3] * a.y + m[6] * a.z, m[1] * a.x + m[4] * a.y + m[7] * a.z, m[2] * a.x + m[5] * a.y + m[8] * a.z};
}

static inline float smax(float a, float b, float k) {
  float h = maxf(k - absf(a - b), 0) / k;
  return maxf(a, b) + h * h * k * .25f;
}
static inline int16_t stored(float d) { return (int16_t)(clampf(d, -32, 32) * FIELD_ONE); }

// ---------------------------------------------------------------- the volume

enum { OUTLINE, SOFTEN, FILL, SMOOTH, LIGHT, DONE };

static void soften(glass_t *g, const part_t *p) {  // one pass: rounds the slab inside, its outline stays
  int n = g->n;
  float rxy = maxf(1.2f, p->rxy), cap = rxy * 1.08f, reach = maxf(g->step * 1.4f, minf(rxy * .28f, 3.4f)) / g->step, c = 2 * reach * reach;
  for (int j = 1; j < n - 1; j++)
    for (int i = 1; i < n - 1; i++) {
      int at = j * n + i;
      float sd = g->sd[at];
      if (sd <= 0) continue;
      const int by[4] = {-1, 1, -n, n};
      float t[4], v[4];
      for (int q = 0; q < 4; q++) {
        float o = g->sd[at + by[q]];
        t[q] = o > 0 ? 1 : maxf(.15f, sd / (sd - o)), v[q] = o > 0 ? g->soft[at + by[q]] : 0;
      }
      float den = 1 + c * (1 / (t[0] * t[1]) + 1 / (t[2] * t[3]));
      float num = minf(sd, cap) + c * ((v[0] / t[0] + v[1] / t[1]) / (t[0] + t[1]) + (v[2] / t[2] + v[3] / t[3]) / (t[2] + t[3]));
      g->soft[at] += 1.25f * (num / den - g->soft[at]);
    }
}

static void fill(glass_t *g, const part_t *p, int k) {
  int n = g->n;
  float z = absf((float)(k - 1) * g->stepz), half = p->depth / 2, rxy = maxf(1.2f, p->rxy), rz = maxf(1.2f, p->rz), scale = minf(rxy, rz), flat = maxf(0, half - rz);
  int16_t *out = g->field + k * n * n;
  for (int j = 0; j < n; j++)
    for (int i = 0; i < n; i++) {
      float d;
      if (p->kind == INFLATE) {
        float sd = g->sd[j * n + i];
        if (sd > 0) sd = g->soft[j * n + i];
        float side = smax((rxy - sd) / rxy, 0, .28f), top = maxf(0, (z - flat - (sd > 0 ? .055f * sd : 0)) / rz);
        d = (1 - lengthf(side, top)) * scale;
      } else {  // as far as the outline is from where this point comes when it is turned to the front
        float x = (float)i, y = (float)j, zs = z / g->step;
        if (p->kind == REVOLVE_Y) {
          float axis = (p->axis - g->x0) / g->step;
          x = axis + lengthf(x - axis, zs);
        } else {
          float axis = (p->axis - g->y0) / g->step;
          y = axis + lengthf(y - axis, zs);
        }
        int ix = clampf(x, 0, (float)n - 2), iy = clampf(y, 0, (float)n - 2);
        float tx = minf(1, x - (float)ix), ty = minf(1, y - (float)iy);
        const float *q = g->sd + iy * n + ix;
        d = mixf(mixf(q[0], q[1], tx), mixf(q[n], q[n + 1], tx), ty);
      }
      int at = j * n + i;
      out[at] = stored(g->part ? smax((float)out[at] / FIELD_ONE, d, JOIN) : d);
    }
}

static inline int16_t blend(int a, int b, int c) { return (int16_t)((133 * (a + c) + 758 * b + 512) >> 10); }

static void smooth_flat(glass_t *g, int k) {
  int n = g->n;
  int16_t *f = g->field + k * n * n, *above = (int16_t *)g->near;  // the row before, as it was
  for (int j = 0; j < n; j++) {
    int16_t *r = f + j * n;
    for (int i = 0, was = r[0]; i < n; i++) {
      int now = r[i];
      r[i] = blend(was, now, r[i < n - 1 ? i + 1 : i]), was = now;
    }
  }
  memcpy(above, f, (size_t)n * 2);
  for (int j = 0; j < n; j++) {
    int16_t *r = f + j * n, *next = j < n - 1 ? r + n : r;
    for (int i = 0; i < n; i++) {
      int now = r[i];
      r[i] = blend(above[i], now, next[i]), above[i] = (int16_t)now;
    }
  }
}
static void smooth_deep(glass_t *g, int k) {  // slice k, 1 on; slice 0 is the mirror of 2
  int n = g->n, all = n * n;
  int16_t *f = g->field + k * all, *next = k < g->nz - 1 ? f + all : f, *was = (int16_t *)g->near;
  if (k == 1) memcpy(was, f + all, (size_t)all * 2);
  for (int i = 0; i < all; i++) {
    int now = f[i];
    f[i] = blend(was[i], now, next[i]), was[i] = (int16_t)now;
  }
  if (k == 2) memcpy(g->field, f, (size_t)all * 2);
}

// How far a point is out of the surface, less than 0 inside.
static float outside(const glass_t *g, v3 p) {
  float x = (p.x - g->x0) / g->step, y = (p.y - g->y0) / g->step, z = absf(p.z) / g->stepz + 1, over = 0;
  float most = (float)(g->n - 1), deep = (float)(g->nz - 1);
  if (x < 0 || y < 0 || x > most || y > most || z > deep) {
    float cx = clampf(x, 0, most), cy = clampf(y, 0, most), cz = minf(z, deep), dz = (z - cz) * g->stepz;
    over = sqrtf(((x - cx) * (x - cx) + (y - cy) * (y - cy)) * g->step * g->step + dz * dz);
    x = cx, y = cy, z = cz;
  }
  int n = g->n, i = (int)x, j = (int)y, k = (int)z;
  if (i > n - 2) i = n - 2;
  if (j > n - 2) j = n - 2;
  if (k > g->nz - 2) k = g->nz - 2;
  x -= (float)i, y -= (float)j, z -= (float)k;
  const int16_t *a = g->field + (k * n + j) * n + i, *b = a + n * n;
  float a0 = (float)a[0], b0 = (float)b[0], a2 = (float)a[n], b2 = (float)b[n];
  float lo = mixf(a0 + ((float)a[1] - a0) * x, a2 + ((float)a[n + 1] - a2) * x, y);
  float hi = mixf(b0 + ((float)b[1] - b0) * x, b2 + ((float)b[n + 1] - b2) * x, y);
  float d = -(lo + (hi - lo) * z) * (1 / FIELD_ONE);
  return over > 1e-4f ? maxf(d, 0) + over : d;
}

static v3 normal(const glass_t *g, v3 p, float wide) {
  float hx = g->step * wide, hz = g->stepz * wide;
  v3 q = {(outside(g, (v3){p.x + hx, p.y, p.z}) - outside(g, (v3){p.x - hx, p.y, p.z})) / hx,
          (outside(g, (v3){p.x, p.y + hx, p.z}) - outside(g, (v3){p.x, p.y - hx, p.z})) / hx,
          (outside(g, (v3){p.x, p.y, p.z + hz}) - outside(g, (v3){p.x, p.y, p.z - hz})) / hz};
  return dot3(q, q) > 1e-10f ? unit3(q) : (v3){0, 0, 1};
}

// ---------------------------------------------------------------- the light

typedef struct { v3 c, u, v; float hx, hy, soft, ct, st, power; } lamp_t;  // u and v already turned by its tilt
#define LAMPS 6
static const struct { v3 at; float hx, hy, soft, tilt, power; } STUDIO[LAMPS] = {
    {{-.60f, -.74f, -.30f}, .70f, .155f, .090f, -.52f, 13.0f}, {{-.24f, -.76f, -.60f}, .70f, .095f, .075f, -.22f, 8.0f},
    {{-.94f, -.06f, -.32f}, .105f, .28f, .078f, .05f, 7.0f},   {{-.88f, .42f, -.24f}, .095f, .18f, .085f, -.18f, 4.5f},
    {{.56f, -.70f, -.44f}, .46f, .085f, .080f, .42f, 7.2f},    {{.84f, -.18f, -.50f}, .095f, .52f, .080f, .14f, 7.8f}};
static lamp_t lamp[LAMPS];

static void hang(lamp_t *l, v3 at, float hx, float hy, float soft, float tilt, float power) {
  l->c = unit3(at);
  v3 c = l->c, up = absf(c.y) < .92f ? (v3){0, -1, 0} : (v3){1, 0, 0};
  v3 u = unit3((v3){up.y * c.z - up.z * c.y, up.z * c.x - up.x * c.z, up.x * c.y - up.y * c.x});
  v3 v = {c.y * u.z - c.z * u.y, c.z * u.x - c.x * u.z, c.x * u.y - c.y * u.x};
  float ct = cosf(tilt), st = sinf(tilt);
  l->u = (v3){ct * u.x + st * v.x, ct * u.y + st * v.y, ct * u.z + st * v.z};
  l->v = (v3){ct * v.x - st * u.x, ct * v.y - st * u.y, ct * v.z - st * u.z};
  l->hx = hx, l->hy = hy, l->soft = soft, l->power = power;
}
static void light_studio(void) {
  for (int i = 0; i < LAMPS; i++) hang(&lamp[i], STUDIO[i].at, STUDIO[i].hx, STUDIO[i].hy, STUDIO[i].soft, STUDIO[i].tilt, STUDIO[i].power);
}

static float softbox(const lamp_t *l, v3 d) {
  float f = dot3(d, l->c);
  if (f <= .05f) return 0;
  float k = 1 / maxf(f, .25f), x = absf(dot3(d, l->u)) * k - l->hx, y = absf(dot3(d, l->v)) * k - l->hy;
  if (x > l->soft || y > l->soft) return 0;
  float out = lengthf(maxf(x, 0), maxf(y, 0)) + minf(maxf(x, y), 0);
  return 1 - smoothstep(-l->soft, l->soft, out);
}

void glass_view(float view[9], float yaw, float pitch) {
  float cy = cosf(yaw), sy = sinf(yaw), cp = cosf(pitch), sp = sinf(pitch);
  const float to[9] = {cy, 0, sy, sy * sp, cp, -cy * sp, -sy * cp, sp, cy * cp};
  memcpy(view, to, sizeof to);
}

float glass_shine(const float view[9], float lx, float ly) {
  static lamp_t bead;
  if (bead.power == 0) hang(&bead, (v3){-.52f, -.68f, .52f}, .22f, .28f, .10f, -.35f, 1);
  v3 n = turn3(view, unit3((v3){lx, ly, sqrtf(maxf(.04f, 1 - lx * lx - ly * ly))}));
  return softbox(&bead, (v3){2 * n.z * n.x, 2 * n.z * n.y, 2 * n.z * n.z - 1});
}

static float fresnel(float c) {
  float k = clampf(1 - c, 0, 1), k2 = k * k;
  return F0 + (1 - F0) * k2 * k2 * k;
}

static void outer(const glass_t *g, v3 d, float weight, float *sum) {
  float up = .65f + .55f * smoothstep(-.9f, .9f, -d.y), floor = d.y > 0 ? .42f * pow_of(minf(d.y, 1), 2.2f) : 0, white = 0;
  for (int i = 0; i < LAMPS; i++) white += softbox(&lamp[i], d) * lamp[i].power;
  float side = 1.15f * pow_of(clampf(1 - absf(d.z), 0, 1), 1.8f) * (.55f + .45f * smoothstep(-.6f, .7f, -d.y));
  for (int c = 0; c < 3; c++) {
    float t = g->tint[c];
    sum[c] += weight * ((.0116f + t * .0588f) * up + t * floor + white + mixf(t, c ? 1 : .95f, .48f) * side);
  }
}

static void inner(const glass_t *g, v3 p, v3 d, bool total, const float *through, float weight, float *sum) {
  static const v3 UL = {-.550f / 1.01f, -.713f, -.416f}, RR = {.8162f, -.2488f, -.5176f}, LR = {-.8798f, .1200f, -.4599f}, TG = {.0541f, -.9234f, -.3801f};
  float up = .65f + .50f * smoothstep(-1, 1, -d.y), pool = 0;
  if (d.y > -.05f) {
    float far = clampf((g->bottom - g->cy + 2.8f - p.y) / maxf(d.y, .08f), 0, 260), x = p.x + d.x * far, z = p.z + d.z * far;
    float r2 = (x * x + z * z) / (g->radius * g->radius * .6f);
    pool = (1.05f * exp_of(-r2 * .85f) + .48f * exp_of(-r2 * 2.4f)) * smoothstep(-.05f, .42f, d.y);
  }
  float a = dot3(d, UL), b = dot3(d, RR), c = dot3(d, LR), e = dot3(d, TG);
  float dome = (a > 0 ? 1.45f * pow_of(a, 3.2f) : 0) + (b > 0 ? 1.15f * pow_of(b, 3.6f) : 0) + (c > 0 ? 1.05f * pow_of(c, 3.4f) : 0) + (e > 0 ? 1.10f * e * e * e : 0);
  dome *= total ? 1.22f : .92f;
  for (int q = 0; q < 3; q++) {
    float t = g->tint[q];
    sum[q] += weight * through[q] * ((.0099f + t * .121f) * up + t * pool + mixf(t, 1, .52f) * dome);
  }
}

static bool bends(v3 d, v3 n, float eta, v3 *out) {
  float c = dot3(n, d), k = 1 - eta * eta * (1 - c * c);
  if (k < 0) return false;
  k = eta * c + sqrtf(k);
  return *out = unit3((v3){eta * d.x - k * n.x, eta * d.y - k * n.y, eta * d.z - k * n.z}), true;
}
static v3 mirrored(v3 d, v3 n) { return along(d, n, -2 * dot3(d, n)); }

// Where a line goes through the box around the body: nothing is out of it.
static bool through(const glass_t *g, v3 o, v3 d, float *in, float *out) {
  const float at[3] = {o.x - g->cx, o.y - g->cy, o.z}, by[3] = {d.x, d.y, d.z}, half[3] = {g->wide, g->high, g->half};
  for (int i = 0; i < 3; i++) {
    if (absf(by[i]) < 1e-5f) {
      if (absf(at[i]) > half[i]) return false;
      continue;
    }
    float k = 1 / by[i], near = -at[i] * k - absf(half[i] * k), far = -at[i] * k + absf(half[i] * k);
    *in = maxf(*in, near), *out = minf(*out, far);
  }
  return *in < *out;
}

// The light that comes to the point x, y of the screen, in units from the middle, times how much it covers.
static bool trace(const glass_t *g, float sx, float sy, float *rgba, float *z) {
  v3 rd = back3(g->view, (v3){0, 0, -1}), ro = back3(g->view, (v3){sx, sy, g->radius * 1.25f});
  float b = dot3(ro, rd), disc = b * b - dot3(ro, ro) + g->radius * g->radius;
  if (disc < 0) return false;
  ro.x += g->cx, ro.y += g->cy;
  float t = 0, end = 1e6f;
  if (!through(g, ro, rd, &t, &end)) return false;
  float was = t, far = 0, in_ = 0;  // how far out it was, and how deep it went in
  bool hit = false;
  for (int i = 0; i < 64 && t <= end; i++) {
    float d = outside(g, along(ro, rd, t));
    if (d <= 0) {
      hit = true, in_ = d;
      break;
    }
    far = d;
    if (d <= .004f && outside(g, along(ro, rd, minf(end, t + .06f))) <= 0) {
      was = t, t = minf(end, t + .06f), hit = true;
      break;
    }
    was = t, t += maxf(d * .82f, .08f);
  }
  if (!hit) return false;
  for (int i = 0; i < 4 && in_ < -.001f; i++) {  // the depth goes nearly straight between the two
    float mid = was + (t - was) * far / (far - in_), d = outside(g, along(ro, rd, mid));
    if (d <= 0) t = mid, in_ = d;
    else was = mid, far = d;
  }
  v3 p1 = along(ro, rd, t), n1 = normal(g, p1, .9f), mid = {g->cx, g->cy, 0}, p1s = turn3(g->view, along(p1, mid, -1));
  float cos1 = clampf(-dot3(rd, n1), 0, 1), f1 = fresnel(cos1), weight = 1 - f1, sum[3] = {0, 0, 0}, direct = 0, total = 0;
  if (z) *z = p1.z;
  static const float ALL[3] = {1, 1, 1};
  outer(g, mirrored((v3){0, 0, -1}, turn3(g->view, n1)), f1, sum);
  v3 in;
  if (bends(rd, n1, 1 / 1.5f, &in)) {
    v3 from = along(along(p1, n1, -.05f), in, .05f);
    if (outside(g, from) > 0) {
      v3 d = turn3(g->view, in);
      inner(g, p1s, d, false, ALL, weight, sum), direct = weight * smoothstep(-.10f, .70f, -d.z);
    } else {
      float s = 0, before = 0, deep = 0, past = 0, most = maxf(g->half * 4.5f, g->radius * 2.4f);
      bool out = false;
      for (int i = 0; i < 64 && s <= most; i++) {
        float d = outside(g, along(from, in, s));
        if (d > 0) {
          out = true, past = d;
          break;
        }
        deep = d, before = s, s += maxf(-d * .82f, .12f);
      }
      for (int i = 0; out && i < 4 && past > .001f; i++) {
        float half = before + (s - before) * deep / (deep - past), d = outside(g, along(from, in, half));
        if (d > 0) s = half, past = d;
        else before = half, deep = d;
      }
      v3 p2 = along(from, in, s), p2s = turn3(g->view, along(p2, mid, -1));
      float path = s + .06f, thick = path / (maxf(g->half * 2.2f, 14) + path * .3f), beer[3], more[3];
      for (int c = 0; c < 3; c++) beer[c] = exp_of(-g->sigma[c] * thick), more[c] = exp_of(-g->sigma[c] * thick * 1.22f);
      if (!out) {
        v3 d = turn3(g->view, in);
        inner(g, p2s, d, false, beer, weight, sum), direct = weight * smoothstep(-.10f, .70f, -d.z);
      } else {
        v3 n2 = normal(g, p2, 1.15f), ni = {-n2.x, -n2.y, -n2.z}, away;
        float kept = 1;
        if (bends(in, ni, 1.5f, &away)) {
          v3 d = turn3(g->view, away);
          kept = fresnel(clampf(dot3(away, n2), 0, 1));
          inner(g, p2s, d, false, beer, weight * (1 - kept), sum), direct = weight * (1 - kept) * smoothstep(-.10f, .70f, -d.z);
        }
        inner(g, p2s, turn3(g->view, unit3(mirrored(in, ni))), true, more, weight * kept, sum), total = weight * kept * .65f;
      }
    }
  }
  float peak = maxf(sum[0], maxf(sum[1], sum[2])), light = peak / (1 + peak * .48f), white = .8f * smoothstep(2.2f, 5.2f, peak);
  float a = mixf(.36f, .68f, pow_of(1 - cos1, 1.55f)) - .12f * clampf(direct, 0, 1) + .52f * smoothstep(.16f, .90f, light) + .16f * clampf(total, 0, 1);
  a = clampf(a, .28f, .98f);
  for (int c = 0; c < 3; c++) {
    float v = peak > 1e-4f ? mixf(sum[c] * light / peak, light, white) : 0;
    rgba[c] += pow_of(clampf(v, 0, 1), 1 / 2.2f) * a;
  }
  return rgba[3] += a, true;
}

static void light_dot(glass_t *g) {
  float x = ((float)g->x + .5f) * g->unit + g->ox - g->cx, y = ((float)g->y + .5f) * g->unit + g->oy - g->cy, sum[4] = {0, 0, 0, 0}, z = 0, k = 255;
  dot_t *o = &g->out[g->y * g->size + g->x];
  *o = (dot_t){0, 0, 0, 0};
  if (g->depth) g->depth[g->y * g->size + g->x] = 0;
  if (x * x + y * y > g->radius * g->radius) return;
  v3 at = back3(g->view, (v3){x, y, 0});
  at.x += g->cx, at.y += g->cy;
  if (absf(at.x - g->cx) > g->wide + 3 || absf(at.y - g->cy) > g->high + 3) return;
  if (absf(outside(g, at)) < maxf(2.2f, g->unit * 3)) {  // near its edge, four times as fine
    static const float BY[4][2] = {{.375f, .125f}, {-.125f, .375f}, {-.375f, -.125f}, {.125f, -.375f}};
    for (int i = 0; i < 4; i++) trace(g, x + BY[i][0] * g->unit, y + BY[i][1] * g->unit, sum, &z);
    k = 255 / 4.f;
  } else if (!trace(g, x, y, sum, &z)) {
    return;
  }
  *o = (dot_t){(uint8_t)(minf(sum[0] * k, 255) + .5f), (uint8_t)(minf(sum[1] * k, 255) + .5f), (uint8_t)(minf(sum[2] * k, 255) + .5f), (uint8_t)(minf(sum[3] * k, 255) + .5f)};
  if (g->depth) g->depth[g->y * g->size + g->x] = (int8_t)z;
}

// ---------------------------------------------------------------- a step at a time

int glass_made;
void glass_begin(glass_t *g, void *mem, int n, const shape_t *s, uint32_t color, dot_t *out, int8_t *depth, int size, float yaw, float pitch) {
  glass_made++;
  *g = (glass_t){.s = s, .n = n, .nz = GLASS_NZ(n), .out = out, .depth = depth, .size = size, .unit = 100 / (float)size};
  size_t all = (size_t)n * (size_t)n;
  g->sd = mem, g->soft = g->sd + all, g->field = (int16_t *)(g->soft + all), g->near = (uint16_t *)(g->field + all * (size_t)g->nz);
  float half = 2, wide = s->b.box.x1 - s->b.box.x0, high = s->b.box.y1 - s->b.box.y0, span = maxf(wide, high) + 2 * PAD;
  for (int i = 0; i < s->parts; i++) half = maxf(half, s->part[i].depth / 2);
  g->wide = wide / 2 + 1, g->high = high / 2 + 1, g->half = half + 1, g->bottom = s->b.box.y1, g->cx = (s->b.box.x0 + s->b.box.x1) / 2, g->cy = (s->b.box.y0 + s->b.box.y1) / 2;
  g->x0 = g->cx - span / 2, g->y0 = g->cy - span / 2, g->step = span / (float)(n - 1), g->stepz = (g->half + PAD) / (float)(g->nz - 2);
  g->radius = (float)ceili(sqrtf(wide * wide / 4 + high * high / 4 + g->half * g->half) + REACH);
  float cy = cosf(yaw), sy = sinf(yaw), cp = cosf(pitch), sp = sinf(pitch);
  const float view[9] = {cy, 0, sy, sy * sp, cp, -cy * sp, -sy * cp, sp, cy * cp};
  memcpy(g->view, view, sizeof view);
  static const float CLEAR[3] = {.88f, .94f, .97f};
  float c[3] = {(float)(color >> 16 & 255) / 255, (float)(color >> 8 & 255) / 255, (float)(color & 255) / 255};
  float hi = maxf(c[0], maxf(c[1], c[2])), lo = minf(c[0], minf(c[1], c[2])), sat = hi > .001f ? (hi - lo) / hi : 0;
  for (int i = 0; i < 3; i++) {
    g->tint[i] = mixf(CLEAR[i], hi > .05f ? c[i] / hi : CLEAR[i], minf(1, sat * 1.08f));
    g->sigma[i] = -.693147f * log2_of(maxf(mixf(.97f, g->tint[i], sat * .88f), .12f)) * .62f + .08f;
  }
  light_studio();
}

bool glass_step(glass_t *g) {
  const shape_t *s = g->s;
  const part_t *p = &s->part[g->part];
  size_t all = (size_t)g->n * (size_t)g->n;
  switch (g->stage) {
    case OUTLINE:
      shape_distances(s, p, g->x0, g->y0, g->step, g->n, g->n, g->sd, g->near);
      float cap = maxf(1.2f, p->rxy) * 1.08f;
      for (size_t i = 0; i < all; i++) g->soft[i] = clampf(g->sd[i], 0, cap);
      g->stage = p->kind == INFLATE ? SOFTEN : FILL, g->k = 0;
      break;
    case SOFTEN:
      soften(g, p);
      if (++g->k == 16) g->stage = FILL, g->k = 0;
      break;
    case FILL:
      fill(g, p, g->k);
      if (++g->k < g->nz) break;
      g->k = 0, g->stage = ++g->part < s->parts ? OUTLINE : SMOOTH;
      break;
    case SMOOTH: {  // three times over: each slice by itself, then each with those beside it
      int k = g->k % (2 * g->nz);
      if (k < g->nz) smooth_flat(g, k);
      else if (k > g->nz) smooth_deep(g, k - g->nz);
      if (++g->k == 6 * g->nz) g->stage = LIGHT;
      break;
    }
    case LIGHT:
      for (int i = 0; i < 8; i++) {
        light_dot(g);
        if (++g->x < g->size) continue;
        g->x = 0;
        if (++g->y == g->size) return g->stage = DONE, false;
      }
      break;
    default: return false;
  }
  return true;
}
