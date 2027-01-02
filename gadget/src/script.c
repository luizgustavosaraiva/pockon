// SPDX-License-Identifier: AGPL-3.0-only
// Plugins written in Lua: the one plugin in C that runs them all. What a script can do is what this file gives it, over
// the same pk_api_t as any plugin; there is no file, no network and no memory but its own. A call past its time ends
// with an error that the person reads, and the gadget goes on.
#include <math.h>
#include <stdio.h>
#include <string.h>
#include "cJSON.h"
#include "lauxlib.h"
#include "lua.h"
#include "lualib.h"
#include "pockon/plugins.h"
#include "pockon/script.h"

#define CALL_MS 250     // a call, and START_MS the first run of the file
#define START_MS 1500
#define STACK_MAX (24 * 1024)  // of the 32 KB that the port gives a plugin; the rest is for the end of it
#define PICTURES 4      // words in the script's own fonts, kept ready

typedef struct {
  lua_State *L;
  int64_t until;
  const char *base;  // of the C stack, when the call began
  bool over;
  char why[160];
  struct { char key[48]; pk_color_t ink, under; int w, h; pk_color_t *px; } word[PICTURES];
  int word_next;
  // The drawing of the last picture, as the calls that it made: a picture is drawn in strips, and the script runs in the first only.
  struct { uint8_t *at; int n; bool on, whole; uint32_t picture; uint16_t screen, page; } tape;
  pk_api_t taped;
} script_t;
#define TAPE (12 * 1024)
static const pk_api_t *api, *real;  // `api`: while a picture is taped, `me->taped`
static script_t *me;  // whose code is running

static void *memory(void *ud, void *p, size_t had, size_t want) {
  (void)ud;
  return pk_plugins_memory(p, p ? had : 0, want);
}

static void brake(lua_State *L, lua_Debug *at) {
  (void)at;
  if (!me->over && api->now_ms() < me->until) return;
  me->over = true;
  lua_sethook(L, brake, LUA_MASKCOUNT, 1);  // a pcall in the script does not get past it
  luaL_where(L, 0);  // the line that runs now, or the one that called the function in C that does
  if (!*lua_tostring(L, -1)) luaL_where(L, 1);
  lua_pushliteral(L, "it took too long");
  lua_concat(L, 2);
  lua_error(L);
}
int pk_script_deep(void) {
  return me->base - (const char *)__builtin_frame_address(0) > STACK_MAX;
}
void pk_script_tick(lua_State *L, size_t cost) {  // from the loops that run no Lua (gadget/lua)
  static size_t n;
  if (pk_script_deep()) luaL_error(L, "C stack overflow");
  if ((n += cost) < 1024) return;
  n = 0, brake(L, NULL);
}

// ---------------------------------------------------------------- the tape

typedef enum { T_TITLE, T_STATUS, T_RECT, T_AREA, T_RING, T_TEXT, T_PARAGRAPH, T_ICON, T_BUTTON, T_PIXEL_TEXT, T_ART, T_IMAGE, T_SCROLL, T_SCROLL_END, T_FIXED, T_LENS, T_FADE } taped_t;
typedef struct { uint8_t op, a, b; pk_color_t color; int16_t v[6]; const void *px; uint16_t len; } step_t;  // `len`: the text that follows

static char *tape(step_t s, size_t len) {  // where its text goes, or NULL
  size_t size = (sizeof s + len + 3) & ~(size_t)3;
  if (!me->tape.whole || me->tape.n + size > TAPE) return me->tape.whole = false, NULL;
  s.len = (uint16_t)len;
  uint8_t *at = me->tape.at + me->tape.n;
  me->tape.n += (int)size;
  return memcpy(at, &s, sizeof s), (char *)at + sizeof s;
}
static void tape_text(step_t s, const char *t) {
  size_t n = strlen(t) + 1;
  char *to = tape(s, n);
  if (to) memcpy(to, t, n);
}
static void t_title(const char *t) { tape_text((step_t){.op = T_TITLE}, t), real->title(t); }
static void t_status(void) { tape((step_t){.op = T_STATUS}, 0), real->status(); }
static void t_rect(int16_t x, int16_t y, int16_t w, int16_t h, bool corners, pk_color_t c) {
  tape((step_t){.op = T_RECT, .a = corners, .color = c, .v = {x, y, w, h}}, 0), real->rect(x, y, w, h, corners, c);
}
static bool t_area(int16_t x, int16_t y, int16_t w, int16_t h, uint16_t id) {
  return tape((step_t){.op = T_AREA, .color = id, .v = {x, y, w, h}}, 0), real->area(x, y, w, h, id);
}
static void t_ring(int count, int from, int to, int16_t start, int16_t sweep, pk_color_t c) {
  tape((step_t){.op = T_RING, .color = c, .v = {(int16_t)count, (int16_t)from, (int16_t)to, start, sweep}}, 0), real->ring(count, from, to, start, sweep, c);
}
static int16_t t_text(pk_size_t size, int16_t x, int16_t y, pk_align_t align, pk_color_t c, const char *t) {
  return tape_text((step_t){.op = T_TEXT, .a = size, .b = align, .color = c, .v = {x, y}}, t), real->text(size, x, y, align, c, t);
}
static int t_paragraph(pk_size_t size, int16_t y, int lines, pk_color_t c, const char *t) {
  return tape_text((step_t){.op = T_PARAGRAPH, .a = size, .color = c, .v = {y, (int16_t)lines}}, t), real->paragraph(size, y, lines, c, t);
}
static void t_icon(const char *name, int16_t x, int16_t y, uint8_t dot, pk_color_t c) {
  tape_text((step_t){.op = T_ICON, .a = dot, .color = c, .v = {x, y}}, name), real->icon(name, x, y, dot, c);
}
static void t_button(pk_place_t place, pk_button_kind_t kind, const char *label, uint16_t id) {
  tape_text((step_t){.op = T_BUTTON, .a = place, .b = kind, .color = id}, label), real->button(place, kind, label, id);
}
static int16_t t_pixel_text(int16_t x, int16_t y, uint8_t dot, pk_align_t align, pk_color_t c, const char *t) {
  return tape_text((step_t){.op = T_PIXEL_TEXT, .a = dot, .b = align, .color = c, .v = {x, y}}, t), real->pixel_text(x, y, dot, align, c, t);
}
static void t_art(int16_t x, int16_t y, uint8_t dot, const char *const *rows, int count, pk_color_t c) {
  size_t n = 0;
  for (int i = 0; i < count; i++) n += strlen(rows[i]) + 1;
  char *to = tape((step_t){.op = T_ART, .a = dot, .b = (uint8_t)count, .color = c, .v = {x, y}}, n);
  for (int i = 0; to && i < count; i++) to = stpcpy(to, rows[i]) + 1;
  real->art(x, y, dot, rows, count, c);
}
static void t_image(int16_t x, int16_t y, int w, int h, const pk_color_t *px) {
  tape((step_t){.op = T_IMAGE, .v = {x, y, (int16_t)w, (int16_t)h}, .px = px}, 0), real->image(x, y, w, h, px);
}
static int16_t t_scroll(int16_t y0, int16_t y1, int16_t content) {
  return tape((step_t){.op = T_SCROLL, .v = {y0, y1, content}}, 0), real->scroll(y0, y1, content);
}
static void t_scroll_end(void) { tape((step_t){.op = T_SCROLL_END}, 0), real->scroll_end(); }
static void t_fixed(bool on) { tape((step_t){.op = T_FIXED, .a = on}, 0), real->fixed(on); }
static void lens(int x, int y, int scale, int fade) {
  if (me->tape.on) tape((step_t){.op = T_LENS, .v = {(int16_t)x, (int16_t)y, (int16_t)scale, (int16_t)fade}}, 0);
  pk_plugins_lens(x, y, scale, fade);
}

static void fade(int y, int h) {
  if (me->tape.on) tape((step_t){.op = T_FADE, .v = {(int16_t)y, (int16_t)h}}, 0);
  pk_plugins_fade(y, h);
}

static void tape_start(uint16_t screen, uint16_t page) {
  if (!me->tape.at) {
    me->tape.at = real->alloc(TAPE);
    if (!me->tape.at) return;  // no room: the script runs in each strip
    pk_api_t *t = &me->taped;
    *t = *real;
    t->title = t_title, t->status = t_status, t->rect = t_rect, t->area = t_area, t->ring = t_ring, t->text = t_text, t->paragraph = t_paragraph;
    t->icon = t_icon, t->button = t_button, t->pixel_text = t_pixel_text, t->art = t_art, t->image = t_image;
    t->scroll = t_scroll, t->scroll_end = t_scroll_end, t->fixed = t_fixed;
  }
  me->tape.n = 0, me->tape.on = me->tape.whole = true;
  me->tape.picture = pk_picture, me->tape.screen = screen, me->tape.page = page;
  api = &me->taped;
}
static void tape_play(void) {
  for (int at = 0; at < me->tape.n;) {
    step_t s;
    memcpy(&s, me->tape.at + at, sizeof s);
    const char *t = (const char *)me->tape.at + at + sizeof s;
    const int16_t *v = s.v;
    switch ((taped_t)s.op) {
      case T_TITLE: real->title(t); break;
      case T_STATUS: real->status(); break;
      case T_RECT: real->rect(v[0], v[1], v[2], v[3], s.a, s.color); break;
      case T_AREA: real->area(v[0], v[1], v[2], v[3], s.color); break;
      case T_RING: real->ring(v[0], v[1], v[2], v[3], v[4], s.color); break;
      case T_TEXT: real->text((pk_size_t)s.a, v[0], v[1], (pk_align_t)s.b, s.color, t); break;
      case T_PARAGRAPH: real->paragraph((pk_size_t)s.a, v[0], v[1], s.color, t); break;
      case T_ICON: real->icon(t, v[0], v[1], s.a, s.color); break;
      case T_BUTTON: real->button((pk_place_t)s.a, (pk_button_kind_t)s.b, t, s.color); break;
      case T_PIXEL_TEXT: real->pixel_text(v[0], v[1], s.a, (pk_align_t)s.b, s.color, t); break;
      case T_ART: {
        const char *rows[64];
        for (int i = 0; i < s.b; i++) rows[i] = t, t += strlen(t) + 1;
        real->art(v[0], v[1], s.a, rows, s.b, s.color);
        break;
      }
      case T_IMAGE: real->image(v[0], v[1], v[2], v[3], s.px); break;
      case T_SCROLL: real->scroll(v[0], v[1], v[2]); break;
      case T_SCROLL_END: real->scroll_end(); break;
      case T_FIXED: real->fixed(s.a); break;
      case T_FADE: pk_plugins_fade(v[0], v[1]); break;
      case T_LENS: pk_plugins_lens(v[0], v[1], v[2], v[3]); break;
    }
    at += (int)((sizeof s + s.len + 3) & ~(size_t)3);
  }
}

#define INT(n) ((int)luaL_checknumber(L, n))
#define FN(name) static int name(lua_State *L)
static const char *const SIZES[] = {"small", "body", "title", "label", "strong", "lead", "head", "display", NULL};
static const char *const ALIGNS[] = {"left", "center", "right", NULL};
static const char *const TONES[] = {"lead", "graphite", "raised", "dim", "silver", "paper", "yellow", "orange", "red", "black", NULL};

FN(f_rgb) { lua_pushinteger(L, PK_RGB(INT(1) & 255, INT(2) & 255, INT(3) & 255)); return 1; }
FN(f_tone) { lua_pushinteger(L, api->tone(luaL_checkoption(L, 1, NULL, TONES))); return 1; }
FN(f_title) { api->title(luaL_checkstring(L, 1)); return 0; }
FN(f_status) { (void)L; api->status(); return 0; }
FN(f_rect) { api->rect(INT(1), INT(2), INT(3), INT(4), lua_toboolean(L, 6), INT(5)); return 0; }
FN(f_area) { lua_pushboolean(L, api->area(INT(1), INT(2), INT(3), INT(4), INT(5))); return 1; }
FN(f_ring) { api->ring(INT(1), INT(2), INT(3), INT(5), INT(6), INT(4)); return 0; }
FN(f_circle) {
  int x = INT(1), y = INT(2), r = INT(3), c = INT(4);
  if (r > 240) r = 240;
  for (int j = -r; j < r; j++) {
    int w = (int)(sqrtf((float)(r * r - j * j)) + .5f);
    api->rect(x - w, y + j, 2 * w, 1, false, c);
  }
  return 0;
}
FN(f_text) { lua_pushinteger(L, api->text(luaL_checkoption(L, 1, NULL, SIZES), INT(2), INT(3), luaL_checkoption(L, 6, "left", ALIGNS), INT(4), luaL_checkstring(L, 5))); return 1; }
FN(f_width) { lua_pushinteger(L, api->text_width(luaL_checkoption(L, 1, NULL, SIZES), luaL_checkstring(L, 2))); return 1; }
FN(f_paragraph) { lua_pushinteger(L, api->paragraph(luaL_checkoption(L, 1, NULL, SIZES), INT(2), INT(3), INT(4), luaL_checkstring(L, 5))); return 1; }
FN(f_icon) { api->icon(luaL_checkstring(L, 1), INT(2), INT(3), INT(4), INT(5)); return 0; }
FN(f_button) {
  static const char *const PLACE[] = {"one", "left", "right", NULL}, *const KIND[] = {"main", "plain", "danger", "off", NULL};
  api->button(luaL_checkoption(L, 1, NULL, PLACE), luaL_checkoption(L, 2, NULL, KIND), luaL_checkstring(L, 3), INT(4));
  return 0;
}
FN(f_redraw) { (void)L; api->redraw(); return 0; }
FN(f_push) { api->push(INT(1)); return 0; }
FN(f_pop) { (void)L; api->pop(); return 0; }
FN(f_toast) { api->toast(luaL_checkstring(L, 1)); return 0; }
FN(f_cue) { static const char *const C[] = {"click", "done", "notice", NULL}; api->cue(luaL_checkoption(L, 1, NULL, C)); return 0; }
FN(f_play) { lua_pushboolean(L, api->play(luaL_checkstring(L, 1))); return 1; }
FN(f_say) { lua_pushboolean(L, api->say(luaL_checkstring(L, 1))); return 1; }
FN(f_notice) { lua_pushboolean(L, api->notice(luaL_checkstring(L, 1), luaL_optstring(L, 2, ""))); return 1; }
FN(f_ask) { size_t n; const char *s = luaL_checklstring(L, 1, &n); lua_pushboolean(L, api->ask(s, n)); return 1; }
FN(f_timer) { lua_pushboolean(L, api->timer(INT(1), INT(2), lua_toboolean(L, 3))); return 1; }
FN(f_stop) { api->timer_stop(INT(1)); return 0; }
FN(f_now) { lua_pushinteger(L, (lua_Integer)api->now_ms()); return 1; }
FN(f_log) { api->log(luaL_checkstring(L, 1)); return 0; }
FN(f_t) { lua_pushstring(L, api->t(luaL_checkstring(L, 1))); return 1; }
FN(f_language) { lua_pushstring(L, api->language()); return 1; }
FN(f_keep) { size_t n; const char *v = luaL_checklstring(L, 2, &n); lua_pushboolean(L, api->set(luaL_checkstring(L, 1), v, n)); return 1; }
FN(f_kept) {
  char v[480];
  size_t n = api->get(luaL_checkstring(L, 1), v, sizeof v);
  if (!n) return luaL_pushfail(L), 1;
  lua_pushlstring(L, v, n < sizeof v ? n : sizeof v);
  return 1;
}
static void field(lua_State *L, const char *name, int v) { lua_pushinteger(L, v), lua_setfield(L, -2, name); }
FN(f_canvas) {
  const pk_canvas_t *c = api->canvas();
  lua_createtable(L, 0, 6);
  field(L, "w", c->w), field(L, "h", c->h), field(L, "top", c->top), field(L, "bottom", c->bottom), field(L, "touch", c->touch);
  lua_pushboolean(L, c->round), lua_setfield(L, -2, "round");
  return 1;
}
// What the script can count on here: so one package fits every board, and every version of the system.
FN(f_device) {
  pk_device_t d;
  pk_plugins_device(&d);
  lua_createtable(L, 0, 20);
  lua_pushstring(L, d.board), lua_setfield(L, -2, "board");
  lua_pushstring(L, d.version), lua_setfield(L, -2, "version");
  lua_pushfstring(L, "%d.%d", PK_API_MAJOR, PK_API_MINOR), lua_setfield(L, -2, "api");
  lua_pushstring(L, api->language()), lua_setfield(L, -2, "language");
  field(L, "width_px", d.width), field(L, "height_px", d.height), field(L, "px_per_cm", d.density / 10);
  field(L, "colors", 65536), field(L, "ram", d.ram), field(L, "ram_used", d.ram_used);
  if (d.battery >= 0) field(L, "battery", d.battery);
  lua_pushboolean(L, d.round), lua_setfield(L, -2, "round");
  lua_pushboolean(L, d.motion), lua_setfield(L, -2, "motion");
  lua_pushboolean(L, d.charging), lua_setfield(L, -2, "charging");
  lua_pushboolean(L, d.online), lua_setfield(L, -2, "online");
  static const char *const CAN[] = {
#define PK_PERMISSION(id, name, icon, words) name,
#include "pockon/permissions.h"
#undef PK_PERMISSION
  };
  lua_createtable(L, 0, sizeof CAN / sizeof *CAN);
  for (size_t i = 0; i < sizeof CAN / sizeof *CAN; i++) lua_pushboolean(L, api->allowed(CAN[i])), lua_setfield(L, -2, CAN[i]);
  lua_setfield(L, -2, "can");
  return 1;
}
FN(f_clock) {
  pk_clock_t c;
  if (!api->clock(&c)) return luaL_pushfail(L), 1;
  lua_createtable(L, 0, 6);
  field(L, "hour", c.hour), field(L, "min", c.min), field(L, "sec", c.sec), field(L, "weekday", c.weekday), field(L, "day", c.day), field(L, "month", c.month + 1);
  return 1;
}
FN(f_motion) {
  pk_motion_t m;
  if (!api->motion(&m)) return luaL_pushfail(L), 1;
  lua_pushinteger(L, m.x), lua_pushinteger(L, m.y), lua_pushinteger(L, m.z);
  return 3;
}

static void put(lua_State *L, const cJSON *j) {
  luaL_checkstack(L, 4, "too deep");
  if (cJSON_IsString(j)) lua_pushstring(L, j->valuestring);
  else if (cJSON_IsNumber(j)) {
    if (j->valuedouble == j->valueint) lua_pushinteger(L, j->valueint);
    else lua_pushnumber(L, (lua_Number)j->valuedouble);
  } else if (cJSON_IsBool(j)) lua_pushboolean(L, cJSON_IsTrue(j));
  else if (cJSON_IsObject(j) || cJSON_IsArray(j)) {
    lua_newtable(L);
    int i = 0;
    for (const cJSON *k = j->child; k; k = k->next) {
      put(L, k);
      if (cJSON_IsArray(j)) lua_rawseti(L, -2, ++i);
      else lua_setfield(L, -2, k->string);
    }
  } else lua_pushnil(L);
}
FN(put_all) { put(L, lua_touserdata(L, 1)); return 1; }
FN(f_json) {
  size_t n;
  const char *s = luaL_checklstring(L, 1, &n);
  if (n > 16384) return luaL_error(L, "more than 16 KB of JSON");
  int deep = 0;  // cJSON goes 1000 levels down, which no stack here has
  bool quoted = false;
  for (size_t i = 0; i < n; i++) {
    if (quoted && s[i] == '\\') i++;
    else if (quoted) quoted = s[i] != '"';
    else if (s[i] == '"') quoted = true;
    else if (s[i] == ']' || s[i] == '}') deep--;
    else if ((s[i] == '[' || s[i] == '{') && ++deep > 24) return luaL_pushfail(L), 1;
  }
  cJSON *j = cJSON_ParseWithLength(s, n);
  if (!j) return luaL_pushfail(L), 1;
  lua_pushcfunction(L, put_all), lua_pushlightuserdata(L, j);
  int r = lua_pcall(L, 1, 1, 0);
  cJSON_Delete(j);
  return r ? lua_error(L) : 1;
}

// Words in a font of the package: an asset with how many letters, their
// height, the letters, their widths, and 8 bits of cover for each pixel. Blended once over the color under them.
FN(f_write) {
  const char *name = luaL_checkstring(L, 1), *s = luaL_checkstring(L, 6);
  int x = INT(2), y = INT(3);
  pk_color_t ink = INT(4), under = INT(5);
  char key[48];
  if ((size_t)snprintf(key, sizeof key, "%s %s", name, s) >= sizeof key) return luaL_error(L, "too many letters");
  int at = 0;
  while (at < PICTURES && !(me->word[at].px && me->word[at].ink == ink && me->word[at].under == under && !strcmp(me->word[at].key, key))) at++;
  if (at == PICTURES) {
    size_t size;
    const uint8_t *f = api->asset(name, &size);
    if (!f) return luaL_error(L, "no font %s", name);
    int count = f[0], h = f[1], w = 0;
    const uint8_t *letters = f + 2, *wide = letters + count, *cover = wide + count;
    size_t whole = 2 + 2 * count;
    for (int i = 0; i < count; i++) whole += wide[i] * h;
    if (size < whole) return luaL_error(L, "%s is not a font", name);
    for (const char *p = s; *p; p++) {
      const uint8_t *g = memchr(letters, *p, count);
      w += g ? wide[g - letters] : 0;
    }
    if (!w || w > 1000) return 0;
    at = me->word_next, me->word_next = (at + 1) % PICTURES;
    if (me->word[at].px) api->free(me->word[at].px), me->tape.whole = false;  // the picture may have it already
    pk_color_t *px = me->word[at].px = api->alloc((size_t)w * h * sizeof *px);
    if (!px) return luaL_error(L, "no memory for the letters");
    int left = 0;
    for (const char *p = s; *p; p++) {
      const uint8_t *g = memchr(letters, *p, count), *from = cover;
      if (!g) continue;
      int i = g - letters;
      for (int k = 0; k < i; k++) from += wide[k] * h;
      for (int r = 0; r < h; r++)
        for (int c = 0; c < wide[i]; c++) {
          int a = from[r * wide[i] + c] >> 3, b = 31 - a;
          px[r * w + left + c] = ((under >> 11) * b + (ink >> 11) * a) / 31 << 11 | ((under >> 5 & 63) * b + (ink >> 5 & 63) * a) / 31 << 5 |
                                 ((under & 31) * b + (ink & 31) * a) / 31;
        }
      left += wide[i];
    }
    strcpy(me->word[at].key, key), me->word[at].ink = ink, me->word[at].under = under, me->word[at].w = w, me->word[at].h = h;
  }
  int dots = api->pixels(100);
  int units = dots > 0 ? me->word[at].w * 100 / dots : me->word[at].w, align = luaL_checkoption(L, 7, "left", ALIGNS);
  api->image(x - units * align / 2, y, me->word[at].w, me->word[at].h, me->word[at].px);
  return 0;
}
FN(f_pixels) { lua_pushinteger(L, api->pixels(INT(1))); return 1; }

FN(f_span) {
  int16_t x = 0, w = 0;
  api->span(INT(1), INT(2), &x, &w);
  lua_pushinteger(L, x), lua_pushinteger(L, w);
  return 2;
}
FN(f_pixel_text) { lua_pushinteger(L, api->pixel_text(INT(1), INT(2), INT(3), luaL_checkoption(L, 6, "left", ALIGNS), INT(4), luaL_checkstring(L, 5))); return 1; }
FN(f_pixel_width) { lua_pushinteger(L, api->pixel_width(INT(1), luaL_checkstring(L, 2))); return 1; }
FN(f_art) {  // pk.art(x, y, dot, {"#..", ".#."}, color)
  const char *rows[64];
  luaL_checktype(L, 4, LUA_TTABLE);
  int n = (int)luaL_len(L, 4), x = INT(1), y = INT(2), dot = INT(3), color = INT(5);
  if (n > 64) return luaL_error(L, "more than 64 rows");
  lua_settop(L, 5), luaL_checkstack(L, n, NULL);
  for (int i = 0; i < n; i++) lua_rawgeti(L, 4, i + 1), rows[i] = luaL_checkstring(L, -1);  // they stay on the stack meanwhile
  api->art(x, y, dot, rows, n, color);
  return 0;
}
FN(f_fade) { fade(INT(1), INT(2)); return 0; }  // pk.fade(y, h)
FN(f_lens) { lua_gettop(L) ? lens(INT(1), INT(2), INT(3), INT(4)) : lens(0, 0, 0, 0); return 0; }  // pk.lens() ends it
FN(f_redraw_rows) { api->redraw_rows(INT(1), INT(2)); return 0; }
FN(f_scroll) { lua_pushinteger(L, api->scroll(INT(1), INT(2), INT(3))); return 1; }
FN(f_scroll_end) { (void)L; api->scroll_end(); return 0; }
FN(f_scroll_rest) { lua_pushinteger(L, api->scroll_rest()); return 1; }
FN(f_scroll_to) { api->scroll_to(INT(1), lua_toboolean(L, 2)); return 0; }
FN(f_pages) { api->pages(INT(1), INT(2), INT(3)); return 0; }
FN(f_fixed) { api->fixed(lua_toboolean(L, 1)); return 0; }
FN(f_show) { lua_pushboolean(L, api->show(INT(1))); return 1; }
FN(f_listen) { api->listen(lua_toboolean(L, 1)); return 0; }
FN(f_hush) { (void)L; api->hush(); return 0; }
FN(f_say_as) { lua_pushboolean(L, api->say_as(luaL_checkstring(L, 1), luaL_checkstring(L, 2))); return 1; }
FN(f_busy) { api->busy(lua_toboolean(L, 1)); return 0; }
FN(f_voice) {
  static const char *const STATE[] = {"idle", "listening", "hearing", "waiting", "speaking"};
  pk_voice_t v = {0};
  api->voice(&v);
  lua_createtable(L, 0, 6);
  lua_pushstring(L, STATE[v.state]), lua_setfield(L, -2, "state");
  lua_pushboolean(L, v.cancel), lua_setfield(L, -2, "cancel");
  field(L, "left", v.left_s), field(L, "loud", v.loud), field(L, "said", v.said);
  lua_createtable(L, PK_VOICE_LEVELS, 0);
  for (int i = 0; i < PK_VOICE_LEVELS; i++) lua_pushinteger(L, v.level[i]), lua_rawseti(L, -2, i + 1);
  lua_setfield(L, -2, "level");
  return 1;
}
FN(f_sound_for) {
  static const char *const WHEN[] = {"touch", "listen", "notice", NULL};
  api->sound_for(luaL_checkoption(L, 1, NULL, WHEN), luaL_optstring(L, 2, NULL));
  return 0;
}
FN(f_readable) {
  char out[1024];
  lua_pushlstring(L, out, api->readable(out, sizeof out, luaL_checkstring(L, 1)));
  return 1;
}
static const char *word(lua_State *L, const char *name) {  // of the table at 1; it stays on the stack
  lua_getfield(L, 1, name);
  return luaL_optstring(L, -1, NULL);
}
FN(f_notify) {  // pk.notify{id=, kind="news"|"reply"|"ask", who=, title=, text=, many=, no=, yes=}
  static const char *const KIND[] = {"news", "reply", "ask", NULL};
  luaL_checktype(L, 1, LUA_TTABLE);
  pk_notice_t n = {.id = word(L, "id"), .who = word(L, "who"), .title = word(L, "title"), .text = word(L, "text"), .many = word(L, "many"),
                   .option = {word(L, "no"), word(L, "yes")}};
  lua_getfield(L, 1, "kind"), n.kind = luaL_checkoption(L, -1, "news", KIND);
  if (!n.title) return luaL_error(L, "a notice needs a title");
  lua_pushboolean(L, api->notify(&n));
  return 1;
}
FN(f_notice_over) { api->notice_over(luaL_checkstring(L, 1)); return 0; }

static const luaL_Reg PK[] = {
    {"rgb", f_rgb}, {"tone", f_tone}, {"title", f_title}, {"status", f_status}, {"rect", f_rect}, {"area", f_area}, {"ring", f_ring},
    {"circle", f_circle}, {"text", f_text}, {"width", f_width}, {"paragraph", f_paragraph}, {"icon", f_icon}, {"button", f_button},
    {"write", f_write}, {"pixels", f_pixels}, {"redraw", f_redraw}, {"push", f_push}, {"pop", f_pop}, {"toast", f_toast}, {"cue", f_cue},
    {"play", f_play}, {"say", f_say}, {"notice", f_notice}, {"ask", f_ask}, {"timer", f_timer}, {"stop", f_stop}, {"now", f_now}, {"log", f_log},
    {"t", f_t}, {"language", f_language}, {"keep", f_keep}, {"kept", f_kept}, {"canvas", f_canvas}, {"device", f_device}, {"clock", f_clock}, {"motion", f_motion},
    {"span", f_span}, {"pixel_text", f_pixel_text}, {"pixel_width", f_pixel_width}, {"art", f_art}, {"lens", f_lens}, {"fade", f_fade}, {"redraw_rows", f_redraw_rows},
    {"scroll", f_scroll}, {"scroll_end", f_scroll_end}, {"scroll_rest", f_scroll_rest}, {"scroll_to", f_scroll_to}, {"pages", f_pages},
    {"fixed", f_fixed}, {"show", f_show}, {"listen", f_listen}, {"hush", f_hush}, {"say_as", f_say_as}, {"busy", f_busy}, {"voice", f_voice},
    {"sound_for", f_sound_for}, {"readable", f_readable}, {"notify", f_notify}, {"notice_over", f_notice_over}, {"json", f_json}, {NULL, NULL}};

static void failed(void) {
  const char *why = lua_tostring(me->L, -1);
  snprintf(me->why, sizeof me->why, "%s", why ? why : "?");
  api->log(me->why), api->redraw();
}

static int prepare(lua_State *L) {
  luaL_requiref(L, "_G", luaopen_base, 1), luaL_requiref(L, "math", luaopen_math, 1), luaL_requiref(L, "string", luaopen_string, 1);
  luaL_requiref(L, "table", luaopen_table, 1), luaL_requiref(L, "utf8", luaopen_utf8, 1);
  static const char *const OUT[] = {"dofile", "loadfile", "load", "print", "collectgarbage"};
  for (size_t i = 0; i < sizeof OUT / sizeof *OUT; i++) lua_pushnil(L), lua_setglobal(L, OUT[i]);
  luaL_newlib(L, PK), lua_setglobal(L, "pk");
  return 0;
}

static void limit(int ms) { me->over = false, me->until = api->now_ms() + ms, lua_sethook(me->L, brake, LUA_MASKCOUNT, 1000); }

static void start(void) {
  me = api->alloc(sizeof *me);
  *pk_plugins_script() = me;
  if (!me) return;
  me->base = __builtin_frame_address(0);
  me->L = lua_newstate(memory, NULL, api->random());
  size_t n;
  const char *src = pk_plugins_source(&n);
  if (!me->L || !src) {
    strcpy(me->why, "no memory");
    return;
  }
  limit(START_MS);
  lua_pushcfunction(me->L, prepare);
  if (lua_pcall(me->L, 0, 0, 0) || luaL_loadbufferx(me->L, src, n, "=main.lua", "t") || lua_pcall(me->L, 0, 0, 0)) failed();
  lua_settop(me->L, 0);
}

// The script's function, when it has it.
static bool begin(const char *fn, int ms) {
  if (!me || !me->L || *me->why) return false;
  limit(ms);
  if (lua_getglobal(me->L, fn) == LUA_TFUNCTION) return true;
  lua_settop(me->L, 0);
  return false;
}
static void end(int args) {
  if (lua_pcall(me->L, args, 0, 0)) failed();
  lua_settop(me->L, 0);
}
static void call(const char *fn, int n, int a, int b) {
  if (!begin(fn, CALL_MS)) return;
  lua_pushinteger(me->L, a), lua_pushinteger(me->L, b);
  lua_settop(me->L, 1 + n);
  end(n);
}
static void call_data(const char *fn, const pk_event_t *ev) {
  if (!begin(fn, CALL_MS)) return;
  lua_pushlstring(me->L, ev->data ? ev->data : "", ev->data ? ev->len : 0), lua_pushboolean(me->L, !ev->id);
  end(2);
}

static bool init(const pk_api_t *a) {
  api = real = a;
  return true;
}
static void on_event(const pk_event_t *ev) {
  me = *pk_plugins_script();
  if (me) me->base = __builtin_frame_address(0);
  api = real;
  if (me && ev->kind != PK_EV_DRAW) me->tape.whole = false;
  switch ((int)ev->kind) {
    case PK_EV_START: start(); break;
    case PK_EV_STOP:
      call("stop", 0, 0, 0);
      if (me && me->L) limit(CALL_MS), lua_close(me->L), me->L = NULL;
      if (me) real->free(me->tape.at), me->tape.at = NULL;
      break;
    case PK_EV_OPEN: call("open", 1, ev->screen, 0); break;
    case PK_EV_CLOSE: call("close", 1, ev->screen, 0); break;
    case PK_EV_DRAW:
      if (me && !*me->why) {
        if (me->tape.whole && me->tape.picture == pk_picture && me->tape.screen == ev->screen && me->tape.page == ev->id) {
          tape_play();
          break;
        }
        tape_start(ev->screen, ev->id);
        call("draw", 2, ev->screen, ev->id);
        api = real, me->tape.on = false;
        if (*me->why) me->tape.whole = false;
      }
      if (me && *me->why) api->title("LUA"), api->paragraph(PK_SIZE_BODY, api->canvas()->top + 24, 6, api->tone(PK_TONE_PAPER), me->why);
      break;
    case PK_EV_ACTION: call("press", 2, ev->id, ev->screen); break;
    case PK_EV_PAGE: call("page", 2, ev->id, ev->screen); break;
    case PK_EV_DRAG: {  // drag("start", x, y): false leaves the finger to the system; drag("move", x, y); drag("end", x, y, vx, vy)
      static const char *const WHAT[] = {"start", "move", "end"};
      int16_t speed[2] = {0, 0};
      if (ev->id > PK_DRAG_END || !begin("drag", CALL_MS)) break;
      if (ev->data && ev->len == sizeof speed) memcpy(speed, ev->data, sizeof speed);
      lua_pushstring(me->L, WHAT[ev->id]), lua_pushinteger(me->L, ev->x), lua_pushinteger(me->L, ev->y);
      lua_pushinteger(me->L, speed[0]), lua_pushinteger(me->L, speed[1]);
      if (lua_pcall(me->L, 5, 1, 0)) failed();
      else pk_script_takes = lua_isnil(me->L, -1) || lua_toboolean(me->L, -1);
      lua_settop(me->L, 0);
      break;
    }
    case PK_EV_TAP: call("tap", 2, ev->x, ev->y); break;
    case PK_EV_TIMER: call("tick", 1, ev->id, 0); break;
    case PK_EV_LANGUAGE: call("language", 0, 0, 0); break;
    case PK_EV_ANSWER: call_data("answer", ev); break;
    case PK_EV_MESSAGE: call_data("message", ev); break;
    case PK_EV_HEARD: call_data("heard", ev); break;
    case PK_EV_SAID: call_data("said", ev); break;
    case PK_EV_NOTICE:
      if (!begin("notice", CALL_MS)) break;
      lua_pushlstring(me->L, ev->data ? ev->data : "", ev->data ? ev->len : 0), lua_pushinteger(me->L, ev->id);
      end(2);
      break;
    default: break;
  }
}
const pk_plugin_t pk_script_plugin = {init, on_event};
