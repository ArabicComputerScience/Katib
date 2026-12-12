// Which files of a project are source files that Lean checks.
//
// `.lean` is plain Lean. `.brhn` is Burhan (برهان): an ordinary Lean file
// that starts with `import Burhan`, whose Arabic words are macros of the
// Burhan library. Lean's server checks both the same way (VS Code maps
// `*.brhn` to `lean4`), but only `.lean` files are modules that another file
// can import: Lake builds modules from `.lean` files only.

export const SOURCE_EXTENSIONS = [".lean", ".brhn"] as const;

/** A file Lean checks: `.lean` or `.brhn`. */
export function isSource(path: string): boolean {
  return path.endsWith(".lean") || path.endsWith(".brhn");
}

/** A Burhan file (`.brhn`). */
export function isBurhan(path: string): boolean {
  return path.endsWith(".brhn");
}

/** The extension of a source file (".lean", ".brhn"), or "" for any other file. */
export function sourceExtension(path: string): string {
  return SOURCE_EXTENSIONS.find((e) => path.endsWith(e)) ?? "";
}

/** What a new, empty Burhan file starts with. */
export const BURHAN_HEADER = "import Burhan\n\n";
