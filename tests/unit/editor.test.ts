// Unit tests that need no browser: grammar, bidi runs, abbreviations,
// goal parsing. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import { burhan } from "../../src/editor/language";
import { computeIsolates } from "../../src/editor/bidi";
import { expand } from "../../src/editor/abbrev";
import { parseGoal } from "../../src/ui/goals";
import { pathToUri } from "../../src/host/types";

function stateOf(doc: string) {
  const state = EditorState.create({ doc, extensions: burhan() });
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

function runs(doc: string) {
  const state = stateOf(doc);
  const out: string[] = [];
  computeIsolates(state, 0, doc.length).between(0, doc.length, (from, to, deco) => {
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

test("bidi: a Latin-only line is one left-to-right run", () => {
  assert.deepEqual(runs(`theorem t (n : Nat) : n + 0 = n := by simp -- note "x"`),
    [`L:theorem t (n : Nat) : n + 0 = n := by simp -- note "x"`]);
});

test("bidi: Arabic keyword, Arabic name, then the expression as one run", () => {
  assert.deepEqual(runs("نظرية «جمع_صفر» (n : ℕ) : n + 0 = n := بـ بسط"),
    ["L:(n : ℕ) : n + 0 = n", "L::="]);
});

test("bidi: Arabic comments and strings get their own isolate", () => {
  assert.deepEqual(runs(`#eval IO.println "مرحبا"  -- تحية`),
    ["L:#eval IO.println", `A:"مرحبا"`, "A:-- تحية"]);
});

test("abbreviations: Lean's table and Burhan's Arabic aliases", () => {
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
  assert.equal(pathToUri("C:\\Users\\u\\Burhan\\A.lean"), "file:///C:/Users/u/Burhan/A.lean");
});

test("tokens: plain Lean commands like #eval and #check", () => {
  assert.deepEqual(tokens("#eval double 21"), ["HashCommand:#eval", "Identifier:double", "Number:21"]);
  assert.deepEqual(tokens("#check Nat.add"), ["HashCommand:#check", "Identifier:Nat.add"]);
});
