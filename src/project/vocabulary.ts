// AlBurhan's Arabic words, learned from the project itself.
//
// AlBurhan is written as Lean macros, syntax and notation declarations, e.g.
//
//   macro "عرف " n:ident " := " v:term : command => `(def $n := $v)
//   syntax "بالانعكاس" : tactic
//   notation:50 a " يساوي " b => a = b
//
// Every quoted atom in such a declaration is a word of the language, and so
// is every `arSym "…"` (or `symbol "…"`) in a parser registered with
// `@[term_parser]`, `@[tactic_parser]`… (AlBurhan writes `و` and `أو` that way). Katib
// reads them from the open project (and its Lake packages), so when a term
// changes in the language, the editor follows on the next load or save,
// with no list to edit by hand. Words declared for the `tactic` category are
// coloured as tactics, every other word as a keyword.
//
// AlBurhan also has a table with an Arabic word for every word of Lean
// (AlBurhan/Words.lean), as text with one word on each line:
//
//   def keywordWords : String := "
//   صنف = class
//   مثيل = instance
//   "
//
// `keywordWords` holds keywords and `tacticWords` tactics.

const ARABIC = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;
/** One Arabic word as the editor's grammar reads it (an ArabicIdent). */
const ARABIC_WORD = /^[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿_][؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿_0-9٠-٩'!?]*$/;

const DECL = /^[ \t]*(?:@\[[^\]]*\][ \t]*)?(?:(?:scoped|local|private|protected)[ \t]+)*(syntax|macro|notation|infixl|infixr|infix|prefix|postfix|elab|declare_syntax_cat|binder_predicate|syntax_cat)\b/;
/** A parser written by hand and registered for a category, as AlBurhan does for `و` and `أو`:
 *  `@[term_parser] def arAnd := trailing_parser:35:35 arSym "و" >> termParser 36`. */
const PARSER_DECL = /^[ \t]*@\[[ \t]*(?:scoped[ \t]+)?(\w+)_parser\b[^\]]*\][ \t]*(?:(?:private|protected|partial|noncomputable)[ \t]+)*def\b/;
/** Where a hand-written parser names its words: `arSym "و"`, `symbol "x"`, `nonReservedSymbol "x"`. */
const PARSER_ATOM = /(?:\barSym|\bsymbol|\bnonReservedSymbol|&)[ \t]*"((?:[^"\\\n]|\\.)*)"/g;

/** A table of words, as in AlBurhan/Words.lean (see above). */
const TABLE = /^def (keyword|tactic)Words : String := "\r?\n([^"]*)"/gm;

export interface Vocabulary {
  keywords: string[];
  tactics: string[];
  /** Where each word was declared: word -> "File.lean:line". */
  origin: Record<string, string>;
}

/** Remove comments but keep line breaks and offsets roughly in place. */
function stripComments(text: string): string {
  let out = "", i = 0, depth = 0, inString = false;
  while (i < text.length) {
    const c = text[i];
    if (depth > 0) {
      if (text.startsWith("/-", i)) { depth++; i += 2; out += "  "; }
      else if (text.startsWith("-/", i)) { depth--; i += 2; out += "  "; }
      else { out += c === "\n" ? "\n" : " "; i++; }
    } else if (inString) {
      if (c === "\\" && i + 1 < text.length) { out += text.slice(i, i + 2); i += 2; continue; }
      if (c === '"' || c === "\n") inString = false;
      out += c; i++;
    } else if (c === '"') { inString = true; out += c; i++; }
    else if (text.startsWith("--", i)) { while (i < text.length && text[i] !== "\n") { out += " "; i++; } }
    else if (text.startsWith("/-", i)) { depth = 1; out += "  "; i += 2; }
    else { out += c; i++; }
  }
  return out;
}

/** The quoted atoms of one declaration (the part before `=>` or `:=` for macros and notation). */
function atomsOf(decl: string, kind: string): string[] {
  let head = decl;
  // The right-hand side of a macro or notation is Lean code, not new syntax.
  if (kind !== "syntax" && kind !== "declare_syntax_cat" && kind !== "syntax_cat") {
    const arrow = blankStrings(head).search(/=>|:=/);
    if (arrow >= 0) head = head.slice(0, arrow);
  }
  const out: string[] = [];
  for (const m of head.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)) out.push(m[1]);
  // `&"word"` is a non-reserved atom: still a word of the language.
  return out;
}

/** Same text with the inside of "strings" replaced by spaces (same length). */
function blankStrings(s: string): string {
  return s.replace(/"((?:[^"\\\n]|\\.)*)"/g, (q) => '"' + " ".repeat(q.length - 2) + '"');
}

/** Words of one atom: "مبرهنة " -> ["مبرهنة"], "اذا كان" -> ["اذا", "كان"]. */
function wordsOf(atom: string): string[] {
  return atom.split(/\s+/).map((w) => w.trim()).filter((w) => w && ARABIC.test(w) && ARABIC_WORD.test(w));
}

/** The category a declaration adds to: the word after the last top-level `:` before `=>`. */
function categoryOf(decl: string, kind: string): string {
  if (kind === "notation" || kind.startsWith("infix") || kind === "prefix" || kind === "postfix") return "term";
  const plain = blankStrings(decl);
  const arrow = plain.search(/=>|:=/);
  const head = arrow >= 0 ? plain.slice(0, arrow) : plain;
  const m = head.match(/:\s*([A-Za-z_][\w.]*)\s*$/);
  return m ? m[1] : "term";
}

/** Read the words declared in one file. */
export function wordsInFile(text: string, fileName = ""): { keywords: Map<string, string>; tactics: Map<string, string> } {
  const keywords = new Map<string, string>(), tactics = new Map<string, string>();
  if (!text.includes('"') || !ARABIC.test(text)) return { keywords, tactics };
  for (const t of text.matchAll(TABLE)) {
    const first = text.slice(0, t.index).split("\n").length;
    t[2].split("\n").forEach((line, k) => {
      const w = /^(\S+) = \S/.exec(line)?.[1];
      if (!w || !ARABIC_WORD.test(w)) return;
      const words = t[1] === "tactic" ? tactics : keywords;
      if (!words.has(w)) words.set(w, `${fileName}:${first + 1 + k}`);
    });
  }
  const lines = stripComments(text).split("\n");
  for (let i = 0; i < lines.length; i++) {
    const m = DECL.exec(lines[i]);
    const p = m ? null : PARSER_DECL.exec(lines[i]);
    if (!m && !p) continue;
    // A declaration goes on until the next line that starts at column 0
    // (Lean's own layout for commands); `macro_rules` bodies are skipped.
    let decl = lines[i];
    let j = i + 1;
    while (j < lines.length && (lines[j] === "" || /^[ \t]/.test(lines[j]))) { decl += "\n" + lines[j]; j++; }
    if (p) {
      for (const a of decl.matchAll(PARSER_ATOM)) for (const w of wordsOf(a[1])) {
        const where = `${fileName}:${i + 1}`;
        if (p[1] === "tactic") { if (!tactics.has(w)) tactics.set(w, where); }
        else if (!keywords.has(w)) keywords.set(w, where);
      }
      i = j - 1;
      continue;
    }
    const kind = m![1];
    // Options such as `(name := x)` or `(priority := high)` are not part of the syntax.
    decl = decl.replace(/\((?:name|priority|kind)\s*:=[^()"]*\)/g, (o) => " ".repeat(o.length));
    // `tactic`, or a category of tactic words (arabic_tactic_word in the example project).
    const tactic = /tactic/.test(categoryOf(decl, kind));
    for (const atom of atomsOf(decl, kind)) {
      for (const w of wordsOf(atom)) {
        const where = `${fileName}:${i + 1}`;
        if (tactic) { if (!tactics.has(w)) tactics.set(w, where); }
        else if (!keywords.has(w)) keywords.set(w, where);
      }
    }
    i = j - 1;
  }
  return { keywords, tactics };
}

/** Collect the words of a whole project. `files` maps a path to its text. */
export function learnVocabulary(files: Map<string, string>): Vocabulary {
  const keywords = new Map<string, string>(), tactics = new Map<string, string>();
  for (const [name, text] of [...files].sort(([a], [b]) => a.localeCompare(b))) {
    const w = wordsInFile(text, name);
    for (const [k, v] of w.keywords) if (!keywords.has(k)) keywords.set(k, v);
    for (const [k, v] of w.tactics) if (!tactics.has(k)) tactics.set(k, v);
  }
  // A word used both ways is shown as a keyword.
  for (const k of keywords.keys()) tactics.delete(k);
  const origin: Record<string, string> = {};
  for (const [k, v] of [...keywords, ...tactics]) origin[k] = v;
  return { keywords: [...keywords.keys()].sort(), tactics: [...tactics.keys()].sort(), origin };
}
