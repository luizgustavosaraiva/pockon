// SPDX-License-Identifier: Apache-2.0
// The plugin inside the core's real screens, on the computer, with a stand-in for its platform: every screen it has, as
// the gadget draws it, to PPM files, and what it asks of the platform, checked. tests/run.sh builds and runs it.
// Usage: film <out dir> square|round pt-BR|en <texts of each language> [frames]: with "frames", the reel, every picture of it, 25 a second.
#include <dirent.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define T_AREA 600
#include "../../../gadget/tests/plugin_port.h"
#include "pockon/talk.h"
#include "pockon/ui.h"
#include "../glass.h"

int pockon_plugin(int argc, char **argv);
static const t_code_t CODE[] = {{"tucano", pockon_plugin}, {0}};
static const pk_panel_t SQUARE = {240, 240, 866, false, &pk_fonts_100}, ROUND = {466, 466, 1048, true, &pk_fonts_121};
static const pk_panel_t *panel = &SQUARE;
static uint16_t pixels[466 * 466];
static pk_fb_t fb;
static uint32_t now_ms = 1000;
static int saved_lang, volume_on = 1, frame_n, bad;
static bool frames;
static const char *dir;

#define CHECK(cond) ((cond) ? (void)0 : (void)(bad++, fprintf(stderr, "film.c:%d (%s): %s\n", __LINE__, dir, #cond)))

static void status(pk_ui_status_t *st) {
  *st = (pk_ui_status_t){.time_ok = true, .hour = 9, .min = 41, .wday = 6, .mday = 20, .mon = 11, .battery = 80, .wifi = PK_WIFI_CONNECTED,
                         .ssid = "Casa", .ip = "192.168.0.42", .version = "0.1.0", .board = "Test",
                         .cloud = {.state = PK_CLOUD_PAIRED, .owner = "Bia", .talks = true, .hears = true}};
}
static int load(const char *key, int fallback) { return !strcmp(key, "lang") ? saved_lang : fallback; }
static void save_(const char *key, int v) { (void)key, (void)v; }
static char played[200];  // every sound since the last look at it: the plugin's by its file, the core's as "core"
static void heard(const char *name) { size_t n = strlen(played); snprintf(played + n, sizeof played - n, "%s ", name); }
static void sound(pk_sound_t s) { (void)s, heard("core"); }
static void clip(const pk_clip_t *c) { heard(c->name); }
static bool sounds(const char *these) {
  bool same = !strcmp(played, these);
  if (!same) fprintf(stderr, "played \"%s\", not \"%s\"\n", played, these);
  return played[0] = 0, same;
}
static bool no_message(int i, pk_msg_t *out) { return (void)i, (void)out, false; }
static void nothing(void) {}
static void on(bool b) { (void)b; }
static void power(const pk_power_t *p) { (void)p; }

// The voice, as the service would play it.
static pk_talk_t talk;
static char spoken[1600];
static void hear(void) { talk = (pk_talk_t){.state = PK_TALK_LISTENING, .left_s = 60, .rev = talk.rev + 1}; }
static void say(const char *text, const char *as) { (void)as, snprintf(spoken, sizeof spoken, "%s", text), talk = (pk_talk_t){.state = PK_TALK_REPLY, .voice = true, .rev = talk.rev + 1}; }
static void talk_end(bool send) { talk.state = send ? PK_TALK_SENDING : PK_TALK_IDLE; }
static void talk_stop(void) { talk.state = PK_TALK_IDLE; }
static void talk_begin(bool v) { (void)v; }
static void talk_read(const char *id, bool v) { (void)id, (void)v; }
static void talk_now(pk_talk_t *out) { *out = talk; }
static const pk_ui_host_t HOST = {.save = save_, .load = load, .wifi_power = on, .status = status, .sound = sound, .clip = clip, .power = power, .power_off = nothing,
                                  .message = no_message, .talk_begin = talk_begin, .talk_end = talk_end, .talk_stop = talk_stop, .talk = talk_now,
                                  .talk_read = talk_read, .talk_hear = hear, .talk_say = say};

static void write_out(const char *name) {
  char path[300];
  if (pk_missing_glyph) bad++, fprintf(stderr, "%s: the fonts have no U+%04X\n", name, (unsigned)pk_missing_glyph), pk_missing_glyph = 0;
  snprintf(path, sizeof path, "%s/%s.ppm", dir, name);
  FILE *f = fopen(path, "wb");
  if (!f) return perror(path), exit(1);
  fprintf(f, "P6\n%d %d\n255\n", fb.w, fb.h);
  static uint8_t rgb[466 * 466 * 3];
  for (int i = 0; i < fb.w * fb.h; i++) {
    uint16_t c = pixels[i];
    rgb[3 * i] = (uint8_t)((c >> 11) * 255 / 31), rgb[3 * i + 1] = (uint8_t)((c >> 5 & 63) * 255 / 63), rgb[3 * i + 2] = (uint8_t)((c & 31) * 255 / 31);
  }
  fwrite(rgb, 3, (size_t)(fb.w * fb.h), f), fclose(f);
}

// Time passes as on the gadget: the loop every 10 ms, a picture every 40.
static uint32_t most;  // memory it has held at once
static bool no_faces = true;  // the platform cannot give the outlines yet: they are asked for again
static uint16_t before[466 * 466];
static int rows0 = 466, rows1, some_rows, wholes;
static bool by_hand;  // the menu's scenes answer how many wait; elsewhere nobody does
static void pass(int ms) {
  pk_plugin_info_t info;
  for (int k = 0; k < ms; k += 10) {
    now_ms += 10, clock_us = now_ms * 1000LL;
    if (pk_ui_tick(now_ms)) {
      int y0, y1;
      pk_ui_rows(&y0, &y1);
      if (y0 < rows0) rows0 = y0;
      if (y1 > rows1) rows1 = y1;
    }
    if (no_faces && strstr(t_asked, "\"op\":\"face\"")) t_answer = (pk_answer_t){.id = "tucano", .data = "x", .len = 1};
    if (!by_hand && strstr(t_asked, "\"of\":\"menu\"")) t_answer = (pk_answer_t){.id = "tucano", .ok = true, .data = "{\"rows\":[]}", .len = 11};
    if (now_ms % 40) continue;
    if (pk_plugins_get(0, &info) && info.memory > most) most = info.memory;
    pk_ui_wake(now_ms), pk_ui_draw(&fb, now_ms);
    // What the board leaves out, outside the rows that the core gives, is the same as before.
    if (rows1 > rows0 && rows1 - rows0 < fb.h) {
      some_rows++;
      CHECK(!memcmp(before, pixels, (size_t)(rows0 * fb.w) * 2) && !memcmp(before + rows1 * fb.w, pixels + rows1 * fb.w, (size_t)((fb.h - rows1) * fb.w) * 2));
    } else if (rows1 > rows0) wholes++;
    memcpy(before, pixels, sizeof before), rows0 = fb.h, rows1 = 0;
    if (!frames) continue;
    char name[24];
    snprintf(name, sizeof name, "f%05d", frame_n++), write_out(name);
  }
}
static void shot(const char *name) {
  static uint16_t strip[466 * 70];
  pk_ui_draw(&fb, now_ms);
  if (!frames) write_out(name);
  pk_fb_t part;  // drawn in strips, as the big panel does, it is the same
  pk_fb_init(&part, strip, fb.w, fb.h);
  for (int y = 0; y < fb.h; y += 70) {
    int rows = y + 70 < fb.h ? 70 : fb.h - y;
    pk_fb_strip(&part, strip, y, rows), pk_ui_draw(&part, now_ms);
    if (memcmp(strip, pixels + y * fb.w, (size_t)rows * (size_t)fb.w * 2)) bad++, fprintf(stderr, "%s: not the same in strips\n", name);
  }
}

// Nobody touches it until the screen goes off by itself, over whatever was there.
static void goes_dark(void) {
  for (int k = 0; k < 40000 && pk_ui_screen_state() != PK_SCREEN_OFF; k++) now_ms += 10, clock_us = now_ms * 1000LL, pk_ui_tick(now_ms);
  CHECK(pk_ui_screen_state() == PK_SCREEN_OFF);
}
static void in_the_dark(int ms) {  // as `pass`, with nobody to keep it lit
  for (int k = 0; k < ms; k += 10) now_ms += 10, clock_us = now_ms * 1000LL, pk_ui_tick(now_ms);
}

static int at(int square, int round) { return panel->round ? round : square; }
static void tap(int x, int y) { pk_ui_touch(true, x, y, now_ms), pass(50), pk_ui_touch(false, 0, 0, now_ms), pass(10); }
static void drag(int x0, int y0, int x1, int y1) {
  for (int k = 0; k <= 10; k++) pk_ui_touch(true, x0 + (x1 - x0) * k / 10, y0 + (y1 - y0) * k / 10, now_ms), pass(10);
  pk_ui_touch(false, 0, 0, now_ms), pass(400);
}
// Touches the row `i` of a list that is at its top. The finger rests before it leaves, so that the list stays there.
static void pick(int i) {
  int step = at(66, 92), up = i > 2 ? (i - 2) * step : 0, y = at(210, 380), x = at(120, 233);
  if (up) {
    for (int k = 0; k <= 20; k++) pk_ui_touch(true, x, y - up * k / 20, now_ms), pass(10);
    for (int k = 0; k < 30; k++) pk_ui_touch(true, x, y - up, now_ms), pass(10);
    pk_ui_touch(false, 0, 0, now_ms), pass(300);
  }
  tap(x, at(71, 141) + i * step - up);
}
static void go_back(void) { pk_ui_button(PK_BTN_BACK, now_ms), pass(500); }
// Whether there is somebody where the agent goes.
static bool somebody(void) {
  int n = 0;
  pk_ui_draw(&fb, now_ms);
  for (int y = at(60, 130); y < at(120, 230); y++)
    for (int x = at(70, 150); x < at(170, 310); x++) n += pixels[y * fb.w + x] != 0;
  return n > at(500, 2000);
}
// Half way between two agents, the agent has moved, and the time, the battery, the dots and the mark at the foot are where they were.
static void stays_while_swiping(void) {
  static uint16_t still[466 * 466];
  pk_ui_draw(&fb, now_ms), memcpy(still, pixels, sizeof still);
  for (int k = 0; k <= 5; k++) pk_ui_touch(true, at(200, 400) - k * at(16, 33), at(100, 200), now_ms), pass(10);
  pk_ui_draw(&fb, now_ms);
  int bar = 0, dots = 0, agent = 0;
  for (int y = 0; y < fb.h; y++) {
    for (int x = 0; x < fb.w; x++) {
      uint16_t was = still[y * fb.w + x], is = pixels[y * fb.w + x];
      if (y < at(16, 64)) bar += was != is;  // above the tallest hat
      else if (y >= at(234, 440)) bar += was != is;  // the mark at the foot
      else if (y >= at(221, 407) && y < at(229, 417)) dots += !was != !is;  // which one is lit may change, where they are may not
      else agent += was != is;
    }
  }
  CHECK(!bar), CHECK(!dots), CHECK(agent > fb.w * fb.h / 20);
  shot("25-agent-swiping");
  for (int k = 5; k >= 0; k--) pk_ui_touch(true, at(200, 400) - k * at(16, 33), at(100, 200), now_ms), pass(10);
  pk_ui_touch(false, 0, 0, now_ms), pass(400);
}
// From an agent to another and back, at any moment there is an agent on the glass, and the one that comes is there from
// its first picture on: `least` is the emptiest one, in pixels lit where the agents are.
static int least;
static void look_for_black(void) {
  int lit = 0;
  for (int y = at(30, 80); y < at(150, 300); y++)
    for (int x = 0; x < fb.w; x++) lit += pixels[y * fb.w + x] != 0;
  if (lit < least) least = lit;
}
static void never_black(int steps) {
  least = 1 << 30;
  for (int way = 1; way >= -1; way -= 2) {
    int x0 = way > 0 ? at(200, 400) : at(40, 66), x1 = way > 0 ? at(40, 66) : at(200, 400);
    for (int k = 0; k <= steps; k++) pk_ui_touch(true, x0 + (x1 - x0) * k / steps, at(100, 200), now_ms), pass(10), pk_ui_draw(&fb, now_ms), look_for_black();
    pk_ui_touch(false, 0, 0, now_ms);
    for (int k = 0; k < 60; k++) pass(10), pk_ui_draw(&fb, now_ms), look_for_black();
  }
  if (least < fb.w * fb.h / 25) bad++, fprintf(stderr, "black between two agents: %d pixels lit\n", least);
}
static void left_button(void) { tap(at(60, 160), at(197, 345)); }
static void right_button(void) { tap(at(180, 306), at(197, 345)); }

static void event(const char *json) {
  CHECK(pk_plugins_message(0, json, strlen(json)));
  pass(20);
}
static bool asked(const char *what) { return strstr(t_asked, what) != NULL; }
static void answer(const char *json, bool ok) {
  t_answer = (pk_answer_t){.id = "tucano", .ok = ok, .data = json, .len = strlen(json)};
  pass(20);
}

#define TUCA "11111111-1111-4111-8111-111111111111"
#define LIA "22222222-2222-4222-8222-222222222222"
static char AGENTS[3600], OTHER[3600], face_path[] = "M50 8L92 88H8Z";
static char outline[8000];  // of the last one looked up
// Their faces come as Tucano has them: the name of the drawing, which outline it is, and where its eyes go.
static const char *look(const char *finish, const char *color, const char *id) {
  static char out[4][200], text[60000];
  static int n;
  char *o = out[n++ % 4];
  outline[0] = 0;
  float e[4] = {50, 60, 16, 1};
  FILE *f = fopen("plugins/tucano/tools/characters.json", "rb");
  text[fread(text, 1, sizeof text - 1, f)] = 0, fclose(f);
  char key[60];
  snprintf(key, sizeof key, "\"id\":\"%s\"", id);
  const char *at = strstr(text, key);
  if (at) {
    sscanf(strstr(at, "\"path\":\"") + 8, "%7999[^\"]", outline);
    sscanf(strstr(at, "\"eyes\":"), "\"eyes\":{\"x\":%f,\"y\":%f,\"spacing\":%f,\"scale\":%f", e, e + 1, e + 2, e + 3);
  } else {
    snprintf(outline, sizeof outline, "%s", face_path);
  }
  if (!strcmp(finish, "plain") || !strcmp(finish, "tuca")) snprintf(o, 200, "{\"finish\":\"%s\",\"color\":\"%s\"}", finish, color);
  else snprintf(o, 200, "{\"finish\":\"%s\",\"color\":\"%s\",\"id\":\"%s\",\"of\":%lu,\"eyes\":[%g,%g,%g,%g]}", finish, color, id, (unsigned long)seed_of(outline), e[0], e[1], e[2], e[3]);
  return o;
}
static void make_agents(char *out, const char *first) {
  static const struct { const char *id, *name, *role, *finish, *color, *drawing; } WHO[] = {
      {LIA, "Lia", "Pesquisa", "plush", "#8b5cf6", "bunny"},   {"3", "Nina", "Atende os clientes", "glass", "#e5557a", "ghost"},
      {"4", "Rui", "Programa", "flat", "#22a35a", "cat"},      {"5", "Téo", "Escreve", "plain", "#e3a008", ""},
      {"6", "Bento", "Finanças", "plush", "#3b9eea", "cloud"}, {"7", "Ada", "Dados", "glass", "#14a3a3", "witch-hat"},
      {"8", "Tri", "Feito em casa", "flat", "#5b6cf0", "minha-forma"}};
  int n = sprintf(out, "{\"agents\":[{\"id\":\"" TUCA "\",\"name\":\"Tuca\",\"role\":\"Braço direito\",\"look\":%s}", first);
  for (size_t i = 0; i < sizeof WHO / sizeof *WHO; i++)
    n += sprintf(out + n, ",{\"id\":\"%s\",\"name\":\"%s\",\"role\":\"%s\",\"look\":%s}", WHO[i].id, WHO[i].name, WHO[i].role, look(WHO[i].finish, WHO[i].color, WHO[i].drawing));
  sprintf(out + n, "]}");
}

static uint16_t *may_have;  // KB, of the package that runs

// What it asked for by itself, the list above all, gets its answer.
static void nothing_asked(void) {
  for (int k = 0; k < 6 && t_asked[0]; k++) answer(AGENTS, true), pass(100);
}

// The person holds the screen and speaks; "" is nothing heard. The picture of it is `name`, when given.
static void speak(const char *words, const char *name) {
  pk_ui_touch(true, at(120, 233), at(100, 200), now_ms), pass(300);
  CHECK(talk.state == PK_TALK_LISTENING);
  for (int k = 0; k < 40; k++) {
    memmove(talk.level, talk.level + 1, PK_TALK_LEVELS - 1), talk.level[PK_TALK_LEVELS - 1] = (uint8_t)(30 + k * 37 % 70);
    pass(40);
    if (k == 20 && name) shot(name);
  }
  pk_ui_touch(false, 0, 0, now_ms), pass(300), CHECK(talk.state == PK_TALK_SENDING);
  snprintf(talk.heard, sizeof talk.heard, "%s", words), talk.state = PK_TALK_DONE;
  pass(40);
}
static void talk_to(const char *words) { speak(words, "25b-listening"); }

// What an agent asks, answered on the gadget: by its buttons, by its list, by voice, and by nobody.
static void questions(void) {
#define ASK(id, text, asks) "{\"type\":\"question\",\"id\":\"" id "\",\"agent\":\"" TUCA "\",\"text\":\"" text "\",\"more\":false,\"questions\":[" asks "]}"
#define ONE "{\"text\":\"Publico a versão nova hoje?\",\"choices\":[\"Sim\",\"Agora não\"]}"
#define MANY "{\"text\":\"Qual versão vai para a loja?\",\"choices\":[\"A 2.4, que já está testada\",\"A 2.5, com o carrinho novo e o pagamento por Pix\",\"Nenhuma\",\"Espera a semana que vem\"],\"suggested\":0}"
#define OPEN "{\"text\":\"Qual nome você quer dar para a campanha?\",\"choices\":[]}"
  for (int k = 0; k < 2; k++) drag(at(40, 66), at(100, 200), at(200, 400), at(100, 200)), pass(1000);  // to who asks
  played[0] = 0, event(ASK("q1", "Os testes passaram.", ONE));
  pass(600), shot("26-ask"), left_button(), CHECK(asked("\"op\":\"answer\"") && asked("\"q1\"") && asked("[{\"pick\":0}]") && sounds("chama.wav send.wav "));
  answer("{\"ok\":true}", true), pass(600), shot("26-answered");
  event("{\"type\":\"decided\",\"id\":\"q1\",\"status\":\"closed\"}"), pass(200);  // what the platform says after it changes nothing
  event(ASK("q2", "", ONE)), pass(600), right_button(), CHECK(asked("\"q2\"") && asked("[{\"pick\":1}]")), answer("{\"ok\":true}", true), pass(400);

  event(ASK("q3", "", MANY)), pass(600), shot("26a-ask-many"), left_button(), pass(600), shot("26b-options"), CHECK(!t_asked[0]);
  for (int k = 0; k < 3; k++) drag(at(120, 233), at(200, 380), at(120, 233), at(80, 150));
  shot("26c-options-end");
  for (int k = 0; k < 3; k++) drag(at(120, 233), at(90, 160), at(120, 233), at(220, 390));
  tap(at(120, 233), at(74, 150)), pass(200), shot("26d-picked"), CHECK(!t_asked[0]);
  pass(700), CHECK(asked("\"q3\"") && asked("[{\"pick\":0}]")), answer("{\"ok\":true}", true), pass(800), shot("26d-after");

  event(ASK("q4", "", OPEN)), pass(600), shot("26e-ask-open"), tap(at(120, 233), at(197, 345)), pass(200), CHECK(!t_asked[0]);
  speak("", NULL), pass(100), CHECK(!t_asked[0]), pass(600), shot("26e-not-heard");
  speak("Volta às \"aulas\"", "26e-speaking"), CHECK(asked("\"q4\"") && asked("[{\"text\":\"Volta às \\\"aulas\\\"\"}]")), answer("{\"ok\":true}", true), pass(400);

  // Three in one card: each in its way, and all of them go together.
  event(ASK("q5", "Falta combinar o envio.", ONE "," MANY "," OPEN)), pass(600), shot("26f-ask-steps"), right_button(), CHECK(!t_asked[0]);
  pass(500), shot("26f-step-2"), speak("A de ontem", NULL), CHECK(!t_asked[0]);
  pass(500), shot("26f-step-3"), speak("Natal", NULL), CHECK(asked("[{\"pick\":1},{\"text\":\"A de ontem\"},{\"text\":\"Natal\"}]")), answer("{\"ok\":true}", true), pass(400);

  // Closed in the app while its list is open, and one that is long.
  event(ASK("q6", "", MANY)), pass(600), left_button(), pass(500), event("{\"type\":\"decided\",\"id\":\"q6\",\"status\":\"closed\"}"), pass(700), shot("26g-over"), CHECK(!t_asked[0]), pass(3500);
  event(ASK("q7", "Achei três caminhos e cada um muda o preço, o prazo e quem precisa ajudar. O primeiro usa o que já temos e fica pronto antes; os outros dois pedem gente nova.",
            "{\"text\":\"Qual dos três caminhos você prefere que eu siga para refazer a página de pagamento antes da campanha de Natal começar?\",\"choices\":[\"O primeiro\",\"O segundo\",\"O terceiro\"]}"));
  pass(600), shot("26h-long"), left_button(), pass(500), shot("26h-long-options"), tap(at(120, 233), at(150, 260)), pass(900), CHECK(asked("\"q7\"") && asked("[{\"pick\":1}]"));
  answer("{\"ok\":true}", true), pass(400);
  // Two at once: the second waits for the first.
  event(ASK("q8", "", ONE)), event(ASK("q9", "", MANY)), pass(600), left_button(), CHECK(asked("\"q8\"")), answer("{\"ok\":true}", true), pass(600), shot("26i-next");
  left_button(), pass(500), tap(at(120, 233), at(74, 150)), pass(900), CHECK(asked("\"q9\"")), answer("{\"ok\":true}", true), pass(400);
  // Two cards in one message: the first answered in the app, the next takes its place, also with its list open.
  event(ASK("q11", "", MANY)), pass(600), left_button(), pass(500), event(ASK("q11", "", ONE)), pass(600), shot("26k-next-card");
  CHECK(!t_asked[0]), left_button(), CHECK(asked("\"q11\"") && asked("[{\"pick\":0}]")), answer("{\"ok\":true}", true), pass(300);
  event(ASK("q11", "", MANY)), pass(600), left_button(), pass(500), tap(at(120, 233), at(74, 150)), pass(900), CHECK(asked("\"q11\"")), answer("{\"ok\":true}", true), pass(400);
  // It did not arrive: the reason shows.
  event(ASK("q10", "", ONE)), pass(600), left_button(), answer("O Tucano não respondeu.", false), pass(500), shot("26j-not-sent");
  tap(at(120, 233), at(120, 233)), pass(400);
}

// The last words with an agent: read, heard again, and answered by voice.
// Somebody else asks while the person is with an agent: they are told, and what they touch is about who they are with.
static void somebody_else(void) {
  drag(at(200, 400), at(100, 200), at(40, 66), at(100, 200)), pass(700), drag(at(40, 66), at(100, 200), at(200, 400), at(100, 200)), pass(1000), played[0] = 0;
  event("{\"type\":\"question\",\"id\":\"b1\",\"agent\":\"3\",\"text\":\"\",\"more\":false,\"questions\":[" ONE "]}"), pass(400), shot("26z-told"), CHECK(sounds("chama.wav ")), pass(3500), shot("26z-home");
  tap(at(120, 233), at(100, 200)), pass(400), CHECK(asked("\"op\":\"last\"") && asked(TUCA)), answer("{\"asked\":\"\",\"text\":\"\",\"more\":false,\"at\":null}", true), pass(300);
  speak("Oi", NULL), CHECK(asked("\"op\":\"say\"") && asked(TUCA)), answer("{\"ok\":true}", true), pass(500);
  tap(at(120, 233), at(100, 200)), pass(400), shot("26z-stop"), tap(at(180, 306), at(197, 340)), CHECK(asked("\"op\":\"stop\"") && asked(TUCA)), answer("{\"ok\":true}", true), pass(500);
  tap(at(120, 233), at(190, 350)), pass(400), shot("26z-list"), pick(3), pass(900), shot("26z-asker");
  tap(at(120, 233), at(100, 200)), pass(600), shot("26z-asks"), left_button(), CHECK(asked("\"b1\"")), answer("{\"ok\":true}", true), pass(300);
  event("{\"type\":\"ended\",\"agent\":\"3\",\"status\":\"done\"}"), pass(500), shot("26z-over");
  for (int k = 0; k < 2; k++) drag(at(40, 66), at(100, 200), at(200, 400), at(100, 200)), pass(1000);  // back to the first
}

// A question that the person does not want to answer: the x, and a second touch to be sure.
static void left_alone(void) {
  event("{\"type\":\"question\",\"id\":\"d9\",\"agent\":\"" TUCA "\",\"text\":\"Os testes passaram.\",\"more\":false,\"drop\":true,\"questions\":[" ONE "]}"), pass(600), shot("26y-x");
  tap(at(208, 336), at(38, 90)), pass(300), shot("26y-sure"), CHECK(!t_asked[0]), left_button(), pass(300), shot("26y-back"), CHECK(!t_asked[0]);
  tap(at(208, 336), at(38, 90)), pass(300), right_button(), CHECK(asked("\"op\":\"drop\"") && asked("\"d9\"")), answer("{\"ok\":true}", true), pass(300), shot("26y-gone"), pass(3500), shot("26y-home"), CHECK(!t_asked[0]);
  // It asks while the person waits for it: put aside, it says so, and a touch opens the question again.
  speak("Oi", NULL), CHECK(asked("\"op\":\"say\"")), answer("{\"ok\":true}", true), pass(500);
  event("{\"type\":\"question\",\"id\":\"d8\",\"agent\":\"" TUCA "\",\"text\":\"\",\"more\":false,\"drop\":true,\"questions\":[" ONE "]}"), pass(600);
  pk_ui_button(PK_BTN_BACK, now_ms), pass(900), shot("26x-aside"), CHECK(!t_asked[0]), tap(at(120, 233), at(100, 200)), pass(600), shot("26x-again");
  left_button(), CHECK(asked("\"d8\"")), answer("{\"ok\":true}", true), pass(300);
  event("{\"type\":\"ended\",\"agent\":\"" TUCA "\",\"status\":\"done\"}"), pass(500);
}

static void last_words(void) {
#define WHEN(in, d, m, week, time) "{\"in\":" #in ",\"d\":" #d ",\"m\":" #m ",\"weekday\":" #week ",\"time\":\"" time "\"}"
#define LAST "{\"asked\":\"Como está o relatório\\nde vendas?\",\"text\":\"O **relatório** está pronto. As vendas subiram 12% e o melhor dia foi sábado, com 340 pedidos. Quer que eu mande para a equipe?\",\"more\":false,\"at\":" WHEN(0, 20, 12, 6, "14:32") "}"
  tap(at(120, 233), at(100, 200)), pass(400), shot("27-loading"), CHECK(asked("\"op\":\"last\"") && asked(TUCA));
  answer(LAST, true), pass(400), shot("27-last"), spoken[0] = 0, tap(at(120, 233), at(197, 345)), pass(200);
  CHECK(!strcmp(spoken, "O relatório está pronto. As vendas subiram 12% e o melhor dia foi sábado, com 340 pedidos. Quer que eu mande para a equipe?"));
  pass(300), shot("27-speaking"), tap(at(120, 233), at(197, 345)), pass(200), CHECK(talk.state == PK_TALK_IDLE);
  for (int k = 0; k < 3; k++) drag(at(120, 233), at(150, 290), at(120, 233), at(80, 150));
  shot("27a-last-end"), speak("", NULL), pass(300), CHECK(!t_asked[0]), pass(3500);
  speak("Pode mandar", "27-listening"), CHECK(asked("\"op\":\"say\"") && asked("Pode mandar")), answer("{\"ok\":true}", true), pass(500), shot("27-goes-on");
  event("{\"type\":\"ended\",\"agent\":\"" TUCA "\",\"status\":\"done\",\"code\":null}"), pass(500);
  tap(at(120, 233), at(100, 200)), pass(400), answer("{\"asked\":\"\",\"text\":\"\",\"more\":false,\"at\":null}", true), pass(400), shot("27b-last-none");
  speak("Oi", NULL), CHECK(asked("\"op\":\"say\"")), answer("{\"ok\":true}", true);
  event("{\"type\":\"ended\",\"agent\":\"" TUCA "\",\"status\":\"done\",\"code\":null}"), pass(500);
  tap(at(120, 233), at(100, 200)), pass(400), answer("{\"asked\":\"E as vendas?\",\"text\":\"\",\"more\":false,\"at\":" WHEN(-3, 17, 12, 3, "09:05") "}", true), pass(400), shot("27c-no-answer");
  speak("Oi", NULL), CHECK(asked("\"op\":\"say\"")), answer("{\"ok\":true}", true);
  event("{\"type\":\"ended\",\"agent\":\"" TUCA "\",\"status\":\"done\",\"code\":null}"), pass(500);
  tap(at(120, 233), at(100, 200)), pass(400), answer("sem rede", false), pass(500), shot("27-not-came"), pass(3500), CHECK(!t_asked[0]);
}

// What waits for a yes or a no: an event, a command of a mission, settings, a team; and a vote.
static void decisions(void) {
#define CARD(type, id, rest) "{\"type\":\"" type "\",\"id\":\"" id "\",\"agent\":\"" TUCA "\"," rest ",\"decide\":true}"
  played[0] = 0, event(CARD("routine", "e1", "\"title\":\"Resumo das vendas\",\"when\":\"Dias úteis, às 9h\",\"next\":" WHEN(1, 21, 12, 0, "09:00")));
  pass(600), shot("28a-routine"), right_button(), CHECK(asked("\"op\":\"card\"") && asked("\"e1\"") && asked("true") && sounds("chama.wav pronto.wav "));
  answer("{\"ok\":true}", true), pass(700), shot("28a-routine-on"), pass(2500);
  event(CARD("routine", "e2", "\"title\":\"Conferir se o site está no ar e avisar a equipe\",\"when\":\"Toda segunda, quarta e sexta, às 8h30 e às 18h30\",\"next\":" WHEN(6, 26, 12, 5, "08:30")));
  pass(600), shot("28a-routine-long");
  for (int k = 0; k < 3; k++) drag(at(120, 233), at(150, 290), at(120, 233), at(80, 150));
  left_button(), CHECK(asked("\"e2\"") && asked("false")), answer("{\"ok\":true}", true), pass(3000);
  // Several of its options at once.
  event("{\"type\":\"question\",\"id\":\"m1\",\"agent\":\"" TUCA "\",\"text\":\"\",\"more\":false,\"questions\":[{\"text\":\"Quais canais eu acompanho?\",\"many\":true,\"choices\":[\"Vendas\",\"Suporte\"]}]}");
  pass(1200), shot("28b-many"), left_button(), pass(500), tap(at(120, 233), at(74, 150)), pass(200), tap(at(120, 233), at(140, 240)), pass(200), shot("28b-many-chosen"), CHECK(!t_asked[0]);
  tap(at(120, 233), at(74, 150)), pass(200), drag(at(120, 233), at(200, 380), at(120, 233), at(80, 150)), pass(300), shot("28b-many-end"), tap(at(120, 233), at(190, 330)), pass(200), CHECK(asked("\"m1\"") && asked("[{\"picks\":[1]}]"));
  answer("{\"ok\":true}", true), pass(300), event("{\"type\":\"ended\",\"agent\":\"" TUCA "\",\"status\":\"done\"}"), pass(300);

  event(CARD("team", "t1", "\"agents\":[{\"name\":\"Lia\",\"does\":\"atendimento\",\"look\":{\"finish\":\"plain\",\"color\":\"#8b5cf6\"}},{\"name\":\"Nina\",\"does\":\"redes sociais\",\"look\":{\"finish\":\"tuca\",\"color\":\"#e5557a\"}},{\"name\":\"Rui\",\"does\":\"estoque\",\"look\":{\"finish\":\"plain\",\"color\":\"#22a35a\"}}],\"gets\":[\"#loja\",\"Gmail\"],\"approvals\":\"mandar e-mails\""));
  pass(600), shot("28d-crew"), right_button(), CHECK(!t_asked[0]);
  for (int k = 0; k < 6; k++) drag(at(120, 233), at(150, 300), at(120, 233), at(100, 210));
  shot("28e-crew-read"), right_button(), CHECK(asked("\"t1\"") && asked("true")), answer("{\"ok\":true}", true), pass(80), CHECK(asked("\"op\":\"agents\"")), answer(AGENTS, true), pass(3000);
  event(CARD("settings", "s1", "\"changes\":[{\"who\":\"Nina\",\"field\":\"role\",\"about\":\"\",\"from\":\"Redes sociais\",\"to\":\"Marketing\"}]"));
  pass(600), shot("28f-settings"), left_button(), CHECK(asked("\"s1\"") && asked("false")), answer("{\"ok\":true}", true), pass(3000);
  event(CARD("settings", "s2", "\"changes\":[{\"who\":\"Nina\",\"field\":\"model\",\"about\":\"\",\"from\":{\"is\":\"standard\"},\"to\":\"Opus\"},{\"who\":\"Nina\",\"field\":\"wiki\",\"about\":\"\",\"from\":{\"is\":\"off\"},\"to\":{\"is\":\"on\"}}]"));
  pass(600), shot("28f-settings-two");
  if (!panel->round) right_button(), CHECK(!t_asked[0]);  // not read to the end yet; the round one shows it all
  for (int k = 0; k < 3; k++) drag(at(120, 233), at(150, 290), at(120, 233), at(80, 150));
  right_button(), CHECK(asked("\"s2\"") && asked("true")), answer("{\"ok\":true}", true), pass(80), CHECK(asked("\"op\":\"agents\"")), answer(AGENTS, true), pass(3000);

  // Every field that an agent may propose to change has its words.
  event(CARD("settings", "s3", "\"changes\":[{\"who\":\"Nina\",\"field\":\"limit\",\"about\":\"\",\"from\":\"250k\",\"to\":\"1.5M\"},{\"who\":\"Nina\",\"field\":\"permissions\",\"about\":\"Gmail\",\"from\":{\"is\":\"read\"},\"to\":{\"is\":\"read_write\"}},"
                                  "{\"who\":\"Nina\",\"field\":\"effort\",\"about\":\"\",\"from\":{\"is\":\"medium\"},\"to\":{\"is\":\"xhigh\"}},{\"who\":\"Nina\",\"field\":\"color\",\"about\":\"\",\"from\":{\"is\":\"rose\"},\"to\":{\"is\":\"teal\"}}]"));
  pass(600), shot("28f-settings-many");
  for (int k = 0; k < 6; k++) drag(at(120, 233), at(150, 290), at(120, 233), at(80, 150));
  shot("28f-settings-many-end"), right_button(), CHECK(asked("\"s3\"")), answer("{\"ok\":true}", true), pass(80), CHECK(asked("\"op\":\"agents\"")), answer(AGENTS, true), pass(3000);

  event("{\"type\":\"routine\",\"id\":\"o1\",\"agent\":\"" TUCA "\"}"), pass(600), shot("28-broken"), tap(at(120, 233), at(197, 345)), pass(600);
}

// With "frames": the plugin in one go, for a video.
static void next_agent(int stay) { drag(at(200, 400), at(100, 200), at(40, 66), at(100, 200)), pass(stay); }
static void reel(void) {
  frame_n = 0, pass(2600);
  for (int k = 0; k < 6; k++) next_agent(k < 2 ? 2200 : 1700);
  for (int k = 0; k < 4; k++) drag(at(40, 66), at(100, 200), at(200, 400), at(100, 200)), pass(k < 3 ? 250 : 1200);  // back to the one in glass
  speak("Como foram as vendas?", NULL), answer("{\"ok\":true}", true), pass(700);
  event("{\"type\":\"progress\",\"id\":\"m1\",\"agent\":\"" TUCA "\",\"text\":\"Lendo #vendas\"}"), pass(3600);
  event("{\"type\":\"reply\",\"id\":\"m2\",\"agent\":\"3\",\"text\":\"As vendas subiram 12% e o melhor dia foi sábado, com 340 pedidos. 🎉\",\"more\":false}");
  for (int k = 1; k <= 100; k++) talk.said = k, talk.loud = 20 + k * 31 % 70, pass(45);
  talk.state = PK_TALK_DONE, pass(4600);
  event("{\"type\":\"question\",\"id\":\"q3\",\"agent\":\"" LIA "\",\"text\":\"\",\"more\":false,\"questions\":[{\"text\":\"Qual versão vai para a loja?\",\"choices\":[\"A 2.4, que já está testada\",\"A 2.5, com o carrinho novo\",\"Nenhuma\"]}]}");
  pass(2400), left_button(), pass(1500), tap(at(120, 233), at(150, 250)), pass(900), answer("{\"ok\":true}", true), pass(2600);
  event("{\"type\":\"ended\",\"agent\":\"" LIA "\",\"status\":\"done\",\"code\":null}"), pass(1200);
  event("{\"type\":\"approval\",\"id\":\"a1\",\"agent\":\"" TUCA "\",\"title\":\"Enviar o relatório?\",\"detail\":\"Vai para a equipe de vendas, hoje, às 9h.\",\"body\":\"\",\"decide\":true}");
  pass(2400), right_button(), answer("{\"ok\":true}", true), pass(3000);
  event("{\"type\":\"routine\",\"id\":\"e1\",\"agent\":\"4\",\"title\":\"Resumo das vendas\",\"when\":\"Dias úteis, às 9h\",\"next\":{\"in\":1,\"d\":21,\"m\":12,\"weekday\":0,\"time\":\"09:00\"},\"decide\":true}");
  pass(2600), right_button(), answer("{\"ok\":true}", true), pass(3000);
  tap(at(120, 233), at(190, 350)), pass(1500);
  for (int k = 0; k < 2; k++) drag(at(120, 233), at(200, 360), at(120, 233), at(80, 170)), pass(500);
  pass(1500);
}

static size_t file(const char *path, char *out, size_t room) {
  FILE *f = fopen(path, "rb");
  if (!f) return perror(path), exit(1), 0;
  size_t n = fread(out, 1, room, f);
  return fclose(f), n;
}

// All the slices of a body go round the same way, or two of them cancel out and leave a hole in its tips.
static void slices(void) {
  static const char *const WHICH[] = {"minha-forma", "star", "cat", "barbell", "mug"};
  void *keep = malloc(SHAPE_KEEP), *work = malloc(SHAPE_WORK);
  for (size_t w = 0; w < sizeof WHICH / sizeof *WHICH; w++) {
    look("flat", "#000000", WHICH[w]);
    eyes_t eyes = {50, 50, 20, 1};
    const shape_t *s = shape_make(keep, work, WHICH[w], w ? outline : "M50 10L62 34L88 38L69 57L73 84L50 71L27 84L31 57L12 38L38 34Z", &eyes, NULL);
    CHECK(s);
    for (int i = 0; s && i < s->slices; i++) {
      const loop_t o = s->loop[s->slice[i].loop];
      float a = 0;
      for (int k = 0, j = o.n - 1; k < o.n; j = k++) a += s->pt[o.first + j].x * s->pt[o.first + k].y - s->pt[o.first + k].x * s->pt[o.first + j].y;
      CHECK(a < .1f);
    }
  }
  free(keep), free(work);
}

#define REPLY(id, who, text) "{\"type\":\"reply\",\"id\":\"" id "\",\"agent\":\"" who "\",\"text\":\"" text "\",\"more\":false}"
// Every answer is heard: one after the other when two come together, and with the screen off.
static void heard_answers(void) {
  pk_ui_open("home", now_ms), pass(700), CHECK(pk_ui_open("tucano", now_ms)), pass(3500);
  if (t_asked[0]) answer(AGENTS, true), pass(200);
  talk.state = PK_TALK_DONE, pass(3000);
  // Two were asked. The second to answer waits for the first one's voice, with no sound over it.
  spoken[0] = played[0] = 0, event(REPLY("h1", TUCA, "Primeira resposta.")), pass(400);
  if (strcmp(spoken, "Primeira resposta.")) pass(4000);
  CHECK(!strcmp(spoken, "Primeira resposta.") && talk.state == PK_TALK_REPLY), played[0] = 0;
  event(REPLY("h2", LIA, "Segunda resposta.")), pass(1500), shot("32-second-waits");
  CHECK(!strcmp(spoken, "Primeira resposta.") && talk.state == PK_TALK_REPLY), CHECK(sounds(""));
  talk.state = PK_TALK_DONE, pass(6000), CHECK(!strcmp(spoken, "Segunda resposta.")), shot("32-second");
  // The screen went off over the app: the answer lights it, and is said.
  talk.state = PK_TALK_DONE, pass(4000), goes_dark(), spoken[0] = 0;
  CHECK(!strcmp(pk_ui_screen_name(), "lock")), event(REPLY("h3", LIA, "Cheguei no escuro.")), in_the_dark(300);
  CHECK(!strcmp(pk_ui_screen_name(), "plugin-app") && pk_ui_screen_state() == PK_SCREEN_ON && !strcmp(spoken, "Cheguei no escuro."));
  // Somebody else's too.
  talk.state = PK_TALK_DONE, pass(4000), goes_dark(), spoken[0] = 0, event(REPLY("h4", TUCA, "Eu também.")), in_the_dark(6000);
  CHECK(!strcmp(spoken, "Eu também."));
  // Its voice did not come: the sound of an answer says it instead.
  talk.state = PK_TALK_DONE, pass(4000), event(REPLY("h5", TUCA, "Sem voz.")), pass(200), played[0] = 0, talk.state = PK_TALK_FAILED, talk.rev++, pass(100);
  CHECK(sounds("pronto.wav ")), talk.state = PK_TALK_IDLE, pass(8000);
  // A question in the dark lights it as well, and rings.
  goes_dark(), played[0] = 0;
  event("{\"type\":\"question\",\"id\":\"h6\",\"agent\":\"" TUCA "\",\"text\":\"\",\"more\":false,\"questions\":[" ONE "]}"), in_the_dark(500);
  CHECK(!strcmp(pk_ui_screen_name(), "plugin-app") && pk_ui_screen_state() == PK_SCREEN_ON), CHECK(sounds("chama.wav ")), pass(300), shot("32-question-in-the-dark");
  event("{\"type\":\"decided\",\"id\":\"h6\",\"status\":\"closed\"}"), pass(2500);
}

// What Tucano asked first of all that the plugin asks: the list on the screen, or how many wait.
static void wants(const char *what, const char *json) {
  for (int k = 0; k < 80 && !asked(what); k++) {
    if (asked("\"op\":\"agents\"")) answer(AGENTS, true);
    else if (asked("\"of\":\"menu\"")) answer("{\"rows\":[]}", true);
    pass(50);
  }
  if (!asked(what)) bad++, fprintf(stderr, "%s: did not ask %s, but %s\n", dir, what, t_asked);
  answer(json, true), pass(300);
}
// The menu: what waits, the talks, the routines and the day, and each thing that opens from them.
static void menus(void) {
#define ROW(id, agent, mark, title, note, more) "{\"id\":\"" id "\",\"agent\":\"" agent "\",\"mark\":\"" mark "\",\"title\":\"" title "\",\"note\":\"" note "\"" more "}"
#define MENU_ROWS "{\"rows\":[" ROW("waits", "", "waits", "Esperam você", "Para decidir", ",\"end\":2,\"tone\":\"yellow\"") "," ROW("talks", "", "talks", "Conversas", "1 nova", "") "," \
  ROW("routines", "", "routines", "Rotinas", "Próxima às 18:00", "") "," ROW("today", "", "today", "Hoje", "3 prontas, 1 falhou", "") "]}"
#define WAITS_ROWS "{\"rows\":[" ROW("w1", LIA, "", "Publicar a versão nova da loja hoje à noite?", "Pergunta", ",\"tone\":\"yellow\"") "," ROW("w2", "4", "", "Enviar o relatório", "Permissão", ",\"tone\":\"yellow\"") "]}"
#define ROUTINES_ROWS "{\"rows\":[" ROW("r1", "4", "", "Resumo das vendas", "Hoje, às 18:00", "") "," ROW("r2", LIA, "", "Notícias", "Desligada", ",\"tone\":\"dim\"") "]}"
#define TALK_LINES(more) "{\"title\":\"vendas\",\"agent\":\"\",\"lines\":[{\"by\":\"Você\",\"me\":true,\"text\":\"Como foi a semana?\"},{\"by\":\"Lia\",\"text\":\"As vendas subiram 12% e a loja do centro passou da meta.\"}" more "]}"
  pk_ui_open("home", now_ms), pass(700), CHECK(pk_ui_open("tucano", now_ms)), pass(1500);
  if (asked("\"op\":\"agents\"")) answer(AGENTS, true);
  talk.state = PK_TALK_DONE, pass(4500), by_hand = true;
  tap(at(120, 233), at(190, 350)), pass(300), wants("\"of\":\"menu\"", MENU_ROWS), pass(1500), shot("40-way-in");
  pick(0), pass(200), wants("\"of\":\"menu\"", MENU_ROWS), shot("41-menu"), CHECK(!t_asked[0]);

  // What waits: the card opens here, with no sound, and is decided here.
  pick(0), pass(300), shot("42-waiting"), CHECK(asked("\"clock\":")), wants("\"of\":\"waits\"", WAITS_ROWS), pass(1500), shot("42-waits");
  played[0] = 0, pick(1), CHECK(asked("\"op\":\"open\"") && asked("\"id\":\"w2\""));
  answer("{\"type\":\"approval\",\"id\":\"w2\",\"agent\":\"4\",\"title\":\"Enviar o relatório?\",\"detail\":\"Vai para 12 clientes.\",\"body\":\"\",\"decide\":true}", true);
  pass(700), shot("42-card"), CHECK(sounds("")), right_button(), CHECK(asked("\"w2\"") && asked("true")), answer("{\"ok\":true}", true), pass(900), shot("42-after");
  wants("\"of\":\"waits\"", "{\"rows\":[]}"), pass(300), shot("42-none"), go_back(), wants("\"of\":\"menu\"", MENU_ROWS);

  // A channel: what was said, and speaking there. The answer is said there too, and nothing leaves the screen.
  pick(1), pass(200), wants("\"of\":\"talks\"", "{\"rows\":[" ROW("c1", "", "talks", "# vendas", "Lia: As vendas subiram", ",\"end\":2") "," ROW("c2", LIA, "", "Lia", "Ontem", "") "]}"), pass(1200), shot("43-talks");
  pick(0), pass(200), wants("\"op\":\"talk\"", TALK_LINES("")), shot("43-talk");
  speak("Obrigado, pessoal", "43-speaking"), CHECK(asked("\"op\":\"say\"") && asked("\"talk\":\"c1\"") && asked("Obrigado, pessoal")), answer("{\"ok\":true}", true), pass(100), shot("43-sent");
  wants("\"op\":\"talk\"", TALK_LINES(",{\"by\":\"Você\",\"me\":true,\"text\":\"Obrigado, pessoal\"}")), spoken[0] = 0;
  event("{\"type\":\"reply\",\"id\":\"t1\",\"agent\":\"" LIA "\",\"talk\":\"c1\",\"text\":\"De nada!\",\"more\":false}"), pass(300), CHECK(!strcmp(spoken, "De nada!"));
  wants("\"op\":\"talk\"", TALK_LINES(",{\"by\":\"Você\",\"me\":true,\"text\":\"Obrigado, pessoal\"},{\"by\":\"Lia\",\"text\":\"De nada!\"}")), shot("43-answer");
  talk.state = PK_TALK_DONE, pass(300), go_back(), wants("\"of\":\"talks\"", "{\"rows\":[]}"), shot("43-none"), go_back(), wants("\"of\":\"menu\"", MENU_ROWS);

  // A routine: turned off, on again when that did not arrive, and run now.
  pick(2), pass(200), wants("\"of\":\"routines\"", ROUTINES_ROWS), pass(1500), shot("44-routines");
#define ROUTINE_IS(on) "{\"agent\":\"4\",\"title\":\"Resumo das vendas\",\"when\":\"Dias úteis, às 18:00\",\"was\":\"Última vez: ontem, deu certo\",\"on\":" on "}"
  pick(0), pass(200), wants("\"op\":\"routine\"", ROUTINE_IS("true")), pass(800), shot("44-routine");
  left_button(), CHECK(asked("\"op\":\"turn\"") && asked("\"on\":false")), answer("{\"ok\":true}", true), pass(200), shot("44-off"), pass(3000);
  left_button(), CHECK(asked("\"op\":\"turn\"") && asked("\"on\":true")), answer("O Tucano não respondeu.", false), pass(400), shot("44-not-turned"), pass(3500);
  right_button(), CHECK(asked("\"op\":\"run\"") && asked("\"r1\"")), answer("{\"ok\":true}", true), pass(300), shot("44-run");
  wants("\"of\":\"routines\"", ROUTINES_ROWS), pass(3000), go_back(), wants("\"of\":\"menu\"", MENU_ROWS);

  // The day: what failed goes on from here, and the person sees who does it.
  pick(3), pass(200), wants("\"of\":\"today\"", "{\"rows\":[" ROW("m1", LIA, "", "Falhou", "A pesquisa de preços", ",\"tone\":\"red\"") "," ROW("c1", "4", "today", "Pronto", "O resumo das vendas", "") "]}"), pass(1500), shot("45-today");
  pick(0), pass(200), wants("\"op\":\"stopped\"", "{\"agent\":\"" LIA "\",\"why\":\"O site da loja não respondeu. Tente de novo mais tarde.\"}"), pass(800), shot("45-stopped");
  right_button(), CHECK(asked("\"op\":\"go\"") && asked("\"m1\"")), answer("{\"ok\":true}", true), pass(1500), shot("45-goes-on"), CHECK(!strcmp(pk_ui_screen_name(), "plugin-app"));
  played[0] = 0, event("{\"type\":\"ended\",\"id\":\"m1\",\"agent\":\"" LIA "\",\"status\":\"failed\",\"code\":\"\",\"why\":\"O plano chegou no limite.\"}"), pass(900), shot("46-stopped");
  CHECK(sounds("error.wav ")), left_button(), pass(700), shot("46-left"), CHECK(!asked("\"op\":\"go\""));

  // Put down in the middle of a list, an answer comes back to the agent and is heard.
  tap(at(120, 233), at(190, 350)), pass(300), wants("\"of\":\"menu\"", MENU_ROWS), pick(0), pass(200), wants("\"of\":\"menu\"", MENU_ROWS), pass(12000), spoken[0] = 0;
  event("{\"type\":\"reply\",\"id\":\"t2\",\"agent\":\"" TUCA "\",\"talk\":\"dm\",\"text\":\"Terminei.\",\"more\":false}"), pass(6000), shot("47-heard"), CHECK(!strcmp(spoken, "Terminei."));
  talk.state = PK_TALK_DONE, pass(6000);
  // It cannot be asked: the reason shows, and the list goes.
  if (t_asked[0]) answer("{\"rows\":[]}", true);
  tap(at(120, 233), at(190, 350)), pass(300), wants("\"of\":\"menu\"", MENU_ROWS), pick(0), pass(200), wants("\"of\":\"menu\"", MENU_ROWS);
  pick(0), pass(300), CHECK(asked("\"of\":\"waits\"")), answer("O Tucano não respondeu.", false), pass(600), shot("48-no-list"), by_hand = false;
  pk_ui_open("home", now_ms), pass(700);
}

int main(int argc, char **argv) {
  if (argc < 6) return 2;
  slices();
  dir = argv[1], panel = !strcmp(argv[2], "round") ? &ROUND : &SQUARE, frames = argc > 6;
  for (int i = 0; i < PK_LANGS; i++)
    if (!strcmp(argv[3], pk_language_codes[i])) saved_lang = i;
  static char en[16384], pt[16384];
  size_t en_n = file(argv[4], en, sizeof en), pt_n = file(argv[5], pt, sizeof pt);
  t_part_t parts[100] = {{PK_PART_CODE, "", "tucano", 6}, {PK_PART_TEXT, "en", en, en_n}, {PK_PART_TEXT, "pt-BR", pt, pt_n},
                            {PK_PART_PERMISSION, "messages:send", "", 0}, {PK_PART_PERMISSION, "messages:receive", "", 0},
                            {PK_PART_PERMISSION, "talk:answer", "", 0}, {PK_PART_PERMISSION, "voice:play", "", 0},
                            {PK_PART_PERMISSION, "notices:show", "", 0}, {PK_PART_PERMISSION, "background:run", "", 0}};
  static char names[91][32];
  int nparts = 9;
  DIR *assets = opendir("plugins/tucano/assets");
  for (struct dirent *e; (e = readdir(assets)) && nparts < 100;) {
    if (e->d_name[0] == '.') continue;
    char path[300], *data = malloc(2 << 20);
    snprintf(path, sizeof path, "plugins/tucano/assets/%s", e->d_name), snprintf(names[nparts - 9], 32, "%.31s", e->d_name);
    size_t n = file(path, data, 2 << 20);
    parts[nparts] = (t_part_t){PK_PART_ASSET, names[nparts - 9], data, n}, nparts++;
  }
  closedir(assets);
  t_code = CODE, make_agents(AGENTS, look("tuca", "#FF8C24", "")), make_agents(OTHER, look("plush", "#e3a008", "star"));
  memset(area, 0xFF, sizeof area);
  pk_package_t *h = t_put(0, "tucano", "Tucano", parts, nparts);
  h->ram_kb = 2048, t_sign(h), may_have = &h->ram_kb;
  pk_fb_init(&fb, pixels, panel->w, panel->h);
  pk_ui_init(&HOST, panel, 70, volume_on ? 60 : 0, true), pass(100);
  CHECK(!strcmp(pk_ui_screen_name(), "plugin-ask"));
  right_button(), pass(400);
  frame_n = 0;
  pk_plugin_info_t info;
  CHECK(pk_plugins_get(0, &info) && info.state == PK_PLUGIN_ON);
  CHECK(pk_ui_open("plugin:tucano", now_ms) || pk_ui_open("tucano", now_ms));
  pass(60), CHECK(!strcmp(pk_ui_screen_name(), "plugin-app"));
  pass(100), shot("0-looking");
  CHECK(asked("\"op\":\"agents\""));
  answer("sem rede", false), pass(60), shot("0-no-link");
  tap(at(120, 233), at(120, 233)), pass(100), CHECK(asked("\"op\":\"agents\""));
  if (frames) return answer(AGENTS, true), reel(), 0;
  answer(AGENTS, true), pass(500), shot("25a-arriving"), pass(900), shot("25-agent"), CHECK(strstr(played, "pronto.wav"));

  stays_while_swiping();
  never_black(10), never_black(3), never_black(30);
  drag(at(200, 400), at(100, 200), at(40, 66), at(100, 200)), pass(400), shot("25-agent-2");
  drag(at(40, 66), at(100, 200), at(200, 400), at(100, 200)), pass(1000);

  played[0] = 0, talk_to("Como foram as vendas? \"Tudo\"");
  CHECK(sounds("record.wav send.wav "));
  CHECK(asked("\"op\":\"say\"") && asked(TUCA) && asked("Tudo\\\""));
  answer("{\"ok\":true,\"message\":\"m1\"}", true);
  event("{\"type\":\"progress\",\"id\":\"m1\",\"agent\":\"" TUCA "\",\"text\":\"Lendo #vendas\"}");
  pass(500), shot("25c-thinking"), pass(1500), CHECK(pk_plugins_busy(0));  // the screen stays lit until it answers
  event("{\"type\":\"reply\",\"id\":\"m2\",\"agent\":\"" TUCA "\",\"text\":\"O **relatório** está pronto. As vendas subiram 12% e o melhor dia foi sábado.\",\"more\":false}");
  CHECK(!strcmp(spoken, "O relatório está pronto. As vendas subiram 12% e o melhor dia foi sábado."));
  for (int k = 1; k <= 100; k++) {
    talk.said = k, talk.loud = 20 + k * 31 % 70, pass(50);
    if (k == 45) shot("25d-reply");
  }
  talk.state = PK_TALK_DONE, pass(2500), shot("home-again"), CHECK(!pk_plugins_busy(0) && sounds("") && !t_asked[0]);  // no sound over the voice, and nothing asked after it

  // The person speaks over the agent's voice: it goes quiet and hears them, and letting go sends it.
  talk_to("Oi"), answer("{\"ok\":true}", true), event("{\"type\":\"reply\",\"id\":\"m30\",\"agent\":\"" TUCA "\",\"text\":\"Uma resposta longa.\",\"more\":false}"), pass(600);
  talk.said = 30, pass(200), CHECK(talk.state == PK_TALK_REPLY && !strcmp(spoken, "Uma resposta longa."));
  talk_to("Espere"), CHECK(asked("\"op\":\"say\"") && asked("Espere")), answer("{\"ok\":true}", true), pass(300);
  event("{\"type\":\"ended\",\"agent\":\"" TUCA "\",\"status\":\"done\"}"), pass(3000), played[0] = 0;

  // It thinks for long: the person waits, or stops it; and the platform says when it went on elsewhere.
  talk_to("Demora"), answer("{\"ok\":true}", true), pass(300), tap(at(120, 233), at(100, 200)), pass(400), shot("25e-stop"), CHECK(!t_asked[0]);
  left_button(), pass(400), shot("25e-waits"), CHECK(!t_asked[0]), played[0] = 0;
  tap(at(120, 233), at(100, 200)), pass(400), tap(at(180, 306), at(197, 340)), CHECK(asked("\"op\":\"stop\"") && asked(TUCA) && sounds("stop.wav "));
  answer("{\"ok\":true}", true), pass(500), shot("25e-stopped");
  event("{\"type\":\"ended\",\"agent\":\"" TUCA "\",\"status\":\"canceled\",\"code\":null}"), pass(100);
  talk_to("Oi"), answer("{\"ok\":true}", true), pass(300);
  event("{\"type\":\"ended\",\"agent\":\"" TUCA "\",\"status\":\"moved\",\"code\":null}"), pass(500), shot("25e-moved"), pass(3500);
  tap(at(120, 233), at(190, 350)), pass(400), shot("25e-free"), CHECK(!t_asked[0]);  // the list of agents, as from home
  pick(1), pass(900);

  // Its look changes in the app: it comes together again in the new one, and is told only once.
  event("{\"type\":\"agents\"}"), CHECK(asked("\"op\":\"agents\""));
  answer(OTHER, true), pass(400), shot("25p-new-look-comes"), pass(1200), shot("25p-new-look");
  event("{\"type\":\"agents\"}"), answer(AGENTS, true), pass(1500), played[0] = 0;
  // The list that did not come is asked for again by itself, later each time.
  event("{\"type\":\"agents\"}"), answer("sem rede", false), pass(4000), CHECK(!t_asked[0]), pass(1500), CHECK(asked("\"op\":\"agents\""));
  answer("sem rede", false), pass(9000), CHECK(!t_asked[0]), pass(1500), CHECK(asked("\"op\":\"agents\"")), answer(AGENTS, true), pass(12000), CHECK(!t_asked[0]);
  played[0] = 0;

  // A question that fits, refused; a script, only after it was read; a proposal, accepted.
  event("{\"type\":\"approval\",\"id\":\"a1\",\"agent\":\"" TUCA "\",\"title\":\"Enviar o relatório?\",\"detail\":\"Vai para a equipe de vendas, hoje, às 9h.\",\"body\":\"\",\"decide\":true}");
  pass(600), shot("25h-approval"), left_button(), CHECK(sounds("chama.wav discard.wav "));
  CHECK(asked("\"op\":\"decide\"") && asked("a1") && asked("false")), answer("{\"ok\":true}", true), pass(2500);
  CHECK(!t_asked[0]);
  event("{\"type\":\"approval\",\"id\":\"a2\",\"agent\":\"" TUCA "\",\"title\":\"Quer rodar na Mesa\",\"detail\":\"\",\"body\":\"set -euo pipefail\\ncd ~/projeto/loja\\ngit fetch origin main\\ngit checkout release\\nbun install\\nbun run build\\nbun run deploy\\necho 'Publicado'\\nrm -f /tmp/loja.tgz\",\"decide\":true}");
  // What the same agent says meanwhile does not cover the card: it comes once the card is over.
  static uint16_t card[466 * 466];
  pass(600), pk_ui_draw(&fb, now_ms), memcpy(card, pixels, sizeof card), spoken[0] = 0;
  event("{\"type\":\"reply\",\"id\":\"m8\",\"agent\":\"" TUCA "\",\"text\":\"Está com você.\",\"more\":false}"), pass(300), pk_ui_draw(&fb, now_ms);
  int covered = 0;
  for (int i = fb.w * fb.h / 2; i < fb.w * fb.h; i++) covered += card[i] != pixels[i];
  CHECK(!covered), CHECK(!spoken[0]);
  pass(600), shot("25i-script"), right_button(), CHECK(!t_asked[0]);
  for (int k = 0; k < 4; k++) drag(at(120, 233), at(150, 290), at(120, 233), at(75, 150));
  shot("25j-script-read"), played[0] = 0, right_button(), CHECK(sounds("pronto.wav ") && asked("a2") && asked("true"));
  answer("{\"ok\":true}", true), pass(700), shot("mood-deal"), pass(2500);
  CHECK(!strcmp(spoken, "Está com você.")), talk.state = PK_TALK_DONE, pass(12000);
  event("{\"type\":\"proposal\",\"id\":\"p1\",\"agent\":\"" TUCA "\",\"name\":\"Lia\",\"handle\":\"vital\",\"role\":\"Responde as dúvidas dos clientes e avisa quando alguém reclama.\",\"look\":{\"finish\":\"plain\",\"color\":\"#8b5cf6\"},\"why\":\"\",\"instructions\":\"\",\"gets\":[{\"kind\":\"channel\",\"name\":\"canal #vendas\"},{\"kind\":\"app\",\"name\":\"Gmail\",\"level\":\"read\"}],\"decide\":true}");
  pass(600), shot("25k-proposal"), right_button(), CHECK(!t_asked[0]);
  for (int k = 0; k < 3; k++) drag(at(120, 233), at(150, 300), at(120, 233), at(95, 210));
  shot("25l-proposal-read"), right_button(), CHECK(asked("\"op\":\"create\"") && asked("p1"));
  pass(220), shot("25g-sticker-celebrate"), answer("{\"ok\":true,\"agent\":\"" LIA "\"}", true), pass(80), CHECK(asked("\"op\":\"agents\"")), answer(AGENTS, true), pass(2500);
  event("{\"type\":\"approval\",\"id\":\"a3\",\"agent\":\"" TUCA "\",\"title\":\"Guardar uma chave?\",\"detail\":\"\",\"body\":\"\",\"decide\":false}");
  pass(600), shot("25m-in-app"), tap(at(120, 233), at(197, 345)), pass(500), CHECK(!t_asked[0]);

  talk_to("Oi"), answer("{\"ok\":true,\"message\":\"m3\"}", true);
  event("{\"type\":\"ended\",\"agent\":\"" TUCA "\",\"status\":\"waiting\",\"code\":\"run.computer_failed\"}");
  pass(1000), shot("25n-asleep"), pass(2000), tap(at(120, 233), at(120, 233)), pass(400);
  event("{\"type\":\"progress\",\"id\":\"m4\",\"agent\":\"" LIA "\",\"text\":\"Vendo\"}");
  event("{\"type\":\"reply\",\"id\":\"m5\",\"agent\":\"3\",\"text\":\"Achei!\",\"more\":false}");
  pass(3500), tap(at(120, 233), at(190, 350)), pass(600), shot("25o-agents"), pass(1500);
  pick(3), pass(900), shot("nina-answers");
  CHECK(!strcmp(spoken, "Achei!"));

  talk.state = PK_TALK_DONE, pass(12000), questions(), somebody_else(), left_alone(), decisions();

  last_words();

  // Every reason it may have not to answer fits.
  static const char *const WHY[][2] = {{"waiting", "run.plan_limit"}, {"waiting", "run.provider_unavailable"}, {"failed", "run.failed"}};
  talk.state = PK_TALK_DONE, pass(12000);
  for (int i = 0; i < 3; i++) {
    char json[200], name[24];
    talk_to("Oi"), answer("{\"ok\":true}", true);
    snprintf(json, sizeof json, "{\"type\":\"ended\",\"agent\":\"" TUCA "\",\"status\":\"%s\",\"code\":\"%s\"}", WHY[i][0], WHY[i][1]);
    event(json), pass(700), snprintf(name, sizeof name, "asleep-%d", i), shot(name), tap(at(120, 233), at(120, 233)), pass(300);
  }
  talk_to(""), pass(500), shot("not-heard"), tap(at(120, 233), at(120, 233)), pass(300);
  talk_to("Oi"), answer("O Tucano não respondeu.", false), pass(500), shot("not-sent"), tap(at(120, 233), at(120, 233)), pass(300);
  // Broken data from the platform does nothing.
  static const char *const ODD[] = {"", "{", "[]", "{\"type\":\"reply\"}", "{\"type\":\"approval\"}", "{\"type\":\"reply\",\"agent\":\"3\",\"text\":{}}", "{\"type\":7,\"agent\":[[[",
                                    "{\"type\":\"question\",\"id\":\"x\",\"agent\":\"3\"}", "{\"type\":\"question\",\"id\":\"x\",\"agent\":\"3\",\"questions\":[7]}"};
  for (size_t i = 0; i < sizeof ODD / sizeof *ODD; i++) pk_plugins_message(0, ODD[i], strlen(ODD[i])), pass(60);
  CHECK(!strcmp(pk_ui_screen_name(), "plugin-app") && pk_plugins_get(0, &info) && info.state == PK_PLUGIN_ON);
  if (asked("\"op\":\"agents\"")) answer(AGENTS, true), pass(200);
  // One with a drawing of the person's own: a plain face until its outline comes, which is asked for once.
  no_faces = false, tap(at(120, 233), at(190, 350)), pass(400);
  for (int k = 0; k < 6; k++) drag(at(120, 233), at(200, 380), at(120, 233), at(60, 130));
  pass(5500), shot("30-list-end"), CHECK(asked("\"op\":\"face\"") && asked("\"8\""));
  tap(at(120, 233), at(190, 300)), pass(1500), shot("30-own-waits"), answer("{\"path\":\"M50 8L92 88H8Z\"}", true), pass(1500), shot("30-own"), CHECK(!t_asked[0]);
  static char glass[3600];
  make_agents(glass, look("tuca", "#FF8C24", ""));
  memcpy(strstr(glass, "\"flat\",\"color\":\"#5b6cf0\"") + 1, "tuca", 4), event("{\"type\":\"agents\"}"), answer(glass, true), pass(1500);
  char *own = strstr(glass, "\"tuca\",\"color\":\"#5b6cf0\"");
  memmove(own + 7, own + 6, strlen(own + 6) + 1), memcpy(own, "\"glass\"", 7), event("{\"type\":\"agents\"}"), answer(glass, true), pass(200);
  if (asked("\"op\":\"face\"")) answer("{\"path\":\"M50 8L92 88H8Z\"}", true);
  pass(9000), shot("30-own-glass");
  // Closed and opened again on it: in glass from the first picture, and not made again.
  int made = glass_made;
  CHECK(made > 0), pk_ui_open("home", now_ms), pass(800);
  CHECK(pk_ui_open("plugin:tucano", now_ms) || pk_ui_open("tucano", now_ms)), pass(1300), shot("30-own-again");
  if (t_asked[0]) answer(glass, true);
  pass(6000), shot("30-own-still"), CHECK(glass_made == made && !strcmp(pk_ui_screen_name(), "plugin-app"));
  // The gadget was off: its glass gets made by itself before anybody opens the app, and it is there at once with no answer.
  pk_ui_open("home", now_ms), pass(6000), pk_plugins_turn(0, false), pass(300), pk_plugins_turn(0, true);
  pass(12000), CHECK(glass_made > made), made = glass_made;
  CHECK(pk_ui_open("plugin:tucano", now_ms) || pk_ui_open("tucano", now_ms)), pass(700), shot("30-own-after-off");
  if (asked("\"op\":\"agents\"")) answer(glass, true);
  pass(3000), shot("30-own-after-off-2"), CHECK(glass_made == made && !asked("\"op\":\"face\""));
  // Opened before that was done: it is in flat meanwhile, and stays there when the list comes.
  pk_ui_open("home", now_ms), pass(6000), pk_plugins_turn(0, false), pass(300), pk_plugins_turn(0, true), pass(200), clock_step_us = 500;
  CHECK(pk_ui_open("plugin:tucano", now_ms) || pk_ui_open("tucano", now_ms)), pass(2400), CHECK(somebody());
  if (asked("\"op\":\"agents\"")) answer(glass, true);
  for (int k = 0; k < 60; k++) pass(100), CHECK(somebody());
  clock_step_us = 0, pass(6000), shot("30-own-early");
  // Beside who is here, in a new color, with the pictures of everybody made and little memory left (as on the round board,
  // with faces that pack badly): its glass is made from there, and it is there on arrival.
  drag(at(40, 66), at(100, 200), at(200, 400), at(100, 200)), pass(8000), made = glass_made;
  *may_have = 1950;
  *strstr(glass, "#5b6cf0") = ' ', memcpy(strstr(glass, " 5b6cf0"), "#c04a3a", 7), event("{\"type\":\"agents\"}"), answer(glass, true);
  pass(12000), shot("30-own-beside"), CHECK(glass_made > made), made = glass_made;
  drag(at(200, 400), at(100, 200), at(40, 66), at(100, 200)), pass(1200), shot("30-own-came"), pass(5000), CHECK(glass_made == made);
  *may_have = 2048;
  event("{\"type\":\"agents\"}"), answer(AGENTS, true), pass(500);
  if (t_asked[0]) answer("{\"path\":\"M50 8L92 88H8Z\"}", true);
  pass(1500);
  // Closed, an answer opens it by itself, on who answered.
  if (t_asked[0]) answer(AGENTS, true);
  pk_ui_open("home", now_ms), pass(500), spoken[0] = 0;
  event("{\"type\":\"reply\",\"id\":\"m9\",\"agent\":\"" LIA "\",\"text\":\"Cheguei\",\"more\":false}"), pass(800);
  CHECK(!strcmp(pk_ui_screen_name(), "plugin-app") && !strcmp(spoken, "Cheguei")), shot("opened-by-answer");
  // The person is using something else: it only tells them. What it asks is decided in the notice, and an answer opens here.
  pk_ui_open("timer", now_ms), pass(3000), nothing_asked(), spoken[0] = 0;
  event("{\"type\":\"reply\",\"id\":\"m10\",\"agent\":\"" LIA "\",\"text\":\"As vendas subiram 12%.\",\"more\":false}"), pass(200);
  event("{\"type\":\"approval\",\"id\":\"z1\",\"agent\":\"" TUCA "\",\"title\":\"Enviar o relatório?\",\"detail\":\"Vai para 12 clientes.\",\"body\":\"\",\"decide\":true}"), pass(200);
  CHECK(!strcmp(pk_ui_screen_name(), "timer") && !spoken[0]), shot("31-band");
  pk_ui_open("home", now_ms), pass(700), CHECK(!strcmp(pk_ui_screen_name(), "message")), shot("31-approve");
  right_button(), CHECK(asked("\"z1\"") && asked("true")), answer("{\"ok\":true}", true), pass(700);
  CHECK(!strcmp(pk_ui_screen_name(), "message")), shot("31-answer"), right_button(), pass(800);
  CHECK(!strcmp(pk_ui_screen_name(), "plugin-app") && strstr(spoken, "As vendas")), shot("31-opened");
  // A question opens its card. One that was answered elsewhere leaves the queue.
  pk_ui_open("timer", now_ms), pass(3000), nothing_asked();
  event("{\"type\":\"approval\",\"id\":\"z2\",\"agent\":\"" TUCA "\",\"title\":\"Apagar a cópia?\",\"detail\":\"\",\"body\":\"\",\"decide\":true}");
  event("{\"type\":\"question\",\"id\":\"z3\",\"agent\":\"" TUCA "\",\"text\":\"\",\"more\":false,\"questions\":[" ONE "]}");
  event("{\"type\":\"decided\",\"id\":\"z2\",\"status\":\"closed\"}");
  pk_ui_open("home", now_ms), pass(700), shot("31-question"), right_button(), pass(800), nothing_asked(), shot("31-question-opened");
  left_button(), CHECK(asked("\"z3\"") && asked("[{\"pick\":0}]")), answer("{\"ok\":true}", true), pass(400);
  pk_ui_open("home", now_ms), pass(700), CHECK(!strcmp(pk_ui_screen_name(), "home"));
  heard_answers(), menus(), pk_ui_open("home", now_ms), pass(700);
  // Something of Tucano's that is not of one agent's talk.
  event("{\"type\":\"news\",\"title\":\"Documento esperando aprovação\",\"text\":\"O contrato, em Clientes, espera por você.\",\"more\":false}"), pass(700);
  CHECK(!strcmp(pk_ui_screen_name(), "message")), shot("31-news"), left_button(), pass(700);
  pk_ui_open("home", now_ms), pass(700);
  // It comes as the person leaves the app, before it could show there.
  CHECK(pk_ui_open("tucano", now_ms)), pass(1500), nothing_asked();
  static const char LATE[] = "{\"type\":\"approval\",\"id\":\"z4\",\"agent\":\"" TUCA "\",\"title\":\"Pagar a conta?\",\"detail\":\"\",\"body\":\"\",\"decide\":true}";
  CHECK(pk_plugins_message(0, LATE, strlen(LATE))), pk_plugins_tick(), pk_ui_open("home", now_ms), pass(700), CHECK(!strcmp(pk_ui_screen_name(), "message")), shot("31-late");
  left_button(), CHECK(asked("\"z4\"") && asked("false")), answer("{\"ok\":true}", true), pass(400);
  printf("%s: %u KB at most; %d pictures of some rows, %d whole\n", dir, (unsigned)(most / 1024), some_rows, wholes), CHECK(most < 1950 * 1024);
  return bad ? 1 : 0;
}
