// SPDX-License-Identifier: Apache-2.0
#include "stills.h"

#include <string.h>

#define STILLS 16
#define ROOM (420 * 1024)  // of the 2 MB that the whole app may have
#define RUN 0x8000

static struct { who_t who; pose_t pose; pic_t as; uint16_t *data; size_t size; } kept[STILLS];
static size_t total, biggest;

static int at(const who_t *who) {
  for (int i = 0; i < STILLS; i++)
    if (kept[i].data && who_same(&kept[i].who, who)) return i;
  return -1;
}
static void drop(int i) {
  if (!kept[i].data) return;
  total -= kept[i].size, api->free(kept[i].data), kept[i].data = NULL;
}
void stills_drop(void) {
  for (int i = 0; i < STILLS; i++) drop(i);
  biggest = 0;
}
bool still_has(const who_t *who) { return at(who) >= 0; }

// The words: n and n pixels as they are, or RUN | n and the pixel that comes n times. Counts them, and writes with `out`.
static size_t pack(const uint16_t *p, size_t n, uint16_t *out) {
  size_t words = 0;
  for (size_t i = 0, from = 0; i <= n;) {
    size_t run = 0;
    while (i + run < n && run < RUN - 1 && p[i + run] == p[i]) run++;
    if (i < n && run < 4 && i - from < RUN - 1) {
      i++;
      continue;
    }
    if (i > from) {
      if (out) out[words] = (uint16_t)(i - from), memcpy(out + words + 1, p + from, (i - from) * 2);
      words += 1 + i - from;
    }
    if (i == n) break;
    if (run >= 4) {
      if (out) out[words] = (uint16_t)(RUN | run), out[words + 1] = p[i];
      words += 2, i += run;
    }
    from = i;
  }
  return words;
}

bool still_get(const who_t *who, pic_t *to, pose_t *pose) {
  int k = at(who);
  if (k < 0 || !to->px || kept[k].as.w * kept[k].as.h > to->room) return false;
  uint16_t *px = to->px;
  int room = to->room;
  *to = kept[k].as, to->px = px, to->room = room, *pose = kept[k].pose;
  for (const uint16_t *d = kept[k].data, *end = d + kept[k].size / 2; d < end;) {
    size_t n = *d & (RUN - 1);
    if (!(*d & RUN)) {
      memcpy(px, d + 1, n * 2), d += 1 + n;
    } else {
      if (!d[1]) memset(px, 0, n * 2);
      else for (size_t i = 0; i < n; i++) px[i] = d[1];
      d += 2;
    }
    px += n;
  }
  return true;
}

// Who leaves for one that is `near` from here: nobody's face, or the farthest. -1: nobody.
static int leaves(int near, far_t far) {
  int who = -1, most = near;
  for (int i = 0; i < STILLS; i++) {
    int d = kept[i].data ? far(&kept[i].who) : -1;
    if (d > most) most = d, who = i;
  }
  return who;
}
static int empty(void) {
  for (int i = 0; i < STILLS; i++)
    if (!kept[i].data) return i;
  return -1;
}
bool still_room(const who_t *who, far_t far) { return (empty() >= 0 && total + biggest <= ROOM) || leaves(far(who), far) >= 0; }

bool still_keep(const who_t *who, const pic_t *from, const pose_t *pose, far_t far) {
  size_t n = (size_t)from->w * from->h, size = pack(from->px, n, NULL) * 2;
  int i = at(who);
  if (i >= 0) drop(i);
  if (size > biggest) biggest = size;
  while ((i = empty()) < 0 || total + size > ROOM) {
    if ((i = leaves(far(who), far)) < 0) return false;
    drop(i);
  }
  if (!(kept[i].data = api->alloc(size))) return false;
  pack(from->px, n, kept[i].data);
  kept[i].who = *who, kept[i].pose = *pose, kept[i].as = *from, kept[i].size = size, total += size;
  return true;
}

bool stills_less(far_t far) {
  int i = leaves(-1, far);
  if (i < 0) return false;
  return drop(i), true;
}
