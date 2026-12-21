// The link to the Pockon service (pockon/cloud.h). The gadget's token lives in the key "dev_token" and never goes to a
// log. The service's address is the port's default, or the key "server" when set.
//
// While the gadget has no owner it asks every minute, and every 5 seconds with the Painel screen open, so the pairing
// shows up at once. Once it has an owner, each request waits at the service for up to WAIT_S seconds: a request from
// the dashboard (find the gadget) is answered as soon as it is made.
#include "pockon/cloud.h"

#include <stdio.h>
#include <string.h>

#include "cJSON.h"
#include "pockon/port.h"

#define PAIRING_EVERY_MS 5000
#define RETRY_MS 60000
#define WAIT_S 20
#define RINGING_EVERY_MS 2000  // while ringing: short requests, so a stop on either side shows on the other at once

static const char *version_, *board_;
static void (*fill_)(pk_ui_status_t *st);
static char base[96], token[64];
static volatile bool pairing;

static pk_cloud_t cloud;       // what the screen shows, under the port's lock
static int64_t code_until_us;  // when the code on screen stops working
static char found_id[40], found_how[12];  // a stop to report

static const char *host_of(const char *url) {
  return url + (strncmp(url, "https://", 8) ? (strncmp(url, "http://", 7) ? 0 : 7) : 8);
}

static void set(pk_cloud_state_t s, const char *why) {
  pk_port_cloud_lock();
  cloud.state = s;
  snprintf(cloud.why, sizeof cloud.why, "%s", why ? why : "");
  if (s != PK_CLOUD_UNPAIRED) cloud.code[0] = 0;
  if (s != PK_CLOUD_PAIRED) cloud.find_id[0] = 0;
  pk_port_cloud_unlock();
}

static void save_token(const char *t) {
  snprintf(token, sizeof token, "%s", t);
  pk_port_kv_set("dev_token", t);
}

static int post(const char *path, const char *body, int timeout_ms, char *out, size_t out_len, char *why,
                size_t why_len) {
  char url[160];
  snprintf(url, sizeof url, "%s%s", base, path);
  return pk_port_http_post(url, token, body, timeout_ms, out, out_len, why, why_len);
}

static const char *str(cJSON *o, const char *k) {
  const char *v = cJSON_GetStringValue(cJSON_GetObjectItem(o, k));
  return v ? v : "";
}

static bool do_register(char *why, size_t why_len) {
  char body[160], out[256];
  snprintf(body, sizeof body, "{\"board\":\"%s\",\"version\":\"%s\"}", board_, version_);
  int st = post("/api/device/register", body, 15000, out, sizeof out, why, why_len);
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

// Sends the status and reads what the service wants; returns how long to wait for the next exchange.
static uint32_t send_status(void) {
  static pk_ui_status_t st;  // big: kept off the task's stack
  fill_(&st);
  int rssi = pk_port_wifi_rssi();
  pk_port_cloud_lock();
  bool want = pairing;
  bool paired = cloud.state == PK_CLOUD_PAIRED;
  bool need_code = want && !paired && (!cloud.code[0] || code_until_us - pk_port_now_us() < 60 * 1000000LL);
  char ringing[40];
  snprintf(ringing, sizeof ringing, "%s", cloud.find_id);
  char found[40], how[12];
  snprintf(found, sizeof found, "%s", found_id);
  snprintf(how, sizeof how, "%s", found_how);
  pk_port_cloud_unlock();

  cJSON *b = cJSON_CreateObject();
  cJSON_AddStringToObject(b, "version", version_);
  if (st.battery >= 0) cJSON_AddNumberToObject(b, "battery", st.battery);
  cJSON_AddBoolToObject(b, "charging", st.charging);
  cJSON_AddStringToObject(b, "ssid", st.ssid);
  if (rssi) cJSON_AddNumberToObject(b, "rssi", rssi);
  cJSON_AddStringToObject(b, "ip", st.ip);
  cJSON_AddBoolToObject(b, "wantCode", need_code);
  if (ringing[0]) cJSON_AddStringToObject(b, "ringing", ringing);
  if (found[0]) {
    cJSON *f = cJSON_AddObjectToObject(b, "found");
    cJSON_AddStringToObject(f, "id", found);
    cJSON_AddStringToObject(f, "how", how);
  }
  // With an owner, the request waits at the service for news. Not while ringing: then the gadget asks often, so a
  // touch here or a Stop in the dashboard reaches the other side within RINGING_EVERY_MS.
  bool wait = paired && !found[0] && !ringing[0];
  if (wait) cJSON_AddNumberToObject(b, "wait", WAIT_S);
  char *body = cJSON_PrintUnformatted(b);
  cJSON_Delete(b);
  char out[640], why[96] = "";
  int64_t sent = pk_port_now_us();
  int code = body ? post("/api/device/status", body, (wait ? WAIT_S + 15 : 15) * 1000, out, sizeof out, why, sizeof why)
                  : -1;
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
  pk_port_cloud_lock();
  if (found[0] && !strcmp(found, found_id)) found_id[0] = 0;  // reported
  cloud.why[0] = 0;
  if (cJSON_IsTrue(cJSON_GetObjectItem(j, "paired"))) {
    cloud.state = PK_CLOUD_PAIRED, cloud.code[0] = 0;
    snprintf(cloud.owner, sizeof cloud.owner, "%s", str(j, "owner"));
    snprintf(cloud.name, sizeof cloud.name, "%s", str(j, "name"));
    cJSON *find = cJSON_GetObjectItem(j, "find");
    snprintf(cloud.find_id, sizeof cloud.find_id, "%s", str(find, "id"));
    snprintf(cloud.find_by, sizeof cloud.find_by, "%s", str(find, "by"));
  } else {
    cloud.state = PK_CLOUD_UNPAIRED, cloud.owner[0] = cloud.name[0] = cloud.find_id[0] = 0;
    const char *c = str(j, "code");
    cJSON *left = cJSON_GetObjectItem(j, "codeExpiresIn");
    if (strlen(c) == 6 && cJSON_IsNumber(left)) {
      memcpy(cloud.code, c, 7);
      code_until_us = pk_port_now_us() + (int64_t)left->valueint * 1000000;
    }
    if (!want) cloud.code[0] = 0;
  }
  bool now_paired = cloud.state == PK_CLOUD_PAIRED, now_ringing = cloud.find_id[0] != 0;
  pk_port_cloud_unlock();
  cJSON_Delete(j);
  // The next request waits at the service. A service that answered at once without waiting (an older one) gets a
  // pause instead, so the gadget never asks in a tight loop.
  if (now_ringing) return RINGING_EVERY_MS;
  if (now_paired) return wait && pk_port_now_us() - sent < 1000000 ? 5000 : 0;
  return want ? PAIRING_EVERY_MS : next;
}

uint32_t pk_cloud_step(void) {
  if (!pk_port_online()) {
    set(PK_CLOUD_OFFLINE, NULL);
    return 2000;
  }
  pk_port_cloud_lock();
  if (cloud.state == PK_CLOUD_OFFLINE) cloud.state = PK_CLOUD_CONNECTING;
  pk_port_cloud_unlock();
  char why[96] = "";
  if (!token[0] && !do_register(why, sizeof why)) {
    set(PK_CLOUD_FAILED, why);
    return RETRY_MS;
  }
  return send_status();
}

void pk_cloud_status(pk_cloud_t *out) {
  pk_port_cloud_lock();
  *out = cloud;
  // Without a network the screen says so at once, even while a request still waits at the service.
  if (!pk_port_online()) out->state = PK_CLOUD_OFFLINE, out->code[0] = out->find_id[0] = out->why[0] = 0;
  int64_t left = code_until_us - pk_port_now_us();
  out->code_left_min = left > 0 ? (int)((left + 59999999) / 60000000) : 0;
  pk_port_cloud_unlock();
}

void pk_cloud_pairing(bool on) {
  pairing = on;
  pk_port_cloud_wake();
}

void pk_cloud_found(const char *find_id, const char *how) {
  pk_port_cloud_lock();
  snprintf(found_id, sizeof found_id, "%s", find_id);
  snprintf(found_how, sizeof found_how, "%s", how);
  if (!strcmp(cloud.find_id, find_id)) cloud.find_id[0] = 0;
  pk_port_cloud_unlock();
  pk_port_cloud_wake();
}

void pk_cloud_init(const char *default_url, const char *version, const char *board, void (*fill)(pk_ui_status_t *st)) {
  version_ = version, board_ = board, fill_ = fill;
  if (!pk_port_kv_get("server", base, sizeof base) || !base[0]) snprintf(base, sizeof base, "%s", default_url);
  if (!pk_port_kv_get("dev_token", token, sizeof token)) token[0] = 0;
  snprintf(cloud.host, sizeof cloud.host, "%.47s", host_of(base));
  cloud.state = PK_CLOUD_OFFLINE;
}
