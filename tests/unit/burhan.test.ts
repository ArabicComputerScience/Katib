// Burhan files (.brhn) and the Burhan library as Zouhair writes it
// (github.com/ArabicComputerScience/Burahan): .brhn files are sources Lean
// checks but not modules; `arSym "و"` parsers declare words too; Burhan's
// input arrows \from and \mf.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isSource, isBurhan, sourceExtension, BURHAN_HEADER } from "../../src/project/sources";
import { buildGraph, dependentsOf, layers, moduleOfFile } from "../../src/project/imports";
import { importEdits, moduleRenames, movedFiles } from "../../src/project/refactor";
import { learnVocabulary, wordsInFile } from "../../src/project/vocabulary";
import { expand } from "../../src/editor/abbrev";

// The layout of the Burhan repository: a Lake library and .brhn examples.
const burhanProject = () => new Map<string, string>([
  ["lakefile.lean", "import Lake\nopen Lake DSL\n\npackage «burhan» where\n\n@[default_target]\nlean_lib Burhan where\n"],
  ["Burhan.lean", "import Burhan.Parser\nimport Burhan.Syntax\nimport Burhan.Prelude\n"],
  ["Burhan/Parser.lean", "import Lean\n"],
  ["Burhan/Prelude.lean", 'import Burhan.Parser\nnotation "عدد" => Nat\nnotation "نص" => String\n'],
  ["Burhan/Syntax.lean", [
    "import Burhan.Parser",
    "import Burhan.Prelude",
    "namespace Burhan",
    'macro "صحيح" : term => `(true)',
    '@[term_parser] def arAnd := trailing_parser:35:35 arSym "و" >> termParser 36',
    "",
    '@[term_parser] def arOr := trailing_parser:30:30 (arSym "أو" <|> arSym "او") >> termParser 31',
    'syntax (name := arIf) ("إذا " <|> "اذا ") term (" فإن " <|> " فان ") term',
    '  (" وإلا " <|> " والا ") term : term',
    'syntax (name := arDef) "عرف " Burhan.arIdent arBinder* (" : " term)? " := " term : command',
    'macro colGe "بالانعكاس" : tactic => `(tactic| rfl)',
    "end Burhan",
  ].join("\n")],
  ["Examples.brhn", "import Burhan\n\n/-! # أمثلة -/\nعرف العدد := 5\nاحسب العدد + 2\n"],
  ["Examples2.brhn", "import Burhan\n\ndef x := 1\n"],
  ["Arabic.lean", "-- an early prototype that imports nothing\n"],
]);

test(".brhn and .lean are the sources; other files are not", () => {
  for (const f of ["Examples.brhn", "أمثلة/جديد.brhn", "Burhan/Syntax.lean", "lakefile.lean"]) assert.ok(isSource(f), f);
  for (const f of ["README.md", "lean-toolchain", "#Examples.brhn#", "x.brhn.bak", "brhn"]) assert.ok(!isSource(f), f);
  assert.ok(isBurhan("Examples.brhn") && !isBurhan("Burhan.lean"));
  assert.equal(sourceExtension("a/b.brhn"), ".brhn");
  assert.equal(sourceExtension("a/b.lean"), ".lean");
  assert.equal(sourceExtension("a/b.md"), "");
  assert.equal(BURHAN_HEADER, "", "a new .brhn file starts empty: Katib adds import Burhan for Lean");
});

test("a .brhn file imports modules but is not one", () => {
  const g = buildGraph(burhanProject());
  assert.equal(moduleOfFile("Examples.brhn"), null);
  assert.equal(g.moduleOf.get("Examples.brhn"), null);
  assert.deepEqual(g.imports.get("Examples.brhn"), [{ module: "Burhan", file: "Burhan.lean" }]);
  assert.deepEqual(g.importedBy.get("Burhan.lean"), ["Examples.brhn", "Examples2.brhn"]);
  // Saving the syntax file rechecks the Burhan files that use it, through Burhan.lean.
  assert.deepEqual(dependentsOf(g, "Burhan/Syntax.lean"), ["Burhan.lean", "Examples.brhn", "Examples2.brhn"]);
  // `import Examples` cannot mean the .brhn file: only .lean files are modules.
  const g2 = buildGraph(new Map([["A.brhn", "import Burhan\n"], ["B.lean", "import A\n"]]));
  assert.deepEqual(g2.imports.get("B.lean"), [{ module: "A", file: null }]);
  // The .brhn files sit in the last layer of the module map.
  assert.deepEqual(layers(g).at(-1), ["Examples.brhn", "Examples2.brhn"]);
});

test("moving a library file rewrites the import in .brhn files too", () => {
  const files = [...burhanProject().keys()];
  const moved = movedFiles("Burhan.lean", "Burhan/All.lean", files);
  const edits = importEdits(new Map([["Examples.brhn", "import Burhan\n"]]), moduleRenames(moved));
  assert.deepEqual(edits.get("Examples.brhn"), [{ from: 7, to: 13, insert: "Burhan.All" }]);
});

test("Burhan's words are learned from its library, `arSym` parsers included", () => {
  const v = learnVocabulary(burhanProject());
  for (const k of ["صحيح", "و", "أو", "او", "إذا", "اذا", "فإن", "فان", "وإلا", "والا", "عرف", "عدد", "نص"])
    assert.ok(v.keywords.includes(k), k);
  assert.deepEqual(v.tactics, ["بالانعكاس"]);
  assert.equal(v.origin["و"], "Burhan/Syntax.lean:5");
  assert.equal(v.origin["او"], "Burhan/Syntax.lean:7");
  // A .brhn file uses words; it declares none.
  assert.ok(!v.keywords.includes("احسب"));
});

test("hand-written parsers for tactics and commands", () => {
  const w = wordsInFile([
    '@[tactic_parser] def arSimp := leading_parser arSym "بسّط"',
    '@[command_parser] def arShow := leading_parser symbol "اعرض " >> termParser',
    '@[term_parser] def notArabic := leading_parser symbol "fun"',
    'def helper := arSym "ليست_كلمة"', // not registered as a parser
  ].join("\n"));
  assert.deepEqual([...w.tactics.keys()], ["بسّط"]);
  assert.deepEqual([...w.keywords.keys()], ["اعرض"]);
});

test("Burhan's arrows: \\from gives ⟵ and \\mf gives ↤", () => {
  assert.equal(expand("from")?.text, "⟵");
  assert.equal(expand("mf")?.text, "↤");
  assert.equal(expand("to")?.text, "→"); // Lean's own table is untouched
});
