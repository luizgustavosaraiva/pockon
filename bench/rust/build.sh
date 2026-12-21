#!/usr/bin/env bash
# Builds the Rust plugins for the ESP32-S3: rustc emits the assembly and the Espressif assembler (GNU as) assembles
# the object. It goes this way because Xtensa LLVM doesn't write the literal tables (.xt.lit), and without them the
# linker refuses the plugin (-shared) the ELF loader expects. Output: out/libplugin_<name>.a
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$HOME/.cargo/bin:$PATH"
# The toolchain from espup: its export file (espup writes ~/export-esp.sh; the CI action sets ESPUP_EXPORT_FILE).
export_file="${ESPUP_EXPORT_FILE:-$HOME/export-esp.sh}"
if [ -f "$export_file" ]; then . "$export_file"; fi
mkdir -p out
for name in workload client; do
  cargo rustc -q -p "plugin_$name" --release -- --emit="asm=out/plugin_$name.s"
  xtensa-esp32s3-elf-as "out/plugin_$name.s" -o "out/plugin_$name.o"
  if xtensa-esp-elf-nm -u "out/plugin_$name.o" | grep -q .; then
    echo "plugin_$name needs outside symbols:" >&2; xtensa-esp-elf-nm -u "out/plugin_$name.o" >&2; exit 1
  fi
  rm -f "out/libplugin_$name.a"
  xtensa-esp-elf-ar rcs "out/libplugin_$name.a" "out/plugin_$name.o"
  echo "out/libplugin_$name.a"
done
