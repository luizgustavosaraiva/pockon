// What the core needs from the board it runs on (or from the simulator) beyond the screen: storage, the network, a
// clock. Each port implements these; the core never includes ESP-IDF or OS headers for them.
#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

// HTTP POST of a JSON body, with "Authorization: Bearer <bearer>" when bearer is not empty. Writes the answer's body
// into `out` (cut to out_len - 1) and returns the HTTP status, or -1 with `why` in words when no answer came.
int pk_port_http_post(const char *url, const char *bearer, const char *body, int timeout_ms, char *out, size_t out_len,
                      char *why, size_t why_len);

// Small settings that survive a restart (NVS on the board, files in the simulator). Empty value erases.
bool pk_port_kv_get(const char *key, char *out, size_t len);
void pk_port_kv_set(const char *key, const char *value);

int64_t pk_port_now_us(void);  // monotonic
bool pk_port_online(void);     // joined a network with an address
int pk_port_wifi_rssi(void);   // dBm, 0 when unknown

// One lock for the link's state, shared by the link's task and the screen's.
void pk_port_cloud_lock(void);
void pk_port_cloud_unlock(void);
// Wakes the link's task now (it waits pk_cloud_step()'s answer otherwise).
void pk_port_cloud_wake(void);
