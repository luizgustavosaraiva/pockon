#!/usr/bin/env bash
# Runs a prototype under load and measures the server memory and CPU. Usage: ./run.sh ts|hono|go <gadgets> <seconds>
set -euo pipefail
export LC_ALL=C
cd "$(dirname "$0")"
kind=$1; n=${2:-200}; secs=${3:-120}
export PGPASSWORD=proto
psql -h 127.0.0.1 -p 55432 -U postgres -d pockit -qc "truncate notices, utterances, gadgets cascade"
case $kind in
  ts) bun ts/server.ts & port=8101 ;;
  hono) bun ts-hono/server.ts & port=8103 ;;
  go) ./go/server & port=8102 ;;
esac
pid=$!
samples=$(mktemp)
trap 'kill $pid 2>/dev/null; rm -f "$samples"' EXIT
until ! kill -0 $pid 2>/dev/null || curl -s "127.0.0.1:$port/" >/dev/null 2>&1 || curl -s -o /dev/null -w '%{http_code}' "127.0.0.1:$port/gadget" 2>/dev/null | grep -q .; do sleep 0.2; done
kill -0 $pid 2>/dev/null || { echo "the $kind server did not start" >&2; exit 1; }
hz=$(getconf CLK_TCK); t0=$(awk '{print $14+$15}' /proc/$pid/stat); start=$(date +%s.%N); peak=0
( while kill -0 $pid 2>/dev/null; do r=$(awk '/VmRSS/{print $2}' /proc/$pid/status); echo "$r"; sleep 1; done ) > "$samples" &
sampler=$!
if [ "${PROCS:-1}" -gt 1 ]; then bun load/load-multi.ts "ws://127.0.0.1:$port/gadget" "$n" "$secs" "$PROCS"; else bun load/load.ts "ws://127.0.0.1:$port/gadget" "$n" "$secs"; fi
t1=$(awk '{print $14+$15}' /proc/$pid/stat); end=$(date +%s.%N)
kill $sampler 2>/dev/null || true
peak=$(sort -n "$samples" | tail -1)
cpu=$(awk -v a="$t0" -v b="$t1" -v hz="$hz" -v s="$start" -v e="$end" 'BEGIN{print (b-a)/hz/(e-s)*100}')
rows=$(psql -h 127.0.0.1 -p 55432 -U postgres -d pockit -tAc "select (select count(*) from utterances)||' utterances, '||(select count(*) from notices)||' notices in the db'")
printf '{"server":"%s","rss_peak_mb":%.1f,"cpu_avg_pct":%.1f,"db":"%s"}\n' "$kind" "$(awk -v p="$peak" 'BEGIN{print p/1024}')" "$cpu" "$rows"
