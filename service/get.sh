#!/bin/sh
# get.sh <sha256> <address> <file>: a big download for the Dockerfile. When the connection falls it goes on from where it
# stopped, and only a file with the right checksum is kept. `ADD` gives up at the first fall.
set -eu
sum=$1 url=$2 file=$3 tries=0
until curl -fsSL --connect-timeout 20 --speed-limit 1024 --speed-time 30 -C - -o "$file" "$url"; do
  tries=$((tries + 1))
  [ "$tries" -lt "${TRIES:-12}" ] || { echo "get: gave up after $tries falls: $url" >&2; exit 1; }
  echo "get: the connection fell ($tries), going on from $(wc -c < "$file" 2>/dev/null || echo 0) bytes" >&2
  sleep "${WAIT:-3}"
done
echo "$sum  $file" | sha256sum -c -
