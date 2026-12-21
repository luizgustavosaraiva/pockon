// pockon/port.h on ESP-IDF: HTTPS with esp_http_client (certificate bundle, TLS buffers in PSRAM), NVS "pockon"
// for the keys, and the FreeRTOS task that runs pk_cloud_step(). The keys hold the gadget's token: never logged.
#include "port.h"

#include <stdio.h>
#include <string.h>

#include "esp_crt_bundle.h"
#include "esp_http_client.h"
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

static void cloud_task(void *arg) {
  for (;;) {
    uint32_t wait = pk_cloud_step();
    if (wait) ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS(wait));
  }
}

void port_cloud_start(const char *version, const char *board, void (*fill)(pk_ui_status_t *st)) {
  lock = xSemaphoreCreateMutex();
  pk_cloud_init(SERVICE_URL, version, board, fill);
  xTaskCreatePinnedToCore(cloud_task, "cloud", 8192, NULL, 3, &task, 0);
}
