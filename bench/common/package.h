// The plugin package in the "plugin" partition: this header followed right away by the client's ELF.
// The core checks the magic, the size and the CRC before loading: an empty or half-written partition doesn't run.
#pragma once
#include <stdint.h>

#define PACKAGE_MAGIC 0x4C504B50u  // "PKPL"
#define PACKAGE_VERSION 1

typedef struct {
  uint32_t magic;
  uint16_t version;  // of the package format
  uint16_t abi;      // of the core API the plugin expects (client_api_t)
  uint32_t size;     // bytes of ELF
  uint32_t crc32;    // of the ELF (esp_rom_crc32_le with seed 0, same as zlib.crc32)
  char name[32];     // the client, to show on screen
} package_t;
