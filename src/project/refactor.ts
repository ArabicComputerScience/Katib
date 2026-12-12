// Changes that touch several files at once, kept consistent:
//   * renaming or moving a file or folder rewrites the `import` lines that
//     name the modules it holds;
//   * renaming a name (a definition, a theorem) changes every use of it,
//     with Lean's own rename when the server offers it, otherwise by a
//     whole-word search through the project (always shown before applying).
// Everything here is plain text work, without the editor, so it can be tested.

import { parseImports, moduleKey, moduleOfFile } from "./imports";
import { speaksAlBurhan, withoutGuillemets } from "./sources";

/** One replacement in a file's text (offsets in UTF-16 code units, like the editor). */
export interface Edit { from: number; to: number; insert: string }

/** Edits for several files, keyed by path inside the project. */
export type FileEdits = Map<string, Edit[]>;

/** Apply non-overlapping edits to a text. */
export function applyEdits(text: string, edits: Edit[]): string {
  const sorted = [...edits].sort((a, b) => b.from - a.from);
  for (const e of sorted) text = text.slice(0, e.from) + e.insert + text.slice(e.to);
  return text;
}

/** How each changed line reads before and after, for the preview. */
export function previewLines(text: string, edits: Edit[]): { line: number; before: string; after: string }[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") starts.push(i + 1);
  const lineOf = (pos: number) => {
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= pos) lo = mid; else hi = mid - 1; }
    return lo;
  };
  const byLine = new Map<number, Edit[]>();
  for (const e of edits) {
    const l = lineOf(e.from);
    if (!byLine.has(l)) byLine.set(l, []);
    byLine.get(l)!.push(e);
  }
  return [...byLine.entries()].sort((a, b) => a[0] - b[0]).map(([l, es]) => {
    const from = starts[l], to = l + 1 < starts.length ? starts[l + 1] - 1 : text.length;
    const lineEnd = Math.max(to, ...es.map((e) => e.to));
    const before = text.slice(from, lineEnd);
    const after = applyEdits(before, es.map((e) => ({ ...e, from: e.from - from, to: e.to - from })));
    return { line: l + 1, before, after };
  });
}

/** A module name part as Lean needs it written: plain if it is a plain
 *  identifier, otherwise in «» (Arabic names always are, Lean's identifiers
 *  only take Latin and Greek letters). */
export function leanPart(p: string): string {
  return /^[A-Za-z_][A-Za-z0-9_'!?]*$/.test(p) ? p : `«${p}»`;
}

/** `البرهان/صيغة.lean` (inside source folder "") -> `«البرهان».«صيغة»`. */
export function moduleToWrite(rel: string, srcDirs: string[] = [""]): string | null {
  const m = moduleOfFile(rel, srcDirs);
  return m === null ? null : m.split(".").map(leanPart).join(".");
}

/** The files that move when `from` (a file or a folder) becomes `to`. */
export function movedFiles(from: string, to: string, files: string[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const f of files) {
    if (f === from) out.set(f, to);
    else if (f.startsWith(from + "/")) out.set(f, to + f.slice(from.length));
  }
  return out;
}

/** Old module key -> new module name, for the Lean files that move. */
export function moduleRenames(moved: Map<string, string>, srcDirs: string[] = [""]): Map<string, string> {
  const out = new Map<string, string>();
  for (const [a, b] of moved) {
    const oldM = moduleOfFile(a, srcDirs), newM = moduleToWrite(b, srcDirs);
    if (oldM && newM && moduleKey(oldM) !== moduleKey(newM)) out.set(moduleKey(oldM), newM);
  }
  return out;
}

/** Edits to the `import` lines of every file that imports a renamed module. */
export function importEdits(contents: Map<string, string>, renames: Map<string, string>): FileEdits {
  const out: FileEdits = new Map();
  if (!renames.size) return out;
  for (const [file, text] of contents) {
    const edits: Edit[] = [];
    for (const r of parseImports(text)) {
      const to = renames.get(moduleKey(r.module));
      if (to) edits.push({ from: r.from, to: r.to, insert: to });
    }
    if (edits.length) out.set(file, edits);
  }
  return out;
}

const NAME_CHAR = /[\p{L}\p{N}_'!?]/u;

/** The name under the cursor in a line: «quoted» or plain, with dots. */
export function nameAt(line: string, col: number): { from: number; to: number; name: string } | null {
  for (const m of line.matchAll(/«[^»\n]*»|[\p{L}\p{N}_'!?]+(?:\.[\p{L}\p{N}_'!?]+)*/gu)) {
    const from = m.index!, to = from + m[0].length;
    if (from <= col && col <= to) {
      if (/^[\p{N}]/u.test(m[0])) return null; // a number
      return { from, to, name: m[0] };
    }
  }
  return null;
}

/** The new name as it should be written: «» added when Lean needs them. */
export function asLeanName(name: string): string {
  const n = name.trim();
  if (/^«[^»]*»$/.test(n)) return n;
  return n.split(".").map(leanPart).join(".");
}

/** Text without the «» of a single-part name. */
const bare = (name: string) => name.replace(/^«(.*)»$/, "$1");

/** Whole-word uses of `name` (written plain or in «») in every file, outside comments and strings. */
export function wordEdits(contents: Map<string, string>, name: string, newName: string): FileEdits {
  const out: FileEdits = new Map();
  const b = bare(name);
  if (!b) return out;
  for (const [file, text] of contents) {
    const code = blankCommentsAndStrings(text);
    const edits: Edit[] = [];
    let i = code.indexOf(b);
    while (i >= 0) {
      let from = i, to = i + b.length;
      const quoted = text[from - 1] === "«" && text[to] === "»";
      if (quoted) { from--; to++; }
      const before = text[from - 1] ?? " ", after = text[to] ?? " ";
      const okBefore = quoted || !(NAME_CHAR.test(before) || before === "«");
      // A use of `f` may be followed by `.field`; a part of `A.f` may be preceded by a dot.
      const okAfter = quoted || !(NAME_CHAR.test(after) || after === "»");
      if (okBefore && okAfter) edits.push({ from, to, insert: newName });
      i = code.indexOf(b, i + b.length);
    }
    if (edits.length) out.set(file, edits);
  }
  return out;
}

/** Same text with comments and string contents replaced by spaces (same length). */
export function blankCommentsAndStrings(text: string): string {
  let out = "", i = 0, depth = 0, inString = false;
  while (i < text.length) {
    const c = text[i];
    if (depth > 0) {
      if (text.startsWith("/-", i)) { depth++; out += "  "; i += 2; }
      else if (text.startsWith("-/", i)) { depth--; out += "  "; i += 2; }
      else { out += c === "\n" ? "\n" : " "; i++; }
    } else if (inString) {
      if (c === "\\" && i + 1 < text.length) { out += "  "; i += 2; continue; }
      if (c === '"') { inString = false; out += c; } else out += c === "\n" ? "\n" : " ";
      i++;
    } else if (c === '"') { inString = true; out += c; i++; }
    else if (text.startsWith("--", i)) { while (i < text.length && text[i] !== "\n") { out += " "; i++; } }
    else if (text.startsWith("/-", i)) { depth = 1; out += "  "; i += 2; }
    else { out += c; i++; }
  }
  return out;
}

/** LSP positions (line, UTF-16 character) to offsets in `text`. */
export function lspEdits(text: string, edits: { range: { start: { line: number; character: number }; end: { line: number; character: number } }; newText: string }[]): Edit[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") starts.push(i + 1);
  const off = (p: { line: number; character: number }) => {
    if (p.line >= starts.length) return text.length;
    const end = p.line + 1 < starts.length ? starts[p.line + 1] - 1 : text.length;
    return Math.min(starts[p.line] + p.character, end);
  };
  return edits.map((e) => ({ from: off(e.range.start), to: off(e.range.end), insert: e.newText }));
}

/** The files and their new texts, in a stable order. */
export function countEdits(edits: FileEdits): { files: number; places: number } {
  let places = 0;
  for (const e of edits.values()) places += e.length;
  return { files: edits.size, places };
}

/** A path typed by the user, checked: inside the project, no `..`, "/" separators. */
export function cleanPath(input: string): string | null {
  const p = input.trim().replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\.\//, "").replace(/\/$/, "");
  if (!p || p.startsWith("/") || /^[A-Za-z]:/.test(p)) return null;
  if (p.split("/").some((s) => s === "" || s === "." || s === ".." || /[<>:"|?*\u0000-\u001f]/.test(s) || /[. ]$/.test(s))) return null;
  return p;
}

/** AlBurhan reads Arabic names as they are, so in an AlBurhan file (a `.brhn` file,
 *  or one that imports AlBurhan) a renamed name is written without «»: `مربع`,
 *  not `«مربع»`. A place written in «» stays so (`def «طول»` in a library
 *  file, where Lean's own `def` reads the name). Other files keep the «»
 *  that Lean needs. */
export function alburhanSpelling(edits: FileEdits, texts: Map<string, string>): FileEdits {
  const out: FileEdits = new Map();
  for (const [file, es] of edits) {
    const text = texts.get(file) ?? "";
    if (!speaksAlBurhan(file, text)) { out.set(file, es); continue; }
    out.set(file, es.map((e) => (text[e.from] === "«" ? e : { ...e, insert: withoutGuillemets(e.insert) })));
  }
  return out;
}
