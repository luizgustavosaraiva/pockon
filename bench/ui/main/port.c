// pockon/port.h on ESP-IDF: HTTPS with esp_http_client (certificate bundle, TLS buffers in PSRAM), NVS "pockon"
// for the keys, and the FreeRTOS task that runs pk_cloud_step(). The keys hold the gadget's token: never logged.
#include "port.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "esp_app_desc.h"
#include "esp_crt_bundle.h"
#include "esp_heap_caps.h"
#include "esp_http_client.h"
#include "esp_ota_ops.h"
#include "esp_system.h"
#include "esp_timer.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "net.h"
#include "nvs.h"
#include "pockon/cloud.h"
#include "pockon/port.h"

#ifndef SERVICE_URL
#define SERVICE_URL "https://pockon.cubo.company"
#endif

static SemaphoreHandle_t lock;
static TaskHandle_t task;
static esp_http_client_handle_t client;  // kept between requests: the TLS session stays open (keep-alive)
static char client_host[96];

static const char *host_of(const char *url) {
  return url + (strncmp(url, "https://", 8) ? (strncmp(url, "http://", 7) ? 0 : 7) : 8);
}

int pk_port_http_post(const char *url, const char *bearer, const char *body, int timeout_ms, char *out, size_t out_len,
                      char *why, size_t why_len) {
  // One client per service; a different address (a changed setting) starts a new one.
  const char *h = host_of(url);
  size_t hl = strcspn(h, "/");
  if (client && (hl >= sizeof client_host || strncmp(client_host, h, hl) || client_host[hl])) {
    esp_http_client_cleanup(client);
    client = NULL;
  }
  if (!client) {
    esp_http_client_config_t cfg = {.url = url, .method = HTTP_METHOD_POST, .timeout_ms = timeout_ms,
                                    .crt_bundle_attach = esp_crt_bundle_attach, .buffer_size = 1024,
                                    .keep_alive_enable = true};
    client = esp_http_client_init(&cfg);
    if (!client) return snprintf(why, why_len, "Sem memória para falar com o painel."), -1;
    snprintf(client_host, sizeof client_host, "%.*s", (int)(hl < sizeof client_host ? hl : sizeof client_host - 1), h);
  }
  esp_http_client_set_url(client, url);
  esp_http_client_set_method(client, HTTP_METHOD_POST);
  esp_http_client_set_timeout_ms(client, timeout_ms);
  esp_http_client_set_header(client, "Content-Type", "application/json");
  if (bearer && bearer[0]) {
    char auth[80];
    snprintf(auth, sizeof auth, "Bearer %s", bearer);
    esp_http_client_set_header(client, "Authorization", auth);
    memset(auth, 0, sizeof auth);
  } else {
    esp_http_client_delete_header(client, "Authorization");
  }
  int len = strlen(body), status = -1;
  esp_err_t e = esp_http_client_open(client, len);
  if (e == ESP_OK && esp_http_client_write(client, body, len) == len && esp_http_client_fetch_headers(client) >= 0) {
    status = esp_http_client_get_status_code(client);
    int got = 0, r;
    while (got < (int)out_len - 1 && (r = esp_http_client_read(client, out + got, out_len - 1 - got)) > 0) got += r;
    out[got] = 0;
    esp_http_client_flush_response(client, NULL);
  } else {
    if (e == ESP_ERR_HTTP_CONNECT)
      snprintf(why, why_len, "%.40s não respondeu. Tento de novo em 1 minuto.", client_host);
    else
      snprintf(why, why_len, "A conexão com %.40s falhou (%.24s).", client_host, esp_err_to_name(e ? e : ESP_FAIL));
    // A broken connection is not reused.
    esp_http_client_cleanup(client);
    client = NULL;
  }
  if (client && !esp_http_client_is_complete_data_received(client)) esp_http_client_close(client);
  return status;
}

bool pk_port_kv_get(const char *key, char *out, size_t len) {
  nvs_handle_t h;
  if (nvs_open("pockon", NVS_READONLY, &h) != ESP_OK) return false;
  size_t n = len;
  bool ok = nvs_get_str(h, key, out, &n) == ESP_OK;
  nvs_close(h);
  return ok;
}

void pk_port_kv_set(const char *key, const char *value) {
  nvs_handle_t h;
  if (nvs_open("pockon", NVS_READWRITE, &h) != ESP_OK) return;
  if (value && value[0]) nvs_set_str(h, key, value);
  else nvs_erase_key(h, key);
  nvs_commit(h);
  nvs_close(h);
}

int64_t pk_port_now_us(void) { return esp_timer_get_time(); }
void *pk_port_big(size_t size) {  // the PSRAM; the internal RAM only if it is missing
  void *p = heap_caps_calloc(1, size, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
  return p ? p : calloc(1, size);
}
bool pk_port_online(void) { return net_online(); }

int pk_port_wifi_rssi(void) {
  wifi_ap_record_t ap;
  return esp_wifi_sta_get_ap_info(&ap) == ESP_OK ? ap.rssi : 0;
}

void pk_port_cloud_lock(void) { xSemaphoreTake(lock, portMAX_DELAY); }
void pk_port_cloud_unlock(void) { xSemaphoreGive(lock); }
void pk_port_cloud_wake(void) {
  if (task) xTaskNotifyGive(task);
}

// ---------------------------------------------------------------- updates (docs/updates.md)

typedef struct {
  pk_port_chunk_fn chunk;
  void *arg;
  bool stopped;
} get_t;

// The body of the final answer only: GitHub answers a release file with a redirect to its storage first.
static esp_err_t on_get(esp_http_client_event_t *e) {
  get_t *g = e->user_data;
  if (e->event_id == HTTP_EVENT_ON_DATA && !g->stopped && esp_http_client_get_status_code(e->client) == 200 &&
      !g->chunk(e->data, e->data_len, g->arg))
    g->stopped = true;
  return ESP_OK;
}

int pk_port_http_get(const char *url, int timeout_ms, pk_port_chunk_fn chunk, void *arg, int64_t *length, char *why,
                     size_t why_len) {
  get_t g = {chunk, arg, false};
  // The storage address GitHub redirects to is long: room for it in the request line.
  esp_http_client_config_t cfg = {.url = url, .timeout_ms = timeout_ms, .crt_bundle_attach = esp_crt_bundle_attach,
                                  .buffer_size = 4096, .buffer_size_tx = 2048, .max_redirection_count = 5,
                                  .event_handler = on_get, .user_data = &g};
  esp_http_client_handle_t c = esp_http_client_init(&cfg);
  if (!c) return snprintf(why, why_len, "Sem memória para baixar a atualização."), -1;
  esp_err_t e = esp_http_client_perform(c);
  int status = esp_http_client_get_status_code(c);
  if (length) *length = esp_http_client_get_content_length(c);
  esp_http_client_cleanup(c);
  if (g.stopped) return status;  // the receiver stopped it and wrote why
  if (e != ESP_OK) {
    snprintf(why, why_len, "O download falhou (%.24s). Confira o Wi-Fi e tente de novo.", esp_err_to_name(e));
    return -1;
  }
  return status;
}

static esp_ota_handle_t ota;
static const esp_partition_t *ota_to;

bool pk_port_ota_begin(size_t size, const char *version, char *why, size_t why_len) {
  ota_to = esp_ota_get_next_update_partition(NULL);
  if (!ota_to) return snprintf(why, why_len, "Este Pockon não tem espaço para atualizar pela internet."), false;
  if (size > ota_to->size)
    return snprintf(why, why_len, "A versão %s não cabe na memória deste Pockon.", version), false;
  esp_err_t e = esp_ota_begin(ota_to, size, &ota);
  if (e != ESP_OK) return snprintf(why, why_len, "Não deu para preparar a memória (%.24s).", esp_err_to_name(e)), false;
  return true;
}

bool pk_port_ota_write(const uint8_t *data, size_t len, char *why, size_t why_len) {
  esp_err_t e = esp_ota_write(ota, data, len);
  if (e == ESP_OK) return true;
  snprintf(why, why_len, e == ESP_ERR_OTA_VALIDATE_FAILED ? "O arquivo não é um firmware para esta placa."
                                                          : "Não deu para gravar na memória (%.24s).",
           esp_err_to_name(e));
  return false;
}

bool pk_port_ota_end(char *why, size_t why_len) {
  esp_err_t e = esp_ota_end(ota);
  if (e == ESP_OK) e = esp_ota_set_boot_partition(ota_to);
  ota = 0;
  if (e == ESP_OK) return true;
  snprintf(why, why_len, e == ESP_ERR_OTA_VALIDATE_FAILED ? "O firmware baixado não passou na conferência da placa."
                                                          : "Não deu para trocar de versão (%.24s).",
           esp_err_to_name(e));
  return false;
}

void pk_port_ota_abort(void) {
  if (ota) esp_ota_abort(ota), ota = 0;
}

void pk_port_restart(void) { esp_restart(); }
void pk_port_sleep_ms(uint32_t ms) { vTaskDelay(pdMS_TO_TICKS(ms)); }

bool pk_port_ota_pending(void) {
  esp_ota_img_states_t st;
  return esp_ota_get_state_partition(esp_ota_get_running_partition(), &st) == ESP_OK &&
         st == ESP_OTA_IMG_PENDING_VERIFY;
}

void pk_port_ota_confirm(void) {
  if (esp_ota_mark_app_valid_cancel_rollback() == ESP_OK) printf("UI update: this version is kept\n");
}

bool pk_port_ota_rolled_back(char *version, size_t len) {
  const esp_partition_t *bad = esp_ota_get_last_invalid_partition();
  esp_app_desc_t d;
  if (!bad || esp_ota_get_partition_description(bad, &d) != ESP_OK) return false;
  snprintf(version, len, "%s", d.version);
  return true;
}

static void cloud_task(void *arg) {
  for (;;) {
    uint32_t wait = pk_cloud_step();
    if (wait) ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS(wait));
  }
}

void port_cloud_start(const char *version, const char *board, const char *model, void (*fill)(pk_ui_status_t *st)) {
  lock = xSemaphoreCreateMutex();
  pk_cloud_init(SERVICE_URL, version, board, model, fill);
  xTaskCreatePinnedToCore(cloud_task, "cloud", 8192, NULL, 3, &task, 0);
}
