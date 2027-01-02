#!/bin/bash
# Builds the simulator: the real core (gadget/src) and sim/pksim.c, its port for the computer, into one library,
# sim/build/libpksim.so, that host.ts loads. Needs a C compiler and the libcurl, libcjson, libqrencode, libopus and libcrypto headers
# (Debian/Ubuntu: libcurl4-openssl-dev libcjson-dev libqrencode-dev libopus-dev libssl-dev; Arch: curl cjson qrencode opus openssl).
# PKSIM_VERSION=0.0.1 sim/build.sh makes the gadget say it runs that version.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
core="$here/../gadget"
out="$here/build"
mkdir -p "$out"
version=()
[ -n "${PKSIM_VERSION:-}" ] && version=("-DPKSIM_VERSION=\"$PKSIM_VERSION\"")
cc -std=gnu11 "${version[@]}" -O2 -g -fPIC -shared -Wall -Wextra -Werror -DPK_SIM_TEXTS -D_GNU_SOURCE \
  -DLUA_32BITS=1 -DLUAI_MAXCCALLS=60 -I"$core/include" -I"$core/lua" $(pkg-config --cflags libcurl libcjson libqrencode opus libcrypto) \
  "$core"/src/*.c "$core"/lua/*.c "$here/pksim.c" \
  $(pkg-config --libs libcurl libcjson libqrencode opus libcrypto) -lm -lpthread -ldl -o "$out/libpksim.so"
echo "$out/libpksim.so"
