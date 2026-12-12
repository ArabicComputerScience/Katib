// Right-to-left documents for AlBurhan, with code laid out as Katib shows it.
//
//   npx tsx scripts/rtl-doc.ts GUIDE_AR.source.md GUIDE_AR.md     Markdown
//   npx tsx scripts/rtl-doc.ts GUIDE_AR.source.md GUIDE_AR.html   a web page
//
// A document written in Arabic sits in <div dir="rtl">, so a Markdown viewer
// (GitHub, VS Code) lays out its code right to left: `3 - 5` shows as
// `5 - 3`, and `احسب 10 - 4` as `احسب 4 - 10`. Markdown cannot mark part of a
// code block left to right, so this script turns each ```lean block, and each
// inline `code` with an operation in it, into HTML with the same isolates
// Katib uses (src/editor/bidi.ts): the statement right to left, each
// operation left to right, `:=` and `<=` kept in shape, comments at the end.
// The text inside is unchanged, so copying code from the page still works.
//
// With an .html output the whole document becomes one page that needs
// nothing else: Katib's code colours (day and night), a table of contents
// whose links work, and every inline code laid out the same way.

import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { EditorState } from "@codemirror/state";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { Marked } from "marked";
import { alburhan } from "../src/editor/language";
import { computeIsolates } from "../src/editor/bidi";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// Token colour classes for the web page (Katib's highlight style).
const CLASS: Record<string, string> = {
  Keyword: "kw", ArabicKeyword: "kw", HashCommand: "kw",
  Tactic: "tac", ArabicTactic: "tac",
  QuotedIdent: "qid", Number: "num", String: "str", Char: "str",
  LineComment: "com", BlockComment: "com", DocComment: "doc",
  Operator: "op", MathSymbol: "op2",
  "(": "br", ")": "br", "[": "br", "]": "br", "{": "br", "}": "br",
  "⟨": "br", "⟩": "br", "⦃": "br", "⦄": "br",
};

/** `code` as HTML, with a <span dir="…"> for each of Katib's isolates and,
 *  if `colour`, a <span class="…"> for each token. Isolates always start and
 *  end on token boundaries, so the two kinds of span nest. */
function laidOut(code: string, colour = false): { html: string; isolated: boolean } {
  const state = EditorState.create({ doc: code, extensions: alburhan() });
  ensureSyntaxTree(state, code.length, 5000);
  const opens = new Map<number, { to: number; tag: string }[]>();
  const open = (from: number, to: number, tag: string) =>
    (opens.get(from) ?? opens.set(from, []).get(from)!).push({ to, tag });
  let isolated = false;
  computeIsolates(state, 0, code.length).between(0, code.length, (from, to, deco) => {
    open(from, to, `dir="${String(deco.spec.attributes?.dir ?? "auto")}"`);
    isolated = true;
  });
  if (colour) {
    syntaxTree(state).iterate({
      enter(n) {
        if (n.node.firstChild || n.name === "File") return;
        const c = CLASS[n.name];
        if (c) open(n.from, n.to, `class="${c}"`);
      },
    });
  }
  let html = "";
  const stack: number[] = [];
  for (let p = 0; p <= code.length; p++) {
    while (stack.length && stack[stack.length - 1] === p) { html += "</span>"; stack.pop(); }
    // Longer first; for the same length the isolate outside the colour.
    for (const o of (opens.get(p) ?? []).sort((a, b) => b.to - a.to || (a.tag < b.tag ? 1 : -1))) {
      html += `<span ${o.tag}>`;
      stack.push(o.to);
    }
    if (p < code.length) html += esc(code[p]);
  }
  return { html, isolated };
}

/** The Markdown with its AlBurhan code turned into laid-out HTML. */
function convert(src: string, colour: boolean): string {
  const out: string[] = [];
  const lines = src.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^```lean\s*$/.test(line)) {
      const body: string[] = [];
      while (++i < lines.length && !/^```\s*$/.test(lines[i])) body.push(lines[i]);
      out.push(`<pre dir="rtl"><code>${laidOut(body.join("\n"), colour).html}</code></pre>`);
      continue;
    }
    if (/^```/.test(line)) { // any other block: as it is
      out.push(line);
      while (++i < lines.length && !/^```\s*$/.test(lines[i])) out.push(lines[i]);
      if (i < lines.length) out.push(lines[i]);
      continue;
    }
    // Inline code: laid out when it has an isolate (in the web page, always,
    // for the colours). Code with an escaped `\|` (in a table) is left
    // alone: the table needs the escape.
    out.push(line.replace(/`([^`\n]+)`/g, (m, code: string) => {
      if (code.includes("\\|")) return m;
      const { html, isolated } = laidOut(code, colour);
      return isolated || colour ? `<code>${html}</code>` : m;
    }));
  }
  return out.join("\n");
}

/** GitHub's heading anchors, so the table of contents links work. */
function slug(text: string): string {
  return text.replace(/<[^>]+>/g, "").replace(/`/g, "").trim().toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, "").replace(/ /g, "-");
}

// Katib's Arabic font (Noto Naskh Arabic, SIL Open Font License), inside the
// page so the letters join on any computer.
const FONTS = join(dirname(fileURLToPath(import.meta.url)), "../src/assets/fonts");
const font = (file: string, weight: number) =>
  `@font-face { font-family: "AlBurhan Naskh"; font-weight: ${weight}; src: url(data:font/ttf;base64,${readFileSync(join(FONTS, file)).toString("base64")}) format("truetype"); }`;

const STYLE = `
:root {
  --bg: #fbfcfc; --fg: #1d2733; --muted: #5b6873; --line: #dde3e6; --code-bg: #f1f4f5;
  --accent: #026573; --link: #025f6b;
  --syn-keyword: #7a1fa2; --syn-control: #a3460c; --syn-special: #0b5e8a; --syn-number: #0a7d55;
  --syn-string: #b3261e; --syn-comment: #5b6873; --syn-doc: #2f6f3e; --syn-operator: #5d4ab1;
  --syn-operator-2: #026573; --syn-bracket: #55606b;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #11171b; --fg: #dfe7eb; --muted: #8d9da7; --line: #2a353b; --code-bg: #182126;
    --accent: #5cc6d3; --link: #7fd3de;
    --syn-keyword: #d29bf0; --syn-control: #f0a46e; --syn-special: #7cc4ef; --syn-number: #6fd6a4;
    --syn-string: #ff9b8f; --syn-comment: #8d9da7; --syn-doc: #8fcf9a; --syn-operator: #b3a6ff;
    --syn-operator-2: #5cc6d3; --syn-bracket: #a9b5bd;
  }
}
* { box-sizing: border-box; }
html { background: var(--bg); color: var(--fg); }
body {
  margin: 0 auto; max-width: 880px; padding: 2rem 1.5rem 4rem;
  font: 18px/1.9 "AlBurhan Naskh", "Noto Naskh Arabic", "Segoe UI", Tahoma, sans-serif;
}
h1 { color: var(--accent); font-size: 2rem; line-height: 1.4; border-bottom: 3px solid var(--accent); padding-bottom: .4rem; }
h2 { color: var(--accent); margin-top: 2.6rem; border-bottom: 1px solid var(--line); padding-bottom: .2rem; }
h3 { margin-top: 1.8rem; }
a { color: var(--link); }
code, pre {
  font-family: "DejaVu Sans Mono", "AlBurhan Mono", Consolas, "AlBurhan Naskh", monospace;
  font-size: .9em;
}
:not(pre) > code { background: var(--code-bg); border-radius: 4px; padding: .05em .35em; }
pre { background: var(--code-bg); border: 1px solid var(--line); border-radius: 8px; padding: .8rem 1rem; overflow-x: auto; line-height: 1.7; }
table { border-collapse: collapse; margin: 1rem 0; }
th, td { border: 1px solid var(--line); padding: .3rem .7rem; vertical-align: top; }
th { background: var(--code-bg); }
.kw { color: var(--syn-keyword); font-weight: bold; }
.tac { color: var(--syn-control); }
.qid { color: var(--syn-special); }
.num { color: var(--syn-number); }
.str { color: var(--syn-string); }
.com { color: var(--syn-comment); font-style: italic; }
.doc { color: var(--syn-doc); font-style: italic; }
.op { color: var(--syn-operator); }
.op2 { color: var(--syn-operator-2); font-weight: bold; }
.br { color: var(--syn-bracket); }
@media print { pre { white-space: pre-wrap; } h2 { break-after: avoid; } pre, table { break-inside: avoid; } }
`;

function page(src: string): string {
  const marked = new Marked({ gfm: true });
  marked.use({
    renderer: {
      heading({ tokens, depth, text }) {
        return `<h${depth} id="${slug(text)}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
      },
    },
  });
  const body = marked.parse(convert(src, true)) as string;
  const title = (src.match(/^# (.+)$/m)?.[1] ?? "AlBurhan").replace(/`/g, "");
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
${font("NotoNaskhArabic-Regular.ttf", 400)}
${font("NotoNaskhArabic-Bold.ttf", 700)}
${STYLE}</style>
</head>
<body>
${body}
</body>
</html>
`;
}

const [input, output] = process.argv.slice(2);
if (!input || !output) {
  console.error("usage: tsx scripts/rtl-doc.ts SOURCE.md OUTPUT.md|OUTPUT.html");
  process.exit(1);
}
const src = readFileSync(input, "utf8");
const note = `<!-- Generated from ${basename(input)} by Katib's scripts/rtl-doc.ts: edit that file, then run it again. -->`;
writeFileSync(output, output.endsWith(".html")
  ? page(src).replace("<head>", `<head>\n${note}`)
  : `${note}\n${convert(src, false)}`);
console.log(`${output}: written from ${input}`);
