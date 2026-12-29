# Debug and release builds

**English** · [Português](debug.pt-BR.md)

A Pockon can be driven entirely over its USB cable: screenshots, opening any screen, taps, drags (scrolling lists,
swiping the Home pages), the + and − buttons, toggles, the physical buttons, and reading which screen is shown. That
is how a developer, or an agent working with one, checks every screen on the real board without touching it.

Only a **debug** build has this. The **release** builds, the ones people install, leave it out.

## Which build is which

| | Debug | Release |
|---|---|---|
| Who gets it | Whoever builds the firmware on a computer (`idf.py build`) | Everyone, from a tag's GitHub Release and the updates over the internet |
| Chosen by | The default: `POCKON_BUILD` unset or `debug` | `POCKON_BUILD=release` (`.github/workflows/release.yml` sets it) |
| Version | The next one in development: `0.2.1-dev` after `v0.2.0` | The tag's (`v0.2.0` → `0.2.0`) |
| USB console | Commands below | None: the port only prints the log |
| Waveshare, measured | 81,287 bytes of free internal RAM at start | 88,143 bytes (6.9 KB more), 5 KB less code |

There is no switch on the gadget and no setting: a gadget with a release cannot be turned into a debug one without
flashing it by cable, so no one plugging a cable into someone's gadget can drive it or see its screen. A developer who
wants a debug build on a gadget that runs a release flashes their own build, which they do by cable anyway.

To build a release on a computer (to measure it, for example): `POCKON_BUILD=release idf.py fullclean build`. Going
back: `idf.py fullclean build`. The build type is read when the project is configured, so changing it needs the clean.

Versions move together: a debug build is always one patch ahead of the latest release (`0.2.1-dev` after `v0.2.0`,
read from git's tags), so it is not offered that release, and it is offered the next one (`0.2.1`) when it comes out.
Installing it replaces the debug build with a release ([updates](updates.md)).

## The console

One command a line on the USB serial port (115200, any terminal), one answer each. The answer comes after the frame
the command caused is on the panel, so a screenshot right after shows it.

| Command | Does | Answer |
|---|---|---|
| `shot` | Sends what the panel shows | `SHOT 466 466`, the RGB565 pixels in base64 lines, `SHOT END` |
| `open <screen>` | Opens a screen by name: `home`, `apps`, `app-style`, `settings`, `wifi`, `wifi-add`, `brightness`, `volume`, `screen-time`, `auto-off`, `cloud`, `update`, `about`, `power`, `stopwatch`, `timer`, `pomodoro`, `notices`, `assistant`, `plugins`, or a plugin's by its id (`dice`) | `OK open` or `ERR no screen <name>` |
| `tap <x> <y>` | A short touch at that pixel (0 to 239) | `OK tap` |
| `drag <x1> <y1> <x2> <y2> [ms]` | A finger moved from one point to another in `ms` (300 by default, 30 to 5000) | `OK drag` |
| `press home` / `press back` | Goes Home, or back (PWR's short press) | `OK press` |
| `press plus [ms]` / `press boot [ms]` | The buttons that move through the screens; 600 ms or more is a hold | `OK press` |
| `battery` | Where the battery went since the cable last came off ([Saving power](power.md#where-the-battery-goes)) | a line for each 5%, then `OK battery` |
| `perf` | What the screen cost since the last `perf`: pictures a second, the time of each, and how much of the time the main loop was at work (waiting for the touch chip and the panel counts too) | a line, then `OK perf` |
| `mem [all]` | The free memory now; with `all`, what each step of the start took and the tasks' stacks ([Memory](memory.md#measuring)) | `MEM` lines, then `OK mem` |
| `strip <rows>` | Draws the picture in strips of that many rows until the gadget restarts | `OK strip <rows>` |
| `server http://192.168.1.10:8765` | Links the gadget to another service, such as one running on your computer. It asks for a new code there; `server default` forgets it, or goes back to your build's own, and asks again | `OK server` |
| `remote` | Lets a computer in over the Wi-Fi, until the gadget restarts (below) | `OK remote <address> <port> <code>` |
| `state` | Which screen is shown and whether it is lit | `STATE settings on 466x466` (`on`, `dim` or `off`) |

Touches and buttons go the same way as real ones: with the screen off the first one only lights it, a touch stops the
ringing, and the screen time starts again. One difference on the Waveshare: its touch chip has no interrupt, so a real
finger on a dark screen is not read; the console's tap is, as the core's rules say.

## Without the cable

For a gadget that has to be somewhere else, such as beside the router. With the cable on, `remote` starts to listen and
gives a code, a new one each time the gadget starts. Then take the cable off and use the same tool with
`--port tcp:<address>:<port>:<code>`. Only debug builds have it, only the cable turns it on, one computer gets in at a time,
and five wrong codes end it. What goes through is not encrypted: use it on your own network. Pictures go packed: 60 KB for a
round screen that took 434 KB.

## The tool

`bench/tools/pockon.py` sends the commands and waits for each answer. Each argument is a command, or several split by
`;`:

```sh
python3 bench/tools/pockon.py "open settings; scroll down; shot settings.png 2; tap 120 150; state"
```

Besides the console's commands it has `shot <file> [scale]` (PNG, scale 2 doubles the pixels), `scroll up|down`,
`swipe left|right`, `edge up|down` and `wait <ms>`. `--port` picks another port (default `/dev/ttyACM0`). `bench/tools/screenshot.py`
takes only a screenshot.

The positions to tap are in the design system's screens (`design/export/screens/`, 240×240; `design/export/round/`, 466×466) and in the simulator
(`sim/`), which shows the same screens in a browser.

## Adding a board

A board's firmware gets the console the same way: build it only when `POCKON_DEBUG` is 1, read lines from the USB
port, and turn each into `pk_ui_open`, `pk_ui_touch`, `pk_ui_button`, `pk_ui_screen_name` and `pk_ui_screen_state`
(see `bench/ui/main/main.c`, "debug console").
