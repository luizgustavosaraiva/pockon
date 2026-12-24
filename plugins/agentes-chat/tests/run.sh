#!/usr/bin/env bash
# The plugin's tests on the computer: tests/run.sh [out dir] [frames]. The pictures of every screen go to <out>/<shape>-<language>.
set -euo pipefail
cd "$(dirname "$0")/../../.."
out=${1:-plugins/agentes-chat/build/tests}
mkdir -p "$out"
python3 - "$out" <<'P'
import json, sys
for lang in ("en", "pt-BR"):
    texts = json.load(open(f"plugins/agentes-chat/translations/{lang}.json"))
    open(f"{sys.argv[1]}/{lang}.bin", "wb").write(b"".join(k.encode() + b"\0" + v.encode() + b"\0" for k, v in texts.items()))
P
core=(gadget/src/{ui,gfx,ui_assets,text,text_table,wifi,drain,plugins,sha256}.c)
cc -std=gnu11 -O1 -g -fsanitize=address,undefined -fno-sanitize-recover=undefined -Wall -Wextra -Werror -Igadget/include \
  "${core[@]}" plugins/agentes-chat/*.c plugins/agentes-chat/tests/film.c -lm -o "$out/film"
export ASAN_OPTIONS=detect_leaks=0
jobs=()
for shape in square round; do
  for language in pt-BR en; do
    mkdir -p "$out/$shape-$language"
    "$out/film" "$out/$shape-$language" "$shape" "$language" "$out/en.bin" "$out/pt-BR.bin" ${2:+"$2"} & jobs+=($!)
  done
done
failed=0
for job in "${jobs[@]}"; do wait "$job" || failed=1; done
exit $failed
