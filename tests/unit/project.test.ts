// Projects with several files: imports between files, the import graph,
// the language's words learned from the project, and paths (spaces,
// Windows drives) turned into Lean's file:// URIs and back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseImports, moduleOfPath, buildGraph, dependentsOf, dependenciesOf, layers,
  resolveModule, sourceDirs } from "../../src/project/imports";
import { learnVocabulary, wordsInFile } from "../../src/project/vocabulary";
import { pathToUri, uriToPath, uriKey, relFromUri, joinPath } from "../../src/host/types";

const ex = (f: string) => readFileSync(new URL("../../examples/alburhan-arabic/" + f, import.meta.url), "utf8");
const arabicProject = () => new Map(["البرهان.lean", "البرهان/صيغة.lean", "البرهان/حساب.lean", "البرهان/تمارين.lean"]
  .map((f) => [f, ex(f)] as [string, string]));

test("imports are read from the header only", () => {
  const text = "/- notes -/\n-- import Not.This\nprelude\nimport Hello.Basic\nimport «البرهان».«صيغة»\nimport all Foo.Bar\n\ntheorem t : True := trivial\nimport Late.One\n";
  assert.deepEqual(parseImports(text).map((r) => r.module), ["Hello.Basic", "البرهان.صيغة", "Foo.Bar"]);
  const r = parseImports(text)[0];
  assert.equal(text.slice(r.from, r.to), "Hello.Basic");
  assert.equal(r.line, 3); // 0-based
  assert.deepEqual(parseImports("import A\ntheorem x : True := trivial").map((r) => r.module), ["A"]);
  assert.deepEqual(parseImports("public import A.B\nmodule\n").map((r) => r.module), ["A.B"]);
});

test("file paths and module names match", () => {
  assert.equal(moduleOfPath("Hello/Basic.lean"), "Hello.Basic");
  assert.equal(moduleOfPath("البرهان/صيغة.lean"), "البرهان.صيغة");
  assert.equal(moduleOfPath("lakefile.toml"), null);
  const files = ["Hello.lean", "Hello/Basic.lean", "src/Lib/A.lean"];
  assert.equal(resolveModule("Hello.Basic", files), "Hello/Basic.lean");
  assert.equal(resolveModule("Lib.A", files, sourceDirs('[[lean_lib]]\nname = "Lib"\nsrcDir = "src"\n')), "src/Lib/A.lean");
  assert.equal(resolveModule("Mathlib.Tactic", files), null);
});

test("the Arabic example project: imports, dependents, layers", () => {
  const g = buildGraph(arabicProject(), sourceDirs(ex("lakefile.toml")));
  assert.deepEqual(g.imports.get("البرهان/حساب.lean"), [{ module: "البرهان.صيغة", file: "البرهان/صيغة.lean" }]);
  assert.deepEqual(g.importedBy.get("البرهان/صيغة.lean")!.sort(), ["البرهان.lean", "البرهان/حساب.lean"].sort());
  // Saving صيغة must recheck everything that uses it, directly or not.
  assert.deepEqual(dependentsOf(g, "البرهان/صيغة.lean").sort(), ["البرهان.lean", "البرهان/تمارين.lean", "البرهان/حساب.lean"].sort());
  assert.deepEqual(dependenciesOf(g, "البرهان/تمارين.lean").sort(), ["البرهان/حساب.lean", "البرهان/صيغة.lean"].sort());
  assert.deepEqual(layers(g), [["البرهان/صيغة.lean"], ["البرهان/حساب.lean"], ["البرهان/تمارين.lean"], ["البرهان.lean"]]);
});

test("an import cycle does not hang", () => {
  const g = buildGraph(new Map([["A.lean", "import B"], ["B.lean", "import A"]]));
  assert.equal(layers(g).flat().length, 2);
  assert.deepEqual(dependentsOf(g, "A.lean"), ["B.lean"]);
});

test("the language's words are learned from macro and syntax lines", () => {
  const v = learnVocabulary(arabicProject());
  for (const k of ["عرف", "دالة", "قيم", "مبرهنة", "البرهان", "اذا", "فان", "والا", "خطأ"]) assert.ok(v.keywords.includes(k), k);
  for (const t of ["بالانعكاس", "بالتبسيط", "بالحساب", "افتح", "قدم"]) {
    assert.ok(v.tactics.includes(t), t);
    assert.ok(!v.keywords.includes(t), t);
  }
  assert.equal(v.origin["عرف"], "البرهان/صيغة.lean:10");
  // Words in comments, in macro_rules quotations and in use sites are not declarations.
  assert.ok(!v.keywords.includes("كاتب"));
  assert.ok(!v.keywords.includes("أكبر"));
});

test("declarations in several forms", () => {
  const w = wordsInFile([
    'notation:50 a " يساوي " b => a = b',
    'infixl:65 " زائد " => HAdd.hAdd',
    '@[term_parser] syntax "لكل " ident ", " term : term',
    'scoped macro "نفترض" : tactic => `(tactic| intro)',
    'syntax (name := منطق) "بالمنطق" : tactic',
    'declare_syntax_cat عبارة',
    'macro "عرّف "',
    '  n:ident : command => `(def $n := 0)',
    '-- macro "تعليق" : command => `(#check 1)',
    'macro "قيمة " x:term : term => `($x + " ليست كلمة ")',
    'elab "اعرض " t:term : command => pure ()',
  ].join("\n"));
  assert.deepEqual([...w.keywords.keys()].sort(), ["اعرض", "زائد", "عرّف", "قيمة", "لكل", "يساوي"].sort());
  assert.deepEqual([...w.tactics.keys()].sort(), ["بالمنطق", "نفترض"].sort());
});

test("hamza variants stay different words", () => {
  const w = wordsInFile('macro "أكبر" : term => `(1)\nmacro "اكبر" : term => `(2)');
  assert.deepEqual([...w.keywords.keys()].sort(), ["أكبر", "اكبر"].sort());
});

test("paths with spaces and Windows drives become Lean URIs and back", () => {
  const win = "C:\\Users\\hp UCGS.ma\\Desktop\\Lean arabic";
  const uri = pathToUri(joinPath(win, "البرهان/صيغة.lean"));
  assert.ok(uri.startsWith("file:///C:/Users/hp%20UCGS.ma/Desktop/Lean%20arabic/"), uri);
  assert.equal(uriToPath(uri), "C:/Users/hp UCGS.ma/Desktop/Lean arabic/البرهان/صيغة.lean");
  assert.equal(relFromUri(win, uri), "البرهان/صيغة.lean");
  // Lean may send back c%3A and a lower-case drive.
  const fromLean = uri.replace("file:///C:", "file:///c%3A");
  assert.equal(uriKey(fromLean), uriKey(uri));
  assert.equal(relFromUri(win, fromLean), "البرهان/صيغة.lean");
  assert.equal(relFromUri(win, pathToUri("C:\\Users\\other\\x.lean")), null);
  const unix = "/projects/lean arabic";
  assert.equal(relFromUri(unix, pathToUri(unix + "/A/B.lean")), "A/B.lean");
  assert.equal(relFromUri(unix, pathToUri("/projects/lean arabic2/A.lean")), null);
});
