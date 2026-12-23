#!/usr/bin/env bash
# Called by scripts/web.sh after creating the loopback-only test daemon.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=${1:?Run through scripts/web.sh}
[[ "$tmp" =~ ^/tmp/paseo-office-web-[a-zA-Z0-9]{6}$ && -f "$tmp/home/paseo.pid" ]]
[[ -x "${PASEO_DESKTOP_BIN:?Provide the official Linux Paseo executable}" ]]
profile="$tmp/desktop"
mkdir -m 700 -p "$profile"/{config,cache,runtime,data}
touch "$tmp/desktop.log"

# Use a disposable profile. Chromium selects a free local debugging port.
env -i HOME="$profile" PATH="$PATH" LANG=en_US.UTF-8 USER="$(id -un)" \
  DISPLAY="${DISPLAY:?Run with xvfb-run or use a dedicated X11 display}" \
  XAUTHORITY="${XAUTHORITY:-$HOME/.Xauthority}" XDG_RUNTIME_DIR="$profile/runtime" \
  XDG_CONFIG_HOME="$profile/config" XDG_DATA_HOME="$profile/data" \
  XDG_CACHE_HOME="$profile/cache" PASEO_HOME="$tmp/home" PASEO_RELAY_ENABLED=false \
  "$PASEO_DESKTOP_BIN" --disable-gpu --remote-debugging-address=127.0.0.1 \
  --remote-debugging-port=0 > "$tmp/desktop.log" 2>&1 &
pid=$!
cleanup() {
  kill -TERM "$pid" 2>/dev/null || true
  wait "$pid" || true
}
trap cleanup EXIT
for attempt in {1..160}; do
  if ! kill -0 "$pid" 2>/dev/null; then
    echo "The isolated Paseo desktop process exited early" >&2
    exit 1
  fi
  endpoint=$(sed -nE 's|^DevTools listening on (ws://127\.0\.0\.1:[0-9]+/devtools/browser/[a-f0-9-]+)$|\1|p' "$tmp/desktop.log")
  if [[ -n "$endpoint" ]] && grep -q 'initial status check before start' "$tmp/desktop.log"; then break; fi
  sleep .15
done
PASEO_DESKTOP_WS="${endpoint:?Electron CDP endpoint unavailable}" node scripts/web.mjs "$tmp"
