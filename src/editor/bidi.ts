// Right-to-left layout for code that mixes Arabic, Latin and math.
//
// A file that contains Arabic opens right to left, so every line starts on
// the right. A plain Lean file (no Arabic at all) opens left to right, like
// any Lean editor. The direction is decided when the file opens, so typing
// one Arabic comment does not flip the whole file; Ctrl-Alt-Shift-D (or the
// button in the status bar) switches it by hand.
//
// Inside a line, the Unicode bidi algorithm alone would scramble Lean
// expressions such as `n + 0 = n` or `(n : ℕ)` (brackets and signs get
// reordered around Arabic words). So Latin stretches are shown as
// left-to-right isolates, while AlBurhan code written in Arabic, with its
// brackets and signs, flows right to left like Arabic text (see the rules
// above `computeIsolates`). The same ranges are given to
// `EditorView.bidiIsolatedRanges`, so cursor motion with the arrow keys
// follows what is on screen.

import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, Direction, keymap } from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import { Prec, RangeSetBuilder, StateEffect, StateField, type EditorState } from "@codemirror/state";

const ARABIC_SIDE = new Set(["ArabicKeyword", "ArabicTactic"]);
const OWN_ISOLATE = new Set(["LineComment", "BlockComment", "DocComment", "String"]);
const ARABIC = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;

const ltrRun = Decoration.mark({
  class: "cm-ltr-run",
  attributes: { dir: "ltr" },
  bidiIsolate: Direction.LTR,
});
const autoIsolate = Decoration.mark({
  class: "cm-auto-run",
  attributes: { dir: "auto" },
  bidiIsolate: null,
});

interface Leaf { from: number; to: number; name: string }

function leaves(state: EditorState, from: number, to: number): Leaf[] {
  const out: Leaf[] = [];
  syntaxTree(state).iterate({
    from, to,
    enter(node) {
      if (node.node.firstChild) return; // only leaf tokens
      if (node.name == "File") return;
      out.push({ from: node.from, to: node.to, name: node.name });
    },
  });
  return out;
}

// Which tokens keep their own direction inside a right-to-left line:
//
//   * Arabic-side: Arabic keywords and tactics, and every token whose text is
//     Arabic (names such as `مربع` or `س`, «quoted» Arabic names, Arabic
//     digits). They and the signs between them follow the line, right to
//     left, so `(س : عدد)` reads like Arabic and its brackets are mirrored by
//     the browser, as Arabic text needs.
//   * Strong left-to-right: tokens with a Latin, Greek or other non-Arabic
//     letter (`n`, `ℕ`, `Nat.succ`, `by`, `#eval`). Between two Arabic-side
//     tokens, the stretch from the first to the last such token is one
//     left-to-right isolate, widened to take in the brackets it opens or
//     closes, so `(n : ℕ) : n + 0 = n` is never scrambled.
//   * Neutral: operators, math signs, punctuation, brackets, Latin digits.
//     Outside a left-to-right stretch they follow the line. A sign of more
//     than one character (`:=`, `=>`, `<-`) gets its own small isolate, so
//     it keeps its shape (`:=`, not `=:`).
//   * Comments end the expression: they get their own isolate (direction
//     from their text), so `-- 7` stays at the end of the line instead of
//     slipping between `+` and `2`.
const OPEN = "([{⟨⦃", CLOSE = ")]}⟩⦄";
const SIGNS = new Set(["Operator", "MathSymbol", "Punct"]);
const LETTER = /\p{L}/u;

function strongLtr(name: string, text: string): boolean {
  if (ARABIC.test(text)) return false;
  if (name === "String" || name === "Char") return true;
  return [...text].some((c) => LETTER.test(c));
}

type Tok = { from: number; to: number; name: string; text: string };

/** Index of the bracket that closes run[k] (an opener), or -1. */
function closerOf(run: Tok[], k: number): number {
  let depth = 0;
  for (let j = k; j < run.length; j++) {
    if (OPEN.includes(run[j].text)) depth++;
    else if (CLOSE.includes(run[j].text) && --depth === 0) return j;
  }
  return -1;
}
/** Index of the bracket that opens run[k] (a closer), or -1. */
function openerOf(run: Tok[], k: number): number {
  let depth = 0;
  for (let j = k; j >= 0; j--) {
    if (CLOSE.includes(run[j].text)) depth++;
    else if (OPEN.includes(run[j].text) && --depth === 0) return j;
  }
  return -1;
}

/** The left-to-right stretch of a run: first to last strong token, widened to
 *  its brackets. Null when the run has no strong token. */
function ltrCore(run: Tok[]): [number, number] | null {
  let lo = run.findIndex((t) => strongLtr(t.name, t.text));
  if (lo < 0) return null;
  let hi = run.length - 1;
  while (!strongLtr(run[hi].name, run[hi].text)) hi--;
  for (let changed = true; changed;) {
    changed = false;
    for (let k = lo; k <= hi; k++) {
      if (OPEN.includes(run[k].text)) {
        const j = closerOf(run, k);
        if (j > hi) { hi = j; changed = true; }
      } else if (CLOSE.includes(run[k].text)) {
        const j = openerOf(run, k);
        if (j >= 0 && j < lo) { lo = j; changed = true; }
      }
    }
  }
  return [lo, hi];
}

export function computeIsolates(state: EditorState, from: number, to: number): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const doc = state.doc;
  let pos = doc.lineAt(from).from;
  const end = doc.lineAt(to).to;
  const all = leaves(state, pos, end);
  let i = 0;
  while (pos <= end) {
    const line = doc.lineAt(pos);
    let run: Tok[] = [];
    const flush = () => {
      if (!run.length) return;
      const core = ltrCore(run);
      const [lo, hi] = core ?? [run.length, run.length - 1];
      const sign = (t: Tok) => { if (t.to - t.from > 1 && SIGNS.has(t.name)) builder.add(t.from, t.to, ltrRun); };
      for (let k = 0; k < Math.min(lo, run.length); k++) sign(run[k]);
      if (core) builder.add(run[lo].from, run[hi].to, ltrRun);
      for (let k = Math.max(hi + 1, 0); k < run.length; k++) sign(run[k]);
      run = [];
    };
    while (i < all.length && all[i].from < line.to) {
      const leaf = all[i++];
      const a = Math.max(leaf.from, line.from), b = Math.min(leaf.to, line.to);
      if (a >= b) {
        if (leaf.to > line.to) { i--; break; }
        continue;
      }
      const text = doc.sliceString(a, b);
      const comment = OWN_ISOLATE.has(leaf.name) && leaf.name !== "String";
      if ((comment || leaf.name === "String") && ARABIC.test(text)) {
        // An Arabic comment or string: its own isolate, direction from its text.
        flush();
        builder.add(a, b, autoIsolate);
      } else if (comment) {
        // A Latin comment: left to right, after the code it follows.
        flush();
        builder.add(a, b, ltrRun);
      } else if (ARABIC_SIDE.has(leaf.name) || ARABIC.test(text)) {
        flush();
      } else {
        run.push({ from: a, to: b, name: leaf.name, text });
      }
      if (leaf.to > line.to) { i--; break; } // multi-line token: revisit on next line
    }
    flush();
    pos = line.to + 1;
  }
  return builder.finish();
}

const isolatePlugin = ViewPlugin.fromClass(class {
  decorations: DecorationSet;
  constructor(view: EditorView) { this.decorations = this.build(view); }
  update(u: ViewUpdate) {
    if (u.docChanged || u.viewportChanged || syntaxTree(u.startState) != syntaxTree(u.state))
      this.decorations = this.build(u.view);
  }
  build(view: EditorView) {
    const { from, to } = view.viewport;
    return computeIsolates(view.state, from, to);
  }
}, {
  decorations: (v) => v.decorations,
  provide: (plugin) => EditorView.bidiIsolatedRanges.of((view) => view.plugin(plugin)?.decorations ?? Decoration.none),
});

// ---- File direction -------------------------------------------------------

export type TextDir = "rtl" | "ltr";
const setFileDir = StateEffect.define<TextDir>();

/** Direction a file opens in: right to left if it has any Arabic, or is empty. */
export function initialDirection(text: string): TextDir {
  return ARABIC.test(text) || text.trim() === "" ? "rtl" : "ltr";
}

const fileDir = StateField.define<TextDir>({
  create: (state) => initialDirection(state.doc.toString()),
  update(dir, tr) {
    for (const e of tr.effects) if (e.is(setFileDir)) dir = e.value;
    return dir;
  },
  provide: (f) => [
    EditorView.editorAttributes.compute([f], (s) => ({ dir: s.field(f), class: "cm-dir-" + s.field(f) })),
    EditorView.contentAttributes.compute([f], (s) => ({ dir: s.field(f) })),
  ],
});

export function fileDirection(state: EditorState): TextDir {
  return state.field(fileDir, false) ?? "rtl";
}

export function toggleFileDirection(view: EditorView): boolean {
  view.dispatch({ effects: setFileDir.of(fileDirection(view.state) === "rtl" ? "ltr" : "rtl") });
  return true;
}

// Per-line direction override: a teacher can flip one line (say, an English
// comment in an Arabic file) with Ctrl-Alt-D. The line gets the opposite of
// the file's direction. Stored as a set of line starts.
const toggleLineDir = StateEffect.define<number>();
const flippedLines = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(set, tr) {
    set = set.map(tr.changes);
    for (const e of tr.effects) if (e.is(toggleLineDir)) {
      let found = false;
      set.between(e.value, e.value, () => { found = true; });
      const dir = fileDirection(tr.state) === "rtl" ? "ltr" : "rtl";
      set = found
        ? set.update({ filter: (from) => from != e.value })
        : set.update({ add: [Decoration.line({ attributes: { dir, class: `cm-${dir}-line` } }).range(e.value)] });
    }
    return set;
  },
  provide: (f) => EditorView.decorations.from(f),
});

export function toggleLineDirection(view: EditorView): boolean {
  const effects = view.state.selection.ranges.map((r) => toggleLineDir.of(view.state.doc.lineAt(r.head).from));
  view.dispatch({ effects });
  return true;
}

export const rtlCode = [
  fileDir,
  EditorView.perLineTextDirection.of(true),
  // Lowest precedence makes each isolate the OUTER element (CodeMirror puts
  // higher-precedence marks inside). Otherwise syntax colours, a squiggle or
  // a search match split a run into many small isolates, which an RTL line
  // can lay out in reverse order.
  Prec.lowest(isolatePlugin),
  flippedLines,
  keymap.of([
    { key: "Ctrl-Alt-d", run: toggleLineDirection },
    { key: "Ctrl-Alt-Shift-d", run: toggleFileDirection },
  ]),
];
