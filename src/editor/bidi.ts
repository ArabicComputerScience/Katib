// Right-to-left layout for code that mixes Arabic, Latin and math.
//
// A file that contains Arabic opens right to left, so every line starts on
// the right. A plain Lean file (no Arabic at all) opens left to right, like
// any Lean editor. The direction is decided when the file opens, so typing
// one Arabic comment does not flip the whole file; Ctrl-Alt-Shift-D (or the
// button in the status bar) switches it by hand.
//
// A line of Arabic code reads right to left, except arithmetic, which reads
// left to right as in mathematics: `10 - 4`, `س / ص`. The browser's own bidi
// algorithm does that, once the parts that are written from left to right
// (arithmetic, a number, a Latin word) are isolated, so that they do not
// pull the signs around them along (see the rules above `computeIsolates`).
// A line of English Lean is one left-to-right isolate. The same ranges are
// given to `EditorView.bidiIsolatedRanges`, so cursor motion with the arrow
// keys follows what is on screen.

import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, Direction, keymap } from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import { Prec, StateEffect, StateField, EditorState } from "@codemirror/state";

const COMMENTS = new Set(["LineComment", "BlockComment", "DocComment"]);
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
// An Arabic name inside a line of English Lean: its own right-to-left island,
// so the line keeps its order. Also a comment with no letters (`-- 6`).
const rtlWord = Decoration.mark({
  class: "cm-rtl-word",
  attributes: { dir: "rtl" },
  bidiIsolate: Direction.RTL,
});

// An arrow in Arabic code, drawn mirrored so that on screen it points at the
// result, as the line reads right to left: `نص ← لون` (Lean: from لون to نص)
// and `لون → نص` both show an arrow from لون to نص. Only the drawing changes,
// not the text, nor what Lean reads.
const mirrored = Decoration.mark({
  class: "cm-mirrored",
  attributes: { dir: "rtl", style: "display: inline-block; transform: scaleX(-1)" },
  bidiIsolate: Direction.RTL,
});
/** Arrows that are mirrored in a right-to-left line. `↤` already points left, at the result. */
export const MIRRORED = new Set(["→", "←", "⟶", "⟵", "↦"]);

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

// In a line of Arabic code (or of signs and numbers only, or a case `| …`):
//
//   * Arabic words, brackets and signs follow the line, right to left; the
//     browser mirrors brackets and `<`, `>`, `≤`, `≥`, as Arabic
//     mathematics needs.
//   * Arithmetic (`+ - * / % ^`) reads left to right: `10 - 4`, `-3`,
//     `(ن + 1) * مضروب ن`. What it is made of keeps its own direction: a call
//     (`مضروب ن`) or a typed term (`(س : عدد)`) reads right to left inside.
//     Comparisons, `==`, logic, arrows, commas and keywords end it.
//   * A number keeps its digits in order: `123`. After a name, a
//     minus with a space before it and none after it is the sign of a number
//     given to a function (`القيمة_المطلقة -19`), as AlBurhan reads it: `-19`
//     is one argument, not a subtraction.
//   * A Latin word (`n`, `ℕ`, `Nat.succ`, `by`) or string keeps its letters in
//     order; the words of the line still follow each other right to left.
//   * A sign of more than one character (`:=`, `=:`, `==`) keeps its shape, and
//     so do `=>` and `<=`: mirrored, each would look like the other. Other
//     comparisons (`>=`, `≤`) are mirrored like `<`.
//   * An arrow (`→`, `←`, `⟵`, `↦`) is drawn mirrored, so that it points at
//     the result: `لون → نص` and `نص ← لون` both show لون, then an arrow
//     pointing left at نص.
//
// A line with no Arabic, or one that begins with an English keyword of Lean
// (`theorem جمع …`), is English Lean: one left-to-right isolate.
//
// A comment ends the code: it has its own isolate, with the direction of its
// text, or of the line when it has no letters, so `-- 7` stays at the end.
const OPEN = "([{⟨⦃";
const SIGNS = new Set(["Operator", "MathSymbol", "Punct"]);
const LATIN_KEYWORDS = new Set(["Keyword", "Tactic", "HashCommand"]);
const KEYWORDS = new Set(["ArabicKeyword", "ArabicTactic", ...LATIN_KEYWORDS]);
/** Signs with `<` or `>` that keep their shape: mirrored, `<=` would look like `=>`. */
const ARROWS = new Set(["=>", "<="]);
const LETTER = /\p{L}/u;
/** A calculation with numbers in a comment: `-3`, `10 - 4`. */
const CALCULATION = /(^|[^\p{L}\p{N}_)\]])(-?[0-9]+(?:\.[0-9]+)?(?: *[-+*\/%^] *-?[0-9]+(?:\.[0-9]+)?)*)/gu;
const CLOSE = ")]}⟩⦄";
const ARITHMETIC = new Set(["+", "-", "*", "/", "%", "^", "÷"]);
/** Signs that belong to an operand: `.أحمر`, `$س`, `@ف`, `· + 1`. */
const INSIDE = new Set([".", "$", "@", "!", "?", "#", "·"]);

type Tok = { from: number; to: number; name: string; text: string };

function strongLtr(t: Tok): boolean {
  return !ARABIC.test(t.text) && (t.name === "String" || t.name === "Char" || LETTER.test(t.text));
}

type Add = (from: number, to: number, value: Decoration) => void;

/** The isolates of one line's code (its tokens, without comments). */
function codeLine(toks: Tok[], rtlFile: boolean, add: Add) {
  if (!toks.length) return;
  const first = toks[0];
  const arabic = toks.some((t) => ARABIC.test(t.text));
  const english = !rtlFile || first.text !== "|" && toks.some(strongLtr) &&
    (!arabic || LATIN_KEYWORDS.has(first.name) && strongLtr(first));
  if (english) {
    add(first.from, toks[toks.length - 1].to, ltrRun);
    for (const t of toks) if (ARABIC.test(t.text)) add(t.from, t.to, t.name === "String" ? autoIsolate : rtlWord);
    return;
  }
  // The closing bracket of each opening one.
  const closes = new Map<number, number>(), open: number[] = [];
  toks.forEach((t, k) => {
    if (OPEN.includes(t.text)) open.push(k);
    else if (CLOSE.includes(t.text) && open.length) closes.set(open.pop()!, k);
  });

  /** `ف -19`: the minus at k is the sign of the number after it (AlBurhan/Engine.lean). */
  const signed = new Set<number>();
  toks.forEach((t, k) => {
    const before = toks[k - 1], after = toks[k + 1];
    if (t.text === "-" && before && after && before.to < t.from && after.from === t.to && after.name === "Number" &&
      !["Number", "String", "Char"].includes(before.name) &&
      !(SIGNS.has(before.name) || KEYWORDS.has(before.name) || OPEN.includes(before.text) || CLOSE.includes(before.text)))
      signed.add(k + 1);
  });
  const arithmetic = (k: number) => {
    const t = toks[k], before = toks[k - 1], after = toks[k + 1];
    if (!ARITHMETIC.has(t.text) || signed.has(k + 1)) return false;
    const gapBefore = !before || before.to < t.from, gapAfter = !after || after.from > t.to;
    // Repetition in a macro (`$س,*`, `حد* `) and an option (`+سياقيا`) are not arithmetic.
    return !(!gapBefore && (gapAfter || SIGNS.has(after.name) || CLOSE.includes(after.text))) &&
      !(t.text === "+" && gapBefore && !gapAfter);
  };
  /** One token in a right-to-left context. */
  const word = (k: number) => {
    const t = toks[k];
    if (signed.has(k)) return; // with its minus, in walk
    if (t.name === "String" && ARABIC.test(t.text)) add(t.from, t.to, autoIsolate);
    else if (t.name === "Number" || strongLtr(t)) add(t.from, t.to, ltrRun);
    else if (MIRRORED.has(t.text)) add(t.from, t.to, mirrored);
    // A sign keeps its shape, except a comparison such as `>=`, which is mirrored like `>`.
    else if (SIGNS.has(t.name) && t.to - t.from > 1 && (ARROWS.has(t.text) || !/[<>]/.test(t.text))) add(t.from, t.to, ltrRun);
  };
  /** Tokens lo to hi in a right-to-left context, split into operands
   *  ([from, to]: one token, or a bracket with its contents). */
  const walk = (lo: number, hi: number) => {
    let run: [number, number][] = [];
    const end = () => { expression(run); run = []; };
    for (let k = lo; k <= hi; k++) {
      const t = toks[k], close = closes.get(k);
      if (close !== undefined && close <= hi) { run.push([k, close]); k = close; }
      else if (signed.has(k + 1) && k < hi) { add(t.from, toks[k + 1].to, ltrRun); run.push([k + 1, k + 1]); k++; }
      else if (KEYWORDS.has(t.name) || OPEN.includes(t.text) || CLOSE.includes(t.text) ||
        SIGNS.has(t.name) && !INSIDE.has(t.text) && !arithmetic(k)) { end(); word(k); }
      else run.push([k, k]);
    }
    end();
  };
  const plain = (items: [number, number][]) => {
    for (const [a, b] of items) if (a === b) word(a); else walk(a + 1, b - 1);
  };
  const expression = (items: [number, number][]) => {
    const op = (i: number) => items[i][0] === items[i][1] && arithmetic(items[i][0]);
    let a = 0, b = items.length - 1;
    while (a <= b && op(a) && toks[items[a][0]].text !== "-") a++;
    while (b >= a && op(b)) b--;
    if (!items.slice(a, b + 1).some((_, i) => op(a + i))) { plain(items); return; }
    add(toks[items[a][0]].from, toks[items[b][1]].to, ltrRun);
    for (let i = a; i <= b; i++) {
      if (op(i)) continue;
      const first = i;
      while (i < b && !op(i + 1)) i++;
      const operand = items.slice(first, i + 1), [x, y] = [operand[0][0], items[i][1]];
      if (x === y) { // one word or number
        if (ARABIC.test(toks[x].text)) add(toks[x].from, toks[x].to, toks[x].name === "String" ? autoIsolate : rtlWord);
      } else { add(toks[x].from, toks[y].to, rtlWord); plain(operand); }
    }
  };
  walk(0, toks.length - 1);
}

export function computeIsolates(state: EditorState, from: number, to: number): DecorationSet {
  const decos: { from: number; to: number; value: Decoration }[] = [];
  const add: Add = (a, b, value) => decos.push({ from: a, to: b, value });
  const doc = state.doc;
  const rtlFile = fileDirection(state) === "rtl";
  let pos = doc.lineAt(from).from;
  const end = doc.lineAt(to).to;
  const all = leaves(state, pos, end);
  let i = 0;
  while (pos <= end) {
    const line = doc.lineAt(pos);
    const toks: Tok[] = [];
    while (i < all.length && all[i].from < line.to) {
      const leaf = all[i++];
      const a = Math.max(leaf.from, line.from), b = Math.min(leaf.to, line.to);
      if (a < b) {
        const text = doc.sliceString(a, b);
        if (COMMENTS.has(leaf.name)) {
          const arabic = ARABIC.test(text), letters = LETTER.test(text);
          // After Arabic code `-- true` starts on the right too, and only its text is English.
          const after = /^--\s*/.exec(text);
          if (rtlFile && after && letters && !arabic && toks.some((t) => ARABIC.test(t.text))) {
            add(a, b, rtlWord);
            add(a + after[0].length, b, ltrRun);
          } else add(a, b, arabic ? autoIsolate : letters || !rtlFile ? ltrRun : rtlWord);
          if (arabic || !letters && rtlFile) for (const m of text.matchAll(CALCULATION))
            add(a + m.index! + m[1].length, a + m.index! + m[0].length, ltrRun);
        } else toks.push({ from: a, to: b, name: leaf.name, text });
      }
      if (leaf.to > line.to) { i--; break; } // multi-line token: revisit on next line
    }
    codeLine(toks, rtlFile, add);
    pos = line.to + 1;
  }
  decos.sort((x, y) => x.from - y.from || y.to - x.to);
  return Decoration.set(decos.map((d) => d.value.range(d.from, d.to)));
}

const isolatePlugin = ViewPlugin.fromClass(class {
  decorations: DecorationSet;
  constructor(view: EditorView) { this.decorations = this.build(view); }
  update(u: ViewUpdate) {
    if (u.docChanged || u.viewportChanged || syntaxTree(u.startState) != syntaxTree(u.state) ||
        fileDirection(u.startState) !== fileDirection(u.state))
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

/** Enter in a right-to-left file leaves a space at the end of the line it ends
 *  (the guide's advice, «البداية»): the caret then comes back to the end of a
 *  line that ends with Latin words or numbers more easily. An empty line, or one
 *  that ends with a space already, stays as it is. Only Enter: not a paste. */
export const endSpace = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || !tr.isUserEvent("input") || tr.isUserEvent("input.paste") ||
    fileDirection(tr.startState) !== "rtl") return tr;
  const doc = tr.startState.doc, at: number[] = [];
  tr.changes.iterChanges((fromA, _toA, fromB, _toB, inserted) => {
    if (!/^\n[ \t]*$/.test(inserted.toString())) return;
    const line = doc.lineAt(fromA), before = doc.sliceString(line.from, fromA);
    if (before.trim() && !/\s$/.test(before)) at.push(fromB);
  });
  if (!at.length) return tr;
  return [tr, { changes: at.map((p) => ({ from: p, insert: " " })), sequential: true }];
});

export const rtlCode = [
  endSpace,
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
