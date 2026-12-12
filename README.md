# كاتب · Katib, the Burhan editor (prototype, phase 1)

Katib (كاتب) is a desktop editor for Burhan and Lean 4 that is
right-to-left from the ground up: CodeMirror 6 inside a Tauri 2 app,
talking to Lean's own language server (`lake serve`). Its name comes from
Al-Baqarah 2:282, «وَلْيَكْتُب بَّيْنَكُمْ كَاتِبٌ بِالْعَدْلِ». Burhan is the
language; Katib is the editor. Folder, package and image names still say
`burhan-editor`, so earlier build steps keep working.

It also edits **plain Lean**: an ordinary English `.lean` file opens left
to right, like in any Lean editor, with goals, errors and hover from Lean
(see `examples/hello/Hello/PlainLean.lean`).

This is the first phase of the plan "Burhan desktop editor: implementation
plan". It is a working prototype, not a release.

![Goals at the cursor](docs/screenshots/goals.png)

## Try it with Docker (nothing else to install)

All you need is Docker (Docker Desktop on Windows or macOS, or Docker
Engine on Linux). Lean, the editor and the starter project are inside the
image.

```bash
cd burhan-editor            # the folder with this README
docker compose up --build
```

Then open **http://localhost:8080** in your browser to get Katib.

* **The first build takes a while**: it downloads Lean (a large download)
  and builds the starter project. Later starts take seconds.
* **Your files** are in the `burhan-projects` folder next to this README,
  so they stay when you stop the container. The editor opens
  `burhan-projects/hello`.
* **From a phone or tablet on the same Wi-Fi**, open
  `http://<your computer's IP address>:8080`, for example
  `http://192.168.1.20:8080`. To find the address: on Windows run
  `ipconfig` (IPv4 Address), on macOS `ipconfig getifaddr en0`, on Linux
  `hostname -I`. Windows may ask once whether to let Docker through the
  firewall; allow it on private networks. On a narrow screen the goals
  panel moves under the editor.
* **Only on a network you trust.** There is no login: anyone who can reach
  that address can edit your Burhan files and run Lean code, and Lean code
  can run programs inside the container. To allow this computer only, start
  it with `BURHAN_BIND=127.0.0.1 docker compose up`.
* **Another port**: `BURHAN_PORT=9000 docker compose up`, then
  http://localhost:9000.
* **Stop it** with Ctrl+C, or `docker compose down` if it runs in the
  background (`docker compose up -d`).
* **On Linux**, files the editor creates in `burhan-projects` belong to
  root; `sudo chown -R $USER burhan-projects` gives them back to you.
* **Lean's version** comes from `examples/hello/lean-toolchain`. If that
  version can't be downloaded, the build uses the latest stable Lean
  instead and says so in its output.
* **Behind a network that inspects HTTPS** (some school or company
  networks), the downloads fail with certificate errors. Pass the network's
  root certificate: `docker build --secret id=extra_ca,src=root-ca.pem -t burhan-editor:0.1.0 .`
  then `docker compose up`.

The browser version is the same editor as the desktop app; only the
"open folder" button is missing, because the server decides which project
is open (set `BURHAN_PROJECT=/projects/other` in `docker-compose.yml` to
open another Lake project inside `burhan-projects`).

![The editor on a phone-sized screen](docs/screenshots/phone.png)

![A plain Lean file, left to right, with its goal](docs/screenshots/plain-lean.png)

## What works

| Feature | How |
|---|---|
| Right-to-left editing of mixed Arabic, Latin and math | Every line starts on the right. Each line is split into Arabic parts and Latin/math runs; every Latin/math run is a left-to-right isolate, so `ℕ → ℕ` or `n + 0 = n` never flips (`src/editor/bidi.ts`). |
| Visual cursor motion | The Left arrow always moves left on screen, also across Arabic/Latin boundaries (CodeMirror's visual motion plus `bidiIsolatedRanges`). Backspace and Delete stay logical. |
| Burhan/Lean highlighting | Lezer grammar (`src/editor/burhan.grammar`): Lean and Arabic keywords, tactics, `«…»` names, Western and Arabic-Indic digits, strings, nested `/- -/` comments, math symbols, bracket matching and folding. |
| Backslash math input | `\lambda` `\forall` `\to` `\N` `\l` → `λ ∀ → ℕ ←`, using Lean's own table from `@leanprover/unicode-input`. Pending input is underlined, a completion list appears after `\`, Tab completes, Escape cancels. Arabic aliases: `\لكل` → `∀`, `\يوجد` → `∃`, `\طبيعي` → `ℕ`, `\يستلزم` → `→` … (`src/editor/abbrev.ts`). |
| Errors and warnings as you type | From the Lean server: squiggles, gutter markers, and the messages at the cursor in the side panel. |
| Checking progress | Lean's `$/lean/fileProgress`, drawn as an orange bar in the gutter, plus a status line. |
| Goal at the cursor | `$/lean/plainGoal` and `$/lean/plainTermGoal` on every cursor move. The panel is right to left with Arabic labels (الأهداف، النوع المتوقع، الرسائل); each hypothesis shows its names on the right and its type as a left-to-right isolate. |
| Hover | Types and docs from the server. |
| Files | File list of the project's `.lean` files, Ctrl+S to save, "فتح مجلد…" to open another Lean project. |
| Server restarts | If Lean exits, the editor restarts it and reopens the file. |
| Hamza check | A warning when two names in the file differ only in hamza, like `«أمر»` and `«امر»`. The names stay exactly as written; nothing is merged (`src/editor/hamza.ts`, see below). |
| Plain Lean files | A file with no Arabic in it opens left to right, with line numbers on the left, like any Lean editor; goals, errors, hover and `\` input work the same. A file with Arabic opens right to left. Typing an Arabic comment into a plain file does not flip it; Ctrl+Alt+Shift+D or the direction button in the status bar (من اليمين / من اليسار) switches the whole file. The goal rows follow the file's direction; the panel's labels stay Arabic. |
| Per-line direction | Ctrl+Alt+D flips the current line to the opposite of the file's direction (an English comment in an Arabic file, say). |

## What was tested, and what was not

Tested in a Linux sandbox:

* **Rust core**: builds; unit tests for LSP framing (UTF-8, Arabic, math) and for refusing file paths outside the project (`cargo test`).
* **Unit tests**: grammar tokens, bidi runs, abbreviations, goal parsing, Windows and Unix file URIs, the hamza check, and which direction a file opens in (`npm test`, 17 tests).
* **End to end in WebKitGTK**, the engine Tauri uses on Linux, with real key presses: 40 checks pass (`tests/run-webkit-checks.sh`): goals in the panel, the `sorry` warning and squiggle, `\forall \in \to \N` typed at the end of an Arabic line, the `\لكل` alias, the `\lam` completion list, hover, Ctrl+S, the hamza warning shown next to Lean's own warnings, the left-to-right runs, the plain Lean file (opens left to right with line numbers on the left, goal, `sorry` warning, an error, hover, switching direction and back, and the Arabic file still right to left), and a cursor walk across a mixed Arabic/Latin line where every Left press moves the caret left.
* **The Tauri desktop app itself** ran under a virtual display: the Rust bridge started the server, diagnostics, goals and hover came through, and a killed server was restarted automatically.
* **The Docker version**, built without its Lean step: `docker compose up`
  served the editor, the starter project was copied into
  `burhan-projects`, the 18 editor checks and the 16 plain Lean checks
  passed against the container,
  Ctrl+S saved into the `burhan-projects` folder on the host, and the phone
  check passed at 390 px wide through the machine's network address (not
  `localhost`), the way a phone on the same Wi-Fi connects. The image was
  built from this Dockerfile with the plain Lean example; for the final
  rename to Katib, Docker Hub refused new downloads (too many requests),
  so the renamed page and server script were laid over that image and the
  same checks passed again.

**Not tested: a real Lean server.** The sandbox could not download Lean
(its network does not allow the Lean release server), so all of the above
ran against `scripts/mock-lean-server.mjs`, a small stand-in that speaks
the same protocol (initialize, diagnostics, fileProgress, plainGoal,
plainTermGoal, hover). The editor uses only standard LSP plus Lean's
documented `$/lean/*` requests, but the first run against real Lean on
your PC is the real test. For the same reason the Docker image's Lean
step (installing elan and Lean, then `lake build`) has not been run here.
Also not tested: Windows (WebView2) and macOS (WebKit) rendering, and a
real phone.

## Run it on your PC

### 1. Install the tools (once)

| | Windows 10/11 | macOS | Linux (Ubuntu/Debian) |
|---|---|---|---|
| Node.js 20 or newer | nodejs.org installer | `brew install node` | `sudo apt install nodejs npm` or nodejs.org |
| Rust | rustup.rs (`rustup-init.exe`) | `curl https://sh.rustup.rs -sSf \| sh` | same |
| System parts for Tauri | "Desktop development with C++" from Visual Studio Build Tools; WebView2 is already in Windows 10/11 | `xcode-select --install` | `sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev` |
| Lean (elan) | `curl -O --location https://elan.lean-lang.org/elan-init.ps1` then `powershell -ExecutionPolicy Bypass -f elan-init.ps1` | `curl https://elan.lean-lang.org/elan-init.sh -sSf \| sh` | same as macOS |

The official Tauri prerequisites page has the details for each system:
https://v2.tauri.app/start/prerequisites/

### 2. Prepare the starter project

`examples/hello/lean-toolchain` pins `leanprover/lean4:v4.36.0`. If you
use another Lean version, put it there. Then:

```bash
cd examples/hello
lake build        # downloads that Lean version once, builds and checks the examples
lake exe hello    # should print: مرحبا بالعالم!
cd ../..
```

### 3. Start the editor

```bash
npm install
npm run tauri dev
```

The first `tauri dev` compiles the Rust side, which takes a few minutes.
The editor opens `examples/hello`. Put the cursor inside a proof in
`Hello/Basic.lean` (Arabic) or `Hello/PlainLean.lean` (plain Lean) and
the goals appear on the left.

The editor finds `lake` in this order: `BURHAN_LSP_CMD` (a full command,
for testing), a toolchain bundled inside the app (later phases), `lake` on
your PATH, then `~/.elan/bin/lake`. To open another project at start, pass
its folder: `BURHAN_PROJECT=/path/to/project npm run tauri dev` (on
Windows PowerShell: `$env:BURHAN_PROJECT="C:\path\to\project"; npm run tauri dev`).

### 4. Build an installer

```bash
npm run tauri build
```

The installer lands in `src-tauri/target/release/bundle/`: `nsis/` on
Windows (`Katib_0.1.0_x64-setup.exe`), `dmg/` on macOS, `deb/` and
`appimage/` on Linux. This prototype's installer does **not** bundle Lean
yet (that is phase 4), so Lean must be installed with elan. On first launch
the installed app copies the starter project to `Documents/Burhan/hello`.
The installers are unsigned: Windows SmartScreen will warn, and on macOS
you open it once with right-click → Open.

### Try it in a browser, or without Lean

```bash
npm run bridge     # starts lake serve for examples/hello behind ws://127.0.0.1:1421
npm run dev        # then open http://127.0.0.1:1420
```

To use the stand-in server instead of Lean (no Lean needed):

```bash
# macOS / Linux
BURHAN_LSP_CMD="node scripts/mock-lean-server.mjs" npm run tauri dev
# Windows PowerShell
$env:BURHAN_LSP_CMD="node scripts/mock-lean-server.mjs"; npm run tauri dev
```

## Keyboard

| Keys | Action |
|---|---|
| `\` + name | math symbol (`\to` → `→`); Tab completes, Escape cancels |
| Ctrl+S | save |
| Ctrl+Alt+D | flip the current line's direction |
| Ctrl+Alt+Shift+D | switch the whole file between right to left and left to right |
| F12 / Shift+F12 | go to definition / find references (when the server supports them) |
| Ctrl+Space | completion |
| Ctrl+F | search |
| Ctrl+Shift+M | list of problems |

## Layout of the source

```
src/
  main.ts              app shell: file list, editor, goals panel, status bar
  editor/
    burhan.grammar     Lezer grammar (npm run grammar regenerates burhan.grammar.js)
    tokens.ts          nested comments, keyword lookup
    keywords.ts        Lean keywords and tactics
    burhan-keywords.json  Arabic keywords: PLACEHOLDERS until generated from the Burhan library
    language.ts        highlighting colours, folding
    bidi.ts            right-to-left layout of mixed lines
    abbrev.ts          backslash input and Arabic aliases
    hamza.ts           warning for names that differ only in hamza
  lsp/lean.ts          LSP client setup and Lean's $/lean/* requests
  host/                the only place that talks to Tauri (or to the WebSocket bridge)
  ui/goals.ts          goals panel
  ui/progress.ts       checking-progress gutter
  i18n.ts              Arabic labels
src-tauri/
  src/lsp.rs           starts lake serve, frames LSP messages, restarts
  src/files.rs         project files, starter project on first run
Dockerfile, docker-compose.yml, docker/entrypoint.sh
                       the browser version with Lean inside
scripts/
  ws-bridge.mjs        serves the web page and bridges Lean over a WebSocket
                       (browser and Docker versions)
  mock-lean-server.mjs stand-in Lean server for tests
examples/hello/        starter Lake project: Arabic examples (Hello/Basic.lean)
                       and a plain Lean file (Hello/PlainLean.lean)
tests/                 unit tests, WebKit end-to-end checks, bidi test lines
```

## Running the tests

```bash
npm test                          # unit tests (Node, no browser needed)
(cd src-tauri && cargo test)      # Rust: LSP framing, project file safety
# End-to-end checks in WebKitGTK on Linux, against the stand-in server.
# Needs xvfb, xdotool and Python with GTK bindings
# (python3-gi, python3-gi-cairo, gir1.2-webkit2-4.1).
bash tests/run-webkit-checks.sh             # or PYTHON=python3.12 if your default python lacks gi
REAL=1 bash tests/run-webkit-checks.sh      # same checks against real `lake serve`

# The Docker version without Lean, with the stand-in server:
docker compose -f docker-compose.yml -f tests/docker-compose.mock.yml up --build
python3 tests/check_editor.py http://localhost:8080/ /tmp/out main     # under xvfb-run
python3 tests/check_editor.py http://localhost:8080/ /tmp/out plain    # plain Lean file
python3 tests/check_phone.py http://<your IP>:8080/ /tmp/out           # phone-sized
```

Screenshots and a results file land in `/tmp/burhan-shots` (set `OUT` to change it).

## Notes and decisions

* **Arabic names in plain Lean need `«…»`.** Lean's identifiers accept
  Greek and letter-like symbols but not Arabic letters, so the examples write
  `«مجموع»`. If Burhan changes this (open question 1 in the plan), the
  grammar already accepts bare Arabic identifiers.
* **Arabic keywords are placeholders.** `burhan-keywords.json` lists words
  like نظرية، تعريف، بـ only for highlighting; replace the list with one
  generated from the Burhan library.
* **How mixed lines are laid out.** Arabic keywords, the Arabic name after
  them, and Arabic comments or strings follow right-to-left order. Every
  stretch of Lean between them is one left-to-right block. A `:` or `:=` at
  the edge of a block stays next to the Arabic word it belongs to. See
  `docs/screenshots/bidi-lines.png` for the test lines.
* **Hamza check.** Hamza forms are different letters, so `«أمر»` and
  `«امر»`, or `«سئل»` and `«سيل»`, are different names and the editor never
  folds them together. Because the forms look so alike, it shows a warning
  (يختلفان إلا في الهمزة) on every name in the file that has a twin
  differing only in hamza: أ إ آ ٱ against ا, ؤ against و, ئ against ي or ى,
  and ء against nothing. When comparing, it ignores only what does not
  change the word: kashida (ـ), ى versus ي, and a hamza typed as a
  separate combining mark. It looks at names in code, not comments or
  strings, and at the open file only (whole-project checking can come with
  the Burhan library). The warning sits beside Lean's own diagnostics; a
  transaction filter merges the two lists so neither replaces the other.
  See `docs/screenshots/hamza.png`.
* **Fonts** are bundled so every student sees the same glyphs: DejaVu Sans
  Mono (covers ℕ ∀ λ ⟨ ⟩ ≤ ⊢) for Latin and math in code, Noto Naskh
  Arabic for Arabic letters in code (the mono font is limited with
  `unicode-range` so Arabic always falls through to Naskh), and Noto Kufi
  Arabic for the interface. Licences are in
  `src/assets/fonts/`.
* **App icons** use the Katib Qalam logo (a reed pen writing a stroke).
  `src-tauri/icons/` holds every size; `public/` holds the favicons for the
  browser and Docker versions. `npx tauri icon path/to/logo.png` regenerates them.

## Next phases (from the plan)

* Phase 2: Lean's interactive infoview (clickable subexpressions, widgets) in place of the plain-text goals panel.
* Phase 3: semantic highlighting from Lean, completion polish, tabs, command palette, build-and-run with a terminal panel.
* Phase 4: one installer per platform with Lean and the prebuilt Burhan library inside, signing and auto-update.

## Licence

Apache-2.0, like the Lean libraries it builds on. Fonts keep their own
licences (OFL for Noto, Bitstream Vera/DejaVu licence for DejaVu).
