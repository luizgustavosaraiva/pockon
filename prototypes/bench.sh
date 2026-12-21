#!/usr/bin/env bash
# Full benchmark: each server with 200 gadgets for 120 s and with 1000 gadgets for 90 s.
cd "$(dirname "$0")"
for n in 200 1000; do
  secs=120; [ "$n" = 1000 ] && secs=90
  for kind in ts go; do
    echo "== $kind $n gadgets"
    ./run.sh "$kind" "$n" "$secs" 2>&1 | grep '^{'
  done
done
