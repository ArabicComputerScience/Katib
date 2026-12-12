#!/bin/sh
# Katib on Ubuntu (or any Linux), through Docker: start it (if needed) and
# open a project.
#
#   linux/katib.sh                         open Katib (the last project)
#   linux/katib.sh ~/projects/my-project   open that project
#   linux/katib.sh ~/alburhan/Examples.brhn  open its project and the file
#   linux/katib.sh --build                 rebuild Katib's image first (after an update)
#   linux/katib.sh --stop                  stop Katib
#
# The whole file system is shared with Katib's container (it runs as you),
# so any project on the computer can be opened. In this mode Katib answers
# only this computer (127.0.0.1). linux/install.sh adds Katib to the
# applications menu and to "Open with" for folders and .brhn files.
#
# Without Docker, the pip version opens any folder too: pip install ./python, then katib.
set -e
here=$(cd "$(dirname "$0")/.." && pwd)
port=${ALBURHAN_PORT:-8080}
build=""
target=""
for a in "$@"; do
  case "$a" in
    --build) build="--build" ;;
    --stop) cd "$here" && exec docker compose -f docker-compose.yml -f docker-compose.linux.yml down ;;
    *) target=$a ;;
  esac
done

problem() {
  echo "$1" >&2
  command -v notify-send >/dev/null 2>&1 && notify-send "Katib" "$1" || true
  exit 1
}

command -v docker >/dev/null 2>&1 || problem "Docker is not installed: https://docs.docker.com/engine/install/ubuntu/"
docker info >/dev/null 2>&1 || problem "Docker is not running, or you may not use it (sudo usermod -aG docker \$USER, then log in again)."

export KATIB_UID=$(id -u) KATIB_GID=$(id -g)
# The AlBurhan folder next to this one, if there is one, is the AlBurhan built into
# the image (otherwise Docker takes it from GitHub).
[ -z "$KATIB_ALBURHAN_SRC" ] && [ -f "$here/../AlBurhan/AlBurhan.lean" ] && export KATIB_ALBURHAN_SRC=../AlBurhan
cd "$here"
echo "Starting Katib (the first time, Docker builds it: this takes several minutes)..."
docker compose -f docker-compose.yml -f docker-compose.linux.yml up -d --remove-orphans $build || problem "Katib could not start. Run linux/katib.sh in a terminal to see Docker's messages."

base="http://localhost:$port/"
i=0
until curl -fsS -o /dev/null "$base" 2>/dev/null || wget -q -O /dev/null "$base" 2>/dev/null; do
  i=$((i + 1)); [ $i -gt 120 ] && problem "Katib did not answer on $base. See: docker compose logs alburhan"
  sleep 1
done

url=$base
if [ -n "$target" ]; then
  [ -e "$target" ] || problem "Not found: $target"
  full=$(realpath "$target")
  # Percent-encode the path for the address.
  enc=$(printf '%s' "$full" | od -An -tx1 -v | tr -d ' \n' | sed 's/\(..\)/%\1/g')
  url="$base?project=$enc"
fi
if command -v xdg-open >/dev/null 2>&1; then xdg-open "$url" >/dev/null 2>&1 &
else echo "Open $url"; fi
