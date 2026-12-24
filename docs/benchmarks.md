# Benchmarks

**English** · [Português](benchmarks.pt-BR.md)

Measurements from December 2026 that back the decisions in [Decisions](decisions.md). The service was measured on a
workstation; everything about plugins was measured on a real Waveshare ESP32-S3 board (16 MB flash, 8 MB PSRAM)
over USB. The code for every measurement is in `bench/` (gadget) and `prototypes/` (service).

## Summary

| Question | Answer |
|---|---|
| Can the TypeScript service hold many gadgets? | 10,000 on one machine, 0 failures, 82 MB, 32% of one core |
| What limits the service? | Postgres waiting for the disk on every commit, not the language |
| Does running plugin code from PSRAM cost speed? | No, same as code in the firmware; it uses no internal RAM |
| How long does loading a plugin take? | 6.4 ms from its own flash area, once, at boot |
| C or Rust? | Same for a bridge (5.8 vs 6.1 µs per event); C is 38% faster for heavy work |
| What do the network and the service add to a voice turn? | Under 10 ms at the median |
| Does safe mode catch a hung plugin? | Yes, in 3.7 s, in C and in Rust |

## Service: TypeScript on Bun against Go

Same behavior in both (`prototypes/`): one WebSocket per gadget, Postgres 18, one voice turn every ~10 s per gadget
(1 s of Opus audio up, a fixed 200 ms standing in for speech recognition and the agent, 1 s of speech streamed
down), and a notice to everyone every 5 s, stored in the database. The load generator runs on the same machine.

| Scenario | Server | Turns | Failures | To reply p50 / p99 / max (ms) | Notice p99 (ms) | Peak memory | CPU |
|---|---|---|---|---|---|---|---|
| 200 gadgets, 120 s | TypeScript | 2498 | 0 | 202 / 205 / 249 | 10 | 47 MB | 1.5% |
| 200 gadgets, 120 s | Go | 2500 | 0 | 203 / 252 / 400 | 15 | 33 MB | 3.1% |
| 1000 gadgets, 90 s | TypeScript | 9482 | 0 | 202 / 206 / 288 | 33 | 50 MB | 4.6% |
| 1000 gadgets, 90 s | Go | 9507 | 0 | 203 / 207 / 364 | 70 | 70 MB | 9.9% |

The 200 ms is the simulated wait; anything above it is the server's cost. CPU is a percentage of one core. A first
1000-gadget TypeScript run had a p99 of 502 ms while ESP-IDF builds ran on the same machine; the repeat without
builds is the one shown.

### 10,000 gadgets

With Postgres as shipped (each commit waits for the disk), 10,000 gadgets pushed replies to 5 s at p95 on both
servers, while the TypeScript server used only 30% of one core. Splitting the load generator into 8 processes
changed nothing. The bottleneck was Postgres writing about 1000 turns per second to disk, each in its own commit.
With `synchronous_commit=off` (a commit doesn't wait for the disk; a power cut can lose the last instant):

| Server | Turns | Failures | To reply p50 / p99 / max (ms) | Notice p99 (ms) | Peak memory | CPU |
|---|---|---|---|---|---|---|
| TypeScript (plain Bun) | 154,989 | 0 | 200 / 299 / 340 | 310 | 82 MB | 32% of one core |
| TypeScript with Hono | 154,968 | 0 | 200 / 307 / 512 | 323 | 123 MB | 42% of one core |
| Go | 155,028 | 0 | 200 / 201 / 232 | 239 | 475 MB | 93% (several cores) |

- TypeScript holds 10,000 gadgets on one machine. Go has a shorter tail but uses 6 times the memory and 3 times the
  CPU.
- In the real service, a reply must not wait for the turn to be stored: store afterwards, in batches. Notices are
  already stored in batches.
- Hono costs about 30% more CPU and 40 MB, with the same latency. It is worth it for organizing routes, login and
  validation in the dashboard and the API.

## Plugin code: in the firmware against an ELF in PSRAM

`bench/`: the same code built into the firmware (running from flash through the cache) and loaded as an ELF into
PSRAM by `espressif/elf_loader`. Checksums matched in every run. Built with `-O2`.

| Measurement | In the firmware | ELF in PSRAM |
|---|---|---|
| 240x240 frame (memory work), no traffic | 6.82 ms | 6.82 ms |
| 240x240 frame, with PSRAM traffic on the other core | 12.14 ms | 12.14 ms |
| Table CRC (CPU work), no traffic | 1.33 ms | 1.33 ms |
| Table CRC, with traffic | 1.35 ms | 1.40 ms |
| Load time | n/a | 3.9 ms |
| Internal RAM used | n/a | 0 |
| PSRAM used | n/a | 2.0 KB (the plugin's size) |

- Running from PSRAM costs the same as running from flash while the code fits in the cache. The only difference
  measured was a few percent in table-heavy CPU work under heavy PSRAM traffic.
- Plugin code never touches the internal RAM, the gadget's scarce resource.

### Compiler optimization level

The same bench built with `-Og` (the ESP-IDF default, used by the Charm firmware until 0.27.1) against `-O2`:

| Measurement | `-Og` | `-O2` |
|---|---|---|
| 240x240 frame, no traffic | 10.52 ms | 6.82 ms (−35%) |
| 240x240 frame, with traffic | 15.07 ms | 12.14 ms |
| Table CRC, no traffic | 2.50 ms | 1.33 ms (−47%) |

On the full Charm 0.27.1 firmware (Waveshare, three boots each):

| | `-Og` | `-O2` |
|---|---|---|
| Binary | 1,980,480 bytes | 1,969,280 bytes |
| Free internal RAM while running | 159 KB (minimum 105) | 164 KB (minimum 110) |
| Main screen frame | 8 ms | 7 to 9 ms |
| Boot to connected | 8.0 to 8.8 s | 8.2 to 10.2 s (depends on the Wi-Fi) |

The idle main screen is light, so the speed gain doesn't show there; the gain that shows is memory and size. `-O2`
needed one fix (a 4-byte key buffer the compiler couldn't prove was big enough). The Charm ships with `-O2` since
0.27.2, and the Pockon core will too.

## C against Rust

The same work ported to Rust (`bench/rust/`), without the standard library, loaded as an ELF into PSRAM. Checksums
matched the C ones.

| Measurement | C `-O2` | Rust `opt-level=3` |
|---|---|---|
| 240x240 frame, no traffic | 6.82 ms | 9.38 ms (+38%) |
| 240x240 frame, with traffic | 12.14 ms | 14.44 ms |
| Table CRC, no traffic | 1.33 ms | 1.83 ms (+38%) |
| Plugin size | 2.0 KB | 5.9 KB |
| Load time | 3.9 ms | 4.1 ms |
| Internal RAM used | 0 | 0 |

- Rust runs, but heavy work is about 38% slower on the ESP32-S3's Xtensa: Espressif's LLVM optimizes less than GCC
  for this chip. `opt-level=2` gave the same time.
- Building a Rust plugin needs two workarounds, documented in `bench/rust/`: LLVM doesn't emit the literal tables
  the Xtensa linker needs, so the assembly goes through Espressif's assembler; and jump tables are turned off,
  because they would land in a read-only area.
- Safe mode catches a Rust plugin the same way as a C one.
- For a bridge the difference is a fraction of a microsecond per event (next section), so either language works.

## Core and bridge on the real gadget, over the network

`bench/network/`: the core (Wi-Fi, WebSocket, JSON parsing) plus a client plugin loaded as an ELF, talking to the
TypeScript service on the workstation over the home Wi-Fi. Each turn sends 25 voice frames (1 s), the service waits
200 ms (standing in for speech recognition and the agent) and sends 25 frames back. 30 turns per run.

| Run | Turns OK | To reply p50 / p90 / max (ms) | To end of speech p50 / max (ms) | Plugin per event |
|---|---|---|---|---|
| C, idle server | 30 of 30 | 209 / 216 / 249 | 1212 / 1251 | 3.5 µs |
| Rust, idle server | 30 of 30 | 207 / 219 / 243 | 1210 / 1246 | 4.1 µs |
| C, server with 1000 more gadgets | 30 of 30 | 210 / 215 / 222 | 1212 / 1221 | 3.3 µs |
| C, server with 10,000 more gadgets | 30 of 30 | 206 / 222 / 232 | 1217 / 1319 | 3.6 µs |

- The network and the service add under 10 ms at the median. In a real conversation the time comes from speech
  recognition, the agent and the voice.
- A server with 10,000 other gadgets doesn't change what the gadget feels.
- Joining Wi-Fi takes 1.3 s; `hello` to `ready` 104 to 117 ms. Free internal RAM goes from 323 KB to 272 KB with
  Wi-Fi and the WebSocket open, with a minimum of 263 KB, the same for C and Rust.

## A plugin kept apart from the firmware

One firmware (`bench/network/`), and the client plugin written separately to its own flash area (a header with
magic, core API version, size, CRC and name, followed by the ELF). Switching clients means writing only the plugin.

| Case | Result |
|---|---|
| Empty area | the core runs nothing and says no plugin is installed and how to install one |
| C plugin (1,376 bytes) | verify 0.24 ms, load 6.4 ms; 30/30 turns, reply p50/p90/max 207/213/244 ms, 5.8 µs per event |
| Rust plugin (1,528 bytes), same firmware | verify 0.25 ms, load 6.4 ms; 30/30 turns, 208/222/415 ms, 6.1 µs per event |
| A plugin with one changed byte | the core refuses it and says it is corrupted and must be written again |

- Loading from the plugin's own area takes 6.4 ms against 3.9 ms for a plugin built into the firmware: the loader
  reads the ELF through mapped flash, which is slower than firmware code already in cache. It happens once, at boot.
- Internal RAM is the same as with the built-in plugin: the plugin stays in PSRAM only.

## A plugin that moves, on the round board

The agentes.chat plugin with four agents, on the owner's round board over USB, with the console's `perf`
([Debug](debug.md)). The main loop's time counts its waits too, so it is not the processor's load alone.

| | 0.3.8, plugin 0.3.0 | 0.3.9, plugin 0.3.1 |
|---|---|---|
| Swiping from one agent to another | 12 to 15 pictures a second, 38 to 41 ms each | 25 a second, 35 ms each |
| An agent at rest, the first 5 seconds | 16 pictures a second, loop at work 81 to 98% | 12, 62% |
| At rest after that | the same | 8, 46% |
| Free internal RAM, connected | 97,479 bytes | 97,299 bytes |

- Painting an agent takes 21 ms there: 4 to clear its picture, 9 for its side, 5 for the body, 3 for the eyes and what it wears. A picture
  is now painted only when it changes.
- Each look at the touch chip takes 3.4 ms, mostly the pause its driver makes. The chip's own line told of all 84 touches of the owner,
  never silent for more than 9 ms once it had told of the finger, so with the screen lit the chip is read when the line tells, and ten times
  a second in any case.
- The gadget has no sensor for the current: what this saves in battery is not measured.

## Safe mode

A plugin made to never return: the core's watchdog caught it in 3.7 s, the gadget restarted on its own and, on the
next boot, came up without the plugin, with the reason ready for the screen. The "was inside the plugin" mark is kept
in memory that survives a restart.

## Not measured yet

- A bridge inside the full core, with screen, audio and a call running at the same time.
- The plugin area as a filesystem, with assets read in pieces.
- H.264 playback on the gadget.
- The cost of parsing control JSON on the gadget, in isolation.
