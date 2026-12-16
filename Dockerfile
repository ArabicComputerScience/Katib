# AlBurhan editor in a browser, with Lean inside. One image, nothing else to
# install but Docker:
#
#   docker compose up --build        then open http://localhost:8080
#
# Stage 1 builds the web page; stage 2 has Lean (through elan), the starter
# project already built, and a small Node server that serves the page and
# runs `lake serve` for each browser tab.

# Behind a network that inspects HTTPS (some school or company networks), pass
# that network's root certificate:
#   docker build --secret id=extra_ca,src=path/to/root-ca.pem .
# The web stage uses it only while downloading; the Lean stage adds it to the
# image's trusted certificates so Lean's installer can use it.

# ---- 1. web page -----------------------------------------------------------
FROM node:22-bookworm-slim AS web
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=secret,id=extra_ca,required=false \
    if [ -f /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca; fi; \
    npm ci --no-audit --no-fund
COPY index.html tsconfig.json vite.config.ts ./
COPY public ./public
COPY src ./src
# The page talks to /lsp on the server that served it (works from a phone too).
RUN VITE_ALBURHAN_BRIDGE=same-origin npm run build

# ---- AlBurhan, the language: its source ---------------------------------------
# By default from GitHub. docker-compose.yml passes its own source instead
# (build.additional_contexts: alburhan-src, KATIB_ALBURHAN_SRC), for example the
# AlBurhan folder next to this one. Built below, it serves every project that has
# no AlBurhan of its own, so .brhn files work anywhere (KATIB_ALBURHAN_LIB).
FROM alpine:3.20 AS alburhan-git
ARG ALBURHAN_GIT=https://github.com/ArabicComputerScience/Alburhan.git
ARG ALBURHAN_REF=main
RUN --mount=type=secret,id=extra_ca,required=false \
    apk add --no-cache git ca-certificates >/dev/null; \
    if [ -f /run/secrets/extra_ca ]; then export GIT_SSL_CAINFO=/run/secrets/extra_ca; fi; \
    git clone --depth 1 --branch "$ALBURHAN_REF" "$ALBURHAN_GIT" /alburhan && rm -rf /alburhan/.git
FROM scratch AS alburhan-src
COPY --from=alburhan-git /alburhan /

# ---- 2. runtime: Lean + server ---------------------------------------------
FROM node:22-bookworm-slim

# elan in /opt/elan so any user id can run it.
ENV ELAN_HOME=/opt/elan
ENV PATH=/opt/elan/bin:$PATH

# The starter project, built at image build time so the first start is fast,
# and a small fully Arabic project (AlBurhan words defined by macros), which is
# built the first time it is opened.
COPY examples/hello /opt/alburhan/examples/hello
COPY examples/alburhan-arabic /opt/alburhan/examples/alburhan-arabic
# AlBurhan, the language (see the alburhan-src stage above).
COPY --from=alburhan-src / /opt/alburhan/alburhan

# INSTALL_LEAN=0 skips Lean (only for testing the image with the stand-in
# server, see README). Lean's version comes from examples/hello/lean-toolchain;
# if that version can't be installed, the image falls back to the latest
# stable Lean and writes that exact version into the starter project.
ARG INSTALL_LEAN=1
RUN --mount=type=secret,id=extra_ca,required=false \
    if [ "$INSTALL_LEAN" = 1 ]; then \
      set -e; \
      apt-get update; \
      apt-get install -y --no-install-recommends ca-certificates curl git; \
      rm -rf /var/lib/apt/lists/*; \
      if [ -f /run/secrets/extra_ca ]; then \
        cp /run/secrets/extra_ca /usr/local/share/ca-certificates/extra-ca.crt; update-ca-certificates; \
      fi; \
      curl -sSfL https://elan.lean-lang.org/elan-init.sh | sh -s -- -y --no-modify-path --default-toolchain none; \
      cd /opt/alburhan/examples/hello; \
      if ! elan toolchain install "$(cat lean-toolchain)"; then \
        echo "WARNING: $(cat lean-toolchain) could not be installed; using the latest stable Lean instead." >&2; \
        elan toolchain install stable; \
        elan default stable; \
        echo "leanprover/lean4:v$(lean --short-version 2>/dev/null || lean --version | sed -E 's/.*version ([0-9.]+[^ ,]*).*/\1/')" > lean-toolchain; \
        cat lean-toolchain; \
      fi; \
      # The default Lean, for folders with no lean-toolchain file (a new folder
      # with only .brhn files): without it lake stops with "no default toolchain".
      elan default "$(cat lean-toolchain)"; \
      lake build; \
      cp lean-toolchain ../alburhan-arabic/lean-toolchain; \
      cd /opt/alburhan/alburhan; rm -rf .lake; \
      if ! lake build; then echo "WARNING: the AlBurhan library did not build; .brhn files will need it in their project." >&2; fi; \
      chmod -R a+rX /opt/alburhan/alburhan; \
      chmod -R a+rX /opt/elan; \
    fi

WORKDIR /opt/alburhan
COPY --from=web /app/dist ./web
COPY --from=web /app/node_modules/ws ./node_modules/ws
COPY scripts/ws-bridge.mjs scripts/lsp-framing.mjs scripts/mock-lean-server.mjs ./scripts/
COPY docker/entrypoint.sh /usr/local/bin/alburhan-entrypoint
# Strip Windows line endings in case the file was edited on Windows.
RUN sed -i "s/\r$//" /usr/local/bin/alburhan-entrypoint && chmod +x /usr/local/bin/alburhan-entrypoint

ENV ALBURHAN_HOST=0.0.0.0 \
    ALBURHAN_BRIDGE_PORT=8080 \
    ALBURHAN_STATIC=/opt/alburhan/web \
    ALBURHAN_PROJECTS=/projects \
    KATIB_ALBURHAN_LIB=/opt/alburhan/alburhan/.lake/build/lib/lean
EXPOSE 8080
VOLUME ["/projects"]
ENTRYPOINT ["alburhan-entrypoint"]
