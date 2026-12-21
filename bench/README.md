# Plugin bench on the gadget

Measures, on a real ESP32-S3 (Waveshare 1.54, 8 MB of PSRAM, 16 MB of flash), the same workload in two places:

- **in the firmware:** compiled in, with the code in flash. In speed it is the equivalent of a plugin run
  straight from flash (both go through the same instruction cache).
- **ELF in PSRAM:** compiled separately (`plugin-elf/`) and loaded by `espressif/elf_loader`.

Two workloads: drawing a 240x240 frame (memory) and a table-driven CRC (CPU). Each one without and with
memory traffic on the other core, simulating screen and audio. The checksums must match.

Run: `cd plugin-elf && idf.py build`, then `cd ../plugin && idf.py -p /dev/ttyACM0 flash` and read the
`BENCH` lines on serial. This replaces the Charm firmware; to go back, flash the Charm again (the NVS stays).

## Screens (bench/ui)

The design system's screens running on the gadget: the boot, Home with the clock, two app pages, Settings with
scrolling, Wi-Fi, Brightness, Volume, About, Power off, Stopwatch, Timer, Pomodoro, Notices and the apps still to come.
Everything is drawn by `gadget/src/ui.c` from the same sources as the previews in `design/` (the C assets come from
`python3 design/c_export.py`). Only the rows that changed are sent to the panel.

- **Buttons:** PWR goes back, held 2.5 s turns off; BOOT goes Home.
- **Touch:** tap, swipe sideways between Home and the app pages, swipe right to go back, drag to scroll.
- **Wi-Fi:** remembers up to 5 networks and tries them in turn, newest first (a gadget that ran the Charm brings its
  networks once), and sets the clock from the internet, in Brasília time. Wi-Fi › a saved network shows it and can
  forget it.
- **Adding a network:** Wi-Fi › Adicionar rede opens the gadget's own network (`Pockon-XXXX`, a new password each
  time) and shows a QR code that joins a phone to it. The phone opens the setup page by itself (every name resolves
  to the gadget, and unknown addresses redirect to it), lists the networks around, and sends the one chosen; the
  gadget tries it and shows the result on both screens. Only a network that connected is saved. Leaving the screen
  closes the gadget's network.
- **Painel:** Settings › Painel links the gadget to the dashboard ([service](../docs/service.md)): it registers itself,
  shows a 6-digit code to type into the dashboard, then "Ligado ao painel" with the owner. Its status (battery, Wi-Fi,
  version) goes to the service every minute over HTTPS, with the TLS buffers in PSRAM.
- **Measured:** a new screen takes about 4.5 ms to draw and 25 ms to send; 85 KB of internal RAM stay free with Wi-Fi
  connected. (The 140 KB written here before was taken before Wi-Fi had started.)

- **Sounds:** a short click on every tap that does something ("Cliques" in Settings turns it off), a tone at the new
  volume while changing it, and the boot tones when a timer rings. The codec stays on while sounds come close together
  and turns off 3 s after the last, so a click is never cut.
- **Long texts:** a value that does not fit is cut with "…" and the label keeps its words; the Wi-Fi screen shows the
  network's name whole, on its own line.
- **Only changed rows are sent:** each row's fingerprint (2 KB in internal RAM) is compared with the last frame's.

Run: `cd ui && idf.py -p /dev/ttyACM0 flash`. On the computer, `gadget/tests/render_ui.c` draws the same screens to
PPM files.

**Screenshots over USB:** `python tools/screenshot.py --scale 2 --open wifi shot.png` (with the ESP-IDF Python, which
has pyserial) opens a screen and saves what the gadget shows. Without `--open` it takes the screen as it is. The
gadget answers `shot` and `open <screen>` on its USB serial port.

## Other benches

- `rust/`: the same plugins in Rust (`./build.sh`), packed into an ELF by `plugin-rust/`
  (`idf.py -B build-<name> -DRUST_LIB=$PWD/../rust/out/libplugin_<name>.a build`).
- `plugin/` takes another plugin with `-DPLUGIN_ELF=<path>`; `common/sdkconfig.o2` turns on `-O2`.
- `network/`: core + client plugin over the Wi-Fi network, against the TypeScript service on port 8765 of the
  machine that runs it (its firewall must let that port in from the local network). Uses the network the Charm saved
  in NVS. The service address is required at build time, so no local address lives in the code:
  `idf.py -DSERVERS='"192.168.1.10"' build`, with your machine's address in place of the example. Give several
  addresses (for example cable and Wi-Fi) as `-DSERVERS='"192.168.1.10", "10.0.0.5"'`: the gadget uses the one on the
  subnet it joined. Without `SERVERS` the build stops with an error that says this. `-DPORT=` and `-DTALKS=` are
  optional.
  The plugin is not in the firmware: it lives in the `plugin` partition (0xF00000, 1 MB). Pack and flash only the plugin:
  `tools/pack.py <plugin.app.elf> "<client>" plugin.bin` and
  `python -m esptool --chip esp32s3 -p /dev/ttyACM0 write-flash 0xF00000 plugin.bin`.

## Boot screen (`bench/boot`)

The core's boot screen ([`gadget/src/boot.c`](../gadget/src/boot.c), see
[Brand](../docs/brand.md#boot-screen-and-sound)) on the Waveshare ESP32-S3-LCD-1.54: the logo lights up and the three
tones play, all computed on the gadget, nothing stored as video. The logo then stays on screen: holding PWR for 2.5 s plays
the power-off screen and puts the gadget to sleep, and a press on PWR turns it on again. Build and flash with `idf.py build flash` in
`bench/boot`; the serial lines starting with `BOOT ` give the timing.

Measured on the Waveshare (2026-12-20, `-O2`, SPI at 40 MHz):

| What | Time |
|---|---|
| Pixels of one update (one grid row, 240 × 12 px) | 33–57 µs |
| Pixels plus sending them to the panel | 1.35–1.40 ms |
| Each step against its planned moment | 7–15 µs late |
| Synthesis of the 2 s of sound | 8.6 ms of CPU in total |

Drawing on the gadget costs far less than playing a video would: no frames stored in flash, no decoding, and the
pixels are always exact.
