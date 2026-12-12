#!/bin/sh
# Start Katib's server. On first run, copy the two example projects into
# /projects (a folder on your computer, see docker-compose.yml) so your work
# is kept when the container stops. Every Lake project under /projects (one
# or two folders down) can then be picked in the page's project menu.
set -e
PROJECTS=${ALBURHAN_PROJECTS:-/projects}
PROJECT=${ALBURHAN_PROJECT:-$PROJECTS/hello}
# Running as a user other than root (docker-compose.linux.yml) the projects
# folder may not be writable: then the examples are simply not copied.
[ -n "$HOME" ] && mkdir -p "$HOME" 2>/dev/null || true
mkdir -p "$PROJECTS" 2>/dev/null || true
for example in hello alburhan-arabic; do
  if [ ! -e "$PROJECTS/$example" ] && [ ! -e "$PROJECTS/.katib-$example-copied" ]; then
    echo "First run: copying the example project $example to $PROJECTS/$example"
    cp -r "/opt/alburhan/examples/$example" "$PROJECTS/$example" || { echo "Could not copy it (the folder is not writable); skipped." >&2; continue; }
    touch "$PROJECTS/.katib-$example-copied" 2>/dev/null || true
  fi
done
if [ ! -d "$PROJECT" ]; then
  echo "The project folder $PROJECT was not found. Check ALBURHAN_PROJECT and the volumes in docker-compose." >&2
  echo "Starting with $PROJECTS/hello instead." >&2
  PROJECT=$PROJECTS/hello
fi
[ -d "$PROJECT" ] || PROJECT=/opt/alburhan/examples/hello
if [ -z "$ALBURHAN_LSP_CMD" ] && ! command -v lake >/dev/null 2>&1; then
  echo "Lean is not installed in this image (built with INSTALL_LEAN=0)." >&2
  echo "Set ALBURHAN_LSP_CMD to a language server, or rebuild without INSTALL_LEAN=0." >&2
  exit 1
fi
echo "Katib, the AlBurhan editor, is starting."
echo "Open http://localhost:${ALBURHAN_PUBLIC_PORT:-8080} on this computer,"
echo "or http://<this computer's IP address>:${ALBURHAN_PUBLIC_PORT:-8080} from a phone on the same Wi-Fi."
export ALBURHAN_PROJECTS="$PROJECTS"
exec node /opt/alburhan/scripts/ws-bridge.mjs "$PROJECT"
