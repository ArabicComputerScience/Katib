// What `قيم` prints in a right-to-left file (src/ui/result.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { layoutResult } from "../../src/ui/result";

const show = (s: string) => layoutResult(s).map((l) =>
  (l.value ? "" : "text: ") + l.pieces.map((p) => p.dir ? `‹${p.text}›` : p.text).join(""));

test("results: a list, a pair and a number follow the line, each item whole", () => {
  assert.deepEqual(show("[1, 2, 3]"), ["[‹1›, ‹2›, ‹3›]"]);
  assert.deepEqual(show("#[[1, -2], []]"), ["#[[‹1›, ‹-2›], []]"]);
  assert.deepEqual(show('["a, b", "س"]'), ['[‹"a, b"›, ‹"س"›]']);
  assert.deepEqual(show("(1, true)"), ["(‹1›, ‹true›)"]);
  assert.deepEqual(show("true"), ["‹true›"]);
  assert.deepEqual(show("1.700000"), ["‹1.700000›"]);
  assert.deepEqual(show("[1, 2] : List ℕ"), ["[‹1›, ‹2›] : ‹List ℕ›"]);
});

test("results: a list over several lines is one value", () => {
  assert.deepEqual(show("[some 1,\n some 2]\nthe end is text"), ["[‹some 1›,", " ‹some 2›]", "text: the end is text"]);
});

test("results: sentences and terms with a type stay as Lean writes them", () => {
  assert.deepEqual(show("declaration uses sorry"), ["text: declaration uses sorry"]);
  assert.deepEqual(show("(n : ℕ) → n = n"), ["text: (n : ℕ) → n = n"]);
});

test("results: no character is lost", () => {
  for (const s of ['{ x := 1 } #', '["a', "[a#b, :=, ::]", "", "[1,\n\n2]", "#[1] # x\"", "[س، (ص)]"])
    assert.equal(layoutResult(s).map((l) => l.pieces.map((p) => p.text).join("")).join("\n"), s);
});
