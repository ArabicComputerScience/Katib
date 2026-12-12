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
import { Prec, StateEffect, StateField, type EditorState } from "@codemirror/state";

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
// An Arabic name inside an operation: its own right-to-left island, so the
// operation around it keeps its left-to-right order (without it, `+` between
// two Arabic names, or a number next to one, would take their direction).
const rtlWord = Decoration.mark({
  class: "cm-rtl-word",
  attributes: { dir: "rtl" },
  bidiIsolate: Direction.RTL,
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
//   * Operations (`س * س + 1`) are left to right too: see `operations`.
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

// Operations read as in English, left to right, even with Arabic operands:
// a stretch of operands (names, numbers, brackets) joined by an arithmetic,
// comparison or logic sign (`س * س + 1`, `أ = ب`, `ن ≤ 5`) is one
// left-to-right isolate. Keywords, `:`, `:=`/`=:`, the arrows (`→`, `←`, `⟵`,
// `=>`, `↤`), commas and `|` end an operation, so the statement around it
// still reads right to left. `<=` is the function arrow right after `دالة`,
// `λ`, `fun` or `|` (as in `دالة س <= س + 1`) and a comparison elsewhere.
const SEP = new Set([":", ":=", "=:", "=>", "↤", "↦", "→", "←", "⟵", "⟶", "|", ";", "."]);
const FUN_START = new Set(["دالة", "λ", "fun", "|"]);
const UNARY = new Set(["-", "¬", "!"]);
const BREAKS = new Set(["ArabicKeyword", "ArabicTactic", "Keyword", "Tactic", "HashCommand", "Punct"]);

/** Token-index ranges [lo, hi] of the operations in one line's code tokens
 *  (null marks a comment, which ends the code). */
function operations(toks: (Tok | null)[]): [number, number][] {
  const out: [number, number][] = [];
  let seg: number[] = [];
  const isOp = (t: Tok) => SIGNS.has(t.name) && t.name !== "Punct" && !SEP.has(t.text);
  const piece = (ix: number[]) => {
    let a = 0, b = ix.length - 1;
    while (a <= b && isOp(toks[ix[a]]!) && !UNARY.has(toks[ix[a]]!.text)) a++;
    while (b >= a && isOp(toks[ix[b]]!)) b--;
    if (b > a && ix.slice(a, b + 1).some((k) => isOp(toks[k]!))) out.push([ix[a], ix[b]]);
  };
  const end = () => {
    // Split at brackets that do not close inside the segment.
    const stack: number[] = [], bad = new Set<number>();
    seg.forEach((k, n) => {
      const t = toks[k]!.text;
      if (OPEN.includes(t)) stack.push(n);
      else if (CLOSE.includes(t)) { if (stack.length) stack.pop(); else bad.add(n); }
    });
    stack.forEach((n) => bad.add(n));
    let cur: number[] = [];
    seg.forEach((k, n) => { if (bad.has(n)) { piece(cur); cur = []; } else cur.push(k); });
    piece(cur);
    seg = [];
  };
  let expectArrow = false;
  toks.forEach((t, k) => {
    if (!t) { end(); return; }
    const arrow = t.text === "<=" && expectArrow;
    if (FUN_START.has(t.text)) expectArrow = true;
    else if (arrow || t.text === "=>" || t.text === "↤") expectArrow = false;
    if (arrow || BREAKS.has(t.name) || (SIGNS.has(t.name) && SEP.has(t.text))) end();
    else seg.push(k);
  });
  end();
  return out;
}

export function computeIsolates(state: EditorState, from: number, to: number): DecorationSet {
  const decos: { from: number; to: number; value: Decoration }[] = [];
  const add = (a: number, b: number, value: Decoration) => decos.push({ from: a, to: b, value });
  const doc = state.doc;
  let pos = doc.lineAt(from).from;
  const end = doc.lineAt(to).to;
  const all = leaves(state, pos, end);
  let i = 0;
  while (pos <= end) {
    const line = doc.lineAt(pos);
    const toks: (Tok | null)[] = []; // the line's code tokens; null for a comment
    const ltr: [number, number][] = []; // left-to-right stretches, as positions
    let run: Tok[] = [];
    const flush = () => {
      const core = run.length ? ltrCore(run) : null;
      if (core) ltr.push([run[core[0]].from, run[core[1]].to]);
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
      const tok: Tok = { from: a, to: b, name: leaf.name, text };
      const comment = OWN_ISOLATE.has(leaf.name) && leaf.name !== "String";
      if (comment) {
        // A comment: its own isolate after the code it follows, direction
        // from its text if Arabic, else left to right.
        flush();
        toks.push(null);
        add(a, b, ARABIC.test(text) ? autoIsolate : ltrRun);
      } else if (leaf.name === "String" && ARABIC.test(text)) {
        flush();
        toks.push(tok);
        add(a, b, autoIsolate);
      } else if (ARABIC_SIDE.has(leaf.name) || ARABIC.test(text)) {
        flush();
        toks.push(tok);
      } else {
        toks.push(tok);
        run.push(tok);
      }
      if (leaf.to > line.to) { i--; break; } // multi-line token: revisit on next line
    }
    flush();
    for (const [lo, hi] of operations(toks)) ltr.push([toks[lo]!.from, toks[hi]!.to]);
    // Overlapping stretches become one isolate.
    ltr.sort((x, y) => x[0] - y[0] || y[1] - x[1]);
    const merged: [number, number][] = [];
    for (const r of ltr) {
      const last = merged[merged.length - 1];
      if (last && r[0] < last[1]) last[1] = Math.max(last[1], r[1]);
      else merged.push([r[0], r[1]]);
    }
    for (const [a, b] of merged) add(a, b, ltrRun);
    for (const t of toks) {
      if (t && t.name !== "String" && ARABIC.test(t.text) && merged.some(([a, b]) => t.from >= a && t.to <= b))
        add(t.from, t.to, rtlWord);
    }
    // A sign of more than one character outside them keeps its shape.
    for (const t of toks) {
      if (t && t.to - t.from > 1 && SIGNS.has(t.name) && !merged.some(([a, b]) => t.from >= a && t.to <= b))
        add(t.from, t.to, ltrRun);
    }
    pos = line.to + 1;
  }
  decos.sort((x, y) => x.from - y.from || y.to - x.to);
  return Decoration.set(decos.map((d) => d.value.range(d.from, d.to)));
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
