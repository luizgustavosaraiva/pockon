// Wi-Fi for the bench (net.h). Passwords never go to the log, and their buffers are cleared after use.
#include "net.h"
#include "flash.h"
#include "pockon/cloud.h"
#include "pockon/wifi.h"

#include <errno.h>
#include <fcntl.h>
#include <sys/poll.h>
#include <stdio.h>
#include <string.h>
#include <time.h>

#include "cJSON.h"
#include "esp_attr.h"
#include "esp_event.h"
#include "esp_heap_caps.h"
#include "esp_http_server.h"
#include "esp_mac.h"
#include "esp_netif.h"
#include "esp_netif_sntp.h"
#include "esp_random.h"
#include "esp_timer.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"
#include "freertos/event_groups.h"
#include "freertos/semphr.h"
#include "freertos/idf_additions.h"
#include "freertos/task.h"
#include "lwip/sockets.h"
#include "nvs.h"

#define TZ "<-03>3"  // Brasília time; a setting later
#define AP_IP "192.168.4.1"

static const char *version_, *board_;
static pk_network_t saved[PK_WIFI_MAX];
static int saved_n;

static struct {
  pk_wifi_state_t state;
  char ssid[33], ip[16];
  pk_note_t why;
  int reason;
  pk_setup_t setup;
} net;
static SemaphoreHandle_t lock;
static EventGroupHandle_t ev;
#define UP BIT0
#define DOWN BIT1
#define KICK BIT2   // the saved list changed: start over
#define TRY BIT3    // a network from the phone, or typed on the gadget, waits to be tried

// The saved network the person chose on the gadget. It is tried first and twice: a phone's hotspot may take a moment to
// answer. When it does not work the others follow, so the gadget is not left without a network.
static EXT_RAM_BSS_ATTR struct { char ssid[33]; bool trying; pk_note_t why; } pick;

static volatile bool radio_off;  // asked by net_power; station_task turns the radio off and on

static pk_network_t trying;  // the network the phone sent, or that was typed on the gadget
static bool typed;            // its name was typed, not picked from the list
static bool here;             // on the gadget
// From opening the setup until its network closes. A station that is not connected waits meanwhile: looking for a saved
// network takes the radio to other channels, which drops the phone and leaves the page's scan empty.
static volatile bool setting_up;
static QueueHandle_t setup_q;  // opens and closes the setup (setup_task)
typedef enum { SETUP_OPEN, SETUP_CLOSE, SETUP_DONE, SETUP_LOOK } setup_cmd_t;
static httpd_handle_t http;
static int dns_sock = -1;
static TaskHandle_t dns_task_h;
static esp_netif_t *ap_netif;

// The page as it is served: one for each language, packed (tools/pack_page.py).
#define PAGE(name, symbol) \
  extern const char name##_start[] asm("_binary_setup_" symbol "_gz_start"), name##_end[] asm("_binary_setup_" symbol "_gz_end")
PAGE(page_pt_br, "pt_BR");
PAGE(page_en, "en");
static const struct { const char *from, *to; } pages[PK_LANGS] = {
    [PK_LANG_PT_BR] = {page_pt_br_start, page_pt_br_end}, [PK_LANG_EN] = {page_en_start, page_en_end}};

// The networks around, looked for before the gadget's own one opens: a radio that looks for networks hears nobody else,
// and a phone would wait for its page meanwhile. The page asks for another look with its button.
static EXT_RAM_BSS_ATTR pk_heard_t heard[PK_HEARD_MAX];
static int heard_n;
static volatile bool looking;

// ---------------------------------------------------------------- saved networks

static void store_now(void *arg) {
  nvs_handle_t h;
  if (nvs_open("pockon", NVS_READWRITE, &h) != ESP_OK) return;
  if (saved_n) nvs_set_blob(h, "wifi", saved, saved_n * sizeof saved[0]);
  else nvs_erase_key(h, "wifi");
  nvs_commit(h);
  nvs_close(h);
}
static void store(void) { flash_do(store_now, NULL); }

// Pockon keeps its networks in "pockon"/"wifi". A gadget that ran the Charm firmware brings them from "wifi"/"nets".
static void load(void) {
  nvs_handle_t h;
  size_t len = sizeof saved;
  saved_n = 0;
  if (nvs_open("pockon", NVS_READONLY, &h) == ESP_OK) {
    esp_err_t e = nvs_get_blob(h, "wifi", saved, &len);
    nvs_close(h);
    if (e == ESP_OK) {
      saved_n = len / sizeof saved[0];
      return;
    }
  }
  len = sizeof saved;
  if (nvs_open("wifi", NVS_READONLY, &h) != ESP_OK) return;
  esp_err_t e = nvs_get_blob(h, "nets", saved, &len);
  nvs_close(h);
  if (e != ESP_OK) return;
  saved_n = len / sizeof saved[0];
  store();
  printf("UI wifi: %d network(s) brought from the Charm settings\n", saved_n);
}

void net_forget(const char *ssid) {
  xSemaphoreTake(lock, portMAX_DELAY);
  saved_n = pk_wifi_forget(saved, saved_n, ssid);
  store();
  xSemaphoreGive(lock);
  xEventGroupSetBits(ev, KICK | DOWN);
}

void net_connect(const char *ssid) {
  xSemaphoreTake(lock, portMAX_DELAY);
  bool known = pk_wifi_prefer(saved, saved_n, ssid);
  if (known) {
    store();
    snprintf(pick.ssid, sizeof pick.ssid, "%s", ssid);
    pick.trying = true, pick.why = (pk_note_t){0};
  }
  xSemaphoreGive(lock);
  if (known) xEventGroupSetBits(ev, KICK | DOWN);
}

void net_power(bool on) {
  radio_off = !on;
  xEventGroupSetBits(ev, KICK | DOWN);
}

// ---------------------------------------------------------------- the station

static void set_state(pk_wifi_state_t st, const char *ssid, const pk_note_t *why) {
  xSemaphoreTake(lock, portMAX_DELAY);
  net.state = st;
  if (ssid) snprintf(net.ssid, sizeof net.ssid, "%s", ssid);
  net.why = why ? *why : (pk_note_t){0};
  xSemaphoreGive(lock);
}

static pk_join_t refusal(int reason) {
  switch (reason) {
    case WIFI_REASON_AUTH_FAIL:
    case WIFI_REASON_4WAY_HANDSHAKE_TIMEOUT:
    case WIFI_REASON_HANDSHAKE_TIMEOUT: return PK_JOIN_PASSWORD;
    case WIFI_REASON_NO_AP_FOUND: return PK_JOIN_ABSENT;
    case WIFI_REASON_NO_AP_FOUND_W_COMPATIBLE_SECURITY:
    case WIFI_REASON_NO_AP_FOUND_IN_AUTHMODE_THRESHOLD: return PK_JOIN_SECURITY;
    case 0: return PK_JOIN_SILENT;  // woken by a change in the list, not by the radio
    default: return PK_JOIN_REFUSED;
  }
}

static void on_event(void *arg, esp_event_base_t base, int32_t id, void *data) {
  if (base == WIFI_EVENT && id == WIFI_EVENT_STA_DISCONNECTED) {
    net.reason = ((wifi_event_sta_disconnected_t *)data)->reason;
    xEventGroupSetBits(ev, DOWN);
  } else if (base == IP_EVENT && id == IP_EVENT_STA_GOT_IP) {
    esp_ip4_addr_t ip = ((ip_event_got_ip_t *)data)->ip_info.ip;
    xSemaphoreTake(lock, portMAX_DELAY);
    snprintf(net.ip, sizeof net.ip, IPSTR, IP2STR(&ip));
    xSemaphoreGive(lock);
    xEventGroupSetBits(ev, UP);
  } else if (base == WIFI_EVENT && id == WIFI_EVENT_AP_STACONNECTED) {
    xSemaphoreTake(lock, portMAX_DELAY);
    if (net.setup.phase == PK_SETUP_WAITING) net.setup.phase = PK_SETUP_PHONE;
    xSemaphoreGive(lock);
  }
}

// Leaves the network in use, if any, and waits for the radio to say so: that event arriving later would look like the
// next network refusing.
static void leave(void) {
  wifi_ap_record_t ap;
  bool in = esp_wifi_sta_get_ap_info(&ap) == ESP_OK;
  xEventGroupClearBits(ev, DOWN);
  esp_wifi_disconnect();
  if (in) xEventGroupWaitBits(ev, DOWN, false, false, pdMS_TO_TICKS(1000));
}

// Joins one network and waits up to 15 s.
static pk_join_t join(const pk_network_t *n) {
  leave();
  wifi_config_t wc = {0};
  // The driver's fields are full at 32 and 64 characters, with no end mark.
  memcpy(wc.sta.ssid, n->ssid, strnlen(n->ssid, sizeof wc.sta.ssid));
  memcpy(wc.sta.password, n->pass, strnlen(n->pass, sizeof wc.sta.password));
  // Only the deepest radio saving uses it (docs/power.md): about 300 ms between wake-ups while dozing, and the
  // service still reaches the gadget.
  wc.sta.listen_interval = 3;
  esp_err_t e = esp_wifi_set_config(WIFI_IF_STA, &wc);
  memset(&wc, 0, sizeof wc);
  if (e != ESP_OK) return PK_JOIN_PASSWORD;  // the driver kept the network before this one: do not join that
  net.reason = 0;
  xEventGroupClearBits(ev, UP | DOWN);
  esp_wifi_connect();
  EventBits_t b = xEventGroupWaitBits(ev, UP | DOWN, false, false, pdMS_TO_TICKS(15000));
  if (b & UP) return PK_JOIN_OK;
  int reason = net.reason;
  if (b & DOWN) return refusal(reason);
  leave();
  return PK_JOIN_SILENT;
}

// Tries the network that was sent or typed, and saves it when it is good (pk_setup_result). Returns true when joined.
static bool try_new(void) {
  xSemaphoreTake(lock, portMAX_DELAY);
  pk_network_t one = trying;
  bool by_name = typed;
  memset(trying.pass, 0, sizeof trying.pass);
  net.setup.phase = PK_SETUP_TRYING, net.setup.here = here;
  memcpy(net.setup.ssid, one.ssid, sizeof net.setup.ssid);
  xSemaphoreGive(lock);
  set_state(PK_WIFI_CONNECTING, one.ssid, NULL);
  pk_join_t how = join(&one);
  int reason = net.reason;
  xSemaphoreTake(lock, portMAX_DELAY);
  bool keep = pk_setup_result(&net.setup, how, reason, by_name);
  net.state = how == PK_JOIN_OK ? PK_WIFI_CONNECTED : PK_WIFI_FAILED;
  pk_join_why(&net.why, how, one.ssid, reason);
  if (keep) saved_n = pk_wifi_remember(saved, saved_n, &one), store();
  xSemaphoreGive(lock);
  memset(one.pass, 0, sizeof one.pass);
  if (keep) {
    printf("UI wifi: added %s%s\n", one.ssid, how == PK_JOIN_OK ? "" : " (not in range now)");
    setup_cmd_t done = SETUP_DONE;
    xQueueSend(setup_q, &done, 0);
  }
  return how == PK_JOIN_OK;
}

static void station_task(void *arg) {
  esp_sntp_config_t sntp = ESP_NETIF_SNTP_DEFAULT_CONFIG("pool.ntp.org");
  setenv("TZ", TZ, 1);
  tzset();
  bool sntp_on = false;
  for (int i = 0;;) {
    if (xEventGroupGetBits(ev) & TRY) {
      xEventGroupClearBits(ev, TRY);
      if (try_new()) goto connected;
      i = 0;  // the list starts with the newest
      continue;
    }
    if (xEventGroupClearBits(ev, KICK) & KICK) i = 0;  // the list changed: from its top
    if (radio_off) {
      wifi_ps_type_t ps;
      esp_wifi_get_ps(&ps);
      esp_wifi_disconnect();
      esp_wifi_stop();
      set_state(PK_WIFI_OFF, "", NULL);
      printf("UI wifi: off\n");
      while (radio_off) xEventGroupWaitBits(ev, KICK, true, false, portMAX_DELAY);
      esp_wifi_start();
      esp_wifi_set_ps(ps);
      printf("UI wifi: on\n");
      i = 0;
    }
    xSemaphoreTake(lock, portMAX_DELAY);
    int n = saved_n;
    pk_network_t one = n ? saved[i % n] : (pk_network_t){0};
    xSemaphoreGive(lock);
    if (!n || setting_up || looking) {  // joining one would cut the look short, and the list would come empty
      memset(one.pass, 0, sizeof one.pass);
      if (!n) set_state(PK_WIFI_NONE, "", NULL);
      xEventGroupWaitBits(ev, KICK | TRY, false, false, pdMS_TO_TICKS(looking ? 100 : 1000));
      continue;
    }
    set_state(PK_WIFI_CONNECTING, one.ssid, NULL);
    pk_join_t how = join(&one);
    xSemaphoreTake(lock, portMAX_DELAY);
    bool chosen = pick.trying && !strcmp(one.ssid, pick.ssid);
    xSemaphoreGive(lock);
    if (chosen && how == PK_JOIN_ABSENT && !(xEventGroupGetBits(ev) & (KICK | TRY))) how = join(&one);
    memset(one.pass, 0, sizeof one.pass);
    if (chosen && !(xEventGroupGetBits(ev) & KICK)) {  // KICK: chosen again meanwhile, and tried again
      xSemaphoreTake(lock, portMAX_DELAY);
      pick.trying = false;
      pk_join_why(&pick.why, how, one.ssid, net.reason);
      xSemaphoreGive(lock);
      printf("UI wifi: %s, chosen on the gadget: %s\n", one.ssid, how == PK_JOIN_OK ? "joined" : "not joined");
    }
    if (how == PK_JOIN_OK) {
      set_state(PK_WIFI_CONNECTED, one.ssid, NULL);
      printf("UI wifi: joined %s, free internal RAM %u bytes\n", one.ssid,
             (unsigned)heap_caps_get_free_size(MALLOC_CAP_INTERNAL));
    connected:
      if (!sntp_on) sntp_on = esp_netif_sntp_init(&sntp) == ESP_OK;
      xEventGroupClearBits(ev, DOWN);
      EventBits_t w = xEventGroupWaitBits(ev, DOWN | TRY | KICK, false, false, portMAX_DELAY);
      if (w & (TRY | KICK)) continue;  // the setup wants the station, or the list changed
      printf("UI wifi: dropped (reason %d)\n", net.reason);
      pk_note_t why;
      pk_note(&why, TX_WIFI_DROPPED, net.ssid);
      set_state(PK_WIFI_FAILED, NULL, &why);
      i = 0;
      continue;
    }
    pk_note_t why;
    pk_join_why(&why, how, one.ssid, net.reason);
    set_state(PK_WIFI_FAILED, one.ssid, &why);
    i++;
    // A pause after trying every network; a change in the list or the setup ends it.
    xEventGroupWaitBits(ev, KICK | TRY, false, false, pdMS_TO_TICKS(i % n == 0 ? 10000 : 1000));
  }
}

// ---------------------------------------------------------------- the setup: DNS that answers everything

// Every name the phone asks for points to the gadget, so the phone opens the setup page by itself.
static void dns_task(void *arg) {
  uint8_t buf[512];
  for (;;) {
    struct sockaddr_in from;
    socklen_t fl = sizeof from;
    int n = recvfrom(dns_sock, buf, sizeof buf, 0, (struct sockaddr *)&from, &fl);
    if (n < 0) break;  // the socket was closed: the setup ended
    if (n < 12 || n + 16 > (int)sizeof buf) continue;
    int q = 12;
    while (q < n && buf[q]) q += buf[q] + 1;  // the question's name
    if (q + 5 > n) continue;
    bool a_query = buf[q + 1] == 0 && buf[q + 2] == 1;
    int end = q + 5;
    buf[2] = 0x81, buf[3] = 0x80;               // a response, recursion available, no error
    buf[6] = 0, buf[7] = a_query ? 1 : 0;       // answers
    buf[8] = buf[9] = buf[10] = buf[11] = 0;    // no authority, no additional
    if (a_query) {
      const uint8_t answer[] = {0xC0, 0x0C, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4, 192, 168, 4, 1};
      memcpy(buf + end, answer, sizeof answer);
      end += sizeof answer;
    }
    sendto(dns_sock, buf, end, 0, (struct sockaddr *)&from, fl);
  }
  dns_task_h = NULL;
  vTaskDeleteWithCaps(NULL);
}

// ---------------------------------------------------------------- the setup page

static void json_str(char *out, size_t n, const char *s) {  // a JSON string, quotes included
  size_t k = 0;
  out[k++] = '"';
  for (; *s && k + 7 < n; s++) {
    unsigned char c = (unsigned char)*s;
    if (c == '"' || c == '\\') out[k++] = '\\', out[k++] = (char)c;
    else if (c < 0x20) k += snprintf(out + k, n - k, "\\u%04x", c);
    else out[k++] = (char)c;
  }
  out[k++] = '"';
  out[k] = 0;
}

static esp_err_t page_get(httpd_req_t *req) {
  httpd_resp_set_type(req, "text/html; charset=utf-8");
  httpd_resp_set_hdr(req, "Cache-Control", "no-store");
  httpd_resp_set_hdr(req, "Content-Encoding", "gzip");
  int l = pk_language();
  return httpd_resp_send(req, pages[l].from, pages[l].to - pages[l].from);
}

// Looks for the networks around and keeps them for the page, one row for each name. `channel`, when given,
// gets the one for the gadget's own network, chosen from everything heard. About 2 s.
static void look_around(int *channel) {
  static EXT_RAM_BSS_ATTR wifi_ap_record_t seen[PK_HEARD_MAX];
  pk_heard_t *all = heap_caps_calloc(PK_HEARD_MAX, sizeof *all, MALLOC_CAP_SPIRAM);
  uint16_t count = PK_HEARD_MAX;
  // Back to the gadget's own channel between one and the next, so a phone on it is not dropped.
  wifi_scan_config_t sc = {.show_hidden = true, .home_chan_dwell_time = 100};
  // A radio that is joining a network cannot look: without a connection to lose, that try ends first.
  wifi_ap_record_t in;
  bool joined = esp_wifi_sta_get_ap_info(&in) == ESP_OK;
  esp_err_t e = esp_wifi_scan_start(&sc, true);
  for (int i = 0; i < 8 && (e == ESP_ERR_WIFI_STATE || e == ESP_ERR_WIFI_NOT_STARTED); i++) {  // or it is only turning on
    if (!joined) esp_wifi_disconnect();
    vTaskDelay(pdMS_TO_TICKS(250));
    e = esp_wifi_scan_start(&sc, true);
  }
  if (e != ESP_OK || esp_wifi_scan_get_ap_records(&count, seen) != ESP_OK) count = 0;
  if (e != ESP_OK) printf("UI setup: could not look for networks (%s)\n", esp_err_to_name(e));
  for (int i = 0; all && i < count; i++) {
    memcpy(all[i].ssid, seen[i].ssid, sizeof all[i].ssid - 1);
    all[i].rssi = seen[i].rssi, all[i].channel = seen[i].primary, all[i].open = seen[i].authmode == WIFI_AUTH_OPEN;
  }
  if (!all) count = 0;
  if (channel) *channel = pk_wifi_channel(all, count);
  int rows = pk_wifi_rows(all, count);
  xSemaphoreTake(lock, portMAX_DELAY);
  if (e == ESP_OK) {  // a look that failed does not empty the list
    if (rows) memcpy(heard, all, rows * sizeof *all);
    heard_n = rows;
  }
  looking = false;
  xSemaphoreGive(lock);
  heap_caps_free(all);
}

static esp_err_t setup_get(httpd_req_t *req) {
  char *out = malloc(4096), item[160], name[80];
  if (!out) return httpd_resp_send_500(req);
  int k = snprintf(out, 4096, "{\"language\":\"%s\",\"device\":{\"name\":", pk_language_codes[pk_language()]);
  json_str(name, sizeof name, net.setup.ap_ssid);
  xSemaphoreTake(lock, portMAX_DELAY);
  k += snprintf(out + k, 4096 - k, "%s,\"version\":\"%s\",\"board\":\"%s\"},\"looking\":%s,\"networks\":[", name, version_,
                board_, looking ? "true" : "false");
  for (int i = 0; i < heard_n; i++) {
    json_str(name, sizeof name, heard[i].ssid);
    int len = snprintf(item, sizeof item, "%s{\"ssid\":%s,\"rssi\":%d,\"secure\":%s}", i ? "," : "", name, heard[i].rssi,
                       heard[i].open ? "false" : "true");
    if (k + len + 768 >= 4096) break;  // room for the sections
    memcpy(out + k, item, len + 1), k += len;
  }
  xSemaphoreGive(lock);
  char at[96], url[112];
  pk_cloud_server(at, sizeof at);
  json_str(url, sizeof url, at);
  // Sections of the page beyond the Wi-Fi: plugins add theirs here.
  char label[48], hint[256], on[80];
  xSemaphoreTake(lock, portMAX_DELAY);
  json_str(on, sizeof on, net.state == PK_WIFI_CONNECTED ? net.ssid : "");
  xSemaphoreGive(lock);
  json_str(name, sizeof name, pk_t(TX_SETUP_PANEL));
  json_str(label, sizeof label, pk_t(TX_SETUP_PANEL_ADDRESS));
  json_str(hint, sizeof hint, pk_t(TX_SETUP_PANEL_HINT));
  k += snprintf(out + k, 4096 - k,
                "],\"connected\":%s,\"sections\":[{\"id\":\"panel\",\"title\":%s,\"fields\":[{\"id\":\"server\",\"label\":%s,"
                "\"type\":\"url\",\"value\":%s,\"hint\":%s}]}]}", on, name, label, url, hint);
  httpd_resp_set_type(req, "application/json");
  esp_err_t e = httpd_resp_send(req, out, k);
  free(out);
  return e;
}

// Another look for networks, in the setup's task: this answers at once and the page asks for the list again.
static esp_err_t look_post(httpd_req_t *req) {
  xSemaphoreTake(lock, portMAX_DELAY);
  bool start = !looking && net.setup.phase != PK_SETUP_TRYING && !(net.setup.phase == PK_SETUP_DONE && net.setup.ok);  // then it is closing
  if (start) looking = true;
  xSemaphoreGive(lock);
  setup_cmd_t cmd = SETUP_LOOK;
  if (start && xQueueSend(setup_q, &cmd, 0) != pdTRUE) looking = false;
  httpd_resp_set_type(req, "application/json");
  return httpd_resp_sendstr(req, "{}");
}

static esp_err_t answer(httpd_req_t *req, bool ok, bool pending, const char *msg, const char *detail) {
  char m[160], d[200], out[448];
  json_str(m, sizeof m, msg);
  json_str(d, sizeof d, detail ? detail : "");
  snprintf(out, sizeof out, "{\"ok\":%s,\"pending\":%s,\"message\":%s,\"detail\":%s}", ok ? "true" : "false",
           pending ? "true" : "false", m, d);
  httpd_resp_set_type(req, "application/json");
  return httpd_resp_sendstr(req, out);
}

static esp_err_t setup_post(httpd_req_t *req) {
  char body[768];
  int n = req->content_len < (int)sizeof body - 1 ? req->content_len : (int)sizeof body - 1, got = 0;
  while (got < n) {
    int r = httpd_req_recv(req, body + got, n - got);
    if (r <= 0) return answer(req, false, false, pk_t(TX_SETUP_CUT), pk_t(TX_SETUP_TRY_AGAIN));
    got += r;
  }
  body[got] = 0;
  cJSON *j = cJSON_Parse(body);
  memset(body, 0, sizeof body);  // it held the password
  cJSON *wifi = cJSON_GetObjectItem(j, "wifi");
  const char *ssid = cJSON_GetStringValue(cJSON_GetObjectItem(wifi, "ssid"));
  const char *pass = cJSON_GetStringValue(cJSON_GetObjectItem(wifi, "password"));
  const char *server = cJSON_GetStringValue(cJSON_GetObjectItem(cJSON_GetObjectItem(j, "values"), "panel.server"));
  pk_tx_t why = TX_NONE;
  esp_err_t e;
  if (!wifi && server && net_online() && net.setup.phase != PK_SETUP_TRYING) {  // only the dashboard: the network stays
    if (pk_cloud_set_server(server, &why)) {
      xSemaphoreTake(lock, portMAX_DELAY);
      net.setup.phase = PK_SETUP_DONE, net.setup.ok = true, net.setup.here = false;
      net.setup.message = TX_SETUP_SAVED;
      pk_note_plain(&net.setup.detail, TX_SETUP_SAVED_HELP);
      xSemaphoreGive(lock);
      setup_cmd_t done = SETUP_DONE;
      xQueueSend(setup_q, &done, 0);
      e = answer(req, true, false, pk_t(TX_SETUP_SAVED), pk_t(TX_SETUP_SAVED_HELP));
    } else {
      e = answer(req, false, false, pk_t(TX_SETUP_BAD_ADDRESS), pk_t(why));
    }
  } else if (!ssid || !ssid[0] || strlen(ssid) > 32) {
    e = answer(req, false, false, pk_t(TX_SETUP_BAD_NETWORK), pk_t(TX_SETUP_BAD_NETWORK_HELP));
  } else if (!pk_wifi_password_ok(pass)) {
    e = answer(req, false, false, pk_t(TX_SETUP_BAD_PASSWORD), pk_t(TX_SETUP_BAD_PASSWORD_HELP));
  } else if (net.setup.phase == PK_SETUP_TRYING) {
    e = answer(req, false, false, pk_t(TX_SETUP_BUSY), pk_t(TX_SETUP_BUSY_HELP));
  } else if (server && !pk_cloud_set_server(server, &why)) {
    e = answer(req, false, false, pk_t(TX_SETUP_BAD_ADDRESS), pk_t(why));
  } else {
    xSemaphoreTake(lock, portMAX_DELAY);
    memset(&trying, 0, sizeof trying);
    strlcpy(trying.ssid, ssid, sizeof trying.ssid);
    if (pass) strlcpy(trying.pass, pass, sizeof trying.pass);
    typed = cJSON_IsTrue(cJSON_GetObjectItem(wifi, "typed")), here = false;
    net.setup.phase = PK_SETUP_TRYING;  // at once, so the status call below never sees the old phase
    xSemaphoreGive(lock);
    char msg[96];
    e = answer(req, true, true, pk_say(msg, sizeof msg, TX_SETUP_CONNECTING, ssid), pk_t(TX_SETUP_CONNECTING_HELP));
    xEventGroupSetBits(ev, TRY);
  }
  if (pass) memset((char *)pass, 0, strlen(pass));
  cJSON_Delete(j);
  return e;
}

static esp_err_t status_get(httpd_req_t *req) {
  char detail[192];
  xSemaphoreTake(lock, portMAX_DELAY);
  pk_setup_t s = net.setup;
  xSemaphoreGive(lock);
  if (s.phase == PK_SETUP_DONE) return answer(req, s.ok, false, pk_t(s.message), pk_note_words(&s.detail, detail, sizeof detail));
  return answer(req, false, true, pk_t(TX_WIFI_CONNECTING), NULL);
}

// Anything else (the phone's captive-portal checks among them) is sent to the page.
static esp_err_t to_page(httpd_req_t *req, httpd_err_code_t err) {
  httpd_resp_set_status(req, "302 Found");
  httpd_resp_set_hdr(req, "Location", "http://" AP_IP "/");
  // An iPhone only takes it for a sign-in page when the answer says something (Espressif's captive portal example).
  return httpd_resp_sendstr(req, "Pockon");
}

// ---------------------------------------------------------------- opening and closing the setup

static void setup_start(void) {
  setting_up = true;
  uint8_t mac[6];
  esp_read_mac(mac, ESP_MAC_WIFI_SOFTAP);
  static const char ALPHA[] = "abcdefghjkmnpqrstuvwxyz23456789";  // no 0/o, 1/l/i
  pk_setup_t su = {.phase = PK_SETUP_STARTING};
  snprintf(su.ap_ssid, sizeof su.ap_ssid, "Pockon-%02X%02X", mac[4], mac[5]);
  for (int i = 0; i < 8; i++) su.ap_pass[i] = ALPHA[esp_random() % (sizeof ALPHA - 1)];
  xSemaphoreTake(lock, portMAX_DELAY);
  net.setup = su;
  xSemaphoreGive(lock);

  int channel = 1;
  look_around(&channel);
  wifi_config_t ap = {.ap = {.max_connection = 2, .authmode = WIFI_AUTH_WPA2_PSK, .channel = channel}};
  wifi_ap_record_t cur;
  if (esp_wifi_sta_get_ap_info(&cur) == ESP_OK) ap.ap.channel = cur.primary;  // the radio has one channel
  strlcpy((char *)ap.ap.ssid, su.ap_ssid, sizeof ap.ap.ssid);
  ap.ap.ssid_len = strlen(su.ap_ssid);
  strlcpy((char *)ap.ap.password, su.ap_pass, sizeof ap.ap.password);
  esp_wifi_set_mode(WIFI_MODE_APSTA);
  esp_wifi_set_config(WIFI_IF_AP, &ap);
  esp_wifi_set_bandwidth(WIFI_IF_AP, WIFI_BW20);  // a narrow channel, with fewer neighbors in it

  httpd_config_t hc = HTTPD_DEFAULT_CONFIG();
  hc.lru_purge_enable = true;
  hc.max_open_sockets = 10;  // a phone opens several at once, its own checks among them
  hc.stack_size = 6144;
  if (httpd_start(&http, &hc) == ESP_OK) {
    const httpd_uri_t uris[] = {{.uri = "/", .method = HTTP_GET, .handler = page_get},
                                {.uri = "/api/setup", .method = HTTP_GET, .handler = setup_get},
                                {.uri = "/api/setup", .method = HTTP_POST, .handler = setup_post},
                                {.uri = "/api/setup/look", .method = HTTP_POST, .handler = look_post},
                                {.uri = "/api/setup/status", .method = HTTP_GET, .handler = status_get}};
    for (size_t i = 0; i < sizeof uris / sizeof uris[0]; i++) httpd_register_uri_handler(http, &uris[i]);
    httpd_register_err_handler(http, HTTPD_404_NOT_FOUND, to_page);
  }
  dns_sock = socket(AF_INET, SOCK_DGRAM, 0);
  struct sockaddr_in a = {.sin_family = AF_INET, .sin_port = htons(53), .sin_addr.s_addr = htonl(INADDR_ANY)};
  if (dns_sock >= 0 && bind(dns_sock, (struct sockaddr *)&a, sizeof a) == 0)
    xTaskCreatePinnedToCoreWithCaps(dns_task, "dns", 3072, NULL, 3, &dns_task_h, 0, MALLOC_CAP_SPIRAM);
  xSemaphoreTake(lock, portMAX_DELAY);
  net.setup.phase = PK_SETUP_WAITING;
  xSemaphoreGive(lock);
  printf("UI setup: network %s open on channel %d, %d networks around\n", su.ap_ssid, ap.ap.channel, heard_n);
}

// Closes the gadget's network. `keep_result`: the screen keeps showing how the try went (closing by itself after a
// network was added); otherwise the setup is forgotten (the person left the screen).
static void setup_stop(bool keep_result) {
  if (http) httpd_stop(http), http = NULL;
  if (dns_sock >= 0) shutdown(dns_sock, SHUT_RDWR), close(dns_sock), dns_sock = -1;
  esp_wifi_set_mode(WIFI_MODE_STA);
  setting_up = false;  // the station goes on within a second
  if (!keep_result) {
    xSemaphoreTake(lock, portMAX_DELAY);
    memset(&net.setup, 0, sizeof net.setup);
    xSemaphoreGive(lock);
  }
  printf("UI setup: closed%s\n", keep_result ? " (network added)" : "");
}

#define CLOSE_AFTER_OK_MS 5000  // the page on the phone shows "Connected" (it asks every second), then the network
                                // closes and the phone goes back to its own

// The setup opens and closes in its own task: starting the server and the access point takes a moment, and the
// screen must not wait for it.
static void setup_task(void *arg) {
  setup_cmd_t cmd;
  for (;;) {
    xQueueReceive(setup_q, &cmd, portMAX_DELAY);
    if (cmd == SETUP_OPEN && !setting_up) {
      setup_start();
    } else if (cmd == SETUP_OPEN) {  // still open from before: the screen goes back to its code
      xSemaphoreTake(lock, portMAX_DELAY);
      if (net.setup.phase == PK_SETUP_STARTING) net.setup.phase = PK_SETUP_WAITING;
      xSemaphoreGive(lock);
    } else if (cmd == SETUP_CLOSE && setting_up) {
      setup_stop(false);
    } else if (cmd == SETUP_LOOK) {
      look_around(NULL);
    } else if (cmd == SETUP_DONE && setting_up) {
      setup_cmd_t next;  // left the screen or opened it again meanwhile: that decides
      if (xQueuePeek(setup_q, &next, pdMS_TO_TICKS(CLOSE_AFTER_OK_MS))) continue;
      xSemaphoreTake(lock, portMAX_DELAY);
      bool another = net.setup.phase == PK_SETUP_TRYING;  // the phone sent one more network: its result decides
      xSemaphoreGive(lock);
      if (!another) setup_stop(true);
    }
  }
}

void net_setup(bool on) {
  if (on) {
    xSemaphoreTake(lock, portMAX_DELAY);
    net.setup.phase = PK_SETUP_STARTING;
    xSemaphoreGive(lock);
  }
  setup_cmd_t cmd = on ? SETUP_OPEN : SETUP_CLOSE;
  xQueueSend(setup_q, &cmd, 0);
}

// ---------------------------------------------------------------- adding a network on the gadget itself

void net_look(void) {
  xSemaphoreTake(lock, portMAX_DELAY);
  bool start = !looking;
  looking = true;
  xSemaphoreGive(lock);
  setup_cmd_t cmd = SETUP_LOOK;
  if (start && xQueueSend(setup_q, &cmd, 0) != pdTRUE) looking = false;
}

int net_heard(pk_heard_t out[PK_HEARD_MAX], bool *still) {
  xSemaphoreTake(lock, portMAX_DELAY);
  int n = heard_n;
  memcpy(out, heard, n * sizeof *out);
  *still = looking;
  xSemaphoreGive(lock);
  return n;
}

void net_join(const char *ssid, const char *pass, bool by_name) {
  xSemaphoreTake(lock, portMAX_DELAY);
  memset(&trying, 0, sizeof trying);
  strlcpy(trying.ssid, ssid, sizeof trying.ssid);
  strlcpy(trying.pass, pass, sizeof trying.pass);
  typed = by_name, here = true;
  net.setup = (pk_setup_t){.phase = PK_SETUP_TRYING, .here = true};
  strlcpy(net.setup.ssid, ssid, sizeof net.setup.ssid);
  xSemaphoreGive(lock);
  xEventGroupSetBits(ev, TRY | DOWN);  // DOWN: a saved network being tried meanwhile gives way
}

// ---------------------------------------------------------------- status and start

void net_status(pk_ui_status_t *st) {
  xSemaphoreTake(lock, portMAX_DELAY);
  st->wifi = net.state;
  memcpy(st->ssid, net.ssid, sizeof st->ssid);
  memcpy(st->ip, net.ip, sizeof st->ip);
  st->wifi_why = net.why;
  st->saved = saved_n;
  for (int i = 0; i < saved_n; i++) memcpy(st->saved_ssid[i], saved[i].ssid, sizeof st->saved_ssid[i]);
  st->setup = net.setup;
  memcpy(st->picked, pick.ssid, sizeof st->picked);
  st->picking = pick.trying, st->pick_why = pick.why;
  xSemaphoreGive(lock);
}

bool net_online(void) {
  xSemaphoreTake(lock, portMAX_DELAY);
  bool on = net.state == PK_WIFI_CONNECTED;
  xSemaphoreGive(lock);
  return on;
}

void net_init(const char *version, const char *board) {
  version_ = version, board_ = board;
  lock = xSemaphoreCreateMutex();
  ev = xEventGroupCreate();
  setup_q = xQueueCreate(4, sizeof(setup_cmd_t));
  load();
  esp_netif_create_default_wifi_sta();
  ap_netif = esp_netif_create_default_wifi_ap();
  wifi_init_config_t cfg = WIFI_INIT_CONFIG_DEFAULT();
  ESP_ERROR_CHECK(esp_wifi_init(&cfg));
  esp_wifi_set_storage(WIFI_STORAGE_RAM);  // the networks live in "pockon"/"wifi", not in the driver's own copy
  // The gadget's network says where its page is as it gives the phone an address (DHCP option 114).
  static char portal[] = "http://" AP_IP "/";
  esp_netif_dhcps_stop(ap_netif);
  esp_netif_dhcps_option(ap_netif, ESP_NETIF_OP_SET, ESP_NETIF_CAPTIVEPORTAL_URI, portal, strlen(portal));
  esp_netif_dhcps_start(ap_netif);
  esp_event_handler_register(WIFI_EVENT, ESP_EVENT_ANY_ID, on_event, NULL);
  esp_event_handler_register(IP_EVENT, IP_EVENT_STA_GOT_IP, on_event, NULL);
  esp_wifi_set_mode(WIFI_MODE_STA);
  esp_wifi_start();
  xTaskCreatePinnedToCoreWithCaps(station_task, "station", 6144, NULL, 4, NULL, 0, MALLOC_CAP_SPIRAM);
  xTaskCreatePinnedToCoreWithCaps(setup_task, "setup", 4096, NULL, 3, NULL, 0, MALLOC_CAP_SPIRAM);
}

// ---------------------------------------------------------------- is there internet

// Opens a connection to two of the internet's public name servers, by number, as a network without internet often has no
// names either. Nothing is sent: one that opens is enough.
bool net_internet(void) {
  static const char *const WHO[] = {"1.1.1.1", "8.8.8.8"};
  struct pollfd opening[2];
  bool some = false;
  int left = 0;
  for (int i = 0; i < 2; i++) {
    struct sockaddr_in to = {.sin_family = AF_INET, .sin_port = htons(443)};
    inet_pton(AF_INET, WHO[i], &to.sin_addr);
    int s = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    opening[i] = (struct pollfd){.fd = s, .events = POLLOUT};
    if (s < 0) continue;
    fcntl(s, F_SETFL, O_NONBLOCK);
    if (!connect(s, (struct sockaddr *)&to, sizeof to)) some = true;
    else if (errno == EINPROGRESS) left++;
  }
  int64_t end = esp_timer_get_time() + 5000000;
  while (!some && left) {
    int64_t ms = (end - esp_timer_get_time()) / 1000;
    if (ms <= 0 || poll(opening, 2, (int)ms) <= 0) break;
    for (int i = 0; i < 2; i++) {
      if (opening[i].fd < 0 || !opening[i].revents) continue;
      int e = 0;
      socklen_t len = sizeof e;
      if (!getsockopt(opening[i].fd, SOL_SOCKET, SO_ERROR, &e, &len) && !e) some = true;
      close(opening[i].fd), opening[i].fd = -1, left--;
    }
  }
  for (int i = 0; i < 2; i++)
    if (opening[i].fd >= 0) close(opening[i].fd);
  return some;
}
