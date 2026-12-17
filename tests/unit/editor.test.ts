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
    if (deco.spec.class === "cm-mirrored" || (deco.spec.class === "cm-rtl-word") !== words) return;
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

test("bidi: Arabic code reads right to left, its arithmetic left to right", () => {
  assert.deepEqual(runs("قيم 10 - 4"), ["L:10 - 4"]);
  assert.deepEqual(runs("قيم 17 / 5 + 2 ^ 10"), ["L:17 / 5 + 2 ^ 10"]);
  assert.deepEqual(runs("عرف مربع (س : عدد) : عدد := س * س"), ["L::=", "L:س * س"]);
  assert.deepEqual(runs("عرف جمع (س ص : عدد) : عدد =: س + ص", true), ["A:س", "A:ص"]);
  // Comparisons, `==` and arrows stay with the line and end the arithmetic.
  assert.deepEqual(runs("مبرهنة التناظر (أ ب : عدد) : أ = ب ⟵ ب = أ البرهان"), []);
  assert.deepEqual(runs("تحقق 10 - 4 == 6"), ["L:10 - 4", "L:==", "L:6"]);
  assert.deepEqual(runs("قيم إذا س + 1 > 3 فإن 1 وإلا 2"), ["L:س + 1", "L:3", "L:1", "L:2"]);
  assert.deepEqual(runs("قيم [1 + 2, 3]"), ["L:1 + 2", "L:3"]);
  assert.deepEqual(runs("  | 0 <= 0"), ["L:0", "L:<=", "L:0"]);
});

test("bidi: a call or a typed term inside arithmetic reads right to left", () => {
  const all = (doc: string) => [...runs(doc), ...runs(doc, true)].sort();
  assert.deepEqual(all("  | ن + 1 <= (ن + 1) * مضروب ن"),
    ["L:ن + 1", "L:<=", "L:(ن + 1) * مضروب ن", "L:ن + 1", "A:ن", "A:(ن + 1)", "A:ن", "A:مضروب ن"].sort());
  assert.deepEqual(all("قيم (-3 : عدد_صحيح) + 1"), ["L:(-3 : عدد_صحيح) + 1", "A:(-3 : عدد_صحيح)", "L:-3"].sort());
  assert.deepEqual(all("قيم جمع 10 20 - 5"), ["L:جمع 10 20 - 5", "A:جمع 10 20", "L:10", "L:20"].sort());
});

test("bidi: signs that are not arithmetic", () => {
  assert.deepEqual(runs("  تبسيط +سياقيا"), []);
  assert.deepEqual(runs("  | `(مجموع [$س, $ب,*]) <= $ب").filter((r) => r.includes("*")), []);
});

test("bidi: a number keeps its digits in order, with its minus", () => {
  assert.deepEqual(runs("قيم جمع 123 3.5"), ["L:123", "L:3.5"]);
  assert.deepEqual(runs("قيم -3 + 10"), ["L:-3 + 10"]);
  assert.deepEqual(runs("قيم مطلق (-3)"), ["L:-3"]);
  assert.deepEqual(runs("قيم 10-4"), ["L:10-4"]);
  // After a name, `-19` is one argument (AlBurhan gives Lean `(-19)`).
  assert.deepEqual(runs("قيم القيمة_المطلقة -19"), ["L:-19"]);
  assert.deepEqual(runs("قيم جمع -2 (-3)"), ["L:-2", "L:-3"]);
  // after a number it subtracts
  assert.deepEqual(runs("قيم 3 -1"), ["L:3 -1"]);
  assert.deepEqual(runs("قيم القيمة_المطلقة -19 + 1"), ["L:القيمة_المطلقة -19 + 1", "L:-19"]);
  assert.deepEqual(runs("قيم القيمة_المطلقة -19 + 1", true), ["A:القيمة_المطلقة -19"]);
  // still subtraction
  assert.deepEqual(runs("قيم ن - 1"), ["L:ن - 1"]);
  assert.deepEqual(runs("قيم (ن + 1) -1"), ["L:(ن + 1) -1", "L:ن + 1"]);
  assert.deepEqual(runs("قيم ن - -1"), ["L:ن - -1"]);
});

test("bidi: <= always keeps its shape, other comparisons are mirrored", () => {
  assert.deepEqual(runs("عرف مضاعف := دالة (س : عدد) <= 2 * س"), ["L::=", "L:<=", "L:2 * س"]);
  assert.deepEqual(runs("قيم إذا س <= 5 فإن 1 وإلا 2"), ["L:<=", "L:5", "L:1", "L:2"]);
  assert.deepEqual(runs("قيم إذا س >= 5 فإن 1 وإلا 2"), ["L:5", "L:1", "L:2"]);
  assert.deepEqual(runs("مبرهنة ر (أ ب : عبارة) : أ ← ب البرهان"), []);
});

test("bidi: a comment stays at the end of the line", () => {
  assert.deepEqual(runs("قيم العدد + 2   -- 7"), ["L:العدد + 2", "L:7"]);
  assert.deepEqual(runs("قيم العدد + 2   -- 7", true).sort(), ["A:-- 7", "A:العدد"]);
  assert.deepEqual(runs("قيم العدد - 9   -- -2"), ["L:العدد - 9", "L:-2"]);
  assert.deepEqual(runs("قيم مربع 5 -- يعطي 25"), ["L:5", "A:-- يعطي 25", "L:25"]);
  assert.deepEqual(runs("قيم ليس خطأ -- true"), ["L:true"]);
  assert.deepEqual(runs("قيم ليس خطأ -- true", true), ["A:-- true"]);
});

test("bidi: a Latin word in Arabic code keeps its letters, not the line's order", () => {
  assert.deepEqual(runs("مبرهنة t (n : Nat) : n + 0 = n البرهان"), ["L:t", "L:n", "L:Nat", "L:n + 0", "L:n"]);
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

/** The arrows drawn mirrored. */
function mirroredArrows(doc: string) {
  const out: string[] = [];
  computeIsolates(stateOf(doc), 0, doc.length).between(0, doc.length, (from, to, deco) => {
    if (deco.spec.class === "cm-mirrored") out.push(doc.slice(from, to));
  });
  return out;
}

test("bidi: in Arabic code an arrow points at the result on screen", () => {
  // `نص ← لون` is Lean's `لون → نص`: both are drawn mirrored, pointing left at نص.
  assert.deepEqual(mirroredArrows("عرف اسم_اللون : نص ← لون"), ["←"]);
  assert.deepEqual(mirroredArrows("عرف اسم_اللون : لون → نص"), ["→"]);
  assert.deepEqual(mirroredArrows("عرف ف : عدد ⟵ عدد ⟵ عدد"), ["⟵", "⟵"]);
  // `↤` already points left, at the body; `=>` and `<=` keep their shape.
  assert.deepEqual(mirroredArrows("عرف زد := دالة س ↤ س + 1"), []);
  assert.deepEqual(mirroredArrows("  | .أحمر <= \"أحمر\""), []);
  // English Lean is left to right: nothing is mirrored.
  assert.deepEqual(mirroredArrows("def f : Nat → Nat := id"), []);
});
