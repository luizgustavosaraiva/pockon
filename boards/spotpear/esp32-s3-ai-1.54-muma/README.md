# Spotpear ESP32-S3-AI-1.54-MUMA

**English** · [Português](README.pt-BR.md)

A small, cheap board with the same screen size as the reference board. It has touch, one codec for the speaker and
the microphone, and only the BOOT button reaches the chip. Its PWR button cuts the power directly, so the core runs
everything by touch. It has no motion sensor.

Spotpear sells it as "ESP32-S3 AI 1.54 inch LCD Display TouchScreen N16R8 muma" (model ESP32-S3-AI-1.54-MUMA).

| | |
|---|---|
| Build id | `spotpear-154-muma` |
| Status | supported |
| Machine-readable spec | [`board.json`](board.json) |
| Photo | [product photo on spotpear.com](https://cdn-static.spotpear.com/uploads/picture/product/esp32/ESP32-S3-AI-1.54-MUMA/0%E9%A6%96%E5%9B%BE1-ESP32-S3-AI-1.54-MUMA-01-1.jpg) |

> **Buy the touch version.** The board comes in white (W) and black (B), with and without touch. The core needs
> touch, so pick **sp-esp32-s3-1.54-muma-W-Touch** or **sp-esp32-s3-1.54-muma-B-Touch**. None of these include a
> battery.

## Specs

| Part | Value | Source |
|---|---|---|
| Chip | ESP32-S3 (N16R8), Wi-Fi 2.4 GHz | Spotpear store page, schematic |
| Flash | 16 MB | board header, product name (N16R8) |
| PSRAM | 8 MB, octal | board header, product name (N16R8) |
| Screen | 1.54" LCD, 240 × 240, ST7789 over SPI at 40 MHz | Spotpear wiki, board header |
| Active area | 27.72 mm wide (to confirm against a Spotpear panel datasheet) | board header |
| Density | 8.66 px/mm, so a 7 mm touch target is at least 61 px | computed from the two lines above |
| Touch | CST816, on its own I2C pins | Spotpear wiki, board header |
| Speaker | ES8311 codec → NS4150B amplifier → speaker | schematic, board header |
| Microphone | through the same ES8311; number of microphones to confirm | board header |
| Echo cancellation | yes: the ES8311 returns its own output on the right I2S channel | board header |
| Motion sensor | none | board header |
| Battery | not included (400 mAh in the 1.54-PCBA-BIG-KIT); connector to confirm | Spotpear store page |
| Charging | over USB; red light while charging; charger chip to confirm; charge status on GPIO41 (high while charging) | Spotpear wiki, board header |
| Battery reading | ADC on GPIO1, cell voltage divided by 2 | board header |
| Buttons | BOOT (read by the core), PWR (cuts the power, not read) | board header, Spotpear wiki |
| USB | the chip's own USB Serial/JTAG: flashing and serial console; connector type to confirm | firmware config |
| Other | microSD slot (not used by the core) | Spotpear wiki |

## Buttons

| Button | GPIO | What it does |
|---|---|---|
| BOOT | 0 | hold to talk; two quick presses call the agent; hold to end a call; wakes the board when it is off on USB |
| PWR | none | switches the board's power in hardware. The core never reads it, and no screen depends on it. |

There is no PLUS button. Everything PLUS and PWR do on the reference board is done by touch here: swipe to change
agent, swipe down or right to go back, hold the clock to open Settings, and **Settings › Power off** to turn the
board off.

## Pinout

Every signal the core uses, from the board header (`board.h`). The screen and touch pins match the
[Spotpear wiki](https://spotpear.com/wiki/ESP32-S3-AI-1.54-inch-LCD-Display-TouchScreen-N16R8-muma-DeepSeek.html).

| Signal | GPIO | Notes |
|---|---|---|
| LCD SCLK | 4 | SPI clock |
| LCD MOSI | 2 | SPI data |
| LCD CS | 5 | |
| LCD DC | 47 | |
| LCD RST | 38 | |
| LCD backlight | 42 | PWM, on at **low** level |
| Power latch | 3 | keeps the board on when it runs on battery |
| Battery ADC | 1 | cell voltage ÷ 2 |
| Charge status | 41 | high while charging |
| BOOT | 0 | to GND when pressed |
| I2C SDA | 15 | ES8311 |
| I2C SCL | 14 | |
| I2S MCLK | 16 | |
| I2S BCLK | 9 | |
| I2S WS | 45 | |
| I2S DOUT | 8 | to the ES8311 |
| I2S DIN | 10 | from the ES8311 (microphone left, echo reference right) |
| Amplifier enable | 46 | NS4150B |
| Touch SDA | 11 | CST816, own bus |
| Touch SCL | 7 | |
| Touch reset | 6 | |
| Touch interrupt | 12 | |

The Spotpear wiki also lists the microSD pins (D3 GPIO13, CMD GPIO18, CLK GPIO17, D0 GPIO21), not used by the
core.

## Documents

| Document | Link |
|---|---|
| Spotpear wiki (pins, firmware, tools) | <https://spotpear.com/wiki/ESP32-S3-AI-1.54-inch-LCD-Display-TouchScreen-N16R8-muma-DeepSeek.html> |
| Schematic V2 (PDF) | <https://cdn-static.spotpear.com/uploads/picture/learn/ESP32/esp32-s3-1.54-muma/ESP32-1.54inch-AI-V2.pdf> |
| Schematic V1 (PDF) | <http://cdn.static.spotpear.cn/uploads/picture/learn/ESP32/sp-esp32-s3-1.54-muma-W/ESP32-1.54inch-AI.pdf> |
| 3D model (STEP) | <https://cdn-static.spotpear.com/uploads/picture/learn/ESP32/sp-esp32-s3-1.54-muma-W/ESP32-1.54inch-AI.step> |
| ST7789 (screen) | <http://cdn.static.spotpear.cn/uploads/picture/learn/ESP32/sp-esp32-s3-1.54-muma-W/ST7789.pdf> |
| CST816 (touch, linked from the Spotpear wiki) | <https://files.waveshare.com/wiki/common/CST816S_Datasheet_EN.pdf> |
| ES8311 (codec) | <https://files.waveshare.com/wiki/common/ES8311.DS.pdf> |
| ESP32-S3 datasheet | <https://documentation.espressif.com/esp32-s3_datasheet_en.pdf> |

## Where to buy

From Spotpear's official store:
<https://spotpear.com/index.php/shop/ESP32-S3-AI-1.54-inch-LCD-Display-TouchScreen-N16R8-muma-DeepSeek.html>.
Pick a variant with "Touch" in the name.

## How to flash

**From the browser.** The install page writes the core and, if you want, a plugin over USB from Chrome or Edge.
The page is not published yet.

**With esptool.** Connect the board with a data USB cable and write the full image (bootloader, partition table
and core) at offset 0:

```sh
esptool --chip esp32s3 write-flash 0 <full-image>.bin
```

If no port shows up, hold BOOT while you power the board on, then try again.

The board ships with Spotpear's own firmware. Before writing over it, keep a full copy of the flash:
`esptool --chip esp32s3 read-flash 0 0x1000000 backup.bin`. The copy holds the factory Wi-Fi settings and keys:
keep it to yourself. Spotpear's wiki also offers its factory firmware for download.

**For developers.** Build with **ESP-IDF v6.1.1**
([installation guide](https://docs.espressif.com/projects/esp-idf/en/v6.1.1/esp32s3/get-started/index.html)) using
the build id `spotpear-154-muma`. See [Adding a board](../../../docs/adding-a-board.md#5-build) for the build steps.

Flash layout (16 MB): two 4 MB slots for the core, so an update can roll back, and about 7.9 MB for plugins and
their assets.

## What works

Tested on two boards: screen, touch, talking with BOOT and hearing the reply, battery and charging (also off USB),
Wi-Fi setup (portal and cable), pairing, conversation, screenshots, flashing from scratch with the install page and
updates over Wi-Fi.

| Feature | State |
|---|---|
| Screen, touch, every screen of the core | works, all by touch |
| Talk (BOOT), hear the reply, calls | works |
| Talking over the agent during a call (echo cancellation) | works: the ES8311 gives the echo reference |
| Battery level and charging | works |
| Light sleep on battery with the screen off; wake by BOOT | works |
| Power off | from Settings. On battery the latch drops; on USB the chip sleeps until BOOT is pressed. |
| Wi-Fi setup, updates over Wi-Fi | works |
| Rollback of a broken update, plugin safe mode | to confirm on this board (tested on the reference board) |
| Motion gestures (shake, pick up, face down) | **no**: the board has no motion sensor, and the core hides the features that need one. |
| PLUS and PWR shortcuts | **no**: not on this board, the same actions are on touch |
| microSD | not used by the core |
