// The plugins' part of pockon/port.h on ESP-IDF (docs/plugins.md): the packages are read where they are in the flash,
// the code is put in the PSRAM by Espressif's ELF loader, and it runs in a task of its own, with its stack in the PSRAM
// too: no internal RAM, and a plugin that hangs or runs out of stack never takes the screen's task with it.
#include <errno.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "esp_attr.h"
#include "esp_elf.h"
#include "esp_heap_caps.h"
#include "esp_partition.h"
#include "esp_random.h"
#include "esp_system.h"
#include "freertos/FreeRTOS.h"
#include "freertos/idf_additions.h"
#include "freertos/task.h"
#include "pockon/package.h"
#include "pockon/port.h"

#define STACK (12 * 1024)

static const esp_partition_t *area(void) {
  static const esp_partition_t *p;
  if (!p) p = esp_partition_find_first(ESP_PARTITION_TYPE_DATA, ESP_PARTITION_SUBTYPE_ANY, "storage");
  return p;
}

const uint8_t *pk_port_plugin_area(size_t *size) {
  static const void *at;
  static esp_partition_mmap_handle_t map;
  if (!area()) return NULL;
  *size = area()->size;
  if (!at && esp_partition_mmap(area(), 0, area()->size, ESP_PARTITION_MMAP_DATA, &at, &map) != ESP_OK) {
    printf("UI plugins: the plugin area could not be mapped\n");
    return NULL;
  }
  return at;
}

bool pk_port_plugin_erase(size_t offset, size_t len) {
  return area() && esp_partition_erase_range(area(), offset, len) == ESP_OK;
}

uint16_t pk_port_plugin_chip(void) { return PK_CHIP_ESP32S3; }
uint32_t pk_port_random(void) { return esp_random(); }

// ---------------------------------------------------------------- the code

// What the core lends (pockon/plugin_lent.h). The compiler's own helpers have no header.
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wbuiltin-declaration-mismatch"
extern int __divdi3, __moddi3, __udivdi3, __umoddi3, __extendsfdf2, __truncdfsf2, __adddf3, __subdf3, __muldf3, __divdf3,
    __floatsidf, __floatunsidf, __floatdidf, __floatundidf, __fixdfsi, __fixunsdfsi, __fixdfdi, __ltdf2, __gtdf2,
    __nedf2, __ledf2, __gedf2, __eqdf2, __divsf3;
#pragma GCC diagnostic pop
static const struct { const char *name; const void *at; } LENT[] = {
#define PK_LENT(name) {#name, (const void *)&name},
#include "pockon/plugin_lent.h"
#undef PK_LENT
};

static uintptr_t lent(const char *name) {
  for (size_t i = 0; i < sizeof LENT / sizeof LENT[0]; i++)
    if (!strcmp(LENT[i].name, name)) return (uintptr_t)LENT[i].at;
  return 0;
}

void *pk_port_plugin_load(const uint8_t *elf, size_t size, int (**entry)(int, char **), pk_note_t *why) {
  elf_set_symbol_resolver(lent);
  esp_elf_t *e = heap_caps_calloc(1, sizeof *e, MALLOC_CAP_SPIRAM);
  if (!e || esp_elf_init(e) != 0) {
    heap_caps_free(e);
    pk_note_plain(why, TX_PLUGIN_NO_MEMORY);
    return NULL;
  }
  int r = esp_elf_relocate(e, elf, size);
  if (r != 0 || !e->entry) {
    printf("UI plugins: the code did not load (%d)\n", r);
    pk_note_plain(why, r == -ENOMEM ? TX_PLUGIN_NO_MEMORY : TX_PLUGIN_DAMAGED);
    esp_elf_deinit(e);
    heap_caps_free(e);
    return NULL;
  }
  *entry = (int (*)(int, char **))e->entry;
  return e;
}

void pk_port_plugin_unload(void *code) {
  esp_elf_deinit(code);
  heap_caps_free(code);
}

// ---------------------------------------------------------------- running it, under watch

// Whose code runs now, in a memory that a restart keeps: if the gadget breaks meanwhile, the next start knows.
#define INSIDE 0x504B494Eu
static RTC_NOINIT_ATTR struct { uint32_t mark; char id[24]; } inside;

static struct { void (*fn)(void *); void *arg; } job;
static TaskHandle_t runner, waiter;

static void run(void *arg) {
  (void)arg;
  for (;;) {
    ulTaskNotifyTake(pdTRUE, portMAX_DELAY);
    job.fn(job.arg);
    xTaskNotifyGive(waiter);
  }
}

bool pk_port_plugin_run(void (*fn)(void *), void *arg, uint32_t ms, const char *id) {
  waiter = xTaskGetCurrentTaskHandle();
  // On the screen's core and with its priority: one that hangs shares the core with the wait, which still ends in time.
  if (!runner && xTaskCreatePinnedToCoreWithCaps(run, "plugin", STACK, NULL, uxTaskPriorityGet(NULL), &runner,
                                                 xPortGetCoreID(), MALLOC_CAP_SPIRAM) != pdPASS) {
    printf("UI plugins: no memory for their task\n");
    return false;
  }
  job.fn = fn, job.arg = arg;
  snprintf(inside.id, sizeof inside.id, "%s", id);
  inside.mark = INSIDE;
  xTaskNotifyGive(runner);
  bool ok = ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS(ms)) != 0;
  inside.mark = 0;
  if (!ok) printf("UI plugins: %s did not return in %lu ms\n", id, (unsigned long)ms);
  return ok;
}

bool pk_port_plugin_crashed(char *id, size_t len) {
  esp_reset_reason_t r = esp_reset_reason();
  bool broke = inside.mark == INSIDE && (r == ESP_RST_PANIC || r == ESP_RST_INT_WDT || r == ESP_RST_TASK_WDT || r == ESP_RST_WDT);
  if (broke) inside.id[sizeof inside.id - 1] = 0, snprintf(id, len, "%s", inside.id);
  inside.mark = 0;
  return broke;
}
