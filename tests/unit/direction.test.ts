// A file's starting direction: Arabic files open right to left, plain
// Lean files left to right.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EditorState } from "@codemirror/state";
import { computeIsolates, initialDirection, fileDirection, rtlCode } from "../../src/editor/bidi";
import { alburhan } from "../../src/editor/language";

test("a plain Lean file opens left to right", () => {
  const text = readFileSync(new URL("../../examples/hello/Hello/PlainLean.lean", import.meta.url), "utf8");
  assert.equal(initialDirection(text), "ltr");
  assert.equal(initialDirection("theorem t (n : Nat) : 0 + n = n := by\n  omega\n"), "ltr");
  assert.equal(initialDirection("import Hello.Basic\nimport Hello.PlainLean\n"), "ltr");
});

test("an Arabic file, or an empty one, opens right to left", () => {
  const text = readFileSync(new URL("../../examples/hello/Hello/Basic.lean", import.meta.url), "utf8");
  assert.equal(initialDirection(text), "rtl");
  assert.equal(initialDirection("-- تعليق\ndef x := 1\n"), "rtl");
  assert.equal(initialDirection(""), "rtl");
});

test("typing Arabic into a plain file doesn't flip it", () => {
  let state = EditorState.create({ doc: "def x := 1\n", extensions: rtlCode });
  assert.equal(fileDirection(state), "ltr");
  state = state.update({ changes: { from: 0, insert: "-- مثال\n" } }).state;
  assert.equal(fileDirection(state), "ltr");
});

test("`<=` keeps its shape everywhere, so it never looks like `=>`", () => {
  for (const line of ["<=", "  <= س", "عرف ف =: دالة س <= س", "قيم (س <= 5)", "  | 0 <= س"]) {
    const doc = "-- مثال\n" + line, at = doc.indexOf("<=");
    const state = EditorState.create({ doc, extensions: [alburhan(), rtlCode] });
    let inner = "";
    computeIsolates(state, 0, doc.length).between(at, at + 2, (from, to, value) => {
      if (from === at && to === at + 2) inner = value.spec.attributes.dir;
    });
    assert.equal(inner, "ltr", line);
  }
});
