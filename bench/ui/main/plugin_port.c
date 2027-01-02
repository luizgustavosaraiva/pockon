// The plugins' part of pockon/port.h on ESP-IDF (docs/plugins.md): the packages are read where they are in the flash,
// the code is put in the PSRAM by Espressif's ELF loader, and it runs in a task of its own, with its stack in the PSRAM
// too: no internal RAM, and a plugin that hangs or runs out of stack never takes the screen's task with it.
#include <errno.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "flash.h"
#include "esp_attr.h"
#include "esp_elf.h"
#include "esp_heap_caps.h"
#include "esp_partition.h"
#include "esp_pm.h"
#include "esp_random.h"
#include "esp_system.h"
#include "freertos/FreeRTOS.h"
#include "freertos/idf_additions.h"
#include "freertos/task.h"
#include "pockon/package.h"
#include "pockon/port.h"
#include "psa/crypto.h"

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

typedef struct { const esp_partition_t *part; size_t offset, len; const void *data; bool ok; } change_t;  // no data: erase
static void change_now(void *arg) {
  change_t *c = arg;
  c->ok = (c->data ? esp_partition_write(c->part, c->offset, c->data, c->len) : esp_partition_erase_range(c->part, c->offset, c->len)) == ESP_OK;
}
static bool change(const esp_partition_t *part, size_t offset, const void *data, size_t len) {
  change_t c = {part, offset, len, data, false};
  if (part) flash_do(change_now, &c);
  return c.ok;
}

bool pk_port_plugin_erase(size_t offset, size_t len) { return change(area(), offset, NULL, len); }
bool pk_port_plugin_write(size_t offset, const void *data, size_t len) { return change(area(), offset, data, len); }

// The partition named "plugin" is left from the first tests of plugins, and the table never changes on a gadget out there:
// it is the recorder's now.
static const esp_partition_t *rec_area(void) {
  static const esp_partition_t *p;
  if (!p) p = esp_partition_find_first(ESP_PARTITION_TYPE_DATA, ESP_PARTITION_SUBTYPE_ANY, "plugin");
  return p;
}
const uint8_t *pk_port_rec_area(size_t *size) {
  static const void *at;
  static esp_partition_mmap_handle_t map;
  if (!rec_area()) return NULL;
  *size = rec_area()->size;
  if (!at && esp_partition_mmap(rec_area(), 0, rec_area()->size, ESP_PARTITION_MMAP_DATA, &at, &map) != ESP_OK) {
    printf("UI rec: its area could not be mapped\n");
    return NULL;
  }
  return at;
}
bool pk_port_rec_erase(size_t offset, size_t len) { return change(rec_area(), offset, NULL, len); }
bool pk_port_rec_write(size_t offset, const void *data, size_t len) { return change(rec_area(), offset, data, len); }

void pk_port_memory(pk_memory_t *internal, pk_memory_t *big) {
  *internal = (pk_memory_t){heap_caps_get_free_size(MALLOC_CAP_INTERNAL), heap_caps_get_total_size(MALLOC_CAP_INTERNAL)};
  *big = (pk_memory_t){heap_caps_get_free_size(MALLOC_CAP_SPIRAM), heap_caps_get_total_size(MALLOC_CAP_SPIRAM)};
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

// Calls `fn` there and waits for it: false when it did not return in time, or there is no task.
static bool on_runner(void (*fn)(void *), void *arg, TickType_t wait) {
  waiter = xTaskGetCurrentTaskHandle();
  // On the screen's core and with its priority: one that hangs shares the core with the wait, which still ends in time.
  if (!runner && xTaskCreatePinnedToCoreWithCaps(run, "plugin", STACK, NULL, uxTaskPriorityGet(NULL), &runner,
                                                 xPortGetCoreID(), MALLOC_CAP_SPIRAM) != pdPASS) {
    printf("UI plugins: no memory for their task\n");
    return false;
  }
  job.fn = fn, job.arg = arg;
  xTaskNotifyGive(runner);
  return ulTaskNotifyTake(pdTRUE, wait) != 0;
}

// At full speed: a picture that takes a third of the time leaves the processor resting for the rest of it.
bool pk_port_plugin_run(void (*fn)(void *), void *arg, uint32_t ms, const char *id) {
  static esp_pm_lock_handle_t fast;
  if (!fast) esp_pm_lock_create(ESP_PM_CPU_FREQ_MAX, 0, "plugin", &fast);
  snprintf(inside.id, sizeof inside.id, "%s", id);
  inside.mark = INSIDE;
  if (fast) esp_pm_lock_acquire(fast);
  bool ok = on_runner(fn, arg, pdMS_TO_TICKS(ms));
  if (fast) esp_pm_lock_release(fast);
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

// Never on the screen's task: the curve's math takes more stack than it has, and what overflows breaks the locks beside it.
typedef struct { const uint8_t *hash, *rs, *xy; bool ok; } verify_t;
static void verify_now(void *arg) {
  verify_t *v = arg;
  uint8_t point[65] = {4};  // not compressed
  memcpy(point + 1, v->xy, 64);
  psa_key_attributes_t a = PSA_KEY_ATTRIBUTES_INIT;
  psa_set_key_type(&a, PSA_KEY_TYPE_ECC_PUBLIC_KEY(PSA_ECC_FAMILY_SECP_R1));
  psa_set_key_usage_flags(&a, PSA_KEY_USAGE_VERIFY_HASH);
  psa_set_key_algorithm(&a, PSA_ALG_ECDSA(PSA_ALG_SHA_256));
  psa_key_id_t key;
  if (psa_crypto_init() != PSA_SUCCESS || psa_import_key(&a, point, sizeof point, &key) != PSA_SUCCESS) return;
  v->ok = psa_verify_hash(key, PSA_ALG_ECDSA(PSA_ALG_SHA_256), v->hash, 32, v->rs, 64) == PSA_SUCCESS;
  psa_destroy_key(key);
}
bool pk_port_verify(const uint8_t hash[32], const uint8_t rs[64], const uint8_t xy[64]) {
  verify_t v = {hash, rs, xy, false};
  return on_runner(verify_now, &v, portMAX_DELAY) && v.ok;
}
