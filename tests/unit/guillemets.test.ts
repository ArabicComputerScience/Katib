// AlBurhan writes Arabic names as they are (`مربع`), never `«مربع»`: Katib takes
// Lean's «» off what it shows for AlBurhan files, and writes renamed names
// without them there.
import { test } from "node:test";
import assert from "node:assert/strict";
import { forAlBurhanDeep, forAlBurhanText, speaksAlBurhan, withoutGuillemets, withoutGuillemetsDeep } from "../../src/project/sources";
import { alburhanSpelling, type FileEdits } from "../../src/project/refactor";
import { HostTransport } from "../../src/lsp/lean";

test("names lose their «», anything else keeps them", () => {
  assert.equal(withoutGuillemets("مربع : عدد → عدد"), "مربع : عدد → عدد");
  assert.equal(withoutGuillemets("«مربع» (س : عدد) : عدد"), "مربع (س : عدد) : عدد");
  assert.equal(withoutGuillemets("«نقطة».«س» : عدد"), "نقطة.س : عدد");
  assert.equal(withoutGuillemets("«من_إلى» 1 5"), "من_إلى 1 5");
  assert.equal(withoutGuillemets("unknown identifier '«مضروب»'"), "unknown identifier 'مضروب'");
  assert.equal(withoutGuillemets("«my name» and «»"), "«my name» and «»");
  assert.equal(withoutGuillemets("«a+b»"), "«a+b»");
});

test("which files speak AlBurhan", () => {
  assert.ok(speaksAlBurhan("Examples.brhn"));
  assert.ok(speaksAlBurhan("Test.lean", "-- notes\nimport AlBurhan\n\nعرف س := 1\n"));
  assert.ok(speaksAlBurhan("Test.lean", "import Lean AlBurhan\n"));
  assert.ok(!speaksAlBurhan("AlBurhan/Prelude.lean", "import AlBurhan.Syntax\n"));
  assert.ok(!speaksAlBurhan("Hello.lean", "import Hello.Basic\n"));
  assert.ok(!speaksAlBurhan("Hello.lean", null));
});

test("deep: every shown string, never what goes back to the server", () => {
  const item = { label: "«طول»", detail: "List α → Nat", textEdit: { range: { start: { line: 1, character: 2 } }, newText: "«طول»" },
    data: { name: "«طول»" }, documentation: { kind: "markdown", value: "```lean\n«طول» : List α → Nat\n```" } };
  const out = withoutGuillemetsDeep(item);
  assert.equal(out.label, "طول");
  assert.equal(out.textEdit.newText, "طول");
  assert.equal(out.documentation.value, "```lean\nطول : List α → Nat\n```");
  assert.deepEqual(out.data, { name: "«طول»" });
  assert.equal(item.label, "«طول»", "the original is not changed");
});

test("a rename writes Arabic names plainly in AlBurhan files only", () => {
  const texts = new Map([
    ["Examples.brhn", "import AlBurhan\nعرف مربع (س : عدد) : عدد := س * س\nقيم مربع 3\n"],
    ["Lib.lean", "def «مربع» := 1\n#eval «مربع»\n"],
    ["Mixed.lean", "import AlBurhan\ndef «مربع» := 1\nقيم مربع\n"],
  ]);
  const at = (file: string, word: string, nth = 0) => {
    let i = -1;
    for (let k = 0; k <= nth; k++) i = texts.get(file)!.indexOf(word, i + 1);
    return { from: i, to: i + word.length, insert: "«ضعف»" };
  };
  const edits: FileEdits = new Map([
    ["Examples.brhn", [at("Examples.brhn", "مربع"), at("Examples.brhn", "مربع", 1)]],
    ["Lib.lean", [at("Lib.lean", "«مربع»"), at("Lib.lean", "«مربع»", 1)]],
    ["Mixed.lean", [at("Mixed.lean", "«مربع»"), at("Mixed.lean", "مربع", 1)]],
  ]);
  const out = alburhanSpelling(edits, texts);
  assert.deepEqual(out.get("Examples.brhn")!.map((e) => e.insert), ["ضعف", "ضعف"]);
  assert.deepEqual(out.get("Lib.lean")!.map((e) => e.insert), ["«ضعف»", "«ضعف»"]);
  // `def «مربع»` keeps its «» (Lean's own def reads the name), `قيم مربع` does not need them.
  assert.deepEqual(out.get("Mixed.lean")!.map((e) => e.insert), ["«ضعف»", "ضعف"]);
});

test("the transport cleans Lean's answers about AlBurhan files only", async () => {
  const sent: string[] = [];
  const host = { sendLsp: async (m: string) => { sent.push(m); } } as any;
  const t = new HostTransport(host);
  t.isAlBurhan = (uri) => uri.endsWith(".brhn");
  const got: any[] = [];
  t.subscribe((m) => got.push(JSON.parse(m)));
  const req = (id: number, method: string, uri: string) =>
    t.send(JSON.stringify({ jsonrpc: "2.0", id, method, params: { textDocument: { uri }, position: { line: 0, character: 0 } } }));
  req(1, "$/lean/plainGoal", "file:///p/Examples.brhn");
  req(2, "$/lean/plainGoal", "file:///p/Lib.lean");
  req(3, "textDocument/hover", "file:///p/Examples.brhn");
  t.deliver(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { rendered: "س : عدد\n⊢ «مربع» س = س * س", goals: ["⊢ «مربع» س = س * س"] } }));
  t.deliver(JSON.stringify({ jsonrpc: "2.0", id: 2, result: { rendered: "⊢ «مربع» = 1", goals: ["⊢ «مربع» = 1"] } }));
  t.deliver(JSON.stringify({ jsonrpc: "2.0", id: 3, result: { contents: { kind: "markdown", value: "«مربع» (س : عدد) : عدد" } } }));
  t.deliver(JSON.stringify({ jsonrpc: "2.0", method: "textDocument/publishDiagnostics",
    params: { uri: "file:///p/Examples.brhn", diagnostics: [{ message: "unknown identifier '«مضروب»'", range: {} }] } }));
  t.deliver(JSON.stringify({ jsonrpc: "2.0", method: "textDocument/publishDiagnostics",
    params: { uri: "file:///p/Lib.lean", diagnostics: [{ message: "unknown identifier '«مضروب»'", range: {} }] } }));
  assert.equal(sent.length, 3);
  assert.deepEqual(got[0].result.goals, ["⊢ مربع س = س * س"]);
  assert.deepEqual(got[1].result.goals, ["⊢ «مربع» = 1"]);
  assert.equal(got[2].result.contents.value, "مربع (س : عدد) : عدد");
  assert.equal(got[3].params.diagnostics[0].message, "unknown identifier 'مضروب'");
  assert.equal(got[4].params.diagnostics[0].message, "unknown identifier '«مضروب»'");
  // Lean's common messages are in Arabic for AlBurhan files, and stay as they are for Lean files.
  const diag = (uri: string, message: string) => t.deliver(JSON.stringify({ jsonrpc: "2.0",
    method: "textDocument/publishDiagnostics", params: { uri, diagnostics: [{ message, range: {} }] } }));
  diag("file:///p/Examples.brhn", "Unknown identifier `«مضروب»`");
  diag("file:///p/Examples.brhn", "Type mismatch\n  \"نص\"\nhas type\n  نص\nbut is expected to have type\n  عدد");
  diag("file:///p/Lib.lean", "Unknown identifier `x`");
  assert.equal(got[5].params.diagnostics[0].message, "اسم غير معروف: `مضروب`");
  assert.equal(got[6].params.diagnostics[0].message, "الأنواع لا تتطابق:\n  \"نص\"\nنوعه\n  نص\nوالنوع المتوقع\n  عدد");
  assert.equal(got[7].params.diagnostics[0].message, "Unknown identifier `x`");
});

test("Lean's → is shown as AlBurhan's ←, in the same order", () => {
  // `أ ← ب` is `أ → ب` in AlBurhan: the arrow goes to the result, on the left.
  assert.equal(forAlBurhanText("«مربع» : عدد → عدد"), "مربع : عدد ← عدد");
  assert.equal(forAlBurhanText("ف : عدد → منطقي → نص"), "ف : عدد ← منطقي ← نص");
  assert.equal(forAlBurhanText("س ≤ ص"), "س ≤ ص");
  // positions and edits that go back to Lean stay as they are
  assert.deepEqual(forAlBurhanDeep({ contents: { value: "ف : عدد → عدد" }, range: { start: 1 }, data: "أ → ب" }),
    { contents: { value: "ف : عدد ← عدد" }, range: { start: 1 }, data: "أ → ب" });
});
