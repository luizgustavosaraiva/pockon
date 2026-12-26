// SPDX-License-Identifier: Apache-2.0
// The few functions of math.h that the core does not lend, good to what a screen shows.
#pragma once
#include <math.h>
#include <stdint.h>
#include <string.h>

#define PI 3.14159265f
#define TAU 6.28318531f

static inline float minf(float a, float b) { return a < b ? a : b; }
static inline float maxf(float a, float b) { return a > b ? a : b; }
static inline float clampf(float v, float lo, float hi) { return v < lo ? lo : v > hi ? hi : v; }
static inline float absf(float v) { return v < 0 ? -v : v; }
static inline float mixf(float a, float b, float k) { return a + (b - a) * k; }
static inline int floori(float v) { int i = (int)v; return i - ((float)i > v); }
static inline int ceili(float v) { int i = (int)v; return i + ((float)i < v); }
static inline float smooth01(float u) { return u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u); }
static inline float smoothstep(float a, float b, float v) { return smooth01((v - a) / (b - a)); }
static inline float lengthf(float x, float y) { return sqrtf(x * x + y * y); }

static inline float log2_of(float v) {
  union { float f; uint32_t u; } n = {v};
  int e = (int)(n.u >> 23) - 127;
  n.u = (n.u & 0x7FFFFF) | 0x3F800000;
  float m = n.f;
  return (float)e - 3.0345812f + m * (6.0898044f + m * (-5.30155f + m * (3.2493206f + m * (-1.2478881f + m * (.2700175f - m * .025121f)))));
}
static inline float exp2_of(float v) {
  if (v < -30) return 0;
  int i = floori(v);
  float f = v - (float)i;
  union { uint32_t u; float f; } n = {(uint32_t)(i + 127) << 23};
  return n.f * (1 + f * (.6931472f + f * (.2402265f + f * (.0555041f + f * (.0096181f + f * .0013333f)))));
}
static inline float pow_of(float v, float e) { return v <= 1e-9f ? 0 : exp2_of(e * log2_of(v)); }
static inline float exp_of(float v) { return exp2_of(v * 1.4426950f); }
