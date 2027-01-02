// The Pockon simulator's native side: the real core (gadget/src) built for the computer, with this file as its port.
// It plays the board's part (main.c on the bench) for host.ts, which drives it through Bun's FFI:
//
// - pockon/port.h: HTTP with libcurl to the real Pockon service, settings as files in the state folder, a thread for
//   the link to the service.
// - pk_ui_host_t: the clock, a battery and a Wi-Fi the page controls, sounds queued for the page, QR codes with
//   libqrencode, power off with the boot animation.
//
// Every pksim_* function is called from one thread (host.ts's); the link's thread only touches the core's link.
#include "cJSON.h"
#include <openssl/ecdsa.h>
#include <openssl/evp.h>
#include <openssl/x509.h>
#include <curl/curl.h>
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <qrencode.h>
#include <setjmp.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/random.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

#include "pockon/boot.h"
#include "pockon/cloud.h"
#include "pockon/gfx.h"
#include "pockon/package.h"
#include "pockon/plugins.h"
#include "pockon/port.h"
#include "pockon/plugins.h"
#include "pockon/script.h"
#include "pockon/rec.h"
#include "pockon/sound.h"
#include "pockon/talk.h"
#include "pockon/ui.h"
#include "pockon/wifi.h"

#ifndef PKSIM_VERSION
#define PKSIM_VERSION "0.1.0"
#endif

static char state_dir[512], board_title[96], model[48];
static char version[24] = PKSIM_VERSION;  // after an update, the version it installed (see "the bootloader" below)
static int W, H;
static uint16_t *frame;
static pk_fb_t fb;

// ---------------------------------------------------------------- time

static int64_t started_us, advanced_us;  // pksim_advance moves the clock forward for tests

static int64_t mono_us(void) {
  struct timespec t;
  clock_gettime(CLOCK_MONOTONIC, &t);
  return (int64_t)t.tv_sec * 1000000 + t.tv_nsec / 1000;
}

int64_t pk_port_now_us(void) { return mono_us() - started_us + __atomic_load_n(&advanced_us, __ATOMIC_RELAXED); }
static uint32_t now_ms(void) { return (uint32_t)(pk_port_now_us() / 1000); }

// ---------------------------------------------------------------- settings: one file a key

static void kv_path(char *out, size_t len, const char *key) { snprintf(out, len, "%s/kv/%s", state_dir, key); }

bool pk_port_kv_get(const char *key, char *out, size_t len) {
  char p[640];
  kv_path(p, sizeof p, key);
  FILE *f = fopen(p, "r");
  if (!f) return false;
  size_t n = fread(out, 1, len - 1, f);
  fclose(f);
  out[n] = 0;
  return true;
}

void pk_port_kv_set(const char *key, const char *value) {
  char p[640];
  kv_path(p, sizeof p, key);
  if (!value || !value[0]) {
    remove(p);
    return;
  }
  FILE *f = fopen(p, "w");
  if (!f) return;
  fputs(value, f);
  fclose(f);
}

size_t pk_port_blob_get(const char *key, void *out, size_t len) {
  char p[640];
  kv_path(p, sizeof p, key);
  FILE *f = fopen(p, "rb");
  size_t n = f ? fread(out, 1, len, f) : 0;
  if (f) fclose(f);
  return n;
}

void pk_port_blob_set(const char *key, const void *data, size_t len) {
  char p[640];
  kv_path(p, sizeof p, key);
  FILE *f = len ? fopen(p, "wb") : NULL;
  if (!len) remove(p);
  if (f) fwrite(data, 1, len, f), fclose(f);
}

static int setting(const char *key, int fallback) {
  char k[48], v[16];
  snprintf(k, sizeof k, "set.%s", key);
  return pk_port_kv_get(k, v, sizeof v) ? atoi(v) : fallback;
}

static void save_setting(const char *key, int value) {
  char k[48], v[16];
  snprintf(k, sizeof k, "set.%s", key);
  snprintf(v, sizeof v, "%d", value);
  pk_port_kv_set(k, v);
}

// ---------------------------------------------------------------- the network: a Wi-Fi switch on the page

#define SIM_SSID "Simulator Wi-Fi"
static volatile bool wifi_on = true, wifi_saved = true, radio_on = true;  // the page's switch, a network, the gadget's own
static volatile bool cut_off;  // the network has no internet

bool pk_port_online(void) { return wifi_on && wifi_saved && radio_on; }
bool pk_port_internet(void) { return !cut_off; }  // else the computer's: when the service is out here, it is the service
void *pk_port_big(size_t size) { return calloc(1, size); }
void pk_port_big_free(void *ptr) { free(ptr); }
int pk_port_wifi_rssi(void) { return pk_port_online() ? -48 : 0; }

typedef struct {
  char *out;
  size_t len, got;
} sink_t;

static size_t take(char *data, size_t size, size_t n, void *arg) {
  sink_t *s = arg;
  size_t all = size * n, room = s->len - 1 - s->got;
  size_t keep = all < room ? all : room;
  memcpy(s->out + s->got, data, keep);
  s->got += keep;
  s->out[s->got] = 0;
  return all;  // the rest is dropped, like the board's buffer
}

static int look_up(void *arg, curl_off_t a, curl_off_t b, curl_off_t c, curl_off_t d) {
  (void)arg, (void)a, (void)b, (void)c, (void)d;
  return pk_cloud_cut();
}

int pk_port_http_post(const char *url, const char *bearer, const char *body, int timeout_ms, char *out, size_t out_len,
                      pk_note_t *why) {
  static CURL *curl;  // one connection kept open between requests, as on the board
  if (!curl) curl = curl_easy_init();
  if (!curl) return pk_note_plain(why, TX_CLOUD_NO_MEMORY), -1;
  curl_easy_reset(curl);
  struct curl_slist *head = curl_slist_append(NULL, "Content-Type: application/json");
  char auth[96];
  if (bearer && bearer[0]) {
    snprintf(auth, sizeof auth, "Authorization: Bearer %s", bearer);
    head = curl_slist_append(head, auth);
    memset(auth, 0, sizeof auth);
  }
  sink_t sink = {out, out_len, 0};
  out[0] = 0;
  curl_easy_setopt(curl, CURLOPT_URL, url);
  curl_easy_setopt(curl, CURLOPT_HTTPHEADER, head);
  curl_easy_setopt(curl, CURLOPT_POSTFIELDS, body);
  curl_easy_setopt(curl, CURLOPT_TIMEOUT_MS, (long)timeout_ms);
  curl_easy_setopt(curl, CURLOPT_CONNECTTIMEOUT_MS, 10000L);
  curl_easy_setopt(curl, CURLOPT_WRITEFUNCTION, take);
  curl_easy_setopt(curl, CURLOPT_WRITEDATA, &sink);
  curl_easy_setopt(curl, CURLOPT_NOSIGNAL, 1L);
  curl_easy_setopt(curl, CURLOPT_NOPROGRESS, 0L);
  curl_easy_setopt(curl, CURLOPT_XFERINFOFUNCTION, look_up);
  CURLcode e = cut_off ? CURLE_COULDNT_CONNECT : curl_easy_perform(curl);
  curl_slist_free_all(head);
  if (e == CURLE_ABORTED_BY_CALLBACK) return PK_HTTP_CUT;
  if (e != CURLE_OK) {
    const char *h = strstr(url, "://") ? strstr(url, "://") + 3 : url;
    char host[41];
    snprintf(host, sizeof host, "%.*s", (int)strcspn(h, "/"), h);
    if (e == CURLE_COULDNT_CONNECT || e == CURLE_COULDNT_RESOLVE_HOST || e == CURLE_OPERATION_TIMEDOUT)
      pk_note(why, TX_CLOUD_SILENT, host);
    else
      pk_note(why, TX_CLOUD_BROKEN, host, curl_easy_strerror(e));
    return -1;
  }
  long status = 0;
  curl_easy_getinfo(curl, CURLINFO_RESPONSE_CODE, &status);
  return (int)status;
}

// ---------------------------------------------------------------- updates

typedef struct {
  pk_port_chunk_fn chunk;
  void *arg;
  bool stopped;
} get_t;

static size_t give(char *data, size_t size, size_t n, void *arg) {
  get_t *g = arg;
  if (g->stopped || !g->chunk((const uint8_t *)data, size * n, g->arg)) {
    g->stopped = true;
    return 0;  // stops the transfer
  }
  return size * n;
}

int pk_port_http_get(const char *url, const char *bearer, int timeout_ms, pk_port_chunk_fn chunk, void *arg, int64_t *length,
                     pk_note_t *why) {
  CURL *c = curl_easy_init();
  if (!c) return pk_note_plain(why, TX_UPDATE_NO_MEMORY), -1;
  get_t g = {chunk, arg, false};
  curl_easy_setopt(c, CURLOPT_URL, url);
  struct curl_slist *head = NULL;
  if (bearer) {
    char auth[80];
    snprintf(auth, sizeof auth, "Authorization: Bearer %s", bearer);
    head = curl_slist_append(NULL, auth);
    curl_easy_setopt(c, CURLOPT_HTTPHEADER, head);
  }
  curl_easy_setopt(c, CURLOPT_FOLLOWLOCATION, bearer ? 0L : 1L);
  curl_easy_setopt(c, CURLOPT_MAXREDIRS, 5L);
  curl_easy_setopt(c, CURLOPT_FAILONERROR, 0L);
  curl_easy_setopt(c, CURLOPT_TIMEOUT_MS, (long)timeout_ms * 10);
  curl_easy_setopt(c, CURLOPT_NOSIGNAL, 1L);
  curl_easy_setopt(c, CURLOPT_WRITEFUNCTION, give);
  curl_easy_setopt(c, CURLOPT_WRITEDATA, &g);
  CURLcode e = curl_easy_perform(c);
  long status = 0;
  curl_off_t len = -1;
  curl_easy_getinfo(c, CURLINFO_RESPONSE_CODE, &status);
  curl_easy_getinfo(c, CURLINFO_CONTENT_LENGTH_DOWNLOAD_T, &len);
  curl_easy_cleanup(c);
  curl_slist_free_all(head);
  if (length) *length = len;
  if (g.stopped) return (int)status;
  if (e != CURLE_OK) {
    pk_note(why, TX_UPDATE_BROKEN, curl_easy_strerror(e));
    return -1;
  }
  return (int)status;
}

// The other slot is a file; the "bootloader" is pksim_start below. The image's first bytes stand for what a real
// image would do when it starts: "PKSIM-BROKEN" never gets to confirm, like a firmware that crashes at start.
static FILE *slot;
static char slot_version[24];
static size_t slot_size, slot_got;
static bool restart_asked;

static void slot_path(char *out, size_t len) { snprintf(out, len, "%s/ota.bin", state_dir); }

bool pk_port_ota_begin(size_t size, const char *v, pk_note_t *why) {
  char p[640];
  slot_path(p, sizeof p);
  slot = fopen(p, "wb");
  if (!slot) return pk_note(why, TX_UPDATE_PREPARE, strerror(errno)), false;
  snprintf(slot_version, sizeof slot_version, "%s", v);
  slot_size = size, slot_got = 0;
  return true;
}

bool pk_port_ota_write(const uint8_t *data, size_t len, pk_note_t *why) {
  if (fwrite(data, 1, len, slot) != len) return pk_note(why, TX_UPDATE_WRITE, strerror(errno)), false;
  slot_got += len;
  return true;
}

bool pk_port_ota_end(pk_note_t *why) {
  fclose(slot), slot = NULL;
  if (slot_got != slot_size) return pk_note_plain(why, TX_SIM_INCOMPLETE), false;
  pk_port_kv_set("sim.next", slot_version);  // starts next, on trial
  return true;
}

void pk_port_ota_abort(void) {
  if (slot) fclose(slot), slot = NULL;
}

void pk_port_restart(void) { pk_rec_save(), restart_asked = true; }  // host.ts starts the process again

void pk_port_sleep_ms(uint32_t ms) {
  struct timespec t = {ms / 1000, (long)(ms % 1000) * 1000000};
  nanosleep(&t, NULL);
}

static bool pending;
bool pk_port_ota_pending(void) { return pending; }

void pk_port_ota_confirm(void) {
  pending = false;
  pk_port_kv_set("sim.trial", "");
}

bool pk_port_ota_rolled_back(char *v, size_t len) { return pk_port_kv_get("sim.failed", v, len) && v[0]; }

// What the bootloader does at start: a new image starts on trial; an image on trial that restarted without being
// kept, or that cannot start, is dropped for the one before.
static void boot(void) {
  char v[24], trial[24];
  if (pk_port_kv_get("sim.version", v, sizeof v) && v[0]) snprintf(version, sizeof version, "%s", v);
  if (pk_port_kv_get("sim.trial", trial, sizeof trial) && trial[0]) {  // restarted on trial: go back
    pk_port_kv_set("sim.failed", version);
    pk_port_kv_set("sim.version", trial);
    pk_port_kv_set("sim.trial", "");
    snprintf(version, sizeof version, "%s", trial);
  }
  char next[24];
  if (pk_port_kv_get("sim.next", next, sizeof next) && next[0]) {
    pk_port_kv_set("sim.next", "");
    char p[640], head[16] = "";
    slot_path(p, sizeof p);
    FILE *f = fopen(p, "rb");
    if (f) head[fread(head, 1, sizeof head - 1, f)] = 0, fclose(f);
    if (!strncmp(head, "PKSIM-BROKEN", 12)) {  // crashes before it can confirm: back to the one before
      pk_port_kv_set("sim.failed", next);
      return;
    }
    pk_port_kv_set("sim.trial", version);  // the one to go back to
    pk_port_kv_set("sim.version", next);
    pk_port_kv_set("sim.failed", "");
    snprintf(version, sizeof version, "%s", next);
    pending = true;
  }
}

// ---------------------------------------------------------------- plugins

// The plugin area is a file of the state folder, as big as the board's (tools/plugin.py install -s); the code is a
// shared library, loaded by the system. A plugin runs in a thread, so one that hangs can be left behind, and a crash
// inside it is caught: both restart the gadget, as on the board.
#define PLUGIN_AREA 0x6E0000
static int area_fd = -1;

const uint8_t *pk_port_plugin_area(size_t *size) {
  char p[640];
  snprintf(p, sizeof p, "%s/plugins.bin", state_dir);
  area_fd = open(p, O_RDWR | O_CREAT, 0600);
  if (area_fd < 0 || ftruncate(area_fd, PLUGIN_AREA)) return NULL;
  void *m = mmap(NULL, PLUGIN_AREA, PROT_READ, MAP_SHARED, area_fd, 0);
  *size = PLUGIN_AREA;
  return m == MAP_FAILED ? NULL : m;
}

bool pk_port_plugin_erase(size_t offset, size_t len) {
  uint8_t blank[4096];
  memset(blank, 0xFF, sizeof blank);
  for (; len; offset += sizeof blank, len -= sizeof blank)
    if (pwrite(area_fd, blank, sizeof blank, (off_t)offset) != sizeof blank) return false;
  return true;
}

bool pk_port_plugin_write(size_t offset, const void *data, size_t len) {
  return pwrite(area_fd, data, len, (off_t)offset) == (ssize_t)len;
}

// The recorder's own part, 1 MB on the boards.
#define REC_AREA 0x100000
static int rec_fd = -1;
const uint8_t *pk_port_rec_area(size_t *size) {
  char p[640];
  snprintf(p, sizeof p, "%s/recordings.bin", state_dir);
  struct stat st;
  bool fresh = stat(p, &st) != 0;
  rec_fd = open(p, O_RDWR | O_CREAT, 0600);
  if (rec_fd < 0 || ftruncate(rec_fd, REC_AREA)) return NULL;
  if (fresh) pk_port_rec_erase(0, REC_AREA);
  void *m = mmap(NULL, REC_AREA, PROT_READ, MAP_SHARED, rec_fd, 0);
  *size = REC_AREA;
  return m == MAP_FAILED ? NULL : m;
}
bool pk_port_rec_erase(size_t offset, size_t len) {
  uint8_t blank[4096];
  memset(blank, 0xFF, sizeof blank);
  for (; len; offset += sizeof blank, len -= sizeof blank)
    if (pwrite(rec_fd, blank, sizeof blank, (off_t)offset) != sizeof blank) return false;
  return true;
}
bool pk_port_rec_write(size_t offset, const void *data, size_t len) { return pwrite(rec_fd, data, len, (off_t)offset) == (ssize_t)len; }

bool pk_port_verify(const uint8_t hash[32], const uint8_t rs[64], const uint8_t xy[64]) {
  // The point as a DER public key: a fixed start for P-256, then 4, X and Y.
  uint8_t der[91] = {0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01, 0x06, 0x08, 0x2a, 0x86,
                     0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00, 0x04};
  memcpy(der + 27, xy, 64);
  const uint8_t *p = der;
  EVP_PKEY *key = d2i_PUBKEY(NULL, &p, sizeof der);
  EVP_PKEY_CTX *ctx = key ? EVP_PKEY_CTX_new(key, NULL) : NULL;
  ECDSA_SIG *sig = ECDSA_SIG_new();
  ECDSA_SIG_set0(sig, BN_bin2bn(rs, 32, NULL), BN_bin2bn(rs + 32, 32, NULL));
  uint8_t *bytes = NULL;
  int n = i2d_ECDSA_SIG(sig, &bytes);
  bool ok = ctx && n > 0 && EVP_PKEY_verify_init(ctx) == 1 && EVP_PKEY_verify(ctx, bytes, (size_t)n, hash, 32) == 1;
  OPENSSL_free(bytes), ECDSA_SIG_free(sig), EVP_PKEY_CTX_free(ctx), EVP_PKEY_free(key);
  return ok;
}

// Held up and a little to the side, always the same: what a test sees does not change by itself.
bool pk_port_motion(int16_t xyz[3]) {
  xyz[0] = 120, xyz[1] = -70, xyz[2] = 990;
  return true;
}

void pk_port_memory(pk_memory_t *internal, pk_memory_t *big) {
  *internal = (pk_memory_t){88 << 10, 342 << 10}, *big = (pk_memory_t){6300 << 10, 8 << 20};
}

uint16_t pk_port_plugin_chip(void) { return PK_CHIP_HOST; }
uint32_t pk_port_random(void) {
  uint32_t v = 0;
  return getrandom(&v, sizeof v, 0) == sizeof v ? v : (uint32_t)mono_us();
}

void *pk_port_plugin_load(const uint8_t *elf, size_t size, int (**entry)(int, char **), pk_note_t *why) {
  char p[640];
  snprintf(p, sizeof p, "%s/code-XXXXXX", state_dir);
  int fd = mkstemp(p);
  bool ok = fd >= 0 && write(fd, elf, size) == (ssize_t)size;
  if (fd >= 0) close(fd);
  void *lib = ok ? dlopen(p, RTLD_NOW | RTLD_LOCAL) : NULL;
  if (fd >= 0) remove(p);
  if (lib) *(void **)entry = dlsym(lib, "pockon_plugin");
  if (lib && *entry) return lib;
  if (lib) dlclose(lib);
  pk_note_plain(why, TX_PLUGIN_DAMAGED);
  return NULL;
}
void pk_port_plugin_unload(void *code) { dlclose(code); }

static struct { void (*fn)(void *); void *arg; sigjmp_buf out; volatile bool on, broke; pthread_t thread; } plugin_job;

static void plugin_signal(int sig) {
  if (plugin_job.on && pthread_equal(pthread_self(), plugin_job.thread)) siglongjmp(plugin_job.out, sig);
  signal(sig, SIG_DFL), raise(sig);  // not a plugin's: the simulator's own
}

static void *plugin_run(void *arg) {
  pthread_setcanceltype(PTHREAD_CANCEL_ASYNCHRONOUS, NULL);
  plugin_job.thread = pthread_self();
  if (sigsetjmp(plugin_job.out, 1)) plugin_job.broke = true;
  else plugin_job.on = true, plugin_job.fn(plugin_job.arg);
  plugin_job.on = false;
  return arg;
}

bool pk_port_plugin_run(void (*fn)(void *), void *arg, uint32_t ms, const char *id) {
  struct sigaction mine = {.sa_handler = plugin_signal}, segv, bus;
  sigaction(SIGSEGV, &mine, &segv), sigaction(SIGBUS, &mine, &bus);
  plugin_job.fn = fn, plugin_job.arg = arg, plugin_job.broke = false;
  pthread_t t;
  bool ok = !pthread_create(&t, NULL, plugin_run, NULL);
  if (ok) {
    struct timespec until;
    clock_gettime(CLOCK_REALTIME, &until);
    until.tv_sec += ms / 1000, until.tv_nsec += ms % 1000 * 1000000L;
    if (until.tv_nsec >= 1000000000L) until.tv_sec++, until.tv_nsec -= 1000000000L;
    ok = !pthread_timedjoin_np(t, NULL, &until);
    if (!ok) pthread_cancel(t), pthread_join(t, NULL), plugin_job.on = false;
  }
  sigaction(SIGSEGV, &segv, NULL), sigaction(SIGBUS, &bus, NULL);
  if (plugin_job.broke) pk_port_kv_set("sim.broke", id), ok = false;
  return ok;
}

bool pk_port_plugin_crashed(char *id, size_t len) {
  bool broke = pk_port_kv_get("sim.broke", id, len) && id[0];
  pk_port_kv_set("sim.broke", NULL);
  return broke;
}

// ---------------------------------------------------------------- the link's thread

static pthread_mutex_t cloud_mu = PTHREAD_MUTEX_INITIALIZER, wake_mu = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t wake_cv = PTHREAD_COND_INITIALIZER;
static bool woken;

void pk_port_cloud_lock(void) { pthread_mutex_lock(&cloud_mu); }
void pk_port_cloud_unlock(void) { pthread_mutex_unlock(&cloud_mu); }

void pk_port_cloud_wake(void) {
  pthread_mutex_lock(&wake_mu);
  woken = true;
  pthread_cond_signal(&wake_cv);
  pthread_mutex_unlock(&wake_mu);
}

static void *cloud_thread(void *arg) {
  (void)arg;
  for (;;) {
    uint32_t wait = pk_cloud_step();
    if (!wait) continue;
    struct timespec until;
    clock_gettime(CLOCK_REALTIME, &until);
    until.tv_sec += wait / 1000, until.tv_nsec += (long)(wait % 1000) * 1000000;
    if (until.tv_nsec >= 1000000000) until.tv_sec++, until.tv_nsec -= 1000000000;
    pthread_mutex_lock(&wake_mu);
    while (!woken && pthread_cond_timedwait(&wake_cv, &wake_mu, &until) != ETIMEDOUT) {
    }
    woken = false;
    pthread_mutex_unlock(&wake_mu);
  }
  return NULL;
}

// ---------------------------------------------------------------- talking: two threads, the page's microphone and speaker

static pthread_mutex_t talk_mu = PTHREAD_MUTEX_INITIALIZER, sleep_mu = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t sleep_cv = PTHREAD_COND_INITIALIZER;
static unsigned wakes;  // counted, so each thread sees every one
static _Thread_local unsigned woke;

void pk_port_talk_lock(void) { pthread_mutex_lock(&talk_mu); }
void pk_port_talk_unlock(void) { pthread_mutex_unlock(&talk_mu); }

void pk_port_talk_wait(uint32_t ms) {
  struct timespec until;
  clock_gettime(CLOCK_REALTIME, &until);
  until.tv_sec += ms / 1000, until.tv_nsec += (long)(ms % 1000) * 1000000;
  if (until.tv_nsec >= 1000000000) until.tv_sec++, until.tv_nsec -= 1000000000;
  pthread_mutex_lock(&sleep_mu);
  while (woke == wakes && pthread_cond_timedwait(&sleep_cv, &sleep_mu, &until) != ETIMEDOUT) {
  }
  woke = wakes;
  pthread_mutex_unlock(&sleep_mu);
}

static void *talk_thread(void *run) {
  ((void (*)(void))run)();
  return NULL;
}

void pk_port_talk_wake(void) {
  static bool made;
  pthread_t th;
  if (!made) {
    made = true;
    if (!pthread_create(&th, NULL, talk_thread, (void *)pk_talk_audio)) pthread_detach(th);
    if (!pthread_create(&th, NULL, talk_thread, (void *)pk_talk_net)) pthread_detach(th);
  }
  pthread_mutex_lock(&sleep_mu);
  wakes++;
  pthread_cond_broadcast(&sleep_cv);
  pthread_mutex_unlock(&sleep_mu);
}

// Samples between the page and the core, both ways: a ring each, under one lock.
#define PIPE (PK_TALK_RATE * 4)
typedef struct { int16_t s[PIPE]; int at, n; } pipe_t;
static pipe_t heard, spoken;
static pthread_mutex_t pipe_mu = PTHREAD_MUTEX_INITIALIZER;
static bool mic_on;
static int64_t mic_next, voice_next;  // when the next samples are due, so both keep a sound card's time

static int pipe_put(pipe_t *p, const int16_t *s, int n) {
  pthread_mutex_lock(&pipe_mu);
  int i = 0;
  for (; i < n && p->n < PIPE; i++) p->s[(p->at + p->n++) % PIPE] = s[i];
  pthread_mutex_unlock(&pipe_mu);
  return i;
}

static int pipe_take(pipe_t *p, int16_t *out, int n) {
  pthread_mutex_lock(&pipe_mu);
  int i = 0;
  for (; i < n && p->n; i++, p->n--) out[i] = p->s[p->at], p->at = (p->at + 1) % PIPE;
  pthread_mutex_unlock(&pipe_mu);
  return i;
}

static void pace(int64_t *next, int samples, int ahead_ms) {
  int64_t now = mono_us();
  if (*next < now - 200000) *next = now;
  *next += (int64_t)samples * 1000000 / PK_TALK_RATE;
  int64_t early = *next - now - (int64_t)ahead_ms * 1000;
  if (early > 0) pk_port_sleep_ms((uint32_t)(early / 1000));
}

bool pk_port_mic_open(void) {
  pthread_mutex_lock(&pipe_mu);
  heard.n = 0, mic_on = true;
  pthread_mutex_unlock(&pipe_mu);
  mic_next = mono_us();
  return true;
}

bool pk_port_mic_read(int16_t *pcm, int samples) {
  pace(&mic_next, samples, 0);
  int n = pipe_take(&heard, pcm, samples);
  memset(pcm + n, 0, (size_t)(samples - n) * sizeof *pcm);  // the page sent nothing: silence
  return true;
}

void pk_port_mic_close(void) { mic_on = false; }
bool pk_port_voice_open(void) {
  voice_next = mono_us();
  return true;
}
void pk_port_voice_write(const int16_t *pcm, int samples) {
  pipe_put(&spoken, pcm, samples);
  pace(&voice_next, samples, 100);
}
void pk_port_voice_close(bool now) {
  if (now) spoken.n = 0;
}

int pksim_mic_on(void) { return mic_on; }
void pksim_mic(const int16_t *pcm, int samples) {
  if (mic_on) pipe_put(&heard, pcm, samples);
}
int pksim_voice(int16_t *out, int max) { return pipe_take(&spoken, out, max); }

// The talk's request, with libcurl's multi interface: the body waits (paused) for what is said.
static struct {
  CURLM *multi;
  CURL *easy;
  struct curl_slist *head;
  uint8_t up[8192], down[65536];
  size_t up_n, down_n;
  bool last, paused, done;
  CURLcode how;
} net;

static size_t stream_up(char *out, size_t size, size_t n, void *arg) {
  (void)arg;
  size_t k = size * n < net.up_n ? size * n : net.up_n;
  if (!k) return net.last ? 0 : (net.paused = true, CURL_READFUNC_PAUSE);
  memcpy(out, net.up, k), memmove(net.up, net.up + k, net.up_n -= k);
  return k;
}

static size_t stream_down(char *data, size_t size, size_t n, void *arg) {
  (void)arg;
  if (net.down_n + size * n > sizeof net.down) return 0;
  memcpy(net.down + net.down_n, data, size * n), net.down_n += size * n;
  return size * n;
}

static void stream_turn(int ms) {
  int running, left;
  if (net.paused && (net.up_n || net.last)) net.paused = false, curl_easy_pause(net.easy, CURLPAUSE_CONT);
  curl_multi_perform(net.multi, &running);
  if (ms && running) curl_multi_poll(net.multi, NULL, 0, ms, NULL), curl_multi_perform(net.multi, &running);
  for (CURLMsg *m; (m = curl_multi_info_read(net.multi, &left));)
    if (m->msg == CURLMSG_DONE) net.done = true, net.how = m->data.result;
}

bool pk_port_stream_open(const char *url, const char *bearer) {
  memset(&net, 0, sizeof net);
  net.multi = curl_multi_init(), net.easy = curl_easy_init();
  char auth[96];
  snprintf(auth, sizeof auth, "Authorization: Bearer %s", bearer);
  net.head = curl_slist_append(curl_slist_append(NULL, "Content-Type: application/octet-stream"), auth);
  net.head = curl_slist_append(curl_slist_append(net.head, "Transfer-Encoding: chunked"), "Expect:");
  memset(auth, 0, sizeof auth);
  curl_easy_setopt(net.easy, CURLOPT_URL, url);
  curl_easy_setopt(net.easy, CURLOPT_POST, 1L);
  curl_easy_setopt(net.easy, CURLOPT_HTTPHEADER, net.head);
  curl_easy_setopt(net.easy, CURLOPT_READFUNCTION, stream_up);
  curl_easy_setopt(net.easy, CURLOPT_WRITEFUNCTION, stream_down);
  curl_easy_setopt(net.easy, CURLOPT_CONNECTTIMEOUT_MS, 10000L);
  curl_easy_setopt(net.easy, CURLOPT_NOSIGNAL, 1L);
  curl_multi_add_handle(net.multi, net.easy);
  stream_turn(0);
  return !net.done;
}

bool pk_port_stream_send(const uint8_t *data, size_t len) {
  while (len && !net.done) {
    size_t k = len < sizeof net.up - net.up_n ? len : sizeof net.up - net.up_n;
    memcpy(net.up + net.up_n, data, k), net.up_n += k, data += k, len -= k;
    stream_turn(len ? 10 : 0);
  }
  return !net.done;
}

int pk_port_stream_finish(void) {
  net.last = true;
  long status = 0;
  for (int64_t end = mono_us() + 30000000; !status && mono_us() < end; curl_easy_getinfo(net.easy, CURLINFO_RESPONSE_CODE, &status)) {
    stream_turn(50);
    if (net.done && net.how != CURLE_OK) return -1;
  }
  return status ? (int)status : -1;
}

int pk_port_stream_read(uint8_t *out, size_t len) {
  if (!net.down_n && !net.done) stream_turn(200);
  if (!net.down_n) return net.done ? net.how == CURLE_OK ? 0 : -1 : PK_STREAM_WAIT;
  size_t k = net.down_n < len ? net.down_n : len;
  memcpy(out, net.down, k), memmove(net.down, net.down + k, net.down_n -= k);
  return (int)k;
}

void pk_port_stream_close(void) {
  if (!net.multi) return;
  curl_multi_remove_handle(net.multi, net.easy);
  curl_easy_cleanup(net.easy), curl_multi_cleanup(net.multi), curl_slist_free_all(net.head);
  net.multi = NULL;
}

// ---------------------------------------------------------------- the core's host

static struct { char ssid[33]; bool typed, on; uint32_t t0; } join;  // a network typed on the gadget
static void join_status(pk_setup_t *su);
static int battery = 76, volume_pct, brightness_pct;
static bool charging;

static void ui_status(pk_ui_status_t *st) {
  time_t t = time(NULL);
  struct tm lt;
  localtime_r(&t, &lt);
  *st = (pk_ui_status_t){.time_ok = true, .hour = lt.tm_hour, .min = lt.tm_min, .sec = lt.tm_sec, .wday = lt.tm_wday,
                         .mday = lt.tm_mday, .mon = lt.tm_mon, .battery = battery, .charging = charging, .usb = charging,
                         .version = version, .board = board_title};
  if (wifi_saved) {
    st->saved = 1;
    snprintf(st->saved_ssid[0], sizeof st->saved_ssid[0], "%s", SIM_SSID);
  }
  if (pk_port_online()) {
    st->wifi = PK_WIFI_CONNECTED;
    snprintf(st->ssid, sizeof st->ssid, "%s", SIM_SSID);
    snprintf(st->ip, sizeof st->ip, "127.0.0.1");
  } else if (!radio_on) {
    st->wifi = PK_WIFI_OFF;
  } else if (wifi_saved) {
    st->wifi = PK_WIFI_FAILED;
    pk_note_plain(&st->wifi_why, TX_SIM_WIFI_OFF);
  }
  // The simulator has no radio for a network of its own: the screen says so instead of waiting for a phone.
  static const pk_setup_t no_ap = {.phase = PK_SETUP_DONE, .ok = false, .message = TX_SIM_NO_AP,
                                   .detail = {.id = TX_SIM_NO_AP_HELP}};
  st->setup = no_ap;
  if (join.on) join_status(&st->setup);
  pk_cloud_status(&st->cloud);
}

#define SOUNDS 16
static int sounds[SOUNDS], sounds_n;

static void ui_sound(pk_sound_t s) {
  if (sounds_n < SOUNDS) sounds[sounds_n++] = s;
}

// A plugin's: as a sound of its own number, from CLIPS on.
#define CLIPS 100
static pk_clip_t clips[SOUNDS];
static void ui_clip(const pk_clip_t *c) {
  static int next;
  if (sounds_n < SOUNDS) clips[next] = *c, sounds[sounds_n++] = CLIPS + next, next = (next + 1) % SOUNDS;
}

static void set_brightness(int pct) { brightness_pct = pct; }

// What the core allows now (docs/power.md): the page shows the backlight, black with the screen off, and reports the
// rest. The computer has no light sleep or radio saving to apply.
static pk_power_t power_now = {.screen = PK_SCREEN_ON, .backlight = 70};
static void ui_power(const pk_power_t *p) { power_now = *p; }
static void set_volume(int pct) { volume_pct = pct; }

static int ui_qr(const char *text, uint8_t *modules, int max_side) {
  QRcode *q = QRcode_encodeString(text, 0, QR_ECLEVEL_L, QR_MODE_8, 1);
  if (!q) return 0;
  int n = q->width <= max_side ? q->width : 0;
  for (int i = 0; i < n * n; i++) modules[i] = q->data[i] & 1;
  QRcode_free(q);
  return n;
}

// Power: the board plays the off animation and sleeps until PWR; here it waits for any button.
static enum { BOOTING, RUNNING, TURNING_OFF, OFF } power = BOOTING;
static uint32_t power_since;

static void power_off(void) {
  pk_rec_save();
  pk_plugins_stop();
  power = TURNING_OFF, power_since = now_ms();
  sounds_n = 0;
}

static void ui_wifi_power(bool on) { radio_on = on; }
static void ui_wifi_setup(bool on) { (void)on, join.on = false; }
static void ui_wifi_forget(const char *ssid) {
  if (!strcmp(ssid, SIM_SSID)) wifi_saved = false;
}

// Adding a network with the keyboard. The computer's own is the one it can join; the others answer as real ones do.
static void ui_wifi_look(void) {}
static int ui_wifi_heard(pk_heard_t out[PK_HEARD_MAX], bool *looking) {
  static const pk_heard_t AROUND[] = {{SIM_SSID, -48, 1, false}, {"Neighbor 2.4G", -72, 6, false}, {"Cafe", -80, 11, true}};
  memcpy(out, AROUND, sizeof AROUND), *looking = false;
  return sizeof AROUND / sizeof AROUND[0];
}
static void ui_wifi_join(const char *ssid, const char *pass, bool typed) {
  (void)pass;
  snprintf(join.ssid, sizeof join.ssid, "%s", ssid), join.typed = typed, join.on = true, join.t0 = now_ms();
}
static void join_status(pk_setup_t *su) {
  *su = (pk_setup_t){.phase = PK_SETUP_TRYING, .here = true};
  snprintf(su->ssid, sizeof su->ssid, "%s", join.ssid);
  if (now_ms() - join.t0 < 1200) return;
  bool own = !strcmp(join.ssid, SIM_SSID);
  pk_setup_result(su, own ? PK_JOIN_OK : join.typed ? PK_JOIN_ABSENT : PK_JOIN_PASSWORD, 0, join.typed);
  if (own) wifi_saved = wifi_on = true;
}

static void ui_wifi_connect(const char *ssid) { (void)ssid; }  // its one network is the computer's: always joined

static const pk_ui_host_t HOST = {
    .status = ui_status, .set_brightness = set_brightness, .set_volume = set_volume, .sound = ui_sound, .clip = ui_clip,
    .power_off = power_off, .save = save_setting, .load = setting, .power = ui_power, .wifi_power = ui_wifi_power, .wifi_setup = ui_wifi_setup, .wifi_forget = ui_wifi_forget, .wifi_connect = ui_wifi_connect, .wifi_look = ui_wifi_look, .wifi_heard = ui_wifi_heard, .wifi_join = ui_wifi_join,
    .dashboard = pk_cloud_server, .panel = pk_cloud_panel, .panel_use = pk_cloud_set_server, .panel_forget = pk_cloud_panel_forget, .cloud_pairing = pk_cloud_pairing, .cloud_found = pk_cloud_found, .qr = ui_qr,
    .message = pk_cloud_message, .message_done = pk_cloud_message_done, .question = pk_cloud_question, .answer = pk_cloud_answer,
    .update_start = pk_cloud_update_start, .cloud_attentive = pk_cloud_attentive,
    .retry = pk_cloud_retry, .talk_begin = pk_talk_begin, .talk_end = pk_talk_end, .talk_stop = pk_talk_stop, .talk_read = pk_talk_read,
    .work = pk_cloud_work, .work_stop = pk_cloud_work_stop, .order = pk_cloud_order, .order_done = pk_cloud_order_done,
    .talk = pk_talk_status, .talk_hear = pk_talk_hear, .talk_say = pk_talk_say,
    .rec_start = pk_rec_start, .rec_pause = pk_rec_pause, .rec_stop = pk_rec_stop, .rec = pk_rec_status,
    .minutes = pk_cloud_minutes, .minutes_done = pk_cloud_minutes_done, .talk_minutes = pk_talk_minutes,
    .plan = pk_cloud_plan, .list = pk_cloud_list, .memo = pk_cloud_memo, .said = pk_cloud_said, .day_do = pk_cloud_day_do, .talk_memo = pk_talk_memo, .talk_turn = pk_talk_turn};

// ---------------------------------------------------------------- the API for host.ts

static void fill_status(pk_ui_status_t *st) { ui_status(st); }

// Before pksim_start: a gadget out of the box, with no network saved.
void pksim_new(void) { wifi_saved = false; }

int pksim_start(const char *state, const char *server, const char *title, const char *id, int w, int h, int density,
                int round) {
  snprintf(state_dir, sizeof state_dir, "%s", state);
  snprintf(board_title, sizeof board_title, "%s", title);
  snprintf(model, sizeof model, "%s", id);
  char kv[600];
  snprintf(kv, sizeof kv, "%s/kv", state_dir);
  mkdir(state_dir, 0755), mkdir(kv, 0755);
  W = w, H = h;
  frame = calloc((size_t)w * h, sizeof *frame);
  if (!frame) return -1;
  pk_fb_init(&fb, frame, w, h);
  started_us = mono_us();
  boot();
  curl_global_init(CURL_GLOBAL_DEFAULT);
  brightness_pct = setting("bright", 70), volume_pct = setting("volume", 60);
  power_now.backlight = brightness_pct;
  // The fonts drawn for this density (design/c_export.py makes a set for each one among the boards).
  static pk_panel_t panel;
  panel = (pk_panel_t){.w = w, .h = h, .density = density, .round = round, .fonts = density == PK_REFERENCE_DENSITY ? &pk_fonts_100 : &pk_fonts_121};
  pk_set_language(setting("lang", PK_LANG_PT_BR));
  pk_cloud_init(server, version, board_title, model, fill_status);  // the core keeps the pointers: our copies
  pk_plugins_engine(&pk_script_plugin);
  pk_ui_init(&HOST, &panel, brightness_pct, volume_pct, setting("sounds", 1));
  pthread_t t;
  if (pthread_create(&t, NULL, cloud_thread, NULL)) return -1;
  pthread_detach(t);
  ui_sound(PK_SOUND_DONE);  // the boot sound, with the boot animation
  return 0;
}

// The picture now: copies it to `out` (w * h RGB565) and returns 1 when it changed since the last call.
int pksim_frame(uint16_t *out) {
  uint32_t now = now_ms();
  static bool drawn;
  static uint32_t last_boot = UINT32_MAX;
  pk_boot_layout_t l = pk_boot_layout(W, H);
  if (power == BOOTING || power == TURNING_OFF) {
    pk_boot_mode_t mode = power == BOOTING ? PK_BOOT_ON : PK_BOOT_OFF;
    uint32_t at = now - power_since;
    if (at >= pk_boot_end_ms(mode)) {
      power = power == BOOTING ? RUNNING : OFF, drawn = false;
      if (power == RUNNING) pk_ui_wake(now);  // on a board turning on is a restart: the time without use starts again
      if (power == OFF) {
        memset(frame, 0, (size_t)W * H * sizeof *frame);
        memcpy(out, frame, (size_t)W * H * sizeof *frame);
        return 1;
      }
    } else {
      if (at == last_boot) return 0;
      last_boot = at;
      pk_boot_render_rows(mode, frame, W, 0, H, &l, at, false);
      memcpy(out, frame, (size_t)W * H * sizeof *frame);
      return 1;
    }
  }
  if (power == OFF) return 0;
  if (pk_ui_tick(now) || !drawn) {
    pk_ui_draw(&fb, now);
    drawn = true;
    memcpy(out, frame, (size_t)W * H * sizeof *frame);
    return 1;
  }
  return 0;
}

static bool wake_if_off(void) {
  if (power != OFF) return false;
  power = BOOTING, power_since = now_ms();
  pk_plugins_resume();
  pk_rec_init();  // on a board turning on is a restart
  ui_sound(PK_SOUND_DONE);
  return true;
}

void pksim_touch(int down, int x, int y) {
  if (power == RUNNING) pk_ui_touch(down, x, y, now_ms());
}

void pksim_button(int home) {
  if (wake_if_off() || power != RUNNING) return;
  pk_ui_button(home ? PK_BTN_HOME : PK_BTN_BACK, now_ms());
}

void pksim_key(int boot, int down) {
  if ((down && wake_if_off()) || power != RUNNING) return;
  pk_ui_key(boot ? PK_KEY_BOOT : PK_KEY_PLUS, down, now_ms());
}

// The address typed on the Wi-Fi page; returns why it was refused, or "".
const char *pksim_server(const char *url) {
  pk_tx_t why = TX_NONE;
  return pk_cloud_set_server(url, &why) ? "" : pk_t(why);
}

void pksim_power_off(void) {
  if (power == RUNNING) power_off();
}

int pksim_open(const char *name) { return power == RUNNING && pk_ui_open(name, now_ms()); }

// 0: off. 1: on. 2: on, and it reaches nothing.
void pksim_wifi(int on) {
  wifi_on = on, cut_off = on == 2;
  if (on) wifi_saved = true;
  pk_port_cloud_wake();
}

void pksim_battery(int pct, int on_charge) { battery = pct, charging = on_charge; }
void pksim_advance(int ms) { __atomic_add_fetch(&advanced_us, (int64_t)ms * 1000, __ATOMIC_RELAXED); }
int pksim_brightness(void) { return power == OFF ? 0 : power == RUNNING ? power_now.backlight : brightness_pct; }
int pksim_screen(void) { return power == RUNNING ? (int)power_now.screen : PK_SCREEN_ON; }  // pk_screen_t
int pksim_doze(void) { return power == RUNNING && power_now.doze; }
int pksim_radio(void) { return (int)power_now.radio; }  // pk_radio_t
int pksim_volume(void) { return volume_pct; }
int pksim_powered(void) { return power != OFF; }
int pksim_restart_asked(void) { return restart_asked; }
const char *pksim_version(void) { return version; }
int pksim_ready(void) { return power == RUNNING; }  // booted: touch, buttons and screens work

// The next sound the core played, or -1.
int pksim_sound(void) {
  if (!sounds_n) return -1;
  int s = sounds[0];
  memmove(sounds, sounds + 1, (size_t)--sounds_n * sizeof *sounds);
  return s;
}

int pksim_sound_loud(int s) { return pk_sound_loud((pk_sound_t)s); }

// A plugin's sound: its file in the package; else "".
const char *pksim_sound_file(int s) { return s >= CLIPS ? clips[s - CLIPS].name : ""; }

// The whole sound `s` as mono samples at `rate`; returns how many (at most `max`).
int pksim_sound_pcm(int s, int16_t *out, int max, int rate) {
  int n = 0;
  for (bool more = true; more && n + 160 <= max; n += 160)
    more = s >= CLIPS ? pk_clip_audio(&clips[s - CLIPS], out + n, 160, rate, n) : pk_sound_audio((pk_sound_t)s, out + n, 160, rate, n);
  return n;
}

// The link's state as JSON, for the page and the tests (never the token).
int pksim_cloud(char *out, int len) {
  pk_cloud_t c;
  pk_cloud_status(&c);
  static const char *STATES[] = {"none", "offline", "connecting", "unpaired", "paired", "failed"};
  char words[192];
  cJSON *j = cJSON_CreateObject();
  cJSON_AddStringToObject(j, "state", STATES[c.state]);
  cJSON_AddStringToObject(j, "code", c.code);
  cJSON_AddNumberToObject(j, "codeLeftMin", c.code_left_min);
  cJSON_AddStringToObject(j, "owner", c.owner);
  cJSON_AddStringToObject(j, "name", c.name);
  cJSON_AddStringToObject(j, "host", c.host);
  cJSON_AddStringToObject(j, "why", pk_note_words(&c.why, words, sizeof words));
  cJSON_AddStringToObject(j, "find", c.find_id);
  static const char *UPDATES[] = {"none", "available", "downloading", "restarting", "failed"};
  cJSON *u = cJSON_AddObjectToObject(j, "update");
  cJSON_AddStringToObject(u, "state", UPDATES[c.update]);
  cJSON_AddStringToObject(u, "version", c.update_version);
  cJSON_AddNumberToObject(u, "size", c.update_size);
  cJSON_AddNumberToObject(u, "percent", c.update_pct);
  cJSON_AddStringToObject(u, "why", pk_note_words(&c.update_why, words, sizeof words));
  cJSON_AddStringToObject(u, "rolledBack", c.rolled_back);
  cJSON_AddNumberToObject(j, "messages", c.messages);
  cJSON_AddNumberToObject(j, "works", c.works), cJSON_AddNumberToObject(j, "said", c.said);
  cJSON_AddBoolToObject(j, "noInternet", c.no_internet);
  cJSON *day = cJSON_AddArrayToObject(j, "day");  // how many of each are here
  for (int i = 0; c.day && i < PK_DAY_PARTS; i++) cJSON_AddItemToArray(day, cJSON_CreateNumber(c.day_n[i]));
  static pk_talk_t talk;
  static const char *TALKS[] = {"idle", "listening", "sending", "thinking", "reply", "done", "failed"};
  pk_talk_status(&talk);
  cJSON *k = cJSON_AddObjectToObject(j, "talk");
  cJSON_AddStringToObject(k, "state", TALKS[talk.state]);
  cJSON_AddStringToObject(k, "heard", talk.heard);
  cJSON_AddStringToObject(k, "reply", talk.reply);
  cJSON_AddStringToObject(k, "why", talk.why);
  cJSON_AddNumberToObject(k, "at", talk.at);
  cJSON_AddNumberToObject(k, "said", talk.said);
  cJSON_AddBoolToObject(k, "voice", talk.voice);
  cJSON_AddBoolToObject(j, "talks", c.talks);
  pk_rec_t rec;
  pk_rec_status(&rec);
  static const char *RECS[] = {"idle", "live", "paused"};
  cJSON *q = cJSON_AddObjectToObject(j, "rec");
  cJSON_AddStringToObject(q, "state", RECS[rec.state]);
  cJSON_AddNumberToObject(q, "seconds", rec.seconds);
  cJSON_AddBoolToObject(q, "away", rec.away), cJSON_AddBoolToObject(q, "pending", rec.pending);
  cJSON_AddNumberToObject(q, "room", rec.room_min), cJSON_AddStringToObject(q, "why", rec.why ? pk_t(rec.why) : "");
  cJSON_AddStringToObject(j, "view", pk_ui_screen_name());  // the screen shown
  cJSON_AddStringToObject(j, "language", pk_language_codes[pk_language()]);
  int n = cJSON_PrintPreallocated(j, out, len, false) ? (int)strlen(out) : -1;
  cJSON_Delete(j);
  return n;
}
