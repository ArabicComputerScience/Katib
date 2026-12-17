// Favourite symbols, in a window of their own (see layout.ts): click one to write it at the cursor.
// Beside each is how to type it with "\" (see editor/abbrev.ts). The user adds
// and removes symbols; the list is kept in localStorage ("katib.symbols").

import { ar } from "../i18n";
import { ARABIC_ALIASES, expand, provider } from "../editor/abbrev";
import { MIRRORED } from "../editor/bidi";

const KEY = "katib.symbols";
export const DEFAULT_SYMBOLS = ["↤", "<="];
const MAX_LENGTH = 24;

/** Every way to type `symbol` after "\": the aliases of AlBurhan first, then the shortest. */
export function shortcutsFor(symbol: string): string[] {
  const alias = (k: string) => (Object.keys(ARABIC_ALIASES).includes(k) ? 0 : 1);
  return Object.keys(provider.getSymbolsByAbbreviation())
    .filter((k) => expand(k)?.text === symbol)
    .sort((a, b) => alias(a) - alias(b) || a.length - b.length || a.localeCompare(b));
}

/** Signs of the keyboard itself (Latin or Arabic) need no "\". */
export function onKeyboard(symbol: string): boolean {
  return /^[\x20-\x7e\u060c\u061b\u061f\u0621-\u0652]+$/.test(symbol);
}

/** What the user typed in the "add" box: the symbol itself, or its shortcut (`\mf`).
 *  Null for an empty or too long text, or a shortcut that does not exist. */
export function readSymbol(typed: string): string | null {
  const text = typed.trim();
  if (!text || text.length > MAX_LENGTH) return null;
  if (text.startsWith("\\") && text.length > 1) return Object.keys(provider.getSymbolsByAbbreviation()).includes(text.slice(1)) ? expand(text.slice(1))!.text : null;
  return text;
}

export function loadSymbols(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (Array.isArray(saved)) return [...new Set(saved.filter((s): s is string => typeof s === "string" && !!s && s.length <= MAX_LENGTH))];
  } catch { /* unreadable: start again */ }
  return [...DEFAULT_SYMBOLS];
}

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = "") {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  return e;
}

/** The window. `insert` writes a symbol in the editor, the cursor `cursor` characters into it. */
export function symbolsPanel(insert: (text: string, cursor: number) => void): HTMLElement {
  let symbols = loadSymbols();
  const dom = h("aside", "symbols-panel");
  dom.setAttribute("aria-label", ar.symbols);
  const list = h("ul", "symbol-list");
  const form = h("form", "symbol-add");
  const input = h("input", "symbol-input");
  input.placeholder = ar.symbolPlaceholder;
  input.setAttribute("aria-label", ar.symbolPlaceholder);
  input.dir = "auto";
  input.autocomplete = "off";
  input.spellcheck = false;
  const add = h("button", "btn small", ar.symbolAdd);
  const problem = h("p", "symbol-problem");
  problem.setAttribute("role", "status");
  form.append(input, add);
  dom.append(list, form, problem, h("p", "muted symbol-hint", ar.symbolHint));

  const change = (next: string[]) => {
    symbols = next;
    try { localStorage.setItem(KEY, JSON.stringify(symbols)); } catch { /* private window: this visit only */ }
    render();
  };

  const render = () => list.replaceChildren(...symbols.map((symbol) => {
    const row = h("li", "symbol-row");
    const keys = shortcutsFor(symbol);
    const button = h("button", "btn symbol-btn");
    // An arrow is drawn as in Arabic code (editor/bidi.ts): mirrored, pointing at the result.
    button.append(MIRRORED.has(symbol) ? h("span", "symbol-mirrored", symbol) : symbol);
    button.type = "button";
    button.dir = "ltr";
    button.title = ar.symbolInsert(symbol);
    // The editor keeps the focus and its selection.
    button.onmousedown = (e) => e.preventDefault();
    button.onclick = () => insert(symbol, keys.length ? expand(keys[0])!.cursor : symbol.length);
    const how = h("span", "symbol-how");
    if (onKeyboard(symbol)) how.textContent = ar.symbolDirect;
    else if (!keys.length) how.textContent = ar.symbolNoShortcut;
    else {
      for (const k of keys.slice(0, 2)) {
        const kbd = h("kbd", "", "\\" + k);
        kbd.dir = "auto";
        how.append(kbd);
      }
      how.title = keys.map((k) => "\\" + k).join("   ");
    }
    const remove = h("button", "symbol-remove", "×");
    remove.type = "button";
    remove.title = ar.symbolRemove(symbol);
    remove.setAttribute("aria-label", remove.title);
    remove.onclick = () => change(symbols.filter((s) => s !== symbol));
    row.append(button, how, remove);
    return row;
  }));

  input.oninput = () => { problem.textContent = ""; };
  form.onsubmit = (e) => {
    e.preventDefault();
    const symbol = readSymbol(input.value);
    if (symbol === null) { problem.textContent = input.value.trim() ? ar.symbolBad : ""; input.focus(); return; }
    if (symbols.includes(symbol)) problem.textContent = ar.symbolThere;
    else change([...symbols, symbol]);
    input.value = "";
    input.focus();
  };
  render();
  return dom;
}
