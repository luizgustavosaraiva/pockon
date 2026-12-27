# Waveshare ESP32-S3-Touch-AMOLED-1.75C

**English** · [Português](README.pt-BR.md)

A round 1.75" AMOLED board in a small aluminium case. It has touch, a speaker, two microphones and a motion sensor.
An AXP2101 power chip charges the battery, measures it and owns the PWR key.

| | |
|---|---|
| Build id | `waveshare-amoled-175c` |
| Status | experimental |
| Machine-readable spec | [`board.json`](board.json) |
| Photo | [product photo](https://github.com/waveshareteam/ESP32-S3-Touch-AMOLED-1.75C/raw/main/docs/images/esp32-s3-touch-amoled-1.75c.jpg) |

## Specs

| Part | Value |
|---|---|
| Chip | ESP32-S3R8, 8 MB PSRAM, 32 MB flash |
| Screen | 1.75" round AMOLED, 466 × 466, CO5300 on QSPI (40 MHz), light set by command 0x51 |
| Touch | CST9217 on the shared I2C bus (address 0x5A), INT on GPIO 11, reset on GPIO 2 |
| Audio | ES8311 to the speaker (amplifier on GPIO 46), ES7210 with 2 microphones |
| Motion | QMI8658 (not used yet) |
| Power | AXP2101 at 0x34: charger, fuel gauge and the PWR key; MX1.25 battery connector |

Pins, links and datasheets are in [`board.json`](board.json). The panel's start commands come from Waveshare's own
board package, `waveshare/esp32_s3_touch_amoled_1_75c` 3.0.1.

## Buttons

| Button | What it does |
|---|---|
| BOOT (GPIO 0) | goes Home |
| PWR (the AXP2101's key) | a press goes back; held 2.5 s turns the gadget off; a press turns it on |

## How the screen is used today

The core draws at the panel's own 466 × 466, laid out for its circle and its density
([Responsive](../../../docs/design-system.md#responsive)). The whole picture would only fit in the PSRAM, which is
slow, so it is drawn in strips of 70 rows in the internal memory: each strip goes out while the next is drawn. Only
the rows that changed are sent, and of them only the columns that have or had something: the rest is black, an AMOLED
pixel that is off.

## How to flash

Before writing over the factory firmware, keep a full copy of the flash and keep it to yourself:
`esptool --chip esp32s3 read-flash 0 0x2000000 backup.bin`.

The first time, from the browser: see [Getting started](../../../docs/getting-started.md#1-flash-the-board).

To build, use ESP-IDF v6.1.1 with the build id and a build folder of its own:

```sh
cd bench/ui
POCKON_BOARD=waveshare-amoled-175c idf.py -B build-amoled -D SDKCONFIG=build-amoled/sdkconfig build
idf.py -B build-amoled -p /dev/ttyACM0 flash
```

## What works

| Feature | State |
|---|---|
| Start, every screen of the core, sound, Wi-Fi | works (log and debug console) |
| Free internal RAM at start | 106 KB; a new screen in 19 to 34 ms, a scrolling list at about 31 ms a frame |
| Screen off and on again (whole picture sent again on waking); a tap lights it | works, checked by hand |
| Touch, BOOT, PWR, power off and on | works, checked by hand |
| Battery level and charging (AXP2101 fuel gauge) | to confirm with a battery |
| Motion gestures | not yet |
| Wi-Fi range | seems shorter than on the 1.54, in use; maybe the aluminium case. Not measured |
