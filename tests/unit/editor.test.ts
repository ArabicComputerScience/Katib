// Unit tests that need no browser: grammar, bidi runs, abbreviations,
// goal parsing. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import { alburhan } from "../../src/editor/language";
import { computeIsolates } from "../../src/editor/bidi";
import { expand } from "../../src/editor/abbrev";
import { parseGoal } from "../../src/ui/goals";
import { pathToUri } from "../../src/host/types";

function stateOf(doc: string) {
  const state = EditorState.create({ doc, extensions: alburhan() });
  ensureSyntaxTree(state, doc.length, 5000);
  return state;
}

function tokens(doc: string) {
  const state = stateOf(doc);
  const out: string[] = [];
  ensureSyntaxTree(state, doc.length)!.iterate({
    enter: (n) => { if (!n.node.firstChild && n.name !== "File") out.push(`${n.name}:${doc.slice(n.from, n.to)}`); },
  });
  return out;
}

function runs(doc: string, words = false) {
  const state = stateOf(doc);
  const out: string[] = [];
  computeIsolates(state, 0, doc.length).between(0, doc.length, (from, to, deco) => {
    if ((deco.spec.class === "cm-rtl-word") !== words) return;
    out.push((deco.spec.attributes.dir === "ltr" ? "L:" : "A:") + doc.slice(from, to));
  });
  return out;
}

test("tokens: Arabic and Latin keywords, quoted names, math, comments", () => {
  const t = tokens("نظرية «جمع» (n : ℕ) : n + ٠ = n := by simp -- تعليق");
  assert.deepEqual(t, [
    "ArabicKeyword:نظرية", "QuotedIdent:«جمع»", "(:(", "Identifier:n", "Operator::",
    "Identifier:ℕ", "):)", "Operator::", "Identifier:n", "Operator:+", "Number:٠",
    "Operator:=", "Identifier:n", "Operator::=", "Keyword:by", "Tactic:simp", "LineComment:-- تعليق",
  ]);
});

test("tokens: nested block comments and doc comments", () => {
  assert.deepEqual(tokens("/- a /- b -/ c -/ x"), ["BlockComment:/- a /- b -/ c -/", "Identifier:x"]);
  assert.deepEqual(tokens("/-- doc -/"), ["DocComment:/-- doc -/"]);
});

test("bidi: a Latin-only line is one left-to-right run, then its comment", () => {
  assert.deepEqual(runs(`theorem t (n : Nat) : n + 0 = n := by simp -- note "x"`),
    [`L:theorem t (n : Nat) : n + 0 = n := by simp`, `L:-- note "x"`]);
});

test("bidi: AlBurhan written in Arabic flows right to left, brackets included", () => {
  // Only `:=` (kept as one sign) and the operations are isolated: `(س : عدد)`
  // is laid out like Arabic text, and the browser mirrors its brackets.
  assert.deepEqual(runs("عرف مربع (س : عدد) : عدد := س * س"), ["L::=", "L:س * س"]);
  assert.deepEqual(runs("عرف جمع (س ص : عدد) : عدد := س + ص"), ["L::=", "L:س + ص"]);
  // `⟵` stays between the two sides, each side read left to right.
  assert.deepEqual(runs("مبرهنة التناظر (أ ب : عدد) : أ = ب ⟵ ب = أ البرهان"), ["L:أ = ب", "L:ب = أ"]);
  // Arguments without a sign keep the order of the line: 10 on the right of 20.
  assert.deepEqual(runs("احسب جمع 10 20"), []);
});

test("bidi: operations read left to right, as in English", () => {
  assert.deepEqual(runs("احسب مربع 5 + جمع 2 3"), ["L:مربع 5 + جمع 2 3"]);
  assert.deepEqual(runs("احسب (العدد + 1) * 2"), ["L:(العدد + 1) * 2"]);
  assert.deepEqual(runs("احسب -س + 1"), ["L:-س + 1"]);
  // A bracket that closes beyond `:` is not taken into the operation.
  assert.deepEqual(runs("عرف ف (س : عدد) (ب : س + 1 = 2) := ب"), ["L:س + 1 = 2", "L::="]);
  // `<=` outside a function is a comparison.
  assert.deepEqual(runs("احسب إذا س <= 5 ثم 1 وإلا 2"), ["L:س <= 5"]);
  // Each Arabic name inside an operation is its own island, so that `+` and
  // numbers next to it keep the left-to-right order.
  assert.deepEqual(runs("احسب العدد + 2 * س", true), ["A:العدد", "A:س"]);
  assert.deepEqual(runs("احسب جمع 10 20", true), []);
});

test("bidi: AlBurhan's <= arrow keeps its shape, and so does ←", () => {
  // Without its own isolate the browser would mirror `<=` and show `=>`.
  assert.deepEqual(runs("عرف مضاعف := دالة (س : عدد) <= 2 * س"), ["L::=", "L:<=", "L:2 * س"]);
  assert.deepEqual(runs("  | ن + 1 <= (ن + 1) * مضروب ن"), ["L:ن + 1", "L:<=", "L:(ن + 1) * مضروب ن"]);
  assert.deepEqual(runs("مبرهنة ر (أ ب : عبارة) : أ ← ب البرهان"), []);
});

test("bidi: a comment stays at the end of the line", () => {
  assert.deepEqual(runs("احسب العدد + 2   -- 7"), ["L:العدد + 2", "L:-- 7"]);
  assert.deepEqual(runs("احسب مربع 5 -- يعطي 25"), ["A:-- يعطي 25"]);
});

test("bidi: Latin inside AlBurhan is one left-to-right stretch with its brackets", () => {
  assert.deepEqual(runs("مبرهنة t (n : Nat) : n + 0 = n البرهان"), ["L:t (n : Nat) : n + 0 = n"]);
  assert.deepEqual(runs("عرف طول_ (س : List Nat) := س.length"), ["L:List Nat", "L::="]);
});

test("bidi: Arabic keyword, Arabic name, then the expression as one run", () => {
  assert.deepEqual(runs("نظرية «جمع_صفر» (n : ℕ) : n + 0 = n := بـ بسط"),
    ["L:(n : ℕ) : n + 0 = n", "L::="]);
});

test("bidi: Arabic comments and strings get their own isolate", () => {
  assert.deepEqual(runs(`#eval IO.println "مرحبا"  -- تحية`),
    ["L:#eval IO.println", `A:"مرحبا"`, "A:-- تحية"]);
});

test("abbreviations: Lean's table and AlBurhan's Arabic aliases", () => {
  assert.equal(expand("lambda")?.text, "λ");
  assert.equal(expand("forall")?.text, "∀");
  assert.equal(expand("to")?.text, "→");
  assert.equal(expand("N")?.text, "ℕ");
  assert.equal(expand("لكل")?.text, "∀");
  assert.deepEqual(expand("<>"), { text: "⟨⟩", cursor: 1 });
});

test("goals: hypotheses, case names and the target are split", () => {
  assert.deepEqual(parseGoal("case succ\nk : ℕ\nih : 0 + k = k\n⊢ 0 + (k + 1) = k + 1"), [
    { kind: "case", text: "succ" },
    { kind: "hyp", names: "k", text: "ℕ" },
    { kind: "hyp", names: "ih", text: "0 + k = k" },
    { kind: "target", text: "0 + (k + 1) = k + 1" },
  ]);
});

test("file URIs for Unix and Windows paths", () => {
  assert.equal(pathToUri("/home/u/My Proj/A.lean"), "file:///home/u/My%20Proj/A.lean");
  assert.equal(pathToUri("C:\\Users\\u\\AlBurhan\\A.lean"), "file:///C:/Users/u/AlBurhan/A.lean");
});

test("tokens: plain Lean commands like #eval and #check", () => {
  assert.deepEqual(tokens("#eval double 21"), ["HashCommand:#eval", "Identifier:double", "Number:21"]);
  assert.deepEqual(tokens("#check Nat.add"), ["HashCommand:#check", "Identifier:Nat.add"]);
});
