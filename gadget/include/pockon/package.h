// A plugin's package, <id>.pockon (docs/plugin-package.md): one file, read where it is in the flash. tools/plugin.py
// writes it with the same layout. Numbers are little-endian; names end in a zero.
//
// The plugin area holds packages one after the other, each starting on a 64 KB step. An empty step is free. The head is
// written last, so a package that did not arrive whole is not there.
#pragma once
#include <stdint.h>

#define PK_PACKAGE_MAGIC 0x4E4F4B50u  // "PKON"
#define PK_PACKAGE_FORMAT 1
#define PK_PACKAGE_STEP 0x10000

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
  char name[32];  // when its translations have no "name"
} pk_package_t;

typedef enum { PK_PART_CODE = 1, PK_PART_TEXT, PK_PART_ICON, PK_PART_ASSET } pk_part_kind_t;

typedef struct {
  uint32_t kind;
  char name[28];  // TEXT: the language; ASSET: the file
  uint32_t offset, size, crc;
} pk_part_t;

_Static_assert(sizeof(pk_package_t) == 96 && sizeof(pk_part_t) == 44, "as tools/plugin.py writes them");
// CODE: the ELF. TEXT: key, zero, text, zero, again and again. ICON: 16 rows of 16 letters, as design/icons.py.
