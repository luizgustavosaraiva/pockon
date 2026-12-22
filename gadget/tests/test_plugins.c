// The plugins' loader and runtime (gadget/src/plugins.c) on the computer: good and bad packages, what a plugin keeps,
// its memory, its timers, and what happens when one hangs or breaks. The gadget's half is plugin_port.h.
#include "plugin_port.h"

static int bad;
#define CHECK(cond) ((cond) ? (void)0 : (void)(bad++, fprintf(stderr, "test_plugins.c:%d: %s\n", __LINE__, #cond)))

// ---- the plugins under test: one that notes its events, one that refuses to start
static const pk_api_t *api;
static int got[16], last_id;
static void (*in_event)(const pk_event_t *);  // what the test wants done inside the next event
static bool init(const pk_api_t *a) { return api = a, true; }
static void on_event(const pk_event_t *ev) {
  got[ev->kind]++, last_id = ev->id;
  void (*f)(const pk_event_t *) = in_event;
  in_event = NULL;
  if (f) f(ev);
}
static bool no(const pk_api_t *a) { return (void)a, false; }
#define pockon_plugin note_main
PK_PLUGIN(init, on_event)
#undef pockon_plugin
#define pockon_plugin no_main
PK_PLUGIN(no, on_event)
#undef pockon_plugin
static const t_code_t CODE[] = {{"note", note_main}, {"no", no_main}, {0}};

static const char EN[] = "name\0Weather\0hi\0Hello\0only\0English", PT[] = "name\0Clima\0hi\0Olá";
#define PARTS(code) {{PK_PART_CODE, "", code, strlen(code)}, {PK_PART_TEXT, "en", EN, sizeof EN}, \
                     {PK_PART_TEXT, "pt-BR", PT, sizeof PT}, {PK_PART_ASSET, "a.bin", "12345", 5}}

static void clean(void) {
  memset(area, 0xFF, sizeof area), memset(kv, 0, sizeof kv);
  crashed[0] = 0, restarted = hangs = trial = false, event_us = 0, clock_us = 1000000;
}
// A restart: the runtime forgets, the flash and the settings stay.
static void start(void) {
  memset(got, 0, sizeof got), in_event = NULL, restarted = false;
  static const pk_api_t none;
  pk_plugins_start(&none);
}
static pk_package_t *put(size_t at, const char *id, const char *code) {
  t_part_t parts[] = PARTS(code);
  pk_package_t *h = t_put(at, id, "Plain", parts, 4);
  t_seal(h);
  return h;
}
static pk_plugin_info_t info(int i) {
  pk_plugin_info_t p = {0};
  pk_plugins_get(i, &p);
  return p;
}
static void later(int ms) { clock_us += ms * 1000LL, pk_plugins_tick(); }

static void good(void) {
  clean(), pk_set_language(PK_LANG_PT_BR);
  start();
  CHECK(pk_plugins_count() == 0 && !pk_plugins_get(0, &(pk_plugin_info_t){0}));
  put(0, "weather", "note"), put(2 * PK_PACKAGE_STEP, "bus", "note");  // a free step between them
  start();
  CHECK(pk_plugins_count() == 2 && info(0).state == PK_PLUGIN_ON && info(1).state == PK_PLUGIN_ON);
  CHECK(!strcmp(info(0).name, "Clima") && !strcmp(info(0).version, "1.0.0") && got[PK_EV_START] == 2);
  pk_set_language(PK_LANG_EN);
  CHECK(!strcmp(info(0).name, "Weather"));
  CHECK(pk_plugins_send(1, (pk_event_t){.kind = PK_EV_ACTION, .id = 7}) && last_id == 7);
  CHECK(!pk_plugins_send(2, (pk_event_t){.kind = PK_EV_ACTION}));
}

static void refused(void) {
  const struct { int what; pk_tx_t why; } T[] = {{0, TX_PLUGIN_NEW}, {1, TX_PLUGIN_NEW}, {2, TX_PLUGIN_CHIP},
                                                 {3, TX_PLUGIN_DAMAGED}, {4, TX_PLUGIN_REFUSED}, {5, TX_PLUGIN_NO_MEMORY}};
  for (size_t i = 0; i < sizeof T / sizeof T[0]; i++) {
    clean();
    pk_package_t *h = put(0, "x", T[i].what == 4 ? "no" : T[i].what == 5 ? "??" : "note");
    if (T[i].what == 0) h->api_minor = PK_API_MINOR + 1;
    if (T[i].what == 1) h->api_major = PK_API_MAJOR + 1;
    if (T[i].what == 2) h->chip = PK_CHIP_ESP32S3;
    t_seal(h);
    if (T[i].what == 3) area[h->size - 14] ^= 1;  // one bit of the asset
    start();
    CHECK(pk_plugins_count() == 1 && info(0).state == PK_PLUGIN_FAILED && info(0).why == T[i].why);
    CHECK(!got[PK_EV_START] && !pk_plugins_send(0, (pk_event_t){.kind = PK_EV_DRAW}));
    CHECK(pk_plugins_broke() == -1);
  }
  // A head that is not whole or lies about its sizes is not a package at all.
  for (int k = 0; k < 7; k++) {
    clean();
    pk_package_t *h = put(0, "x", "note");
    pk_part_t *p = (pk_part_t *)(h + 1);
    if (k == 0) h->size = sizeof area + 1;
    if (k == 1) p[0].offset = h->size;
    if (k == 2) p[0].size = 0xFFFFFFF0;
    if (k == 3) h->entries = 65;
    if (k == 4) memset(h->id, 'a', sizeof h->id);
    if (k == 5) memset(p[1].name, 'a', sizeof p->name);
    if (k == 6) h->format = 2;
    if (k != 3) t_seal(h);
    start();
    CHECK(pk_plugins_count() == 0);
  }
  clean();
  put(0, "x", "note")->crc ^= 1;
  start();
  CHECK(pk_plugins_count() == 0);
}

static void words(const pk_event_t *ev) {
  (void)ev;
  size_t n;
  CHECK(!strcmp(api->t("hi"), "Olá") && !strcmp(api->t("only"), "English") && !strcmp(api->t("none"), "none"));
  CHECK(!memcmp(api->asset("a.bin", &n), "12345", 5) && n == 5 && !api->asset("b.bin", &n) && !n);
  // 4 KB in the head: up to there, and again once given back.
  char *a = api->alloc(3000);
  CHECK(a && !a[0] && !a[2999] && !api->alloc(1100) && api->alloc(1000));
  api->free(a), api->free((char *)&n);
  CHECK(api->alloc(3000) && !api->alloc(0));
}
static void keep(const pk_event_t *ev) {
  (void)ev;
  char big[600] = "x", b[8] = "";
  CHECK(api->set("a", "one", 3) && api->set("b", "two!", 4) && api->set("a", "1", 1) && api->set("c", big, 400));
  CHECK(!api->set("d", big, 100) && !api->set("a-name-that-is-long", b, 1) && !api->set("", b, 1));
  CHECK(api->get("a", b, sizeof b) == 1 && b[0] == '1' && api->get("b", b, 2) == 4 && !memcmp(b, "tw", 2));
  CHECK(api->set("c", NULL, 0) && !api->get("c", b, sizeof b) && !api->get("d", b, sizeof b));
}
static void kept(const pk_event_t *ev) {
  (void)ev;
  char b[8];
  CHECK(api->get("a", b, sizeof b) == 1 && b[0] == '1' && api->get("b", b, sizeof b) == 4 && !memcmp(b, "two!", 4));
  CHECK(api->set("a", "1", 1));  // the same: nothing to save
}
static void values(void) {
  clean(), pk_set_language(PK_LANG_PT_BR);
  put(0, "x", "note");
  start();
  in_event = words, pk_plugins_send(0, (pk_event_t){.kind = PK_EV_OPEN});
  in_event = keep, pk_plugins_send(0, (pk_event_t){.kind = PK_EV_OPEN});
  int before = blob_writes;
  later(500);
  CHECK(blob_writes == before);  // together, a moment later
  later(600);
  CHECK(blob_writes == before + 1);
  start();
  in_event = kept, pk_plugins_send(0, (pk_event_t){.kind = PK_EV_OPEN});
  later(2000);
  CHECK(blob_writes == before + 1);
  // Off and on again: unloaded, and what it kept is there.
  pk_plugins_turn(0, false);
  CHECK(info(0).state == PK_PLUGIN_OFF && got[PK_EV_STOP] == 1 && !pk_plugins_send(0, (pk_event_t){.kind = PK_EV_DRAW}));
  start();
  CHECK(info(0).state == PK_PLUGIN_OFF && !got[PK_EV_START]);
  pk_plugins_turn(0, true);
  CHECK(info(0).state == PK_PLUGIN_ON && got[PK_EV_START] == 1);
  in_event = kept, pk_plugins_send(0, (pk_event_t){.kind = PK_EV_OPEN});
}

static void set_timers(const pk_event_t *ev) {
  (void)ev;
  CHECK(api->timer(1, 100, false) && api->timer(2, 100, true) && api->timer(3, 100, true));
  api->timer_stop(3);
  for (int i = 4; i < 10; i++) CHECK(api->timer((uint16_t)i, 100000, false));
  CHECK(!api->timer(99, 100, false) && api->timer(9, 100000, true));  // 8 at a time; the same id again is the same one
}
static void ask(const pk_event_t *ev) { (void)ev, api->push(3); }
static void timers(void) {
  clean();
  put(0, "x", "note");
  start();
  in_event = set_timers, pk_plugins_send(0, (pk_event_t){.kind = PK_EV_OPEN});
  later(50);
  CHECK(!got[PK_EV_TIMER]);
  later(60);
  CHECK(got[PK_EV_TIMER] == 2);
  later(100);
  CHECK(got[PK_EV_TIMER] == 3 && last_id == 2);
  uint16_t to = 0;
  in_event = ask, pk_plugins_send(0, (pk_event_t){.kind = PK_EV_OPEN});
  CHECK(pk_plugins_asked(0, &to) == PK_ASK_PUSH && to == 3 && pk_plugins_asked(0, &to) == PK_ASK_NOTHING);
  pk_plugins_turn(0, false);
  later(1000);
  CHECK(got[PK_EV_TIMER] == 3);
}

static const int TABLE = 5;
static void offer(const pk_event_t *ev) {
  (void)ev;
  CHECK(api->provide("band.heart", 1, &TABLE) && !api->provide("band.heart", 1, &TABLE) && api->provide("band.heart", 2, &TABLE));
}
static void look(const pk_event_t *ev) { CHECK((api->capability("band.heart", 1) == &TABLE) == (ev->id == 1)); }
static void offers(void) {
  clean();
  put(0, "x", "note"), put(PK_PACKAGE_STEP, "y", "note");
  start();
  in_event = offer, pk_plugins_send(0, (pk_event_t){.kind = PK_EV_OPEN});
  in_event = look, pk_plugins_send(1, (pk_event_t){.kind = PK_EV_OPEN, .id = 1});
  pk_plugins_turn(0, false);  // gone with who offered it
  in_event = look, pk_plugins_send(1, (pk_event_t){.kind = PK_EV_OPEN, .id = 0});
}

static void ask_service(const pk_event_t *ev) { (void)ev, CHECK(api->ask("oi", 2) && !api->ask("de novo", 7)); }
static void good_answer(const pk_event_t *ev) { CHECK(ev->kind == PK_EV_ANSWER && !ev->id && ev->len == 3 && !strcmp(ev->data, "ola")); }
static void bad_answer(const pk_event_t *ev) { CHECK(ev->id == 1 && !strcmp(ev->data, "sem rede")); }
static void service(void) {
  clean();
  put(0, "x", "note"), put(PK_PACKAGE_STEP, "y", "note");
  start();
  in_event = ask_service, pk_plugins_send(1, (pk_event_t){.kind = PK_EV_OPEN});
  CHECK(!strcmp(t_asked, "y:oi"));
  later(10);
  CHECK(!got[PK_EV_ANSWER]);
  t_answer = (pk_answer_t){"y", true, "ola", 3}, in_event = good_answer, later(10);
  later(10);
  CHECK(got[PK_EV_ANSWER] == 1);  // once, and only to who asked
  t_answer = (pk_answer_t){"y", false, "sem rede", 8}, in_event = bad_answer, later(10);
  t_answer = (pk_answer_t){"gone", true, "ola", 3}, later(10);
  CHECK(got[PK_EV_ANSWER] == 2 && !t_answer.data);
}

static void trouble(void) {
  // It hangs: the gadget restarts, it is off, the others are on, and the person is told once.
  clean();
  put(0, "x", "note"), put(PK_PACKAGE_STEP, "y", "note");
  start();
  hangs = true;
  CHECK(!pk_plugins_send(0, (pk_event_t){.kind = PK_EV_DRAW}) && restarted);
  CHECK(!pk_plugins_send(1, (pk_event_t){.kind = PK_EV_DRAW}));  // nothing runs until then
  start();
  CHECK(info(0).state == PK_PLUGIN_FAILED && info(0).why == TX_PLUGIN_HUNG && info(1).state == PK_PLUGIN_ON);
  CHECK(pk_plugins_broke() == 0 && pk_plugins_broke() == -1);
  start();
  CHECK(info(0).state == PK_PLUGIN_FAILED && pk_plugins_broke() == -1);
  pk_plugins_turn(0, true);
  CHECK(info(0).state == PK_PLUGIN_ON);
  // It breaks: the same.
  snprintf(crashed, sizeof crashed, "y");
  start();
  crashed[0] = 0;
  CHECK(info(1).state == PK_PLUGIN_FAILED && info(1).why == TX_PLUGIN_BROKE && pk_plugins_broke() == 1);
  // Slow, not broken: said, and still on.
  event_us = 40000;
  for (int i = 0; i < 4; i++) pk_plugins_send(0, (pk_event_t){.kind = PK_EV_DRAW});
  CHECK(!info(0).slow);
  pk_plugins_send(0, (pk_event_t){.kind = PK_EV_DRAW});
  CHECK(info(0).slow && info(0).state == PK_PLUGIN_ON);
  // A firmware on trial loads none until it is kept.
  clean();
  put(0, "x", "note"), trial = true;
  start();
  later(2000);
  CHECK(pk_plugins_count() == 1 && info(0).state != PK_PLUGIN_ON && !got[PK_EV_START]);
  trial = false;
  later(2000);
  CHECK(info(0).state == PK_PLUGIN_ON && got[PK_EV_START] == 1);
}

static void removed(void) {
  clean();
  put(0, "x", "note"), put(PK_PACKAGE_STEP, "y", "note"), put(2 * PK_PACKAGE_STEP, "z", "note");
  start();
  in_event = keep, pk_plugins_send(1, (pk_event_t){.kind = PK_EV_OPEN});
  later(1100);
  pk_plugins_remove(1);
  CHECK(pk_plugins_count() == 2 && !strcmp(info(1).id, "z") && info(1).state == PK_PLUGIN_ON);
  CHECK(pk_plugins_send(1, (pk_event_t){.kind = PK_EV_DRAW}));
  for (int i = 0; i < 32; i++) CHECK(!kv[i].key[0]);  // what it kept is gone
  start();
  CHECK(pk_plugins_count() == 2 && !strcmp(info(0).id, "x") && !strcmp(info(1).id, "z"));
  pk_plugins_stop();
  CHECK(got[PK_EV_STOP] == 2);
  pk_plugins_resume();  // turned on again with no restart, in the simulator
  CHECK(info(0).state == PK_PLUGIN_ON && info(1).state == PK_PLUGIN_ON);
}

int main(void) {
  t_code = CODE;
  good(), refused(), values(), timers(), offers(), service(), trouble(), removed();
  printf("test_plugins: %s\n", bad ? "FAILED" : "ok");
  return bad != 0;
}
