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
static bool noticed(int i, const char *from, const pk_notice_t *n);
static void over(int i, const char *id);
// The screen's half: what a plugin asked of it.
static bool may_show, listening;
static int shown, pages_n, pages_at, hushed;
static char say_text[32], say_as[80];
static pk_show_t do_show(int i, uint16_t s) { return (void)s, shown = i, may_show ? PK_SHOW_COMES : PK_SHOW_NO; }
static void do_pages(int i, uint16_t s, int count, int at) { (void)i, (void)s, pages_n = count, pages_at = at; }
static void do_listen(int i, bool on) { (void)i, listening = on; }
static bool do_say(int i, const char *text, const char *as) {
  return (void)i, snprintf(say_text, sizeof say_text, "%s", text), snprintf(say_as, sizeof say_as, "%s", as), true;
}
static void do_hush(int i) { (void)i, hushed++; }
static void do_voice(int i, pk_voice_t *out) { (void)i, out->state = PK_VOICE_SPEAKING, out->said = 40; }
static pk_clip_t clip;
static bool clip_coming, may_play = true;
static bool do_play(int i, const pk_clip_t *c, bool coming) { return (void)i, clip = *c, clip_coming = coming, may_play; }
static const pk_plugins_screen_t DOES = {noticed, over, do_show, do_pages, do_listen, do_say, do_hush, do_voice, do_play};
static void boot(void) {
  memset(got, 0, sizeof got), in_event = NULL, restarted = false;
  static const pk_api_t none;
  pk_plugins_start(&none, &DOES);
}
// The person allows each one that asks and opens it.
static void allow(void) {
  for (int i = 0; i < pk_plugins_count(); i++) pk_plugins_answer(i, true), pk_plugins_open(i);
}
static void start(void) { boot(), allow(); }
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
    if (k == 6) h->format = 1;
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
  CHECK(info(0).state == PK_PLUGIN_ON && !got[PK_EV_START] && pk_plugins_open(0) && got[PK_EV_START] == 1);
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

// Puts one that wants `can` (up to 3 names), signed or not.
static pk_package_t *wants(size_t at, const char *id, const char *version, bool sign, const char *a, const char *b, const char *c) {
  t_part_t parts[8] = PARTS("note");
  int n = 4;
  if (a) parts[n++] = (t_part_t){PK_PART_PERMISSION, a, "", 0};
  if (b) parts[n++] = (t_part_t){PK_PART_PERMISSION, b, "", 0};
  if (c) parts[n++] = (t_part_t){PK_PART_PERMISSION, c, "", 0};
  pk_package_t *h = t_put(at, id, "Plain", parts, n);
  snprintf(h->version, sizeof h->version, "%s", version);
  if (sign) t_sign(h);
  else t_seal(h);
  return h;
}

// A sound file as tools/plugin.py lets in, with `rate` as told.
static size_t wav(uint8_t *b, uint32_t rate, uint32_t says, int samples) {
  static const uint8_t HEAD[44] = {'R', 'I', 'F', 'F', 0, 0, 0, 0, 'W', 'A', 'V', 'E', 'f', 'm', 't', ' ', 16, 0, 0, 0, 1, 0, 1, 0,
                                   0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 16, 0, 'd', 'a', 't', 'a'};
  memcpy(b, HEAD, 44), memcpy(b + 24, &rate, 4), memcpy(b + 40, &says, 4);
  for (int i = 0; i < samples; i++) b[44 + 2 * i] = (uint8_t)(i + 1), b[45 + 2 * i] = 0;
  return 44 + (size_t)samples * 2;
}
static bool played_, played_bad[4];
static void plays(const pk_event_t *ev) {
  (void)ev, played_ = api->play("ok.wav");
  static const char *const BAD[] = {"slow.wav", "short.wav", "a.bin", "none.wav"};
  for (int i = 0; i < 4; i++) played_bad[i] = api->play(BAD[i]);
}
static void own_sounds(const pk_event_t *ev) {
  (void)ev, api->sound_for(PK_WHEN_TOUCH, ""), api->sound_for(PK_WHEN_LISTEN, "ok.wav"), api->sound_for(PK_WHEN_NOTICE, "none.wav");
  api->sound_for((pk_when_t)77, "ok.wav");
}
static void core_sounds(const pk_event_t *ev) { (void)ev, api->sound_for(PK_WHEN_TOUCH, NULL); }

// Its sounds and its icon, out of its package.
static void sounds_and_picture(void) {
  uint8_t ok[64], slow[64], brief[64];
  static uint16_t gadget[2 + 128 * 128] = {128, 128};
  for (int i = 0; i < 128 * 128; i++) gadget[2 + i] = i % 128 < 64 ? 0xF800 : 0x001F;
  t_part_t parts[8] = PARTS("note");
  parts[4] = (t_part_t){PK_PART_ASSET, "ok.wav", ok, wav(ok, PK_CLIP_RATE, 20, 10)};
  parts[5] = (t_part_t){PK_PART_ASSET, "slow.wav", slow, wav(slow, 16000, 20, 10)};
  parts[6] = (t_part_t){PK_PART_ASSET, "short.wav", brief, wav(brief, PK_CLIP_RATE, 4000, 10)};  // says more than there is
  parts[7] = (t_part_t){PK_PART_PICTURE, "gadget", gadget, sizeof gadget};
  clean();
  pk_package_t *h = t_put(0, "x", "Plain", parts, 8);
  t_seal(h), start();
  in_event = plays, pk_plugins_send(0, (pk_event_t){.kind = PK_EV_ACTION});
  CHECK(played_ && clip.frames == 10 && clip.pcm[3] == 4 && !strcmp(clip.name, "ok.wav") && !clip_coming);
  for (int i = 0; i < 4; i++) CHECK(!played_bad[i]);
  may_play = false, in_event = plays, pk_plugins_send(0, (pk_event_t){.kind = PK_EV_ACTION}), may_play = true;
  CHECK(!played_);
  pk_clip_t c;
  CHECK(!pk_plugins_sound(0, PK_WHEN_TOUCH, &c) && !pk_plugins_sound(5, PK_WHEN_TOUCH, &c));
  in_event = own_sounds, pk_plugins_send(0, (pk_event_t){.kind = PK_EV_ACTION});
  CHECK(pk_plugins_sound(0, PK_WHEN_TOUCH, &c) && !c.frames);
  CHECK(pk_plugins_sound(0, PK_WHEN_LISTEN, &c) && c.frames == 10 && !pk_plugins_sound(0, PK_WHEN_NOTICE, &c));
  in_event = core_sounds, pk_plugins_send(0, (pk_event_t){.kind = PK_EV_ACTION});
  CHECK(!pk_plugins_sound(0, PK_WHEN_TOUCH, &c));
  pk_plugins_close(0);  // out of the memory: the core's again
  CHECK(!info(0).loaded && !pk_plugins_sound(0, PK_WHEN_LISTEN, &c));

  const uint16_t *p = pk_plugins_picture(0, 48, 0x1234);
  CHECK(p && p[0] == 0x1234 && p[47] == 0x1234 && p[47 * 48] == 0x1234 && p[24 * 48 + 4] == 0xF800 && p[24 * 48 + 43] == 0x001F);
  CHECK(pk_plugins_picture(0, 48, 0x1234) == p && !pk_plugins_picture(1, 48, 0) && !pk_plugins_picture(-1, 48, 0));
  for (int side = 8; side < 40; side++) CHECK(pk_plugins_picture(0, side, 0));  // more sizes than it keeps
  gadget[0] = 200;  // more than it brings
  clean(), t_seal(t_put(0, "x", "Plain", parts, 8)), start();
  CHECK(!pk_plugins_picture(0, 48, 0));
  put(16 * PK_PACKAGE_STEP, "y", "note"), boot();
  CHECK(!pk_plugins_picture(1, 48, 0));
}

static void asks(void) {
  // New: it does nothing until the person answers, and asks once each start.
  clean();
  wants(0, "x", "1.0.0", true, "motion:read", "notices:show", NULL);
  boot();
  CHECK(info(0).state == PK_PLUGIN_ASKS && info(0).is_signed && info(0).can == (1u << PK_CAN_MOTION_READ | 1u << PK_CAN_NOTICES_SHOW));
  CHECK(!strcmp(info(0).author, "Test") && !pk_plugins_open(0) && !got[PK_EV_START]);
  CHECK(pk_plugins_asks() == 0 && pk_plugins_asks() == -1);
  pk_plugins_turn(0, true);
  CHECK(info(0).state != PK_PLUGIN_ON);
  boot();
  CHECK(pk_plugins_asks() == 0);
  // Allowed: on, and its code comes only when it is opened.
  pk_plugins_answer(0, true);
  CHECK(info(0).state == PK_PLUGIN_ON && !info(0).loaded && !got[PK_EV_START]);
  CHECK(pk_plugins_open(0) && info(0).loaded && info(0).memory && got[PK_EV_START] == 1);
  pk_plugins_close(0);
  CHECK(info(0).state == PK_PLUGIN_ON && !info(0).loaded && got[PK_EV_STOP] == 1);
  boot();
  CHECK(info(0).state == PK_PLUGIN_ON && pk_plugins_asks() == -1);
  // Its next version: the same or less goes on; more asks again; so does one that lost the signature.
  const struct { bool sign; const char *a, *b, *c; pk_plugin_state_t then; } NEXT[] = {
      {true, "motion:read", "notices:show", NULL, PK_PLUGIN_ON}, {true, "motion:read", NULL, NULL, PK_PLUGIN_ON},
      {true, "motion:read", "notices:show", "messages:send", PK_PLUGIN_ASKS}, {false, "motion:read", NULL, NULL, PK_PLUGIN_ASKS}};
  for (size_t i = 0; i < sizeof NEXT / sizeof NEXT[0]; i++) {
    memset(area, 0xFF, sizeof area);
    wants(0, "x", "1.1.0", NEXT[i].sign, NEXT[i].a, NEXT[i].b, NEXT[i].c);
    boot();
    CHECK(info(0).state == NEXT[i].then);
  }
  // Refused: it goes away.
  pk_plugins_answer(0, false);
  CHECK(pk_plugins_count() == 0);
  boot();
  CHECK(pk_plugins_count() == 0);
  // One that wants something this core never heard of needs a newer one.
  wants(0, "x", "1.0.0", true, "teleport:use", NULL, NULL);
  boot();
  CHECK(info(0).state == PK_PLUGIN_FAILED && info(0).why == TX_PLUGIN_NEW);
  // Signed by nobody, by another key, or changed after it was signed.
  for (int k = 0; k < 3; k++) {
    clean();
    pk_package_t *h = wants(0, "x", "1.0.0", k > 0, NULL, NULL, NULL);
    pk_signature_t *g = (pk_signature_t *)((uint8_t *)h + h->size);
    if (k == 1) g->key[0] ^= 1;
    if (k == 2) area[h->size - 14] ^= 1;
    boot();
    CHECK(info(0).state == PK_PLUGIN_ASKS && !info(0).is_signed);
  }
}

static char told[80];
static bool noticed(int i, const char *from, const pk_notice_t *n) {
  (void)i;
  return snprintf(told, sizeof told, "%s|%s|%s%s%s", from, n->title, n->text ? n->text : "", n->who ? "|" : "", n->who ? n->who : ""), true;
}
static void over(int i, const char *id) { snprintf(told, sizeof told, "%d over %s", i, id); }
static void with(const pk_event_t *ev) {
  (void)ev;
  pk_motion_t m;
  CHECK(api->allowed("motion:read") && !api->allowed("messages:send") && !api->allowed("x"));
  CHECK(api->motion(&m) && m.x == 120 && m.y == -70 && m.z == 990 && api->notice("Oi", NULL) && !strcmp(told, "Clima|Oi|"));
  CHECK(api->notify(&(pk_notice_t){.id = "a", .kind = PK_NOTICE_ASK, .who = "Lia", .title = "Posso?", .text = "x"}) && !strcmp(told, "Clima|Posso?|x|Lia"));
  CHECK(!api->notify(NULL) && !api->notify(&(pk_notice_t){.title = ""}) && !api->notify(&(pk_notice_t){.kind = 7, .title = "x"}));
  api->notice_over("a"), CHECK(strstr(told, " over a"));
  api->busy(true), CHECK(pk_plugins_busy(pk_plugins_now()));
  api->busy(false), CHECK(!pk_plugins_busy(pk_plugins_now()));
  CHECK(!api->ask("a", 1) && !t_asked[0]);
  no_motion = true;
  CHECK(!api->motion(&m));
  no_motion = false;
}
static void without(const pk_event_t *ev) {
  (void)ev;
  pk_motion_t m;
  told[0] = 0;
  CHECK(!api->motion(&m) && !api->notice("Oi", "x") && !told[0] && !api->allowed("motion:read"));
}
static void allowed(void) {
  clean(), pk_set_language(PK_LANG_PT_BR);
  wants(0, "x", "1.0.0", true, "motion:read", "notices:show", NULL), put(PK_PACKAGE_STEP, "y", "note");
  start();
  in_event = with, pk_plugins_send(0, (pk_event_t){.kind = PK_EV_OPEN});
  in_event = without, pk_plugins_send(1, (pk_event_t){.kind = PK_EV_OPEN});
}

static void heard(const pk_event_t *ev) { CHECK(ev->kind == PK_EV_MESSAGE && ev->len == 2 && !memcmp(ev->data, "oi", 2)); }
static void closed(void) {
  clean();
  wants(0, "back", "1.0.0", true, "background:run", NULL, NULL);
  wants(PK_PACKAGE_STEP, "mail", "1.0.0", true, "messages:receive", NULL, NULL);
  wants(2 * PK_PACKAGE_STEP, "face", "1.0.0", true, "home:replace", NULL, NULL);
  start();
  for (int i = 0; i < 3; i++) pk_plugins_close(i);
  CHECK(info(0).loaded && !info(1).loaded && !info(2).loaded);
  memset(got, 0, sizeof got);
  // A message wakes the one that may receive, which leaves again.
  CHECK(!pk_plugins_message(0, "oi", 2) && !got[PK_EV_MESSAGE] && !pk_plugins_message(9, "oi", 2));
  CHECK(pk_plugins_message(1, "oi", 2) && got[PK_EV_MESSAGE] == 1 && got[PK_EV_START] == 1 && got[PK_EV_STOP] == 1 && !info(1).loaded);
  CHECK(pk_plugins_open(1));
  in_event = heard;
  CHECK(pk_plugins_message(1, "oi", 2) && info(1).loaded);
  // The same from the service: given once and let go, also when nobody here may have it.
  t_event = (pk_platform_event_t){"mail", "oi", 2}, in_event = heard;
  pk_plugins_tick();
  CHECK(!t_event.plugin && !in_event);
  memset(got, 0, sizeof got);
  for (int i = 0; i < 2; i++) t_event = (pk_platform_event_t){i ? "gone" : "back", "oi", 2}, pk_plugins_tick(), CHECK(!t_event.plugin);
  CHECK(!got[PK_EV_MESSAGE]);
  // In the place of Home: only one that may, and it is remembered.
  pk_plugins_home_set(1);
  CHECK(pk_plugins_home() == -1);
  pk_plugins_home_set(2);
  boot();
  CHECK(pk_plugins_home() == 2);
  pk_plugins_turn(2, false);
  CHECK(pk_plugins_home() == -1);
  pk_plugins_turn(2, true), pk_plugins_home_set(-1);
  CHECK(pk_plugins_home() == -1);
}

// A package made somewhere else, that then comes in pieces of 1000 bytes.
static uint8_t box[sizeof area];
static size_t boxed(const char *id, const char *version, size_t asset) {
  static uint8_t was[sizeof area], big[sizeof area];
  memcpy(was, area, sizeof area);
  t_part_t parts[] = {{PK_PART_CODE, "", "note", 4}, {PK_PART_ASSET, "big", big, asset}};
  pk_package_t *h = t_put(0, id, id, parts, 2);
  snprintf(h->version, sizeof h->version, "%s", version), t_sign(h);
  size_t n = h->size + h->tail;
  memcpy(box, area, n), memcpy(area, was, sizeof area);
  return n;
}
static bool accepted;  // in the dashboard, before it came
static bool first_left;        // the version before had to leave for it
static bool arrives(const char *id, size_t n, pk_note_t *why) {
  *why = (pk_note_t){0};
  if (!pk_plugins_put_begin(id, n, &first_left, why)) return false;
  for (size_t at = 0; at < n; at += 1000)
    if (!pk_plugins_put(box + at, n - at < 1000 ? n - at : 1000, why)) return false;
  return pk_plugins_put_end(accepted, why);
}
static void meanwhile(void) { pk_plugins_tick(); }
// A recording that waits for the internet is in the same area: a package goes around it, and what is free leaves it out.
static void around_a_recording(void) {
  pk_note_t why;
  const size_t K = PK_PACKAGE_STEP;
  size_t free, most, total;
  clean(), boot(), t_sleep = meanwhile;
  static uint8_t before[PK_PACKAGE_STEP];
  t_held = 2 * K, memset(area + t_held, 0x5A, K), memcpy(before, area + t_held, K);
  pk_plugins_room(&free, &most, &total);
  CHECK(free == 39 * K && most == 37 * K && total == 40 * K);
  CHECK(arrives("wide", boxed("wide", "1.0.0", 3 * K), &why)), pk_plugins_tick();
  CHECK(pk_plugins_count() == 1 && !memcmp(area + t_held, before, K));
  CHECK(!arrives("big", boxed("big", "1.0.0", 36 * K), &why) && why.id == TX_PLUGIN_NO_ROOM);
  CHECK(!memcmp(area + t_held, before, K));
  t_held = 0;
}
static void installing(void) {
  pk_note_t why;
  const size_t K = PK_PACKAGE_STEP;
  clean(), boot(), t_sleep = meanwhile;
  size_t free, most, total;
  pk_plugins_room(&free, &most, &total);
  CHECK(free == 40 * K && most == free && total == free);
  // As many as fit: far over the eight there once were.
  for (int i = 0; i < 20; i++) {
    char id[8];
    snprintf(id, sizeof id, "p%d", i);
    CHECK(arrives(id, boxed(id, "1.0.0", 100), &why));
    pk_plugins_tick();
    CHECK(info(i).state == PK_PLUGIN_ASKS && info(i).is_signed && !strcmp(info(i).id, id));
  }
  pk_plugins_room(&free, &most, &total);
  CHECK(pk_plugins_count() == 20 && free == 20 * K && most == free);
  // One that does not fit says how much is missing, and touches nothing.
  CHECK(!arrives("big", boxed("big", "1.0.0", 21 * K), &why) && why.id == TX_PLUGIN_NO_ROOM && atoi(why.values) >= 4);
  CHECK(pk_plugins_count() == 20);
  // The new version of one goes beside it, keeps its place, what it was allowed and what it kept.
  allow();
  in_event = keep, pk_plugins_send(3, (pk_event_t){.kind = PK_EV_OPEN});
  later(1100);
  CHECK(arrives("p3", boxed("p3", "1.1.0", 5 * K), &why));
  pk_plugins_tick();
  CHECK(!first_left);
  CHECK(pk_plugins_count() == 20 && !strcmp(info(3).version, "1.1.0") && info(3).state == PK_PLUGIN_ON && pk_plugins_open(3));
  in_event = kept, pk_plugins_send(3, (pk_event_t){.kind = PK_EV_OPEN});
  later(2000);
  // Damaged on the way, or not what it said it was: nothing changes, and the room is free again.
  size_t n = boxed("p4", "2.0.0", 2 * K);
  box[n - 200] ^= 1;
  CHECK(!arrives("p4", n, &why) && why.id == TX_PLUGIN_DAMAGED);
  n = boxed("p4", "2.0.0", 2 * K);
  CHECK(!arrives("p5", n, &why) && why.id == TX_PLUGIN_DAMAGED);
  boxed("p4", "2.0.0", 2 * K);
  CHECK(pk_plugins_put_begin("p4", n, &first_left, &why) && pk_plugins_put(box, 5000, &why) && !pk_plugins_put_end(false, &why));  // cut
  pk_plugins_tick();
  CHECK(pk_plugins_count() == 20 && !strcmp(info(4).version, "1.0.0"));
  boot();
  CHECK(pk_plugins_count() == 20);
  // The biggest fits only without the version before, which leaves first.
  clean(), boot();
  CHECK(arrives("one", boxed("one", "1.0.0", 38 * K), &why)), pk_plugins_tick(), allow();
  CHECK(arrives("one", boxed("one", "2.0.0", 38 * K), &why) && first_left), pk_plugins_tick();
  CHECK(pk_plugins_count() == 1 && !strcmp(info(0).version, "2.0.0") && info(0).state == PK_PLUGIN_ON);
  boot();
  CHECK(pk_plugins_count() == 1 && !strcmp(info(0).version, "2.0.0"));
  t_sleep = NULL;
}

static bool hears(uint32_t *rev, const char *what) {
  char *t = pk_plugins_text(rev);
  bool ok = what ? t && strstr(t, what) : !t;
  if (!ok) printf("the dashboard is told %s\n", t ? t : "nothing");
  pk_port_big_free(t);
  return ok;
}
static void from_dashboard(void) {
  pk_note_t why;
  uint32_t rev = 0;
  clean(), boot(), t_sleep = meanwhile;
  pk_plugins_tick();
  CHECK(hears(&rev, "\"list\":[]") && hears(&rev, NULL));
  // Accepted there and signed: it runs with no question here, and the dashboard hears that it is in.
  accepted = true;
  CHECK(arrives("a", boxed("a", "1.0.0", 100), &why) && info(0).state == PK_PLUGIN_ON && pk_plugins_open(0));
  CHECK(hears(&rev, "\"id\":\"a\",\"version\":\"1.0.0\"") && hears(&rev, NULL));
  boot(), pk_plugins_tick();
  CHECK(info(0).state == PK_PLUGIN_ON);
  // Nobody signed it: the person is asked here, whatever the dashboard says.
  size_t n = boxed("b", "1.0.0", 100);
  box[n - 64] ^= 1;
  CHECK(arrives("b", n, &why) && !info(1).is_signed && info(1).state == PK_PLUGIN_ASKS);
  rev = 0;
  CHECK(hears(&rev, "\"state\":\"asks\",\"signed\":false"));
  // Turned off here, and removed from there, with what it was allowed.
  pk_plugins_turn(0, false), pk_plugins_tick();
  CHECK(hears(&rev, "\"state\":\"off\""));
  CHECK(pk_plugins_drop("a") && pk_plugins_count() == 1 && pk_plugins_find("a") < 0 && hears(&rev, "\"id\":\"b\""));
  accepted = false;
  CHECK(arrives("a", boxed("a", "1.0.0", 100), &why) && info(1).state == PK_PLUGIN_ASKS);
  CHECK(pk_plugins_drop("nobody"));
  // As JSON wants it, whole characters only.
  char out[16];
  CHECK(pk_json_put(out, sizeof out, "a\"\\\n\xc3\xa9") == 7 && !strcmp(out, "a\\\"\\\\\xc3\xa9"));
  CHECK(pk_json_put(out, 4, "ab\xc3\xa9") == 2 && !strcmp(out, "ab"));
  t_sleep = NULL;
}

static void ask_service(const pk_event_t *ev) { (void)ev, CHECK(api->ask("oi", 2) && !api->ask("de novo", 7)); }
static void good_answer(const pk_event_t *ev) { CHECK(ev->kind == PK_EV_ANSWER && !ev->id && ev->len == 3 && !strcmp(ev->data, "ola")); }
static void bad_answer(const pk_event_t *ev) { CHECK(ev->id == 1 && !strcmp(ev->data, "sem rede")); }
static void service(void) {
  clean();
  put(0, "x", "note"), wants(PK_PACKAGE_STEP, "y", "1.0.0", false, "messages:send", NULL, NULL);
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
  boot();
  later(2000);
  CHECK(pk_plugins_count() == 1 && info(0).state != PK_PLUGIN_ON && !got[PK_EV_START]);
  trial = false;
  later(2000), allow();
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
  int left = 0;
  for (int i = 0; i < 64; i++) left += kv[i].key[0] != 0;
  CHECK(left == 2);  // what the other two were allowed; of this one, nothing
  start();
  CHECK(pk_plugins_count() == 2 && !strcmp(info(0).id, "x") && !strcmp(info(1).id, "z"));
  pk_plugins_stop();
  CHECK(got[PK_EV_STOP] == 2);
  pk_plugins_resume();  // turned on again with no restart, in the simulator
  CHECK(info(0).state == PK_PLUGIN_ON && info(1).state == PK_PLUGIN_ON);
}

// Hearing, speaking and showing itself need the person's word; pages do not.
static void tries(const pk_event_t *ev) {
  (void)ev;
  pk_voice_t v = {0};
  bool may = ev->id == 1;
  listening = false, say_text[0] = 0, hushed = 0, shown = -1, may_show = true;
  api->pages(0, 4, 2), CHECK(pages_n == 4 && pages_at == 2);
  api->listen(true), CHECK(listening == may);
  CHECK(api->say("oi") == may && !strcmp(say_text, may ? "oi" : ""));
  CHECK(api->say_as("eu", "bia-1") == may && (!may || (strstr(say_as, "/bia-1") && say_as[0] != '/')));
  // What is no id would break the address it goes in: the words are still said, in the usual voice.
  CHECK(api->say_as("eu", "a&b=c") == may && !say_as[0]);
  CHECK(api->say_as("eu", "12345678901234567890123456789012345678901") == may && !say_as[0]);
  api->voice(&v), CHECK(v.state == PK_VOICE_SPEAKING && v.said == 40);
  CHECK(api->show(2) == may && (shown == 0) == may);
}
static void voices(void) {
  clean();
  const char *const CAN[][3] = {{"home:replace", NULL, NULL}, {"talk:answer", "voice:play", "notices:show"}};
  for (int k = 0; k < 2; k++) {
    clean(), wants(0, "y", "1.0.0", true, CAN[k][0], CAN[k][1], CAN[k][2]), start();
    in_event = tries, CHECK(pk_plugins_send(0, (pk_event_t){.kind = PK_EV_ACTION, .id = (uint16_t)k}));
    CHECK(!in_event);
    uint16_t to = 9;
    CHECK(pk_plugins_asked(0, &to) == (k ? PK_ASK_SHOW : PK_ASK_NOTHING) && (!k || to == 2));
  }
  may_show = false;
}

int main(void) {
  t_code = CODE;
  good(), refused(), values(), timers(), offers(), service(), trouble(), removed(), asks(), allowed(), closed(), installing(), around_a_recording(),
  from_dashboard(), voices(), sounds_and_picture();
  printf("test_plugins: %s\n", bad ? "FAILED" : "ok");
  return bad != 0;
}
