// AlBurhan files without `import AlBurhan`: Katib adds the line for Lean and
// moves positions by one line each way.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyChange, needsHiddenHeader, shiftLines } from "../../src/lsp/header";
import { HostTransport } from "../../src/lsp/lean";
import { buildGraph } from "../../src/project/imports";

test("which texts need the hidden import", () => {
  assert.ok(needsHiddenHeader("عرف س := 1\n"));
  assert.ok(needsHiddenHeader(""));
  assert.ok(needsHiddenHeader("-- تعليق\n/- كتلة /- متداخلة -/ -/\nاحسب 1\n"));
  assert.ok(needsHiddenHeader("importance := 1"), "a word that starts with import is not an import");
  assert.ok(!needsHiddenHeader("import AlBurhan\nاحسب 1\n"));
  assert.ok(!needsHiddenHeader("/-! # عنوان -/\n\nimport AlBurhan\n"));
  assert.ok(!needsHiddenHeader("  import Lean\n"));
  assert.ok(!needsHiddenHeader("prelude\n"));
});

test("editing the text as Lean's didChange describes it", () => {
  const t = "عرف س := 1\nاحسب س\n";
  assert.equal(applyChange(t, { range: { start: { line: 1, character: 5 }, end: { line: 1, character: 6 } }, text: "س + 1" }), "عرف س := 1\nاحسب س + 1\n");
  assert.equal(applyChange(t, { range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } }, text: "import AlBurhan\n" }), "import AlBurhan\n" + t);
  assert.equal(applyChange(t, { text: "x" }), "x");
});

test("positions move for the right files only, never above the first line", () => {
  const inA = (u: string) => u === "file:///a.brhn";
  const loc = [{ uri: "file:///a.brhn", range: { start: { line: 3, character: 1 }, end: { line: 3, character: 4 } } },
    { uri: "file:///b.lean", range: { start: { line: 3, character: 1 }, end: { line: 3, character: 4 } } }];
  const up = shiftLines(loc, -1, inA, false);
  assert.equal(up[0].range.start.line, 2);
  assert.equal(up[1].range.start.line, 3);
  assert.equal(shiftLines({ line: 0, character: 0 }, -1, inA, true).line, 0);
  const edit = { changes: { "file:///a.brhn": [{ range: { start: { line: 5, character: 0 }, end: { line: 5, character: 2 } }, newText: "x" }],
    "file:///b.lean": [{ range: { start: { line: 5, character: 0 }, end: { line: 5, character: 2 } }, newText: "x" }] } };
  const e = shiftLines(edit, -1, inA, false) as typeof edit;
  assert.equal(e.changes["file:///a.brhn"][0].range.start.line, 4);
  assert.equal(e.changes["file:///b.lean"][0].range.start.line, 5);
});

test("the transport: Lean gets the import line, the editor never sees it", () => {
  const sent: any[] = [];
  const t = new HostTransport({ sendLsp: async (m: string) => { sent.push(JSON.parse(m)); } } as any);
  t.mayHideImport = (u) => u.endsWith(".brhn");
  t.isAlBurhan = (u) => u.endsWith(".brhn");
  const got: any[] = [];
  t.subscribe((m) => got.push(JSON.parse(m)));
  const uri = "file:///p/بلا.brhn";
  const send = (o: object) => t.send(JSON.stringify({ jsonrpc: "2.0", ...o }));

  send({ method: "textDocument/didOpen", params: { textDocument: { uri, languageId: "lean4", version: 1, text: "عرف س := 1\nاحسب س\n" } } });
  assert.equal(sent[0].params.textDocument.text, "import AlBurhan\nعرف س := 1\nاحسب س\n");
  // A .lean file and a .brhn file with its own import go as they are.
  send({ method: "textDocument/didOpen", params: { textDocument: { uri: "file:///p/A.lean", languageId: "lean4", version: 1, text: "def a := 1\n" } } });
  assert.equal(sent[1].params.textDocument.text, "def a := 1\n");

  send({ method: "textDocument/didChange", params: { textDocument: { uri, version: 2 },
    contentChanges: [{ range: { start: { line: 1, character: 6 }, end: { line: 1, character: 6 } }, text: " + 1" }] } });
  assert.equal(sent[2].params.contentChanges[0].range.start.line, 2);

  send({ id: 7, method: "$/lean/plainGoal", params: { textDocument: { uri }, position: { line: 1, character: 3 } } });
  assert.equal(sent[3].params.position.line, 2);
  t.deliver(JSON.stringify({ jsonrpc: "2.0", id: 7, result: { goals: [], rendered: "", range: { start: { line: 2, character: 0 }, end: { line: 2, character: 4 } } } }));
  assert.equal(got[0].result.range.start.line, 1);

  t.deliver(JSON.stringify({ jsonrpc: "2.0", method: "textDocument/publishDiagnostics", params: { uri, diagnostics: [
    { range: { start: { line: 2, character: 5 }, end: { line: 2, character: 6 } }, message: "x" },
    { range: { start: { line: 0, character: 0 }, end: { line: 0, character: 13 } }, message: "unknown module prefix 'AlBurhan'" }] } }));
  assert.deepEqual(got[1].params.diagnostics.map((d: any) => d.range.start.line), [1, 0]);
  t.deliver(JSON.stringify({ jsonrpc: "2.0", method: "$/lean/fileProgress", params: { textDocument: { uri, version: 2 },
    processing: [{ range: { start: { line: 1, character: 0 }, end: { line: 3, character: 0 } } }] } }));
  assert.equal(got[2].params.processing[0].range.end.line, 2);

  // Writing an import line: Lean reads the file anew, without the hidden line.
  send({ method: "textDocument/didChange", params: { textDocument: { uri, version: 3 },
    contentChanges: [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } }, text: "import AlBurhan\n" }] } });
  assert.equal(sent[4].method, "textDocument/didClose");
  assert.equal(sent[5].method, "textDocument/didOpen");
  assert.equal(sent[5].params.textDocument.text, "import AlBurhan\nعرف س := 1\nاحسب س + 1\n");
  assert.equal(sent[5].params.textDocument.version, 3);
  send({ id: 8, method: "textDocument/hover", params: { textDocument: { uri }, position: { line: 1, character: 3 } } });
  assert.equal(sent[6].params.position.line, 1, "no more shifting");
});

test("a .brhn file without imports is linked to the AlBurhan module", () => {
  const g = buildGraph(new Map([["AlBurhan.lean", "import AlBurhan.Syntax\n"], ["AlBurhan/Syntax.lean", ""], ["بلا.brhn", "احسب 1\n"]]));
  assert.deepEqual(g.imports.get("بلا.brhn"), [{ module: "AlBurhan", file: "AlBurhan.lean" }]);
  assert.ok(g.importedBy.get("AlBurhan.lean")!.includes("بلا.brhn"));
});
