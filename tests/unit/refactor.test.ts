// Managing files and names across a project: moving files rewrites the
// imports that name them, renaming a name changes its uses (never inside
// comments or strings, never inside a longer name).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applyEdits, previewLines, movedFiles, moduleRenames, importEdits, moduleToWrite, nameAt,
  asLeanName, wordEdits, lspEdits, cleanPath, countEdits } from "../../src/project/refactor";

const ex = (f: string) => readFileSync(new URL("../../examples/alburhan-arabic/" + f, import.meta.url), "utf8");
const arabicProject = () => new Map(["البرهان.lean", "البرهان/صيغة.lean", "البرهان/حساب.lean", "البرهان/تمارين.lean"]
  .map((f) => [f, ex(f)] as [string, string]));
const applyAll = (contents: Map<string, string>, edits: Map<string, { from: number; to: number; insert: string }[]>) =>
  new Map([...contents].map(([f, t]) => [f, edits.has(f) ? applyEdits(t, edits.get(f)!) : t] as [string, string]));

test("module names are written as Lean needs them", () => {
  assert.equal(moduleToWrite("Hello/Basic.lean"), "Hello.Basic");
  assert.equal(moduleToWrite("البرهان/صيغة.lean"), "«البرهان».«صيغة»");
  assert.equal(asLeanName("مربع"), "«مربع»");
  assert.equal(asLeanName("double"), "double");
  assert.equal(asLeanName("«أكبر»"), "«أكبر»");
});

test("renaming an Arabic file rewrites the imports that name it", () => {
  const contents = arabicProject();
  const files = [...contents.keys()];
  const moved = movedFiles("البرهان/صيغة.lean", "البرهان/قواعد.lean", files);
  const edits = importEdits(contents, moduleRenames(moved));
  assert.ok(edits.size >= 2, "the root file and the others import صيغة");
  const after = applyAll(contents, edits);
  for (const [f, t] of after) {
    assert.ok(!/«صيغة»/.test(t.split("\n").filter((l) => l.startsWith("import")).join("\n")), f);
  }
  assert.match(after.get("البرهان.lean")!, /^import «البرهان»\.«قواعد»$/m);
});

test("moving a folder moves every module in it", () => {
  const contents = arabicProject();
  const moved = movedFiles("البرهان", "أساس/البرهان", [...contents.keys()]);
  assert.equal(moved.get("البرهان/حساب.lean"), "أساس/البرهان/حساب.lean");
  assert.ok(!moved.has("البرهان.lean"), "a file next to the folder does not move");
  const after = applyAll(contents, importEdits(contents, moduleRenames(moved)));
  assert.match(after.get("البرهان.lean")!, /^import «أساس»\.«البرهان»\.«حساب»$/m);
});

test("hamza variants are different names", () => {
  const contents = new Map([["A.lean", "def «أكبر» := 1\ndef «اكبر» := 2\n#eval «أكبر» + «اكبر»\n"]]);
  const edits = wordEdits(contents, "«أكبر»", "«الأكبر»");
  assert.equal(countEdits(edits).places, 2);
  assert.equal(applyAll(contents, edits).get("A.lean"), "def «الأكبر» := 1\ndef «اكبر» := 2\n#eval «الأكبر» + «اكبر»\n");
});

test("renaming by text skips comments, strings and longer names", () => {
  const text = "def double (n : Nat) := 2 * n -- double it\n/- double -/\ndef doubleTwice := double (double 1)\n#eval s!\"double\"\nexample := double.succ\n";
  const edits = wordEdits(new Map([["A.lean", text]]), "double", "twice");
  const after = applyEdits(text, edits.get("A.lean")!);
  assert.equal(after, "def twice (n : Nat) := 2 * n -- double it\n/- double -/\ndef doubleTwice := twice (twice 1)\n#eval s!\"double\"\nexample := twice.succ\n");
});

test("a name written plain and in «» is the same name", () => {
  const text = "def x := 1\n#eval «x» + x\n";
  const after = applyEdits(text, wordEdits(new Map([["A.lean", text]]), "x", "«س»").get("A.lean")!);
  assert.equal(after, "def «س» := 1\n#eval «س» + «س»\n");
});

test("the name under the cursor", () => {
  assert.deepEqual(nameAt("#eval «ضعف» 3", 8), { from: 6, to: 11, name: "«ضعف»" });
  assert.equal(nameAt("#eval Nat.succ 3", 11)?.name, "Nat.succ");
  assert.equal(nameAt("#eval 42", 7), null);
});

test("edits from Lean (line and character) become offsets", () => {
  const text = "def «ضعف» := 1\n#eval «ضعف»\n";
  const edits = lspEdits(text, [
    { range: { start: { line: 0, character: 4 }, end: { line: 0, character: 9 } }, newText: "«مثنى»" },
    { range: { start: { line: 1, character: 6 }, end: { line: 1, character: 11 } }, newText: "«مثنى»" },
  ]);
  assert.equal(applyEdits(text, edits), "def «مثنى» := 1\n#eval «مثنى»\n");
  assert.deepEqual(previewLines(text, edits).map((l) => [l.line, l.after]), [[1, "def «مثنى» := 1"], [2, "#eval «مثنى»"]]);
});

test("typed paths are checked", () => {
  assert.equal(cleanPath(" البرهان\\جديد.lean "), "البرهان/جديد.lean");
  assert.equal(cleanPath("./Hello//New.lean/"), "Hello/New.lean");
  for (const bad of ["", "../x.lean", "/etc/x", "C:/x.lean", "a/./b", "a:b.lean", "trailing. "]) assert.equal(cleanPath(bad), null, bad);
});
