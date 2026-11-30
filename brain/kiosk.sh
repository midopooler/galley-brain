#!/bin/bash
# Shows the mesh dashboard full-screen on the Pi's own monitor (Raspberry Pi OS with desktop, labwc/Wayland).
# Works from a terminal on the Pi or over SSH while the desktop is logged in. Keeps running with the router off.
#   ./kiosk.sh          start (or restart) the dashboard
#   ./kiosk.sh stop     close it
# KIOSK_SCALE=1.5 ./kiosk.sh   zoom (default 1.25, for a 2560×1080 monitor viewed from a few metres)
set -euo pipefail
PROFILE="$HOME/.config/galley-dashboard-browser" # separate browser profile, so your own Chromium is untouched
URL="${DASHBOARD_URL:-http://localhost:8787}"

stop() { pkill -f -- "--user-data-dir=$PROFILE" || true; }

case "${1:-start}" in
  stop)
    stop
    echo "dashboard closed" ;;
  start)
    stop
    sleep 1
    export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}" WAYLAND_DISPLAY="${WAYLAND_DISPLAY:-wayland-0}"
    setsid nohup chromium --ozone-platform=wayland --kiosk --noerrdialogs --disable-infobars --no-first-run \
      --password-store=basic --disable-session-crashed-bubble --force-device-scale-factor="${KIOSK_SCALE:-1.25}" \
      --user-data-dir="$PROFILE" "$URL" >/tmp/galley-kiosk.log 2>&1 </dev/null &
    echo "dashboard on the Pi's screen: $URL (close with ./kiosk.sh stop, or Alt+F4 on a keyboard)" ;;
  *)
    echo "usage: $0 [start|stop]" >&2
    exit 2 ;;
esac
