// Network bench: the core (Wi-Fi, WebSocket, JSON parsing) plus a client plugin loaded as an ELF in PSRAM, talking to
// the service prototype on the workstation. The plugin is not in the firmware: the core reads it from the "plugin"
// partition, flashed separately (one firmware per board, one plugin per client). Measures response time over the real
// network and memory. Uses the Wi-Fi network the Charm already saved in NVS (wifi/nets); only the network name goes
// to serial.
#include <stdio.h>
#include <string.h>
#include "cJSON.h"
#include "esp_elf.h"
#include "esp_event.h"
#include "esp_heap_caps.h"
#include "esp_netif.h"
#include "esp_partition.h"
#include "esp_rom_crc.h"
#include "esp_timer.h"
#include "esp_websocket_client.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"
#include "freertos/event_groups.h"
#include "freertos/queue.h"
#include "nvs.h"
#include "nvs_flash.h"
#include "client.h"
#include "package.h"


// The machine running the service, as one or more IPv4 addresses (for example its cable and Wi-Fi addresses): the
// gadget uses the one on the subnet it joined. Given at build time, so no local address lives in the code.
#ifndef SERVERS
#error "Give the service address at build time: idf.py -DSERVERS='\"192.168.1.10\"' build (see bench/README.md)"
#endif
// 8765: the port the service listens on; the machine's firewall must let it in from the local network.
#ifndef PORT
#define PORT 8765
#endif
#ifndef TALKS
#define TALKS 30
#endif

typedef struct { char ssid[33]; char pass[65]; } network_t;  // same as the Charm's wifi_network_t

static EventGroupHandle_t ev;
#define CONNECTED BIT0
#define READY BIT1
static esp_netif_ip_info_t ip;
static esp_websocket_client_handle_t ws;
static client_plugin_t *plugin;
static QueueHandle_t queue;  // messages from the service, handed to the plugin on the main task
typedef struct { ev_kind_t kind; int64_t t; } msg_t;
static int64_t plugin_us_total; static int plugin_calls;

static void wifi_ev(void *a, esp_event_base_t base, int32_t id, void *data) {
  if (base == WIFI_EVENT && id == WIFI_EVENT_STA_DISCONNECTED) xEventGroupClearBits(ev, CONNECTED);
  if (base == IP_EVENT && id == IP_EVENT_STA_GOT_IP) {
    ip = ((ip_event_got_ip_t *)data)->ip_info;
    xEventGroupSetBits(ev, CONNECTED);
  }
}

static bool join_wifi(void) {
  network_t nets[5];
  size_t len = sizeof nets;
  nvs_handle_t h;
  if (nvs_open("wifi", NVS_READONLY, &h) != ESP_OK) return false;
  bool found = nvs_get_blob(h, "nets", nets, &len) == ESP_OK;
  nvs_close(h);
  if (!found) return false;
  int n = len / sizeof nets[0];
  esp_netif_create_default_wifi_sta();
  wifi_init_config_t cfg = WIFI_INIT_CONFIG_DEFAULT();
  esp_wifi_init(&cfg);
  esp_event_handler_register(WIFI_EVENT, ESP_EVENT_ANY_ID, wifi_ev, NULL);
  esp_event_handler_register(IP_EVENT, IP_EVENT_STA_GOT_IP, wifi_ev, NULL);
  esp_wifi_set_mode(WIFI_MODE_STA);
  esp_wifi_start();
  esp_wifi_set_ps(WIFI_PS_NONE);  // like the Charm during a conversation
  for (int i = 0; i < n; i++) {
    wifi_config_t wc = {0};
    strlcpy((char *)wc.sta.ssid, nets[i].ssid, sizeof wc.sta.ssid);
    strlcpy((char *)wc.sta.password, nets[i].pass, sizeof wc.sta.password);
    esp_wifi_set_config(WIFI_IF_STA, &wc);
    int64_t t0 = esp_timer_get_time();
    esp_wifi_connect();
    if (xEventGroupWaitBits(ev, CONNECTED, false, true, pdMS_TO_TICKS(15000)) & CONNECTED) {
      printf("BENCH {\"wifi\":\"%s\",\"ip\":\"" IPSTR "\",\"join_ms\":%lld}\n", nets[i].ssid, IP2STR(&ip.ip),
             (esp_timer_get_time() - t0) / 1000);
      memset(nets, 0, sizeof nets);
      return true;
    }
    esp_wifi_disconnect();
  }
  memset(nets, 0, sizeof nets);
  return false;
}

static void ws_ev(void *a, esp_event_base_t base, int32_t id, void *data) {
  esp_websocket_event_data_t *d = data;
  if (id != WEBSOCKET_EVENT_DATA) return;
  msg_t m = {.t = esp_timer_get_time()};
  if (d->op_code == 0x2) {
    if (d->data_len > 0 && ((const uint8_t *)d->data_ptr)[0] == 0x02) m.kind = EV_REPLY_AUDIO; else return;
  } else if (d->op_code == 0x1) {
    cJSON *j = cJSON_ParseWithLength(d->data_ptr, d->data_len);  // the core parses the JSON
    const cJSON *t = cJSON_GetObjectItem(j, "type");
    const char *type = cJSON_IsString(t) ? t->valuestring : "";
    if (!strcmp(type, "ready")) m.kind = EV_READY;
    else if (!strcmp(type, "reply")) m.kind = EV_REPLY;
    else if (!strcmp(type, "reply.end")) m.kind = EV_REPLY_END;
    else if (!strcmp(type, "notice")) m.kind = EV_NOTICE;
    cJSON_Delete(j);
    if (!m.kind) return;
  } else return;
  if (m.kind == EV_READY) xEventGroupSetBits(ev, READY);
  xQueueSend(queue, &m, 0);
}

static void api_send_text(const char *s) { esp_websocket_client_send_text(ws, s, strlen(s), portMAX_DELAY); }
static void api_send_audio(const uint8_t *opus, int len) {
  uint8_t buf[256];
  buf[0] = 0x01;
  memcpy(buf + 1, opus, len);
  esp_websocket_client_send_bin(ws, (const char *)buf, len + 1, portMAX_DELAY);
}
static int64_t api_now(void) { return esp_timer_get_time(); }
static void api_sleep(int ms) { vTaskDelay(pdMS_TO_TICKS(ms)); }
static void api_log(const char *s) { printf("plugin: %s\n", s); }
static const client_api_t api = {api_send_text, api_send_audio, api_now, api_sleep, api_log};

static int cmp(const void *a, const void *b) { int64_t x = *(int64_t *)a, y = *(int64_t *)b; return x < y ? -1 : x > y; }

void app_main(void) {
  vTaskDelay(pdMS_TO_TICKS(1000));
  size_t int0 = heap_caps_get_free_size(MALLOC_CAP_INTERNAL);
  nvs_flash_init();
  esp_netif_init();
  esp_event_loop_create_default();
  ev = xEventGroupCreate();
  queue = xQueueCreate(64, sizeof(msg_t));
  if (!join_wifi()) { printf("BENCH {\"error\":\"no saved network or it did not connect\",\"done\":true}\n"); return; }
  size_t int_wifi = heap_caps_get_free_size(MALLOC_CAP_INTERNAL);

  // the server is the address on the same subnet as the gadget
  const char *servers[] = {SERVERS};
  char url[96] = "";
  for (int i = 0; i < sizeof servers / sizeof servers[0]; i++) {
    unsigned a, b, c, d;
    sscanf(servers[i], "%u.%u.%u.%u", &a, &b, &c, &d);
    uint32_t s = a | b << 8 | c << 16 | (uint32_t)d << 24;
    if ((s & ip.netmask.addr) == (ip.ip.addr & ip.netmask.addr)) snprintf(url, sizeof url, "ws://%s:%d/gadget", servers[i], PORT);
  }
  if (!url[0]) { printf("BENCH {\"error\":\"server outside the gadget's subnet\",\"done\":true}\n"); return; }

  // The plugin from the partition: flash is mapped into memory (no file copy) and the loader puts the code in PSRAM.
  int64_t c0 = esp_timer_get_time();
  const esp_partition_t *part = esp_partition_find_first(ESP_PARTITION_TYPE_DATA, 0x40, "plugin");
  if (!part) { printf("BENCH {\"error\":\"no plugin partition: flash this firmware's partition table\",\"done\":true}\n"); return; }
  const void *map;
  esp_partition_mmap_handle_t mh;
  if (esp_partition_mmap(part, 0, part->size, ESP_PARTITION_MMAP_DATA, &map, &mh) != ESP_OK) {
    printf("BENCH {\"error\":\"could not map the plugin partition\",\"done\":true}\n");
    return;
  }
  const package_t *pkg = map;
  const uint8_t *elf_bytes = (const uint8_t *)map + sizeof(package_t);
  if (pkg->magic != PACKAGE_MAGIC || pkg->version != PACKAGE_VERSION) {
    printf("BENCH {\"error\":\"no plugin flashed: flash one with tools/pack.py\",\"done\":true}\n");
    return;
  }
  if (pkg->abi != CLIENT_ABI) {
    printf("BENCH {\"error\":\"the plugin expects version %u of the core API and this firmware has %u: update one of them\",\"done\":true}\n",
           pkg->abi, CLIENT_ABI);
    return;
  }
  if (pkg->size > part->size - sizeof(package_t) || esp_rom_crc32_le(0, elf_bytes, pkg->size) != pkg->crc32) {
    printf("BENCH {\"error\":\"the flashed plugin is corrupted (CRC): flash it again\",\"done\":true}\n");
    return;
  }
  int64_t c1 = esp_timer_get_time();
  esp_elf_t elf;
  esp_elf_init(&elf);
  int r = esp_elf_relocate(&elf, elf_bytes, pkg->size);
  char *argv[] = {(char *)&api, (char *)&plugin};
  if (r == 0) r = esp_elf_request(&elf, 0, 2, argv);
  if (r != 0 || !plugin || plugin->magic != CLIENT_MAGIC) { printf("BENCH {\"error\":\"plugin did not load\",\"done\":true}\n"); return; }
  printf("BENCH {\"plugin\":\"%.32s\",\"plugin_bytes\":%u,\"verify_us\":%lld,\"load_us\":%lld}\n", pkg->name,
         (unsigned)pkg->size, c1 - c0, esp_timer_get_time() - c1);

  esp_websocket_client_config_t wc = {.uri = url, .buffer_size = 2048, .task_stack = 6144, .network_timeout_ms = 10000};
  ws = esp_websocket_client_init(&wc);
  esp_websocket_register_events(ws, WEBSOCKET_EVENT_ANY, ws_ev, NULL);
  int64_t t0 = esp_timer_get_time();
  esp_websocket_client_start(ws);
  for (int i = 0; i < 100 && !esp_websocket_client_is_connected(ws); i++) vTaskDelay(pdMS_TO_TICKS(50));
  char hello[128];
  snprintf(hello, sizeof hello, "{\"type\":\"hello\",\"id\":\"waveshare-real\",\"board\":\"waveshare-154\",\"proto\":2}");
  api_send_text(hello);
  if (!(xEventGroupWaitBits(ev, READY, false, true, pdMS_TO_TICKS(10000)) & READY)) {
    printf("BENCH {\"error\":\"the service did not answer the hello\",\"url\":\"%s\",\"done\":true}\n", url);
    return;
  }
  printf("BENCH {\"url\":\"%s\",\"hello_to_ready_ms\":%lld}\n", url, (esp_timer_get_time() - t0) / 1000);
  msg_t m;
  while (xQueueReceive(queue, &m, 0)) {}

  int64_t to_reply[TALKS], to_end[TALKS];
  int frames[TALKS], ok = 0;
  size_t int_min = SIZE_MAX;
  for (int f = 0; f < TALKS; f++) {
    plugin->talk();
    int64_t talk_end = esp_timer_get_time();
    to_reply[f] = to_end[f] = -1; frames[f] = 0;
    while (xQueueReceive(queue, &m, pdMS_TO_TICKS(5000))) {
      if (m.kind == EV_REPLY && to_reply[f] < 0) to_reply[f] = m.t - talk_end;
      if (m.kind == EV_REPLY_AUDIO) frames[f]++;
      int64_t p0 = esp_timer_get_time();
      int finished = plugin->on_event(m.kind, NULL, 0);
      plugin_us_total += esp_timer_get_time() - p0; plugin_calls++;
      if (finished) { to_end[f] = m.t - talk_end; break; }
    }
    if (to_end[f] >= 0) ok++;
    size_t free_now = heap_caps_get_free_size(MALLOC_CAP_INTERNAL);
    if (free_now < int_min) int_min = free_now;
    vTaskDelay(pdMS_TO_TICKS(1000));
  }
  qsort(to_reply, TALKS, sizeof to_reply[0], cmp);
  qsort(to_end, TALKS, sizeof to_end[0], cmp);
  int q = 0; for (int f = 0; f < TALKS; f++) q += frames[f];
  printf("BENCH {\"talks\":%d,\"ok\":%d,\"ms_to_reply\":{\"p50\":%lld,\"p90\":%lld,\"max\":%lld},"
         "\"ms_to_reply_end\":{\"p50\":%lld,\"p90\":%lld,\"max\":%lld},\"reply_voice_frames\":%d,"
         "\"plugin_us_per_event\":%.2f,\"internal_free_start_kb\":%u,\"internal_free_wifi_kb\":%u,\"internal_min_kb\":%u,"
         "\"psram_free_kb\":%u}\n",
         TALKS, ok, to_reply[TALKS / 2] / 1000, to_reply[TALKS * 9 / 10] / 1000, to_reply[TALKS - 1] / 1000,
         to_end[TALKS / 2] / 1000, to_end[TALKS * 9 / 10] / 1000, to_end[TALKS - 1] / 1000, q,
         plugin_calls ? (double)plugin_us_total / plugin_calls : 0.0, (unsigned)(int0 / 1024),
         (unsigned)(int_wifi / 1024), (unsigned)(int_min / 1024),
         (unsigned)(heap_caps_get_free_size(MALLOC_CAP_SPIRAM) / 1024));
  esp_websocket_client_stop(ws);
  printf("BENCH {\"done\":true}\n");
}
