// A file's starting direction: Arabic files open right to left, plain
// Lean files left to right.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EditorState } from "@codemirror/state";
import { initialDirection, fileDirection, rtlCode } from "../../src/editor/bidi";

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
