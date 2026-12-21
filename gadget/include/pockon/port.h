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

// Memory for big buffers that are not on a hot path (the service's answers, the notices held): the external RAM
// on boards that have it, so the internal RAM stays free. Zeroed; NULL when there is none.
void *pk_port_big(size_t size);

int64_t pk_port_now_us(void);  // monotonic
bool pk_port_online(void);     // joined a network with an address
int pk_port_wifi_rssi(void);   // dBm, 0 when unknown

// One lock for the link's state, shared by the link's task and the screen's.
void pk_port_cloud_lock(void);
void pk_port_cloud_unlock(void);
// Wakes the link's task now (it waits pk_cloud_step()'s answer otherwise).
void pk_port_cloud_wake(void);

// ---- updates (docs/updates.md)

// GET `url`, following redirects, giving the body of the final answer to `chunk` piece by piece (it returns false
// to stop). `length` gets the body's size when the answer says it, else -1. Returns the final HTTP status, or -1 with
// `why` in words when no answer came.
typedef bool (*pk_port_chunk_fn)(const uint8_t *data, size_t len, void *arg);
int pk_port_http_get(const char *url, int timeout_ms, pk_port_chunk_fn chunk, void *arg, int64_t *length, char *why,
                     size_t why_len);

// Writing a firmware into the slot not running: begin, write in order, end (the port checks the image and makes it
// the one that starts next) or abort. `version` is what the image says it is.
bool pk_port_ota_begin(size_t size, const char *version, char *why, size_t why_len);
bool pk_port_ota_write(const uint8_t *data, size_t len, char *why, size_t why_len);
bool pk_port_ota_end(char *why, size_t why_len);
void pk_port_ota_abort(void);
void pk_port_restart(void);
void pk_port_sleep_ms(uint32_t ms);  // in the link's task

// After an update the new firmware is on trial: it goes back to the one before if it restarts before confirming.
bool pk_port_ota_pending(void);
void pk_port_ota_confirm(void);
// The version that was tried and went back, when the last update did not start well (false when none).
bool pk_port_ota_rolled_back(char *version, size_t len);
