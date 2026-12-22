// Wi-Fi for the bench (net.h). Passwords never go to the log, and their buffers are cleared after use.
#include "net.h"
#include "pockon/cloud.h"

#include <stdio.h>
#include <string.h>
#include <time.h>

#include "cJSON.h"
#include "esp_event.h"
#include "esp_heap_caps.h"
#include "esp_http_server.h"
#include "esp_mac.h"
#include "esp_netif.h"
#include "esp_netif_sntp.h"
#include "esp_random.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"
#include "freertos/event_groups.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "lwip/sockets.h"
#include "nvs.h"

#define TZ "<-03>3"  // Brasília time; a setting later
#define AP_IP "192.168.4.1"

typedef struct { char ssid[33]; char pass[65]; } network_t;  // the Charm firmware's layout, so its networks carry over

static const char *version_, *board_;
static network_t saved[PK_WIFI_MAX];
static int saved_n;

static struct {
  pk_wifi_state_t state;
  char ssid[33], ip[16], why[96];
  int reason;
  pk_setup_t setup;
} net;
static SemaphoreHandle_t lock;
static EventGroupHandle_t ev;
#define UP BIT0
#define DOWN BIT1
#define KICK BIT2   // the saved list changed: start over
#define PAUSE BIT3  // the setup is trying a network: leave the station alone
#define TRY BIT4    // a network from the phone waits to be tried

static volatile bool radio_off;  // asked by net_power; station_task turns the radio off and on

static network_t trying;  // the network the phone sent
static bool typed;         // its name was typed on the page, not picked from the list
static QueueHandle_t setup_q;  // opens and closes the setup (setup_task)
typedef enum { SETUP_OPEN, SETUP_CLOSE, SETUP_DONE } setup_cmd_t;
static httpd_handle_t http;
static int dns_sock = -1;
static TaskHandle_t dns_task_h;
static esp_netif_t *ap_netif;

extern const char setup_html_start[] asm("_binary_setup_html_start");
extern const char setup_html_end[] asm("_binary_setup_html_end");

// ---------------------------------------------------------------- saved networks

static void store(void) {
  nvs_handle_t h;
  if (nvs_open("pockon", NVS_READWRITE, &h) != ESP_OK) return;
  if (saved_n) nvs_set_blob(h, "wifi", saved, saved_n * sizeof saved[0]);
  else nvs_erase_key(h, "wifi");
  nvs_commit(h);
  nvs_close(h);
}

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

// The newest first; the same name replaces the old entry; past the limit the oldest goes.
static void remember(const network_t *n) {
  int at = saved_n < PK_WIFI_MAX ? saved_n : PK_WIFI_MAX - 1;
  for (int i = 0; i < saved_n; i++)
    if (!strcmp(saved[i].ssid, n->ssid)) at = i;
  memmove(&saved[1], &saved[0], at * sizeof saved[0]);
  saved[0] = *n;
  if (saved_n < PK_WIFI_MAX && at == saved_n) saved_n++;
  store();
}

void net_forget(const char *ssid) {
  xSemaphoreTake(lock, portMAX_DELAY);
  for (int i = 0; i < saved_n; i++)
    if (!strcmp(saved[i].ssid, ssid)) {
      memmove(&saved[i], &saved[i + 1], (saved_n - i - 1) * sizeof saved[0]);
      memset(&saved[--saved_n], 0, sizeof saved[0]);
      break;
    }
  store();
  xSemaphoreGive(lock);
  xEventGroupSetBits(ev, KICK | DOWN);
}

void net_power(bool on) {
  radio_off = !on;
  xEventGroupSetBits(ev, KICK | DOWN);
}

// ---------------------------------------------------------------- the station

static void set_state(pk_wifi_state_t st, const char *ssid, const char *why) {
  xSemaphoreTake(lock, portMAX_DELAY);
  net.state = st;
  if (ssid) snprintf(net.ssid, sizeof net.ssid, "%s", ssid);
  snprintf(net.why, sizeof net.why, "%s", why ? why : "");
  xSemaphoreGive(lock);
}

static void reason_words(char *out, size_t n, const char *ssid, int reason) {
  if (reason == WIFI_REASON_AUTH_FAIL || reason == WIFI_REASON_4WAY_HANDSHAKE_TIMEOUT ||
      reason == WIFI_REASON_HANDSHAKE_TIMEOUT)
    snprintf(out, n, "A senha de %s não foi aceita.", ssid);
  else if (reason == WIFI_REASON_NO_AP_FOUND)
    snprintf(out, n, "A rede %s não está ao alcance.", ssid);
  else
    snprintf(out, n, "%s recusou a conexão (motivo %d).", ssid, reason);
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

// Joins one network and waits up to 15 s. Returns UP, DOWN (refused) or 0 (no answer).
static EventBits_t join(const network_t *n) {
  wifi_config_t wc = {0};
  strlcpy((char *)wc.sta.ssid, n->ssid, sizeof wc.sta.ssid);
  strlcpy((char *)wc.sta.password, n->pass, sizeof wc.sta.password);
  // Only the deepest radio saving uses it (docs/power.md): about 300 ms between wake-ups while dozing, and the
  // service still reaches the gadget.
  wc.sta.listen_interval = 3;
  esp_wifi_disconnect();
  esp_wifi_set_config(WIFI_IF_STA, &wc);
  memset(&wc, 0, sizeof wc);
  xEventGroupClearBits(ev, UP | DOWN);
  esp_wifi_connect();
  return xEventGroupWaitBits(ev, UP | DOWN, false, false, pdMS_TO_TICKS(15000)) & (UP | DOWN);
}

// Tries the network the phone sent and saves it when it works. A typed one that is not there now is saved too: it may
// be the hotspot of the very phone that is on this page, which only turns on after it leaves. Returns true when joined.
static bool try_from_phone(void) {
  char why[96];
  xSemaphoreTake(lock, portMAX_DELAY);
  net.setup.phase = PK_SETUP_TRYING;
  snprintf(net.setup.ssid, sizeof net.setup.ssid, "%s", trying.ssid);
  xSemaphoreGive(lock);
  set_state(PK_WIFI_CONNECTING, trying.ssid, NULL);
  EventBits_t b = join(&trying);
  bool absent = !b || ((b & DOWN) && net.reason == WIFI_REASON_NO_AP_FOUND);
  bool later = typed && !(b & UP) && absent, keep = (b & UP) || later;
  xSemaphoreTake(lock, portMAX_DELAY);
  net.setup.phase = PK_SETUP_DONE, net.setup.ok = keep;
  if (b & UP) {
    snprintf(net.setup.message, sizeof net.setup.message, "Conectado");
    snprintf(net.setup.detail, sizeof net.setup.detail,
             "%s foi salva. A rede do Pockon fecha e o celular volta para a dele.", trying.ssid);
    net.state = PK_WIFI_CONNECTED, net.why[0] = 0;
  } else if (later) {
    snprintf(net.setup.message, sizeof net.setup.message, "Rede salva");
    snprintf(net.setup.detail, sizeof net.setup.detail,
             "%s não está ao alcance agora. O Pockon entra nela assim que ela ligar.", trying.ssid);
  } else {
    if (b & DOWN) reason_words(why, sizeof why, trying.ssid, net.reason);
    else snprintf(why, sizeof why, "%s não respondeu.", trying.ssid);
    snprintf(net.setup.message, sizeof net.setup.message, "Não conectou");
    snprintf(net.setup.detail, sizeof net.setup.detail, "%s Tente de novo pela página no celular.", why);
    net.state = PK_WIFI_FAILED;
  }
  xSemaphoreGive(lock);
  if (keep) {
    xSemaphoreTake(lock, portMAX_DELAY);
    remember(&trying);
    xSemaphoreGive(lock);
    printf("UI wifi: added %s%s\n", trying.ssid, later ? " (not in range now)" : "");
    setup_cmd_t done = SETUP_DONE;
    xQueueSend(setup_q, &done, 0);
  }
  memset(trying.pass, 0, sizeof trying.pass);
  return b & UP;
}

static void station_task(void *arg) {
  esp_sntp_config_t sntp = ESP_NETIF_SNTP_DEFAULT_CONFIG("pool.ntp.org");
  setenv("TZ", TZ, 1);
  tzset();
  bool sntp_on = false;
  for (int i = 0;;) {
    if (xEventGroupGetBits(ev) & TRY) {
      xEventGroupClearBits(ev, TRY);
      if (try_from_phone()) goto connected;
      continue;
    }
    xEventGroupClearBits(ev, KICK);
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
    network_t one = n ? saved[i % n] : (network_t){0};
    xSemaphoreGive(lock);
    if (!n || (xEventGroupGetBits(ev) & PAUSE)) {
      if (!n) set_state(PK_WIFI_NONE, "", NULL);
      xEventGroupWaitBits(ev, KICK | TRY, false, false, pdMS_TO_TICKS(1000));
      continue;
    }
    set_state(PK_WIFI_CONNECTING, one.ssid, NULL);
    EventBits_t b = join(&one);
    memset(one.pass, 0, sizeof one.pass);
    if (b & UP) {
      set_state(PK_WIFI_CONNECTED, one.ssid, NULL);
      printf("UI wifi: joined %s, free internal RAM %u bytes\n", one.ssid,
             (unsigned)heap_caps_get_free_size(MALLOC_CAP_INTERNAL));
    connected:
      if (!sntp_on) sntp_on = esp_netif_sntp_init(&sntp) == ESP_OK;
      xEventGroupClearBits(ev, DOWN);
      EventBits_t w = xEventGroupWaitBits(ev, DOWN | TRY | KICK, false, false, portMAX_DELAY);
      if (w & (TRY | KICK)) continue;  // the setup wants the station, or the list changed
      printf("UI wifi: dropped (reason %d)\n", net.reason);
      char why[96];
      snprintf(why, sizeof why, "A conexão com %s caiu. Tentando de novo.", net.ssid);
      set_state(PK_WIFI_FAILED, NULL, why);
      i = 0;
      continue;
    }
    char why[96];
    if (b & DOWN) reason_words(why, sizeof why, one.ssid, net.reason);
    else snprintf(why, sizeof why, "%s não respondeu.", one.ssid);
    esp_wifi_disconnect();
    set_state(PK_WIFI_FAILED, one.ssid, why);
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
  vTaskDelete(NULL);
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
  return httpd_resp_send(req, setup_html_start, setup_html_end - setup_html_start - 1);  // without the added NUL
}

static esp_err_t setup_get(httpd_req_t *req) {
  static wifi_ap_record_t seen[16];
  uint16_t count = 16;
  wifi_scan_config_t sc = {.show_hidden = false};
  if (esp_wifi_scan_start(&sc, true) != ESP_OK || esp_wifi_scan_get_ap_records(&count, seen) != ESP_OK) count = 0;
  char *out = malloc(4096), item[160], name[80];
  if (!out) return httpd_resp_send_500(req);
  int k = snprintf(out, 4096, "{\"device\":{\"name\":");
  json_str(name, sizeof name, net.setup.ap_ssid);
  k += snprintf(out + k, 4096 - k, "%s,\"version\":\"%s\",\"board\":\"%s\"},\"networks\":[", name, version_, board_);
  int listed = 0;
  for (int i = 0; i < count; i++) {
    if (!seen[i].ssid[0]) continue;
    bool dup = false;  // one row per name: the strongest comes first in a scan
    for (int j = 0; j < i; j++) dup |= !strcmp((char *)seen[j].ssid, (char *)seen[i].ssid);
    if (dup) continue;
    json_str(name, sizeof name, (char *)seen[i].ssid);
    int len = snprintf(item, sizeof item, "%s{\"ssid\":%s,\"rssi\":%d,\"secure\":%s}", listed ? "," : "", name,
                       seen[i].rssi, seen[i].authmode == WIFI_AUTH_OPEN ? "false" : "true");
    if (k + len + 512 >= 4096) break;  // room for the sections
    memcpy(out + k, item, len + 1), k += len, listed++;
  }
  char at[96], url[112];
  pk_cloud_server(at, sizeof at);
  json_str(url, sizeof url, at);
  // Sections of the page beyond the Wi-Fi: plugins add theirs here.
  k += snprintf(out + k, 4096 - k,
                "],\"sections\":[{\"id\":\"panel\",\"title\":\"Painel\",\"fields\":[{\"id\":\"server\",\"label\":\"Endereço do "
                "painel\",\"type\":\"url\",\"value\":%s,\"hint\":\"Mude só se você usa um painel próprio. Trocar o endereço "
                "desliga o Pockon da conta atual. Vazio volta ao original.\"}]}]}", url);
  httpd_resp_set_type(req, "application/json");
  esp_err_t e = httpd_resp_send(req, out, k);
  free(out);
  return e;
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
    if (r <= 0) return answer(req, false, false, "O pedido chegou pela metade.", "Tente de novo.");
    got += r;
  }
  body[got] = 0;
  cJSON *j = cJSON_Parse(body);
  memset(body, 0, sizeof body);  // it held the password
  cJSON *wifi = cJSON_GetObjectItem(j, "wifi");
  const char *ssid = cJSON_GetStringValue(cJSON_GetObjectItem(wifi, "ssid"));
  const char *pass = cJSON_GetStringValue(cJSON_GetObjectItem(wifi, "password"));
  const char *server = cJSON_GetStringValue(cJSON_GetObjectItem(cJSON_GetObjectItem(j, "values"), "panel.server"));
  const char *why = NULL;
  esp_err_t e;
  if (!ssid || !ssid[0] || strlen(ssid) > 32 || (pass && strlen(pass) > 64)) {
    e = answer(req, false, false, "Rede inválida.", "Escolha uma rede da lista ou digite o nome dela.");
  } else if (net.setup.phase == PK_SETUP_TRYING) {
    e = answer(req, false, false, "Já estou testando uma rede.", "Espere o resultado e tente de novo.");
  } else if (server && !pk_cloud_set_server(server, &why)) {
    e = answer(req, false, false, "Endereço do painel inválido.", why);
  } else {
    memset(&trying, 0, sizeof trying);
    strlcpy(trying.ssid, ssid, sizeof trying.ssid);
    if (pass) strlcpy(trying.pass, pass, sizeof trying.pass);
    typed = cJSON_IsTrue(cJSON_GetObjectItem(wifi, "typed"));
    char msg[96];
    snprintf(msg, sizeof msg, "Conectando em %s…", ssid);
    e = answer(req, true, true, msg, "O Pockon mostra o resultado na tela dele também.");
    xSemaphoreTake(lock, portMAX_DELAY);
    net.setup.phase = PK_SETUP_TRYING;  // at once, so the status call below never sees the old phase
    xSemaphoreGive(lock);
    xEventGroupSetBits(ev, TRY);
  }
  if (pass) memset((char *)pass, 0, strlen(pass));
  cJSON_Delete(j);
  return e;
}

static esp_err_t status_get(httpd_req_t *req) {
  xSemaphoreTake(lock, portMAX_DELAY);
  pk_setup_t s = net.setup;
  xSemaphoreGive(lock);
  if (s.phase == PK_SETUP_DONE) return answer(req, s.ok, false, s.message, s.detail);
  return answer(req, false, true, "Conectando…", NULL);
}

// Anything else (the phone's captive-portal checks among them) is sent to the page.
static esp_err_t to_page(httpd_req_t *req, httpd_err_code_t err) {
  httpd_resp_set_status(req, "302 Found");
  httpd_resp_set_hdr(req, "Location", "http://" AP_IP "/");
  return httpd_resp_send(req, NULL, 0);
}

// ---------------------------------------------------------------- opening and closing the setup

static void setup_start(void) {
  uint8_t mac[6];
  esp_read_mac(mac, ESP_MAC_WIFI_SOFTAP);
  static const char ALPHA[] = "abcdefghjkmnpqrstuvwxyz23456789";  // no 0/o, 1/l/i
  pk_setup_t su = {.phase = PK_SETUP_STARTING};
  snprintf(su.ap_ssid, sizeof su.ap_ssid, "Pockon-%02X%02X", mac[4], mac[5]);
  for (int i = 0; i < 8; i++) su.ap_pass[i] = ALPHA[esp_random() % (sizeof ALPHA - 1)];
  xSemaphoreTake(lock, portMAX_DELAY);
  net.setup = su;
  xSemaphoreGive(lock);

  wifi_config_t ap = {.ap = {.max_connection = 2, .authmode = WIFI_AUTH_WPA2_PSK, .channel = 1}};
  wifi_ap_record_t cur;
  if (esp_wifi_sta_get_ap_info(&cur) == ESP_OK) ap.ap.channel = cur.primary;  // the radio has one channel
  strlcpy((char *)ap.ap.ssid, su.ap_ssid, sizeof ap.ap.ssid);
  ap.ap.ssid_len = strlen(su.ap_ssid);
  strlcpy((char *)ap.ap.password, su.ap_pass, sizeof ap.ap.password);
  esp_wifi_set_mode(WIFI_MODE_APSTA);
  esp_wifi_set_config(WIFI_IF_AP, &ap);

  httpd_config_t hc = HTTPD_DEFAULT_CONFIG();
  hc.lru_purge_enable = true;
  hc.max_open_sockets = 5;
  hc.stack_size = 6144;
  if (httpd_start(&http, &hc) == ESP_OK) {
    const httpd_uri_t uris[] = {{.uri = "/", .method = HTTP_GET, .handler = page_get},
                                {.uri = "/api/setup", .method = HTTP_GET, .handler = setup_get},
                                {.uri = "/api/setup", .method = HTTP_POST, .handler = setup_post},
                                {.uri = "/api/setup/status", .method = HTTP_GET, .handler = status_get}};
    for (size_t i = 0; i < sizeof uris / sizeof uris[0]; i++) httpd_register_uri_handler(http, &uris[i]);
    httpd_register_err_handler(http, HTTPD_404_NOT_FOUND, to_page);
  }
  dns_sock = socket(AF_INET, SOCK_DGRAM, 0);
  struct sockaddr_in a = {.sin_family = AF_INET, .sin_port = htons(53), .sin_addr.s_addr = htonl(INADDR_ANY)};
  if (dns_sock >= 0 && bind(dns_sock, (struct sockaddr *)&a, sizeof a) == 0)
    xTaskCreatePinnedToCore(dns_task, "dns", 3072, NULL, 3, &dns_task_h, 0);
  xSemaphoreTake(lock, portMAX_DELAY);
  net.setup.phase = PK_SETUP_WAITING;
  xSemaphoreGive(lock);
  printf("UI setup: network %s open\n", su.ap_ssid);
}

// Closes the gadget's network. `keep_result`: the screen keeps showing how the try went (closing by itself after a
// network was added); otherwise the setup is forgotten (the person left the screen).
static void setup_stop(bool keep_result) {
  if (http) httpd_stop(http), http = NULL;
  if (dns_sock >= 0) shutdown(dns_sock, SHUT_RDWR), close(dns_sock), dns_sock = -1;
  esp_wifi_set_mode(WIFI_MODE_STA);
  if (!keep_result) {
    xSemaphoreTake(lock, portMAX_DELAY);
    memset(&net.setup, 0, sizeof net.setup);
    xSemaphoreGive(lock);
  }
  printf("UI setup: closed%s\n", keep_result ? " (network added)" : "");
}

#define CLOSE_AFTER_OK_MS 5000  // the page on the phone shows "Conectado" (it asks every second), then the network
                                // closes and the phone goes back to its own

// The setup opens and closes in its own task: starting the server and the access point takes a moment, and the
// screen must not wait for it.
static void setup_task(void *arg) {
  setup_cmd_t cmd;
  for (;;)
    if (xQueueReceive(setup_q, &cmd, portMAX_DELAY)) {
      if (cmd == SETUP_OPEN && !http) setup_start();
      else if (cmd == SETUP_CLOSE && http) setup_stop(false);
      else if (cmd == SETUP_DONE && http) {
        vTaskDelay(pdMS_TO_TICKS(CLOSE_AFTER_OK_MS));
        setup_cmd_t next;  // left the screen meanwhile: forget it all; opened again: leave it open
        if (xQueuePeek(setup_q, &next, 0) && next == SETUP_OPEN) continue;
        if (http) setup_stop(true);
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

// ---------------------------------------------------------------- status and start

void net_status(pk_ui_status_t *st) {
  xSemaphoreTake(lock, portMAX_DELAY);
  st->wifi = net.state;
  memcpy(st->ssid, net.ssid, sizeof st->ssid);
  memcpy(st->ip, net.ip, sizeof st->ip);
  memcpy(st->wifi_why, net.why, sizeof st->wifi_why);
  st->saved = saved_n;
  for (int i = 0; i < saved_n; i++) memcpy(st->saved_ssid[i], saved[i].ssid, sizeof st->saved_ssid[i]);
  st->setup = net.setup;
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
  esp_event_handler_register(WIFI_EVENT, ESP_EVENT_ANY_ID, on_event, NULL);
  esp_event_handler_register(IP_EVENT, IP_EVENT_STA_GOT_IP, on_event, NULL);
  esp_wifi_set_mode(WIFI_MODE_STA);
  esp_wifi_start();
  xTaskCreatePinnedToCore(station_task, "wifi", 6144, NULL, 4, NULL, 0);
  xTaskCreatePinnedToCore(setup_task, "setup", 4096, NULL, 3, NULL, 0);
}
