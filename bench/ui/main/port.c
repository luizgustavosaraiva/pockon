// pockon/port.h on ESP-IDF: HTTPS with esp_http_client (certificate bundle, TLS buffers in PSRAM), NVS "pockon"
// for the keys, and the FreeRTOS task that runs pk_cloud_step(). The keys hold the gadget's token: never logged.
#include "port.h"

#include "flash.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "esp_app_desc.h"
#include "esp_crt_bundle.h"
#include "esp_heap_caps.h"
#include "esp_http_client.h"
#include "esp_ota_ops.h"
#include "esp_system.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/idf_additions.h"
#include "freertos/task.h"
#include "net.h"
#include "nvs.h"
#include "pockon/cloud.h"
#include "pockon/port.h"
#include "pockon/rec.h"
#include "pockon/talk.h"

#ifndef SERVICE_URL
#define SERVICE_URL ""  // each person has their own; a build of your own may have one
#endif

static SemaphoreHandle_t lock;
static TaskHandle_t task;
static esp_http_client_handle_t client;  // kept between requests: the TLS session stays open (keep-alive)
static char client_host[96];

static const char *host_of(const char *url) {
  return url + (strncmp(url, "https://", 8) ? (strncmp(url, "http://", 7) ? 0 : 7) : 8);
}

int pk_port_http_post(const char *url, const char *bearer, const char *body, int timeout_ms, char *out, size_t out_len,
                      pk_note_t *why) {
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
    if (!client) return pk_note_plain(why, TX_CLOUD_NO_MEMORY), -1;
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
  int64_t got_headers = -1, end = esp_timer_get_time() + timeout_ms * 1000LL;
  bool sent = e == ESP_OK && esp_http_client_write(client, body, len) == len, cut = false;
  // The answer may take as long as the service has nothing to say: looks up now and then.
  if (sent) {
    esp_http_client_set_timeout_ms(client, PK_CUT_EVERY_MS);
    while ((got_headers = esp_http_client_fetch_headers(client)) == -ESP_ERR_HTTP_EAGAIN && esp_timer_get_time() < end && !(cut = pk_cloud_cut())) {}
    esp_http_client_set_timeout_ms(client, timeout_ms);
  }
  if (cut) {
    esp_http_client_close(client);
    return PK_HTTP_CUT;
  }
  if (got_headers >= 0) {
    status = esp_http_client_get_status_code(client);
    int got = 0, r;
    while (got < (int)out_len - 1 && (r = esp_http_client_read(client, out + got, out_len - 1 - got)) > 0) got += r;
    out[got] = 0;
    esp_http_client_flush_response(client, NULL);
  } else {
    if (e == ESP_ERR_HTTP_CONNECT)
      pk_note(why, TX_CLOUD_SILENT, client_host);
    else
      pk_note(why, TX_CLOUD_BROKEN, client_host, esp_err_to_name(e ? e : ESP_FAIL));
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

typedef struct { const char *key; const void *data; size_t len; } kept_t;
static void kv_set_now(void *arg) {
  const char *key = ((kept_t *)arg)->key, *value = ((kept_t *)arg)->data;
  nvs_handle_t h;
  if (nvs_open("pockon", NVS_READWRITE, &h) != ESP_OK) return;
  if (value && value[0]) nvs_set_str(h, key, value);
  else nvs_erase_key(h, key);
  nvs_commit(h);
  nvs_close(h);
}

void pk_port_kv_set(const char *key, const char *value) { flash_do(kv_set_now, &(kept_t){key, value, 0}); }

size_t pk_port_blob_get(const char *key, void *out, size_t len) {
  nvs_handle_t h;
  if (nvs_open("pockon", NVS_READONLY, &h) != ESP_OK) return 0;
  if (nvs_get_blob(h, key, out, &len) != ESP_OK) len = 0;
  nvs_close(h);
  return len;
}

static void blob_set_now(void *arg) {
  const char *key = ((kept_t *)arg)->key;
  const void *data = ((kept_t *)arg)->data;
  size_t len = ((kept_t *)arg)->len;
  nvs_handle_t h;
  if (nvs_open("pockon", NVS_READWRITE, &h) != ESP_OK) return;
  esp_err_t e = len ? nvs_set_blob(h, key, data, len) : nvs_erase_key(h, key);
  if (len && e != ESP_OK) printf("UI settings: %s not saved (%s)\n", key, esp_err_to_name(e));
  nvs_commit(h);
  nvs_close(h);
}

void pk_port_blob_set(const char *key, const void *data, size_t len) { flash_do(blob_set_now, &(kept_t){key, data, len}); }

int64_t pk_port_now_us(void) { return esp_timer_get_time(); }
void *pk_port_big(size_t size) {  // the PSRAM; the internal RAM only if it is missing
  void *p = heap_caps_calloc(1, size, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
  return p ? p : calloc(1, size);
}
void pk_port_big_free(void *ptr) { heap_caps_free(ptr); }
bool pk_port_online(void) { return net_online(); }
bool pk_port_internet(void) { return net_internet(); }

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

int pk_port_http_get(const char *url, const char *bearer, int timeout_ms, pk_port_chunk_fn chunk, void *arg, int64_t *length,
                     pk_note_t *why) {
  get_t g = {chunk, arg, false};
  // The storage address GitHub redirects to is long: room for it in the request line.
  esp_http_client_config_t cfg = {.url = url, .timeout_ms = timeout_ms, .crt_bundle_attach = esp_crt_bundle_attach,
                                  .buffer_size = 4096, .buffer_size_tx = 2048, .max_redirection_count = 5, .disable_auto_redirect = bearer != NULL,
                                  .event_handler = on_get, .user_data = &g};
  esp_http_client_handle_t c = esp_http_client_init(&cfg);
  if (!c) return pk_note_plain(why, TX_UPDATE_NO_MEMORY), -1;
  if (bearer) {
    char auth[80];
    snprintf(auth, sizeof auth, "Bearer %s", bearer);
    esp_http_client_set_header(c, "Authorization", auth);
    memset(auth, 0, sizeof auth);
  }
  esp_err_t e = esp_http_client_perform(c);
  int status = esp_http_client_get_status_code(c);
  if (length) *length = esp_http_client_get_content_length(c);
  esp_http_client_cleanup(c);
  if (g.stopped) return status;  // the receiver stopped it and wrote why
  if (e != ESP_OK) {
    pk_note(why, TX_UPDATE_BROKEN, esp_err_to_name(e));
    return -1;
  }
  return status;
}

static esp_ota_handle_t ota;
static const esp_partition_t *ota_to;

typedef struct { const void *data; size_t len; esp_err_t e; } ota_step_t;
static void ota_slot_now(void *arg) { ota_to = esp_ota_get_next_update_partition(NULL); }
static void ota_begin_now(void *arg) { ((ota_step_t *)arg)->e = esp_ota_begin(ota_to, ((ota_step_t *)arg)->len, &ota); }
static void ota_write_now(void *arg) { ((ota_step_t *)arg)->e = esp_ota_write(ota, ((ota_step_t *)arg)->data, ((ota_step_t *)arg)->len); }
static void ota_end_now(void *arg) {
  esp_err_t e = esp_ota_end(ota);
  ((ota_step_t *)arg)->e = e == ESP_OK ? esp_ota_set_boot_partition(ota_to) : e;
}
static void ota_abort_now(void *arg) { esp_ota_abort(ota); }
static void ota_confirm_now(void *arg) { ((ota_step_t *)arg)->e = esp_ota_mark_app_valid_cancel_rollback(); }
static esp_err_t ota_step(void (*fn)(void *), const void *data, size_t len) {
  ota_step_t s = {data, len, ESP_FAIL};
  flash_do(fn, &s);
  return s.e;
}

bool pk_port_ota_begin(size_t size, const char *version, pk_note_t *why) {
  flash_do(ota_slot_now, NULL);
  if (!ota_to) return pk_note_plain(why, TX_UPDATE_NO_SLOT), false;
  if (size > ota_to->size) return pk_note(why, TX_UPDATE_TOO_BIG, version), false;
  esp_err_t e = ota_step(ota_begin_now, NULL, size);
  if (e != ESP_OK) return pk_note(why, TX_UPDATE_PREPARE, esp_err_to_name(e)), false;
  return true;
}

bool pk_port_ota_write(const uint8_t *data, size_t len, pk_note_t *why) {
  esp_err_t e = ota_step(ota_write_now, data, len);
  if (e == ESP_OK) return true;
  if (e == ESP_ERR_OTA_VALIDATE_FAILED) pk_note_plain(why, TX_UPDATE_WRONG_BOARD);
  else pk_note(why, TX_UPDATE_WRITE, esp_err_to_name(e));
  return false;
}

bool pk_port_ota_end(pk_note_t *why) {
  esp_err_t e = ota_step(ota_end_now, NULL, 0);
  ota = 0;
  if (e == ESP_OK) return true;
  if (e == ESP_ERR_OTA_VALIDATE_FAILED) pk_note_plain(why, TX_UPDATE_BAD_IMAGE);
  else pk_note(why, TX_UPDATE_SWITCH, esp_err_to_name(e));
  return false;
}

void pk_port_ota_abort(void) {
  if (ota) flash_do(ota_abort_now, NULL), ota = 0;
}

void pk_port_restart(void) {
  pk_rec_save();
  esp_restart();
}
void pk_port_sleep_ms(uint32_t ms) { vTaskDelay(pdMS_TO_TICKS(ms)); }

static void ota_pending_now(void *arg) {
  esp_ota_img_states_t st;
  *(bool *)arg = esp_ota_get_state_partition(esp_ota_get_running_partition(), &st) == ESP_OK && st == ESP_OTA_IMG_PENDING_VERIFY;
}
bool pk_port_ota_pending(void) {
  bool pending = false;
  flash_do(ota_pending_now, &pending);
  return pending;
}

void pk_port_ota_confirm(void) {
  if (ota_step(ota_confirm_now, NULL, 0) == ESP_OK) printf("UI update: this version is kept\n");
}

static void ota_bad_now(void *arg) {
  const esp_partition_t *bad = esp_ota_get_last_invalid_partition();
  if (!bad || esp_ota_get_partition_description(bad, arg) != ESP_OK) ((esp_app_desc_t *)arg)->version[0] = 0;
}
bool pk_port_ota_rolled_back(char *version, size_t len) {
  esp_app_desc_t d;
  flash_do(ota_bad_now, &d);
  if (!d.version[0]) return false;
  snprintf(version, len, "%s", d.version);
  return true;
}

// ---------------------------------------------------------------- talking (docs/voice.md)

// Two tasks, made at the first talk, with their stacks in the PSRAM: Opus needs a deep one and the internal RAM is for
// the Wi-Fi and the screen. A task whose stack is there must never write to the flash; these don't.
#define AUDIO_STACK (16 * 1024)
#define NET_STACK (10 * 1024)
static SemaphoreHandle_t talk_lock;
static TaskHandle_t talk_task[2];

void pk_port_talk_lock(void) { xSemaphoreTake(talk_lock, portMAX_DELAY); }
void pk_port_talk_unlock(void) { xSemaphoreGive(talk_lock); }
void pk_port_talk_wait(uint32_t ms) { ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS(ms)); }

static void talk_run(void *arg) { ((void (*)(void))arg)(); }

void pk_port_talk_wake(void) {
  if (!talk_task[0]) {
    xTaskCreatePinnedToCoreWithCaps(talk_run, "talk", AUDIO_STACK, pk_talk_audio, 6, &talk_task[0], 0, MALLOC_CAP_SPIRAM);
    xTaskCreatePinnedToCoreWithCaps(talk_run, "talk net", NET_STACK, pk_talk_net, 4, &talk_task[1], 0, MALLOC_CAP_SPIRAM);
  }
  for (int i = 0; i < 2; i++)
    if (talk_task[i]) xTaskNotifyGive(talk_task[i]);
}

// The client is kept from one talk to the next with its TLS session: a whole handshake takes this chip 3 s, one that
// goes on from a session much less.
static esp_http_client_handle_t stream;
static bool streaming;
static int64_t stream_t0;
static int stream_sent;

static int stream_ms(void) { return (int)((esp_timer_get_time() - stream_t0) / 1000); }

bool pk_port_stream_open(const char *url, const char *bearer) {
  stream_t0 = esp_timer_get_time(), stream_sent = 0;
  if (!stream) {
    esp_http_client_config_t cfg = {.url = url, .method = HTTP_METHOD_POST, .crt_bundle_attach = esp_crt_bundle_attach,
                                    .buffer_size = 2048, .save_client_session = true};
    if (!(stream = esp_http_client_init(&cfg))) return false;
    esp_http_client_set_header(stream, "Content-Type", "application/octet-stream");
  } else if (esp_http_client_set_url(stream, url) != ESP_OK) {
    return false;
  }
  esp_http_client_set_timeout_ms(stream, 10000);
  char auth[80];
  snprintf(auth, sizeof auth, "Bearer %s", bearer);
  esp_http_client_set_header(stream, "Authorization", auth);
  memset(auth, 0, sizeof auth);
  esp_err_t e = esp_http_client_open(stream, -1);  // a body in chunks, its length not known yet
  esp_http_client_delete_header(stream, "Authorization");
  streaming = e == ESP_OK;
  printf("UI talk: %s in %d ms, free internal RAM %u bytes\n", streaming ? "connected" : esp_err_to_name(e), stream_ms(),
         (unsigned)heap_caps_get_free_size(MALLOC_CAP_INTERNAL));
  return streaming;
}

static bool stream_write(const void *data, int len) {
  for (const char *p = data; len;) {
    int n = esp_http_client_write(stream, p, len);
    if (n <= 0) {
      printf("UI talk: the connection broke after %d bytes and %d ms\n", stream_sent, stream_ms());
      return false;
    }
    p += n, len -= n, stream_sent += n;
  }
  return true;
}

bool pk_port_stream_send(const uint8_t *data, size_t len) {
  char size[12];
  int n = snprintf(size, sizeof size, "%x\r\n", (unsigned)len);
  return stream_write(size, n) && stream_write(data, len) && stream_write("\r\n", 2);
}

int pk_port_stream_finish(void) {
  if (!stream_write("0\r\n\r\n", 5)) return -1;
  int sent = stream_ms();
  bool answered = esp_http_client_fetch_headers(stream) >= 0;
  int status = answered ? esp_http_client_get_status_code(stream) : -1;
  printf("UI talk: %d bytes sent by %d ms, answer %d at %d ms\n", stream_sent, sent, status, stream_ms());
  esp_http_client_set_timeout_ms(stream, 500);  // from here a read says "nothing yet" twice a second
  return status > 0 ? status : -1;
}

int pk_port_stream_read(uint8_t *out, size_t len) {
  int n = esp_http_client_read(stream, (char *)out, len);
  if (n == -ESP_ERR_HTTP_EAGAIN) return PK_STREAM_WAIT;
  if (n > 0) return n;
  return !n && esp_http_client_is_complete_data_received(stream) ? 0 : -1;
}

void pk_port_stream_close(void) {
  if (streaming) {
    esp_http_client_close(stream);
    // What was not read of this answer would come out in front of the next one.
    esp_http_client_clear_response_buffer(stream);
  }
  streaming = false;
}

static void cloud_task(void *arg) {
  for (;;) {
    uint32_t wait = pk_cloud_step();
    if (wait) ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS(wait));
  }
}

void port_cloud_start(const char *version, const char *board, const char *model, void (*fill)(pk_ui_status_t *st)) {
  lock = xSemaphoreCreateMutex();
  talk_lock = xSemaphoreCreateMutex();
  pk_cloud_init(SERVICE_URL, version, board, model, fill);
  esp_log_level_set("HTTP_CLIENT", ESP_LOG_ERROR);  // a wait without news is not a warning (PK_CUT_EVERY_MS)
  xTaskCreatePinnedToCoreWithCaps(cloud_task, "cloud", 8192, NULL, 3, &task, 0, MALLOC_CAP_SPIRAM);
}
