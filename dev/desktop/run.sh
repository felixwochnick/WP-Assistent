#!/bin/sh
# Runs a command in a container that can build and test the desktop app, with this folder in the same place:
#
#   dev/desktop/run.sh node scripts/build-desktop.mjs      # -> dist/desktop-target/release/bundle/
#   dev/desktop/run.sh dev/desktop/test.sh                 # starts the built packages on a virtual screen
set -e
root=$(cd "$(dirname "$0")/../.." && pwd)
docker build -q -t wp-assistant-dev-desktop --build-arg UID="$(id -u)" "$root/dev/desktop" >/dev/null
mkdir -p "$root/dist/desktop-target" "$root/dist/desktop-cache" "$root/dist/desktop-cargo"
# The test WordPress, if it is running (pnpm wordpress:up): the container joins its network.
if instance=$(node "$root/dev/wordpress/instance.mjs" inside 2>/dev/null); then
  keys=${TMPDIR:-/tmp}/wp-assistant-dev-$(id -u)
  export WPA_INSTANCE="$instance"
  set -- --network wp-assistant-dev_default -v "$keys:$keys:ro" -e WPA_INSTANCE wp-assistant-dev-desktop "$@"
else
  set -- wp-assistant-dev-desktop "$@"
fi
exec docker run --rm --init --name wp-assistant-dev-desktop --shm-size 512m -v "$root:$root" -w "$root" \
  -v "$root/dist/desktop-cache:/home/builder/.cache" -v "$root/dist/desktop-cargo:/opt/cargo/registry" -e CARGO_TARGET_DIR="$root/dist/desktop-target" -e CI=true -e WPA_SHOTS="$root/dist/shots" "$@"
