# Katib_info.md: handoff notes for whoever continues Katib

This file is for the next developer, most likely Claude Code on Zouhair's
Windows PC. It says what Katib is, how it is built, where each piece lives,
how to run and test it, the rules the author set, and what is left.
Read it before changing anything. Version: **0.3.0** (12 December 2026).

---

## 1. What Katib and AlBurhan are

* **AlBurhan (البرهان)** is Zouhair's Arabic programming language. It is an Arabic
  front end on **Lean 4**: Arabic keywords and tactics declared with Lean's
  own `macro`, `syntax`, `notation` and `macro_rules`, so AlBurhan code is Lean
  code. His own AlBurhan syntax project lives on his PC at
  `C:\Users\hp UCGS.ma\Desktop\Lean arabic` (a folder with a space in its
  path, and a user folder with a space too). The motto is Al-Baqarah 2:111,
  «قُلْ هَاتُوا بُرْهَانَكُمْ إِن كُنتُمْ صَادِقِينَ».
* **Katib (كاتب)** is the editor for AlBurhan, and for plain Lean. The name comes
  from Al-Baqarah 2:282, «وَلْيَكْتُب بَّيْنَكُمْ كَاتِبٌ بِالْعَدْلِ». Its logo
  is the **Qalam**: a reed pen writing a stroke (app icons in
  `src-tauri/icons/`, favicons in `public/`, the header icon in `src/main.ts`).
  AlBurhan's own logo is a separate thing (⊢ before ب), not used inside Katib.
* Internal names still say `alburhan-editor` / `alburhan` (Rust crate, Docker
  image, environment variables `ALBURHAN_*`). They were kept so earlier build
  steps keep working. Renaming them is fine but not urgent.

## 2. The author's design rules (do not break these)

1. **Hamza variants are different words.** أ إ آ ٱ ا, ؤ و, ئ ي ى, ء are never
   folded together, in search, rename, completion or anything else. Katib
   only *warns* when two names in a file differ only by hamza
   (`src/editor/hamza.ts`). The rename tests check that renaming «أكبر»
   leaves «اكبر» alone.
2. **The editor must handle plain Lean.** An English `.lean` file opens left
   to right with goals, errors and hover, like any Lean editor.
3. **AlBurhan's terms must be easy to change.** If the community changes a term,
   changing it must be easy; the old term should stay as a deprecated alias.
   For Katib this means: **no AlBurhan word list is hard-coded**. Katib learns
   the keywords and tactics from the open project's macro/syntax/notation
   lines (`src/project/vocabulary.ts`). A renamed term in the AlBurhan library
   shows up in the editor as soon as the file is saved. The plan for AlBurhan
   itself: one vocabulary file mapping Arabic terms to Lean, with old terms
   kept as deprecated aliases.
4. **Installing must be simple.** Decision of 12 December 2026: **up to version
   1.0, `pip install alkatib` is the main way to install** (like Jupyter). The
   desktop installers (Tauri: .exe, .dmg, .deb with Lean inside, nothing else
   to install) come **after 1.0**. Keep the Tauri code working meanwhile.
   Publishing to PyPI needs Zouhair's yes; it has not been done.
5. Right to left first. Arabic files open right to left; Lean inside a line
   stays a left-to-right run that never flips.
6. He writes English in this project chat; the interface is Arabic.

## 3. Architecture

```
            ┌──────────────── the page (TypeScript, CodeMirror 6) ────────────────┐
            │ src/main.ts: file tree, tabs + split, editors, goals panel, status   │
            │ src/lsp/*: @codemirror/lsp-client, one Workspace, many open files    │
            │ src/host/*: the only code that talks to the outside world            │
            └──────────────┬──────────────────────────┬────────────────────────────┘
                 Tauri IPC │                          │ WebSocket /lsp (JSON frames)
      ┌────────────────────┴─────┐      ┌─────────────┴──────────────────────────────┐
      │ src-tauri (Rust)          │      │ python/katib/server.py   (pip install)     │
      │ lsp.rs: lake serve        │      │ scripts/ws-bridge.mjs    (dev + Docker)    │
      │ files.rs: project files   │      │ both: files of the project + lake serve    │
      └───────────────────────────┘      └────────────────────────────────────────────┘
                              lake serve (Lean's language server), one per page
```

* **Front end**: Vite + TypeScript + CodeMirror 6 + `@codemirror/lsp-client`.
  A Lezer grammar (`src/editor/alburhan.grammar`) highlights Lean and Arabic;
  its keyword sets are mutable and filled from the project.
* **Hosts** (`src/host/`): `Host` in `types.ts` is the interface (project info,
  read, write, create folder, delete, rename, start Lean, send LSP). Two
  implementations: `tauri.ts` (desktop) and `websocket.ts` (browser: pip,
  Docker, development). `index.ts` picks one; with `VITE_ALBURHAN_BRIDGE=same-origin`
  the page talks to `/lsp` on the server that served it and passes `?token=`
  on (then removes it from the address bar).
* **WebSocket protocol** (same for the Python server and the Node bridge):
  page → server `{t:"start"}`, `{t:"lsp", m}`, `{t:"req", id, op, ...}` with
  `op` one of `projectInfo, listProjects, openProject, browse, read, write,
  readExternal, mkdir, delete, rename`; server → page `{t:"started", command}`,
  `{t:"lsp", m}`, `{t:"exit", code}`, `{t:"log", line}`, `{t:"res", id, ok, value|error}`.
  Every path is checked to stay inside the open project (also through
  symlinks), and the project folder itself can never be deleted or renamed.
  **If you add an op, add it to all three places**: `python/katib/project.py`,
  `scripts/ws-bridge.mjs`, `src-tauri/src/files.rs` (+ `lib.rs`), and the
  `Host` interface. (Exception: `browse`, which lists a folder for the
  "open a project" window, exists only in the two browser servers; the
  desktop app has the system's folder dialog. `Host.browse` is optional.)
* **Opening a project** (0.3.0): `openProject` takes a folder (the Lake
  project that holds it opens: the nearest folder upwards with a lakefile)
  or a `.lean` / `.brhn` file (its project opens, and `ProjectInfo.file`
  names the file so the page shows it). The pip server lets the page open
  and browse any folder of the computer (it answers 127.0.0.1 only, with the
  token; a whole drive is refused). The Node bridge (Docker) keeps the page
  inside `ALBURHAN_PROJECTS` and the starting project, unless
  `ALBURHAN_OPEN_ANYWHERE=1` (development only).
* **The computer's own folders in Docker** (0.3.0): `KATIB_HOST_MOUNTS`
  ("inside=outside" pairs, `|`-separated: `/host/c=C:\|/host/d=D:\` on
  Windows, `/host=/` on Ubuntu) lists folders of the computer shared with
  the container. `ws-bridge.mjs` lets the page open them, writes paths back
  the user's way (`toShown`: `shown` on folder entries and listings,
  `shownRoot` in `ProjectInfo`) and reads typed or pasted ones (`fromShown`;
  a container path inside the allowed areas is kept as it is, so `/projects`
  still works with `/host=/`). `KATIB_HOST_HOME` is where the folder window
  starts. A whole drive is refused as a project. `docker-compose.windows.yml`
  (C:) and `docker-compose.linux.yml` (`/`, run as `KATIB_UID:KATIB_GID`)
  set this up and bind 127.0.0.1 only (`ports: !override`, Compose 2.24+).
  `windows/katib.ps1` writes `docker-compose.drives.local.yml` (git-ignored)
  for every fixed drive, starts Docker Desktop and the container if needed,
  and opens `?project=<path>`; `windows/install.ps1` registers `.brhn`, the
  folder menu and shortcuts in HKCU. `linux/katib.sh` and `linux/install.sh`
  do the same with a `.desktop` file and a MIME type. The page drops
  `?project=` from the address once it is open, and says why when it failed.
* **AlBurhan without «»** (0.3.0): Lean prints names it cannot parse in «»
  (`«مربع» («س» : عدد)`). `HostTransport` in `src/lsp/lean.ts` remembers the
  ids of hover, completion, signature and goal requests about AlBurhan files
  (`speaksAlBurhan`: `.brhn`, or a file with `import AlBurhan`) and passes their
  answers, and the diagnostics of those files, through `withoutGuillemetsDeep`
  (`sources.ts`): «x» becomes x when x is a plain name; `data`, `uri`,
  `range` and `command` go back to Lean unchanged. F2 in such files writes
  the new name without «» (`alburhanSpelling` in `refactor.ts`), except where
  the file wrote «» (a `def «طول»` in a library file). Import lines keep
  their «»: Lean reads the header before AlBurhan's parser exists.
* **AlBurhan files without `import AlBurhan`** (0.3.0): `src/lsp/header.ts`.
  For a `.brhn` file whose text has no `import` / `prelude` / `module`
  before its first command, `HostTransport` sends Lean `import AlBurhan\n` +
  the text and moves every position one line down going out (`didChange`
  ranges, request positions) and one line up coming back (answers,
  diagnostics, `fileProgress`; `shiftLines` follows `uri` fields and
  `WorkspaceEdit.changes`; nothing goes above line 0, so "unknown module
  prefix 'AlBurhan'" lands on the first line). It keeps its own copy of the
  text (`applyChange`) and, when an import line appears or goes, closes and
  reopens the file in Lean. The import graph treats such a file as
  importing `AlBurhan`. `ws-bridge.mjs` puts `KATIB_ALBURHAN_LIB` on
  `LEAN_PATH` for projects with no `AlBurhan.lean` and no
  `.lake/packages/alburhan` (Lake keeps an inherited LEAN_PATH after its own
  folders); the Dockerfile builds AlBurhan (stage `alburhan-src`: GitHub, or
  `KATIB_ALBURHAN_SRC` through `additional_contexts`) into
  `/opt/alburhan/alburhan`. The pip server does not do this yet.
* **Right-to-left AlBurhan lines** (0.3.0): `computeIsolates` in
  `src/editor/bidi.ts`. Arabic tokens and the signs between them are left
  to the browser's bidi in the RTL line (brackets and `<` mirror);
  arithmetic is an LTR isolate, with RTL isolates for the calls in it; each
  number and each Latin word is an LTR isolate, and so are
  multi-character signs (`:=`, `=:`, the arrow `<=`); a line of English Lean
  is one LTR isolate; comments have their own.
* **Accessibility** (0.3.0): `src/ui/a11y.ts` sets `data-theme`,
  `data-contrast` and `--code-size` on `<html>`; `style.css` defines every
  colour as a variable in four sets (day, night, high contrast, both), and
  the syntax colours in `language.ts` are `var(--syn-…)`.
* **AlBurhan files** (0.3.0): `.brhn` files are sources (`src/project/sources.ts`):
  listed by all three servers, sent to Lean with language id `lean4`, read for
  the import graph and the words, renamed with their importers. Only `.lean`
  files are modules (Lake builds those), so `.brhn` files import but are
  never imported. A file keeps its extension when renamed.
* **Switching projects** disposes of the old `LeanConnection` *before* closing
  the editors (`conn.dispose()` in `loadProject`): lsp-client sends `didClose`
  a microtask later, which otherwise overtook the new server's start and
  reached it before `initialize`; real Lean stops on that.
* **Lean**: `lake serve` in the project folder, one process per page. Katib
  uses standard LSP plus Lean's `$/lean/plainGoal`, `$/lean/plainTermGoal`
  and `$/lean/fileProgress`.
* **pip package** (`python/katib/`): standard library only. `cli.py` (the
  `katib` command), `server.py` (HTTP for the page, `/lsp` WebSocket, token,
  Host/Origin checks, 127.0.0.1 only), `websocket.py` (RFC 6455, enough for
  the page), `project.py` (file ops), `lean.py` (find lake; install elan and
  the toolchain on first run, asking first). The built page goes in
  `katib/static/` and the examples in `katib/examples/` at build time (both
  git-ignored).
* **Docker**: `Dockerfile` builds the page and installs Lean in the image;
  `docker/entrypoint.sh` copies the examples into `/projects` on first run and
  starts `ws-bridge.mjs` serving the page. `docker-compose.lean-arabic.yml`
  mounts his Windows folder as `/projects/lean-arabic`.

## 4. Source map

| File | Role |
|---|---|
| `src/main.ts` | App shell. Doc model (one `EditorView` per tab, hidden when not shown), panes and split, tabs, file tree actions, saving, rechecking importers, module graph, vocabulary relearning, project menu, session restore (`localStorage katib.session:<root>`), file commands: `newFile`, `newFolder`, `renameItem`, `removeItem`, `renameSymbol` (F2), `applyFileEdits`, `liveContents`. `window.katib` exposes internals for tests. |
| `src/editor/alburhan.grammar`, `tokens.ts`, `keywords.ts` | Lezer grammar; external specializers read keyword sets that `setProjectVocabulary` fills. Run `npm run grammar` after editing the grammar. |
| `src/editor/language.ts` | Highlight colours (keyword #7a1fa2, tactic #a3460c), folding. |
| `src/editor/bidi.ts` | Right-to-left layout of mixed lines; Lean runs are LTR isolates. |
| `src/editor/abbrev.ts` | Backslash input (`\to` → →) from `@leanprover/unicode-input`, plus Arabic aliases (`\لكل` → ∀). |
| `src/editor/hamza.ts` | The hamza warning. |
| `src/editor/alburhan-keywords.json` | A few fallback words for files outside a project. Not the source of truth. |
| `src/lsp/lean.ts` | LSP client config, Lean requests, didSave, restart of one file, F12 / Shift+F12 keys. |
| `src/lsp/workspace.ts` | `KatibWorkspace`: many open files on one server; wraps the client's position mapping so references in closed files work. |
| `src/project/imports.ts` | Import lines, file ↔ module names (Arabic parts in «»), source folders from the lakefile, the module graph, dependents. |
| `src/project/vocabulary.ts` | Learns AlBurhan keywords and tactics from `macro`/`syntax`/`notation`/`macro_rules`, ignoring `(name := …)`-style options. |
| `src/project/refactor.ts` | Edits across files: moved files → module renames → import edits; renaming a name by whole word outside comments and strings; LSP edits to offsets; `cleanPath` for typed paths. Pure functions, unit-tested. |
| `src/ui/filetree.ts` | File tree, folders, right-click menu, F2/Delete keys. |
| `src/ui/relations.ts` | "Imports / imported by" panel and the module map. |
| `src/ui/preview.ts` | Preview window for changes across files; small text and yes/no windows. |
| `src/ui/layout.ts` | Movable windows: the files panel and the Lean panel get a title bar (drag to undock and move, ⧉/⇲ float/dock, × hide), resize handles between columns and between split panes, header toggles, layout saved in `localStorage katib.layout`; `movableDialogs()` lets every dialog move by its title. Docked layout is a 5-column grid driven by CSS variables (`--col-files`, `--col-goals`…); phones keep the stacked layout. |
| `src/ui/folderpicker.ts` | The "open a project" window (browser versions): walks folders through `Host.browse`, marks Lake projects and AlBurhan folders, opens a folder or a source file. |
| `src/project/sources.ts` | `.lean` and `.brhn` are sources; `ALBURHAN_HEADER` for new `.brhn` files. |
| `src/ui/goals.ts`, `progress.ts` | Arabic goals panel; checking progress in the gutter. |
| `src/i18n.ts` | All Arabic interface strings (`ar`). |
| `src/style.css` | All styles; `[hidden]{display:none!important}` matters (CodeMirror sets display:flex). |
| `src-tauri/src/lsp.rs` | Starts `lake serve`, frames LSP, restarts it. Finds lake: `ALBURHAN_LSP_CMD`, bundled toolchain (future), PATH, `~/.elan/bin`. |
| `src-tauri/src/files.rs` | Project files for the desktop app (open, read, write, create folder, delete, rename, read external), all path-checked; starter project on first run. |
| `scripts/ws-bridge.mjs` | Node bridge for development and Docker. |
| `scripts/mock-lean-server.mjs` | Stand-in Lean server for tests: diagnostics, goals (also after `البرهان`), hover, definition, references, rename across project files. |
| `scripts/build-wheel.sh` | Builds the pip wheel and sdist into `dist-py/`. |
| `python/katib/*` | The pip package (see section 3). |
| `examples/hello` | Starter project: Arabic examples and `Hello/PlainLean.lean`. |
| `examples/alburhan-arabic` | A small fully Arabic project built on macros: `البرهان/صيغة.lean` (syntax: عرف، دالة، قيم، تحقق، مبرهنة … البرهان، اذا/فان/والا، tactics بالانعكاس، بالتبسيط، بالحساب، افتح، قدم), `البرهان/حساب.lean`, `البرهان/تمارين.lean`. **Not yet checked with real Lean.** |
| `tests/unit/*.test.ts` | Node unit tests (`npm test`). |
| `tests/python/test_katib.py` | Tests of the pip package. |
| `tests/check_editor.py`, `webkit_harness.py`, `run-webkit-checks.sh`, `check_phone.py` | End-to-end checks in WebKitGTK (Linux, xvfb, xdotool). Modes: main, plain, bidi, project. |
| `docker-compose.lean-arabic.yml` | Docker with his Windows folder mounted. |

## 5. Build, run and test

### On Windows (his PC)

Prerequisites: Node 20+, Python 3.9+, Git. For the desktop app also Rust
(rustup) and Visual Studio Build Tools ("Desktop development with C++").
Lean: `katib` installs elan on first run, or install it by hand from
https://lean-lang.org/install/.

```powershell
npm install
npm test                                          # unit tests
$env:PYTHONPATH="python"; python -m unittest discover -s tests/python
python -m pip install build
$env:PYTHON="python"; bash scripts/build-wheel.sh  # needs Git Bash; or run its steps by hand
pip install dist-py\katib-0.2.0-py3-none-any.whl
katib "C:\Users\hp UCGS.ma\Desktop\Lean arabic"
```

Without bash, the wheel build is: `npm run grammar`, then
`$env:VITE_ALBURHAN_BRIDGE="same-origin"; npx vite build --outDir python/katib/static --emptyOutDir`,
copy `examples/alburhan-arabic` and `examples/hello` (without `.lake`) into
`python/katib/examples/`, then `python -m build --wheel --outdir dist-py python`.

For quick work on the page: `npm run bridge` (Node bridge on
ws://127.0.0.1:1421) plus `npm run dev` (http://127.0.0.1:1420), or
`npm run tauri dev` for the desktop app. `ALBURHAN_PROJECT` picks the starting
project; `ALBURHAN_LSP_CMD="node scripts/mock-lean-server.mjs"` (or
`KATIB_LSP_CMD` for the pip server) uses the stand-in instead of Lean.

### On Linux

Same commands. The end-to-end checks:
`PYTHON=python3.12 bash tests/run-webkit-checks.sh` (needs xvfb, xdotool,
python3-gi, gir1.2-webkit2-4.1). `REAL=1` runs them against real `lake serve`.
Desktop package: `npx tauri build --bundles deb`. Rust tests: `cd src-tauri && cargo test`.

### Docker

`docker compose up --build`, then http://localhost:8080. Any folder of the
computer: `windows\katib.cmd [path]` (all drives) or `linux/katib.sh [path]`;
the AlBurhan repository alone:
`docker compose -f docker-compose.yml -f docker-compose.alburhan.yml up --build`.

## 6. Features and how they work

* **Direction**: a file with Arabic letters opens right to left, one without
  opens left to right. Ctrl+Alt+Shift+D or the status-bar button switches the
  whole file; Ctrl+Alt+D flips one line. Within a line, numbers and
  Latin words are left-to-right isolates (`bidi.ts`); the Left arrow moves left on screen.
* **Hamza warning**: see rule 1.
* **Backslash input**: `\` + name, Tab completes, Escape cancels; Arabic aliases.
* **Goals panel**: Arabic labels, hypotheses split into names and types, rows
  follow the file's direction.
* **Plain Lean**: see rule 2; `examples/hello/Hello/PlainLean.lean`.
* **Projects**: the whole Lake project as a tree; `.lake`, `build`, `.git` are
  skipped. Big Lake packages (Mathlib, Batteries…) are not scanned.
* **Tabs and split**: one `EditorView` per open file, each told to Lean
  separately (didOpen/didClose). Split view has two panes; Ctrl+Alt+\ moves a
  tab across. The session (open tabs) is remembered per project.
* **Links between files**: import lines are links (Ctrl+click); F12 and
  Shift+F12 work across files, including closed ones; the relations panel and
  the module map come from `imports.ts`. Saving a file restarts Lean's check
  of the open files that import it (directly or not).
* **Keyword discovery**: on load and on every save, `learnVocabulary` reads
  all project `.lean` files (and small Lake packages), collects quoted atoms
  from `macro`, `syntax`, `notation`, `macro_rules` (category `tactic` →
  tactic colour, otherwise keyword colour), and reconfigures the language in
  every open editor. The sidebar lists each word with the file it came from.
* **File management**: right-click menu in the tree, or the "+ ملف" / "+ مجلد"
  buttons. New file and folder; rename or move (a path with folders moves it;
  Arabic names fine); delete (asks, names the files that import it). Renaming
  or moving a `.lean` file or a folder rewrites every `import` that names its
  modules (Arabic parts written in «»), after a preview. Unsaved changes in
  moved files are saved first; their tabs follow the new names.
* **Renaming a name (F2)**: asks for the new name (Arabic gets «» added in
  plain Lean files, not in AlBurhan files),
  then uses Lean's `textDocument/rename` when the server advertises it,
  otherwise a whole-word search across the project outside comments and
  strings. A preview shows every changed line first. Open files are changed
  in the editor and saved; closed files are changed on disk.
* **pip / Jupyter-style**: `katib [folder|file]`, `katib example [folder]`,
  `--port`, `--no-browser`, `--yes`. The token is required for the page (then
  kept in an HttpOnly, SameSite=Strict cookie) and for `/lsp`; other Host
  headers and Origins are refused (DNS rebinding, other sites).

## 7. What was tested and what was not

Tested for 0.3.0 (Zouhair's Windows 11 PC, in Docker, 12 December 2026): 40
Node unit tests, `tsc` and `vite build`; 9 Python tests (python:3.12-slim);
39 browser checks in Chromium (Playwright, in a container made from the
`alburhan-editor` image) against **real Lean 4.36.0** on a copy of the AlBurhan
repository: the "open a project" window, `Examples.brhn` checked by Lean with
no errors and `7` shown for `قيم العدد + 2`, AlBurhan's words learned (51
keywords, 9 tactics), the movable windows (undock, move, keep on screen,
remembered after reload, dock, resize, hide, split handle), a new `.brhn`
file, Ctrl+O, the phone layout. That script is not in the repository (it
needs Playwright); the WebKitGTK checks below were not rerun for 0.3.0.
Then, the same day, 45 unit tests and 61 browser checks: the mouse wheel
scrolls the editor (it had no height of its own), no «» in goals, hovers and
messages of AlBurhan files with real Lean, and the computer's paths through
stand-ins for a Windows C: drive and an Ubuntu `/` (KATIB_HOST_MOUNTS).
Not tested for 0.3.0: the Rust side (no Rust toolchain on the PC; the
changes are small: `.brhn` in the file list, `open_project` taking a file),
the pip server running on Windows itself. The launchers and installers in
`windows/` and `linux/` were parsed (PowerShell parser, `sh -n`) and their
Compose files checked with `docker compose config`, but not run; Docker
with a real drive shared was tried only to list `C:\`.

Tested for 0.2.0 (Linux sandbox, 12 December 2026): 34 Node unit tests, 7 Python tests,
Rust tests, 48 project checks in WebKitGTK through the Node bridge and again
through the pip wheel installed in a clean virtual environment, the older 40
checks (Arabic file, plain Lean, bidi), token/host/origin refusals with curl.
Version 0.1 also tested the Tauri app under a virtual display and the Docker
image (without its Lean step).

**Not tested**:

* **Real Lean.** The sandbox cannot download Lean, so everything ran against
  `scripts/mock-lean-server.mjs`. First thing to do on the PC: run Katib on
  `examples/alburhan-arabic` and on his own project with real Lean. The Arabic
  example's macros were written carefully but never compiled.
* **Windows and macOS** (the page in Edge/Chrome/WebView2, paths, the
  console with Arabic text, `lake serve` started from Python on Windows).
* **`katib`'s Lean install step** (downloads elan from GitHub and runs
  `elan-init.ps1 -NoPrompt 1 -DefaultToolchain none` on Windows,
  `elan-init.sh -y --default-toolchain none` elsewhere, then
  `elan toolchain install <lean-toolchain>`). Check it on a machine without
  Lean. His user folder has a space (`hp UCGS.ma`); if elan or Lake
  stumbles on it, setting `ELAN_HOME` to a folder without spaces is the
  escape hatch (Katib honours it).
* Lean's real `textDocument/rename` (the mock's answer has the same shape).
* The desktop app's new file commands, end to end (Rust side unit-tested).
* A real phone in 0.2.0.

## 8. Known issues

* Mixed lines like `دالة «ضعف» («ن» : Nat)` can look out of order in a
  right-to-left file: an Arabic name inside a Lean run is drawn by the browser's
  bidi algorithm. Existing since 0.1, not changed in 0.2.
* Renaming by text (when Lean offers no rename) can also change a field
  access `x.f` when renaming `f`; the preview shows it before anything changes.
* Keyword discovery reads quoted atoms, and `arSym "…"` / `symbol "…"` in a
  parser registered with `@[term_parser]` (or another category). A keyword
  built another way (an
  `elab` with a custom parser, say) is not found.
* Folders made in Katib with no file inside are remembered only until the
  page reloads (the server lists files, not empty folders).
* `setuptools` prints warnings about `katib.static` not being a package when
  building the wheel; harmless.
* The old Debian `pip wheel` fails on this package (`install_layout`); use
  `python -m build` in a fresh virtual environment, as the script does.

## 9. Next steps

From the plan (https://claude.ai/artifact/3HmqxFQy7ZbM7aEJecBYtf) and this round:

1. Run with real Lean on his project; fix whatever real Lean shows (goals
   format, rename, progress).
2. Test `pip install` on Windows; then, with his yes, publish to PyPI (name
   `katib` must be checked for availability first; another name may be needed).
3. Lean's interactive infoview in place of the text goals panel.
4. Semantic highlighting from Lean, completion polish, command palette,
   a terminal panel for `lake build` / `lake exe`.
5. Settle with the AlBurhan library: one vocabulary file (Arabic term → Lean),
   deprecated aliases; Katib could read it directly and show deprecation
   warnings for old terms.
6. After 1.0: desktop installers with Lean and the AlBurhan library inside,
   signing, auto-update.

## 10. Git history

```
ce0412d 2026-12-12 Projects with several files: tree, tabs, split view, links between files, learned keywords, file management and renaming
af5ec84 2026-12-12 Katib logo (Qalam) integrated: app icons, favicon, header icon (0.1.1)
69c6036 2026-12-11 Plain Lean files open left to right; editor renamed Katib (كاتب)
eb2ee21 2026-12-11 Keep LF line endings for container scripts on Windows
8a2b087 2026-12-11 Docker version: editor in the browser with Lean inside
66d9ec8 2026-12-11 Warn when two names differ only in hamza; keep bidi runs whole
29dd79a 2026-12-11 AlBurhan editor prototype, phase 1
```

The commit after `ce0412d` adds the pip package, version 0.2.0, the README
and this file. Later commits add the bilingual licence section and
TRADEMARKS.md, then version 0.3.0 (AlBurhan files, opening projects, movable
windows). The repository is on GitHub:
https://github.com/ArabicComputerScience/Katib (the AlBurhan language is
https://github.com/ArabicComputerScience/Alburhan). Commit messages end with
a `Co-Authored-By` line for Claude.
