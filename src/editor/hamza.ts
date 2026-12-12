// Hamza check.
//
// In Arabic, أ إ آ ؤ ئ ء mark different words: «أمر» and «امر», or «سئل» and
// «سيل», are not spellings of one name. AlBurhan keeps every name exactly as
// written and never folds hamza away. Because the forms look so alike, the
// editor warns when two names in the same file differ ONLY in hamza, so a
// slip of the keyboard is caught before Lean reports a confusing
// "unknown identifier".
//
// What counts as the same name when comparing:
//   * the text after Unicode NFC, so ا + U+0654 (combining hamza) equals أ;
//   * with kashida (ـ, U+0640) removed, since it only stretches a letter;
//   * with ى and ي treated alike (a spelling convention, not hamza).
// Names that still differ after that, but agree once hamza is removed,
// get a warning on every occurrence. Nothing is merged or rewritten.
//
// Diagnostics from Lean and from this check both go through
// @codemirror/lint's single diagnostics list. A transaction filter merges
// them, so neither one replaces the other.

import { Annotation, EditorState, StateEffect, StateField, type Transaction, type TransactionSpec } from "@codemirror/state";
import { ViewPlugin, type EditorView, type ViewUpdate } from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import { setDiagnostics, setDiagnosticsEffect, type Diagnostic } from "@codemirror/lint";

const ARABIC = /[؀-ۿݐ-ݿࢠ-ࣿ]/;

/** Spelling key that keeps hamza: kashida dropped, ى = ي, NFC. */
export function spellingKey(name: string): string {
  return name.normalize("NFC").replace(/ـ/g, "").replace(/ى/g, "ي");
}

/** Key with hamza removed: أ إ آ ٱ → ا, ؤ → و, ئ → ي, ء and combining hamza dropped. */
export function hamzaFreeKey(name: string): string {
  return spellingKey(name)
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/[ءٕٔ]/g, "");
}

export interface NameOccurrence { name: string; from: number; to: number }
export interface HamzaClash extends NameOccurrence { others: string[] }

/**
 * Given every name in a file, return the occurrences whose name has a
 * twin that differs from it only in hamza. `others` lists those twins.
 */
export function findHamzaClashes(names: NameOccurrence[]): HamzaClash[] {
  const groups = new Map<string, Map<string, string>>(); // hamza-free key -> spelling key -> first written form
  for (const n of names) {
    if (!ARABIC.test(n.name)) continue;
    const g = groups.get(hamzaFreeKey(n.name)) ?? new Map<string, string>();
    const sk = spellingKey(n.name);
    if (!g.has(sk)) g.set(sk, n.name);
    groups.set(hamzaFreeKey(n.name), g);
  }
  const out: HamzaClash[] = [];
  for (const n of names) {
    if (!ARABIC.test(n.name)) continue;
    const g = groups.get(hamzaFreeKey(n.name))!;
    if (g.size < 2) continue;
    const mine = spellingKey(n.name);
    const others = [...g].filter(([k]) => k !== mine).map(([, written]) => written);
    out.push({ ...n, others });
  }
  return out;
}

const NAME_NODES = new Set(["Identifier", "ArabicIdent", "QuotedIdent"]);

/** Collect the names in the document from the syntax tree. */
export function collectNames(state: EditorState): NameOccurrence[] {
  const names: NameOccurrence[] = [];
  syntaxTree(state).iterate({
    enter: (node) => {
      if (!NAME_NODES.has(node.name)) return;
      const text = state.doc.sliceString(node.from, node.to);
      names.push({ name: text.replace(/[«»]/g, ""), from: node.from, to: node.to });
    },
  });
  return names;
}

export function hamzaMessage(name: string, others: string[]): string {
  const list = others.map((o) => `"${o}"`).join(" و");
  return `"${name}" و${list} لا يختلفان إلا في الهمزة، وهما اسمان مختلفان. تحقّق من أن هذا مقصود.`;
}

export function hamzaDiagnostics(state: EditorState): Diagnostic[] {
  return findHamzaClashes(collectNames(state)).map((c) => ({
    from: c.from,
    to: c.to,
    severity: "warning",
    source: "البرهان",
    message: hamzaMessage(c.name, c.others),
  }));
}

// --- merging with Lean's diagnostics ---------------------------------------

const ours = Annotation.define<boolean>();
const setLean = StateEffect.define<readonly Diagnostic[]>();
const setHamza = StateEffect.define<readonly Diagnostic[]>();

function mapList(list: readonly Diagnostic[], tr: Transaction): readonly Diagnostic[] {
  if (!tr.docChanged || !list.length) return list;
  return list.map((d) => {
    const from = tr.changes.mapPos(d.from, 1);
    return { ...d, from, to: Math.max(from, tr.changes.mapPos(d.to, -1)) };
  });
}

const stored = StateField.define<{ lean: readonly Diagnostic[]; hamza: readonly Diagnostic[] }>({
  create: () => ({ lean: [], hamza: [] }),
  update(value, tr) {
    let { lean, hamza } = value;
    lean = mapList(lean, tr);
    hamza = mapList(hamza, tr);
    for (const e of tr.effects) {
      if (e.is(setLean)) lean = e.value;
      if (e.is(setHamza)) hamza = e.value;
    }
    return lean === value.lean && hamza === value.hamza ? value : { lean, hamza };
  },
});

// When anything else (the LSP client) sets diagnostics, remember them as
// Lean's and add the hamza warnings to the list that is shown.
const mergeFilter = EditorState.transactionFilter.of((tr) => {
  if (tr.annotation(ours)) return tr;
  const lean = tr.effects.filter((e) => e.is(setDiagnosticsEffect));
  if (!lean.length) return tr;
  const leanList = lean[lean.length - 1].value as readonly Diagnostic[];
  const hamza = mapList(tr.startState.field(stored).hamza, tr);
  const extra: TransactionSpec = {
    effects: [setLean.of(leanList), setDiagnosticsEffect.of([...leanList, ...hamza])],
    annotations: ours.of(true),
    sequential: true,
  };
  return [tr, extra];
});

const sameList = (a: readonly Diagnostic[], b: readonly Diagnostic[]) =>
  a.length === b.length && a.every((d, i) => d.from === b[i].from && d.to === b[i].to && d.message === b[i].message);

const checker = ViewPlugin.fromClass(class {
  timer: ReturnType<typeof setTimeout> | undefined;
  constructor(readonly view: EditorView) { this.schedule(0); }
  update(u: ViewUpdate) {
    if (u.docChanged || syntaxTree(u.state) !== syntaxTree(u.startState)) this.schedule(300);
  }
  schedule(ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.run(), ms);
  }
  run() {
    const state = this.view.state;
    const next = hamzaDiagnostics(state);
    const { lean, hamza } = state.field(stored);
    if (sameList(next, hamza)) return;
    const spec = setDiagnostics(state, [...lean, ...next]);
    const effects: StateEffect<unknown>[] = [setHamza.of(next)];
    if (spec.effects) effects.push(...([] as StateEffect<unknown>[]).concat(spec.effects));
    this.view.dispatch({ effects, annotations: ours.of(true) });
  }
  destroy() { clearTimeout(this.timer); }
});

/** The hamza check: warnings on names that differ only in hamza. */
export const hamzaCheck = [stored, mergeFilter, checker];
