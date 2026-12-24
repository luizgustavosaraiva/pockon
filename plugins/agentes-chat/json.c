// SPDX-License-Identifier: AGPL-3.0-only (see this folder's LICENSE and the repository's NOTICE)
#include "json.h"

#include <stdint.h>
#include <string.h>

#define DEEP 16

static const char *space(const char *p) {
  while (*p == ' ' || *p == '\n' || *p == '\r' || *p == '\t') p++;
  return p;
}

// Past a string that starts at `p`; NULL when it does not end.
static const char *past_string(const char *p) {
  for (p++; *p && *p != '"'; p++)
    if (*p == '\\' && !*++p) return NULL;
  return *p ? p + 1 : NULL;
}

// Past any value.
static const char *past(const char *p) {
  int deep = 0;
  do {
    p = space(p);
    if (!*p) return NULL;
    if (*p == '"') {
      if (!(p = past_string(p))) return NULL;
    } else if (*p == '{' || *p == '[') {
      if (++deep > DEEP) return NULL;
      p++;
    } else if (*p == '}' || *p == ']') {
      if (--deep < 0) return NULL;
      p++;
    } else if (*p == ',' || *p == ':') {
      if (!deep) return NULL;
      p++;
    } else {
      while (*p && !strchr(",:]} \n\r\t", *p)) p++;
    }
  } while (deep);
  return p;
}

const char *json_get(const char *o, const char *key) {
  if (!o || *(o = space(o)) != '{') return NULL;
  size_t n = strlen(key);
  for (o = space(o + 1); *o == '"';) {
    const char *name = o + 1, *end = past_string(o);
    if (!end || *(o = space(end)) != ':') return NULL;
    o = space(o + 1);
    if ((size_t)(end - 1 - name) == n && !memcmp(name, key, n)) return *o ? o : NULL;
    if (!(o = past(o)) || *(o = space(o)) != ',') return NULL;
    o = space(o + 1);
  }
  return NULL;
}

const char *json_first(const char *a) {
  if (!a || *(a = space(a)) != '[') return NULL;
  a = space(a + 1);
  return *a && *a != ']' ? a : NULL;
}

const char *json_next(const char *v) {
  if (!v || !(v = past(v)) || *(v = space(v)) != ',') return NULL;
  v = space(v + 1);
  return *v ? v : NULL;
}

bool json_true(const char *v) { return v && !strncmp(v, "true", 4); }

static int hex4(const char *p) {
  int v = 0;
  for (int i = 0; i < 4; i++) {
    char c = p[i];
    int d = c >= '0' && c <= '9' ? c - '0' : c >= 'a' && c <= 'f' ? c - 'a' + 10 : c >= 'A' && c <= 'F' ? c - 'A' + 10 : -1;
    if (d < 0) return -1;
    v = v << 4 | d;
  }
  return v;
}

static size_t utf8(uint32_t cp, char out[4]) {
  if (cp < 0x80) return out[0] = (char)cp, 1;
  if (cp < 0x800) return out[0] = (char)(0xC0 | cp >> 6), out[1] = (char)(0x80 | (cp & 63)), 2;
  if (cp < 0x10000) return out[0] = (char)(0xE0 | cp >> 12), out[1] = (char)(0x80 | (cp >> 6 & 63)), out[2] = (char)(0x80 | (cp & 63)), 3;
  return out[0] = (char)(0xF0 | cp >> 18), out[1] = (char)(0x80 | (cp >> 12 & 63)), out[2] = (char)(0x80 | (cp >> 6 & 63)),
         out[3] = (char)(0x80 | (cp & 63)), 4;
}

size_t json_text(const char *v, char *out, size_t room) {
  size_t n = 0;
  if (!room) return 0;
  out[0] = 0;
  if (!v || *v == '{' || *v == '[') return 0;
  if (*v != '"') {
    while (*v && !strchr(",]} \n\r\t", *v) && n + 1 < room) out[n++] = *v++;
    return out[n] = 0, n;
  }
  for (v++; *v && *v != '"';) {
    char one[4];
    size_t len = 1;
    one[0] = *v;
    if (*v == '\\') {
      char c = v[1];
      if (!c) break;
      v += 2;
      if (c == 'u') {
        int cp = hex4(v);
        if (cp < 0) break;
        v += 4;
        if (cp >= 0xD800 && cp < 0xDC00 && v[0] == '\\' && v[1] == 'u') {
          int low = hex4(v + 2);
          if (low >= 0xDC00 && low < 0xE000) cp = 0x10000 + ((cp - 0xD800) << 10) + (low - 0xDC00), v += 6;
        }
        if (!cp || (cp >= 0xD800 && cp < 0xE000)) continue;  // half a character
        len = utf8((uint32_t)cp, one);
      } else {
        one[0] = c == 'n' ? '\n' : c == 't' ? '\t' : c == 'r' ? '\r' : c == 'b' || c == 'f' ? ' ' : c;
      }
    } else {
      unsigned char c = (unsigned char)*v;
      len = c < 0xC0 ? 1 : c < 0xE0 ? 2 : c < 0xF0 ? 3 : 4;
      for (size_t i = 1; i < len; i++) {
        if ((v[i] & 0xC0) != 0x80) len = i;
        else one[i] = v[i];
      }
      v += len;
    }
    if (n + len + 1 > room) break;
    memcpy(out + n, one, len), n += len;
  }
  return out[n] = 0, n;
}

bool json_is(const char *v, const char *text) {
  size_t n = strlen(text);
  return v && *v == '"' && !strncmp(v + 1, text, n) && v[1 + n] == '"';
}

size_t json_quote(char *out, size_t room, const char *text) {
  static const char HEX[] = "0123456789abcdef";
  size_t n = 0;
  if (!room) return 0;
  while (*text) {
    unsigned char c = (unsigned char)*text;
    char one[6];
    size_t from = c < 0xC0 ? 1 : c < 0xE0 ? 2 : c < 0xF0 ? 3 : 4, len = 0;
    if (c == '"' || c == '\\') {
      one[len++] = '\\', one[len++] = (char)c;
    } else if (c < 0x20) {
      memcpy(one, "\\u00", 4), one[4] = HEX[c >> 4], one[5] = HEX[c & 15], len = 6;
    } else {
      while (len < from && text[len]) one[len] = text[len], len++;
      from = len;
    }
    if (n + len + 1 > room) break;
    memcpy(out + n, one, len), n += len, text += from;
  }
  return out[n] = 0, n;
}
