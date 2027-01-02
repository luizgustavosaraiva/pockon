// SPDX-License-Identifier: AGPL-3.0-only
// The plugins in Lua (gadget/src/script.c), on the computer: what a script gets, and that a bad one ends with an error
// and nothing else. CI builds it with the sanitizers.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#include "pockon/plugins.h"
#include "pockon/script.h"

static int bad;
#define CHECK(c) ((c) ? (void)0 : (void)(printf("%s:%d: %s\n", __FILE__, __LINE__, #c), bad++))

static const char *source;
static void *kept;
static size_t used, most;
static char said[400], shown[400];
static int rects;
void **pk_plugins_script(void) { return &kept; }
const char *pk_plugins_source(size_t *size) { return *size = strlen(source), source; }
void *pk_plugins_memory(void *p, size_t had, size_t want) {
  void *q = NULL;
  if (want) {
    if (want > had && used + want - had > 256 * 1024) return NULL;
    if (!(q = realloc(p, want))) return NULL;
  } else free(p);
  used += want - had;
  if (used > most) most = used;
  return q;
}
uint32_t pk_picture;
bool pk_script_takes;
void pk_plugins_fade(int y, int h) { (void)y, (void)h; }
void pk_plugins_lens(int x, int y, int scale, int fade) { (void)x, (void)y, (void)scale, (void)fade; }
void pk_plugins_device(pk_device_t *d) {
  *d = (pk_device_t){.board = "Board", .version = "1.2.3", .width = 466, .height = 466, .density = 1048, .round = true, .battery = 76, .ram = 262144, .ram_used = used};
}
static void *big(size_t n) { return calloc(1, n); }
static int64_t now(void) {
  struct timespec t;
  clock_gettime(CLOCK_MONOTONIC, &t);
  return t.tv_sec * 1000ll + t.tv_nsec / 1000000;
}
static void log_(const char *t) { snprintf(said, sizeof said, "%s", t); }
static void nothing(void) {}
static uint32_t any(void) { return 4; }
static void title(const char *t) { (void)t; }
static int paragraph(pk_size_t s, int16_t y, int n, pk_color_t c, const char *t) { return (void)s, (void)y, (void)n, (void)c, snprintf(shown, sizeof shown, "%s", t), 1; }
static const pk_canvas_t *canvas(void) { static const pk_canvas_t c = {240, 240, true, 61, 60, 180}; return &c; }
static pk_color_t tone(pk_tone_t t) { return t; }
static void rect(int16_t x, int16_t y, int16_t w, int16_t h, bool r, pk_color_t c) { (void)x, (void)y, (void)w, (void)h, (void)r, (void)c, rects++; }
static const char *language(void) { return "en"; }
static bool allowed(const char *p) { return !strcmp(p, "motion:read"); }
static bool notify(const pk_notice_t *n) { return n->kind == PK_NOTICE_ASK && !strcmp(n->title, "A") && !n->who && !strcmp(n->option[1], "Yes"); }
static int art_rows;
static void art(int16_t x, int16_t y, uint8_t dot, const char *const *rows, int n, pk_color_t c) { (void)x, (void)y, (void)dot, (void)c; art_rows = n == 2 && !strcmp(rows[1], ".#") ? 2 : 0; }
static const pk_api_t API = {.major = PK_API_MAJOR, .minor = PK_API_MINOR, .log = log_, .now_ms = now, .random = any, .alloc = big, .free = free, .redraw = nothing,
                             .title = title, .paragraph = paragraph, .canvas = canvas, .tone = tone, .rect = rect, .language = language, .allowed = allowed,
                             .notify = notify, .art = art};

static void send(pk_event_t e) { pk_script_plugin.on_event(&e); }
static void load(const char *s) {
  source = s, said[0] = shown[0] = 0, kept = NULL;
  send((pk_event_t){.kind = PK_EV_START});
}
static void leave(void) {
  send((pk_event_t){.kind = PK_EV_STOP});
  CHECK(used == 0);  // it gave everything back
  free(kept), kept = NULL;
}

// A picture is drawn in strips: the script runs in the first, and the others get the same calls.
static void strips(void) {
  load("local n = 0\n"
       "function draw() n = n + 1 pk.rect(1, 2, 3, 4, 5) pk.art(0, 0, 3, {'#.', '.#'}, 7) pk.paragraph('body', 1, 2, 3, 'run ' .. n) end");
  rects = 0;
  for (int i = 0; i < 3; i++) art_rows = 0, shown[0] = 0, send((pk_event_t){.kind = PK_EV_DRAW}), CHECK(art_rows == 2 && !strcmp(shown, "run 1"));
  CHECK(rects == 3);
  pk_picture++, send((pk_event_t){.kind = PK_EV_DRAW}), CHECK(!strcmp(shown, "run 2"));
  send((pk_event_t){.kind = PK_EV_DRAW, .id = 1}), CHECK(!strcmp(shown, "run 3"));   // another page
  send((pk_event_t){.kind = PK_EV_ACTION}), send((pk_event_t){.kind = PK_EV_DRAW, .id = 1}), CHECK(!strcmp(shown, "run 4"));
  leave();
  load("local n = 0 function draw() n = n + 1 for i = 1, 2000 do pk.rect(1, 1, 1, 1, 1) end pk.paragraph('body', 1, 2, 3, 'run ' .. n) end");
  send((pk_event_t){.kind = PK_EV_DRAW}), send((pk_event_t){.kind = PK_EV_DRAW}), CHECK(!strcmp(shown, "run 2"));  // too much for the tape
  leave();
  load("function drag(what, x, y, vx, vy) if what == 'start' then return x > 10 end pk.log(what .. ' ' .. x .. ' ' .. y .. ' ' .. vx .. ' ' .. vy) end");
  int16_t speed[2] = {-30, 7};
  pk_script_takes = false, send((pk_event_t){.kind = PK_EV_DRAG, .x = 5}), CHECK(!pk_script_takes);
  send((pk_event_t){.kind = PK_EV_DRAG, .x = 50}), CHECK(pk_script_takes);
  send((pk_event_t){.kind = PK_EV_DRAG, .id = PK_DRAG_END, .x = 60, .y = 70, .data = (const char *)speed, .len = sizeof speed}), CHECK(!strcmp(said, "end 60 70 -30 7"));
  leave();
  load("function draw() end"), pk_script_takes = false, send((pk_event_t){.kind = PK_EV_DRAG}), CHECK(!pk_script_takes);  // it has none
  leave();
}

static void works(void) {
  load("local n = 0\n"
       "function open(s) n = n + 1 end\n"
       "function message(t) local j = pk.json(t); assert(j.a[2] == 2 and j.b == nil and j.c == 1.5 and j.d == true); n = n + 1 end\n"
       "function answer(t, ok) assert(t == 'x\\0y' and ok == false); n = n + 1 end\n"
       "function press(id, s) local d = pk.device()\n"
       "  assert(d.width_px == 466 and d.round and d.battery == 76 and d.can['motion:read'] and not d.can['voice:play'] and not d.motion)\n"
       "  assert(pk.notify{kind='ask', title='A', no='No', yes='Yes'}); pk.art(0, 0, 1, {'#.', '.#'}, 1); n = n + id end\n"
       "function draw(s, page) for i = 1, n do pk.rect(0, 0, 1, 1, 0) end end\n"
       "function open() n = n + 1; assert(select('#', pk.json('{')) == 1) end\n"
       "function notice(id, o) assert(id == 'k' and o == 2) end\n"
       "function tick() pk.log('n=' .. n .. tostring(io) .. tostring(os) .. tostring(load) .. tostring(require)) end\n");
  send((pk_event_t){.kind = PK_EV_OPEN});
  send((pk_event_t){.kind = PK_EV_MESSAGE, .data = "{\"a\":[1,2],\"b\":null,\"c\":1.5,\"d\":true}", .len = 37});
  send((pk_event_t){.kind = PK_EV_ANSWER, .id = 1, .data = "x\0y", .len = 3});
  send((pk_event_t){.kind = PK_EV_ACTION, .id = 4});
  send((pk_event_t){.kind = PK_EV_NOTICE, .id = 2, .data = "k", .len = 1});
  rects = 0, send((pk_event_t){.kind = PK_EV_DRAW}), CHECK(rects == 7);
  CHECK(art_rows == 2);
  send((pk_event_t){.kind = PK_EV_TIMER});
  CHECK(!strcmp(said, "n=7nilnilnilnil"));
  leave();
}

// Each ends with its error, kept for the screen, within the time of a call; and the gadget goes on.
static void ends(const char *s, const char *why) {
  load(s);
  int64_t t = now();
  send((pk_event_t){.kind = PK_EV_OPEN});
  t = now() - t;
  if (!strstr(said, why) || t > 1500) printf("%.60s: \"%s\" in %d ms\n", s, said, (int)t), bad++;
  send((pk_event_t){.kind = PK_EV_DRAW}), CHECK(!strcmp(shown, said));
  leave();
}
static void trouble(void) {
  ends("function open() while true do end end", "main.lua:1: it took too long");
  ends("function open() while true do pcall(function() while true do end end) end end", "too long");
  ends("local function d(n) return 1 + d(n) end function open() d(1) end", "");
  ends("local f; f = function(s) return (string.gsub(s, '.', function() return f(s) end)) end function open() f('a') end", "C stack overflow");
  ends("function open() local t = {} for i = 1, 1e9 do t[i] = 'x' .. i end end", "not enough memory");
  ends("function open() string.find(string.rep('a', 3000), string.rep('a?', 300) .. string.rep('a', 3000) .. 'b') end", "");
  ends("function open() string.rep('x', 100000000) end", "not enough memory");
  ends("function open() return pk.json(string.rep('[', 9000)).x end", "nil value");
  ends("function open() pk.rect(-99999, 1e9, 1e9, -5, 1); pk.write('no', 0, 0, 0, 0, string.rep('x', 9000)) end", "too many letters");
  ends("function open() setmetatable({}, {__gc = function() while true do end end}) end", "__gc is not there");
  ends("function open() string.find(string.rep('a', 90000), string.rep('a', 45000) .. 'b', 1, true) end", "");
  ends("function open() table.move({}, 1, 2000000000, 2) end", "too long");
  ends("function open() table.move(setmetatable({}, {__index = function() return 1 end}), 1, 2000000000, 2, {}) end", "");
  ends("function open() return ('a'):rep(3000):find(('(.-)'):rep(30) .. 'b') end", "");
  ends("function open() assert(#pk.json('{\"a\":\"[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[\\\\\\\\\"}').a == 31) error('read') end", "read");
  ends("function open() local t = {} for i = 1, 60 do t[i] = i end local f; f = function(a, b) table.sort({3, 2, 1, 4, 5, 6}, f) return a < b end table.sort(t, f) end", "C stack overflow");
  static char nest[4000];
  strcpy(nest, "x = "), memset(nest + 4, '(', 3000), strcpy(nest + 3004, "1");
  ends(nest, "C stack overflow");
  ends("function open( x", "main.lua:1:");
  ends("error({})", "?");
  ends("\033Lua", "binary");
}

int main(void) {
  setbuf(stdout, NULL);
  CHECK(pk_script_plugin.init(&API));
  strips(), works(), trouble();
  printf("test_script: %s, %u KB at most\n", bad ? "FAILED" : "ok", (unsigned)(most / 1024));
  return bad != 0;
}
