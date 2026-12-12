// How the files of a Lean project relate to each other.
//
// Lean modules are named after their path: `Hello/Basic.lean` is the module
// `Hello.Basic`, and `import Hello.Basic` at the top of another file makes
// that file depend on it. AlBurhan files (`.brhn`) import modules the same way
// but cannot be imported themselves. This file reads the import lines at the top of
// each file and builds the graph both ways (what a file imports, and which
// files import it), so the editor can open an imported file, show the links
// between modules, and recheck the files that depend on a file you saved.

import { isSource, isAlBurhan } from "./sources";

export interface ImportRef {
  /** Module name as written, without «» quotes: `Hello.Basic`. */
  module: string;
  /** Offsets of the module name in the file. */
  from: number;
  to: number;
  /** 0-based line of the import. */
  line: number;
}

/** Split a module name into its parts, honouring «quoted» parts that may contain dots. */
export function moduleParts(name: string): string[] {
  const parts: string[] = [];
  let cur = "";
  for (let i = 0; i < name.length; i++) {
    const c = name[i];
    if (c === "«") {
      const end = name.indexOf("»", i + 1);
      if (end < 0) { cur += name.slice(i + 1); break; }
      cur += name.slice(i + 1, end);
      i = end;
    } else if (c === ".") {
      parts.push(cur);
      cur = "";
    } else cur += c;
  }
  parts.push(cur);
  return parts.filter((p) => p.length > 0);
}

/** `Hello/Basic.lean` (relative to a source folder) -> `Hello.Basic`. */
export function moduleOfPath(rel: string): string | null {
  if (!rel.endsWith(".lean")) return null;
  const parts = rel.slice(0, -5).split("/").filter(Boolean);
  if (!parts.length) return null;
  return parts.map((p) => (/^[\p{L}_][\p{L}\p{N}_'!?]*$/u.test(p) ? p : `«${p}»`)).join(".");
}

/** Key used to compare module names: parts joined by "/" (quotes dropped). */
export function moduleKey(name: string): string {
  return moduleParts(name).join("/");
}

const IDENT = /^(?:«[^»]*»|[^\s«»]+)+/u;

/**
 * Read the import lines at the top of a Lean file.
 *
 * Handles `prelude`, `module`, comments (`--` and nested `/- -/`), and the
 * newer forms `public import`,
 * `meta import` and `import all`. Reading stops at the first line that is
 * not part of the header, as Lean does.
 */
export function parseImports(text: string): ImportRef[] {
  const out: ImportRef[] = [];
  let i = 0, line = 0, depth = 0;
  const n = text.length;
  const skipSpaceAndComments = () => {
    while (i < n) {
      const c = text[i];
      if (depth > 0) {
        if (text.startsWith("/-", i)) { depth++; i += 2; }
        else if (text.startsWith("-/", i)) { depth--; i += 2; }
        else { if (c === "\n") line++; i++; }
      } else if (c === "\n") { line++; i++; }
      else if (c === " " || c === "\t" || c === "\r") i++;
      else if (text.startsWith("--", i)) { while (i < n && text[i] !== "\n") i++; }
      else if (text.startsWith("/-", i)) { depth = 1; i += 2; }
      else break;
    }
  };
  const word = (w: string) => text.startsWith(w, i) && !/[\p{L}\p{N}_.'«]/u.test(text[i + w.length] ?? " ");
  for (;;) {
    skipSpaceAndComments();
    if (i >= n) break;
    if (word("prelude")) { i += 7; continue; }
    if (word("module")) { i += 6; continue; }
    let j = i;
    for (const mod of ["public", "private", "meta"]) {
      if (text.startsWith(mod, j) && /\s/.test(text[j + mod.length] ?? "")) {
        j += mod.length;
        while (j < n && /[ \t]/.test(text[j])) j++;
      }
    }
    if (!(text.startsWith("import", j) && /\s/.test(text[j + 6] ?? ""))) break;
    i = j + 6;
    // Exactly one module per `import` (after an optional `all` or `runtime`).
    skipSpaceAndComments();
    if (word("all")) { i += 3; skipSpaceAndComments(); }
    if (word("runtime")) { i += 7; skipSpaceAndComments(); }
    const m = IDENT.exec(text.slice(i, i + 400));
    if (!m || !/^[«\p{L}_]/u.test(m[0])) break;
    const name = m[0];
    out.push({ module: moduleParts(name).map((p) => (/^[\p{L}_][\p{L}\p{N}_'!?]*$/u.test(p) ? p : `«${p}»`)).join("."),
      from: i, to: i + name.length, line });
    i += name.length;
  }
  return out;
}

export interface ImportEdge {
  module: string;
  /** The project file that defines this module, or null for a module outside the project (Lean, Mathlib…). */
  file: string | null;
}

export interface ProjectGraph {
  /** file -> what it imports, in order. */
  imports: Map<string, ImportEdge[]>;
  /** file -> project files that import it, sorted. */
  importedBy: Map<string, string[]>;
  /** file -> module name (null for files that are not modules, like lakefile.lean). */
  moduleOf: Map<string, string | null>;
}

/**
 * Source folders where module paths start. Lake's default is the project
 * folder itself; `srcDir = "…"` in lakefile.toml or `srcDir := "…"` in
 * lakefile.lean adds another.
 */
export function sourceDirs(lakefile: string | null): string[] {
  const dirs = [""];
  if (lakefile) {
    for (const m of lakefile.matchAll(/srcDir\s*:?=\s*"([^"]*)"/g)) {
      const d = m[1].replace(/\\/g, "/").replace(/^\.\/?/, "").replace(/\/+$/, "");
      if (d && !dirs.includes(d)) dirs.push(d);
    }
  }
  return dirs;
}

/** Which project file defines `module`, if any. */
export function resolveModule(module: string, files: Iterable<string>, srcDirs: string[] = [""]): string | null {
  const key = moduleKey(module);
  const set = files instanceof Set ? files as Set<string> : new Set(files);
  for (const d of srcDirs) {
    const rel = (d ? d + "/" : "") + key + ".lean";
    if (set.has(rel)) return rel;
  }
  return null;
}

export function moduleOfFile(rel: string, srcDirs: string[] = [""]): string | null {
  if (!rel.endsWith(".lean") || /^lakefile\.lean$/.test(rel)) return null;
  // The longest source folder that contains the file wins.
  const d = [...srcDirs].sort((a, b) => b.length - a.length).find((d) => d === "" || rel.startsWith(d + "/"));
  if (d === undefined) return null;
  return moduleOfPath(d ? rel.slice(d.length + 1) : rel);
}

export function buildGraph(contents: Map<string, string>, srcDirs: string[] = [""]): ProjectGraph {
  // `.brhn` files import modules too, but are not modules themselves:
  // they are in the graph as importers only (moduleOf is null for them).
  const files = new Set([...contents.keys()].filter(isSource));
  const modules = new Set([...files].filter((f) => f.endsWith(".lean")));
  const imports = new Map<string, ImportEdge[]>();
  const importedBy = new Map<string, string[]>();
  const moduleOf = new Map<string, string | null>();
  for (const f of files) { importedBy.set(f, []); moduleOf.set(f, moduleOfFile(f, srcDirs)); }
  for (const f of files) {
    // A .brhn file without import lines imports AlBurhan all the same: Katib adds
    // `import AlBurhan` for Lean (src/lsp/header.ts).
    let refs: { module: string }[] = parseImports(contents.get(f) ?? "");
    if (!refs.length && isAlBurhan(f)) refs = [{ module: "AlBurhan" }];
    const edges = refs.map((r) => ({
      module: r.module, file: resolveModule(r.module, modules, srcDirs),
    }));
    imports.set(f, edges);
    for (const e of edges) if (e.file && e.file !== f && !importedBy.get(e.file)!.includes(f)) importedBy.get(e.file)!.push(f);
  }
  for (const list of importedBy.values()) list.sort();
  return { imports, importedBy, moduleOf };
}

/** Every project file that imports `file`, directly or through other files. */
export function dependentsOf(graph: ProjectGraph, file: string): string[] {
  const seen = new Set<string>();
  const queue = [file];
  while (queue.length) {
    const f = queue.shift()!;
    for (const d of graph.importedBy.get(f) ?? []) if (!seen.has(d) && d !== file) { seen.add(d); queue.push(d); }
  }
  return [...seen].sort();
}

/** Every project file that `file` imports, directly or not. */
export function dependenciesOf(graph: ProjectGraph, file: string): string[] {
  const seen = new Set<string>();
  const queue = [file];
  while (queue.length) {
    const f = queue.shift()!;
    for (const e of graph.imports.get(f) ?? []) if (e.file && !seen.has(e.file) && e.file !== file) { seen.add(e.file); queue.push(e.file); }
  }
  return [...seen].sort();
}

/**
 * Layers for drawing the graph: files that import nothing from the project
 * come first, every other file sits one layer after the deepest file it imports.
 * Import cycles (Lean refuses them, but a half-typed file can have one) are cut.
 */
export function layers(graph: ProjectGraph): string[][] {
  const depth = new Map<string, number>();
  const visiting = new Set<string>();
  const visit = (f: string): number => {
    if (depth.has(f)) return depth.get(f)!;
    if (visiting.has(f)) return 0;
    visiting.add(f);
    let d = 0;
    for (const e of graph.imports.get(f) ?? []) if (e.file && e.file !== f) d = Math.max(d, visit(e.file) + 1);
    visiting.delete(f);
    depth.set(f, d);
    return d;
  };
  for (const f of graph.imports.keys()) visit(f);
  const out: string[][] = [];
  for (const [f, d] of depth) (out[d] ??= []).push(f);
  return out.map((l) => (l ?? []).sort());
}
