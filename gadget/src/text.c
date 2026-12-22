// The gadget's language and its texts (pockon/text.h).
#include "pockon/text.h"

#include <stdio.h>
#include <string.h>

// Read by the screen's task, the link's and the Wi-Fi's; one byte. Portuguese until a person picks: the gadgets from
// before there was a choice speak it.
static volatile uint8_t language = PK_LANG_PT_BR;

static const char *in(pk_lang_t lang, unsigned id) { return pk_texts[lang][id < TX_COUNT ? id : TX_NONE]; }

pk_lang_t pk_language(void) { return (pk_lang_t)language; }

void pk_set_language(int lang) {
  if (lang >= 0 && lang < PK_LANGS) language = (uint8_t)lang;
}

const char *pk_t(pk_tx_t id) { return in(pk_language(), id); }

// Adds `s` at `at`, up to what fits; returns the new end. Nothing goes in after a cut: the rest is spent.
static size_t add(char *out, size_t len, size_t at, const char *s, size_t n) {
  size_t room = len - 1 - at;
  if (n > room) {
    n = room;
    while (n && ((unsigned char)s[n] & 0xC0) == 0x80) n--;  // not half a character
    memcpy(out + at, s, n);
    memset(out + at + n, 0, len - at - n);
    return len - 1;
  }
  memcpy(out + at, s, n);
  out[at + n] = 0;
  return at + n;
}

static const char *say(pk_lang_t lang, char *out, size_t len, unsigned id, const char *const *values, int n) {
  size_t at = 0;
  out[0] = 0;
  for (const char *s = in(lang, id); *s;) {
    size_t plain = 0;
    while ((unsigned char)s[plain] >= ' ' || s[plain] == '\n') plain++;
    at = add(out, len, at, s, plain);
    s += plain;
    if (!*s) break;
    int value = *s++ - 1;  // a placeholder: its place among the values
    if (value < n && values[value]) at = add(out, len, at, values[value], strlen(values[value]));
  }
  return out;
}

const char *pk_say_(char *out, size_t len, pk_tx_t id, const char *const *values, int n) {
  return say(pk_language(), out, len, id, values, n);
}

void pk_note_plain(pk_note_t *note, pk_tx_t id) {
  memset(note, 0, sizeof *note);
  note->id = (uint16_t)id;
}

void pk_note_(pk_note_t *note, pk_tx_t id, const char *const *values, int n) {
  pk_note_t made;  // a value may be in the note it goes to
  pk_note_plain(&made, id);
  size_t at = 0;
  for (int i = 0; i < n && at < sizeof made.values - 1; i++)
    at = add(made.values, sizeof made.values, at, values[i], strlen(values[i])) + 1;
  *note = made;
}

const char *pk_note_words_in(pk_lang_t lang, const pk_note_t *note, char *out, size_t len) {
  const char *values[8];
  int n = 0;
  for (size_t at = 0; at < sizeof note->values && n < 8; at += strlen(note->values + at) + 1) values[n++] = note->values + at;
  say(lang, out, len, note->id, values, n);
  if (note->then) {
    const char *then = in(lang, note->then);
    add(out, len, add(out, len, strlen(out), " ", 1), then, strlen(then));
  }
  return out;
}

const char *pk_note_words(const pk_note_t *note, char *out, size_t len) {
  return pk_note_words_in(pk_language(), note, out, len);
}

const char *pk_num(char out[12], int n) {
  snprintf(out, 12, "%d", n);
  return out;
}
