# Adding a board

**English** · [Português](adding-a-board.pt-BR.md)

This guide is for someone who wants Pockon to run on a new piece of hardware. A board is not a plugin: it is a
description of the hardware that the core is built with, plus the documents that let anyone buy, flash and use it.
Read [Concepts](concepts.md) first.

The rule that decides every board pull request: **today's performance is the floor.** A new board can't make the
core worse on the boards that already work, and it must itself reach what the reference board
([Waveshare ESP32-S3-LCD-1.54](../boards/waveshare/esp32-s3-lcd-1.54/README.md)) reaches.

Steps marked **(tool)** describe tools that don't exist in this repository yet. Until the core is extracted, the
commands below run in the Agentes Charm firmware, which has the same layout.

## 1. Check the requirements

What the core needs today:

| Part | Requirement | Why |
|---|---|---|
| Chip | ESP32-S3 | the only chip the core and plugins are built for |
| PSRAM | 8 MB or more, octal | plugin code, plugin data, TLS and screen buffers live there |
| Flash | 16 MB or more | two 4 MB slots for the core (rollback) and the rest for plugins |
| Screen | color, with a known active area in mm | fonts and touch targets are sized from the density |
| Touch | required | every screen has a way out by touch; buttons are shortcuts |
| Speaker | I2S codec and amplifier | voice replies, sounds, "find my gadget" |
| Microphone | through an I2S codec | push to talk, calls |
| BOOT button | on GPIO0 | talk, and the way into download mode |
| USB | the chip's own USB Serial/JTAG | flashing and the serial console |
| Battery | a Li-ion cell with its voltage on an ADC pin, and a power latch pin | battery level, power off |
| Motion sensor | optional | gestures; without one, the core hides them |
| PLUS and PWR buttons | optional | shortcuts; a PWR button that cuts the power is simply not read |

Drivers the core has today:

| Part | Chips |
|---|---|
| Screen | ST7789 over SPI |
| Touch | CST816 over I2C (shared bus or its own pins) |
| Audio | ES8311 (speaker, and microphone when alone), ES7210 (microphones) |
| Motion sensor | QMI8658 |

If your board uses another chip (for example a round AMOLED screen with a CO5300 or SH8601 over QSPI), the driver
goes into the core's port layer in its own pull request first. Drivers are never an extension: see
[Concepts](concepts.md#extension). Open an issue before writing it.

## 2. Know your hardware

1. Get the maker's schematic and pin table. Use only official sources: the maker's wiki, store page and schematic.
2. Compare them with the firmware the board shipped with, when its source or board definition is public.
3. Back up the whole flash before writing anything:

   ```sh
   esptool --chip esp32s3 read-flash 0 0x1000000 backup.bin
   ```

   The copy holds the factory Wi-Fi settings and keys. Keep it to yourself, never in a repository or an issue.
4. Find the panel's **active area** in its datasheet (the lit part, not the glass). Without it the build stops.

## 3. Create the folder

```
boards/<maker>/<model>/
├── README.md
├── README.pt-BR.md
└── board.json
```

- `<maker>`: the maker's name in lowercase (`waveshare`, `spotpear`).
- `<model>`: the maker's own product name in lowercase, with its dots and dashes (`esp32-s3-lcd-1.54`).
- The **build id** goes in `board.json` as `id`: lowercase letters, digits and dashes, at most 31 characters,
  usually `<maker>-<short model>` (`waveshare-154`). It never changes after the first release, because updates
  check it.

## 4. Write board.json and the README

`board.json` follows [`schemas/board.schema.json`](../schemas/board.schema.json). Copy one of the existing files
and change every value. Every pin must come from your pin header, every spec from the header, the firmware or an
official page. When you can't verify something, write `"to confirm"` where the schema allows it, and list it in
`to_confirm`. Never guess.

```json
{
  "$schema": "../../../schemas/board.schema.json",
  "id": "<build-id>",
  "maker": "<maker>",
  "model": "<model>",
  "title": "<Maker Model>",
  "chip": "esp32s3",
  "flash_mb": 16,
  "psram_mb": 8,
  "screen": { "controller": "…", "interface": "…", "width_px": 0, "height_px": 0, "diagonal_in": 0,
              "active_width_mm": 0, "px_per_mm": 0, "round": false, "oled": false,
              "touch": { "controller": "…", "bus": "shared" } },
  "audio": { "speaker_codec": "…", "mic_codec": "…", "amplifier": "…", "echo_reference": false },
  "imu": null,
  "battery": { "connector": "…", "charger": "…", "adc_divider": 0, "charge_active_level": 0 },
  "buttons": [{ "name": "BOOT", "gpio": 0, "core": "…" }],
  "usb": "…",
  "pins": { "…": "every signal in the pin header" },
  "links": { "docs": "…", "store": "…", "schematic": ["…"], "photo": "…" },
  "status": "experimental",
  "to_confirm": []
}
```

Validate it: `python tools/check_board.py boards/<maker>/<model>/board.json` **(tool)**. CI validates every
`board.json` against the schema.

The README follows the existing ones, with the same sections in the same order:

1. Overview, build id, status, a link to a photo on the maker's site (no copied images).
2. Specs table, with the source of each line.
3. Buttons and what each does in the core.
4. Pinout: signal → GPIO → notes, the same numbers as the pin header.
5. Documents: wiki, schematic, datasheets.
6. Where to buy: the maker's official store only.
7. How to flash.
8. What works, and what doesn't and why.

Write the Portuguese twin in the same pull request. Check every link opens.

## 5. Build

Today the pins live in a C header, one per board, that only the port layer reads. The core sees the board only
through `board()` (name, screen, touch, which buttons), never through the pins. This is the shape of the header,
with every macro the port reads:

```c
// <Maker> <Model>. <chip>, <PSRAM>, <flash>. Pins checked against <official source>.
#pragma once

#define BOARD_NAME "<build-id>"
#define BOARD_TITLE "<Maker Model>"

// Screen.
#define BOARD_LCD_W <px>
#define BOARD_LCD_H <px>
#define BOARD_LCD_ROUND 0          // 1: round, only the inscribed circle shows
#define BOARD_LCD_OLED 0           // 1: AMOLED
#define BOARD_LCD_WIDTH_UM <um>    // active area width in micrometers, from the panel datasheet
#define BOARD_LCD_SCLK <gpio>
#define BOARD_LCD_MOSI <gpio>
#define BOARD_LCD_CS <gpio>
#define BOARD_LCD_DC <gpio>
#define BOARD_LCD_RST <gpio>
#define BOARD_LCD_BL <gpio>        // backlight (PWM)
#define BOARD_LCD_BL_INVERT 0      // 1: on at low level
#define BOARD_LCD_HZ (40 * 1000 * 1000)

// Power.
#define BOARD_PWR_LATCH <gpio>     // keeps the battery path on; driven high at boot
#define BOARD_BAT_ADC <gpio>
#define BOARD_BAT_DIVIDER <n>      // cell voltage = pin voltage × n
#define BOARD_CHG_STAT <gpio>
#define BOARD_CHG_ACTIVE_LEVEL <0|1>

// Buttons (to GND when pressed). -1: the board doesn't have it.
#define BOARD_BTN_BOOT 0
#define BOARD_BTN_PLUS <gpio or -1>
#define BOARD_BTN_PWR <gpio or -1>
#define BOARD_PWR_USABLE <0|1>     // 0: PWR cuts the power and the chip never sees it

// Audio: I2C to the codecs, I2S for the samples.
#define BOARD_I2C_SDA <gpio>
#define BOARD_I2C_SCL <gpio>
#define BOARD_I2S_MCLK <gpio>
#define BOARD_I2S_BCLK <gpio>
#define BOARD_I2S_WS <gpio>
#define BOARD_I2S_DOUT <gpio>      // to the speaker codec
#define BOARD_I2S_DIN <gpio>       // from the microphone codec
#define BOARD_PA_EN <gpio>         // amplifier enable
#define BOARD_MIC_ES7210 <0|1>     // 1: microphones on an ES7210; 0: on the ES8311
#define BOARD_AEC_REF <0|1>        // 1: the codec returns the speaker signal for echo cancellation

// Motion sensor on the same I2C bus. -1: none.
#define BOARD_IMU_ADDR <0x.. or -1>
#define BOARD_IMU_X 1              // screen axes from chip axes (1 x, 2 y, 3 z; negative flips)
#define BOARD_IMU_Y 2
#define BOARD_IMU_Z 3

// Touch. -1 on SDA/SCL: it shares the codec I2C bus.
#define BOARD_TOUCH_SDA <gpio or -1>
#define BOARD_TOUCH_SCL <gpio or -1>
#define BOARD_TOUCH_RST <gpio>
#define BOARD_TOUCH_INT <gpio or -1>
```

Today, in the firmware the core comes from, a board is:

1. `boards/<build-id>/board.h`, the header above;
2. `boards/<build-id>/sdkconfig.defaults`, which selects the board in the build menu;
3. one entry in the board choice of `main/Kconfig.projbuild` and one `#include` in `ports/esp32/board.h`.

When the core is extracted, the header will be generated from `board.json` or kept next to it **(tool)**, so pins
are written once.

Build with **ESP-IDF v6.1.1**
([installation guide](https://docs.espressif.com/projects/esp-idf/en/v6.1.1/esp32s3/get-started/index.html)):

```sh
tools/build.sh <build-id>
```

The script checks that the core doesn't touch the hardware directly, builds `build/<build-id>/`, and checks that
the binary carries `AGBOARD=<build-id>`. Build every other board too: your change must not break them.

## 6. Run the simulator and the profile tests

The simulator builds the real core for the computer and reads the same pin header, so it shows your screen at its
real size and shape, with only the buttons your board has.

```sh
sim/build.sh
bun sim/host.ts --board <build-id>              # open the page it prints and use the gadget
bun sim/test.ts --fake --board <build-id>       # every test step against the test server
```

All steps must pass: pairing, talking, calls, apps, menus, Wi-Fi, the self test, the screens and updates. Tests
press buttons by name, so they work at any screen size. Look at the screenshots in `sim/out/<build-id>/`: nothing
cut, nothing outside a round screen, text readable in both languages.

The simulator doesn't cover the drivers, sleep, power use or real timing. That is the next step.

## 7. Test on the device

Run every line on a real board, on battery and on USB, in English and in Portuguese.

| Area | Check |
|---|---|
| Screen | colors right (Settings › Test the board), no offset, no tearing; brightness changes |
| Touch targets | every button at least 7 mm: on this screen, at least `7 × px_per_mm` pixels; taps land where you touch, edges included |
| Audio out | voice replies and sounds clear at every volume, no click when the amplifier turns on |
| Audio in | push to talk is understood; a call works; echo cancellation if the board has an echo reference |
| Buttons | each button the board has does what the README says; no screen depends only on a button |
| Sleep and wake | screen off on battery lets the chip doze; any button wakes it; touch works after waking |
| Battery | the level is right against a multimeter; charging shows; unplugging USB keeps the board on |
| Power off | from Settings (and PWR if readable); on USB the board sleeps until its wake button |
| Wi-Fi | setup through the portal and through the cable; reconnects after the network drops |
| Updates and rollback | an update installs; a broken update rolls back to the previous core on its own |
| Safe mode | a plugin that hangs is caught, the gadget restarts without it and the screen says why |
| Gestures | only with a motion sensor: shake, pick up to wake, face down |

## 8. Measure

Attach these numbers to the pull request, from your board and from the reference board, with the same core
version, on the same network, three boots each. Nothing may be worse than the reference board without a reason
that a maintainer accepts.

| Measurement | Where it comes from | Reference board today (Charm 0.27.1, `-O2`) |
|---|---|---|
| Free internal RAM while running, and its minimum | the core's minute log on the serial port | 164 KB (minimum 110 KB) |
| Main screen frame time | the same log | 7 to 9 ms |
| Boot to connected | the same log | 8.2 to 10.2 s, depending on the Wi-Fi |
| Binary size | `idf.py size` | 1,969,280 bytes |

Numbers come from [Benchmarks](benchmarks.md).

## 9. Photos

Attach to the pull request, not to the repository:

- the board, front and back;
- the gadget running the core: the home screen, Settings and a reply;
- a screenshot taken by the core of the same screen, to compare with the photo.

Hide anything personal on screen, such as Wi-Fi names or account names.

## 10. Open the pull request

The pull request has, in one place:

- `boards/<maker>/<model>/` with `board.json`, `README.md` and `README.pt-BR.md`;
- the pin header and the build entry;
- a new row in the table of [`boards/README.md`](../boards/README.md) and its Portuguese twin;
- the checklist from step 7, with each line marked;
- the measurements from step 8 and the photos from step 9.

Review rules:

- A maintainer checks every pin and spec against the official sources linked in the README.
- CI must be green: every board builds, the simulator tests pass on every board and profile, every `board.json`
  validates, every link opens, every document has its Portuguese twin.
- A new board starts as `experimental`. It becomes `supported` when the whole checklist passes on a board a
  maintainer can test, or on two boards from different people.
- A board that falls behind (fails the checklist on a new core release and nobody fixes it) goes back to
  `experimental`, and its binary is no longer published until it is fixed.
- No new driver in the same pull request as the board: drivers come first, on their own.
