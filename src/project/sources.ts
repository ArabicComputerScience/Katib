// Which files of a project are source files that Lean checks.
//
// `.lean` is plain Lean. `.brhn` is AlBurhan (البرهان): Lean code whose Arabic
// words are macros of the AlBurhan library. In Katib it needs no `import AlBurhan`
// line (Katib adds it for Lean when the file has no imports of its own); with
// Lean alone (lake, VS Code) the file starts with `import AlBurhan`. Lean's server
// checks both the same way (VS Code maps
// `*.brhn` to `lean4`), but only `.lean` files are modules that another file
// can import: Lake builds modules from `.lean` files only.

export const SOURCE_EXTENSIONS = [".lean", ".brhn"] as const;

/** A file Lean checks: `.lean` or `.brhn`. */
export function isSource(path: string): boolean {
  return path.endsWith(".lean") || path.endsWith(".brhn");
}

/** An AlBurhan file (`.brhn`). */
export function isAlBurhan(path: string): boolean {
  return path.endsWith(".brhn");
}

/** The extension of a source file (".lean", ".brhn"), or "" for any other file. */
export function sourceExtension(path: string): string {
  return SOURCE_EXTENSIONS.find((e) => path.endsWith(e)) ?? "";
}

/** What a new AlBurhan file starts with: nothing. A .brhn file needs no
 *  `import AlBurhan`; Katib adds that line for Lean (src/lsp/header.ts). */
export const ALBURHAN_HEADER = "";

/** A file whose Arabic names need no «»: a `.brhn` file, or a `.lean` file
 *  that imports AlBurhan (whose parser reads Arabic names as they are). */
export function speaksAlBurhan(path: string, text?: string | null): boolean {
  return isAlBurhan(path) || (!!text && /^[ \t]*import[ \t]+(?:[^\n]*[ \t])?AlBurhan(?:[ \t]|$)/m.test(text));
}

/** One name inside «» that AlBurhan can read without them: Arabic or Latin
 *  letters, digits, `_`, `'`, `!`, `?`, starting with a letter or `_`. */
const PLAIN_NAME = /^[\p{L}_][\p{L}\p{M}\p{N}_'!?]*$/u;

/** Lean writes names it cannot read plainly in «» (`«مربع»`, `«نقطة».«س»`).
 *  AlBurhan reads Arabic names as they are, so in AlBurhan files the «» are
 *  only noise: this takes them off. «» around anything else (a space, a
 *  symbol: `«my name»`) stay, since AlBurhan needs them too. */
export function withoutGuillemets(text: string): string {
  if (!text.includes("«")) return text;
  return text.replace(/«([^«»\n]+)»/g, (all, inner: string) => (PLAIN_NAME.test(inner) ? inner : all));
}

/** Keys of an LSP result that must reach the server again unchanged. */
const KEEP = new Set(["data", "uri", "textDocument", "range", "insert", "replace", "command"]);

/** The same, through every string of a JSON value (an LSP result), except `KEEP`. */
export function withoutGuillemetsDeep<T>(value: T): T {
  if (typeof value === "string") return withoutGuillemets(value) as T;
  if (Array.isArray(value)) return value.map(withoutGuillemetsDeep) as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = KEEP.has(k) ? v : withoutGuillemetsDeep(v);
    return out as T;
  }
  return value;
}
