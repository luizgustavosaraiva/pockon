// Plugin bench: measures the same frame compiled into the firmware (equivalent to running from flash) and loaded as
// an ELF in PSRAM, with and without memory traffic on the other core. Results on serial, one JSON line per measure.
#include <stdio.h>
#include <string.h>
#include "esp_elf.h"
#include "esp_heap_caps.h"
#include "esp_attr.h"
#include "esp_system.h"
#include "esp_task_wdt.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "workload.h"

extern const uint8_t elf_start[] asm("_binary_plugin_app_elf_start");
extern const uint8_t elf_end[] asm("_binary_plugin_app_elf_end");

static void core_fill(uint16_t *fb, int x, int y, int w, int h, uint16_t c) {
  for (int j = y; j < y + h && j < 240; j++)
    for (int i = x; i < x + w && i < 240; i++) fb[j * 240 + i] = c;
}
static const bench_api_t api = {.fill = core_fill};

static volatile bool traffic_on;
static void traffic(void *arg) {  // simulates screen and audio touching PSRAM on the other core
  uint8_t *a = heap_caps_malloc(64 * 1024, MALLOC_CAP_SPIRAM), *b = heap_caps_malloc(64 * 1024, MALLOC_CAP_SPIRAM);
  for (;;) {
    if (traffic_on) memcpy(a, b, 64 * 1024); else vTaskDelay(1);
    taskYIELD();
  }
}

// Survives a reset (not a power loss): says whether the last boot died inside the plugin.
static RTC_NOINIT_ATTR uint32_t inside_plugin;
#define MARK 0x504B504Cu

static size_t free_internal(void) { return heap_caps_get_free_size(MALLOC_CAP_INTERNAL); }
static size_t free_psram(void) { return heap_caps_get_free_size(MALLOC_CAP_SPIRAM); }

static void measure_compute(const char *name, uint32_t (*compute)(uint32_t)) {
  for (uint32_t n = 0; n < 3; n++) compute(n);
  uint32_t sum = 0;
  int64_t t0 = esp_timer_get_time();
  for (uint32_t n = 0; n < 200; n++) sum ^= compute(n);
  int64_t total = esp_timer_get_time() - t0;
  printf("BENCH {\"measure\":\"%s_compute\",\"traffic\":%s,\"us_per_round\":%lld,\"sum\":%lu}\n", name,
         traffic_on ? "true" : "false", total / 200, (unsigned long)sum);
}

static void measure(const char *name, uint32_t (*frame)(const bench_api_t *, uint16_t *, uint32_t), uint16_t *fb) {
  for (uint32_t n = 0; n < 5; n++) frame(&api, fb, n);  // warms the cache
  int64_t worst = 0, t0 = esp_timer_get_time();
  uint32_t sum = 0;
  for (uint32_t n = 0; n < 300; n++) {
    int64_t a = esp_timer_get_time();
    sum ^= frame(&api, fb, n);
    int64_t d = esp_timer_get_time() - a;
    if (d > worst) worst = d;
  }
  int64_t total = esp_timer_get_time() - t0;
  printf("BENCH {\"measure\":\"%s\",\"traffic\":%s,\"us_per_frame\":%lld,\"us_worst\":%lld,\"sum\":%lu}\n", name,
         traffic_on ? "true" : "false", total / 300, worst, (unsigned long)sum);
}

void app_main(void) {
  vTaskDelay(pdMS_TO_TICKS(1500));
  esp_reset_reason_t reason = esp_reset_reason();
  if (inside_plugin == MARK) {
    inside_plugin = 0;
    printf("BENCH {\"safe_mode\":true,\"reset_reason\":%d,\"screen\":\"The plugin hung and was turned off. Update or change the client.\"}\n", (int)reason);
    printf("BENCH {\"done\":true}\n");
    return;
  }
  uint16_t *fb = heap_caps_malloc(240 * 240 * 2, MALLOC_CAP_SPIRAM);
  xTaskCreatePinnedToCore(traffic, "traffic", 4096, NULL, 5, NULL, 1);  // the other core (app_main runs on 0)
  printf("BENCH {\"start\":true,\"internal_free\":%u,\"psram_free\":%u,\"elf_bytes\":%u}\n", (unsigned)free_internal(),
         (unsigned)free_psram(), (unsigned)(elf_end - elf_start));

  for (int t = 0; t < 2; t++) {
    traffic_on = t;
    measure("in_firmware", bench_frame, fb);
    measure_compute("in_firmware", bench_compute);
  }

  size_t i0 = free_internal(), p0 = free_psram();
  int64_t c0 = esp_timer_get_time();
  esp_elf_t elf;
  esp_elf_init(&elf);
  int r = esp_elf_relocate(&elf, elf_start, elf_end - elf_start);
  bench_io_t io = {.api = &api};
  char *argv[] = {(char *)&io};
  if (r == 0) r = esp_elf_request(&elf, 0, 1, argv);
  int64_t load = esp_timer_get_time() - c0;
  printf("BENCH {\"load_ok\":%s,\"load_us\":%lld,\"internal_used\":%d,\"psram_used\":%d,\"function\":\"%p\"}\n",
         r == 0 && io.frame && io.compute ? "true" : "false", load, (int)(i0 - free_internal()), (int)(p0 - free_psram()),
         (void *)io.frame);
  if (r != 0 || !io.frame) return;

  for (int t = 0; t < 2; t++) {
    traffic_on = t;
    measure("elf_psram", io.frame, fb);
    measure_compute("elf_psram", io.compute);
  }
  traffic_on = false;
  // Safe mode: the core watches the plugin with the watchdog; if it doesn't return in 3 s, the gadget restarts without it.
  esp_task_wdt_config_t cfg = {.timeout_ms = 3000, .idle_core_mask = 0, .trigger_panic = true};
  esp_task_wdt_reconfigure(&cfg);
  esp_task_wdt_add(NULL);
  printf("BENCH {\"hang\":\"calling the faulty plugin\",\"t_us\":%lld}\n", esp_timer_get_time());
  fflush(stdout);
  inside_plugin = MARK;
  io.hang();
  inside_plugin = 0;
  esp_elf_deinit(&elf);
  printf("BENCH {\"done\":true,\"internal_free\":%u,\"psram_free\":%u}\n", (unsigned)free_internal(), (unsigned)free_psram());
}
