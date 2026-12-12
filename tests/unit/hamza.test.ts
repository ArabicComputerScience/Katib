import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import { alburhan } from "../../src/editor/language";
import { findHamzaClashes, hamzaDiagnostics, hamzaFreeKey, spellingKey } from "../../src/editor/hamza";

const occ = (...names: string[]) => names.map((name, i) => ({ name, from: i * 10, to: i * 10 + name.length }));

test("hamza: names that differ only in hamza are flagged, both ways", () => {
  const r = findHamzaClashes(occ("أمر", "امر", "أمر"));
  assert.deepEqual(r.map((c) => [c.name, c.others]), [["أمر", ["امر"]], ["امر", ["أمر"]], ["أمر", ["امر"]]]);
});

test("hamza: every hamza form is caught (أ إ آ ٱ ؤ ئ ء)", () => {
  for (const [a, b] of [["إيمان", "ايمان"], ["آية", "اية"], ["ٱسم", "اسم"], ["مؤمن", "مومن"], ["سئل", "سيل"], ["جزء_أول", "جز_أول"], ["مبتدئ", "مبتدى"]])
    assert.equal(findHamzaClashes(occ(a, b)).length, 2, `${a} / ${b}`);
});

test("hamza: kashida, ى/ي and combining hamza are not differences", () => {
  assert.equal(findHamzaClashes(occ("مجمـوع", "مجموع")).length, 0);
  assert.equal(findHamzaClashes(occ("مستوى", "مستوي")).length, 0);
  assert.equal(findHamzaClashes(occ("أمر", "أمر")).length, 0);
  assert.equal(spellingKey("أمر"), "أمر");
});

test("hamza: names are never merged, different words stay apart", () => {
  assert.notEqual(spellingKey("أمر"), spellingKey("امر"));
  assert.equal(hamzaFreeKey("أمر"), hamzaFreeKey("امر"));
  assert.equal(findHamzaClashes(occ("أمر", "أمير", "x", "y")).length, 0);
});

test("hamza: warnings come from names in code, not comments or strings", () => {
  const doc = [
    "def «أمر» : Nat := 1",
    "def «امر» : Nat := 2",
    "-- «إيمان» and «ايمان» in a comment are ignored",
    "#eval «أمر» + «امر»",
  ].join("\n");
  const state = EditorState.create({ doc, extensions: [alburhan()] });
  ensureSyntaxTree(state, state.doc.length, 5000);
  const d = hamzaDiagnostics(state);
  assert.equal(d.length, 4);
  assert.ok(d.every((x) => x.severity === "warning" && x.message.includes("الهمزة")));
  assert.deepEqual(d.map((x) => state.doc.lineAt(x.from).number), [1, 2, 4, 4]);
});
