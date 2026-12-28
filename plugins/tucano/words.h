// SPDX-License-Identifier: Apache-2.0
// Long texts: what an agent writes, brought to what the gadget shows and says, and cut in lines.
#pragma once
#include "pockon/plugin.h"

#define LINES 220
typedef struct {
  char *s;                 // the plugin's memory; a paragraph that starts with '\1' is a quieter one, with '\2' one in yellow, '\3' in orange
  int n;
  bool whole;              // all of it is in the lines
  int16_t width;           // units it was cut for
  pk_size_t size;
  uint16_t from[LINES];
  uint8_t len[LINES];
  uint8_t tone[LINES];     // 0, or the mark its paragraph starts with
} words_t;

void words_plain(char *text);  // its Markdown taken off, in place
void words_cut(words_t *w, pk_size_t size, int16_t width);
void words_line(const words_t *w, int i, char *out, size_t room);
// As much of `text` as fits in `width`, with "…" when it is not all of it.
const char *words_fit(char *out, size_t room, pk_size_t size, int16_t width, const char *text);
bool words_glad(const char *text);  // its emoji are of who is happy
