#!/usr/bin/env python3
"""End-to-end checks of the editor in WebKitGTK against a running bridge.

Usage (see tests/run-webkit-checks.sh):
  xvfb-run python3 tests/check_editor.py http://127.0.0.1:1420 OUTDIR main|plain|bidi|project
"""
import json, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from webkit_harness import Browser

url, out, mode = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(out, exist_ok=True)
b = Browser()
b.load(url)
results = []

def check(name, ok, detail=""):
    results.append({"check": name, "ok": bool(ok), "detail": detail})
    print(("PASS " if ok else "FAIL ") + name + (f"  [{detail}]" if detail else ""), flush=True)

V = "window.alburhanView"
check("editor opened a file", b.wait_for(f"!!{V} && {V}.state.doc.length > 0", 20))
check("Lean server ready", b.wait_for("document.querySelector('.status-server')?.dataset.state === 'ready'", 20),
      b.js("document.querySelector('.status-server')?.textContent"))
b.pump(1.0)

def line_start(n):
    return b.js(f"{V}.state.doc.line({n}).from")

def set_cursor(pos):
    b.js(f"({V}.dispatch({{selection: {{anchor: {pos}}}, scrollIntoView: true}}), {V}.focus(), true)")
    b.pump(0.6)

def find_line(substr):
    return b.js(f"(() => {{ const d = {V}.state.doc; for (let i = 1; i <= d.lines; i++) if (d.line(i).text.includes({json.dumps(substr)})) return i; return -1; }})()")

if mode == "bidi":
    b.pump(1.0)
    b.snapshot(os.path.join(out, "bidi-lines.png"))
    runs = b.js("[...window.alburhanView.dom.querySelectorAll('.cm-ltr-run')].map(e => e.textContent)")
    check("Latin/math runs are isolated left-to-right", len(runs) >= 10, f"{len(runs)} runs, e.g. {runs[:3]}")
    check("`(n : ℕ) : n + 0 = n` stays one LTR run on the Arabic line",
          any("(n : ℕ) : n + 0 = n" in r for r in runs))
    # Visual cursor motion: each Left press must move the caret leftwards on screen.
    n = find_line("نظرية «جمع_صفر»")
    line = b.js(f"(() => {{ const l = {V}.state.doc.line({n}); return [l.from, l.to]; }})()")
    set_cursor(line[0])  # logical start = right edge in RTL
    xs, positions = [], []
    for _ in range(22):
        b.pump(0.15)
        xs.append(b.js("window.alburhanView.dom.querySelector('.cm-cursor-primary')?.getBoundingClientRect().left ?? null"))
        positions.append(b.js(f"{V}.state.selection.main.head"))
        b.keys("Left")
    bad = [i for i in range(1, len(xs)) if xs[i] is not None and xs[i - 1] is not None and xs[i] > xs[i - 1] + 0.5]
    check("Left arrow always moves the caret left on a mixed line", not bad,
          f"x: {[round(x) for x in xs if x is not None][:22]}")
    check("Left arrow visits every position", len(set(positions)) >= 20, f"{len(set(positions))} distinct positions")
    set_cursor(line[0])
elif mode == "plain":
    # A plain English Lean file: no Arabic, so it must read left to right.
    b.js("([...document.querySelectorAll('.file-btn')].find(x => x.textContent.endsWith('PlainLean.lean')).click(), true)")
    ok = b.wait_for(f"{V}.state.doc.toString().includes('namespace PlainLean')", 10)
    check("plain Lean file opens", ok)
    b.pump(1.0)
    check("editor is left to right", b.js(f"{V}.contentDOM.getAttribute('dir') === 'ltr' && {V}.dom.getAttribute('dir') === 'ltr'"),
          b.js(f"{V}.contentDOM.getAttribute('dir')"))
    check("line numbers sit on the left",
          b.js(f"{V}.dom.querySelector('.cm-gutters').getBoundingClientRect().right <= {V}.contentDOM.getBoundingClientRect().left + 1"))
    n = find_line("def double")
    set_cursor(line_start(n))
    x0 = b.js("window.alburhanView.dom.querySelector('.cm-cursor-primary')?.getBoundingClientRect().left")
    left = b.js(f"{V}.contentDOM.getBoundingClientRect().left")
    check("lines start at the left edge", x0 is not None and x0 - left < 20, f"caret x {x0}, content left {left}")
    b.keys("End")
    b.pump(0.3)
    x1 = b.js("window.alburhanView.dom.querySelector('.cm-cursor-primary')?.getBoundingClientRect().left")
    check("End moves the caret to the right", x1 is not None and x0 is not None and x1 > x0 + 100, f"{x0} -> {x1}")
    check("status bar shows left to right", b.js("document.querySelector('.status-dir')?.dataset.dir") == "ltr",
          b.js("document.querySelector('.status-dir')?.textContent"))
    b.snapshot(os.path.join(out, "07-plain-lean.png"))

    # Goals, errors and hover from the server.
    n = find_line("  unfold double")
    set_cursor(line_start(n) + 2)
    ok = b.wait_for("document.querySelector('.goal-row.target .expr')?.textContent === 'double n = n + n'", 10)
    check("goal shows in a plain Lean proof", ok, b.js("document.querySelector('.goals-panel .goal')?.innerText"))
    b.snapshot(os.path.join(out, "08-plain-goals.png"))
    n = find_line("  sorry")
    set_cursor(line_start(n) + 3)
    ok = b.wait_for("document.querySelector('.message.warning')?.textContent.includes('sorry')", 10)
    check("sorry warning in a plain Lean file", ok)
    n = find_line("#eval double 21")
    b.js(f"(() => {{ const v = {V}; const l = v.state.doc.line({n}); v.dispatch({{changes: {{from: l.to, insert: ' + BAD'}}, userEvent: 'input.type'}}); return true; }})()")
    set_cursor(f"{V}.state.doc.line({n}).to - 1")
    ok = b.wait_for("[...document.querySelectorAll('.message.error')].some(m => m.textContent.includes('BAD'))", 10)
    check("error from the server in a plain Lean file", ok)
    check("error squiggle drawn", b.js("window.alburhanView.dom.querySelectorAll('.cm-lintRange-error').length") > 0)
    b.snapshot(os.path.join(out, "09-plain-error.png"))
    n = find_line("  omega")
    b.js(f"(() => {{ const pos = {V}.state.doc.line({n}).from + 4; const c = {V}.coordsAtPos(pos); "
         f"const t = document.elementFromPoint(c.left + 2, (c.top + c.bottom) / 2); "
         f"t.dispatchEvent(new MouseEvent('mousemove', {{bubbles: true, clientX: c.left + 2, clientY: (c.top + c.bottom) / 2}})); return true; }})()")
    ok = b.wait_for("!!window.alburhanView.dom.querySelector('.cm-tooltip-hover')", 5)
    check("hover in a plain Lean file", ok, b.js("window.alburhanView.dom.querySelector('.cm-tooltip-hover')?.innerText ?? ''"))
    b.keys("Escape")

    # Switch the file's direction and back.
    b.js(f"({V}.focus(), true)")
    b.keys("ctrl+alt+shift+d")
    b.pump(0.4)
    check("Ctrl+Alt+Shift+D switches the file to right to left", b.js(f"{V}.contentDOM.getAttribute('dir')") == "rtl")
    b.js("(document.querySelector('.status-dir').click(), true)")
    b.pump(0.4)
    check("the status-bar button switches it back", b.js(f"{V}.contentDOM.getAttribute('dir')") == "ltr")

    # The Arabic file still opens right to left.
    b.js("([...document.querySelectorAll('.file-btn')].find(x => x.textContent.endsWith('Basic.lean')).click(), true)")
    b.pump(1.0)
    check("Arabic file still opens right to left", b.js(f"{V}.contentDOM.getAttribute('dir')") == "rtl")
elif mode == "project":
    # A project of several files (examples/alburhan-arabic, in a folder whose
    # name has a space): file tree, tabs, links between files, split view,
    # words of the language learned from the project's macros.
    K = "window.katib"
    def active_rel():
        return b.js(f"(() => {{ for (const d of {K}.docs.values()) if (d.view === {V}) return d.rel; return null; }})()")
    def open_from_tree(name):
        b.js(f"([...document.querySelectorAll('.file-btn')].find(x => x.dataset.path === {json.dumps(name)}).click(), true)")
        b.wait_for(f"(() => {{ for (const d of {K}.docs.values()) if (d.view === {V}) return d.rel === {json.dumps(name)}; }})()", 5)
        b.pump(0.6)
    def color_of(word):
        return b.js(f"(() => {{ const s = [...{V}.contentDOM.querySelectorAll('span')].find(e => e.textContent === {json.dumps(word)}); return s ? getComputedStyle(s).color : null; }})()")
    KW, TAC = "rgb(122, 31, 162)", "rgb(163, 70, 12)"

    check("file tree shows the folder and its files",
          b.js("document.querySelectorAll('.folder-btn').length") >= 1 and
          b.js("document.querySelectorAll('.file-btn').length") >= 6,
          b.js("[...document.querySelectorAll('.file-btn')].map(e => e.dataset.path).join(', ')"))
    check("words of the language learned from the project", b.wait_for(f"{K}.vocabulary.keywords.includes('مبرهنة') && {K}.vocabulary.tactics.includes('بالانعكاس')", 10),
          b.js(f"{K}.vocabulary.keywords.join(' ') + ' | ' + {K}.vocabulary.tactics.join(' ')"))
    check("the word list says where each word comes from",
          "صيغة" in (b.js("document.querySelector('.vocabulary')?.textContent") or ""))

    open_from_tree("البرهان/تمارين.lean")
    check("a second file opens in its own tab", b.js("document.querySelectorAll('.pane[data-pane=\"0\"] .tab').length") == 2)
    check("both files stay open", b.js(f"{K}.docs.size") == 2)
    check("project keyword is highlighted as a keyword", color_of("مبرهنة") == KW, str(color_of("مبرهنة")))
    check("project tactic is highlighted as a tactic", color_of("بالانعكاس") == TAC, str(color_of("بالانعكاس")))
    check("the Arabic file opens right to left", b.js("document.querySelector('.status-dir')?.dataset.dir") == "rtl")
    b.snapshot(os.path.join(out, "project-tabs.png"))

    rel = b.js("[...document.querySelectorAll('.relations-list.imports .link-btn')].map(e => e.dataset.path)")
    check("relations: what the file imports", rel == ["البرهان/حساب.lean"], str(rel))
    rel = b.js("[...document.querySelectorAll('.relations-list.imported-by .link-btn')].map(e => e.dataset.path)")
    check("relations: which files import it", rel == ["البرهان.lean"], str(rel))

    # Goals in a proof written with the project's own words.
    n = find_line("«ضعف_عشرة»")
    set_cursor(f"{V}.state.doc.line({n + 1}).from + 2")
    ok = b.wait_for("document.querySelector('.goal-row.target .expr')?.textContent.includes('«ضعف» «عشرة» = 20')", 10)
    check("goal shows in a proof that uses البرهان", ok, b.js("document.querySelector('.goals-panel')?.innerText"))

    # Ctrl+click on an import line opens the imported file.
    check("import names are marked as links", b.js(f"{V}.dom.querySelectorAll('.cm-import-link').length") == 1)
    b.js(f"""(() => {{ const e = {V}.dom.querySelector('.cm-import-link'); const r = e.getBoundingClientRect();
        e.dispatchEvent(new MouseEvent('mousedown', {{ bubbles: true, cancelable: true, ctrlKey: true, button: 0,
          clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }})); return true; }})()""")
    ok = b.wait_for(f"(() => {{ for (const d of {K}.docs.values()) if (d.view === {V}) return d.rel === 'البرهان/حساب.lean'; }})()", 5)
    check("Ctrl+click on an import opens that file", ok, str(active_rel()))
    check("three tabs now", b.js(f"{K}.docs.size") == 3)

    # Go to definition across files (F12), from تمارين to حساب.
    open_from_tree("البرهان/تمارين.lean")
    n = find_line("«ضعف_جمع»")
    set_cursor(f"{V}.state.doc.line({n}).from + {V}.state.doc.line({n}).text.indexOf('«ضعف»', 20) + 2")
    b.keys("F12")
    ok = b.wait_for(f"(() => {{ for (const d of {K}.docs.values()) if (d.view === {V}) return d.rel === 'البرهان/حساب.lean'; }})()", 8)
    line = b.js(f"{V}.state.doc.lineAt({V}.state.selection.main.head).text")
    check("F12 jumps to the definition in another file", ok and "«ضعف»" in (line or "") and "دالة" in (line or ""), f"{active_rel()}: {line}")

    # Find references across files (Shift+F12) lists both files.
    b.keys("shift+F12")
    ok = b.wait_for(f"!!{V}.dom.querySelector('.cm-lsp-reference-panel')", 8)
    b.pump(0.5)
    files = b.js(f"[...new Set([...{V}.dom.querySelectorAll('.cm-lsp-reference-file')].map(e => e.textContent))]")
    check("references come from several files", ok and len(files or []) >= 2, str(files))
    b.snapshot(os.path.join(out, "project-references.png"))
    b.keys("Escape")

    # Split view: the active file moves to a second pane beside the first.
    b.js("(document.querySelector('.pane[data-pane=\"0\"] .split-btn').click(), true)")
    b.pump(0.8)
    widths = b.js("[...document.querySelectorAll('.pane')].map(p => Math.round(p.getBoundingClientRect().width))")
    check("split view shows two files side by side", b.js("document.querySelector('.editor-area').classList.contains('split')")
          and len(widths) == 2 and min(widths) > 200, str(widths))
    visible = b.js("[...document.querySelectorAll('.cm-editor')].filter(e => e.offsetParent !== null).length")
    check("two editors visible", visible == 2, str(visible))
    b.snapshot(os.path.join(out, "project-split.png"))

    # The map of modules.
    b.js("(document.querySelector('.graph-btn').click(), true)")
    b.pump(0.5)
    nodes = b.js("document.querySelectorAll('.graph-dialog .graph-node').length")
    check("graph of the project's modules", nodes == 4, str(nodes))
    b.snapshot(os.path.join(out, "project-graph.png"))
    b.js("(document.querySelector('.graph-dialog .graph-node[data-path=\"البرهان/صيغة.lean\"]').dispatchEvent(new MouseEvent('click', {bubbles: true})), true)")
    ok = b.wait_for(f"(() => {{ for (const d of {K}.docs.values()) if (d.view === {V}) return d.rel === 'البرهان/صيغة.lean'; }})()", 5)
    check("clicking a module in the graph opens it", ok and not b.js("!!document.querySelector('.graph-dialog')"), str(active_rel()))

    # Add a new tactic word to the syntax file and save: the word is learned,
    # and the open files that import صيغة are checked again.
    b.js(f"({V}.dispatch({{changes: {{from: {V}.state.doc.length, insert: '\\nmacro \"برهن\" : tactic => `(tactic| rfl)\\n'}}}}), true)")
    b.js(f"({V}.focus(), true)")
    b.keys("ctrl+s")
    ok = b.wait_for(f"{K}.vocabulary.tactics.includes('برهن')", 5)
    check("a word added to the syntax file is learned on save", ok)
    note = b.js("document.querySelector('.status-note')?.textContent")
    check("files that import the saved file are checked again", bool(note), str(note))
    open_from_tree("البرهان/تمارين.lean")
    b.js(f"({V}.dispatch({{changes: {{from: {V}.state.doc.length, insert: '\\n-- تجربة\\nمبرهنة «ت» : 1 = 1 البرهان\\n  برهن\\n'}}}}), true)")
    b.pump(0.8)
    check("the new word is highlighted in another file", color_of("برهن") == TAC, str(color_of("برهن")))

    # Close a tab.
    before = b.js(f"{K}.docs.size")
    b.js("(window.confirm = () => true, document.querySelector('.tab.active .tab-close').click(), true)")
    b.pump(0.5)
    check("closing a tab closes the file", b.js(f"{K}.docs.size") == before - 1, f"{before} -> {b.js(f'{K}.docs.size')}")

    # ---- Managing files and names ----
    def menu(path, action):
        b.js(f"""(() => {{ const e = document.querySelector('[data-path={json.dumps(path)}]'); const r = e.getBoundingClientRect();
            e.dispatchEvent(new MouseEvent('contextmenu', {{bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5}}));
            document.querySelector('.tree-menu .{action}').click(); return true; }})()""")
        b.pump(0.4)
    def answer(text):
        ok = b.wait_for("!!document.querySelector('.ask-dialog .ask-input')", 5)
        b.js(f"(() => {{ const i = document.querySelector('.ask-dialog .ask-input'); i.value = {json.dumps(text)}; i.form.requestSubmit(); return true; }})()")
        b.pump(0.6)
        return ok
    def text_of(rel):
        return b.js(f"(() => {{ const d = {K}.docs.get({json.dumps(rel)}); return d ? d.view.state.doc.toString() : null; }})()")
    def tree_paths():
        return b.js("[...document.querySelectorAll('.file-btn')].map(e => e.dataset.path)")

    # Rename a name used in several files (F2 in the editor): preview first.
    open_from_tree("البرهان/حساب.lean")
    n = find_line("دالة «ضعف»")
    set_cursor(f"{V}.state.doc.line({n}).from + {V}.state.doc.line({n}).text.indexOf('«ضعف»') + 2")
    b.keys("F2")
    answer("مثنى")
    ok = b.wait_for("!!document.querySelector('.preview-dialog')", 8)
    files = b.js("[...document.querySelectorAll('.preview-file bdi')].map(e => e.textContent)")
    check("renaming a name shows a preview across files", ok and len(files or []) >= 2, str(files))
    after = b.js("[...document.querySelectorAll('.preview-after')].map(e => e.textContent).join(' | ')")
    check("the preview writes the new Arabic name in «»", "«مثنى»" in (after or "") and "«ضعف»" not in (after or ""), (after or "")[:120])
    b.snapshot(os.path.join(out, "files-rename-preview.png"))
    b.js("(document.querySelector('.preview-apply').click(), true)")
    b.pump(1.0)
    t = text_of("البرهان/حساب.lean") or ""
    check("the name is renamed in its own file", "دالة «مثنى»" in t and "«ضعف»" not in t)
    t = text_of("البرهان/صيغة.lean") or ""
    check("and in the other open file", "«مثنى»" in t and "«ضعف»" not in t, str(t.count("«مثنى»")))
    open_from_tree("البرهان/تمارين.lean")
    t = text_of("البرهان/تمارين.lean") or ""
    check("and in a file that was closed (written on disk)", "«مثنى»" in t and "«ضعف» " not in t)

    # Rename a file: the imports that name it follow.
    menu("البرهان/حساب.lean", "act-rename")
    answer("البرهان/عمليات.lean")
    ok = b.wait_for("!!document.querySelector('.preview-dialog')", 5)
    rows = b.js("[...document.querySelectorAll('.preview-after')].map(e => e.textContent)")
    check("renaming a file shows the import lines it changes", ok and any("import «البرهان».«عمليات»" in r for r in rows or []), str(rows))
    b.js("(document.querySelector('.preview-apply').click(), true)")
    b.pump(1.2)
    paths = tree_paths()
    check("the file has its new name in the tree", "البرهان/عمليات.lean" in paths and "البرهان/حساب.lean" not in paths, str(paths))
    check("its tab follows the new name", b.js(f"{K}.docs.has('البرهان/عمليات.lean') && !{K}.docs.has('البرهان/حساب.lean')"))
    t = text_of("البرهان/تمارين.lean") or ""
    check("an open file importing it is updated", "import «البرهان».«عمليات»" in t, t.split("\n")[0:3].__str__())
    open_from_tree("البرهان.lean")
    t = text_of("البرهان.lean") or ""
    check("a closed file importing it is updated on disk", "import «البرهان».«عمليات»" in t and "«حساب»" not in t)
    rel = b.js("[...document.querySelectorAll('.relations-list.imports .link-btn')].map(e => e.dataset.path)")
    check("relations know the new name", "البرهان/عمليات.lean" in (rel or []), str(rel))

    # A new folder, and a file moved into it.
    menu("البرهان", "act-new-folder")
    answer("البرهان/أجزاء")
    check("a new folder shows in the tree", b.js("!!document.querySelector('.folder-btn[data-path=\"البرهان/أجزاء\"]')"))
    menu("البرهان/تمارين.lean", "act-rename")
    answer("البرهان/أجزاء/تمارين.lean")
    b.wait_for("!!document.querySelector('.preview-dialog')", 5)
    b.js("(document.querySelector('.preview-apply').click(), true)")
    b.pump(1.2)
    check("a file moves into the folder", "البرهان/أجزاء/تمارين.lean" in tree_paths(), str(tree_paths()))
    t = text_of("البرهان.lean") or ""
    check("moving a file updates the import with its new folder", "import «البرهان».«أجزاء».«تمارين»" in t)

    # A new file, then delete it (asks first).
    b.js("(document.querySelector('.new-file-btn').click(), true)")
    answer("البرهان/أجزاء/مسودة.lean")
    ok = b.wait_for(f"{K}.docs.has('البرهان/أجزاء/مسودة.lean')", 5)
    check("a new file is created and opened", ok and "البرهان/أجزاء/مسودة.lean" in tree_paths())
    menu("البرهان/أجزاء/مسودة.lean", "act-delete")
    ok = b.wait_for("!!document.querySelector('.ask-dialog .btn.danger')", 5)
    check("deleting asks first", ok, b.js("document.querySelector('.ask-dialog')?.innerText"))
    b.snapshot(os.path.join(out, "files-delete.png"))
    b.js("(document.querySelector('.ask-dialog .btn.danger').click(), true)")
    b.pump(0.8)
    check("the file is deleted and its tab closed",
          "البرهان/أجزاء/مسودة.lean" not in tree_paths() and not b.js(f"{K}.docs.has('البرهان/أجزاء/مسودة.lean')"))
    menu("البرهان/أجزاء/تمارين.lean", "act-delete")
    b.wait_for("!!document.querySelector('.ask-dialog .btn.danger')", 5)
    warn = b.js("document.querySelector('.ask-dialog')?.innerText") or ""
    check("deleting a file says which files import it", "البرهان.lean" in warn, warn.replace("\n", " / "))
    b.js("([...document.querySelectorAll('.ask-dialog .btn')].find(x => !x.classList.contains('danger')).click(), true)")
    b.pump(0.4)
    check("cancel keeps the file", "البرهان/أجزاء/تمارين.lean" in tree_paths())
    b.snapshot(os.path.join(out, "files-after.png"))

    # Switch to another project under the same folder.
    opts = b.js("[...document.querySelectorAll('.project-select option')].map(o => o.textContent)")
    check("the projects next to this one are offered", any("hello" == o for o in opts or []), str(opts))
    b.js("(() => { const s = document.querySelector('.project-select'); s.value = [...s.options].find(o => o.textContent === 'hello').value; s.dispatchEvent(new Event('change')); return true; })()")
    ok = b.wait_for("[...document.querySelectorAll('.file-btn')].some(e => e.dataset.path === 'Hello/Basic.lean')", 15)
    check("switching project opens the other project", ok and b.wait_for(f"!!{V}", 5))
    check("Lean server ready after the switch", b.wait_for("document.querySelector('.status-server')?.dataset.state === 'ready'", 20))

else:
    b.snapshot(os.path.join(out, "01-opened.png"))
    # Goals inside a proof.
    n = find_line("induction n with")
    set_cursor(line_start(n) + 2)
    ok = b.wait_for("document.querySelector('.goals-panel')?.textContent.includes('⊢')", 10)
    check("goal at the cursor shows in the panel", ok, b.js("document.querySelector('.goals-panel .goal')?.innerText"))
    hyp = b.js("[...document.querySelectorAll('.goal-row.hyp .expr')].map(e => e.textContent)")
    check("hypothesis names and types are split", hyp[:2] == ["n", "ℕ"], str(hyp))
    target = b.js("document.querySelector('.goal-row.target .expr')?.textContent")
    check("target shown after ⊢", target == "0 + n = n", str(target))
    b.snapshot(os.path.join(out, "02-goals.png"))

    # Diagnostics: the exercise uses sorry.
    n = find_line("  sorry")
    set_cursor(line_start(n) + 3)
    ok = b.wait_for("document.querySelector('.message.warning')?.textContent.includes('sorry')", 10)
    check("warning for sorry shows at the cursor", ok)
    check("squiggle drawn for the warning", b.js("window.alburhanView.dom.querySelectorAll('.cm-lintRange-warning').length") > 0)
    b.snapshot(os.path.join(out, "03-diagnostics.png"))

    # Backslash input, typed with real key presses at the end of an Arabic comment line.
    n = find_line("-- برهان بسيط")
    end = b.js(f"{V}.state.doc.line({n}).to")
    set_cursor(end)
    for chunk in [" \\forall", " x", "\\in", " S", "\\to", " T ", "\\N"]:
        b.type_text(chunk)
        b.pump(0.3)
    b.keys("Tab")
    b.pump(0.3)
    text = b.js(f"{V}.state.doc.line({n}).text")
    check("\\forall \\in \\to \\N become ∀ ∈ → ℕ", text.endswith("∀ x∈ S→ T ℕ"), text)
    check("typed text landed at the cursor on the Arabic line", "برهان بسيط" in text and text.index("∀") > text.index("برهان"))
    # xdotool cannot type Arabic letters in Xvfb, so feed these through
    # CodeMirror's own input path (the same handlers a keyboard reaches).
    b.js("""(() => { const v = window.alburhanView; for (const c of " \\\\لكل ") {
        const {from, to} = v.state.selection.main;
        const def = () => v.state.update({changes: {from, to, insert: c}, selection: {anchor: from + c.length}, userEvent: "input.type"});
        if (!v.state.facet(v.constructor.inputHandler).some(h => h(v, from, to, c, def))) v.dispatch(def());
      } return true; })()""")
    b.pump(0.3)
    text = b.js(f"{V}.state.doc.line({n}).text")
    check("Arabic alias \\لكل gives ∀", text.endswith("ℕ ∀ "), text)
    b.type_text(" \\lam")
    shown = b.wait_for("window.alburhanView.dom.querySelector('.cm-tooltip-autocomplete')?.textContent.includes('λ')", 5)
    check("completion list offers λ for \\lam", shown)
    check("pending abbreviation is underlined", b.js("!!window.alburhanView.dom.querySelector('.cm-abbrev-pending')"))
    b.snapshot(os.path.join(out, "04-abbreviations.png"))
    b.keys("Escape", "Escape")

    # Hover.
    n = find_line("IO.println") if find_line("IO.println") > 0 else find_line("simp")
    b.js(f"(() => {{ const pos = {V}.state.doc.line({find_line('  simp')}).from + 3; const c = {V}.coordsAtPos(pos); "
         f"const t = document.elementFromPoint(c.left + 2, (c.top + c.bottom) / 2); "
         f"t.dispatchEvent(new MouseEvent('mousemove', {{bubbles: true, clientX: c.left + 2, clientY: (c.top + c.bottom) / 2}})); return true; }})()")
    ok = b.wait_for("!!window.alburhanView.dom.querySelector('.cm-tooltip-hover')", 5)
    check("hover tooltip from the server", ok, b.js("window.alburhanView.dom.querySelector('.cm-tooltip-hover')?.innerText ?? ''"))
    b.snapshot(os.path.join(out, "05-hover.png"))

    # Save with Ctrl+S.
    b.keys("ctrl+s")
    ok = b.wait_for("document.querySelector('.status-save')?.textContent === 'محفوظ'", 5)
    check("Ctrl+S saves the file", ok)

    # Hamza check: two names that differ only in hamza get a warning,
    # and Lean's own warnings stay alongside it.
    b.js(f"(() => {{ const v = {V}; const end = v.state.doc.length; v.dispatch({{changes: {{from: end, insert: '\\ndef «أمر» : ℕ := 1\\ndef «امر» : ℕ := 2\\n'}}, userEvent: 'input.paste'}}); return true; }})()")
    n = find_line("def «امر»")
    set_cursor(f"{V}.state.doc.line({n}).from + 6")
    ok = b.wait_for("[...document.querySelectorAll('.message.warning')].some(m => m.textContent.includes('الهمزة'))", 10)
    check("names differing only in hamza get a warning", ok,
          b.js("[...document.querySelectorAll('.message')].map(m => m.textContent).join(' | ')"))
    b.snapshot(os.path.join(out, "06-hamza.png"))
    # The squiggle must not break the line's left-to-right run: the whole
    # `def «امر» : ℕ := 2` stays inside one dir=ltr isolate.
    runs = b.js(f"(() => {{ const v = {V}; const l = v.state.doc.line({n}); "
                f"const el = v.domAtPos(l.from + 1).node; const line = (el.nodeType === 1 ? el : el.parentElement).closest('.cm-line'); "
                f"return [...line.children].filter(c => c.getAttribute('dir') === 'ltr').map(c => c.textContent); }})()")
    check("a squiggle inside a Lean run keeps the run in one piece", runs == ["def «امر» : ℕ := 2"], str(runs))
    n = find_line("  sorry")
    set_cursor(f"{V}.state.doc.line({n}).from + 3")
    ok = b.wait_for("document.querySelector('.message.warning')?.textContent.includes('sorry')", 10)
    check("Lean's sorry warning is still shown next to the hamza warnings", ok)
    check("both names keep their hamza as written",
          b.js(f"{V}.state.doc.toString().includes('def «أمر»') && {V}.state.doc.toString().includes('def «امر»')"))

json.dump(results, open(os.path.join(out, f"results-{mode}.json"), "w"), ensure_ascii=False, indent=2)
sys.exit(0 if all(r["ok"] for r in results) else 1)
