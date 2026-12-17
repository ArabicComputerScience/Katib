// Backslash math input, as in Lean's VS Code extension: typing \lambda,
// \forall, \to, \N or \l becomes λ ∀ → ℕ ←.
//
// The abbreviation table and the matching rules come from Lean's own
// @leanprover/unicode-input package (Apache-2.0); this file only wires it
// into CodeMirror. AlBurhan adds Arabic aliases on top (see ARABIC_ALIASES).
//
// Behaviour:
//  * The pending abbreviation is underlined.
//  * It is replaced as soon as it is complete and unambiguous, or when you
//    type a character that cannot continue it (that character is kept),
//    or press Tab, Enter or move the cursor away. Escape cancels.
//  * A completion list after "\" shows matching abbreviations.

import { AbbreviationProvider } from "@leanprover/unicode-input";
import { EditorView, Decoration, ViewPlugin, keymap, type ViewUpdate } from "@codemirror/view";
import { StateField, StateEffect, Prec, type EditorState, type Transaction } from "@codemirror/state";
import { acceptCompletion, completionStatus, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete";

/** Arabic-friendly aliases, editable by the user later. */
export const ARABIC_ALIASES: Record<string, string> = {
  "لكل": "∀",
  "يوجد": "∃",
  "دالة": "λ",
  "طبيعي": "ℕ",
  "صحيح": "ℤ",
  "نسبي": "ℚ",
  "حقيقي": "ℝ",
  "يستلزم": "→",
  "يكافئ": "↔",
  "و": "∧",
  "أو": "∨",
  "ليس": "¬",
  "ينتمي": "∈",
  "أصغر": "≤",
  "أكبر": "≥",
  "لايساوي": "≠",
  "إذن": "⊢",
  // AlBurhan's own arrows (its .vscode/settings.json): `عدد ⟵ نص` is a function
  // type read right to left (from عدد to نص), and `دالة س ↤ س + 1` a function.
  "from": "⟵",
  "mf": "↤",
};

export const provider = new AbbreviationProvider({
  abbreviationCharacter: "\\",
  customTranslations: ARABIC_ALIASES,
  eagerReplacementEnabled: true,
});

const table = provider.getSymbolsByAbbreviation();
const keys = Object.keys(table).sort();

function hasPrefix(prefix: string): boolean {
  // Binary search for the first key >= prefix.
  let lo = 0, hi = keys.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (keys[mid] < prefix) lo = mid + 1; else hi = mid;
  }
  return lo < keys.length && keys[lo].startsWith(prefix);
}

function isCompleteAndUnique(abbrev: string): boolean {
  if (!(abbrev in table)) return false;
  let count = 0;
  for (const k of keys) if (k.startsWith(abbrev) && ++count > 1) return false;
  return true;
}

/** Text to insert for an abbreviation, and where the cursor goes inside it. */
export function expand(abbrev: string): { text: string; cursor: number } | null {
  const raw = provider.getReplacementText(abbrev);
  if (raw === undefined) return null;
  const at = raw.indexOf("$CURSOR");
  if (at < 0) return { text: raw, cursor: raw.length };
  return { text: raw.replace("$CURSOR", ""), cursor: at };
}

const setActive = StateEffect.define<number | null>();

/** Position of the "\" that starts the abbreviation being typed, or null. */
export const activeAbbrev = StateField.define<number | null>({
  create: () => null,
  update(value, tr: Transaction) {
    for (const e of tr.effects) if (e.is(setActive)) return e.value;
    if (value !== null) value = tr.changes.mapPos(value, 1);
    const head = tr.state.selection.main.head;
    if (value === null) {
      // A "\" typed at the cursor starts a new abbreviation.
      if (tr.isUserEvent("input.type") && tr.docChanged) {
        let started: number | null = null;
        tr.changes.iterChanges((_fa, _ta, fromB, _tb, inserted) => {
          if (inserted.toString() === "\\" && fromB + 1 === head) started = fromB;
        });
        return started;
      }
      return null;
    }
    if (tr.state.doc.sliceString(value, value + 1) !== "\\") return null;
    if (head <= value || head - value > 40 || !tr.state.selection.main.empty) return null;
    if (/\s/.test(tr.state.doc.sliceString(value + 1, head))) return null;
    return value;
  },
});

/** True while a backslash abbreviation is being typed. Other completion
 *  sources stay quiet then: a late answer from Lean would rebuild the list
 *  and lose the option chosen with the arrow keys. */
export function typingAbbreviation(state: EditorState): boolean {
  return pending(state) !== null;
}

function pending(state: EditorState): { start: number; abbrev: string } | null {
  const start = state.field(activeAbbrev, false);
  if (start === null || start === undefined) return null;
  return { start, abbrev: state.doc.sliceString(start + 1, state.selection.main.head) };
}

/** Replace the pending abbreviation; `after` is typed right after it. */
function replace(view: EditorView, after = ""): boolean {
  const p = pending(view.state);
  if (!p) return false;
  const head = view.state.selection.main.head;
  const exp = expand(p.abbrev);
  if (!exp) {
    view.dispatch({ effects: setActive.of(null) });
    return false;
  }
  const insert = exp.text + after;
  const restart = after === "\\" ? p.start + insert.length - 1 : null;
  view.dispatch({
    changes: { from: p.start, to: head, insert },
    selection: { anchor: p.start + (after ? insert.length : exp.cursor) },
    effects: setActive.of(restart),
    userEvent: "input.abbreviation",
  });
  return true;
}

const inputHandler = EditorView.inputHandler.of((view, from, to, text) => {
  const p = pending(view.state);
  if (!p || from !== to || from !== view.state.selection.main.head) return false;
  if (text === "\\" && p.abbrev === "") {
    // "\\" gives a literal backslash.
    view.dispatch({ effects: setActive.of(null) });
    return false;
  }
  if (hasPrefix(p.abbrev + text)) return false; // still a valid abbreviation
  if (p.abbrev === "") return false;
  return replace(view, text);
});

const underline = Decoration.mark({ class: "cm-abbrev-pending" });

const abbrevPlugin = ViewPlugin.fromClass(class {
  constructor(readonly view: EditorView) {}
  update(u: ViewUpdate) {
    const before = u.startState.field(activeAbbrev, false);
    const now = u.state.field(activeAbbrev, false);
    const p = pending(u.state);
    if (p && u.docChanged && p.abbrev && isCompleteAndUnique(p.abbrev)) {
      // Eager replacement once there is only one possible symbol.
      queueMicrotask(() => replace(this.view));
    } else if (before != null && now == null && !u.transactions.some((tr) => tr.effects.some((e) => e.is(setActive)))) {
      // The cursor left the abbreviation: replace what was typed.
      const start = u.changes.mapPos(before, 1);
      const oldHead = u.startState.selection.main.head;
      const abbrev = u.startState.doc.sliceString(before + 1, oldHead);
      const end = u.changes.mapPos(oldHead, 1);
      const exp = abbrev && expand(abbrev);
      if (exp && u.state.doc.sliceString(start, end) === "\\" + abbrev) {
        queueMicrotask(() => this.view.dispatch({
          changes: { from: start, to: end, insert: exp.text },
          userEvent: "input.abbreviation",
        }));
      }
    }
  }
}, {
  decorations: (plugin) => {
    const p = pending(plugin.view.state);
    if (!p) return Decoration.none;
    const head = plugin.view.state.selection.main.head;
    return Decoration.set(head > p.start ? [underline.range(p.start, head)] : []);
  },
});

const abbrevKeys = Prec.highest(keymap.of([
  // Tab takes the option chosen in the list, like Enter; with no list, the
  // abbreviation as typed.
  { key: "Tab", run: (view) =>
    (completionStatus(view.state) === "active" && acceptCompletion(view)) || replace(view) },
  { key: "Enter", run: (view) => {
    if (completionStatus(view.state) === "active") return false;
    replace(view);
    return false;
  } },
  { key: "Escape", run: (view) => {
    if (view.state.field(activeAbbrev, false) == null) return false;
    view.dispatch({ effects: setActive.of(null) });
    return true;
  } },
]));

/** Completion list of abbreviations while one is being typed. */
export function abbrevCompletions(ctx: CompletionContext): CompletionResult | null {
  const p = pending(ctx.state);
  if (!p) return null;
  const matches = keys.filter((k) => k.startsWith(p.abbrev) && !table[k].includes("$CURSOR"))
    .sort((a, b) => a.length - b.length || a.localeCompare(b))
    .slice(0, 60);
  if (!matches.length) return null;
  return {
    from: p.start,
    to: ctx.pos,
    filter: false,
    options: matches.map((k, i) => ({
      label: "\\" + k,
      detail: table[k],
      boost: -i,
      apply: (view: EditorView, _c: unknown, from: number, to: number) => {
        view.dispatch({
          changes: { from, to, insert: table[k] },
          selection: { anchor: from + table[k].length },
          effects: setActive.of(null),
        });
      },
    })),
  };
}

export const abbreviations = [activeAbbrev, inputHandler, abbrevPlugin, abbrevKeys];
