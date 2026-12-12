#!/usr/bin/env bash
# Build the `pip install alkatib` package (a wheel) into dist-py/.
# The page is built for "same origin" (it talks to /lsp on the server that
# served it) and copied into the Python package with the example projects.
# Needs Python with the `build` package (pip install build); PYTHON=… picks one.
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="${1:-dist-py}"
rm -rf python/katib/static python/katib/examples python/build python/*.egg-info
npm run grammar && npx tsc --noEmit
VITE_ALBURHAN_BRIDGE=same-origin npx vite build --outDir python/katib/static --emptyOutDir
find python/katib/static -name "*.map" -delete
mkdir -p python/katib/examples
for ex in alburhan-arabic hello; do
  cp -r "examples/$ex" python/katib/examples/
  rm -rf "python/katib/examples/$ex/.lake"
done
PY="${PYTHON:-python3}"
"$PY" -m build --wheel --sdist --outdir "$OUT" ./python
rm -rf python/build python/*.egg-info
ls -l "$OUT"
