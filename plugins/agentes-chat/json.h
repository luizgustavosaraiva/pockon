// SPDX-License-Identifier: AGPL-3.0-only (see this folder's LICENSE and the repository's NOTICE)
// Reading the platform's JSON where it is, without memory of its own. A value is the place where it starts; NULL when
// there is none, and everything takes NULL.
#pragma once
#include <stdbool.h>
#include <stddef.h>

const char *json_get(const char *object, const char *key);
const char *json_first(const char *array);      // of an array; NULL when it is empty
const char *json_next(const char *value);       // the one after it in the same array
bool json_is(const char *value, const char *text);  // a string that is exactly this
bool json_true(const char *value);
// A string as UTF-8, or a number or word as it is written. What does not fit is left out, whole characters at a time.
// Returns the length; 0 when it is neither.
size_t json_text(const char *value, char *out, size_t room);
// `text` as it goes between quotes. Stops before what does not fit in `room`. Returns the length.
size_t json_quote(char *out, size_t room, const char *text);
