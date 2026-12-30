#!/bin/sh
# Runs a command with its own, empty keyring. Called by e2e.mjs inside `dbus-run-session`, with HOME, XDG_RUNTIME_DIR and
# XDG_DATA_HOME in a temporary folder: the keyring of the person who runs the tests is never touched.
case "$XDG_RUNTIME_DIR" in "$WPA_SESSION"/*) ;; *) echo "start this with e2e.mjs" >&2; exit 2 ;; esac
printf test | gnome-keyring-daemon --unlock --foreground --components=secrets >"$WPA_SESSION/keyring.log" 2>&1 &
keyring=$!
i=0
until printf x | secret-tool store --label=probe probe probe 2>/dev/null; do
  i=$((i + 1))
  if [ $i -gt 50 ]; then echo "the test keyring does not start:" >&2; cat "$WPA_SESSION/keyring.log" >&2; exit 1; fi
  sleep 0.1
done
"$@"
code=$?
kill $keyring 2>/dev/null
exit $code
