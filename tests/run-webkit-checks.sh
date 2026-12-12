#!/usr/bin/env bash
# End-to-end checks in WebKitGTK (Tauri's engine on Linux), headless.
# Needs: xvfb, xdotool, python3-gi, gir1.2-webkit2-4.1, python3-gi-cairo.
# Uses the mock Lean server unless you pass REAL=1 (then `lake serve`).
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=${OUT:-/tmp/alburhan-shots}
PY=${PYTHON:-python3}   # needs a python3 that can import gi (here: PYTHON=python3.12)
WORK=$(mktemp -d)
cp -r examples/hello tests/bidi-project "$WORK/"
cp -r examples/alburhan-arabic "$WORK/Lean arabic"   # a folder name with a space, like his
CMD="node $PWD/scripts/mock-lean-server.mjs"
[ "${REAL:-0}" = 1 ] && CMD="lake serve"
npx vite --port 1420 >/dev/null 2>&1 & VITE=$!
trap 'kill $VITE $BRIDGE 2>/dev/null || true; rm -rf "$WORK"' EXIT
ALBURHAN_LSP_CMD="$CMD" node scripts/ws-bridge.mjs "$WORK/hello" >/dev/null 2>&1 & BRIDGE=$!
sleep 3
xvfb-run -a -s "-screen 0 1400x900x24" "$PY" tests/check_editor.py http://127.0.0.1:1420 "$OUT" main
xvfb-run -a -s "-screen 0 1400x900x24" "$PY" tests/check_editor.py http://127.0.0.1:1420 "$OUT" plain
kill $BRIDGE; sleep 1
ALBURHAN_LSP_CMD="$CMD" node scripts/ws-bridge.mjs "$WORK/bidi-project" >/dev/null 2>&1 & BRIDGE=$!
sleep 1
xvfb-run -a -s "-screen 0 1400x900x24" "$PY" tests/check_editor.py http://127.0.0.1:1420 "$OUT" bidi
kill $BRIDGE; sleep 1
ALBURHAN_LSP_CMD="$CMD" node scripts/ws-bridge.mjs "$WORK/Lean arabic" >/dev/null 2>&1 & BRIDGE=$!
sleep 1
xvfb-run -a -s "-screen 0 1400x900x24" "$PY" tests/check_editor.py http://127.0.0.1:1420 "$OUT" project
echo "Screenshots and results in $OUT"
