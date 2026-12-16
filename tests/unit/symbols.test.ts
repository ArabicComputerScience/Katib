// Favourite symbols: how each is typed, and what can be added.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SYMBOLS, loadSymbols, onKeyboard, readSymbol, shortcutsFor } from "../../src/ui/symbols";

test("symbols: the shortcut of each, AlBurhan's first", () => {
  assert.equal(shortcutsFor("↤")[0], "mf");
  assert.equal(shortcutsFor("∀")[0], "لكل");
  assert.ok(shortcutsFor("∀").includes("forall"));
  assert.ok(shortcutsFor("⟨⟩").includes("<>"));
  assert.deepEqual(shortcutsFor("<="), []);
  assert.ok(onKeyboard("<=") && !onKeyboard("↤"));
});

test("symbols: added as the symbol itself or by its shortcut", () => {
  assert.equal(readSymbol(" ℕ "), "ℕ");
  assert.equal(readSymbol("\\mf"), "↤");
  assert.equal(readSymbol("\\لكل"), "∀");
  assert.equal(readSymbol("\\nosuchname"), null);
  assert.equal(readSymbol("  "), null);
});

test("symbols: the list starts with ↤ and <=, and is read back as saved", () => {
  const store = new Map<string, string>();
  (globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null };
  assert.deepEqual(loadSymbols(), DEFAULT_SYMBOLS);
  store.set("katib.symbols", '["∀","∀",3,""]');
  assert.deepEqual(loadSymbols(), ["∀"]);
  store.set("katib.symbols", "[]");
  assert.deepEqual(loadSymbols(), []);
  store.set("katib.symbols", "{broken");
  assert.deepEqual(loadSymbols(), DEFAULT_SYMBOLS);
});
