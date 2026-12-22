// SHA-256 (FIPS 180-4), to check what is downloaded against its published hash, and for signatures. Small and portable:
// the core does not depend on a board's crypto library.
#pragma once
#include <stddef.h>
#include <stdint.h>

typedef struct {
  uint32_t h[8];
  uint64_t bytes;
  uint8_t block[64];
  size_t used;
} pk_sha256_t;

void pk_sha256_init(pk_sha256_t *s);
void pk_sha256_update(pk_sha256_t *s, const void *data, size_t len);
void pk_sha256_raw(pk_sha256_t *s, uint8_t out[32]);  // finishes
void pk_sha256_hex(pk_sha256_t *s, char out[65]);  // finishes: 64 lowercase hex digits and a NUL
