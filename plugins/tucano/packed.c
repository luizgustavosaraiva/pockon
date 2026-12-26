// SPDX-License-Identifier: Apache-2.0
#include "packed.h"

#include <string.h>

bool unpack_open(unpack_t *u, const void *file, size_t len, void *mem) {
  const packed_t *h = file;
  if (len < sizeof *h || h->magic != PACKED_MAGIC || h->planes > PLANES || h->size > 512) return false;
  *u = (unpack_t){.head = h};
  uint8_t *m = mem;
  memset(m, 0, UNPACK_MEM(h->size));
  for (int i = 0; i < h->planes; i++) {
    if (h->at[i] > len) return false;
    u->in[i] = (bits_t){.p = (const uint8_t *)file + h->at[i], .end = (const uint8_t *)file + len};
    u->row[i] = m, u->before[i] = m + h->size + 2, m += 2 * (h->size + 2);
  }
  return true;
}

static inline void more(bits_t *b) {
  while (b->have <= 24) b->bits |= (uint32_t)(b->p < b->end ? *b->p++ : 0) << (24 - b->have), b->have += 8;
}

static void plane(bits_t *in, const uint8_t *cover, const uint8_t *n, uint8_t *o, int size) {
  bits_t b = *in;
  int sum = 48;
  for (int x = 0; x < size; x++) {
    if (cover && !cover[x]) {
      o[x] = n[x];  // a likely one, for its neighbors
      continue;
    }
    int k = rice(sum), q = 0;
    more(&b);
    uint32_t inv = ~b.bits;
    q = inv ? __builtin_clz(inv) : 32;
    uint32_t v;
    if (q >= RICE_MOST) {
      b.bits <<= RICE_MOST, b.have -= RICE_MOST;
      more(&b);
      v = b.bits >> 24, b.bits <<= 8, b.have -= 8;
    } else {
      b.bits <<= q + 1, b.have -= q + 1;
      v = (uint32_t)q << k | (k ? b.bits >> (32 - k) : 0);
      b.bits <<= k, b.have -= k;
    }
    int e = (int)(v >> 1) ^ -(int)(v & 1);
    sum += (int)v - (sum >> 4);
    o[x] = (uint8_t)(guess(x ? o[x - 1] : n[0], n[x], x ? n[x - 1] : n[0]) + e);
  }
  *in = b;
}

bool unpack_row(unpack_t *u) {
  const packed_t *h = u->head;
  if (u->y >= h->size) return false;
  for (int i = 0; i < h->planes; i++) {
    uint8_t *t = u->row[i];
    u->row[i] = u->before[i], u->before[i] = t;
    plane(&u->in[i], i ? u->row[0] + 1 : NULL, t + 1, u->row[i] + 1, h->size);
  }
  return u->y++, true;
}
