#!/bin/sh
# Puts the site on pockon.com, with the latest release's firmware inside. Run it after each release too.
set -eu
cd "$(dirname "$0")"
firmware=$(mktemp -d)
trap 'rm -r "$firmware"' EXIT
gh release download --repo luizgustavosaraiva/pockon --pattern manifest.json --pattern '*-full.bin' --dir "$firmware"
FIRMWARE="$firmware" bun build.ts
bunx wrangler@4 deploy
