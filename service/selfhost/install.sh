#!/bin/sh
# Puts your own Pockon to work with Docker (docs/getting-started.md). Run again, it updates and keeps everything.
#   sh install.sh pockon.example.com   on a server, with HTTPS (the name already points to it)
#   sh install.sh                      at home, for the gadgets on the same Wi-Fi
set -eu
FROM=${POCKON_FROM:-https://raw.githubusercontent.com/luizgustavosaraiva/pockon/main/service/selfhost}
say() { printf '%s\n' "$*"; }
stop() { say "$*" >&2; exit 1; }
random() { od -An -N"$1" -tx1 /dev/urandom | tr -d ' \n'; }

docker compose version >/dev/null 2>&1 || stop "Install Docker first: https://docs.docker.com/engine/install"
docker info >/dev/null 2>&1 || stop "Docker is not running, or this user may not use it."

mkdir -p pockon && cd pockon
curl -fsSL "$FROM/compose.yml" -o compose.yml.new && mv compose.yml.new compose.yml

if [ ! -f .env ]; then
  domain=${1:-}
  if [ -n "$domain" ]; then
    case $domain in *[!a-zA-Z0-9.-]* | *..* | .* | -*) stop "Only the name, as in pockon.example.com" ;; *.*) ;; *) stop "Only the name, as in pockon.example.com" ;; esac
    url=https://$domain listen=127.0.0.1:8080 profile=https
  else
    ip=$(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p')
    [ -n "$ip" ] || ip=$(ipconfig getifaddr en0 2>/dev/null || true)
    [ -n "$ip" ] || stop "Could not find this computer's address on the network."
    url=http://$ip:8080 listen=0.0.0.0:8080 profile=
  fi
  (umask 077 && cat > .env <<ENV
PUBLIC_URL=$url
DOMAIN=$domain
LISTEN=$listen
COMPOSE_PROFILES=$profile
SETUP_CODE=$(random 4)
DB_PASSWORD=$(random 24)
BETTER_AUTH_SECRET=$(random 32)
ENV
  )
fi
# Newer than some installs: the key of the agent's computer.
grep -q '^COMPUTER_KEY=' .env || printf 'COMPUTER_KEY=%s\n' "$(random 32)" >> .env

docker compose pull --quiet
docker compose up -d --wait

say ""
say "Pockon is on: $(sed -n 's/^PUBLIC_URL=//p' .env)"
say "The code it asks for with the first account: $(sed -n 's/^SETUP_CODE=//p' .env)"
say "Keep the folder $(pwd): its .env opens your keys."
