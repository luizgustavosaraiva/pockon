// Pockon on a web page: the gadget's own screens (gadget/src/ui.c and what it draws with), built for WebAssembly, with
// this file in the board's place. The page gives it the time, the finger and the moment; it answers with the pixels.
// There is no radio, no service and no microphone here: what they would bring is played by the scenes below.
// Built by build.sh. One gadget in each instance of the module.
#include <math.h>
#include <stdlib.h>
#include <string.h>

#include "../../gadget/tests/plugin_port.h"
#include "pockon/boot.h"
#include "pockon/sound.h"
#include "pockon/ui.h"

#define JS(name) __attribute__((export_name(name)))

static const pk_panel_t SQUARE = {240, 240, 866, false, &pk_fonts_100}, ROUND = {466, 466, 1048, true, &pk_fonts_121};
static const pk_panel_t *panel;
static uint16_t px[466 * 466];
static uint32_t shown[466 * 466];
static pk_fb_t fb;
static bool english, stale;  // stale: the picture must be drawn whatever the core says
static struct { int hour, min, sec, wday, mday, mon; } wall;
static const char *words(const char *pt, const char *en) { return english ? en : pt; }

// ---------------------------------------------------------------- the board

static pk_cloud_t cloud;
static pk_talk_t said;
static pk_msg_t inbox[PK_MSG_MAX];
static int last_sound = -1, saved_bright = 100;
static uint32_t now, since;  // since: when the talk's state began
static bool played;          // the page speaks, not the visitor

static void status(pk_ui_status_t *st) {
  *st = (pk_ui_status_t){.time_ok = true, .hour = wall.hour, .min = wall.min, .sec = wall.sec, .wday = wall.wday, .mday = wall.mday, .mon = wall.mon,
                         .battery = 82, .usb = true, .wifi = PK_WIFI_CONNECTED, .ssid = "Pockon", .ip = "192.168.0.42", .version = "1", .board = "",
                         .saved = 1, .saved_ssid = {"Pockon"}, .cloud = cloud};
}
static void sound(pk_sound_t s) { last_sound = s; }
static void level(int v) { (void)v; }
static void brightness(int v) { saved_bright = v; }
static void save(const char *key, int v) { (void)key, (void)v; }
static int load(const char *key, int fallback) { return strcmp(key, "lang") ? fallback : english ? PK_LANG_EN : PK_LANG_PT_BR; }
static bool message(int i, pk_msg_t *out) { return i < cloud.messages && (*out = inbox[i], true); }
static void message_done(const char *id, int choice) {
  (void)choice;
  for (int i = 0; i < cloud.messages; i++)
    if (!strcmp(inbox[i].id, id)) memmove(inbox + i, inbox + i + 1, (size_t)(--cloud.messages - i) * sizeof *inbox), cloud.messages_rev++;
}
static void tell(pk_msg_t m) { inbox[0] = m, cloud.messages = 1, cloud.messages_rev++; }
static void talk_state(pk_talk_state_t s) { said.state = s, said.rev++, since = now; }
static void talk_begin(bool voice) { said = (pk_talk_t){.rev = said.rev, .left_s = 60, .voice = voice}, played = false, talk_state(PK_TALK_LISTENING); }
static void talk_end(bool send) { talk_state(send ? PK_TALK_SENDING : PK_TALK_IDLE); }
static void talk_stop(void) { talk_state(PK_TALK_IDLE); }
static void talk(pk_talk_t *out) { *out = said; }
static void nothing(void) {}
static void on_power(const pk_power_t *p) { (void)p; }

static const pk_ui_host_t HOST = {.status = status, .set_brightness = brightness, .set_volume = level, .sound = sound, .save = save, .load = load,
                                  .power = on_power, .power_off = nothing, .message = message, .message_done = message_done,
                                  .talk_begin = talk_begin, .talk_end = talk_end, .talk_stop = talk_stop, .talk = talk, .retry = nothing};

// Someone speaks, it thinks, it answers.
static void talk_goes(void) {
  uint32_t t = now - since;
  static uint32_t beat, seed = 5;
  switch (said.state) {
    case PK_TALK_LISTENING:
      if (now - beat > 66) {
        beat = now, seed = seed * 1103515245 + 12345;
        float word = fabsf(sinf(t * .0028f)) * fabsf(sinf(t * .0068f + 1)) + .12f;  // syllables
        memmove(said.level, said.level + 1, PK_TALK_LEVELS - 1);
        said.level[PK_TALK_LEVELS - 1] = (uint8_t)fminf(100, word * (55 + (seed >> 16) % 60));
        said.left_s = 60 - (int)(t / 1000);
      }
      if (played && t > 3200) talk_state(PK_TALK_SENDING);
      break;
    case PK_TALK_SENDING:
      if (t < 500) break;
      snprintf(said.heard, sizeof said.heard, "%s", played ? words("O que é um buraco negro?", "What is a black hole?") : words("O que você faz?", "What can you do?"));
      talk_state(PK_TALK_THINKING);
      break;
    case PK_TALK_THINKING:
      if (t < 1300) break;
      snprintf(said.reply, sizeof said.reply, "%s",
               played ? words("É um lugar onde a gravidade é tão forte que nem a luz consegue sair.", "A place where gravity is so strong that not even light gets out.")
                      : words("Aqui no site eu não ouço você. No seu gadget, eu respondo de verdade.", "I can't hear you on this page. On your gadget, I answer for real."));
      said.voice = true, said.said = 0, talk_state(PK_TALK_REPLY);
      break;
    case PK_TALK_REPLY:
      said.said = (int)(t / 50);
      if (said.said >= 100) said.said = 100, talk_state(PK_TALK_DONE);
      break;
    default: break;
  }
}

// ---------------------------------------------------------------- what the page calls

JS("pixels") uint32_t *pixels(void) { return shown; }
JS("clock") void set_clock(int hour, int min, int sec, int wday, int mday, int mon) { wall.hour = hour, wall.min = min, wall.sec = sec, wall.wday = wday, wall.mday = mday, wall.mon = mon; }
JS("sound") int took_sound(void) { int s = last_sound; return last_sound = -1, s; }
JS("touch") void touch(int down, int x, int y) { pk_ui_touch(down, x, y, now); }
JS("lit") int lit(void) { return pk_ui_screen_state() == PK_SCREEN_ON ? saved_bright : 0; }

JS("begin") void begin(int is_round, int in_english) {
  panel = is_round ? &ROUND : &SQUARE, english = in_english, now = 1000, clock_us = now * 1000LL;
  static const t_code_t NONE[] = {{0}};
  t_code = NONE, memset(area, 0xFF, sizeof area);
  cloud = (pk_cloud_t){.state = PK_CLOUD_PAIRED, .owner = "Pockon", .talks = true, .hears = true, .known = true, .linked = true, .host = "pockon.com"};
  pk_fb_init(&fb, px, panel->w, panel->h), pk_ui_init(&HOST, panel, 100, 60, true);
}

// The moments the page shows. Each starts clean, whatever the visitor did before.
JS("scene") void scene(int which) {
  cloud.messages = 0, cloud.messages_rev++, talk_state(PK_TALK_IDLE), pk_ui_touch(false, 0, 0, now), pk_ui_wake(now);
  pk_ui_open(which == 1 ? "assistant" : which == 4 ? "apps" : "home", now), stale = true;
  if (which == 1) said = (pk_talk_t){.rev = said.rev, .left_s = 60, .voice = true}, played = true, talk_state(PK_TALK_LISTENING);
  if (which == 2) {
    pk_msg_t m = {.id = "n", .from = "Claude Code"};
    snprintf(m.title, sizeof m.title, "%s", words("Testes terminaram", "Tests finished")), snprintf(m.text, sizeof m.text, "%s", words("142 passaram, nenhum falhou.", "142 passed, none failed."));
    tell(m);
  }
  if (which == 3) {
    pk_msg_t m = {.id = "a", .ask = true, .from = "Claude Code", .noptions = 2};
    snprintf(m.title, sizeof m.title, "%s", words("Publicar a versão 2.0?", "Publish version 2.0?")), snprintf(m.text, sizeof m.text, "%s", words("Todos os testes passaram.", "All the tests passed."));
    snprintf(m.options[0], sizeof m.options[0], "%s", words("Negar", "Deny")), snprintf(m.options[1], sizeof m.options[1], "%s", words("Aprovar", "Approve"));
    tell(m);
  }
}

static void show(void) {
  for (int i = 0; i < panel->w * panel->h; i++) {
    uint32_t c = px[i], r = (c >> 11) * 255 / 31, g = ((c >> 5) & 63) * 255 / 63, b = (c & 31) * 255 / 31;
    shown[i] = 0xFF000000u | b << 16 | g << 8 | r;
  }
}
// `ms` went by. 1 when there is a new picture in pixels().
JS("frame") int frame(int ms) {
  now += (uint32_t)ms, clock_us = now * 1000LL, talk_goes();
  if (!pk_ui_tick(now) && !stale) return 0;
  return stale = false, pk_ui_draw(&fb, now), show(), 1;
}
// Turning on: the mark, at `ms` of it. 0 when it is over.
JS("boot") int boot(int ms) {
  pk_boot_layout_t at = pk_boot_layout(panel->w, panel->h);
  stale = true, pk_boot_render_rows(PK_BOOT_ON, px, panel->w, 0, panel->h, &at, (uint32_t)ms, false), show();
  return (uint32_t)ms < pk_boot_end_ms(PK_BOOT_ON);
}
