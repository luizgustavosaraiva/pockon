// The queue of what waits for the person (docs/notices.md), without a screen.
#include "pockon/notices.h"

#include <stdio.h>
#include <string.h>

static int bad;
#define CHECK(c) ((c) ? (void)0 : (void)(bad++, printf("test_notices: line %d: %s\n", __LINE__, #c)))

static pk_msg_t inbox[PK_MSG_MAX];
static int inbox_n;
static bool get(int i, pk_msg_t *out) { return i < inbox_n && (*out = inbox[i], true); }
static bool lost(const char *id) { return !strcmp(id, "b"); }
static pk_queued_t *put(const char *plugin, pk_notice_kind_t kind, const char *id, const char *who, const char *title) {
  return pk_queue_put(plugin, plugin, &(pk_notice_t){.id = id, .kind = kind, .who = who, .title = title, .many = "%d respostas"});
}
static const char *title(const pk_queued_t *q) {
  static char s[64];
  return pk_queue_title(q, "%d avisos", s, sizeof s), s;
}
static const char *who(const pk_queued_t *q) {
  static char s[200];
  return pk_queue_who(q, " e ", s, sizeof s), s;
}

int main(void) {
  // Order: a decision, what is urgent, an answer, news.
  put("a", PK_NOTICE_NEWS, NULL, NULL, "news"), put("a", PK_NOTICE_REPLY, "r1", "Lia", "reply");
  inbox[inbox_n++] = (pk_msg_t){.id = "s1", .title = "service"}, inbox[inbox_n++] = (pk_msg_t){.id = "s2", .title = "urgent", .urgent = true};
  pk_queue_sync(get);
  put("b", PK_NOTICE_ASK, "q1", "Theo", "ask");
  static const char *const ORDER[] = {"ask", "urgent", "reply", "news", "service"};
  for (int i = 0; i < 5; i++) CHECK(pk_queue_at(i) && !strcmp(pk_queue_at(i)->m.title, ORDER[i]));
  CHECK(!pk_queue_at(5) && pk_queue_count() == 5 && pk_queue_waiting() == 1 && pk_queue_after(pk_queue_at(0)) == 4);
  CHECK(!strcmp(pk_queue_next(NULL)->m.title, "ask") && !strcmp(pk_queue_next("b")->m.title, "urgent"));

  // Several answers of one plugin become one, with each name once; another plugin's, and its own news, stay apart.
  put("a", PK_NOTICE_REPLY, "r2", "Theo", "x");
  pk_queued_t *q = put("a", PK_NOTICE_REPLY, "r1", "Lia", "last");
  CHECK(pk_queue_count() == 5 && q->count == 3 && !strcmp(title(q), "3 respostas") && !strcmp(who(q), "Lia e Theo"));
  put("a", PK_NOTICE_REPLY, "r3", "Bento", "x"), CHECK(!strcmp(who(q), "Lia, Theo e Bento"));
  put("b", PK_NOTICE_REPLY, "r1", "Ravi", "x"), CHECK(pk_queue_count() == 6);
  for (int i = 0; i < 100; i++) {  // more names than fit: the number still has them all
    char name[24];
    snprintf(name, sizeof name, "Ana Beatriz %d", i), put("a", PK_NOTICE_REPLY, "r", name, "x");
  }
  CHECK(q->count == 104 && !strcmp(title(q), "104 respostas") && strlen(who(q)) < 130);

  // Decisions never join; the same one again takes its place, and it goes when it is over.
  put("b", PK_NOTICE_ASK, "q2", "Theo", "two"), CHECK(pk_queue_waiting() == 2);
  put("b", PK_NOTICE_ASK, "q2", "Theo", "two again"), CHECK(pk_queue_waiting() == 2);
  pk_queue_over("a", "q2"), CHECK(pk_queue_waiting() == 2);
  pk_queue_over("b", "q2"), CHECK(pk_queue_waiting() == 1);
  // Opening a plugin: its news were seen, and its decision stays, out of the way.
  pk_queue_opened("b"), CHECK(pk_queue_waiting() == 1 && pk_queue_next(NULL) != pk_queue_at(0));
  pk_queue_clean(lost), CHECK(pk_queue_waiting() == 0);

  // The service's leave when it no longer has them, even with another in the same answer.
  uint32_t rev = pk_queue_rev();
  pk_queue_sync(get), CHECK(pk_queue_rev() == rev);
  inbox[0] = (pk_msg_t){.id = "s3", .title = "third", .ask = true};
  pk_queue_sync(get), CHECK(pk_queue_rev() != rev && !strcmp(pk_queue_at(0)->m.title, "third") && pk_queue_count() == 4);
  inbox_n = 0, pk_queue_sync(get), CHECK(pk_queue_count() == 2);

  // Full: it says so, and nothing that was there is lost. The service's places are its own.
  pk_queue_clear();
  char id[8];
  for (int i = 0; i < PK_QUEUE_PLUGINS; i++) snprintf(id, sizeof id, "q%d", i), CHECK(put("a", PK_NOTICE_ASK, id, NULL, id));
  CHECK(!put("a", PK_NOTICE_ASK, "more", NULL, "more") && pk_queue_count() == PK_QUEUE_PLUGINS && !strcmp(pk_queue_at(0)->m.title, "q0"));
  for (inbox_n = 0; inbox_n < PK_MSG_MAX; inbox_n++) snprintf(inbox[inbox_n].id, sizeof inbox->id, "m%d", inbox_n);
  pk_queue_sync(get), CHECK(pk_queue_count() == PK_QUEUE_MAX);

  // A plugin's words are not a format, and a long one is cut at a whole character.
  pk_queue_clear();
  for (int i = 0; i < 2; i++) q = pk_queue_put("a", "a", &(pk_notice_t){.title = "t", .many = "%s %n %d"});
  CHECK(!strcmp(title(q), "%s %n 2"));
  char big[400];
  memset(big, 'a', sizeof big), big[158] = (char)0xC3, big[159] = (char)0xA9, big[399] = 0;
  q = pk_queue_put("c", "c", &(pk_notice_t){.title = big});
  CHECK(strlen(q->m.title) == 158);
  CHECK(!pk_queue_put("a", "a", &(pk_notice_t){.title = ""}));
  if (!bad) puts("test_notices: ok");
  return bad != 0;
}
