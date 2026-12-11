// Right-to-left layout for code that mixes Arabic, Latin and math.
//
// A file that contains Arabic opens right to left, so every line starts on
// the right. A plain Lean file (no Arabic at all) opens left to right, like
// any Lean editor. The direction is decided when the file opens, so typing
// one Arabic comment does not flip the whole file; Ctrl-Alt-Shift-D (or the
// button in the status bar) switches it by hand.
//
// Inside a line, the Unicode bidi algorithm alone would scramble Lean
// expressions such as `n + 0 = n` or `ℕ → ℕ` (arrows and brackets get
// reordered around Arabic words). So we split each line into runs:
//
//   * Arabic-side tokens: Arabic keywords and tactics, the name right after
//     an Arabic keyword, and comments or strings that contain Arabic.
//   * Everything else (Latin names, numbers, operators, math symbols,
//     brackets) is grouped into maximal runs that are shown as one
//     left-to-right isolate.
//
// Comments and strings with Arabic in them get their own isolate with
// `dir="auto"`; Latin-only ones simply join the left-to-right run.
// The same ranges are given to `EditorView.bidiIsolatedRanges`, so cursor
// motion with the arrow keys follows what is on screen.

import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, Direction, keymap } from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import { Prec, RangeSetBuilder, StateEffect, StateField, type EditorState } from "@codemirror/state";

const ARABIC_SIDE = new Set(["ArabicKeyword", "ArabicTactic"]);
const OWN_ISOLATE = new Set(["LineComment", "BlockComment", "DocComment", "String"]);
const NAME_AFTER_KEYWORD = new Set(["ArabicIdent", "QuotedIdent"]);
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

// Tokens that have no direction of their own. At the edge of a run that
// touches Arabic, they are shown on their own (still left to right inside),
// so `:=` or `:` stays next to the Arabic word it belongs to instead of
// being carried to the far end of the run.
const NEUTRAL = new Set(["Operator", "Punct"]);

export function computeIsolates(state: EditorState, from: number, to: number): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const doc = state.doc;
  let pos = doc.lineAt(from).from;
  const end = doc.lineAt(to).to;
  const all = leaves(state, pos, end);
  let i = 0;
  while (pos <= end) {
    const line = doc.lineAt(pos);
    let run: Array<{ from: number; to: number; name: string }> = [];
    let arabicBefore = false;      // the run follows an Arabic-side token
    let prevArabicKeyword = false;
    const flush = (arabicAfter: boolean) => {
      if (!run.length) return;
      let lo = 0, hi = run.length;
      const alone: typeof run = [];
      if (arabicBefore) while (lo < hi && NEUTRAL.has(run[lo].name)) alone.push(run[lo++]);
      const tail: typeof run = [];
      if (arabicAfter) while (hi > lo && NEUTRAL.has(run[hi - 1].name)) tail.unshift(run[--hi]);
      for (const t of alone) builder.add(t.from, t.to, ltrRun);
      if (lo < hi) builder.add(run[lo].from, run[hi - 1].to, ltrRun);
      for (const t of tail) builder.add(t.from, t.to, ltrRun);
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
      if (OWN_ISOLATE.has(leaf.name) && ARABIC.test(text)) {
        // An Arabic comment or string: its own isolate, direction from its text.
        flush(true);
        builder.add(a, b, autoIsolate);
        arabicBefore = true;
        prevArabicKeyword = false;
      } else if (ARABIC_SIDE.has(leaf.name) ||
                 (prevArabicKeyword && NAME_AFTER_KEYWORD.has(leaf.name) && ARABIC.test(text))) {
        flush(true);
        arabicBefore = true;
        prevArabicKeyword = ARABIC_SIDE.has(leaf.name);
      } else {
        run.push({ from: a, to: b, name: leaf.name });
        prevArabicKeyword = false;
      }
      if (leaf.to > line.to) { i--; break; } // multi-line token: revisit on next line
    }
    flush(false);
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
