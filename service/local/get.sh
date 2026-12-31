#!/bin/sh
# get.sh <folder>: tinyasr and its models, at the version Pockon was measured with (docs/voice.md). The package on crates.io is older
# and does not read these models. Git checks every file against the commit. To update: the commit, then the measurement again.
set -eu
commit=c2e03f26442ab2e4b9e14c3919a85eede2f86d84 tries=0
git init -q "$1" && cd "$1"
git remote add origin https://github.com/dkaraush/tinyasr.git 2>/dev/null || true
git config remote.origin.promisor true && git config remote.origin.partialclonefilter blob:none
git sparse-checkout set --no-cone /Cargo.toml /LICENSE /README.md /src/ /include/ /models/en-es-it-pt.tzf.gz /models/fr-de.tzf.gz /models/silero_vad.onnx.gz
until git fetch -q --depth 1 --filter=blob:none origin "$commit" && git checkout -q --detach "$commit"; do
  tries=$((tries + 1))
  [ "$tries" -lt 6 ] || { echo "get: gave up on tinyasr" >&2; exit 1; }
  sleep 3
done
for m in en-es-it-pt.tzf fr-de.tzf silero_vad.onnx; do gzip -dc "models/$m.gz" > "models/$m"; done
