# كاتب · Katib, the AlBurhan editor (0.3.13)

Katib (كاتب) is an editor for AlBurhan and Lean 4 that is right-to-left
from the ground up: CodeMirror 6 talking to Lean's own language server
(`lake serve`), in your browser like Jupyter (`pip install alkatib`), in a
Tauri 2 desktop app, or in Docker. Its name comes from
Al-Baqarah 2:282, «وَلْيَكْتُب بَّيْنَكُمْ كَاتِبٌ بِالْعَدْلِ». AlBurhan is the
language; Katib is the editor. Folder, package and image names still say
`alburhan-editor`, so earlier build steps keep working.

It also edits **plain Lean**: an ordinary English `.lean` file opens left
to right, like in any Lean editor, with goals, errors and hover from Lean
(see `examples/hello/Hello/PlainLean.lean`).

This is a working prototype, not a release yet.

## New in 0.3.0

* **AlBurhan files (`.brhn`)** are first-class: they show in the file tree,
  open right to left, and are checked by Lean like `.lean` files (a `.brhn`
  file is a Lean file that starts with `import AlBurhan`). They take part in
  the links between files: `import AlBurhan` is a link, the side panel shows
  what they import, saving the AlBurhan library rechecks them, and moving a
  library file rewrites their imports. They are not modules: Lake builds
  modules from `.lean` files only, so no file can `import` a `.brhn` file.
  A new file in a project with `.brhn` files is a `.brhn` file and starts
  with `import AlBurhan`. AlBurhan's arrows are typed `\from` (⟵) and `\mf` (↤),
  `\l` (←) and `\r` (→), the characters of Lean in VS Code. A line reads
  right to left, and so does `←`: `عدد ← نص` is a function from عدد to نص.
  For AlBurhan files Katib shows Lean's `→` in goals, hovers and messages
  as `←`, in the same order (`عدد ← نص`), as `افحص` does; its function arrow `<=` is shown as typed (the
  right-to-left layout would otherwise mirror it into `=>`). In the list
  after `\`, the arrow keys choose an abbreviation and Enter or Tab takes
  the chosen one (Lean's own completions wait until the abbreviation is
  done, so a late answer no longer resets the choice).
  AlBurhan's words are learned from its library, including the ones it
  declares with `arSym "…"` (`و`, `أو`).
* **Open a project from anywhere**, also in the browser versions (pip and
  Docker): "فتح مجلد…" or **Ctrl+O** opens a window that walks the folders,
  marks Lake projects (مشروع Lean) and folders with AlBurhan files (البرهان), and
  opens a folder (the whole Lake project that holds it) or a `.lean` /
  `.brhn` file (its project, with that file in front). Recent projects are
  one click away. `katib Examples.brhn` opens the file and its project.
  With pip and the desktop app any folder of your computer can be opened;
  Docker too, on Windows and Ubuntu, with `windows\katib.cmd` or
  `linux/katib.sh` (see [Opening any project on your computer](#opening-any-project-on-your-computer)).
* **Part of Windows and Ubuntu.** `windows\install.ps1` (or
  `linux/install.sh`) makes a double click on a `.brhn` file open it in
  Katib, adds "Open in Katib" to folders, and puts Katib in "Open with" for
  `.lean` files.
* **AlBurhan without «».** Lean writes Arabic names in «» (`«مربع» («س» : عدد)`)
  because its own parser cannot read them; AlBurhan can, so in AlBurhan files
  (`.brhn`, or a file that imports AlBurhan) Katib shows goals, messages,
  hovers and completions without them (`مربع (س : عدد) : عدد`), and a
  renamed name is written plainly. Only `.lean` files without AlBurhan, and
  `import` lines (read before AlBurhan is loaded), keep the «» Lean needs.
* **The mouse wheel scrolls the editor.** The editor had no height of its
  own, grew as tall as the file, and only the keyboard could move through
  it.
* **No `import AlBurhan` needed.** A `.brhn` file can start straight with
  AlBurhan code; Katib adds `import AlBurhan` for Lean, out of sight, and keeps
  every message, goal and error on the line you see. New `.brhn` files start
  empty. A file with its own `import` lines is sent as it is (typing one in
  works too). Any project can have `.brhn` files: the Docker image has
  AlBurhan built in and gives it to projects that have no AlBurhan of their own
  (`KATIB_ALBURHAN_LIB`). With Lean alone (lake, VS Code) a `.brhn` file still
  needs its `import AlBurhan` line.
* **AlBurhan code reads right to left, brackets included.** `(س : عدد)` was
  drawn as `س) : عدد(`: brackets and signs between Arabic words were treated
  as left-to-right. Now Arabic code flows right to left with its brackets
  mirrored, `:=`, `=:` and the arrow `<=` keep their shape, and a comment
  stays at the end of its line.
* **Arithmetic reads left to right.** In `عرف جمع (س ص : عدد) : عدد =: س + ص`
  the line reads right to left, but `س + ص`, `10 - 4` or `(ن + 1) * مضروب ن`
  (the signs `+ - * / % ^`) read as in mathematics; a call inside, such as
  `مضروب ن`, stays right to left (`src/editor/bidi.ts`). Comparisons follow the
  line: `<`, `>`,
  `≤` and `≥` are mirrored, as in Arabic mathematics. `<=` after `دالة`, `λ`
  or `|` is the function arrow and is shown as typed; elsewhere it is a
  comparison and is mirrored, so `≤` is clearer there.
* **Accessibility** (◐ in the header, also on a phone): colours automatic
  (as the system), day or night; contrast automatic, normal or high; the
  size of the code text (A− / A+, 12 to 28 px, for the editor, goals and
  messages). The choices are remembered. Every colour of the page and of
  the code changes with them; measured contrast of the code colours is at
  least 4.5:1 (WCAG AA) in day and night, and at least 7:1 (AAA) in high
  contrast. Focus rings are thicker in high contrast.
* **Windows that move.** The project panel (files) and the Lean panel
  (goals and messages) have a title bar. Drag a handle to resize a panel;
  drag its title to undock it into a floating window that you move
  anywhere and resize from its corner; ⧉ undocks, ⇲ (or a double click on
  the title) docks it back; × hides it, and the header buttons
  (الملفات، الأهداف) show and hide the panels. The two files of the split
  view have a handle between them too. Dialogs move by their title. The
  layout is remembered; "الترتيب الأصلي" puts everything back. On a phone
  the stacked layout stays as it was.

![Goals at the cursor](docs/screenshots/goals.png)

## Install it like Jupyter: `pip install alkatib`

Up to version 1.0, pip is the main way to install Katib. You need Python
3.9 or newer (the same Python you would use for Jupyter). Nothing else:
no Node, no Rust, no Docker.

```bash
pip install alkatib      # the PyPI package is called alkatib; the command is katib
cd "C:\Users\hp UCGS.ma\Desktop\Lean arabic"   # any Lean project folder
katib
```

`katib` starts a small server on this computer only (127.0.0.1), prints an
address with a secret token (like Jupyter's) and opens your browser on the
project in the current folder. Or name the folder or a file in it:
`katib "C:\Users\hp UCGS.ma\Desktop\Lean arabic"`. Folder names with
spaces or Arabic letters are fine.

* **First run without Lean**: Katib asks before installing elan (Lean's own
  installer) in your user folder, then the Lean version your project names
  in `lean-toolchain`, and shows their progress. `katib --yes` installs
  without asking. Without Lean, Katib still opens and edits files, but
  nothing is checked.
* **A first project**: `katib example` copies a small, fully Arabic AlBurhan
  project (`examples/alburhan-arabic`) into `./alburhan-arabic`.
* **Options**: `--port 9000`, `--no-browser` (only print the address),
  `--version`. Ctrl+C stops it.
* **Mathlib projects**: run `lake exe cache get` once in the project, or
  Lean builds Mathlib itself (hours).
* **Building the package yourself**: `PYTHON=python3 bash scripts/build-wheel.sh`
  (needs Node for the page and Python's `build` package) writes the wheel
  and the source package to `dist-py/`. A version tag (`v0.3.1`…) builds them
  in GitHub Actions, attaches them to a GitHub release and publishes them on
  PyPI as `alkatib` (`.github/workflows/release.yml`).

The desktop installers (`.exe`, `.dmg`, `.deb` with Lean inside, nothing
else to install) come after version 1.0. The Tauri app in `src-tauri/`
keeps working in the meantime.

## Open it from GitHub Pages, with Lean on your computer

The page is also on GitHub Pages: https://arabiccomputerscience.github.io/Katib/.
Only the page comes from there. Lean, and your files, stay on your computer,
behind a small bridge you start there, much as Jupyter pages connect to a
kernel:

1. Start the bridge in your project folder: `katib` (the pip package above)
   or, from this repository, `npm run bridge -- "C:\path\to\project"`.
2. It prints a link like
   `https://arabiccomputerscience.github.io/Katib/#bridge=ws%3A%2F%2F127.0.0.1%3A1421%3Ftoken%3D…`.
   Open it. Or open the page and paste the link (or the `ws://…` address) in
   the window it shows when no bridge answers.

The token after `#` never reaches GitHub, and the page removes it from the
address bar once read (a reload in the same tab still finds it). Keep the
link private.

The bridge refuses every other web site, so a page open in the same browser
cannot reach your files: it accepts pages it served itself, pages of the
computer (`http://localhost…`, the development server), programs that are
not browsers, and Katib on GitHub Pages with the token. `KATIB_TOKEN` sets
the token and `KATIB_PAGES_ORIGINS` the allowed sites, if you publish the
page elsewhere.

Chrome, Edge and Firefox allow this (recent Chrome may ask once for access to
the local network); Safari does not, so use Katib on your computer there.
`.github/workflows/pages.yml` publishes the page on every push to `main`
(built with `VITE_ALBURHAN_BRIDGE=pages KATIB_BASE=/Katib/`).

## Projects with several files

Katib opens a whole Lake project, not one file:

* **File tree** on the right, with folders. Right-click (or Shift+F10) a file
  or folder for: new file, new folder, rename or move, delete. F2 renames
  and Delete deletes the selected entry.
* **Tabs**: open as many files as you like; each keeps its own Lean state.
  **Split view** (جنباً إلى جنب) shows two files side by side.
* **Links between files**: the import lines are links (Ctrl+click),
  F12 goes to a definition in another file, Shift+F12 lists the uses in
  every file. The side panel shows what the file imports and which files
  import it, and "خريطة الوحدات" draws the map of the project's modules.
* **Saving rechecks**: after Ctrl+S, the open files that import the saved
  file are checked again.
* **AlBurhan's words come from the project.** Katib reads the project's own
  `macro`, `syntax`, `notation` and `macro_rules` lines and highlights the
  Arabic keywords and tactics they declare (مبرهنة، البرهان، بالانعكاس…),
  with where each one comes from. Change a word in your syntax file, save,
  and the editor follows. No list is built into the editor.
* **Renaming or moving a file** rewrites the `import` lines that name it
  in every file (with `«»` for Arabic module names), after showing a preview.
* **Renaming a name** (F2 on a definition or a use) changes it in every
  file: through Lean's own rename when the server offers it, otherwise by a
  whole-word search outside comments and strings. A preview shows every
  line before anything is written. Hamza variants count as different names.
* **Deleting** always asks first, and says which files import what you
  delete.
* **Several projects**: the project menu in the header switches between
  the Lean projects next to the open one (in Docker: those under `/projects`).

### Opening any project on your computer

Any folder or `.lean` / `.brhn` file opens: Katib opens the Lake project
that holds it (and the file, in front).

* **pip** (Windows, Ubuntu, macOS): `katib "C:\path\to\project"`, or
  `katib ~/projects/Examples.brhn`; in the page, Ctrl+O browses the whole
  computer.
* **Desktop app**: "فتح مجلد…" (Ctrl+O) shows the system's folder dialog,
  or start `Katib.exe "C:\path\to\project"`.
* **Docker on Windows**: `windows\katib.cmd` starts Katib with every fixed
  drive (C:, D:, …) shared and opens the browser; `windows\katib.cmd
  "C:\path\to\project"` (or a `.brhn` file) opens that project. The folder
  window starts in your user folder and shows Windows paths; a path copied
  from Explorer can be pasted into it. Without the script:
  `docker compose -f docker-compose.yml -f docker-compose.windows.yml up --build` (C: only).
* **Docker on Ubuntu**: `linux/katib.sh [folder or file]`, or
  `KATIB_UID=$(id -u) KATIB_GID=$(id -g) docker compose -f docker-compose.yml -f docker-compose.linux.yml up --build`.
  The whole file system is shared, and Katib runs as you, not as root.
* **From Explorer / Files**: run `powershell -ExecutionPolicy Bypass -File windows\install.ps1`
  (or `sh linux/install.sh`) once: a double click on a `.brhn` file opens
  it in Katib, a right click on a folder (Windows 11: "Show more options")
  has "Open in Katib", and `.lean` files have Katib in "Open with". Nothing
  needs an administrator; `-Uninstall` (`--remove`) takes it away.

In these Docker modes Katib answers this computer only (127.0.0.1), since
your whole disk is shared: a phone on the Wi-Fi cannot connect. The first
time a project is opened, Linux Lean in Docker builds its `.lake` folder
for Linux; Lean on Windows rebuilds it for Windows later (only build time
is lost). To share a single folder instead, see `docker-compose.alburhan.yml`.

## Try it with Docker (nothing else to install)

All you need is Docker (Docker Desktop on Windows or macOS, or Docker
Engine on Linux). Lean, the editor and the starter project are inside the
image.

```bash
cd alburhan-editor            # the folder with this README
docker compose up --build
```

Then open **http://localhost:8080** in your browser to get Katib.

* **The first build takes a while**: it downloads Lean (a large download)
  and builds the starter project. Later starts take seconds.
* **Your files** are in the `alburhan-projects` folder next to this README,
  so they stay when you stop the container. The editor opens
  `alburhan-projects/hello`.
* **From a phone or tablet on the same Wi-Fi**, open
  `http://<your computer's IP address>:8080`, for example
  `http://192.168.1.20:8080`. To find the address: on Windows run
  `ipconfig` (IPv4 Address), on macOS `ipconfig getifaddr en0`, on Linux
  `hostname -I`. Windows may ask once whether to let Docker through the
  firewall; allow it on private networks. On a narrow screen the goals
  panel moves under the editor.
* **Only on a network you trust.** There is no login: anyone who can reach
  that address can edit your AlBurhan files and run Lean code, and Lean code
  can run programs inside the container. To allow this computer only, start
  it with `ALBURHAN_BIND=127.0.0.1 docker compose up`.
* **Another port**: `ALBURHAN_PORT=9000 docker compose up`, then
  http://localhost:9000.
* **Stop it** with Ctrl+C, or `docker compose down` if it runs in the
  background (`docker compose up -d`).
* **On Linux**, files the editor creates in `alburhan-projects` belong to
  root; `sudo chown -R $USER alburhan-projects` gives them back to you.
* **Lean's version** comes from `examples/hello/lean-toolchain`. If that
  version can't be downloaded, the build uses the latest stable Lean
  instead and says so in its output.
* **Behind a network that inspects HTTPS** (some school or company
  networks), the downloads fail with certificate errors. Pass the network's
  root certificate: `docker build --secret id=extra_ca,src=root-ca.pem -t alburhan-editor:0.3.0 .`
  then `docker compose up`.

The browser version is the same editor as the desktop app. Its
"فتح مجلد…" button (Ctrl+O) browses the folders under `/projects`: every
project inside `alburhan-projects`, and every folder you mount there.
`ALBURHAN_PROJECT=/projects/other` in `docker-compose.yml` picks the project
that opens first.

* **The AlBurhan language project** (the folder `AlBurhan` next to this one):
  `docker compose -f docker-compose.yml -f docker-compose.alburhan.yml up --build`
  mounts it as `/projects/alburhan` and opens it, `.brhn` files included.

![The editor on a phone-sized screen](docs/screenshots/phone.png)

![A plain Lean file, left to right, with its goal](docs/screenshots/plain-lean.png)

## What works

| Feature | How |
|---|---|
| Right-to-left editing of mixed Arabic, Latin and math | Every line starts on the right. Each line with Arabic code reads right to left; arithmetic, numbers and Latin words are left-to-right isolates, and a line of English Lean is one, so `ℕ → ℕ` or `n + 0 = n` never flips in it. Arrows are drawn as typed: in AlBurhan `عدد ← نص` (`\l`) is a function from عدد to نص, the arrow going to the result on the left (`src/editor/bidi.ts`). |
| Visual cursor motion | The Left arrow always moves left on screen, also across Arabic/Latin boundaries (CodeMirror's visual motion plus `bidiIsolatedRanges`). Backspace and Delete stay logical. |
| AlBurhan/Lean highlighting | Lezer grammar (`src/editor/alburhan.grammar`): Lean and Arabic keywords, tactics, `«…»` names, Western and Arabic-Indic digits, strings, nested `/- -/` comments, math symbols, bracket matching and folding. |
| Backslash math input | `\lambda` `\forall` `\to` `\N` `\l` → `λ ∀ → ℕ ←`, using Lean's own table from `@leanprover/unicode-input`. Pending input is underlined, a completion list appears after `\`, Tab completes, Escape cancels. Arabic aliases: `\لكل` → `∀`, `\يوجد` → `∃`, `\طبيعي` → `ℕ`, `\يستلزم` → `→` … (`src/editor/abbrev.ts`). |
| Errors and warnings as you type | From the Lean server: squiggles, gutter markers, and the messages at the cursor in the side panel. |
| Checking progress | Lean's `$/lean/fileProgress`, drawn as an orange bar in the gutter, plus a status line. |
| Goal at the cursor | `$/lean/plainGoal` and `$/lean/plainTermGoal` on every cursor move. The panel is right to left with Arabic labels (الأهداف، النوع المتوقع، الرسائل); each hypothesis shows its names on the right and its type as a left-to-right isolate. |
| Hover | Types and docs from the server. |
| Files | File tree of the whole project (`.lean` and `.brhn` files), tabs, split view, the «حفظ» button or Ctrl+S to save, Ctrl+Shift+S to save all, "فتح مجلد…" (Ctrl+O) to open another project, a folder or a `.brhn` file, in every version. See "Projects with several files". |
| Movable windows | Resize the panels with their handles, undock them into floating windows, move, hide and dock them back; the layout is remembered (`src/ui/layout.ts`). |
| Server restarts | If Lean exits, the editor restarts it and reopens the file. |
| Hamza check | A warning when two names in the file differ only in hamza, like `«أمر»` and `«امر»`. The names stay exactly as written; nothing is merged (`src/editor/hamza.ts`, see below). |
| Plain Lean files | A file with no Arabic in it opens left to right, with line numbers on the left, like any Lean editor; goals, errors, hover and `\` input work the same. A file with Arabic opens right to left. Typing an Arabic comment into a plain file does not flip it; Ctrl+Alt+Shift+D or the direction button in the status bar (من اليمين / من اليسار) switches the whole file. The goal rows follow the file's direction; the panel's labels stay Arabic. |
| Per-line direction | Ctrl+Alt+D flips the current line to the opposite of the file's direction (an English comment in an Arabic file, say). |

## What was tested, and what was not

Version 0.3.0 (AlBurhan files, opening projects, windows that move), tested
on Windows 11 in Docker (Linux containers):

* **Unit tests** (`npm test`, 56): the 34 before, plus `.brhn` files in the
  import graph and in import rewriting, words declared with `arSym`,
  `\from` / `\mf`, and taking Lean's «» off for AlBurhan files (names only,
  AlBurhan files only, never data sent back to Lean; renames keep «» where
  the file wrote them), the right-to-left layout of AlBurhan lines (and `<=` kept as typed), night mode
  and contrast settings, and the hidden `import AlBurhan` (which texts need
  it, positions moved each way, Lean reading a file anew when an import
  line is typed, the import graph). `tsc` and `vite build` pass. (Once,
  under heavy load, the hamza test timed out parsing; it passed alone and in
  two more full runs.)
* **Python package** (9 tests): the 7 before, plus opening any folder (the
  Lake project that holds it) or a `.brhn` file, and listing folders.
* **39 checks in Chromium (Playwright), against real Lean 4.36.0** through
  the Node bridge, on a copy of the AlBurhan repository: the folder window
  (Lake and AlBurhan marks, no autosave copies, folders outside `/projects`
  refused, the window dragged by its title), opening `Examples.brhn` and
  its project, Lean checking it with no errors and showing `7` for
  `قيم العدد + 2`, AlBurhan's 51 words and 9 tactics learned from its
  library, `عرف` coloured as a keyword, undocking, moving and docking the
  Lean panel, the layout kept after a reload, resizing the files panel and
  the split, hiding panels, a new `.brhn` file, Ctrl+O, and the phone
  layout. These checks found and fixed a bug in switching projects with
  real Lean (the new server got the old files' `didClose` before its
  `initialize` and stopped).
* **22 more checks** for the mouse wheel, «» and opening projects of the
  computer (61 in all, all passing): the editor fits in the window and the
  wheel scrolls it; with real Lean, the goals of `مبرهنة التناظر` read
  `أ ب : عدد ⊢ أ = ب → ب = أ`, `مضروب 3 = 6` has no «», the hover on `مربع`
  reads `مربع (س : عدد) : عدد`, and the error for an unknown name reads
  ``Unknown identifier `مجهول` `` (Lean itself wrote `«مربع» («س» : عدد)`,
  `⊢ «أ» = «ب» → …` and `` `«مجهول»` ``). With a stand-in C: drive: the
  folder window starts at `C:\Users\me`, offers C:\ and Desktop, takes a
  pasted Explorer path to a `.brhn` file, shows Windows paths, opens the
  project with its Windows path in the header, says when a drive is not
  shared, refuses a whole drive, and `?project=C:\…\Examples2.brhn` (the
  launcher's address) opens that file. With a stand-in Ubuntu `/`: the
  home folder, typed `/home/…` paths, and Katib's own `/projects` paths.
* **26 more checks** (87 in all, all passing): AlBurhan lines measured
  character by character on screen read right to left in their written
  order with brackets in place, `10` right of `20`, comments at the end;
  the ◐ menu: night mode, high contrast (contrast measured for keywords,
  names, comments, numbers, operators and the header: at least 4.5:1, 7:1
  in high contrast), A+ (16 to 20 px), Escape, kept after a reload, reset;
  with real Lean, a `.brhn` file without `import AlBurhan` (results, goal and
  the one error on their own lines, `اذا … فان … والا`, `أحسب` (now `قيم`), and again
  after typing the import line), and a `.brhn` file in a project without
  AlBurhan (the hello project) through `KATIB_ALBURHAN_LIB`.

Not tested in 0.3.0: the desktop app (the Rust changes for `.brhn` files and
opening a file were not compiled here), the pip server on Windows itself
(its tests ran on Linux), Safari/WebKit, the launchers and installers
(`windows\*.ps1`, `linux/*.sh`: written, not run), and Docker with a real
drive or `/` shared (stand-ins were used), and the new image build that
puts AlBurhan in the image (the checks used an AlBurhan built in the test
container, given through the same `KATIB_ALBURHAN_LIB`).

Version 0.2.0 (projects, files, pip), tested in a Linux sandbox:

* **Unit tests** (`npm test`, 34): imports and the module graph, Arabic
  module names, words learned from macros, hamza variants, Windows paths
  with spaces, rewriting imports when a file or folder moves, renaming a
  name outside comments and strings.
* **Python package** (`python3 -m unittest discover -s tests/python`, 7):
  paths kept inside the project (also through links), rename and delete,
  Windows line ends kept, the WebSocket handshake, and that Lean is never
  installed without a yes.
* **The wheel**, installed with pip in a clean virtual environment: the
  token is required for the page and the WebSocket, other host names and
  origins are refused, and all 48 project checks below pass through it.
* **48 project checks in WebKitGTK** on the Arabic example in a folder
  named `Lean arabic`: tree, tabs, keywords learned and highlighted, goals
  with البرهان, Ctrl+click on imports, F12 and Shift+F12 across files,
  split view, the module map, save relearns words and rechecks importers,
  renaming a name in three files with a preview, renaming and moving files
  with their imports updated, new folder, new file, delete with a question,
  and switching projects. The older 40 checks still pass.
* **Rust** (`cargo test`): file safety, including never deleting or
  renaming the project folder itself.

Not tested in 0.2.0: real Lean (as before), Windows and macOS, `katib`'s
Lean install step (it downloads elan; the sandbox cannot reach Lean's
servers), and the desktop app's new file commands outside the browser
checks (the Rust side has unit tests).

Version 0.1, tested in a Linux sandbox:

* **Rust core**: builds; unit tests for LSP framing (UTF-8, Arabic, math) and for refusing file paths outside the project (`cargo test`).
* **Unit tests**: grammar tokens, bidi runs, abbreviations, goal parsing, Windows and Unix file URIs, the hamza check, and which direction a file opens in.
* **End to end in WebKitGTK**, the engine Tauri uses on Linux, with real key presses: 40 checks pass (`tests/run-webkit-checks.sh`): goals in the panel, the `sorry` warning and squiggle, `\forall \in \to \N` typed at the end of an Arabic line, the `\لكل` alias, the `\lam` completion list, hover, Ctrl+S, the hamza warning shown next to Lean's own warnings, the left-to-right runs, the plain Lean file (opens left to right with line numbers on the left, goal, `sorry` warning, an error, hover, switching direction and back, and the Arabic file still right to left), and a cursor walk across a mixed Arabic/Latin line where every Left press moves the caret left.
* **The Tauri desktop app itself** ran under a virtual display: the Rust bridge started the server, diagnostics, goals and hover came through, and a killed server was restarted automatically.
* **The Docker version**, built without its Lean step: `docker compose up`
  served the editor, the starter project was copied into
  `alburhan-projects`, the 18 editor checks and the 16 plain Lean checks
  passed against the container,
  Ctrl+S saved into the `alburhan-projects` folder on the host, and the phone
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

The editor finds `lake` in this order: `ALBURHAN_LSP_CMD` (a full command,
for testing), a toolchain bundled inside the app (later phases), `lake` on
your PATH, then `~/.elan/bin/lake`. To open another project at start, pass
its folder: `ALBURHAN_PROJECT=/path/to/project npm run tauri dev` (on
Windows PowerShell: `$env:ALBURHAN_PROJECT="C:\path\to\project"; npm run tauri dev`).

### 4. Build an installer

```bash
npm run tauri build
```

The installer lands in `src-tauri/target/release/bundle/`: `nsis/` on
Windows (`Katib_0.3.0_x64-setup.exe`), `dmg/` on macOS, `deb/` and
`appimage/` on Linux. This prototype's installer does **not** bundle Lean
yet (that is phase 4), so Lean must be installed with elan. On first launch
the installed app copies the starter project to `Documents/AlBurhan/hello`.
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
ALBURHAN_LSP_CMD="node scripts/mock-lean-server.mjs" npm run tauri dev
# Windows PowerShell
$env:ALBURHAN_LSP_CMD="node scripts/mock-lean-server.mjs"; npm run tauri dev
```

## Keyboard

| Keys | Action |
|---|---|
| `\` + name | math symbol (`\to` → `→`); Tab completes, Escape cancels |
| Ctrl+S / Ctrl+Shift+S | save / save all |
| Ctrl+O | open a project: a folder, or a `.lean` / `.brhn` file |
| Messages in Arabic | the common messages of Lean (unknown name, type mismatch, missing instance, unsolved goals, `sorry`, failed tactics…) are translated for AlBurhan files (`src/lsp/messages.ts`); a message not in the list stays in English |
| Enter (right-to-left file) | leaves one space at the end of the line it ends, as the AlBurhan guide advises (not in a paste, an empty line, or a left-to-right file) |
| `\from` / `\mf` | AlBurhan's arrows `⟵` / `↤` |
| «رموز مفضّلة» (a window of its own) | click a symbol to write it at the cursor; each shows its `\` shortcut. Add your own by the symbol or its shortcut (`\to`), remove with ×. Starts with `↤` and `<=` |
| F2 | rename the name under the cursor in every file (preview first) |
| Ctrl+click on an import | open that file |
| Ctrl+Alt+W | close the tab |
| Ctrl+Alt+→ / ← | the tab to the right / left |
| Ctrl+Alt+\ | move the tab to the other side of the split |
| Ctrl+Alt+D | flip the current line's direction |
| Ctrl+Alt+Shift+D | switch the whole file between right to left and left to right |
| F12 / Shift+F12 | go to definition / find references, across files |
| Ctrl+Space | completion |
| Ctrl+F | search |
| Ctrl+Shift+M | list of problems |

## Layout of the source

```
src/
  main.ts              app shell: file tree, tabs and split, editor, goals panel,
                       status bar, file commands (new, rename/move, delete, rename name)
  project/sources.ts   which files are sources: .lean (modules) and .brhn (AlBurhan)
  project/imports.ts   import lines, file <-> module, the module graph
  project/vocabulary.ts  AlBurhan's words learned from macro/syntax/notation lines
  project/refactor.ts  edits across files: imports after a move, renaming a name
  ui/filetree.ts       file tree and its menu
  ui/relations.ts      imports / imported by, module map
  ui/preview.ts        preview of a change across files, small question windows
  ui/layout.ts         movable windows: handles, floating panels, draggable dialogs
  ui/folderpicker.ts   the "open a project" window of the browser versions
  editor/
    alburhan.grammar     Lezer grammar (npm run grammar regenerates alburhan.grammar.js)
    tokens.ts          nested comments, keyword lookup
    keywords.ts        Lean keywords and tactics
    alburhan-keywords.json  Arabic keywords: PLACEHOLDERS until generated from the AlBurhan library
    language.ts        highlighting colours, folding
    bidi.ts            right-to-left layout of mixed lines
    abbrev.ts          backslash input and Arabic aliases
    hamza.ts           warning for names that differ only in hamza
  lsp/lean.ts          LSP client setup and Lean's $/lean/* requests
  lsp/workspace.ts     several open files for one Lean server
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
examples/alburhan-arabic/  a fully Arabic AlBurhan project built on macros
python/katib/          the `pip install alkatib` package: server.py (page + /lsp),
                       websocket.py, project.py (files), lean.py (elan), cli.py
scripts/build-wheel.sh builds the wheel into dist-py/
Katib_info.md          handoff notes for whoever continues the work
tests/                 unit tests, WebKit end-to-end checks, bidi test lines
```

## Running the tests

```bash
npm test                          # unit tests (Node, no browser needed)
PYTHONPATH=python python3 -m unittest discover -s tests/python   # the pip package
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

Screenshots and a results file land in `/tmp/alburhan-shots` (set `OUT` to change it).

## Notes and decisions

* **Arabic names in plain Lean need `«…»`.** Lean's identifiers accept
  Greek and letter-like symbols but not Arabic letters, so the examples write
  `«مجموع»`. If AlBurhan changes this (open question 1 in the plan), the
  grammar already accepts bare Arabic identifiers.
* **Arabic keywords come from the project.** Since 0.2.0 the words
  declared by the open project's macros are highlighted. `alburhan-keywords.json`
  still holds a few common words (نظرية، تعريف، بـ) for files outside a project.
* **How mixed lines are laid out.** Arabic keywords, the Arabic name after
  them, and Arabic comments or strings follow right-to-left order, and so does the whole line around
  them. Numbers and Latin words keep their own order. A line of English
  Lean is one left-to-right block. See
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
  the AlBurhan library). The warning sits beside Lean's own diagnostics; a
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

## Roadmap

* **Up to 1.0: pip first.** `pip install alkatib` is the main way to install
  Katib; publishing on PyPI comes when the author decides.
* Lean's interactive infoview (clickable subexpressions, widgets) in place of the plain-text goals panel.
* Semantic highlighting from Lean, completion polish, command palette, build-and-run with a terminal panel.
* **After 1.0: desktop installers**, one per system with Lean and the prebuilt
  AlBurhan library inside, signing and auto-update (the Tauri app).

## License / الرخصة

- **Code:** Apache License 2.0, see [LICENSE](LICENSE).
- **Documentation, tutorials and glossary:** CC BY 4.0.
- **Fonts:** keep their own licences (OFL for Noto, Bitstream Vera/DejaVu
  licence for DejaVu), see [src/assets/fonts/](src/assets/fonts/).
- **Names and logos:** "AlBurhan" (البرهان), "Katib" (كاتب) and their logos are
  reserved and not covered by these licences. See [TRADEMARKS.md](TRADEMARKS.md).

- **الشيفرة:** رخصة Apache 2.0، انظر [LICENSE](LICENSE).
- **التوثيق والدروس والمعجم:** CC BY 4.0.
- **الخطوط:** تحتفظ برخصها الخاصة (OFL لخط Noto، ورخصة Bitstream Vera/DejaVu
  لخط DejaVu)، انظر [src/assets/fonts/](src/assets/fonts/).
- **الأسماء والشعارات:** «البرهان» و«كاتب» وشعاراهما محفوظة ولا تشملها هذه
  الرخص. انظر [TRADEMARKS.md](TRADEMARKS.md).
