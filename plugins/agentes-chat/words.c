// SPDX-License-Identifier: AGPL-3.0-only (see this folder's LICENSE and the repository's NOTICE)
#include "words.h"

#include <string.h>

#include "scene.h"

// How many bytes of `s` are a picture: an emoji, or what joins and colours them. No font of the gadget has them, and a
// voice would read out their names.
static size_t picture(const char *s) {
  const unsigned char *c = (const unsigned char *)s;
  if (c[0] == 0xF0 && c[1] == 0x9F && c[2] && c[3]) return 4;                             // U+1F000 to U+1FFFF
  if (c[0] == 0xF3 && c[1] == 0xA0 && c[2] && c[3]) return 4;                             // the tags of a flag
  if (c[0] == 0xE2 && c[1] >= 0x98 && c[1] <= 0x9E && c[2]) return 3;                     // U+2600 to U+27BF
  if (c[0] == 0xE2 && c[1] == 0xAC && c[2]) return 3;                                     // the squares and stars
  if (c[0] == 0xE2 && c[1] == 0x80 && c[2] == 0x8D) return 3;                             // the joiner
  if (c[0] == 0xE2 && c[1] == 0x83 && c[2] == 0xA3) return 3;                             // the key around a number
  if (c[0] == 0xEF && c[1] == 0xB8 && c[2] == 0x8F) return 3;                             // "in colours"
  return 0;
}

void words_plain(char *t) {
  char *o = t;
  bool start = true;
  for (const char *c = t; *c;) {
    size_t gone = picture(c);
    if (gone) {
      c += gone;
      if (!picture(c) && (o == t || o[-1] == ' ' || o[-1] == '\n'))  // nor its space
        while (*c == ' ') c++;
      if (o > t && o[-1] == ' ' && *c && strchr(".,!?:;)", *c)) o--;
      continue;
    }
    if (start) {
      const char *l = c;
      while (*l == ' ') l++;
      if (!strncmp(l, "```", 3)) {  // the fence's own line
        while (*l && *l != '\n') l++;
        c = *l ? l + 1 : l;
        continue;
      }
      while (*l == '#' || *l == '>') l++;
      if (l != c && *l == ' ') c = l + 1;
      if ((*c == '-' || *c == '*' || *c == '+') && c[1] == ' ') memmove(o, "- ", 2), o += 2, c += 2;
      start = false;
      continue;
    }
    if (*c == '\n') {
      start = true;
      if (o == t || (o - t > 1 && o[-1] == '\n')) c++;  // no empty lines: the screen is small
      else *o++ = *c++;
      continue;
    }
    if (*c == '*' || *c == '`' || (*c == '_' && c[1] == '_') || (*c == '~' && c[1] == '~')) {
      c += *c == '_' || *c == '~' ? 2 : 1;
      continue;
    }
    if (*c == '[') {  // [words](address)
      const char *end = strchr(c, ']');
      const char *close = end && end[1] == '(' ? strchr(end, ')') : NULL;
      const char *line = strchr(c, '\n');
      if (close && (!line || line > close)) {
        memmove(o, c + 1, (size_t)(end - c - 1)), o += end - c - 1, c = close + 1;
        continue;
      }
    }
    *o++ = *c++;
  }
  while (o > t && (o[-1] == '\n' || o[-1] == ' ')) o--;
  *o = 0;
}

static size_t whole(const char *s, size_t n) {  // not in the middle of a character
  while (n && ((unsigned char)s[n] & 0xC0) == 0x80) n--;
  return n;
}

static int width_of(pk_size_t size, const char *s, size_t n) {
  char line[256];
  n = whole(s, n < sizeof line - 1 ? n : sizeof line - 1);
  memcpy(line, s, n), line[n] = 0;
  return api->text_width(size, line);
}

void words_cut(words_t *w, pk_size_t size, int16_t width) {
  w->n = 0, w->whole = true, w->width = width, w->size = size;
  uint8_t tone = 0;
  bool start = true;
  for (const char *c = w->s; c && *c;) {
    if (w->n == LINES) {
      w->whole = false;
      return;
    }
    if (start) tone = *c == '\1' || *c == '\2' ? (uint8_t)*c : 0, c += tone > 0;
    size_t all = 0, good = 0;
    while (c[all] && c[all] != '\n' && all < 200) all++;
    all = c[all] && c[all] != '\n' ? whole(c, all) : all;
    if (width_of(size, c, all) <= width) {
      good = all;
      if (c[all] && c[all] != '\n')
        while (good && c[good - 1] != ' ') good--;
    } else {
      for (size_t i = 1; i <= all; i++) {  // word by word
        if (i < all && c[i] != ' ') continue;
        if (width_of(size, c, i) > width) break;
        good = i;
      }
    }
    if (!good) {  // one word longer than the line, as an address: cut where it ends
      size_t low = 1, high = all;
      while (low < high) {
        size_t mid = (low + high + 1) / 2;
        if (width_of(size, c, mid) <= width) low = mid;
        else high = mid - 1;
      }
      good = whole(c, low);
      if (!good)
        for (good = 1; ((unsigned char)c[good] & 0xC0) == 0x80;) good++;
    }
    size_t shown = good;
    while (shown && c[shown - 1] == ' ') shown--;
    w->from[w->n] = (uint16_t)(c - w->s), w->len[w->n] = (uint8_t)shown, w->tone[w->n] = tone, w->n++;
    c += good, start = *c == '\n';
    if (start) c++;
    else
      while (*c == ' ') c++;
  }
}

void words_line(const words_t *w, int i, char *out, size_t room) {
  size_t n = i < w->n ? w->len[i] : 0;
  if (n > room - 1) n = whole(w->s + w->from[i], room - 1);
  if (n) memcpy(out, w->s + w->from[i], n);
  out[n] = 0;
}

const char *words_fit(char *out, size_t room, pk_size_t size, int16_t width, const char *text) {
  size_t n = strlen(text);
  if (n < room && api->text_width(size, text) <= width) return memcpy(out, text, n + 1), out;
  if (n > room - 4) n = whole(text, room - 4);
  do {
    n = whole(text, n ? n - 1 : 0);
    while (n && text[n - 1] == ' ') n--;
    memcpy(out, text, n), memcpy(out + n, "…", sizeof "…");
  } while (n && api->text_width(size, out) > width);
  return out;
}

const char *words_mood(const char *text) {
  static const struct { const char *mood, *signs[7]; } MOODS[] = {
      {"celebrate", {"🎉", "🥳", "🎊", "🏆", "🚀"}}, {"love", {"❤", "😍", "🥰", "💜", "💙", "😘"}}, {"deal", {"🤝", "👍", "👌"}},
      {"wow", {"😮", "😲", "🤯", "😱"}}, {"dizzy", {"😵", "🥴", "😅", "😮‍💨"}}, {"wave", {"👋", "🙋"}}};
  const char *first = NULL, *mood = NULL;
  for (size_t i = 0; i < sizeof MOODS / sizeof *MOODS; i++)
    for (int k = 0; k < 7 && MOODS[i].signs[k]; k++) {
      const char *at = strstr(text, MOODS[i].signs[k]);
      if (at && (!first || at < first)) first = at, mood = MOODS[i].mood;
    }
  return mood;
}
