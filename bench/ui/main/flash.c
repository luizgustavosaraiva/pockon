#include "flash.h"

#include "esp_cpu.h"
#include "esp_memory_utils.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"

#define STACK 4096  // the end of an update checks the whole firmware on it

static SemaphoreHandle_t one, done;  // one piece of work at a time
static TaskHandle_t worker;
static void (*work)(void *);
static void *work_arg;

static void flash_task(void *arg) {
  for (;;) {
    ulTaskNotifyTake(pdTRUE, portMAX_DELAY);
    work(work_arg);
    xSemaphoreGive(done);
  }
}

void flash_init(void) {
  one = xSemaphoreCreateMutex();
  done = xSemaphoreCreateBinary();
  xTaskCreatePinnedToCore(flash_task, "flash", STACK, NULL, 5, &worker, 0);
}

void flash_do(void (*fn)(void *), void *arg) {
  if (!worker || esp_ptr_internal(esp_cpu_get_sp())) {
    fn(arg);
    return;
  }
  xSemaphoreTake(one, portMAX_DELAY);
  work = fn, work_arg = arg;
  xTaskNotifyGive(worker);
  xSemaphoreTake(done, portMAX_DELAY);
  xSemaphoreGive(one);
}
