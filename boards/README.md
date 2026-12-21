# Boards

**English** · [Português](README.pt-BR.md)

A **board** is the description of one piece of hardware: its pins, screen, buttons and sensors. The core is built
once per board, so each board gets its own firmware binary. The board's name is written inside the binary, and an
update refuses a binary built for another board.

The core itself doesn't know which board it runs on. It sees only what the board offers: the screen size and
density, touch, which buttons exist, whether there is a motion sensor. Fonts, layouts and touch targets (at least
7 mm) come from those numbers, with nothing set by hand per board.

## Folder layout

```
boards/
└── <maker>/
    └── <model>/
        ├── README.md         specs, pinout, documents, where to buy, how to flash, what works
        ├── README.pt-BR.md   the same in Portuguese
        └── board.json        the machine-readable spec (schemas/board.schema.json)
```

- `<maker>` and `<model>` are lowercase, from the maker's own product name.
- `board.json` has the **build id** (`id`): the short name the core build uses for this board and writes into the
  binary.
- The pin header the core is built with lives next to the core code. See [Adding a board](../docs/adding-a-board.md).

## Supported boards

| Maker | Model | Build id | Chip | Screen | Touch | Audio | Motion sensor | Battery | Status |
|---|---|---|---|---|---|---|---|---|---|
| Waveshare | [ESP32-S3-LCD-1.54](waveshare/esp32-s3-lcd-1.54/README.md) (touch version) | `waveshare-154` | ESP32-S3, 16 MB flash, 8 MB PSRAM | 1.54" ST7789, 240 × 240, 8.66 px/mm | CST816 | ES8311 + NS4150B out, ES7210 with 2 mics in | QMI8658 | 3.7 V Li-ion, MX1.25 | supported, **reference board** |
| Spotpear | [ESP32-S3-AI-1.54-MUMA](spotpear/esp32-s3-ai-1.54-muma/README.md) (touch version) | `spotpear-154-muma` | ESP32-S3, 16 MB flash, 8 MB PSRAM | 1.54" ST7789, 240 × 240, 8.66 px/mm | CST816 | ES8311 + NS4150B out and in, with echo reference | none | Li-ion, not included | supported |
| Waveshare | [ESP32-S3-Touch-AMOLED-1.75C](waveshare/esp32-s3-touch-amoled-1.75c/README.md) | `waveshare-amoled-175c` | ESP32-S3R8, 32 MB flash, 8 MB PSRAM | 1.75" round AMOLED, CO5300, 466 × 466, 10.48 px/mm | CST9217 | ES8311 out, ES7210 with 2 mics in | QMI8658 | 3.7 V Li-ion, MX1.25, AXP2101 | experimental |

Status:

| Status | Meaning |
|---|---|
| supported | passes the whole on-device checklist and gets every core release |
| experimental | builds and boots; part of the checklist still fails or wasn't run |
| planned | someone is working on it; no binary yet |

## Differences that matter

| | Waveshare | Spotpear muma |
|---|---|---|
| Buttons the core reads | BOOT, PLUS, PWR | BOOT only (PWR cuts the power) |
| Power off | hold PWR 3 s, or Settings | Settings |
| Motion gestures | yes | no |
| Talking over the agent during a call | no (no echo reference) | yes |

## Add a board

See [Adding a board](../docs/adding-a-board.md). Today the core needs an ESP32-S3 with 8 MB of PSRAM and 16 MB of
flash, a touch screen, a speaker and a microphone.
