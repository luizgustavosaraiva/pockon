# Simulator

**English** · [Português](README.pt-BR.md)

The gadget on your computer, running **the real firmware core** (`gadget/src`: the screens, the apps, the sounds, the
link to the service). Only the board's part changes: [`pksim.c`](pksim.c) is the core's port for the computer, as
`bench/ui/main` is for the Waveshare. It is the same approach as other gadget SDKs: one portable core, a port per
board, and a desktop port for development and tests.

| Board | Simulator |
|---|---|
| Panel (ST7789, SPI) | A page in the browser, the same pixels at 2x or at real size |
| Touch | The mouse: click, hold and drag |
| Buttons | The buttons the board wires to the chip (BOOT; PLUS and PWR on the Waveshare 1.54, PWR held 2.5 s turns it off) |
| Speaker | The page plays the core's sounds (click once on the page to allow audio) |
| Wi-Fi | The computer's network, with a switch on the page |
| Battery | A slider and a "charging" box |
| NVS (flash) | Files in the state folder: pairing and settings survive a restart |
| HTTPS to the service | libcurl, to the service you choose |

The screen size, shape and buttons come from [`boards/*/board.json`](../boards/), the same files the boards use.

## Use

Needs a C compiler, Bun and the libcurl, cJSON, libqrencode and libopus headers (Debian/Ubuntu:
`libcurl4-openssl-dev libcjson-dev libqrencode-dev libopus-dev`; Arch: `curl cjson qrencode opus`).

```sh
sim/build.sh                                         # builds sim/build/libpksim.so
bun sim/host.ts                                      # open http://127.0.0.1:3399/
bun sim/host.ts --board spotpear-154-muma --server https://pockon.cubo.company
```

| Option | Default |
|---|---|
| `--board` | `waveshare-154` (an `id` from a `board.json`) |
| `--server` | `http://127.0.0.1:3000`, the service running on your computer ([service docs](../docs/service.md)) |
| `--state` | `~/.pockon-sim/<board>` |
| `--port` | `3399` |
| `--new` | with an empty `--state`: a gadget out of the box, with no Wi-Fi saved and the language still to be picked |
| `--headless` | no page, only the API |

`PKSIM_VERSION=0.0.1 sim/build.sh` makes the gadget say it runs that version (for update tests).

Run one simulator at a time per board: two on the same `--state` would share one gadget's token.

## The API (for tests and scripts)

| Call | Does |
|---|---|
| `GET /api/state` | Power, brightness, volume, Wi-Fi, battery, the link to the service (`cloud`) and the sounds played |
| `GET /api/screen.png` | The screen now |
| `POST /api/tap {x, y}` · `/api/swipe {x0, y0, x1, y1}` | A finger |
| `POST /api/button {name, ms?}` | `BOOT`, `PLUS` or `PWR`, held for `ms` (40 by default) |
| `POST /api/open {screen}` | Opens a screen by name (`home`, `settings`, `cloud`, `wifi`, `timer`…) |
| `POST /api/wifi {on, internet}` · `/api/battery {percent, charging}` | The world around it |
| `POST /api/advance {ms}` | Moves the gadget's clock forward (timers, the 2-minute find limit) |
| `POST /api/power-off` | As holding PWR |
| `POST /api/mic` (16-bit mono PCM, 24 kHz) | What the microphone hears in the next talk, instead of the page's |
| `POST /api/hold {x, y, ms, x1?, y1?}` | A finger held, then moved to `x1`, `y1` when given |
| `GET /api/voice.pcm` | What the gadget said last, in the same format |

## Test

[`test.ts`](test.ts) runs the simulator against the **real service** on a database made for the run, and goes through
every step a person does: out of the box the gadget asks the language; it registers, shows a code, the dashboard pairs it, finds it, and it stops by a
touch, a button, the dashboard's Stop and its 2-minute limit; without Wi-Fi the screen says why; it updates from a fake GitHub release,
refuses a file whose hash does not match and goes back by itself from a version that does not start
([updates](../docs/updates.md)); removed from the account it has no owner at once. CI runs it on every push.

```sh
sim/build.sh && bun sim/test.ts [--board spotpear-154-muma]
```

It needs a Postgres, like the service's tests (`TEST_DATABASE_URL`, default the local one in the
[service docs](../docs/service.md)). Screenshots go to `sim/out/<board>/`.

## Restarting and updating

A restart is a new process, as on the board: `host.ts` watches the gadget's process and starts it again when it asks
(after an update). The new version is a file in the state folder, and `pksim.c` does the bootloader's part: a new
image starts on trial, and one that restarts before confirming, or starts with `PKSIM-BROKEN`, is dropped for the one
before.

## What it does not cover

The drivers (panel, touch controller, codec), sleep, power use and real timing. Those are tested on the board
([`bench/`](../bench/)).
