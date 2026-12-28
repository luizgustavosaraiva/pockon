// What the core needs from the board it runs on (or from the simulator) beyond the screen: storage, the network, a
// clock. Each port implements these; the core never includes ESP-IDF or OS headers for them.
#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "pockon/text.h"

// While a post waits for its answer the port asks this now and then (every PK_CUT_EVERY_MS or so): when true, it leaves the
// request, closes that connection and returns PK_HTTP_CUT.
bool pk_cloud_cut(void);
#define PK_HTTP_CUT (-2)
#define PK_CUT_EVERY_MS 500
// HTTP POST of a JSON body, with "Authorization: Bearer <bearer>" when bearer is not empty. Writes the answer's body
// into `out` (cut to out_len - 1) and returns the HTTP status, or -1 with `why` when no answer came.
int pk_port_http_post(const char *url, const char *bearer, const char *body, int timeout_ms, char *out, size_t out_len,
                      pk_note_t *why);

// Small settings that survive a restart (NVS on the board, files in the simulator). Empty value erases.
bool pk_port_kv_get(const char *key, char *out, size_t len);
void pk_port_kv_set(const char *key, const char *value);

// Memory for big buffers that are not on a hot path (the service's answers, the notices held): the external RAM
// on boards that have it, so the internal RAM stays free. Zeroed; NULL when there is none.
void *pk_port_big(size_t size);
void pk_port_big_free(void *ptr);

int64_t pk_port_now_us(void);  // monotonic
bool pk_port_online(void);     // joined a network with an address
// Something on the internet answers, whoever it is: asked when the service does not, to say which of the two is out. It may
// take some seconds.
bool pk_port_internet(void);
int pk_port_wifi_rssi(void);   // dBm, 0 when unknown

// One lock for the link's state, shared by the link's task and the screen's.
void pk_port_cloud_lock(void);
void pk_port_cloud_unlock(void);
// Wakes the link's task now (it waits pk_cloud_step()'s answer otherwise).
void pk_port_cloud_wake(void);

// ---- updates (docs/updates.md)

// GET `url` (with `bearer`, unless NULL: only for the service, never where a redirect may take it), following redirects, giving the body of the final answer to `chunk` piece by piece (it returns false
// to stop). `length` gets the body's size when the answer says it, else -1. Returns the final HTTP status, or -1 with
// `why` when no answer came.
typedef bool (*pk_port_chunk_fn)(const uint8_t *data, size_t len, void *arg);
int pk_port_http_get(const char *url, const char *bearer, int timeout_ms, pk_port_chunk_fn chunk, void *arg, int64_t *length,
                     pk_note_t *why);

// Writing a firmware into the slot not running: begin, write in order, end (the port checks the image and makes it
// the one that starts next) or abort. `version` is what the image says it is.
bool pk_port_ota_begin(size_t size, const char *version, pk_note_t *why);
bool pk_port_ota_write(const uint8_t *data, size_t len, pk_note_t *why);
bool pk_port_ota_end(pk_note_t *why);
void pk_port_ota_abort(void);
void pk_port_restart(void);
void pk_port_sleep_ms(uint32_t ms);  // in the link's task

// After an update the new firmware is on trial: it goes back to the one before if it restarts before confirming.
bool pk_port_ota_pending(void);
void pk_port_ota_confirm(void);
// The version that was tried and went back, when the last update did not start well (false when none).
bool pk_port_ota_rolled_back(char *version, size_t len);

// ---- talking (docs/voice.md)

// Makes the two tasks that run pk_talk_audio() and pk_talk_net(), the first time; later it only wakes both.
void pk_port_talk_wake(void);
// In one of them: waits for pk_port_talk_wake(), or `ms`.
void pk_port_talk_wait(uint32_t ms);
void pk_port_talk_lock(void);
void pk_port_talk_unlock(void);

// The microphone and the speaker, 16-bit mono at PK_TALK_RATE. mic_read waits for the samples and voice_write for room,
// so both keep the time. voice_close lets what was written finish, or not (`now`).
bool pk_port_mic_open(void);
bool pk_port_mic_read(int16_t *pcm, int samples);
void pk_port_mic_close(void);
bool pk_port_voice_open(void);
void pk_port_voice_write(const int16_t *pcm, int samples);
void pk_port_voice_close(bool now);

// One POST whose body goes in pieces while it is made, and whose answer comes in pieces: one at a time.
// open: false when the server can't be reached. finish: the body is over; the HTTP status, or -1. read: the bytes that
// came, 0 at the end, -1 when the connection broke, PK_STREAM_WAIT when nothing came for a while.
#define PK_STREAM_WAIT (-2)
bool pk_port_stream_open(const char *url, const char *bearer);
bool pk_port_stream_send(const uint8_t *data, size_t len);
int pk_port_stream_finish(void);
int pk_port_stream_read(uint8_t *out, size_t len);
void pk_port_stream_close(void);

// ---- plugins (docs/plugins.md)

// The part of the flash that holds the packages (pockon/package.h), readable like memory; NULL when there is none.
const uint8_t *pk_port_plugin_area(size_t *size);
bool pk_port_plugin_erase(size_t offset, size_t len);  // whole 4 KB sectors

bool pk_port_plugin_write(size_t offset, const void *data, size_t len);  // where it was erased
// The part of the flash for recordings alone (pockon/rec.h), in the same way.
const uint8_t *pk_port_rec_area(size_t *size);
bool pk_port_rec_erase(size_t offset, size_t len);
bool pk_port_rec_write(size_t offset, const void *data, size_t len);
// ECDSA P-256: `rs` signs the SHA-256 `hash` for the public key `xy`.
bool pk_port_verify(const uint8_t hash[32], const uint8_t rs[64], const uint8_t xy[64]);

// The chip packages are made for here (PK_CHIP_*). load puts the code where it can run and gives its way in, or NULL
// with `why`; it runs inside pk_port_plugin_run.
uint16_t pk_port_plugin_chip(void);
void *pk_port_plugin_load(const uint8_t *elf, size_t size, int (**entry)(int, char **), pk_note_t *why);
void pk_port_plugin_unload(void *code);

// Runs fn(arg) apart, with a stack of its own, and waits for it. False when it did not return within `ms`: it is still
// running, and only a restart ends it. `id`: whose code it is, remembered if the gadget breaks meanwhile.
bool pk_port_plugin_run(void (*fn)(void *), void *arg, uint32_t ms, const char *id);
// Whose code was running when the gadget broke and restarted (false: nobody's).
bool pk_port_plugin_crashed(char *id, size_t len);

// What a plugin keeps: small and binary, by key, as pk_port_kv_get. The size read, 0 for none; len 0 erases.
size_t pk_port_blob_get(const char *key, void *out, size_t len);
void pk_port_blob_set(const char *key, const void *data, size_t len);

uint32_t pk_port_random(void);

// The motion sensor, as pk_motion_t (pockon/plugin.h) says: false when the board has none. It rests by itself when nobody
// reads it for a while.
bool pk_port_motion(int16_t xyz[3]);

// ---- memory (Settings > Memory)

typedef struct { size_t free, total; } pk_memory_t;
void pk_port_memory(pk_memory_t *internal, pk_memory_t *big);
