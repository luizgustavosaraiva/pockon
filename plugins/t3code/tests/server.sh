#!/bin/sh
# A real T3 Code for the tests beside this file, with the real Claude CLI and a stand-in for the model. It keeps what it
# makes in the folder given, answers only on this computer, and never uses anyone's account.
#   sh plugins/t3code/tests/server.sh <an empty folder>     then: docker rm -f pockon-t3-modelo pockon-t3
set -e
data=$(mkdir -p "$1" && cd "$1" && pwd) here=$(cd "$(dirname "$0")" && pwd)
for p in loja-web app-mobile; do
  [ -d "$data/projetos/$p/.git" ] && continue
  git init -q -b main "$data/projetos/$p"
  git -C "$data/projetos/$p" -c user.name=t -c user.email=t@example.com commit -q --allow-empty -m first
done
docker run -d --name pockon-t3 -u "$(id -u):$(id -g)" -p 127.0.0.1:3773:3773 -v "$data:/data" -e HOME=/data -e DISABLE_AUTOUPDATER=1 \
  -e ANTHROPIC_BASE_URL=http://127.0.0.1:7070 -e ANTHROPIC_API_KEY=only-a-stand-in node:24-bookworm sh -c \
  'cd /data && [ -x node_modules/.bin/claude ] || npm i --no-audit --no-fund t3@0.1.18 @anthropic-ai/claude-code; export PATH=/data/node_modules/.bin:$PATH; exec t3 serve --lan'
docker run -d --name pockon-t3-modelo --network container:pockon-t3 -v "$here/../../orca/tests/model.ts:/m.ts:ro" oven/bun:1.5 bun /m.ts
until curl -sf http://127.0.0.1:3773/.well-known/t3/environment >/dev/null; do sleep 2; done
for p in loja-web app-mobile; do docker exec -e PATH=/data/node_modules/.bin:/usr/local/bin:/usr/bin:/bin pockon-t3 t3 project add "/data/projetos/$p" || true; done
