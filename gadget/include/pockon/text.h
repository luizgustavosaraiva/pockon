// Every text the core shows, in the gadget's language (docs/languages.md). The texts are in gadget/translations/, one
// file a language; tools/translations.py makes the ids and the tables, which stay in the flash.
#pragma once
#include <stddef.h>
#include <stdint.h>

#include "pockon/text_ids.h"

extern const char *const pk_texts[PK_LANGS][TX_COUNT];
extern const char *const pk_language_codes[PK_LANGS];  // "en", "pt-BR"

pk_lang_t pk_language(void);
void pk_set_language(int lang);  // a number that is no language changes nothing; from here on every text is in it

const char *pk_t(pk_tx_t id);

// A text with values: pk_say(buf, sizeof buf, TX_DATE, "Sat", "December", "20"). The values go in the order the
// English text has them; their number is checked when compiling. Cut at a whole character when it does not fit; returns
// `out`.
#define pk_say(out, len, id, ...) pk_say_(out, len, id, PK_VALUES(id, __VA_ARGS__))

// A text kept to be shown later, as its id and values and not as words: it is always in the language of who reads it.
// `then`: a text after it, or TX_NONE.
#define PK_NOTE_ROOM 80
typedef struct {
  uint16_t id, then;
  char values[PK_NOTE_ROOM];  // one after the other, each with its end
} pk_note_t;

#define pk_note(note, id, ...) pk_note_(note, id, PK_VALUES(id, __VA_ARGS__))
void pk_note_plain(pk_note_t *note, pk_tx_t id);  // a text without values; TX_NONE for no text
const char *pk_note_words(const pk_note_t *note, char *out, size_t len);
const char *pk_note_words_in(pk_lang_t lang, const pk_note_t *note, char *out, size_t len);  // the logs are in English

// A number as a value.
#define PK_NUM(n) pk_num((char[12]){0}, n)
const char *pk_num(char out[12], int n);

#define PK_VALUES(id, ...) \
  (const char *const[]){__VA_ARGS__}, \
      (int)(sizeof(char[sizeof((const char *const[]){__VA_ARGS__}) / sizeof(char *) == id##_N ? 1 : -1]) * id##_N)
const char *pk_say_(char *out, size_t len, pk_tx_t id, const char *const *values, int n);
void pk_note_(pk_note_t *note, pk_tx_t id, const char *const *values, int n);
