#!/bin/sh
# Start the Burhan editor server. On first run, copy the starter project into
# /projects (a folder on your computer, see docker-compose.yml) so your work
# is kept when the container stops.
set -e
PROJECTS=${BURHAN_PROJECTS:-/projects}
PROJECT=${BURHAN_PROJECT:-$PROJECTS/hello}
mkdir -p "$PROJECTS"
if [ ! -e "$PROJECT" ] && [ "$PROJECT" = "$PROJECTS/hello" ]; then
  echo "First run: copying the starter project to $PROJECT"
  cp -r /opt/burhan/examples/hello "$PROJECT"
fi
if [ -z "$BURHAN_LSP_CMD" ] && ! command -v lake >/dev/null 2>&1; then
  echo "Lean is not installed in this image (built with INSTALL_LEAN=0)." >&2
  echo "Set BURHAN_LSP_CMD to a language server, or rebuild without INSTALL_LEAN=0." >&2
  exit 1
fi
echo "Katib, the Burhan editor, is starting."
echo "Open http://localhost:${BURHAN_PUBLIC_PORT:-8080} on this computer,"
echo "or http://<this computer's IP address>:${BURHAN_PUBLIC_PORT:-8080} from a phone on the same Wi-Fi."
exec node /opt/burhan/scripts/ws-bridge.mjs "$PROJECT"
