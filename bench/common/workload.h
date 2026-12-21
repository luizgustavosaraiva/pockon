// The workload measured by the bench: the same code runs compiled into the firmware (the equivalent of a plugin run
// from flash) and loaded as an ELF in PSRAM. It draws a 240x240 RGB565 frame, like a plugin screen.
#pragma once
#include <stdint.h>

typedef struct {
  void (*fill)(uint16_t *fb, int x, int y, int w, int h, uint16_t c);  // call back into the core (boundary)
} bench_api_t;

typedef struct {
  const bench_api_t *api;
  uint32_t (*frame)(const bench_api_t *api, uint16_t *fb, uint32_t n);  // the plugin hands its function back here
  uint32_t (*compute)(uint32_t n);  // CPU and rodata tables only, without touching the frame
  void (*hang)(void);               // a faulty plugin: never returns (safe mode test)
} bench_io_t;

uint32_t bench_frame(const bench_api_t *api, uint16_t *fb, uint32_t n);
uint32_t bench_compute(uint32_t n);
