# Memory

**English** · [Português](memory.pt-BR.md)

The gadget has two memories, and where each thing goes decides how fluid it is and how much fits in it.

| | Internal RAM | PSRAM |
|---|---|---|
| Size | 512 KiB, of which about 340 are left when the firmware starts | 8 MiB |
| Speed | the fastest | slower, helped by a cache |
| While the flash is written | works | cut off |
| For | what is drawn now, what the hardware reads by itself, the Wi-Fi | everything else |

## The rules

Everything new in the core follows them. A plugin already does: its code, data and task live in the PSRAM.

1. **Internal RAM only for a reason**: the strip being drawn, the buffers that go to the screen and the sound, the Wi-Fi's own,
   and the stacks of the system's tasks. Large state of the core is marked `PK_SLOW_RAM`; a large buffer is asked for with
   `pk_port_big()` or `MALLOC_CAP_SPIRAM`.
2. **A new task has its stack in the PSRAM**: `xTaskCreatePinnedToCoreWithCaps(..., MALLOC_CAP_SPIRAM)`.
3. **Who writes to the flash does it through `flash_do()`** (`bench/ui/main/flash.h`). A write cuts the PSRAM off for a
   moment, and a task whose stack is there would crash. One small task with an internal stack does it for all.
4. **What is only needed at times is only taken then**: the small name server of the Wi-Fi setup, for example.

5. **What does not change is worked out once**, not in each picture. A screen is drawn once for each strip, up to ten times a picture:
   what is read from the host is kept until its number changes, where the lines of a text start is kept (`lay`), and a row outside the
   strip is skipped (`pk_shows`). The Assistant's last ten talks did none of it until 0.3.27 and looked up 285 thousand letters for each
   picture; now 3 thousand, for the same picture. `gadget/tests/render_ui.c` fails a screen that needs more than 9 thousand.

Two checks run on every pull request: `tools/test_memory.py` finds a stack in the wrong place or a write outside
`flash_do()`, and `tools/memory_budget.py` fails when the firmware takes more than 107 KiB of internal RAM before it starts
(104.4 when this was written). What is taken while running only shows on a board, with the tool below.

## The picture in strips

The screen is drawn a few rows at a time in the internal RAM, and each strip goes to the panel while the next one is drawn. The
picture is the same, at the panel's full resolution. A smaller strip leaves more RAM free and takes longer, so each
board has its own, `BOARD_STRIP`, chosen by measuring (going from one Home page to another, 2026-12-29):

| Square 240 × 240 | Free | A frame | | Round 466 × 466 | Free | A frame |
|---|---|---|---|---|---|---|
| 240 rows (all) | 137 KiB | 14.8 ms | | 70 rows | 176 KiB | 25.6 ms |
| 80 | 213 | 15.9 | | 58 | 182 | 28.2 |
| **60** | **223** | **15.4** | | **48** | **190** | **25.5** |
| 48 | 229 | 16.4 | | 36 | 201 | 28.2 |
| 32 | 236 | 17.6 | | 24 | 212 | 30.4 |

Then each picture was made cheaper and their number limited (2027-01-01, a finger moving all the time, `sdkconfig.measure`). The dots of one
color side by side are painted as one, two pixels at a time, by code that is in the internal RAM (`PK_HOT`); the rows are compared
in about half the steps; and no more than 30 pictures a second are drawn (`FRAME_MS`). The pictures are the same, pixel by pixel.

| The time at work while it moves | Before | After | Pictures a second, before | After |
|---|---|---|---|---|
| Square, Home from side to side | 87% | 41% | 50 | 27 |
| Square, Apps up and down | 84% | 42% | 48 | 27 |
| Round, Home from side to side | 90% | 61% | 34 | 28 |
| Round, Apps up and down | 91% | 71% | 33 | 28 |

It costs 1.5 KiB of internal RAM. Tried and left out: two strips, one drawn while the other core sends the other. It gave 44 to 57 pictures a
second and took 13 to 35 KiB more: economy comes before more pictures. What the battery gains was not measured.

The round panel stays at 40 MHz: its maker allows 50 at most, and the chip can only make 40 or 80.

## What it gave

The same path on both boards with real accounts: Home, Settings, the apps, a talk with the assistant and back
(2026-12-29, debug build with `sdkconfig.measure`; a KiB is 1024 bytes).

| | Square, before | after | Round, before | after |
|---|---|---|---|---|
| Free when ready | 83 KiB | 227 KiB | 110 KiB | 196 KiB |
| Free at the end of the path | 70 KiB | 220 KiB | 98 KiB | 188 KiB |
| The least that ever was | not measured | 217 KiB | not measured | 184 KiB |
| Largest piece in one block | 31 KiB | 148 KiB | 31 KiB | 114 KiB |
| Home from side to side | 14.8 ms, 29.1 a second | 15.6 ms, 29.4 | 26.4 ms, 20.0 | 27.3 ms, 19.7 |
| Apps up and down | 17.2 ms, 26.9 | 17.9 ms, 26.9 | 28.9 ms, 18.2 | 29.0 ms, 19.2 |
| PSRAM free | 6.6 MiB | 4.9 MiB | 6.6 MiB | 4.8 MiB |

So the internal RAM grew about three times on the square board and two on the round one, for the same speed. The firmware's code now runs from
the PSRAM, copied there at the start, which costs 1.7 MiB of it and pays for the time that the strips take.

What gave most: the strip; the Wi-Fi and the encryption asking the PSRAM first (`CONFIG_SPIRAM_MALLOC_ALWAYSINTERNAL`); the tasks'
stacks; and the system's code that does not have to be in the internal RAM. Each setting is in `bench/ui/sdkconfig.defaults`.

Tried and left out: `CONFIG_SPIRAM_TRY_ALLOCATE_WIFI_LWIP`, which makes the Wi-Fi take fixed buffers and left 19 KiB less.
Compressing what is in memory does not help either: to be used it has to be unpacked, which takes the room again. It serves what waits
in the flash, as the [setup page](setup-page.md) does.

## Measuring

```sh
cd bench/ui
idf.py -B build-measure -D SDKCONFIG=build-measure/sdkconfig \
  -D "SDKCONFIG_DEFAULTS=sdkconfig.defaults;sdkconfig.measure" build flash
python ../tools/memory.py --port /dev/ttyACM0              # the path above, about a minute
python ../tools/memory.py --port /dev/ttyACM0 --strips 80,60,48
```

On the [console](debug.md#the-console), `mem` says what is free now and `mem all` adds what each step of the start took and how much of
each task's stack was never used. The `least` in a `MEM` line is the system's own count, which adds the worst of each region
at different moments and so says less than there ever was; `MEM low`, in a measuring build, is the real one.
