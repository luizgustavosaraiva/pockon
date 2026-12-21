#!/usr/bin/env bash
# 10 thousand gadgets with Postgres not waiting for the disk on each commit (synchronous_commit=off), to measure only the servers.
set -euo pipefail
cd "$(dirname "$0")"
export PGPASSWORD=proto
pg() { psql -h 127.0.0.1 -p 55432 -U postgres -d pockit -q "$@"; }
pg -c "alter system set synchronous_commit = off" -c "select pg_reload_conf()" >/dev/null
trap 'pg -c "alter system reset synchronous_commit" -c "select pg_reload_conf()" >/dev/null' EXIT
for k in "$@"; do echo "== $k 10000 (commit without waiting for the disk)"; PROCS=8 ./run.sh "$k" 10000 150 2>&1 | grep -E '^\{|did not start'; done
