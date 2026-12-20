#!/usr/bin/env bash
# Render the overlay under a virtual X display and capture each demo state to .capture/
set -euo pipefail
cd "$(dirname "$0")/.."
DISP=${CAPTURE_DISPLAY:-:97}
if ! DISPLAY=$DISP xdpyinfo >/dev/null 2>&1; then
  (__EGL_VENDOR_LIBRARY_FILENAMES=/usr/share/glvnd/egl_vendor.d/50_mesa.json Xvfb $DISP -screen 0 1920x1080x24 -nolisten tcp >/dev/null 2>&1 &)
  sleep 2
fi
rm -rf .capture
if [ -z "${CORGI_USER_DATA:-}" ]; then export CORGI_USER_DATA="$PWD/.capture-profile"; rm -rf "$CORGI_USER_DATA"; fi
DISPLAY=$DISP CORGI_CAPTURE_DIR="$PWD/.capture" CORGI_CAPTURE_STEPS="${1:-bubble:2500,chat:1500,listening:1200,thinking:1000,talking:1600,settings:1000,sleep:3000,tuck:1500,untuck:1200,dock-left:3500}" \
  timeout 180 node_modules/.bin/electron . --no-sandbox --ignore-gpu-blocklist --enable-unsafe-swiftshader --force-device-scale-factor=${SCALE:-1} 2>&1 | grep -E "CAPTURED|Error|error|renderer" || true
python3 scripts/compose_captures.py .capture >/dev/null
