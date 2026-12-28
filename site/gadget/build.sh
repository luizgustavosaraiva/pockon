#!/bin/bash
# The gadget's screens for the web page: site/gadget/pockon.wasm, kept in the repository. Needs Docker (or podman): the
# compiler and its small C library come in WebAssembly's own image, by its digest, so everyone builds the same file.
set -euo pipefail
cd "$(dirname "$0")/../.."
image=ghcr.io/webassembly/wasi-sdk@sha256:0a1e96c278f235f8c93ec53da49d3267c44dcea4125c956e438e56fbaf19304b
core=(ui gfx ui_assets text text_table wifi drain notices plugins sha256 boot)
docker run --rm -u "$(id -u):$(id -g)" -v "$PWD:/src" -w /src "$image" /opt/wasi-sdk/bin/clang --target=wasm32-wasip1 -mexec-model=reactor \
  -std=gnu11 -Oz -flto -DT_AREA=1 -Igadget/include $(printf "gadget/src/%s.c " "${core[@]}") site/gadget/web.c -Wl,--strip-all -o site/gadget/pockon.wasm
