#!/usr/bin/env python3
"""Phone-sized check of the Docker version, reached by the computer's
network address the way a phone on the same Wi-Fi would reach it.

  xvfb-run python3 tests/check_phone.py http://192.168.1.20:8080/ OUTDIR
"""
import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from webkit_harness import Browser

url, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
b = Browser(width=390, height=780)
b.load(url)
V = "window.alburhanView"
results = []
def check(name, ok, detail=""):
    results.append({"name": name, "ok": bool(ok), "detail": str(detail)})
    print(("PASS " if ok else "FAIL ") + name + (f"  [{detail}]" if detail else ""), flush=True)

check("editor opens over the network address", b.wait_for(f"!!{V} && {V}.state.doc.length > 0", 20))
check("Lean server ready", b.wait_for("document.querySelector('.status-server')?.dataset.state === 'ready'", 20))
b.pump(1)
n = b.js(f"(() => {{ const d = {V}.state.doc; for (let i = 1; i <= d.lines; i++) if (d.line(i).text.trim() === 'simp') return i; return 0; }})()")
b.js(f"({V}.dispatch({{selection: {{anchor: {V}.state.doc.line({n}).from + 3}}, scrollIntoView: true}}), {V}.focus(), true)")
check("goals show below the editor", b.wait_for("!!document.querySelector('.goals-panel .goal')", 10))
layout = b.js("(() => { const r = s => document.querySelector(s).getBoundingClientRect(); "
              "const e = r('.editor-area'), g = r('.goals-panel'); "
              "return {editorW: Math.round(e.width), goalsTop: Math.round(g.top), editorBottom: Math.round(e.bottom), pageW: innerWidth, scrollW: document.documentElement.scrollWidth}; })()")
check("editor uses the full phone width", layout["editorW"] >= layout["pageW"] - 2, layout)
check("goals panel sits under the editor", layout["goalsTop"] >= layout["editorBottom"] - 1, layout)
check("no sideways scrolling of the page", layout["scrollW"] <= layout["pageW"], layout)
b.snapshot(os.path.join(out, "phone.png"))
json.dump(results, open(os.path.join(out, "results-phone.json"), "w"), ensure_ascii=False, indent=2)
sys.exit(0 if all(r["ok"] for r in results) else 1)
