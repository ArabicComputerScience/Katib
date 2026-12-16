// AlBurhan files (.brhn) and the AlBurhan library as Zouhair writes it
// (github.com/ArabicComputerScience/Alburhan): .brhn files are sources Lean
// checks but not modules; `arSym "و"` parsers declare words too; AlBurhan's
// input arrows \from and \mf.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isSource, isAlBurhan, sourceExtension, ALBURHAN_HEADER } from "../../src/project/sources";
import { buildGraph, dependentsOf, layers, moduleOfFile } from "../../src/project/imports";
import { importEdits, moduleRenames, movedFiles } from "../../src/project/refactor";
import { learnVocabulary, wordsInFile } from "../../src/project/vocabulary";
import { expand } from "../../src/editor/abbrev";

// The layout of the AlBurhan repository: a Lake library and .brhn examples.
const alburhanProject = () => new Map<string, string>([
  ["lakefile.lean", "import Lake\nopen Lake DSL\n\npackage «alburhan» where\n\n@[default_target]\nlean_lib AlBurhan where\n"],
  ["AlBurhan.lean", "import AlBurhan.Parser\nimport AlBurhan.Syntax\nimport AlBurhan.Prelude\n"],
  ["AlBurhan/Parser.lean", "import Lean\n"],
  ["AlBurhan/Prelude.lean", 'import AlBurhan.Parser\nnotation "عدد" => Nat\nnotation "نص" => String\n'],
  ["AlBurhan/Syntax.lean", [
    "import AlBurhan.Parser",
    "import AlBurhan.Prelude",
    "namespace AlBurhan",
    'macro "صحيح" : term => `(true)',
    '@[term_parser] def arAnd := trailing_parser:35:35 arSym "و" >> termParser 36',
    "",
    '@[term_parser] def arOr := trailing_parser:30:30 (arSym "أو" <|> arSym "او") >> termParser 31',
    'syntax (name := arIf) ("إذا " <|> "اذا ") term (" فإن " <|> " فان ") term',
    '  (" وإلا " <|> " والا ") term : term',
    'syntax (name := arDef) "عرف " AlBurhan.arIdent arBinder* (" : " term)? " := " term : command',
    'macro colGe "بالانعكاس" : tactic => `(tactic| rfl)',
    "end AlBurhan",
  ].join("\n")],
  ["Examples.brhn", "import AlBurhan\n\n/-! # أمثلة -/\nعرف العدد := 5\nقيم العدد + 2\n"],
  ["Examples2.brhn", "import AlBurhan\n\ndef x := 1\n"],
  ["Arabic.lean", "-- an early prototype that imports nothing\n"],
]);

test(".brhn and .lean are the sources; other files are not", () => {
  for (const f of ["Examples.brhn", "أمثلة/جديد.brhn", "AlBurhan/Syntax.lean", "lakefile.lean"]) assert.ok(isSource(f), f);
  for (const f of ["README.md", "lean-toolchain", "#Examples.brhn#", "x.brhn.bak", "brhn"]) assert.ok(!isSource(f), f);
  assert.ok(isAlBurhan("Examples.brhn") && !isAlBurhan("AlBurhan.lean"));
  assert.equal(sourceExtension("a/b.brhn"), ".brhn");
  assert.equal(sourceExtension("a/b.lean"), ".lean");
  assert.equal(sourceExtension("a/b.md"), "");
  assert.equal(ALBURHAN_HEADER, "", "a new .brhn file starts empty: Katib adds import AlBurhan for Lean");
});

test("a .brhn file imports modules but is not one", () => {
  const g = buildGraph(alburhanProject());
  assert.equal(moduleOfFile("Examples.brhn"), null);
  assert.equal(g.moduleOf.get("Examples.brhn"), null);
  assert.deepEqual(g.imports.get("Examples.brhn"), [{ module: "AlBurhan", file: "AlBurhan.lean" }]);
  assert.deepEqual(g.importedBy.get("AlBurhan.lean"), ["Examples.brhn", "Examples2.brhn"]);
  // Saving the syntax file rechecks the AlBurhan files that use it, through AlBurhan.lean.
  assert.deepEqual(dependentsOf(g, "AlBurhan/Syntax.lean"), ["AlBurhan.lean", "Examples.brhn", "Examples2.brhn"]);
  // `import Examples` cannot mean the .brhn file: only .lean files are modules.
  const g2 = buildGraph(new Map([["A.brhn", "import AlBurhan\n"], ["B.lean", "import A\n"]]));
  assert.deepEqual(g2.imports.get("B.lean"), [{ module: "A", file: null }]);
  // The .brhn files sit in the last layer of the module map.
  assert.deepEqual(layers(g).at(-1), ["Examples.brhn", "Examples2.brhn"]);
});

test("moving a library file rewrites the import in .brhn files too", () => {
  const files = [...alburhanProject().keys()];
  const moved = movedFiles("AlBurhan.lean", "AlBurhan/All.lean", files);
  const edits = importEdits(new Map([["Examples.brhn", "import AlBurhan\n"]]), moduleRenames(moved));
  assert.deepEqual(edits.get("Examples.brhn"), [{ from: 7, to: 15, insert: "AlBurhan.All" }]);
});

test("AlBurhan's words are learned from its library, `arSym` parsers included", () => {
  const v = learnVocabulary(alburhanProject());
  for (const k of ["صحيح", "و", "أو", "او", "إذا", "اذا", "فإن", "فان", "وإلا", "والا", "عرف", "عدد", "نص"])
    assert.ok(v.keywords.includes(k), k);
  assert.deepEqual(v.tactics, ["بالانعكاس"]);
  assert.equal(v.origin["و"], "AlBurhan/Syntax.lean:5");
  assert.equal(v.origin["او"], "AlBurhan/Syntax.lean:7");
  // A .brhn file uses words; it declares none.
  assert.ok(!v.keywords.includes("قيم"));
});

test("the table of Lean's words gives keywords and tactics", () => {
  const v = learnVocabulary(new Map([["AlBurhan/Words.lean",
    'def keywordWords : String := "\n-- أصناف\nصنف = class\nنوع_من% = type_of%\n"\n\ndef tacticWords : String := "\nأدخل = intro\nنقح\' = refine\'\n"\n\ndef leanWords : String := "\nمضمن = inline\n"\n']]));
  assert.deepEqual(v.keywords, ["صنف"]);
  assert.deepEqual(v.tactics, ["أدخل", "نقح'"]);
  assert.equal(v.origin["صنف"], "AlBurhan/Words.lean:3");
  assert.equal(v.origin["أدخل"], "AlBurhan/Words.lean:8");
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

test("AlBurhan's arrows: \\from gives ⟵ and \\mf gives ↤", () => {
  assert.equal(expand("from")?.text, "⟵");
  assert.equal(expand("mf")?.text, "↤");
  assert.equal(expand("to")?.text, "→"); // Lean's own table is untouched
});
