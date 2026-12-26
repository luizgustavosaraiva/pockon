// The debug console over the Wi-Fi (docs/debug.md), for a gadget that is away from the cable. Debug builds only.
#pragma once
#include <stdbool.h>
#include <stddef.h>

// Starts to listen, for as long as the gadget runs, and says "OK remote <address> <port> <code>" on the cable. Only who
// brings the code gets in, one at a time; five wrong ones and it stops listening.
void remote_start(void (*command)(char *line));
bool remote_here(void);                       // somebody is in: the pictures go to them
void remote_send(const void *data, size_t n);  // waits up to 2 s for room, then drops
