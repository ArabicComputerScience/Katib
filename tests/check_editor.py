#!/usr/bin/env python3
"""End-to-end checks of the editor in WebKitGTK against a running bridge.

Usage (see tests/run-webkit-checks.sh):
  xvfb-run python3 tests/check_editor.py http://127.0.0.1:1420 OUTDIR main|plain|bidi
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

V = "window.burhanView"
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
    runs = b.js("[...document.querySelectorAll('.cm-ltr-run')].map(e => e.textContent)")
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
        xs.append(b.js("document.querySelector('.cm-cursor-primary')?.getBoundingClientRect().left ?? null"))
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
    x0 = b.js("document.querySelector('.cm-cursor-primary')?.getBoundingClientRect().left")
    left = b.js(f"{V}.contentDOM.getBoundingClientRect().left")
    check("lines start at the left edge", x0 is not None and x0 - left < 20, f"caret x {x0}, content left {left}")
    b.keys("End")
    b.pump(0.3)
    x1 = b.js("document.querySelector('.cm-cursor-primary')?.getBoundingClientRect().left")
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
    check("error squiggle drawn", b.js("document.querySelectorAll('.cm-lintRange-error').length") > 0)
    b.snapshot(os.path.join(out, "09-plain-error.png"))
    n = find_line("  omega")
    b.js(f"(() => {{ const pos = {V}.state.doc.line({n}).from + 4; const c = {V}.coordsAtPos(pos); "
         f"const t = document.elementFromPoint(c.left + 2, (c.top + c.bottom) / 2); "
         f"t.dispatchEvent(new MouseEvent('mousemove', {{bubbles: true, clientX: c.left + 2, clientY: (c.top + c.bottom) / 2}})); return true; }})()")
    ok = b.wait_for("!!document.querySelector('.cm-tooltip-hover')", 5)
    check("hover in a plain Lean file", ok, b.js("document.querySelector('.cm-tooltip-hover')?.innerText ?? ''"))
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
    check("squiggle drawn for the warning", b.js("document.querySelectorAll('.cm-lintRange-warning').length") > 0)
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
    b.js("""(() => { const v = window.burhanView; for (const c of " \\\\لكل ") {
        const {from, to} = v.state.selection.main;
        const def = () => v.state.update({changes: {from, to, insert: c}, selection: {anchor: from + c.length}, userEvent: "input.type"});
        if (!v.state.facet(v.constructor.inputHandler).some(h => h(v, from, to, c, def))) v.dispatch(def());
      } return true; })()""")
    b.pump(0.3)
    text = b.js(f"{V}.state.doc.line({n}).text")
    check("Arabic alias \\لكل gives ∀", text.endswith("ℕ ∀ "), text)
    b.type_text(" \\lam")
    shown = b.wait_for("document.querySelector('.cm-tooltip-autocomplete')?.textContent.includes('λ')", 5)
    check("completion list offers λ for \\lam", shown)
    check("pending abbreviation is underlined", b.js("!!document.querySelector('.cm-abbrev-pending')"))
    b.snapshot(os.path.join(out, "04-abbreviations.png"))
    b.keys("Escape", "Escape")

    # Hover.
    n = find_line("IO.println") if find_line("IO.println") > 0 else find_line("simp")
    b.js(f"(() => {{ const pos = {V}.state.doc.line({find_line('  simp')}).from + 3; const c = {V}.coordsAtPos(pos); "
         f"const t = document.elementFromPoint(c.left + 2, (c.top + c.bottom) / 2); "
         f"t.dispatchEvent(new MouseEvent('mousemove', {{bubbles: true, clientX: c.left + 2, clientY: (c.top + c.bottom) / 2}})); return true; }})()")
    ok = b.wait_for("!!document.querySelector('.cm-tooltip-hover')", 5)
    check("hover tooltip from the server", ok, b.js("document.querySelector('.cm-tooltip-hover')?.innerText ?? ''"))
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
