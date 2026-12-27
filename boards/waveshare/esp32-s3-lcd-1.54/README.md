# Waveshare ESP32-S3-LCD-1.54

**English** · [Português](README.pt-BR.md)

The reference board. Every measurement in the documentation comes from it, and every change to the core is
compared against it. It has everything the core uses: touch, three buttons, two microphones, a speaker, a motion
sensor and a battery.

| | |
|---|---|
| Build id | `waveshare-154` |
| Status | supported |
| Machine-readable spec | [`board.json`](board.json) |
| Photo | [product photo on waveshare.com](https://www.waveshare.com/media/catalog/product/cache/1/image/800x800/9df78eab33525d08d6e5fb8d27136e95/e/s/esp32-s3-lcd-1.54-1.jpg) |

> **Buy the touch version.** Waveshare sells this board with and without touch. The core needs touch, so pick
> **ESP32-S3-Touch-LCD-1.54** (with a battery) or **ESP32-S3-Touch-LCD-1.54-EN** (without). The versions without
> "Touch" in the name don't work with Pockon.

## Specs

| Part | Value | Source |
|---|---|---|
| Chip | ESP32-S3R8, dual-core Xtensa LX7 up to 240 MHz, Wi-Fi 2.4 GHz, Bluetooth 5 LE | Waveshare docs |
| Flash | 16 MB | Waveshare docs, firmware config |
| PSRAM | 8 MB, octal, in the chip package | Waveshare docs, firmware config |
| Screen | 1.54" IPS LCD, 240 × 240, ST7789 over 4-wire SPI at 40 MHz | Waveshare docs, board header |
| Active area | 27.72 × 27.72 mm | Waveshare store page |
| Density | 8.66 px/mm, so a 7 mm touch target is at least 61 px | computed from the two lines above |
| Touch | CST816, on the same I2C bus as the codecs | Waveshare docs, board header |
| Speaker | ES8311 codec → NS4150B amplifier → speaker on an MX1.25 header | Waveshare docs, board header |
| Microphones | 2, through an ES7210 ADC | Waveshare docs, board header |
| Motion sensor | QMI8658 (accelerometer and gyroscope), I2C address 0x6B; the core uses the accelerometer only | Waveshare docs, board header |
| Battery | 3.7 V Li-ion on an MX1.25 2-pin header; 1000 mAh included in the variants without "-EN" | Waveshare store page |
| Charging | ETA6098 charger; charge status on GPIO3 (low while charging) | schematic, board header |
| Battery reading | ADC on GPIO1, cell voltage divided by 3 | board header |
| Buttons | BOOT, PLUS, PWR (all read by the core) | board header |
| USB | USB-C, the chip's own USB Serial/JTAG: flashing and serial console | Waveshare docs, firmware config |
| Other | microSD slot, I2C and UART pads (not used by the core) | Waveshare docs |

## Buttons

What each button does in the core today. A bridge can give buttons other meanings on its own screens, but every
screen also has a way out by touch.

| Button | GPIO | Press | Hold |
|---|---|---|---|
| BOOT | 0 | enter or confirm in menus; two quick presses call the agent | talk (up to 30 s), release to send |
| PLUS | 4 | next agent or next item; cancels a recording | open Settings |
| PWR | 5 | turn the screen off or on; back in menus | 3 s: power off (also in Settings) |

When the board is off but on USB, it sleeps until PWR is pressed.

## Pinout

Every signal the core uses, from the board header (`board.h`).

| Signal | GPIO | Notes |
|---|---|---|
| LCD SCLK | 38 | SPI clock |
| LCD MOSI | 39 | SPI data |
| LCD CS | 21 | |
| LCD DC | 45 | |
| LCD RST | 40 | |
| LCD backlight | 46 | PWM, on at high level |
| Power latch | 2 | keeps the battery path on; driven high at boot |
| Battery ADC | 1 | cell voltage ÷ 3 |
| Charge status | 3 | low while charging |
| BOOT | 0 | to GND when pressed |
| PLUS | 4 | to GND when pressed |
| PWR | 5 | to GND when pressed |
| I2C SDA | 42 | codecs, touch and motion sensor share this bus |
| I2C SCL | 41 | |
| I2S MCLK | 8 | |
| I2S BCLK | 9 | |
| I2S WS | 10 | |
| I2S DOUT | 12 | to the ES8311 (speaker) |
| I2S DIN | 11 | from the ES7210 (microphones) |
| Amplifier enable | 7 | NS4150B |
| Touch reset | 47 | CST816 |

Other pins on the board, from the [Waveshare pinout](https://docs.waveshare.com/ESP32-S3-Touch-LCD-1.54#pinout-definition),
that the core doesn't use today: touch interrupt (GPIO48), motion sensor interrupt (GPIO6), microSD (GPIO13 to 18),
UART (GPIO43, 44) and USB (GPIO19, 20).

## Documents

| Document | Link |
|---|---|
| Waveshare docs (specs, pinout, demos) | <https://docs.waveshare.com/ESP32-S3-Touch-LCD-1.54> |
| Resources page | <https://docs.waveshare.com/ESP32-S3-Touch-LCD-1.54/Resources-And-Documents> |
| Schematic (PDF) | <https://files.waveshare.com/wiki/ESP32-S3-Touch-LCD-1.54/ESP32-S3-LCD-1.54-Schematic.pdf> |
| Demo code | <https://github.com/waveshareteam/ESP32-S3-Touch-LCD-1.54> |
| ESP32-S3 datasheet | <https://documentation.espressif.com/esp32-s3_datasheet_en.pdf> |
| ST7789V2 (screen) | <https://files.waveshare.com/wiki/common/ST7789V2.pdf> |
| CST816 (touch) | <https://files.waveshare.com/wiki/common/CST816S_Datasheet_EN.pdf> |
| ES8311 (speaker codec) | <https://files.waveshare.com/wiki/common/ES8311.DS.pdf> |
| ES7210 (microphone ADC) | <https://files.waveshare.com/wiki/common/ES7210-datasheet.pdf> |
| QMI8658 (motion sensor) | <https://files.waveshare.com/wiki/common/QMI8658C.pdf> |

## Where to buy

From Waveshare's official store: <https://www.waveshare.com/esp32-s3-lcd-1.54.htm>. Pick a variant with
"Touch" in the name.

## How to flash

**From the browser**, with nothing to install: see [Getting started](../../../docs/getting-started.md#1-flash-the-board).

**With esptool.** Connect the board with a data USB cable and write the full image (bootloader, partition table
and core) at offset 0:

```sh
esptool --chip esp32s3 write-flash 0 pockon-waveshare-154-<version>-full.bin
```

If no port shows up, hold BOOT while you power the board on, then try again. Waveshare's
[flashing page](https://docs.waveshare.com/ESP32-S3-Touch-LCD-1.54/Firmware-Flashing) shows the same thing with
their own tool.

Before writing over the factory firmware, you can keep a full copy of the flash:
`esptool --chip esp32s3 read-flash 0 0x1000000 backup.bin`. The copy holds the factory Wi-Fi settings and keys:
keep it to yourself.

**For developers.** Build with **ESP-IDF v6.1.1**
([installation guide](https://docs.espressif.com/projects/esp-idf/en/v6.1.1/esp32s3/get-started/index.html)) using
the build id `waveshare-154`. See [Adding a board](../../../docs/adding-a-board.md#5-build) for the build steps.

Flash layout (16 MB): two 4 MB slots for the core, so an update can roll back, and about 7.9 MB for plugins and
their assets.

## What works

| Feature | State |
|---|---|
| Screen, touch, every screen of the core | works |
| Talk (BOOT), hear the reply, calls | works |
| Battery level and charging | works |
| Motion gestures: shake, pick up to wake, face down | works (QMI8658) |
| Light sleep on battery with the screen off; wake by any button | works |
| Power off: on battery the latch drops; on USB the chip sleeps until PWR | works |
| Wi-Fi setup, updates with rollback, safe mode | works |
| Talking over the agent during a call (echo cancellation) | **no**: the echo reference would come back on the ES7210's third channel, which needs TDM, and TDM on the input broke the I2S clock. Interrupt by touch or a button instead. |
| microSD | not used by the core |
