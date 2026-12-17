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

/** Lean's arrow in AlBurhan's reading: `أ → ب` is written `أ ← ب` (AlBurhan/Prelude.lean),
 *  in the same order. In a right-to-left line the arrow then goes to the result, on the left,
 *  as `افحص` shows it. */
export function alburhanArrows(text: string): string {
  return text.includes(" → ") ? text.split(" → ").join(" ← ") : text;
}

/** What Lean writes, as AlBurhan writes it: no «» around plain names, and `←` for `→`. */
export function forAlBurhanText(text: string): string {
  return alburhanArrows(withoutGuillemets(text));
}

/** Keys of an LSP result that must reach the server again unchanged. */
const KEEP = new Set(["data", "uri", "textDocument", "range", "insert", "replace", "command"]);

/** The same, through every string of a JSON value (an LSP result), except `KEEP`. */
export function withoutGuillemetsDeep<T>(value: T): T {
  return deep(value, withoutGuillemets);
}

/** `forAlBurhanText` through every string of a JSON value (an LSP result), except `KEEP`. */
export function forAlBurhanDeep<T>(value: T): T {
  return deep(value, forAlBurhanText);
}

function deep<T>(value: T, f: (s: string) => string): T {
  if (typeof value === "string") return f(value) as T;
  if (Array.isArray(value)) return value.map((v) => deep(v, f)) as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = KEEP.has(k) ? v : deep(v, f);
    return out as T;
  }
  return value;
}
