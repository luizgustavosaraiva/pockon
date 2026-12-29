#pragma once
// Writing to the flash cuts the PSRAM off for a moment, because the plugins stay mapped from the flash. So only a task
// whose stack is in the internal RAM may write. One small task does it for all of them, and theirs stay in the PSRAM
// (docs/memory.md). The same goes for reading which firmware is in use: ESP-IDF maps that part of the flash to read it.
void flash_init(void);
// Runs `fn` there and waits for it. From a task with its stack in the internal RAM it is a plain call.
void flash_do(void (*fn)(void *arg), void *arg);
