// SPDX-License-Identifier: Apache-2.0
// A plugin's package, <id>.pockon (docs/plugin-package.md): one file, read where it is in the flash. tools/plugin.py
// writes it with the same layout. Numbers are little-endian; names end in a zero.
//
// The plugin area holds packages, each starting on a 4 KB step; what is between them is free. The head is written last,
// so a package that did not arrive whole is not there. No step inside a package may start as a head does: it would come
// up as a package once the one around it is gone.
#pragma once
#include <stdint.h>

#define PK_PACKAGE_MAGIC 0x4E4F4B50u  // "PKON"
#define PK_PACKAGE_FORMAT 2
#define PK_PACKAGE_STEP 4096

#define PK_CHIP_ESP32S3 9
#define PK_CHIP_HOST 0xFFFF  // the simulator

typedef struct {
  uint32_t magic;
  uint16_t format, entries;
  uint32_t size;  // of the whole package
  uint32_t crc;   // CRC-32 of the head, with this as 0, and of the entries' table after it
  uint16_t api_major, api_minor;
  uint16_t chip, ram_kb;
  char id[24], version[16];
  char name[32];    // when its translations have no "name"
  char author[28];
  uint32_t tail;    // what comes after `size`: the signature (pk_signature_t), or 0
} pk_package_t;

typedef enum { PK_PART_CODE = 1, PK_PART_TEXT, PK_PART_ICON, PK_PART_ASSET, PK_PART_PERMISSION,
               PK_PART_CONNECT, PK_PART_PICTURE, PK_PART_TRANSLATOR /* only the service runs it */ } pk_part_kind_t;

typedef struct {
  uint32_t kind;
  char name[28];  // TEXT: the language; ASSET: the file; PERMISSION: which (pockon/permissions.h);
                  // PICTURE: "gadget" or "png"
  uint32_t offset, size, crc;
} pk_part_t;

// Over the SHA-256 of the package's `size` bytes, with ECDSA P-256 (docs/plugin-package.md, Signature).
#define PK_SIGNATURE_MAGIC 0x47534B50u  // "PKSG"
typedef struct {
  uint32_t magic, reserved;
  uint8_t key[8];  // the first bytes of the public key
  uint8_t rs[64];
} pk_signature_t;

_Static_assert(sizeof(pk_signature_t) == 80, "as tools/plugin.py writes it");
_Static_assert(sizeof(pk_package_t) == 128 && sizeof(pk_part_t) == 44, "as tools/plugin.py writes them");
// CODE: the ELF. TEXT: key, zero, text, zero, again and again. ICON: 16 rows of 16 letters, as design/icons.py. PERMISSION: empty, its name says it.
// CONNECT: where its platform is, in JSON, for the service only (docs/connecting-a-platform.md).
// PICTURE: the icon as a picture, square: "gadget", its width and height (2 bytes each) and its RGB565 pixels; "png", the
// same for the service and the dashboard.
