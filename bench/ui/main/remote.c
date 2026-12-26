#include "remote.h"
#if POCKON_DEBUG
#include <stdatomic.h>
#include <stdio.h>
#include <string.h>
#include "driver/usb_serial_jtag.h"
#include "esp_heap_caps.h"
#include "esp_netif.h"
#include "esp_random.h"
#include "esp_vfs.h"
#include "freertos/FreeRTOS.h"
#include "freertos/idf_additions.h"
#include "freertos/ringbuf.h"
#include "freertos/task.h"
#include "lwip/sockets.h"

#define PORT 8766
#define ROOM (64 * 1024)
#define TRIES 5

static RingbufHandle_t ring;  // what goes out: in the PSRAM
static atomic_bool here;
static void (*command_)(char *line);
static char code[9];

bool remote_here(void) { return here; }

void remote_send(const void *data, size_t n) {
  if (here) xRingbufferSend(ring, data, n, pdMS_TO_TICKS(2000));
}

// What the firmware prints: to the cable when there is one, and to who is in. The log never waits.
static ssize_t out_write(int fd, const void *data, size_t n) {
  if (usb_serial_jtag_is_connected()) usb_serial_jtag_write_bytes(data, n, pdMS_TO_TICKS(50));
  if (here) xRingbufferSend(ring, data, n, 0);
  return (ssize_t)n;
}
static int out_open(const char *path, int flags, int mode) { return 0; }
static int out_close(int fd) { return 0; }

static bool send_out(int s) {
  size_t n;
  void *p;
  while ((p = xRingbufferReceiveUpTo(ring, &n, 0, 1400))) {
    bool ok = true;
    for (size_t at = 0; ok && at < n;) {
      int k = send(s, (char *)p + at, n - at, 0);
      if (k > 0) at += (size_t)k; else ok = false;
    }
    vRingbufferReturnItem(ring, p);
    if (!ok) return false;
  }
  return true;
}

// Returns false when the code was wrong.
static bool serve(int s) {
  char line[64];
  int n = 0;
  bool in = false;
  setsockopt(s, SOL_SOCKET, SO_RCVTIMEO, &(struct timeval){.tv_usec = 30000}, sizeof(struct timeval));
  setsockopt(s, SOL_SOCKET, SO_SNDTIMEO, &(struct timeval){.tv_sec = 15}, sizeof(struct timeval));
  setsockopt(s, IPPROTO_TCP, TCP_NODELAY, &(int){1}, sizeof(int));
  setsockopt(s, SOL_SOCKET, SO_KEEPALIVE, &(int){1}, sizeof(int));
  setsockopt(s, IPPROTO_TCP, TCP_KEEPIDLE, &(int){20}, sizeof(int));
  setsockopt(s, IPPROTO_TCP, TCP_KEEPINTVL, &(int){5}, sizeof(int));
  for (int64_t quiet = 0;;) {
    char c[32];
    int k = recv(s, c, sizeof c, 0);
    if (!k || (k < 0 && errno != EAGAIN && errno != EWOULDBLOCK)) return true;
    if (!in && k < 0 && ++quiet > 300) return true;  // came in and said nothing for some 10 s
    for (int i = 0; i < k; i++) {
      if (c[i] != '\n') {
        if (n < (int)sizeof line - 1) line[n++] = c[i];
        continue;
      }
      line[n] = 0, n = 0;
      if (in) {
        if (line[0]) command_(line);
      } else if (strcmp(line, code)) {
        return false;
      } else {
        in = here = true;
        printf("OK remote\n");
      }
    }
    if (in && !send_out(s)) return true;
  }
}

static void remote_task(void *arg) {
  int l = (int)(intptr_t)arg;
  for (int wrong = 0; wrong < TRIES;) {
    int s = accept(l, NULL, NULL);
    if (s < 0) continue;
    bool ok = serve(s);
    here = false;
    close(s);
    for (size_t n; ;) {  // what was left was for who is gone
      void *p = xRingbufferReceiveUpTo(ring, &n, 0, ROOM);
      if (!p) break;
      vRingbufferReturnItem(ring, p);
    }
    if (!ok) wrong++, printf("UI remote: a wrong code\n");
  }
  close(l);
  printf("UI remote: off, too many wrong codes\n");
  vTaskDeleteWithCaps(NULL);
}

void remote_start(void (*command)(char *line)) {
  esp_netif_ip_info_t ip = {0};
  esp_netif_t *sta = esp_netif_get_handle_from_ifkey("WIFI_STA_DEF");
  if (!sta || esp_netif_get_ip_info(sta, &ip) != ESP_OK || !ip.ip.addr) {
    printf("ERR remote: no Wi-Fi now\n");
    return;
  }
  if (!code[0]) {
    int l = socket(AF_INET, SOCK_STREAM, 0);
    struct sockaddr_in at = {.sin_family = AF_INET, .sin_port = htons(PORT), .sin_addr.s_addr = htonl(INADDR_ANY)};
    ring = xRingbufferCreateWithCaps(ROOM, RINGBUF_TYPE_BYTEBUF, MALLOC_CAP_SPIRAM);
    static const esp_vfs_t out = {.flags = ESP_VFS_FLAG_DEFAULT, .open = out_open, .close = out_close, .write = out_write};
    FILE *f = NULL;
    if (l < 0 || !ring || bind(l, (struct sockaddr *)&at, sizeof at) || listen(l, 1) ||
        esp_vfs_register("/remote", &out, NULL) != ESP_OK || !(f = fopen("/remote/out", "w"))) {
      printf("ERR remote: could not start\n");
      return;
    }
    command_ = command;
    snprintf(code, sizeof code, "%08x", (unsigned)esp_random());
    setvbuf(f, NULL, _IOLBF, 256);
    fflush(stdout);
    stdout = f;
    xTaskCreatePinnedToCoreWithCaps(remote_task, "remote", 6144, (void *)(intptr_t)l, 3, NULL, 0, MALLOC_CAP_SPIRAM);
  }
  printf("OK remote " IPSTR " %d %s\n", IP2STR(&ip.ip), PORT, code);
}
#endif
