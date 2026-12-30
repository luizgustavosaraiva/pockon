#!/bin/sh
# Puts your own Pockon to work with Docker (docs/getting-started.md). Run again, it updates and keeps everything.
#   sh install.sh pockon.example.com   on a server, with HTTPS (the name already points to it)
#   sh install.sh                      at home, for the gadgets on the same Wi-Fi (POCKON_PORT=8090 for another port)
set -eu
FROM=${POCKON_FROM:-https://raw.githubusercontent.com/luizgustavosaraiva/pockon/main/service/selfhost}
say() { printf '%s\n' "$*"; }
stop() { say "$*" >&2; exit 1; }
random() { od -An -N"$1" -tx1 /dev/urandom | tr -d ' \n'; }

wsl() { command -v powershell.exe >/dev/null 2>&1; }

# This computer's address on the home network, the one a gadget reaches.
address() {
  if wsl; then # inside WSL, Linux only knows an address that Windows keeps to itself
    powershell.exe -NoProfile -Command '(Get-NetIPConfiguration | Where-Object IPv4DefaultGateway | Select-Object -First 1).IPv4Address.IPAddress' 2>/dev/null </dev/null | tr -d '\r' | sed -n 1p
  elif [ "$(uname)" = Darwin ]; then
    ipconfig getifaddr "$(route -n get default 2>/dev/null | sed -n 's/.*interface: //p')" 2>/dev/null
  else
    ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p'
  fi
}

if ! docker compose version >/dev/null 2>&1; then
  # On a Mac or on Windows it is an app with a window; on Linux, Docker's own script can do it, after a yes.
  if [ "$(uname)" != Linux ] || wsl; then stop "Install Docker Desktop, open it, and run this again: https://docs.docker.com/get-started/get-docker"; fi
  [ -t 0 ] || stop "Install Docker first: https://docs.docker.com/engine/install"
  printf 'Docker is missing. Install it now with its official script, get.docker.com? [y/N] '
  read -r yes
  case $yes in [yYsS]*) ;; *) stop "Install Docker, and run this again: https://docs.docker.com/engine/install" ;; esac
  curl -fsSL https://get.docker.com -o get-docker.sh
  if [ "$(id -u)" = 0 ]; then sh get-docker.sh; else sudo sh get-docker.sh; fi
  rm -f get-docker.sh
fi
if ! why=$(docker info 2>&1 >/dev/null); then
  case $why in
    *"permission denied"*) stop "This user may not use Docker yet. Run: sudo usermod -aG docker \$USER    then sign out, sign in, and run this again." ;;
    *) stop "Docker is not running. Open Docker Desktop, or on Linux run: sudo systemctl enable --now docker    and run this again." ;;
  esac
fi

mkdir -p pockon && cd pockon
# Made by hand with platform.yml, which keeps its secrets elsewhere: this would lose the way into its database.
if [ -f .env ] && ! grep -q '^DB_PASSWORD=' .env; then
  stop "The Pockon in $(pwd) was not made by this installer. To update it: cd pockon && docker compose pull && docker compose up -d"
fi
curl -fsSL "$FROM/compose.yml" -o compose.yml.new && mv compose.yml.new compose.yml

if [ ! -f .env ]; then
  domain=${1:-}
  if [ -n "$domain" ]; then
    case $domain in *[!a-zA-Z0-9.-]* | *..* | .* | -*) stop "Only the name, as in pockon.example.com" ;; *.*) ;; *) stop "Only the name, as in pockon.example.com" ;; esac
    url=https://$domain listen=127.0.0.1:8080 profile=https
  else
    port=${POCKON_PORT:-8080}
    ip=$(address) || true
    [ -n "$ip" ] || stop "Could not find this computer's address on the network."
    url=http://$ip:$port listen=0.0.0.0:$port profile=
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
url=$(sed -n 's/^PUBLIC_URL=//p' .env)
say "Pockon is on: $url"
say "The code it asks for with the first account: $(sed -n 's/^SETUP_CODE=//p' .env)"
say "On the gadget, put that same address under Dashboard."
say "Keep the folder $(pwd): its .env opens your keys."
case $url in
  http://*)
    now=$(address) || true
    case $url in "http://${now:-?}:"* | "http://${now:-?}") ;; *)
      [ -z "$now" ] || say "This computer's address is now $now. If the page does not open, change PUBLIC_URL in .env and run this again." ;;
    esac ;;
esac
