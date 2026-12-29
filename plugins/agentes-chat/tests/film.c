// SPDX-License-Identifier: AGPL-3.0-only (see this plugin's LICENSE and the repository's NOTICE)
// The plugin inside the core's real screens, on the computer, with a stand-in for its platform: every screen it has, as
// the gadget draws it, to PPM files, and what it asks of the platform, checked. tests/run.sh builds and runs it.
// Usage: film <out dir> square|round pt-BR|en <texts of each language> [frames]: with "frames", all of them, 25 a second.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "../../../gadget/tests/plugin_port.h"
#include "pockon/talk.h"
#include "pockon/ui.h"

int pockon_plugin(int argc, char **argv);
static const t_code_t CODE[] = {{"agentes", pockon_plugin}, {0}};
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
static void pass(int ms) {
  for (int k = 0; k < ms; k += 10) {
    now_ms += 10, clock_us = now_ms * 1000LL;
    pk_ui_tick(now_ms);
    if (now_ms % 40) continue;
    pk_ui_wake(now_ms), pk_ui_draw(&fb, now_ms);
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
  t_answer = (pk_answer_t){.id = "agentes-chat", .ok = ok, .data = json, .len = strlen(json)};
  pass(20);
}

#define LODI "11111111-1111-4111-8111-111111111111"
#define VITAL "22222222-2222-4222-8222-222222222222"
static const char AGENTS[] =
    "{\"person\":\"Bia\",\"workspace\":\"Loja\",\"agents\":["
    "{\"id\":\"" LODI "\",\"name\":\"Lodi\",\"role\":\"Braço direito\",\"look\":{\"color\":\"teal\",\"eyes\":\"round\",\"accessory\":\"headset\"}},"
    "{\"id\":\"" VITAL "\",\"name\":\"Vital\",\"role\":\"Atende os clientes\",\"look\":{\"color\":\"violet\",\"eyes\":\"happy\",\"accessory\":\"crown\"}},"
    "{\"id\":\"3\",\"name\":\"Nina\",\"role\":\"Pesquisa\",\"look\":{\"color\":\"rose\",\"eyes\":\"round\",\"accessory\":\"antenna\"}},"
    "{\"id\":\"4\",\"name\":\"Rui\",\"role\":\"Programa\",\"look\":{\"color\":\"amber\",\"eyes\":\"wide\",\"accessory\":\"beanie\"}}]}";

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
  pk_ui_touch(false, 0, 0, now_ms), pass(300);
  snprintf(talk.heard, sizeof talk.heard, "%s", words), talk.state = PK_TALK_DONE;
  pass(40);
}
static void talk_to(const char *words) { speak(words, "25b-listening"); }

// What an agent asks, answered on the gadget: by its buttons, by its list, by voice, and by nobody.
static void questions(void) {
#define ASK(id, text, asks) "{\"type\":\"question\",\"id\":\"" id "\",\"agent\":\"" LODI "\",\"text\":\"" text "\",\"more\":false,\"questions\":[" asks "]}"
#define ONE "{\"text\":\"Publico a versão nova hoje?\",\"choices\":[\"Sim\",\"Agora não\"]}"
#define MANY "{\"text\":\"Qual versão vai para a loja?\",\"choices\":[\"A 2.4, que já está testada\",\"A 2.5, com o carrinho novo e o pagamento por Pix\",\"Nenhuma\",\"Espera a semana que vem\"],\"suggested\":0}"
#define OPEN "{\"text\":\"Qual nome você quer dar para a campanha?\",\"choices\":[]}"
  for (int k = 0; k < 2; k++) drag(at(40, 66), at(100, 200), at(200, 400), at(100, 200)), pass(1000);  // to who asks
  played[0] = 0, event(ASK("q1", "Os testes passaram.", ONE));
  pass(600), shot("26-ask"), left_button(), CHECK(asked("\"op\":\"answer\"") && asked("\"q1\"") && asked("[{\"pick\":0}]") && sounds("attention.wav send.wav "));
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
  event(ASK("q10", "", ONE)), pass(600), left_button(), answer("O agentes.chat não respondeu.", false), pass(500), shot("26j-not-sent");
  tap(at(120, 233), at(120, 233)), pass(400);
}

// The last words with an agent: read, heard again, and answered by voice.
// Somebody else asks while the person is with an agent: they are told, and what they touch is about who they are with.
static void somebody_else(void) {
  drag(at(200, 400), at(100, 200), at(40, 66), at(100, 200)), pass(700), drag(at(40, 66), at(100, 200), at(200, 400), at(100, 200)), pass(1000), played[0] = 0;
  event("{\"type\":\"question\",\"id\":\"b1\",\"agent\":\"3\",\"text\":\"\",\"more\":false,\"questions\":[" ONE "]}"), pass(400), shot("26z-told"), CHECK(sounds("attention.wav ")), pass(3500), shot("26z-home");
  tap(at(120, 233), at(100, 200)), pass(400), CHECK(asked("\"op\":\"last\"") && asked(LODI)), answer("{\"asked\":\"\",\"text\":\"\",\"more\":false,\"at\":null}", true), pass(300);
  speak("Oi", NULL), CHECK(asked("\"op\":\"say\"") && asked(LODI)), answer("{\"ok\":true}", true), pass(500);
  tap(at(120, 233), at(100, 200)), pass(400), shot("26z-stop"), tap(at(180, 306), at(197, 340)), CHECK(asked("\"op\":\"stop\"") && asked(LODI)), answer("{\"ok\":true}", true), pass(500);
  tap(at(120, 233), at(190, 350)), pass(400), shot("26z-list"), tap(at(120, 233), at(204, 345)), pass(900), shot("26z-asker");
  tap(at(120, 233), at(100, 200)), pass(600), shot("26z-asks"), left_button(), CHECK(asked("\"b1\"")), answer("{\"ok\":true}", true), pass(300);
  event("{\"type\":\"ended\",\"agent\":\"3\",\"status\":\"done\"}"), pass(500), shot("26z-over");
  for (int k = 0; k < 2; k++) drag(at(40, 66), at(100, 200), at(200, 400), at(100, 200)), pass(1000);  // back to the first
}

// A question that the person does not want to answer: the x, and a second touch to be sure.
static void left_alone(void) {
  event("{\"type\":\"question\",\"id\":\"d9\",\"agent\":\"" LODI "\",\"text\":\"Os testes passaram.\",\"more\":false,\"drop\":true,\"questions\":[" ONE "]}"), pass(600), shot("26y-x");
  tap(at(208, 336), at(38, 90)), pass(300), shot("26y-sure"), CHECK(!t_asked[0]), left_button(), pass(300), shot("26y-back"), CHECK(!t_asked[0]);
  tap(at(208, 336), at(38, 90)), pass(300), right_button(), CHECK(asked("\"op\":\"drop\"") && asked("\"d9\"")), answer("{\"ok\":true}", true), pass(300), shot("26y-gone"), pass(3500), shot("26y-home"), CHECK(!t_asked[0]);
  // It asks while the person waits for it: put aside, it says so, and a touch opens the question again.
  speak("Oi", NULL), CHECK(asked("\"op\":\"say\"")), answer("{\"ok\":true}", true), pass(500);
  event("{\"type\":\"question\",\"id\":\"d8\",\"agent\":\"" LODI "\",\"text\":\"\",\"more\":false,\"drop\":true,\"questions\":[" ONE "]}"), pass(600);
  pk_ui_button(PK_BTN_BACK, now_ms), pass(900), shot("26x-aside"), CHECK(!t_asked[0]), tap(at(120, 233), at(100, 200)), pass(600), shot("26x-again");
  left_button(), CHECK(asked("\"d8\"")), answer("{\"ok\":true}", true), pass(300);
  event("{\"type\":\"ended\",\"agent\":\"" LODI "\",\"status\":\"done\"}"), pass(500);
}

static void last_words(void) {
#define WHEN(in, d, m, week, time) "{\"in\":" #in ",\"d\":" #d ",\"m\":" #m ",\"weekday\":" #week ",\"time\":\"" time "\"}"
#define LAST "{\"asked\":\"Como está o relatório\\nde vendas?\",\"text\":\"O **relatório** está pronto. As vendas subiram 12% e o melhor dia foi sábado, com 340 pedidos. Quer que eu mande para a equipe?\",\"more\":false,\"at\":" WHEN(0, 20, 12, 6, "14:32") "}"
  tap(at(120, 233), at(100, 200)), pass(400), shot("27-loading"), CHECK(asked("\"op\":\"last\"") && asked(LODI));
  answer(LAST, true), pass(400), shot("27-last"), spoken[0] = 0, tap(at(120, 233), at(197, 345)), pass(200);
  CHECK(!strcmp(spoken, "O relatório está pronto. As vendas subiram 12% e o melhor dia foi sábado, com 340 pedidos. Quer que eu mande para a equipe?"));
  pass(300), shot("27-speaking"), tap(at(120, 233), at(197, 345)), pass(200), CHECK(talk.state == PK_TALK_IDLE);
  for (int k = 0; k < 3; k++) drag(at(120, 233), at(150, 290), at(120, 233), at(80, 150));
  shot("27a-last-end"), speak("", NULL), pass(300), CHECK(!t_asked[0]), pass(3500);
  speak("Pode mandar", "27-listening"), CHECK(asked("\"op\":\"say\"") && asked("Pode mandar")), answer("{\"ok\":true}", true), pass(500), shot("27-goes-on");
  event("{\"type\":\"ended\",\"agent\":\"" LODI "\",\"status\":\"done\",\"code\":null}"), pass(500);
  tap(at(120, 233), at(100, 200)), pass(400), answer("{\"asked\":\"\",\"text\":\"\",\"more\":false,\"at\":null}", true), pass(400), shot("27b-last-none");
  speak("Oi", NULL), CHECK(asked("\"op\":\"say\"")), answer("{\"ok\":true}", true);
  event("{\"type\":\"ended\",\"agent\":\"" LODI "\",\"status\":\"done\",\"code\":null}"), pass(500);
  tap(at(120, 233), at(100, 200)), pass(400), answer("{\"asked\":\"E as vendas?\",\"text\":\"\",\"more\":false,\"at\":" WHEN(-3, 17, 12, 3, "09:05") "}", true), pass(400), shot("27c-no-answer");
  speak("Oi", NULL), CHECK(asked("\"op\":\"say\"")), answer("{\"ok\":true}", true);
  event("{\"type\":\"ended\",\"agent\":\"" LODI "\",\"status\":\"done\",\"code\":null}"), pass(500);
  tap(at(120, 233), at(100, 200)), pass(400), answer("sem rede", false), pass(500), shot("27-not-came"), pass(3500), CHECK(!t_asked[0]);
}

// What waits for a yes or a no: an event, a command of a mission, settings, a team; and a vote.
static void decisions(void) {
#define CARD(type, id, rest) "{\"type\":\"" type "\",\"id\":\"" id "\",\"agent\":\"" LODI "\"," rest ",\"decide\":true}"
#define DATE "\"start\":" WHEN(6, 26, 12, 5, "15:00") ",\"end\":" WHEN(6, 26, 12, 5, "16:00")
  played[0] = 0, event(CARD("event", "e1", "\"title\":\"Reunião de vendas\"," DATE ",\"with\":[\"Bia\",\"Rui\"],\"place\":\"\",\"note\":\"\""));
  pass(600), shot("28a-event"), right_button(), CHECK(asked("\"op\":\"card\"") && asked("\"e1\"") && asked("true") && sounds("attention.wav approved.wav "));
  answer("{\"ok\":true}", true), pass(500), shot("28a-marked"), pass(2500);
  event(CARD("event", "e2", "\"title\":\"Reunião de vendas\"," DATE ",\"with\":[\"Bia\",\"Rui\",\"Nina\"],\"place\":\"Google Meet\",\"note\":\"Levar os números de novembro.\""));
  pass(600), shot("28a-event-long");
  for (int k = 0; k < 3; k++) drag(at(120, 233), at(150, 290), at(120, 233), at(80, 150));
  shot("28a-event-long-end"), left_button(), CHECK(asked("\"e2\"") && asked("false")), answer("{\"ok\":true}", true), pass(3000);

  event("{\"type\":\"question\",\"id\":\"d1\",\"agent\":\"" LODI "\",\"text\":\"Pix sai hoje. Cartão leva mais dois dias.\",\"more\":false,\"away\":true,\"mission\":\"Loja nova\",\"questions\":[{\"text\":\"Qual pagamento?\",\"choices\":[\"Pix\",\"Cartão\"]}]}");
  pass(600), shot("28b-mission"), left_button(), CHECK(asked("\"d1\"") && asked("[{\"pick\":0}]")), answer("{\"ok\":true}", true), pass(500), shot("28b-sent"), pass(3500);  // nothing to wait for here
  event(CARD("run", "r1", "\"title\":\"Loja nova\",\"on\":\"Mesa\",\"body\":\"bun run test\\nbun run deploy\""));
  pass(600), shot("28c-mission-run"), right_button(), CHECK(asked("\"r1\"") && asked("true")), answer("{\"ok\":true}", true), pass(3000);

  event(CARD("team", "t1", "\"agents\":[{\"name\":\"Vital\",\"does\":\"atendimento\",\"look\":{\"color\":\"violet\",\"eyes\":\"happy\",\"accessory\":\"crown\"}},{\"name\":\"Nina\",\"does\":\"redes sociais\",\"look\":{\"color\":\"rose\",\"eyes\":\"round\",\"accessory\":\"antenna\"}},{\"name\":\"Rui\",\"does\":\"estoque\",\"look\":{\"color\":\"amber\",\"eyes\":\"wide\",\"accessory\":\"beanie\"}}],\"gets\":[\"#loja\",\"Gmail\"],\"approvals\":\"mandar e-mails\""));
  pass(600), shot("28d-crew"), right_button(), CHECK(!t_asked[0]);
  for (int k = 0; k < 6; k++) drag(at(120, 233), at(150, 300), at(120, 233), at(100, 210));
  shot("28e-crew-read"), right_button(), CHECK(asked("\"t1\"") && asked("true")), answer("{\"ok\":true}", true), pass(80), CHECK(asked("\"op\":\"agents\"")), answer(AGENTS, true), pass(3000);
  event(CARD("settings", "s1", "\"changes\":[{\"who\":\"Nina\",\"field\":\"group\",\"about\":\"\",\"from\":\"Redes sociais\",\"to\":\"Marketing\"}]"));
  pass(600), shot("28f-settings"), left_button(), CHECK(asked("\"s1\"") && asked("false")), answer("{\"ok\":true}", true), pass(3000);
  event(CARD("settings", "s2", "\"changes\":[{\"who\":\"Nina\",\"field\":\"budget\",\"about\":\"\",\"from\":{\"is\":\"standard\"},\"to\":\"US$ 20.00\"},{\"who\":\"Nina\",\"field\":\"reply_mode\",\"about\":\"#vendas\",\"from\":{\"is\":\"answers_mentions\"},\"to\":{\"is\":\"answers_all\"}}]"));
  pass(600), shot("28f-settings-two");
  if (!panel->round) right_button(), CHECK(!t_asked[0]);  // not read to the end yet; the round one shows it all
  for (int k = 0; k < 3; k++) drag(at(120, 233), at(150, 290), at(120, 233), at(80, 150));
  right_button(), CHECK(asked("\"s2\"") && asked("true")), answer("{\"ok\":true}", true), pass(80), CHECK(asked("\"op\":\"agents\"")), answer(AGENTS, true), pass(3000);

#define VOTE(id, voted) "{\"type\":\"question\",\"id\":\"" id "\",\"agent\":\"" LODI "\",\"text\":\"\",\"more\":false,\"questions\":[{\"text\":\"Onde almoçamos?\",\"choices\":[\"No centro\",\"Na praia\",\"Aqui mesmo\"]}],\"vote\":{\"voted\":" voted ",\"until\":" WHEN(0, 20, 12, 6, "11:30") "}}"
  event(VOTE("v1", "3")), pass(600), shot("28-vote");
  pk_ui_touch(true, at(120, 233), at(100, 200), now_ms), pass(600), CHECK(talk.state != PK_TALK_LISTENING), pk_ui_touch(false, 0, 0, now_ms), pass(300);  // votes are not spoken
  left_button(), pass(500), tap(at(120, 233), at(140, 240)), pass(900), CHECK(asked("\"v1\"") && asked("[{\"pick\":1}]")), answer("{\"ok\":true}", true), pass(500), shot("28-voted"), pass(3500);
  event("{\"type\":\"event\",\"id\":\"o1\",\"agent\":\"" LODI "\"}"), pass(600), shot("28-broken"), tap(at(120, 233), at(197, 345)), pass(600);
}

static size_t file(const char *path, char *out, size_t room) {
  FILE *f = fopen(path, "rb");
  if (!f) return perror(path), exit(1), 0;
  size_t n = fread(out, 1, room, f);
  return fclose(f), n;
}

#define REPLY(id, who, text) "{\"type\":\"reply\",\"id\":\"" id "\",\"agent\":\"" who "\",\"text\":\"" text "\",\"more\":false}"
// Every answer is heard: one after the other when two come together, and with the screen off.
static void heard_answers(void) {
  pk_ui_open("home", now_ms), pass(700), CHECK(pk_ui_open("agentes-chat", now_ms)), pass(3500);
  if (t_asked[0]) answer(AGENTS, true), pass(200);
  talk.state = PK_TALK_DONE, pass(3000);
  // Two were asked. The second to answer waits for the first one's voice, with no sound over it.
  spoken[0] = played[0] = 0, event(REPLY("h1", LODI, "Primeira resposta.")), pass(400);
  if (strcmp(spoken, "Primeira resposta.")) pass(4000);
  CHECK(!strcmp(spoken, "Primeira resposta.") && talk.state == PK_TALK_REPLY), played[0] = 0;
  event(REPLY("h2", VITAL, "Segunda resposta.")), pass(1500), shot("32-second-waits");
  CHECK(!strcmp(spoken, "Primeira resposta.") && talk.state == PK_TALK_REPLY), CHECK(sounds(""));
  talk.state = PK_TALK_DONE, pass(6000), CHECK(!strcmp(spoken, "Segunda resposta.")), shot("32-second");
  // The screen went off over the app: the answer lights it, and is said.
  talk.state = PK_TALK_DONE, pass(4000), goes_dark(), spoken[0] = 0;
  CHECK(!strcmp(pk_ui_screen_name(), "lock")), event(REPLY("h3", VITAL, "Cheguei no escuro.")), in_the_dark(300);
  CHECK(!strcmp(pk_ui_screen_name(), "plugin-app") && pk_ui_screen_state() == PK_SCREEN_ON && !strcmp(spoken, "Cheguei no escuro."));
  // Somebody else's too.
  talk.state = PK_TALK_DONE, pass(4000), goes_dark(), spoken[0] = 0, event(REPLY("h4", LODI, "Eu também.")), in_the_dark(6000);
  CHECK(!strcmp(spoken, "Eu também."));
  // Its voice did not come: the sound of an answer says it instead.
  talk.state = PK_TALK_DONE, pass(4000), event(REPLY("h5", LODI, "Sem voz.")), pass(200), played[0] = 0, talk.state = PK_TALK_FAILED, talk.rev++, pass(100);
  CHECK(sounds("reply.wav ")), talk.state = PK_TALK_IDLE, pass(8000);
  // A question in the dark lights it as well, and rings.
  goes_dark(), played[0] = 0;
  event("{\"type\":\"question\",\"id\":\"h6\",\"agent\":\"" LODI "\",\"text\":\"\",\"more\":false,\"questions\":[" ONE "]}"), in_the_dark(500);
  CHECK(!strcmp(pk_ui_screen_name(), "plugin-app") && pk_ui_screen_state() == PK_SCREEN_ON), CHECK(sounds("attention.wav ")), pass(300), shot("32-question-in-the-dark");
  event("{\"type\":\"decided\",\"id\":\"h6\",\"status\":\"closed\"}"), pass(2500);
}

int main(int argc, char **argv) {
  if (argc < 6) return 2;
  dir = argv[1], panel = !strcmp(argv[2], "round") ? &ROUND : &SQUARE, frames = argc > 6;
  for (int i = 0; i < PK_LANGS; i++)
    if (!strcmp(argv[3], pk_language_codes[i])) saved_lang = i;
  static char en[16384], pt[16384];
  size_t en_n = file(argv[4], en, sizeof en), pt_n = file(argv[5], pt, sizeof pt);
  static const char *const SOUNDS[] = {"send", "reply", "done", "attention", "approved", "error", "stop", "discard", "record"};
  static char wav[9][40000], name[9][20];
  t_part_t parts[18] = {{PK_PART_CODE, "", "agentes", 7}, {PK_PART_TEXT, "en", en, en_n}, {PK_PART_TEXT, "pt-BR", pt, pt_n},
                            {PK_PART_PERMISSION, "messages:send", "", 0}, {PK_PART_PERMISSION, "messages:receive", "", 0},
                            {PK_PART_PERMISSION, "talk:answer", "", 0}, {PK_PART_PERMISSION, "voice:play", "", 0},
                            {PK_PART_PERMISSION, "notices:show", "", 0}, {PK_PART_PERMISSION, "background:run", "", 0}};
  for (int i = 0; i < 9; i++) {
    char path[80];
    snprintf(path, sizeof path, "plugins/agentes-chat/assets/%s.wav", SOUNDS[i]), snprintf(name[i], sizeof name[i], "%s.wav", SOUNDS[i]);
    size_t n = file(path, wav[i], sizeof wav[i]);
    parts[9 + i] = (t_part_t){PK_PART_ASSET, name[i], wav[i], n};
  }
  t_code = CODE;
  memset(area, 0xFF, sizeof area);
  pk_package_t *h = t_put(0, "agentes-chat", "agentes.chat", parts, 18);
  h->ram_kb = 1536, t_sign(h);
  pk_fb_init(&fb, pixels, panel->w, panel->h);
  pk_ui_init(&HOST, panel, 70, volume_on ? 60 : 0, true), pass(100);
  CHECK(!strcmp(pk_ui_screen_name(), "plugin-ask"));
  right_button(), pass(400);
  frame_n = 0;
  pk_plugin_info_t info;
  CHECK(pk_plugins_get(0, &info) && info.state == PK_PLUGIN_ON);
  CHECK(pk_ui_open("plugin:agentes-chat", now_ms) || pk_ui_open("agentes-chat", now_ms));
  pass(60), CHECK(!strcmp(pk_ui_screen_name(), "plugin-app"));
  pass(100), shot("0-looking");
  CHECK(asked("\"op\":\"agents\""));
  answer("sem rede", false), pass(60), shot("0-no-link");
  tap(at(120, 233), at(120, 233)), pass(100), CHECK(asked("\"op\":\"agents\""));
  answer(AGENTS, true), pass(500), shot("25a-arriving"), pass(900), shot("25-agent"), CHECK(strstr(played, "done.wav"));

  stays_while_swiping();
  never_black(10), never_black(3), never_black(30);
  drag(at(200, 400), at(100, 200), at(40, 66), at(100, 200)), pass(400), shot("25-agent-2");
  drag(at(40, 66), at(100, 200), at(200, 400), at(100, 200)), pass(1000);

  played[0] = 0, talk_to("Como foram as vendas? \"Tudo\"");
  CHECK(sounds("record.wav send.wav "));
  CHECK(asked("\"op\":\"say\"") && asked(LODI) && asked("Tudo\\\""));
  answer("{\"ok\":true,\"message\":\"m1\"}", true);
  event("{\"type\":\"progress\",\"id\":\"m1\",\"agent\":\"" LODI "\",\"text\":\"Lendo #vendas\"}");
  pass(500), shot("25c-thinking"), pass(1500), CHECK(pk_plugins_busy(0));  // the screen stays lit until it answers
  event("{\"type\":\"reply\",\"id\":\"m2\",\"agent\":\"" LODI "\",\"text\":\"O **relatório** está pronto. As vendas subiram 12% e o melhor dia foi sábado.\",\"more\":false}");
  CHECK(!strcmp(spoken, "O relatório está pronto. As vendas subiram 12% e o melhor dia foi sábado."));
  for (int k = 1; k <= 100; k++) {
    talk.said = k, talk.loud = 20 + k * 31 % 70, pass(50);
    if (k == 45) shot("25d-reply");
  }
  talk.state = PK_TALK_DONE, pass(2500), shot("home-again"), CHECK(!pk_plugins_busy(0) && sounds("") && !t_asked[0]);  // no sound over the voice, and nothing asked after it

  // It thinks for long: the person waits, or stops it; and the platform says when it went on elsewhere.
  talk_to("Demora"), answer("{\"ok\":true}", true), pass(300), tap(at(120, 233), at(100, 200)), pass(400), shot("25e-stop"), CHECK(!t_asked[0]);
  left_button(), pass(400), shot("25e-waits"), CHECK(!t_asked[0]), played[0] = 0;
  tap(at(120, 233), at(100, 200)), pass(400), tap(at(180, 306), at(197, 340)), CHECK(asked("\"op\":\"stop\"") && asked(LODI) && sounds("stop.wav "));
  answer("{\"ok\":true}", true), pass(500), shot("25e-stopped");
  event("{\"type\":\"ended\",\"agent\":\"" LODI "\",\"status\":\"canceled\",\"code\":null}"), pass(100);
  talk_to("Oi"), answer("{\"ok\":true}", true), pass(300);
  event("{\"type\":\"ended\",\"agent\":\"" LODI "\",\"status\":\"moved\",\"code\":null}"), pass(500), shot("25e-moved"), pass(3500);
  tap(at(120, 233), at(190, 350)), pass(400), shot("25e-free"), CHECK(!t_asked[0]);  // the list of agents, as from home
  tap(at(120, 233), at(70, 150)), pass(900);

  // Its look changes in the app: it comes together again in the new one, and is told only once.
  event("{\"type\":\"agents\"}"), CHECK(asked("\"op\":\"agents\""));
  static char other[2000];
  snprintf(other, sizeof other, "%s", AGENTS);
  char *look = strstr(other, "\"teal\"");
  memmove(look + 38, look + 6, strlen(look + 6) + 1), memcpy(look, "\"#ff8800\",\"ends\":[\"#ffc080\",\"#c25f00\"]", 38);
  answer(other, true), pass(400), shot("25p-new-look-comes"), pass(1200), shot("25p-new-look");
  event("{\"type\":\"agents\"}"), answer(AGENTS, true), pass(1500), played[0] = 0;
  // The list that did not come is asked for again by itself, later each time.
  event("{\"type\":\"agents\"}"), answer("sem rede", false), pass(4000), CHECK(!t_asked[0]), pass(1500), CHECK(asked("\"op\":\"agents\""));
  answer("sem rede", false), pass(9000), CHECK(!t_asked[0]), pass(1500), CHECK(asked("\"op\":\"agents\"")), answer(AGENTS, true), pass(12000), CHECK(!t_asked[0]);
  played[0] = 0;

  // A question that fits, refused; a script, only after it was read; a proposal, accepted.
  event("{\"type\":\"approval\",\"id\":\"a1\",\"agent\":\"" LODI "\",\"title\":\"Enviar o relatório?\",\"detail\":\"Vai para a equipe de vendas, hoje, às 9h.\",\"body\":\"\",\"decide\":true}");
  pass(600), shot("25h-approval"), left_button(), CHECK(sounds("attention.wav discard.wav "));
  CHECK(asked("\"op\":\"decide\"") && asked("a1") && asked("false")), answer("{\"ok\":true}", true), pass(2500);
  CHECK(!t_asked[0]);
  event("{\"type\":\"approval\",\"id\":\"a2\",\"agent\":\"" LODI "\",\"title\":\"Quer rodar na Mesa\",\"detail\":\"\",\"body\":\"set -euo pipefail\\ncd ~/projeto/loja\\ngit fetch origin main\\ngit checkout release\\nbun install\\nbun run build\\nbun run deploy\\necho 'Publicado'\\nrm -f /tmp/loja.tgz\",\"decide\":true}");
  // What the same agent says meanwhile does not cover the card: it comes once the card is over.
  static uint16_t card[466 * 466];
  pass(600), pk_ui_draw(&fb, now_ms), memcpy(card, pixels, sizeof card), spoken[0] = 0;
  event("{\"type\":\"reply\",\"id\":\"m8\",\"agent\":\"" LODI "\",\"text\":\"Está com você.\",\"more\":false}"), pass(300), pk_ui_draw(&fb, now_ms);
  int covered = 0;
  for (int i = fb.w * fb.h / 2; i < fb.w * fb.h; i++) covered += card[i] != pixels[i];
  CHECK(!covered), CHECK(!spoken[0]);
  pass(600), shot("25i-script"), right_button(), CHECK(!t_asked[0]);
  for (int k = 0; k < 4; k++) drag(at(120, 233), at(150, 290), at(120, 233), at(75, 150));
  shot("25j-script-read"), played[0] = 0, right_button(), CHECK(sounds("approved.wav ") && asked("a2") && asked("true"));
  answer("{\"ok\":true}", true), pass(700), shot("mood-deal"), pass(2500);
  CHECK(!strcmp(spoken, "Está com você.")), talk.state = PK_TALK_DONE, pass(12000);
  event("{\"type\":\"proposal\",\"id\":\"p1\",\"agent\":\"" LODI "\",\"name\":\"Vital\",\"handle\":\"vital\",\"role\":\"Responde as dúvidas dos clientes e avisa quando alguém reclama.\",\"look\":{\"color\":\"violet\",\"eyes\":\"happy\",\"accessory\":\"crown\"},\"why\":\"\",\"instructions\":\"\",\"gets\":[{\"kind\":\"channel\",\"name\":\"canal #vendas\"},{\"kind\":\"app\",\"name\":\"Gmail\",\"level\":\"read\"}],\"decide\":true}");
  pass(600), shot("25k-proposal"), right_button(), CHECK(!t_asked[0]);
  for (int k = 0; k < 3; k++) drag(at(120, 233), at(150, 300), at(120, 233), at(95, 210));
  shot("25l-proposal-read"), right_button(), CHECK(asked("\"op\":\"create\"") && asked("p1"));
  pass(220), shot("25g-sticker-celebrate"), answer("{\"ok\":true,\"agent\":\"" VITAL "\"}", true), pass(80), CHECK(asked("\"op\":\"agents\"")), answer(AGENTS, true), pass(2500);
  event("{\"type\":\"approval\",\"id\":\"a3\",\"agent\":\"" LODI "\",\"title\":\"Guardar uma chave?\",\"detail\":\"\",\"body\":\"\",\"decide\":false}");
  pass(600), shot("25m-in-app"), tap(at(120, 233), at(197, 345)), pass(500), CHECK(!t_asked[0]);

  talk_to("Oi"), answer("{\"ok\":true,\"message\":\"m3\"}", true);
  event("{\"type\":\"ended\",\"agent\":\"" LODI "\",\"status\":\"waiting\",\"code\":\"run.computer_failed\"}");
  pass(1000), shot("25n-asleep"), pass(2000), tap(at(120, 233), at(120, 233)), pass(400);
  event("{\"type\":\"progress\",\"id\":\"m4\",\"agent\":\"" VITAL "\",\"text\":\"Vendo\"}");
  event("{\"type\":\"reply\",\"id\":\"m5\",\"agent\":\"3\",\"text\":\"Achei!\",\"more\":false}");
  pass(5000), shot("nina-answers"), CHECK(!strcmp(spoken, "Achei!"));  // nobody is at the screen: it goes to who answered
  talk.state = PK_TALK_DONE, pass(6000), tap(at(120, 233), at(190, 350)), pass(600), shot("25o-agents"), pass(1500);
  tap(at(120, 233), at(203, 325)), pass(900);

  talk.state = PK_TALK_DONE, pass(12000), questions(), somebody_else(), left_alone(), decisions();

  last_words();

  // Every reason it may have not to answer fits.
  static const char *const WHY[][2] = {{"waiting", "run.plan_limit"}, {"waiting", "run.provider_unavailable"}, {"failed", "run.failed"}};
  talk.state = PK_TALK_DONE, pass(12000);
  for (int i = 0; i < 3; i++) {
    char json[200], name[24];
    talk_to("Oi"), answer("{\"ok\":true}", true);
    snprintf(json, sizeof json, "{\"type\":\"ended\",\"agent\":\"" LODI "\",\"status\":\"%s\",\"code\":\"%s\"}", WHY[i][0], WHY[i][1]);
    event(json), pass(700), snprintf(name, sizeof name, "asleep-%d", i), shot(name), tap(at(120, 233), at(120, 233)), pass(300);
  }
  talk_to(""), pass(500), shot("not-heard"), tap(at(120, 233), at(120, 233)), pass(300);
  talk_to("Oi"), answer("O agentes.chat não respondeu.", false), pass(500), shot("not-sent"), tap(at(120, 233), at(120, 233)), pass(300);
  // Broken data from the platform does nothing.
  static const char *const ODD[] = {"", "{", "[]", "{\"type\":\"reply\"}", "{\"type\":\"approval\"}", "{\"type\":\"reply\",\"agent\":\"3\",\"text\":{}}", "{\"type\":7,\"agent\":[[[",
                                    "{\"type\":\"question\",\"id\":\"x\",\"agent\":\"3\"}", "{\"type\":\"question\",\"id\":\"x\",\"agent\":\"3\",\"questions\":[7]}"};
  for (size_t i = 0; i < sizeof ODD / sizeof *ODD; i++) pk_plugins_message(0, ODD[i], strlen(ODD[i])), pass(60);
  CHECK(!strcmp(pk_ui_screen_name(), "plugin-app") && pk_plugins_get(0, &info) && info.state == PK_PLUGIN_ON);
  // Closed, an answer opens it by itself, on who answered.
  if (t_asked[0]) answer(AGENTS, true);
  pk_ui_open("home", now_ms), pass(500), spoken[0] = 0;
  event("{\"type\":\"reply\",\"id\":\"m9\",\"agent\":\"" VITAL "\",\"text\":\"Cheguei\",\"more\":false}"), pass(800);
  CHECK(!strcmp(pk_ui_screen_name(), "plugin-app") && !strcmp(spoken, "Cheguei")), shot("opened-by-answer");
  // The person is using something else: it only tells them. What it asks is decided in the notice, and an answer opens here.
  pk_ui_open("timer", now_ms), pass(3000), nothing_asked(), spoken[0] = 0;
  event("{\"type\":\"reply\",\"id\":\"m10\",\"agent\":\"" VITAL "\",\"text\":\"As vendas subiram 12%.\",\"more\":false}"), pass(200);
  event("{\"type\":\"approval\",\"id\":\"z1\",\"agent\":\"" LODI "\",\"title\":\"Enviar o relatório?\",\"detail\":\"Vai para 12 clientes.\",\"body\":\"\",\"decide\":true}"), pass(200);
  CHECK(!strcmp(pk_ui_screen_name(), "timer") && !spoken[0]), shot("31-band");
  pk_ui_open("home", now_ms), pass(700), CHECK(!strcmp(pk_ui_screen_name(), "message")), shot("31-approve");
  right_button(), CHECK(asked("\"z1\"") && asked("true")), answer("{\"ok\":true}", true), pass(700);
  CHECK(!strcmp(pk_ui_screen_name(), "message")), shot("31-answer"), right_button(), pass(800);
  CHECK(!strcmp(pk_ui_screen_name(), "plugin-app") && strstr(spoken, "As vendas")), shot("31-opened");
  // A question opens its card. One that was answered elsewhere leaves the queue.
  pk_ui_open("timer", now_ms), pass(3000), nothing_asked();
  event("{\"type\":\"approval\",\"id\":\"z2\",\"agent\":\"" LODI "\",\"title\":\"Apagar a cópia?\",\"detail\":\"\",\"body\":\"\",\"decide\":true}");
  event("{\"type\":\"question\",\"id\":\"z3\",\"agent\":\"" LODI "\",\"text\":\"\",\"more\":false,\"questions\":[" ONE "]}");
  event("{\"type\":\"decided\",\"id\":\"z2\",\"status\":\"closed\"}");
  pk_ui_open("home", now_ms), pass(700), shot("31-question"), right_button(), pass(800), nothing_asked(), shot("31-question-opened");
  left_button(), CHECK(asked("\"z3\"") && asked("[{\"pick\":0}]")), answer("{\"ok\":true}", true), pass(400);
  pk_ui_open("home", now_ms), pass(700), CHECK(!strcmp(pk_ui_screen_name(), "home"));
  // It comes as the person leaves the app, before it could show there.
  CHECK(pk_ui_open("agentes-chat", now_ms)), pass(1500), nothing_asked();
  static const char LATE[] = "{\"type\":\"approval\",\"id\":\"z4\",\"agent\":\"" LODI "\",\"title\":\"Pagar a conta?\",\"detail\":\"\",\"body\":\"\",\"decide\":true}";
  CHECK(pk_plugins_message(0, LATE, strlen(LATE))), pk_plugins_tick(), pk_ui_open("home", now_ms), pass(700), CHECK(!strcmp(pk_ui_screen_name(), "message")), shot("31-late");
  left_button(), CHECK(asked("\"z4\"") && asked("false")), answer("{\"ok\":true}", true), pass(400);
  heard_answers();
  return bad ? 1 : 0;
}
