#!/usr/bin/env node
// A MOCK of Lean's language server, for testing the editor where Lean
// cannot be installed. It is NOT Lean: it fakes just enough of the
// protocol (diagnostics, $/lean/fileProgress, $/lean/plainGoal,
// $/lean/plainTermGoal, hover) to exercise the editor's plumbing.
//
//   * `sorry` -> warning "declaration uses 'sorry'"
//   * `BAD`   -> error "unknown identifier 'BAD'"
//   * inside a `by` block, the goal is built from the theorem's binders
//     and statement; after a closing tactic (simp, rfl, omega, exact) it
//     reports "no goals".

import { frame, createReader } from "./lsp-framing.mjs";

const docs = new Map(); // uri -> text
const send = (obj) => process.stdout.write(frame(JSON.stringify(obj)));
const notify = (method, params) => send({ jsonrpc: "2.0", method, params });

function offsetAt(text, pos) {
  const lines = text.split("\n");
  let off = 0;
  for (let i = 0; i < pos.line && i < lines.length; i++) off += lines[i].length + 1;
  return off + pos.character;
}

function applyChange(text, change) {
  if (!change.range) return change.text;
  const a = offsetAt(text, change.range.start), b = offsetAt(text, change.range.end);
  return text.slice(0, a) + change.text + text.slice(b);
}

function check(uri) {
  const text = docs.get(uri) ?? "";
  const lines = text.split("\n");
  const end = { line: lines.length, character: 0 };
  notify("$/lean/fileProgress", { textDocument: { uri }, processing: [{ range: { start: { line: 0, character: 0 }, end }, kind: 1 }] });
  setTimeout(() => {
    const diagnostics = [];
    lines.forEach((l, i) => {
      if (l.trimStart().startsWith("--")) return;
      for (const m of l.matchAll(/\bsorry\b/g))
        diagnostics.push({ range: { start: { line: i, character: m.index }, end: { line: i, character: m.index + 5 } }, severity: 2, source: "Lean 4 (mock)", message: "declaration uses 'sorry'" });
      for (const m of l.matchAll(/\bBAD\b/g))
        diagnostics.push({ range: { start: { line: i, character: m.index }, end: { line: i, character: m.index + 3 } }, severity: 1, source: "Lean 4 (mock)", message: "unknown identifier 'BAD'" });
    });
    notify("textDocument/publishDiagnostics", { uri, diagnostics });
    notify("$/lean/fileProgress", { textDocument: { uri }, processing: [] });
  }, 250);
}

/** Find the declaration whose `by` block contains `line`, and fake its goal. */
function goalAt(uri, pos) {
  const lines = (docs.get(uri) ?? "").split("\n");
  let decl = -1;
  for (let i = pos.line; i >= 0; i--) {
    if (/^\S/.test(lines[i]) && !lines[i].startsWith("--") && /:=\s*by\s*$/.test(lines[i])) { decl = i; break; }
    if (i < pos.line && /^\S/.test(lines[i]) && !lines[i].startsWith("·")) return null;
  }
  if (decl < 0 || pos.line === decl) return null;
  const head = lines[decl].replace(/:=\s*by\s*$/, "");
  const hyps = [];
  for (const m of head.matchAll(/\(([^():]+?)\s*:\s*([^()]+)\)/g)) hyps.push(`${m[1].trim()} : ${m[2].trim()}`);
  const stmt = head.replace(/\([^()]*\)/g, "").split(/\s:\s/).slice(1).join(" : ").trim();
  for (let i = decl + 1; i < pos.line; i++) {
    if (/^\s*(simp|rfl|omega|decide|trivial)\s*$/.test(lines[i])) return { rendered: "no goals", goals: [] };
  }
  const goal = [...hyps, `⊢ ${stmt}`].join("\n");
  return { rendered: "```lean\n" + goal + "\n```", goals: [goal] };
}

function wordAt(uri, pos) {
  const line = (docs.get(uri) ?? "").split("\n")[pos.line] ?? "";
  const re = /[\p{L}\p{N}_.'«»]+/gu;
  for (const m of line.matchAll(re)) if (m.index <= pos.character && pos.character <= m.index + m[0].length) return m[0];
  return null;
}

const known = {
  "Nat": "Nat : Type", "IO.println": "IO.println {α : Type u_1} [ToString α] (s : α) : IO Unit",
  "Nat.add": "Nat.add : ℕ → ℕ → ℕ", "simp": "simp (tactic)", "omega": "omega (tactic)",
};

function handle(msg) {
  const { id, method, params } = msg;
  switch (method) {
    case "initialize":
      return send({ jsonrpc: "2.0", id, result: {
        capabilities: { textDocumentSync: { openClose: true, change: 2 }, hoverProvider: true },
        serverInfo: { name: "Lean (mock)", version: "0.0.0" } } });
    case "initialized": return;
    case "shutdown": return send({ jsonrpc: "2.0", id, result: null });
    case "exit": return process.exit(0);
    case "textDocument/didOpen":
      docs.set(params.textDocument.uri, params.textDocument.text); return check(params.textDocument.uri);
    case "textDocument/didChange": {
      let t = docs.get(params.textDocument.uri) ?? "";
      for (const c of params.contentChanges) t = applyChange(t, c);
      docs.set(params.textDocument.uri, t); return check(params.textDocument.uri);
    }
    case "textDocument/didClose": docs.delete(params.textDocument.uri); return;
    case "$/lean/plainGoal":
      return send({ jsonrpc: "2.0", id, result: goalAt(params.textDocument.uri, params.position) });
    case "$/lean/plainTermGoal": {
      const w = wordAt(params.textDocument.uri, params.position);
      const result = w && /^[0-9٠-٩]+$/.test(w) ? { goal: "⊢ ℕ", range: { start: params.position, end: params.position } } : null;
      return send({ jsonrpc: "2.0", id, result });
    }
    case "textDocument/hover": {
      const w = wordAt(params.textDocument.uri, params.position);
      if (!w) return send({ jsonrpc: "2.0", id, result: null });
      const sig = known[w] ?? `${w} : (mock signature)`;
      return send({ jsonrpc: "2.0", id, result: { contents: { kind: "markdown", value: "```lean\n" + sig + "\n```\n\n(mock hover)" } } });
    }
    default:
      if (id !== undefined && method) send({ jsonrpc: "2.0", id, error: { code: -32601, message: "mock: not implemented" } });
  }
}

process.stdin.on("data", createReader((s) => handle(JSON.parse(s))));
process.stderr.write("mock Lean server started (this is not Lean)\n");
