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

int pockon_plugin(int argc, char **argv);
static const t_code_t CODE[] = {{"t3code", pockon_plugin}, {0}};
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
static uint16_t before[466 * 466];
static int rows0 = 466, rows1, some_rows, wholes;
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

static int at(int square, int round) { return panel->round ? round : square; }
static void tap(int x, int y) { pk_ui_touch(true, x, y, now_ms), pass(50), pk_ui_touch(false, 0, 0, now_ms), pass(10); }
static void drag(int x0, int y0, int x1, int y1) {
  for (int k = 0; k <= 10; k++) pk_ui_touch(true, x0 + (x1 - x0) * k / 10, y0 + (y1 - y0) * k / 10, now_ms), pass(10);
  pk_ui_touch(false, 0, 0, now_ms), pass(400);
}
static void left_button(void) { tap(at(60, 160), at(197, 345)); }
static void right_button(void) { tap(at(180, 306), at(197, 345)); }

static void event(const char *json) {
  CHECK(pk_plugins_message(0, json, strlen(json)));
  pass(20);
}
static bool asked(const char *what) { return strstr(t_asked, what) != NULL; }
static void answer(const char *json, bool ok) {
  t_answer = (pk_answer_t){.id = "t3code", .ok = ok, .data = json, .len = strlen(json)};
  pass(20);
}

#define W1 "1111111111111111"
#define W2 "2222222222222222"
#define W3 "3333333333333333"
#define ROW(id, title, place, who, state, secs) "{\"id\":\"" id "\",\"title\":\"" title "\",\"place\":\"" place "\",\"who\":\"" who "\",\"state\":\"" state "\",\"for\":" secs "}"
#define HOME "{\"works\":[" ROW(W1, "Login com Google", "loja-web", "Claude", "waits", "60") "," ROW(W3, "Tela de preços", "loja-web", "Codex", "plan", "300") "," ROW(W2, "Corrigir os testes", "loja-web", "Claude", "works", "240") "," \
  ROW("4", "Migrar o banco de dados para a versão nova sem parar a loja", "api", "OpenCode", "failed", "4000") "," ROW("5", "Ajustar o tema", "loja-web", "Claude", "done", "9000") "," ROW("6", "Limpar o código", "api", "Claude", "stopped", "9000") "]}"
#define EMPTY "{\"works\":[]}"
#define RUN(id, more, body) "{\"type\":\"approval\",\"id\":\"" id "\",\"work\":\"" W1 "\",\"title\":\"Login com Google\",\"who\":\"Claude\",\"does\":\"run\",\"body\":\"" body "\"" more "}"
#define ALWAYS ",\"always\":true"
#define ASK(id, asks) "{\"type\":\"question\",\"id\":\"" id "\",\"work\":\"" W3 "\",\"title\":\"Tela de preços\",\"who\":\"Codex\",\"questions\":[" asks "]}"
#define COIN "{\"text\":\"Qual moeda primeiro?\",\"choices\":[{\"text\":\"Real\",\"note\":\"Só o Brasil no começo\"},{\"text\":\"Dólar\",\"note\":\"Já abre para fora\"}],\"free\":true}"
#define LONG_BODY "set -euo pipefail\\ncd ~/projeto/loja\\ngit fetch origin main\\ngit checkout release\\nbun install\\nbun run build\\nbun run deploy\\necho 'Publicado'\\nrm -f /tmp/loja.tgz"
#define WORK(state, more) "{\"id\":\"" W2 "\",\"title\":\"Corrigir os testes\",\"place\":\"loja-web\",\"who\":\"Claude\",\"state\":\"" state "\",\"for\":240" more "}"
#define FOUND ",\"text\":\"Achei a **causa**: o teste usa a data de hoje.\",\"now\":\"npm test\""
#define PLAN_TEXT "1. Criar a tabela\\n2. Ligar ao Stripe\\n3. Testar a compra"

static size_t file(const char *path, char *out, size_t room) {
  FILE *f = fopen(path, "rb");
  if (!f) return perror(path), exit(1), 0;
  size_t n = fread(out, 1, room, f);
  return fclose(f), n;
}
static void row(int i) { tap(at(120, 233), at(86, 148) + i * at(67, 70)); }  // of the threads
static void item(int i) { tap(at(120, 233), at(102, 152) + i * at(67, 70)); }  // of a list under a big title
static void swipe(int way) { way > 0 ? drag(at(200, 400), at(130, 220), at(40, 66), at(130, 220)) : drag(at(40, 66), at(130, 220), at(200, 400), at(130, 220)); }
static void down(int times) { while (times--) drag(at(120, 233), at(150, 290), at(120, 233), at(70, 140)); }
static void look_again(const char *json) {
  for (int k = 0; k < 40 && !asked("\"op\":\"home\""); k++) pass(500);
  CHECK(asked("\"op\":\"home\"")), answer(json, true);
}
static void settle_home(void) {
  pass(300);
  for (int k = 0; k < 4 && asked("\"op\":\"home\""); k++) answer(HOME, true), pass(200);
}
// The person holds the screen and speaks; "" is nothing heard. The picture of it is `name`, when given.
static int hold_at;  // where there is no button
static void speak(const char *words, const char *name) {
  pk_ui_touch(true, at(120, 233), hold_at ? hold_at : at(100, 200), now_ms), pass(300);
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
static void ended(void) { talk.state = PK_TALK_DONE, pass(2500); }

int main(int argc, char **argv) {
  if (argc < 6) return 2;
  dir = argv[1], panel = !strcmp(argv[2], "round") ? &ROUND : &SQUARE, frames = argc > 6;
  for (int i = 0; i < PK_LANGS; i++)
    if (!strcmp(argv[3], pk_language_codes[i])) saved_lang = i;
  static char en[16384], pt[16384];
  size_t en_n = file(argv[4], en, sizeof en), pt_n = file(argv[5], pt, sizeof pt);
  t_part_t parts[40] = {{PK_PART_CODE, "", "t3code", 6}, {PK_PART_TEXT, "en", en, en_n}, {PK_PART_TEXT, "pt-BR", pt, pt_n},
                        {PK_PART_PERMISSION, "messages:send", "", 0}, {PK_PART_PERMISSION, "messages:receive", "", 0},
                        {PK_PART_PERMISSION, "talk:answer", "", 0}, {PK_PART_PERMISSION, "voice:play", "", 0},
                        {PK_PART_PERMISSION, "notices:show", "", 0}, {PK_PART_PERMISSION, "background:run", "", 0}};
  static char names[31][32];
  int nparts = 9;
  DIR *assets = opendir("plugins/t3code/assets");
  for (struct dirent *e; (e = readdir(assets)) && nparts < 40;) {
    if (e->d_name[0] == '.') continue;
    char path[300], *data = malloc(2 << 20);
    snprintf(path, sizeof path, "plugins/t3code/assets/%s", e->d_name), snprintf(names[nparts - 9], 32, "%.31s", e->d_name);
    size_t n = file(path, data, 2 << 20);
    parts[nparts] = (t_part_t){PK_PART_ASSET, names[nparts - 9], data, n}, nparts++;
  }
  closedir(assets);
  t_code = CODE, memset(area, 0xFF, sizeof area);
  pk_package_t *h = t_put(0, "t3code", "T3 Code", parts, nparts);
  h->ram_kb = 2048, t_sign(h);
  pk_fb_init(&fb, pixels, panel->w, panel->h);
  pk_ui_init(&HOST, panel, 70, volume_on ? 60 : 0, true), pass(100);
  CHECK(!strcmp(pk_ui_screen_name(), "plugin-ask")), right_button(), pass(400);
  frame_n = 0;
  pk_plugin_info_t info;
  CHECK(pk_plugins_get(0, &info) && info.state == PK_PLUGIN_ON);
  CHECK(pk_ui_open("plugin:t3code", now_ms) || pk_ui_open("t3code", now_ms)), pass(300), shot("00-looking"), CHECK(asked("\"op\":\"home\""));
  answer("{\"away\":true}", true), pass(400), shot("13-away"), tap(at(120, 233), at(150, 250)), pass(100), CHECK(asked("\"op\":\"home\""));
  answer("O T3 Code não está conectado. Conecte no painel.", false), pass(400), shot("13-why");
  pass(12000), CHECK(asked("\"op\":\"home\"")), answer(EMPTY, true), pass(300), shot("01-empty"), CHECK(!pk_plugins_busy(0));  // it tried again by itself
  look_again(HOME), pass(300), shot("01-threads");
  down(2), shot("01-threads-end"), drag(at(120, 233), at(90, 150), at(120, 233), at(225, 420)), drag(at(120, 233), at(90, 150), at(120, 233), at(225, 420)), settle_home();
  swipe(1), pass(700), settle_home(), shot("01-other-project"), swipe(-1), pass(700), settle_home();

  // What waits: what it asks, as it stands now; it is approved.
  played[0] = 0, row(0), pass(400), CHECK(asked("\"op\":\"card\"") && asked(W1)), shot("02-comes");
  answer(RUN("a1", "", "npm install google-auth-library"), true), pass(300), shot("02-approve");
  right_button(), CHECK(asked("\"op\":\"decide\"") && asked("\"a1\"") && asked(W1) && asked("\"yes\":true") && !asked("always") && sounds("send.wav "));
  answer("{\"ok\":true}", true), pass(800), settle_home(), shot("02-after");
  // A touch on it brings the other ways to answer.
  row(0), pass(300), answer(RUN("a4", ALWAYS, "npm install google-auth-library"), true), pass(300), shot("02-approve-always"), tap(at(120, 233), at(98, 180)), pass(400), shot("03-choices");
  tap(at(120, 233), at(142, 235)), CHECK(asked("\"a4\"") && asked("\"yes\":true,\"always\":true")), answer("{\"ok\":true}", true), pass(1200), settle_home(), CHECK(!strcmp(pk_ui_screen_name(), "plugin-app"));
  row(0), pass(300), answer(RUN("a5", ALWAYS, "npm install"), true), pass(300), tap(at(120, 233), at(98, 180)), pass(400), tap(at(120, 233), at(206, 310)), CHECK(asked("\"a5\"") && asked("\"yes\":false")), answer("{\"ok\":true}", true), pass(1200), settle_home();
  // Of a file whose content T3 Code does not tell, the screen says so.
  row(0), pass(300), answer("{\"type\":\"approval\",\"id\":\"f1\",\"work\":\"" W1 "\",\"title\":\"Login com Google\",\"who\":\"Claude\",\"does\":\"edit\",\"body\":\"src/login.ts\",\"bare\":true,\"always\":true}", true), pass(300), shot("02-bare");
  right_button(), CHECK(asked("\"f1\"") && asked("\"yes\":true")), answer("{\"ok\":true}", true), pass(800), settle_home();
  row(0), pass(300), answer("{\"type\":\"approval\",\"id\":\"f2\",\"work\":\"" W1 "\",\"title\":\"Login com Google\",\"who\":\"Claude\",\"does\":\"edit\",\"body\":\"src/paginas/loja/checkout/pagamento/formulario-de-cartao.tsx\",\"bare\":true}", true), pass(300), shot("02-bare-long"), left_button(), answer("{\"ok\":true}", true), pass(800), settle_home();
  // A long one can't be approved before it was read to its end.
  row(0), pass(300), answer(RUN("a2", "", LONG_BODY), true), pass(300), shot("02-long"), right_button(), pass(500), CHECK(!t_asked[0]), shot("02-read");
  right_button(), pass(100), CHECK(!t_asked[0]), down(4);
  shot("02-read-end"), right_button(), CHECK(asked("\"a2\"") && asked("\"yes\":true")), answer("{\"ok\":true}", true), pass(1200), settle_home(), CHECK(!strcmp(pk_ui_screen_name(), "plugin-app"));
  row(0), pass(300), answer(RUN("a6", ALWAYS, LONG_BODY), true), pass(300), right_button(), pass(500), down(4), shot("02-read-end-always");
  right_button(), pass(400), CHECK(!t_asked[0]), shot("03-choices-long"), tap(at(120, 233), at(78, 160));
  CHECK(asked("\"a6\"") && asked("\"yes\":true")), answer("{\"ok\":true}", true), pass(1600), settle_home(), shot("02-after-long");
  row(0), pass(300), answer(RUN("a3", ",\"why\":\"Ele precisa apagar a pasta para refazer\"", "rm -rf build"), true), pass(300), shot("02-why"), left_button(), CHECK(asked("\"yes\":false")), answer("{\"gone\":true}", true), pass(800), shot("02-gone"), settle_home();
  row(0), pass(300), answer("{\"gone\":true}", true), pass(700), settle_home();

  // Questions: an option, the voice, several, and one after the other.
  row(0), pass(300), answer(ASK("q1", COIN), true), pass(300), shot("04-question"), tap(at(120, 233), at(84, 146)), pass(80), shot("04-picked"), pass(400);
  CHECK(asked("\"op\":\"answer\"") && asked("\"q1\"") && asked("[{\"picks\":[0]}]")), answer("{\"ok\":true}", true), pass(800), settle_home();
  row(0), pass(300), answer(ASK("q2", COIN), true), pass(300);
  pk_ui_touch(true, at(120, 233), at(215, 340), now_ms), pass(300), CHECK(talk.state == PK_TALK_LISTENING), pass(600), shot("04-speaking"), pk_ui_touch(false, 0, 0, now_ms), pass(300);
  snprintf(talk.heard, sizeof talk.heard, "O \"euro\""), talk.state = PK_TALK_DONE, pass(100), CHECK(asked("\"text\":\"O \\\"euro\\\"\"")), answer("{\"ok\":true}", true), pass(800), settle_home();
  row(0), pass(300), answer(ASK("q3", "{\"text\":\"Quais navegadores?\",\"choices\":[{\"text\":\"Chrome\"},{\"text\":\"Safari\"}],\"many\":true}," COIN), true), pass(300), shot("05-several"), right_button(), pass(100), CHECK(!t_asked[0]);
  tap(at(120, 233), at(78, 150)), pass(100), shot("05-several-one"), CHECK(!t_asked[0]), right_button(), pass(300), shot("04-second"), CHECK(!t_asked[0]);
  tap(at(120, 233), at(150, 215)), pass(500), CHECK(asked("[{\"picks\":[0]},{\"picks\":[1]}]")), answer("{\"ok\":true}", true), pass(800), settle_home();
  row(0), pass(300), answer(ASK("q4", "{\"text\":\"Quais testes eu rodo antes de publicar a página de preços nova?\",\"choices\":[{\"text\":\"Os rápidos\"},{\"text\":\"Os do navegador, que levam mais tempo e pedem o servidor ligado\",\"note\":\"Dez minutos\"},{\"text\":\"Todos\"}],\"many\":true,\"least\":2,\"free\":true},{\"text\":\"Que nome?\",\"choices\":[],\"free\":true}"), true);
  pass(300), shot("05-long"), down(3), shot("05-long-end");
  hold_at = at(12, 30), speak("Só os meus", NULL), hold_at = 0, pass(200), shot("04-open"), CHECK(!t_asked[0]), speak("Preços", NULL), pass(100), CHECK(asked("[{\"picks\":[],\"text\":\"Só os meus\"},{\"picks\":[],\"text\":\"Preços\"}]"));
  answer("{\"ok\":true}", true), pass(800), settle_home();
  row(0), pass(300), answer("{\"type\":\"elsewhere\",\"id\":\"e\",\"work\":\"" W1 "\",\"title\":\"Login com Google\",\"who\":\"Claude\",\"text\":\"Entrar no servidor de testes\"}", true), pass(300), shot("02-elsewhere"), right_button(), pass(800), CHECK(!strstr(t_asked, "decide")), settle_home();

  // A plan: read, changed by voice, or done.
#define PLAN(more) "{\"id\":\"" W3 "\",\"title\":\"Tela de preços\",\"who\":\"Codex\",\"state\":\"plan\",\"for\":60,\"text\":\"" PLAN_TEXT more "\"}"
  row(1), pass(300), CHECK(asked("\"op\":\"work\"") && asked(W3)), answer(PLAN(""), true), pass(300), shot("06-plan"), left_button(), pass(500), shot("06-change"), speak("Sem o Stripe", NULL), CHECK(asked("\"op\":\"say\"") && asked(W3));
  answer("{\"work\":\"" W3 "\"}", true), pass(700), shot("06-changing"), pk_ui_open("home", now_ms), pass(500), CHECK(pk_ui_open("plugin:t3code", now_ms) || pk_ui_open("t3code", now_ms)), pass(300), settle_home();
  row(1), pass(300), answer(PLAN("\\n4. Mostrar o preço por mês e por ano, com o desconto\\n5. Escrever os testes\\n6. Atualizar a página de ajuda"), true), pass(300), shot("06-plan-long"), tap(at(120, 233), at(98, 180)), pass(500), shot("06-plan-all"), right_button(), CHECK(asked("\"op\":\"build\"") && asked(W3));
  answer("{\"ok\":true}", true), pass(700), shot("06-building"), pk_ui_open("home", now_ms), pass(500), CHECK(pk_ui_open("plugin:t3code", now_ms) || pk_ui_open("t3code", now_ms)), pass(300), settle_home();

  // A thread under way: its words, what it does now, stopping it, speaking to it.
  row(2), pass(300);
  CHECK(asked("\"op\":\"work\"") && asked(W2)), shot("07-comes"), answer(WORK("works", FOUND), true), pass(300), shot("07-work"), CHECK(pk_plugins_busy(0));
  event("{\"type\":\"progress\",\"work\":\"" W2 "\",\"title\":\"Corrigir os testes\",\"who\":\"Claude\",\"does\":\"edit\",\"text\":\"src/data.test.ts\"}"), pass(100), shot("07-edits");
  left_button(), CHECK(asked("\"op\":\"stop\"") && asked(W2)), answer("{\"ok\":true}", true), pass(300), shot("07-stopped");
  right_button(), pass(500), shot("11-speak-to"), played[0] = 0, speak("Rode os testes de novo", "11-listen"), CHECK(sounds("record.wav send.wav ") && asked("\"op\":\"say\"") && asked(W2)), pass(300), shot("11-sending");
  answer("{\"work\":\"" W2 "\"}", true), pass(600), shot("07-goes-on");
  if (asked("\"op\":\"work\"")) answer(WORK("works", FOUND), true);
#define ENDS(type, id, title, mine, more) "{\"type\":\"" type "\",\"work\":\"" id "\",\"title\":\"" title "\",\"who\":\"Claude\",\"mine\":" mine ",\"took\":720" more "}"
#define PASSED ",\"text\":\"Os 48 testes passam.\\nFalta você revisar.\",\"files\":3,\"plus\":48,\"minus\":12"
  event(ENDS("done", W2, "Corrigir os testes", "true", PASSED));
  CHECK(strstr(spoken, "Os 48 testes passam")), pass(300), shot("08-done"), ended();
  event(ENDS("failed", W2, "Corrigir os testes", "true", ",\"limit\":true,\"back\":19140,\"text\":\"You have hit your limit\"")), pass(300), shot("12-failed"), CHECK(!strstr(spoken, "limit"));
  right_button(), CHECK(asked("\"op\":\"retry\"") && asked(W2)), answer("{\"ok\":true}", true), pass(300), shot("12-goes-on");
  if (asked("\"op\":\"work\"")) answer(WORK("works", FOUND), true);
  event(ENDS("failed", W2, "Corrigir os testes", "true", "")), pass(300), shot("12-no-reason"), left_button(), pass(500), settle_home();

  // A new thread.
  down(4), tap(at(120, 233), at(200, 330)), pass(400), CHECK(asked("\"op\":\"places\"")), answer("{\"places\":[{\"id\":\"p1\",\"title\":\"loja-web\",\"who\":\"Claude\"},{\"id\":\"p2\",\"title\":\"app-mobile\",\"who\":\"Codex\"}]}", true), pass(300), shot("10-new");
  item(0), pass(400), shot("10-new-speak"), speak("Arrume o preço", NULL), CHECK(asked("\"op\":\"new\"") && asked("\"p1\"") && asked("Arrume o preço")), pass(200), shot("10-creating");
  answer("{\"work\":\"9\",\"title\":\"Arrume o preço\"}", true), pass(1500), shot("10-created"), settle_home(), CHECK(!strcmp(pk_ui_screen_name(), "plugin-app"));

  // Closed: what was asked here comes up by itself; what the person did not ask here is only told, and never spoken.
  pk_ui_open("home", now_ms), pass(700), spoken[0] = 0;
  event(ENDS("done", W2, "Corrigir os testes", "true", ",\"text\":\"Passaram.\"")), pass(700);
  CHECK(!strcmp(pk_ui_screen_name(), "plugin-app") && !strcmp(spoken, "Passaram.")), shot("20-came-up"), ended();
  pk_ui_open("home", now_ms), pass(700), spoken[0] = 0;
  event(ENDS("plan", W3, "Tela de preços", "true", ",\"text\":\"" PLAN_TEXT "\"")), pass(700), CHECK(!strcmp(pk_ui_screen_name(), "plugin-app") && !spoken[0]), shot("20-plan-came-up");
  pk_ui_open("home", now_ms), pass(700);
  event(ENDS("done", W3, "Tela de preços", "false", ",\"text\":\"Está pronta.\"")), pass(700), CHECK(!spoken[0] && !strcmp(pk_ui_screen_name(), "message")), shot("20-news");
  right_button(), pass(700), settle_home(), pass(300), CHECK(asked("\"op\":\"work\"") && asked(W3)), answer("{\"gone\":true}", true), pass(300), shot("20-gone"), left_button(), pass(500), settle_home();
  // In the middle of something else, a short command is decided in the notice, and a long one opens to be read.
  pk_ui_open("timer", now_ms), pass(3000);
  event(RUN("n1", "", "npm test")), pass(200), CHECK(!strcmp(pk_ui_screen_name(), "timer")), pk_ui_open("home", now_ms), pass(700), CHECK(!strcmp(pk_ui_screen_name(), "message")), shot("21-notice");
  right_button(), pass(100), CHECK(asked("\"n1\"") && asked("\"yes\":true") && asked(W1)), answer("{\"ok\":true}", true), pass(500);
  pk_ui_open("timer", now_ms), pass(3000), event(RUN("n2", "", LONG_BODY)), pk_ui_open("home", now_ms), pass(700), shot("21-notice-long"), right_button(), pass(700);
  for (int k = 0; k < 4 && !asked("\"op\":\"card\"") && !asked("\"op\":\"waiting\""); k++) settle_home();
  CHECK(asked("\"op\":\"waiting\""));
  answer("{\"waits\":[{\"id\":\"" W1 "\",\"title\":\"Login com Google\",\"asks\":\"waits\"},{\"id\":\"" W3 "\",\"title\":\"Tela de preços\",\"asks\":\"asks\"},{\"id\":\"7\",\"title\":\"Trocar o banco\",\"asks\":\"plan\"}]}", true), pass(400), shot("09-many"), item(0), pass(300);
  CHECK(asked("\"op\":\"card\"")), answer(RUN("n2", "", LONG_BODY), true), pass(300);
  event("{\"type\":\"decided\",\"id\":\"n2\"}"), pass(900), shot("21-decided-there"), CHECK(!strstr(t_asked, "decide"));
  // One decided in T3 Code leaves the queue.
  pk_ui_open("timer", now_ms), pass(3000), event(RUN("n3", "", "npm test")), event("{\"type\":\"decided\",\"id\":\"n3\"}"), pk_ui_open("home", now_ms), pass(700), CHECK(!strcmp(pk_ui_screen_name(), "home"));

  // Broken data does nothing.
  static const char *const ODD[] = {"", "{", "[]", "{\"type\":\"done\"}", "{\"type\":\"plan\"}", "{\"type\":\"failed\",\"work\":\"\"}", "{\"type\":\"approval\"}", "{\"type\":\"question\",\"questions\":[7]}", "{\"type\":\"question\"}", "{\"type\":7,\"work\":[[[", "{\"type\":\"progress\",\"work\":{}}"};
  for (size_t i = 0; i < sizeof ODD / sizeof *ODD; i++) pk_plugins_message(0, ODD[i], strlen(ODD[i])), pass(60);
  for (int k = 0; k < 6 && !strcmp(pk_ui_screen_name(), "message"); k++) left_button(), pass(400);
  pk_ui_open("home", now_ms), pass(500), CHECK(pk_plugins_get(0, &info) && info.state == PK_PLUGIN_ON);
  CHECK(pk_ui_open("plugin:t3code", now_ms) || pk_ui_open("t3code", now_ms)), pass(300), settle_home();
  if (asked("\"op\":")) answer(HOME, true);
  printf("%s: %u KB at most; %d pictures of some rows, %d whole\n", dir, (unsigned)(most / 1024), some_rows, wholes), CHECK(most < 1950 * 1024);
  return bad ? 1 : 0;
}
