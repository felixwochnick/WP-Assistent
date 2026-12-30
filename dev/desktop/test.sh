#!/bin/sh
# Installs the built package and uses the app on a virtual screen, with a real WordPress (dev/wordpress).
#   pnpm wordpress:up && dev/desktop/run.sh dev/desktop/test.sh      in a container (Docker)
# Without the container this installs the package on this computer: meant for CI. WPA_SHOTS: folder for screenshots.
set -e
cd "$(dirname "$0")/../.."
bundle=${CARGO_TARGET_DIR:-apps/desktop/src-tauri/target}/release/bundle
[ -n "$CI" ] || { echo "start this with dev/desktop/run.sh" >&2; exit 2; }
deb=$(realpath "$bundle"/deb/*.deb)
WPA_APPIMAGE=$(realpath "$bundle"/appimage/*.AppImage)
export WPA_APPIMAGE
sudo apt-get update -qq
sudo apt-get install -y --no-install-recommends "$deb"
[ -z "$WPA_SHOTS" ] || mkdir -p "$WPA_SHOTS"
exec xvfb-run -a -s "-screen 0 1280x900x24" node dev/wordpress/e2e.mjs packaged
