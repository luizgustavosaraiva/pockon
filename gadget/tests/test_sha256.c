// pk_sha256 against the FIPS 180-4 examples and a long input fed in odd pieces.
#include <stdio.h>
#include <string.h>

#include "pockon/sha256.h"

static int check(const char *name, const void *data, size_t len, size_t piece, const char *want) {
  pk_sha256_t s;
  pk_sha256_init(&s);
  for (size_t i = 0; i < len; i += piece) pk_sha256_update(&s, (const char *)data + i, len - i < piece ? len - i : piece);
  char got[65];
  pk_sha256_hex(&s, got);
  if (strcmp(got, want)) return printf("FAIL %s: %s\n", name, got), 1;
  printf("ok   %s\n", name);
  return 0;
}

int main(void) {
  static char million[1000000];
  memset(million, 'a', sizeof million);
  const char *two = "abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq";
  return check("empty", "", 0, 1, "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855") +
         check("abc", "abc", 3, 1, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad") +
         check("two blocks", two, strlen(two), 7, "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1") +
         check("a million a, in pieces of 977", million, sizeof million, 977,
               "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0");
}
