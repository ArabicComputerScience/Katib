// Right-to-left Markdown for AlBurhan documents, laid out as Katib shows code.
//
//   npx tsx scripts/rtl-doc.ts GUIDE_AR.source.md GUIDE_AR.md
//
// A document written in Arabic sits in <div dir="rtl">, so a Markdown viewer
// (GitHub, VS Code) lays out its code right to left: `3 - 5` shows as
// `5 - 3`, and `احسب 10 - 4` as `احسب 4 - 10`. Markdown cannot mark part of a
// code block left to right, so this script turns each ```lean block, and each
// inline `code` with an operation in it, into HTML with the same isolates
// Katib uses (src/editor/bidi.ts): the statement right to left, each
// operation left to right, `:=` and `<=` kept in shape, comments at the end.
// The text inside is unchanged, so copying code from the page still works.

import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { EditorState } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import { alburhan } from "../src/editor/language";
import { computeIsolates } from "../src/editor/bidi";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** `code` as HTML, with a <span dir="…"> for each of Katib's isolates. */
function laidOut(code: string): { html: string; isolated: boolean } {
  const state = EditorState.create({ doc: code, extensions: alburhan() });
  ensureSyntaxTree(state, code.length, 5000);
  const opens = new Map<number, { to: number; dir: string }[]>();
  let isolated = false;
  computeIsolates(state, 0, code.length).between(0, code.length, (from, to, deco) => {
    const dir = String(deco.spec.attributes?.dir ?? "auto");
    (opens.get(from) ?? opens.set(from, []).get(from)!).push({ to, dir });
    isolated = true;
  });
  let html = "";
  const stack: number[] = [];
  for (let p = 0; p <= code.length; p++) {
    while (stack.length && stack[stack.length - 1] === p) { html += "</span>"; stack.pop(); }
    for (const o of (opens.get(p) ?? []).sort((a, b) => b.to - a.to)) {
      html += `<span dir="${o.dir}">`;
      stack.push(o.to);
    }
    if (p < code.length) html += esc(code[p]);
  }
  return { html, isolated };
}

function convert(src: string, sourceName: string): string {
  const out: string[] = [
    `<!-- Generated from ${sourceName} by Katib's scripts/rtl-doc.ts: edit that file, then run it again. -->`,
  ];
  const lines = src.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^```lean\s*$/.test(line)) {
      const body: string[] = [];
      while (++i < lines.length && !/^```\s*$/.test(lines[i])) body.push(lines[i]);
      out.push(`<pre dir="rtl"><code>${laidOut(body.join("\n")).html}</code></pre>`);
      continue;
    }
    if (/^```/.test(line)) { // any other block: as it is
      out.push(line);
      while (++i < lines.length && !/^```\s*$/.test(lines[i])) out.push(lines[i]);
      if (i < lines.length) out.push(lines[i]);
      continue;
    }
    // Inline code with an operation in it. Code with an escaped `\|` (in a
    // table) is left alone: the table needs the escape.
    out.push(line.replace(/`([^`\n]+)`/g, (m, code: string) => {
      if (code.includes("\\|")) return m;
      const { html, isolated } = laidOut(code);
      return isolated ? `<code>${html}</code>` : m;
    }));
  }
  return out.join("\n");
}

const [input, output] = process.argv.slice(2);
if (!input || !output) {
  console.error("usage: tsx scripts/rtl-doc.ts SOURCE.md OUTPUT.md");
  process.exit(1);
}
writeFileSync(output, convert(readFileSync(input, "utf8"), basename(input)));
console.log(`${output}: written from ${input}`);
