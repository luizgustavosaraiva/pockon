// The link to the Pockon service (cloud.h). The gadget's token lives in NVS "pockon"/"dev_token" and never goes to
// the log. The service's address is SERVICE_URL, or NVS "pockon"/"server" when set (the setup page will set it).
#include "cloud.h"

#include <stdio.h>
#include <string.h>

#include "cJSON.h"
#include "esp_crt_bundle.h"
#include "esp_http_client.h"
#include "esp_timer.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "net.h"
#include "nvs.h"

#ifndef SERVICE_URL
#define SERVICE_URL "https://pockon.cubo.company"
#endif

#define PAIRING_EVERY_MS 5000  // while the Painel screen is open: the pairing shows up within seconds
#define RETRY_MS 60000

static const char *version_, *board_;
static void (*fill_)(pk_ui_status_t *st);
static char base[96], token[64];
static TaskHandle_t task;
static SemaphoreHandle_t lock;
static volatile bool pairing;

static pk_cloud_t cloud;          // what the UI shows, under `lock`
static int64_t code_until_us;     // when the code on screen stops working

static void set(pk_cloud_state_t s, const char *why) {
  xSemaphoreTake(lock, portMAX_DELAY);
  cloud.state = s;
  snprintf(cloud.why, sizeof cloud.why, "%s", why ? why : "");
  if (s != PK_CLOUD_UNPAIRED) cloud.code[0] = 0;
  xSemaphoreGive(lock);
}

// ---------------------------------------------------------------- settings

static void load_settings(void) {
  snprintf(base, sizeof base, "%s", SERVICE_URL);
  nvs_handle_t h;
  if (nvs_open("pockon", NVS_READONLY, &h) != ESP_OK) return;
  size_t n = sizeof base;
  char other[96];
  if (nvs_get_str(h, "server", other, &n) == ESP_OK && other[0]) snprintf(base, sizeof base, "%s", other);
  n = sizeof token;
  if (nvs_get_str(h, "dev_token", token, &n) != ESP_OK) token[0] = 0;
  nvs_close(h);
}

static void save_token(const char *t) {
  snprintf(token, sizeof token, "%s", t);
  nvs_handle_t h;
  if (nvs_open("pockon", NVS_READWRITE, &h) != ESP_OK) return;
  if (t[0]) nvs_set_str(h, "dev_token", t);
  else nvs_erase_key(h, "dev_token");
  nvs_commit(h);
  nvs_close(h);
}

// ---------------------------------------------------------------- HTTP

// POSTs JSON and reads the answer into `out`. Returns the HTTP status, or -1 with `why` in words.
static int post(const char *path, const char *body, char *out, size_t out_len, char *why, size_t why_len) {
  char url[160];
  snprintf(url, sizeof url, "%s%s", base, path);
  esp_http_client_config_t cfg = {.url = url, .method = HTTP_METHOD_POST, .timeout_ms = 10000,
                                  .crt_bundle_attach = esp_crt_bundle_attach, .buffer_size = 1024};
  esp_http_client_handle_t c = esp_http_client_init(&cfg);
  if (!c) return snprintf(why, why_len, "Sem memória para falar com o painel."), -1;
  esp_http_client_set_header(c, "Content-Type", "application/json");
  if (token[0]) {
    char auth[80];
    snprintf(auth, sizeof auth, "Bearer %s", token);
    esp_http_client_set_header(c, "Authorization", auth);
    memset(auth, 0, sizeof auth);
  }
  int len = strlen(body), status = -1;
  esp_err_t e = esp_http_client_open(c, len);
  if (e == ESP_OK && esp_http_client_write(c, body, len) == len && esp_http_client_fetch_headers(c) >= 0) {
    status = esp_http_client_get_status_code(c);
    int got = 0, r;
    while (got < (int)out_len - 1 && (r = esp_http_client_read(c, out + got, out_len - 1 - got)) > 0) got += r;
    out[got] = 0;
  } else {
    const char *host = base + (strncmp(base, "https://", 8) ? 7 : 8);
    if (e == ESP_ERR_HTTP_CONNECT)
      snprintf(why, why_len, "%.40s não respondeu. Tento de novo em 1 minuto.", host);
    else
      snprintf(why, why_len, "A conexão com %.40s falhou (%.24s).", host, esp_err_to_name(e));
  }
  esp_http_client_cleanup(c);
  return status;
}

static const char *str(cJSON *o, const char *k) {
  const char *v = cJSON_GetStringValue(cJSON_GetObjectItem(o, k));
  return v ? v : "";
}

// ---------------------------------------------------------------- the link

static bool do_register(char *why, size_t why_len) {
  char body[160], out[256];
  snprintf(body, sizeof body, "{\"board\":\"%s\",\"version\":\"%s\"}", board_, version_);
  int st = post("/api/device/register", body, out, sizeof out, why, why_len);
  if (st != 201) {
    if (st > 0) snprintf(why, why_len, "O painel recusou o registro (erro %d).", st);
    return false;
  }
  cJSON *j = cJSON_Parse(out);
  const char *t = str(j, "token");
  bool ok = t[0] && strlen(t) < sizeof token;
  if (ok) save_token(t), printf("UI cloud: registered as %s\n", str(j, "id"));
  else snprintf(why, why_len, "O painel respondeu algo que não entendi.");
  memset(out, 0, sizeof out);
  cJSON_Delete(j);
  return ok;
}

// Sends the status; returns how long to wait for the next one.
static uint32_t send_status(void) {
  static pk_ui_status_t st;  // big: kept off the task's stack
  fill_(&st);
  wifi_ap_record_t ap;
  int rssi = esp_wifi_sta_get_ap_info(&ap) == ESP_OK ? ap.rssi : 0;
  cJSON *b = cJSON_CreateObject();
  cJSON_AddStringToObject(b, "version", version_);
  if (st.battery >= 0) cJSON_AddNumberToObject(b, "battery", st.battery);
  cJSON_AddBoolToObject(b, "charging", st.charging);
  cJSON_AddStringToObject(b, "ssid", st.ssid);
  if (rssi) cJSON_AddNumberToObject(b, "rssi", rssi);
  cJSON_AddStringToObject(b, "ip", st.ip);
  bool want = pairing;
  // A new code only when the one on screen is about to stop working.
  xSemaphoreTake(lock, portMAX_DELAY);
  bool need_code = want && (!cloud.code[0] || code_until_us - esp_timer_get_time() < 60 * 1000000LL);
  xSemaphoreGive(lock);
  cJSON_AddBoolToObject(b, "wantCode", need_code);
  char *body = cJSON_PrintUnformatted(b);
  cJSON_Delete(b);
  char out[512], why[96] = "";
  int code = body ? post("/api/device/status", body, out, sizeof out, why, sizeof why) : -1;
  cJSON_free(body);
  if (code == 401) {  // the service no longer knows this gadget: register again
    save_token("");
    set(PK_CLOUD_CONNECTING, NULL);
    return 1000;
  }
  if (code != 200) {
    if (code > 0) snprintf(why, sizeof why, "O painel respondeu erro %d. Tento de novo em 1 minuto.", code);
    set(PK_CLOUD_FAILED, why);
    return RETRY_MS;
  }
  cJSON *j = cJSON_Parse(out);
  cJSON *every = cJSON_GetObjectItem(j, "statusEvery");
  uint32_t next = cJSON_IsNumber(every) ? (uint32_t)every->valueint * 1000 : 60000;
  xSemaphoreTake(lock, portMAX_DELAY);
  cloud.why[0] = 0;
  if (cJSON_IsTrue(cJSON_GetObjectItem(j, "paired"))) {
    cloud.state = PK_CLOUD_PAIRED, cloud.code[0] = 0;
    snprintf(cloud.owner, sizeof cloud.owner, "%s", str(j, "owner"));
    snprintf(cloud.name, sizeof cloud.name, "%s", str(j, "name"));
  } else {
    cloud.state = PK_CLOUD_UNPAIRED, cloud.owner[0] = cloud.name[0] = 0;
    const char *c = str(j, "code");
    cJSON *left = cJSON_GetObjectItem(j, "codeExpiresIn");
    if (strlen(c) == 6 && cJSON_IsNumber(left)) {
      memcpy(cloud.code, c, 7);
      code_until_us = esp_timer_get_time() + (int64_t)left->valueint * 1000000;
    }
    if (!want) cloud.code[0] = 0;
  }
  xSemaphoreGive(lock);
  cJSON_Delete(j);
  return want ? PAIRING_EVERY_MS : next;
}

static void cloud_task(void *arg) {
  for (;;) {
    uint32_t wait = 2000;
    if (!net_online()) {
      set(PK_CLOUD_OFFLINE, NULL);
    } else {
      xSemaphoreTake(lock, portMAX_DELAY);
      if (cloud.state == PK_CLOUD_OFFLINE) cloud.state = PK_CLOUD_CONNECTING;
      xSemaphoreGive(lock);
      char why[96] = "";
      if (!token[0] && !do_register(why, sizeof why)) {
        set(PK_CLOUD_FAILED, why);
        wait = RETRY_MS;
      } else if (token[0]) {
        wait = send_status();
      }
    }
    ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS(wait));  // cloud_pairing() wakes it at once
  }
}

void cloud_status(pk_cloud_t *out) {
  xSemaphoreTake(lock, portMAX_DELAY);
  *out = cloud;
  int64_t left = code_until_us - esp_timer_get_time();
  out->code_left_min = left > 0 ? (int)((left + 59999999) / 60000000) : 0;
  xSemaphoreGive(lock);
}

void cloud_pairing(bool on) {
  pairing = on;
  if (task) xTaskNotifyGive(task);
}

void cloud_init(const char *version, const char *board, void (*fill)(pk_ui_status_t *st)) {
  version_ = version, board_ = board, fill_ = fill;
  lock = xSemaphoreCreateMutex();
  load_settings();
  const char *host = base + (strncmp(base, "https://", 8) ? 7 : 8);
  snprintf(cloud.host, sizeof cloud.host, "%.47s", host);
  cloud.state = PK_CLOUD_OFFLINE;
  xTaskCreatePinnedToCore(cloud_task, "cloud", 8192, NULL, 3, &task, 0);
}
