// AlBurhan files without `import AlBurhan`.
//
// An AlBurhan file (.brhn) may start straight with AlBurhan code: Katib adds the
// line `import AlBurhan` for Lean, out of sight. Lean sees one more line at the
// top than the editor, so every position going to Lean moves one line down,
// and every position coming back moves one line up (src/lsp/lean.ts applies
// this to the messages of such files). A file that has its own `import`
// lines is sent as it is.

export const HIDDEN_HEADER = "import AlBurhan\n";
export const HIDDEN_LINES = 1;

/** True when the text has no header of its own: nothing but blank lines and
 *  comments before the first command, and that command is not `import`,
 *  `prelude` or `module`. */
export function needsHiddenHeader(text: string): boolean {
  let i = 0;
  for (;;) {
    while (i < text.length && /\s/.test(text[i])) i++;
    if (text.startsWith("--", i)) { const n = text.indexOf("\n", i); if (n < 0) return true; i = n + 1; continue; }
    if (text.startsWith("/-", i)) {
      let depth = 0;
      while (i < text.length) {
        if (text.startsWith("/-", i)) { depth++; i += 2; }
        else if (text.startsWith("-/", i)) { depth--; i += 2; if (depth === 0) break; }
        else i++;
      }
      continue;
    }
    break;
  }
  return !/^(?:import|prelude|module)(?![\p{L}\p{N}_'.])/u.test(text.slice(i, i + 12));
}

/** Offset of an LSP position (line, UTF-16 character) in `text`. */
export function offsetAt(text: string, pos: { line: number; character: number }): number {
  let off = 0;
  for (let l = 0; l < pos.line; l++) {
    const n = text.indexOf("\n", off);
    if (n < 0) return text.length;
    off = n + 1;
  }
  const end = text.indexOf("\n", off);
  return Math.min(off + pos.character, end < 0 ? text.length : end);
}

/** The text after one `contentChanges` entry of `textDocument/didChange`. */
export function applyChange(text: string, change: { range?: { start: any; end: any }; text: string }): string {
  if (!change.range) return change.text;
  return text.slice(0, offsetAt(text, change.range.start)) + change.text + text.slice(offsetAt(text, change.range.end));
}

const isPosition = (v: any) => typeof v.line === "number" && typeof v.character === "number"
  && Object.keys(v).every((k) => k === "line" || k === "character");

/** Moves every position in an LSP value by `delta` lines, for the files
 *  `shifted` says (a `uri` or `textDocument.uri` inside the value says which
 *  file its positions belong to; `current` is the file around it). Lines never
 *  go below 0: what Lean says about the hidden line is shown on the first one. */
export function shiftLines<T>(value: T, delta: number, shifted: (uri: string) => boolean, current: boolean): T {
  if (Array.isArray(value)) return value.map((v) => shiftLines(v, delta, shifted, current)) as T;
  if (!value || typeof value !== "object") return value;
  const v = value as any;
  if (isPosition(v)) return (current ? { line: Math.max(0, v.line + delta), character: v.character } : v) as T;
  let here = current;
  if (typeof v.uri === "string") here = shifted(v.uri);
  else if (typeof v.textDocument?.uri === "string") here = shifted(v.textDocument.uri);
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) {
    if (k === "changes" && x && typeof x === "object" && !Array.isArray(x)) {
      // WorkspaceEdit.changes: { [uri]: TextEdit[] }
      const ch: Record<string, unknown> = {};
      for (const [u, edits] of Object.entries(x as object)) ch[u] = shiftLines(edits, delta, shifted, shifted(u));
      out[k] = ch;
    } else out[k] = shiftLines(x, delta, shifted, here);
  }
  return out as T;
}
