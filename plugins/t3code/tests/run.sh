#!/usr/bin/env bash
# The plugin's tests on the computer: tests/run.sh [out dir] [frames]. The pictures of every screen go to <out>/<shape>-<language>.
set -euo pipefail
cd "$(dirname "$0")/../../.."
out=${1:-plugins/t3code/build/tests}
mkdir -p "$out"
find "$out" -name "*.ppm" -delete
python3 - "$out" <<'P'
import json, sys
for lang in ("en", "pt-BR"):
    texts = json.load(open(f"plugins/t3code/translations/{lang}.json"))
    open(f"{sys.argv[1]}/{lang}.bin", "wb").write(b"".join(k.encode() + b"\0" + v.encode() + b"\0" for k, v in texts.items()))
P
core=(gadget/src/{ui,gfx,ui_assets,text,text_table,wifi,drain,notices,plugins,sha256}.c)
flags=(-std=gnu11 -O1 -g -Wall -Wextra -Werror -Igadget/include)
code=("${core[@]}" plugins/t3code/*.c plugins/t3code/tests/film.c -lm)
cc "${flags[@]}" -fsanitize=address,undefined -fno-sanitize-recover=undefined "${code[@]}" -o "$out/film" & sanitized=$!
# The C library's own checks see what the sanitizers do not, and do not work beside them.
cc "${flags[@]}" -U_FORTIFY_SOURCE -D_FORTIFY_SOURCE=3 "${code[@]}" -o "$out/film-fortified"
wait $sanitized
export ASAN_OPTIONS=detect_leaks=0
jobs=()
for shape in square round; do
  for language in pt-BR en; do
    mkdir -p "$out/$shape-$language"
    "$out/film" "$out/$shape-$language" "$shape" "$language" "$out/en.bin" "$out/pt-BR.bin" ${2:+"$2"} & jobs+=($!)
  done
done
mkdir -p "$out/fortified"
"$out/film-fortified" "$out/fortified" round pt-BR "$out/en.bin" "$out/pt-BR.bin" & jobs+=($!)
failed=0
for job in "${jobs[@]}"; do wait "$job" || failed=1; done
exit $failed
