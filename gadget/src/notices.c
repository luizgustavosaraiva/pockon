#include "pockon/notices.h"

#include <stdio.h>
#include <string.h>

#ifndef PK_SLOW_RAM
#define PK_SLOW_RAM
#endif

static PK_SLOW_RAM pk_queued_t queue[PK_QUEUE_MAX];
static uint32_t rev, seq;

uint32_t pk_queue_rev(void) { return rev; }
void pk_queue_changed(void) { rev++; }

// Whole characters only: what does not fit is left out.
static void put(char *out, size_t n, const char *text) {
  size_t len = strlen(text ? text : "");
  if (len >= n) {
    len = n - 1;
    while (len && ((unsigned char)text[len] & 0xC0) == 0x80) len--;
  }
  memcpy(out, text ? text : "", len), out[len] = 0;
}

static void add_who(pk_queued_t *q, const char *who) {
  size_t len = strlen(who), at = strlen(q->who);
  if (!len) return;
  for (const char *p = q->who; *p;) {
    size_t n = strcspn(p, "\n");
    if (n == len && !strncmp(p, who, n)) return;
    p += n + (p[n] == '\n');
  }
  if (at + len + 2 > sizeof q->who) return;  // the count has them all
  snprintf(q->who + at, sizeof q->who - at, "%s%s", at ? "\n" : "", who);
}

static pk_queued_t *room(bool local) {
  int from = local ? PK_MSG_MAX : 0, to = local ? PK_QUEUE_MAX : PK_MSG_MAX;
  for (int i = from; i < to; i++)
    if (!queue[i].used) return &queue[i];
  return NULL;
}

static pk_queued_t *find(const char *id, const char *ref) {
  for (int i = PK_MSG_MAX; i < PK_QUEUE_MAX; i++)
    if (queue[i].used && ref && ref[0] && !strcmp(queue[i].plugin, id) && !strcmp(queue[i].m.id, ref)) return &queue[i];
  return NULL;
}

pk_queued_t *pk_queue_put(const char *id, const char *from, const pk_notice_t *n) {
  if (!n->title || !n->title[0]) return NULL;
  bool ask = n->kind == PK_NOTICE_ASK, joins = false;
  pk_queued_t *q = ask ? find(id, n->id) : NULL;  // the same question again takes its place
  for (int i = PK_MSG_MAX; i < PK_QUEUE_MAX && !ask && id[0] && !q; i++)
    if (queue[i].used && queue[i].kind == n->kind && !strcmp(queue[i].plugin, id)) q = &queue[i], joins = true;
  if (!q && !(q = room(true))) return NULL;
  int count = joins ? q->count + 1 : 1;
  char who[sizeof q->who] = "";
  if (joins) memcpy(who, q->who, sizeof who);
  memset(q, 0, sizeof *q);
  q->used = q->local = true, q->kind = n->kind, q->count = count, q->seq = ++seq;
  memcpy(q->who, who, sizeof who);
  put(q->plugin, sizeof q->plugin, id), put(q->many, sizeof q->many, n->many);
  put(q->m.id, sizeof q->m.id, n->id), put(q->m.from, sizeof q->m.from, from);
  put(q->m.title, sizeof q->m.title, n->title), put(q->m.text, sizeof q->m.text, n->text);
  for (int i = 0; ask && i < 2 && n->option[i] && n->option[i][0]; i++) put(q->m.options[q->m.noptions++], sizeof q->m.options[0], n->option[i]);
  q->m.ask = q->m.noptions > 0;
  add_who(q, n->who ? n->who : "");
  rev++;
  return q;
}

void pk_queue_sync(bool (*get)(int i, pk_msg_t *out)) {
  static PK_SLOW_RAM pk_msg_t m;
  bool here[PK_MSG_MAX] = {false};
  // First the ones that left, for the new ones to have their places.
  for (int pass = 0; pass < 2; pass++) {
    for (int i = 0; i < PK_MSG_MAX && get && get(i, &m); i++) {
      pk_queued_t *q = NULL;
      for (int k = 0; k < PK_MSG_MAX && !q; k++)
        if (queue[k].used && !strcmp(queue[k].m.id, m.id)) q = &queue[k];
      if (q) here[q - queue] = true;
      if (q || !pass || !(q = room(false))) continue;
      memset(q, 0, sizeof *q);
      q->used = true, q->m = m, q->count = 1, q->seq = ++seq;
      q->kind = m.ask ? PK_NOTICE_ASK : m.whole ? PK_NOTICE_REPLY : PK_NOTICE_NEWS;
      here[q - queue] = true, rev++;
    }
    for (int k = 0; k < PK_MSG_MAX && !pass; k++)
      if (queue[k].used && !here[k]) queue[k].used = false, rev++;
  }
}

void pk_queue_drop(pk_queued_t *q) {
  if (q && q->used) q->used = false, rev++;
}

void pk_queue_over(const char *id, const char *ref) {
  pk_queued_t *q = find(id, ref);
  if (q && q->count == 1) pk_queue_drop(q);
}

void pk_queue_opened(const char *id) {
  for (int i = PK_MSG_MAX; i < PK_QUEUE_MAX; i++) {
    pk_queued_t *q = &queue[i];
    if (!q->used || strcmp(q->plugin, id)) continue;
    if (q->kind == PK_NOTICE_ASK && q->m.id[0]) q->later = true, rev++;  // it says when that one is over
    else pk_queue_drop(q);
  }
}

void pk_queue_clean(bool (*gone)(const char *id)) {
  for (int i = PK_MSG_MAX; i < PK_QUEUE_MAX; i++)
    if (queue[i].used && queue[i].plugin[0] && gone(queue[i].plugin)) pk_queue_drop(&queue[i]);
}

bool pk_queue_waits(const pk_queued_t *q) { return q->kind == PK_NOTICE_ASK; }
int pk_queue_rank(const pk_queued_t *q) { return pk_queue_waits(q) ? 0 : q->m.urgent ? 1 : q->kind == PK_NOTICE_REPLY ? 2 : 3; }
static bool before(const pk_queued_t *a, const pk_queued_t *b) {
  int x = pk_queue_rank(a), y = pk_queue_rank(b);
  return x != y ? x < y : (int32_t)(a->seq - b->seq) < 0;
}

pk_queued_t *pk_queue_at(int n) {
  pk_queued_t *last = NULL;
  for (; n >= 0; n--) {
    pk_queued_t *best = NULL;
    for (int i = 0; i < PK_QUEUE_MAX; i++)
      if (queue[i].used && (!last || before(last, &queue[i])) && (!best || before(&queue[i], best))) best = &queue[i];
    if (!(last = best)) return NULL;
  }
  return last;
}

int pk_queue_place(const pk_queued_t *q) { return (int)(q - queue); }
pk_queued_t *pk_queue_in(int place) { return place >= 0 && place < PK_QUEUE_MAX && queue[place].used ? &queue[place] : NULL; }

pk_queued_t *pk_queue_next(const char *except) {
  pk_queued_t *best = NULL;
  for (int i = 0; i < PK_QUEUE_MAX; i++) {
    pk_queued_t *q = &queue[i];
    if (!q->used || q->later || (except && pk_queue_waits(q) && q->local && !strcmp(q->plugin, except))) continue;
    if (!best || before(q, best)) best = q;
  }
  return best;
}

int pk_queue_count(void) {
  int n = 0;
  for (int i = 0; i < PK_QUEUE_MAX; i++) n += queue[i].used;
  return n;
}
int pk_queue_waiting(void) {
  int n = 0;
  for (int i = 0; i < PK_QUEUE_MAX; i++) n += queue[i].used && pk_queue_waits(&queue[i]);
  return n;
}
int pk_queue_after(const pk_queued_t *q) {
  int n = 0;
  for (int i = 0; i < PK_QUEUE_MAX; i++) n += queue[i].used && !queue[i].later && &queue[i] != q;
  return n;
}

void pk_queue_title(const pk_queued_t *q, const char *many, char *out, size_t n) {
  if (q->count < 2) return put(out, n, q->m.title);
  // Words of a plugin are not a format: only its first %d is one.
  const char *words = q->many[0] ? q->many : many, *d = strstr(words, "%d");
  char full[sizeof q->many + 16];
  if (d) snprintf(full, sizeof full, "%.*s%d%s", (int)(d - words), words, q->count, d + 2);
  else snprintf(full, sizeof full, "%d %s", q->count, words);
  put(out, n, full);
}

void pk_queue_who(const pk_queued_t *q, const char *and_, char *out, size_t n) {
  char full[2 * sizeof q->who + 16];
  size_t at = 0;
  full[0] = 0;
  for (const char *p = q->who; *p;) {
    size_t len = strcspn(p, "\n");
    bool last = !p[len];
    at += (size_t)snprintf(full + at, sizeof full - at, "%s%.*s", !at ? "" : last ? and_ : ", ", (int)len, p);
    if (at >= sizeof full) break;
    p += len + !last;
  }
  put(out, n, full);
}

void pk_queue_clear(void) { memset(queue, 0, sizeof queue), rev++; }
