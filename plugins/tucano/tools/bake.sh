#!/usr/bin/env bash
# Makes assets/flat.pack, glass.pack, fur.pack and plush.eye again, from tools/characters.json and Tucano's own pictures:
#   plugins/tucano/tools/bake.sh <a checkout of eduwxyz/tucano>        It takes ffmpeg and jq.
set -euo pipefail
felt=$(cd "$1/src/renderer/src/assets/felt" && pwd)
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -r "$work"' EXIT
cc -std=gnu11 -O2 -Wall -Wextra -Werror tools/bake.c shape.c glass.c packed.c -lm -o "$work/bake"
mkdir -p assets
# The eye of the plush in three sizes, one after another, each color times its alpha.
for size in 48:88 24:44 12:22; do
  ffmpeg -nostdin -loglevel error -i "$felt/../plush-eye.webp" -vf "format=gbrap,premultiply=inplace=1,scale=$size:flags=area,format=bgra" -f rawvideo -
done > assets/plush.eye
jq -r '.[] | [.id, .path, .eyes.x, .eyes.y, .eyes.spacing, .eyes.scale] | @tsv' tools/characters.json |
  { while IFS=$'\t' read -r id path x y spacing scale; do
    "$work/bake" flat "$id" "$path" "$x" "$y" "$spacing" "$scale" "$work/$id.flat"
    "$work/bake" glass "$id" "$path" "$x" "$y" "$spacing" "$scale" "$work/$id.glass" &
    (ffmpeg -nostdin -loglevel error -i "$felt/$id.webp" -f rawvideo -pix_fmt rgba "$work/$id.rgba"
      "$work/bake" fur "$id" "$path" "$work/$id.rgba" "$work/$id.fur") &
    while [ "$(jobs -rp | wc -l)" -ge 6 ]; do wait -n; done
  done; wait; }
for kind in flat glass fur; do "$work/bake" pack "assets/$kind.pack" "$work"/*."$kind"; done
