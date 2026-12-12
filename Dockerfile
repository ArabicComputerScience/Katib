# Burhan editor in a browser, with Lean inside. One image, nothing else to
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
RUN VITE_BURHAN_BRIDGE=same-origin npm run build

# ---- Burhan, the language: its source ---------------------------------------
# By default from GitHub. docker-compose.yml passes its own source instead
# (build.additional_contexts: burhan-src, KATIB_BURHAN_SRC), for example the
# Burhan folder next to this one. Built below, it serves every project that has
# no Burhan of its own, so .brhn files work anywhere (KATIB_BURHAN_LIB).
FROM alpine:3.20 AS burhan-git
ARG BURHAN_GIT=https://github.com/ArabicComputerScience/Burahan.git
ARG BURHAN_REF=main
RUN --mount=type=secret,id=extra_ca,required=false \
    apk add --no-cache git ca-certificates >/dev/null; \
    if [ -f /run/secrets/extra_ca ]; then export GIT_SSL_CAINFO=/run/secrets/extra_ca; fi; \
    git clone --depth 1 --branch "$BURHAN_REF" "$BURHAN_GIT" /burhan && rm -rf /burhan/.git
FROM scratch AS burhan-src
COPY --from=burhan-git /burhan /

# ---- 2. runtime: Lean + server ---------------------------------------------
FROM node:22-bookworm-slim

# elan in /opt/elan so any user id can run it.
ENV ELAN_HOME=/opt/elan
ENV PATH=/opt/elan/bin:$PATH

# The starter project, built at image build time so the first start is fast,
# and a small fully Arabic project (Burhan words defined by macros), which is
# built the first time it is opened.
COPY examples/hello /opt/burhan/examples/hello
COPY examples/burhan-arabic /opt/burhan/examples/burhan-arabic
# Burhan, the language (see the burhan-src stage above).
COPY --from=burhan-src / /opt/burhan/burhan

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
      cd /opt/burhan/examples/hello; \
      if ! elan toolchain install "$(cat lean-toolchain)"; then \
        echo "WARNING: $(cat lean-toolchain) could not be installed; using the latest stable Lean instead." >&2; \
        elan toolchain install stable; \
        elan default stable; \
        echo "leanprover/lean4:v$(lean --short-version 2>/dev/null || lean --version | sed -E 's/.*version ([0-9.]+[^ ,]*).*/\1/')" > lean-toolchain; \
        cat lean-toolchain; \
      fi; \
      lake build; \
      cp lean-toolchain ../burhan-arabic/lean-toolchain; \
      cd /opt/burhan/burhan; rm -rf .lake; \
      if ! lake build; then echo "WARNING: the Burhan library did not build; .brhn files will need it in their project." >&2; fi; \
      chmod -R a+rX /opt/burhan/burhan; \
      chmod -R a+rX /opt/elan; \
    fi

WORKDIR /opt/burhan
COPY --from=web /app/dist ./web
COPY --from=web /app/node_modules/ws ./node_modules/ws
COPY scripts/ws-bridge.mjs scripts/lsp-framing.mjs scripts/mock-lean-server.mjs ./scripts/
COPY docker/entrypoint.sh /usr/local/bin/burhan-entrypoint
# Strip Windows line endings in case the file was edited on Windows.
RUN sed -i "s/\r$//" /usr/local/bin/burhan-entrypoint && chmod +x /usr/local/bin/burhan-entrypoint

ENV BURHAN_HOST=0.0.0.0 \
    BURHAN_BRIDGE_PORT=8080 \
    BURHAN_STATIC=/opt/burhan/web \
    BURHAN_PROJECTS=/projects \
    KATIB_BURHAN_LIB=/opt/burhan/burhan/.lake/build/lib/lean
EXPOSE 8080
VOLUME ["/projects"]
ENTRYPOINT ["burhan-entrypoint"]
