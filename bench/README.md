# Plugin bench on the gadget

Measures, on a real ESP32-S3 (Waveshare 1.54, 8 MB of PSRAM, 16 MB of flash), the same workload in two places:

- **in the firmware:** compiled in, with the code in flash. In speed it is the equivalent of a plugin run
  straight from flash (both go through the same instruction cache).
- **ELF in PSRAM:** compiled separately (`plugin-elf/`) and loaded by `espressif/elf_loader`.

Two workloads: drawing a 240x240 frame (memory) and a table-driven CRC (CPU). Each one without and with
memory traffic on the other core, simulating screen and audio. The checksums must match.

Run: `cd plugin-elf && idf.py build`, then `cd ../plugin && idf.py -p /dev/ttyACM0 flash` and read the
`BENCH` lines on serial. This replaces the Charm firmware; to go back, flash the Charm again (the NVS stays).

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
