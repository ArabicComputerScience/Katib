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

test("bidi: Arabic code reads right to left, operations included", () => {
  // Only `:=` and the numbers are isolated; the browser lays out the rest.
  assert.deepEqual(runs("عرف مربع (س : عدد) : عدد := س * س"), ["L::="]);
  assert.deepEqual(runs("عرف جمع (س ص : عدد) : عدد =: س + ص"), ["L:=:"]);
  assert.deepEqual(runs("مبرهنة التناظر (أ ب : عدد) : أ = ب ⟵ ب = أ البرهان"), []);
  assert.deepEqual(runs("تحقق مجموع 3 == 14"), ["L:3", "L:==", "L:14"]);
  assert.deepEqual(runs("  | ن + 1 <= (ن + 1) * مضروب ن"), ["L:1", "L:<=", "L:1"]);
  assert.deepEqual(runs("  | 0 <= 0"), ["L:0", "L:<=", "L:0"]);
});

test("bidi: a number keeps its digits in order, with its minus", () => {
  assert.deepEqual(runs("قيم جمع 123 3.5"), ["L:123", "L:3.5"]);
  assert.deepEqual(runs("قيم -3 + 10"), ["L:-3", "L:10"]);
  assert.deepEqual(runs("قيم مطلق (-3)"), ["L:-3"]);
  assert.deepEqual(runs("قيم 10-4"), ["L:10", "L:4"]);
  assert.deepEqual(runs("قيم س -4"), ["L:4"]);
});

test("bidi: the arrow <= keeps its shape, a comparison is mirrored", () => {
  assert.deepEqual(runs("عرف مضاعف := دالة (س : عدد) <= 2 * س"), ["L::=", "L:<=", "L:2"]);
  assert.deepEqual(runs("قيم إذا س <= 5 فإن 1 وإلا 2"), ["L:5", "L:1", "L:2"]);
  assert.deepEqual(runs("مبرهنة ر (أ ب : عبارة) : أ ← ب البرهان"), []);
});

test("bidi: a comment stays at the end of the line", () => {
  assert.deepEqual(runs("قيم العدد + 2   -- 7"), ["L:2"]);
  assert.deepEqual(runs("قيم العدد + 2   -- 7", true), ["A:-- 7"]);
  assert.deepEqual(runs("قيم العدد - 9   -- -2"), ["L:9", "L:-2"]);
  assert.deepEqual(runs("قيم مربع 5 -- يعطي 25"), ["L:5", "A:-- يعطي 25"]);
  assert.deepEqual(runs("قيم ليس خطأ -- true"), ["L:true"]);
  assert.deepEqual(runs("قيم ليس خطأ -- true", true), ["A:-- true"]);
});

test("bidi: a Latin word in Arabic code keeps its letters, not the line's order", () => {
  assert.deepEqual(runs("مبرهنة t (n : Nat) : n + 0 = n البرهان"), ["L:t", "L:n", "L:Nat", "L:n", "L:0", "L:n"]);
  assert.deepEqual(runs("  | zero <= simp"), ["L:zero", "L:<=", "L:simp"]);
});

test("bidi: a line of English Lean stays left to right, Arabic names whole inside", () => {
  assert.deepEqual(runs("def «امر» : ℕ := 2"), ["L:def «امر» : ℕ := 2"]);
  assert.deepEqual(runs("def «امر» : ℕ := 2", true), ["A:«امر»"]);
  assert.deepEqual(runs(`#eval IO.println "مرحبا"  -- تحية`).sort(),
    [`A:"مرحبا"`, "A:-- تحية", `L:#eval IO.println "مرحبا"`]);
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
