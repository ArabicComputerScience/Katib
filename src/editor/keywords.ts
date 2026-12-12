// Keyword lists used by the highlighter.
//
// The Arabic words come from the open project: Katib reads the atoms of its
// macro, syntax and notation declarations (see src/project/vocabulary.ts)
// and calls setProjectVocabulary. alburhan-keywords.json is only a fallback for
// a project that declares no Arabic syntax of its own.

import alburhan from "./alburhan-keywords.json";

export const leanKeywords = new Set([
  "theorem", "lemma", "def", "example", "abbrev", "instance", "structure",
  "class", "inductive", "where", "match", "with", "fun", "by", "have", "show",
  "from", "let", "in", "if", "then", "else", "do", "return", "for", "unless",
  "import", "open", "namespace", "section", "end", "variable", "universe",
  "at", "calc", "deriving", "extends", "mutual", "partial", "noncomputable",
  "private", "protected", "macro", "macro_rules", "syntax", "notation",
  "infix", "infixl", "infixr", "prefix", "postfix", "set_option",
  "attribute", "local", "scoped", "termination_by", "decreasing_by",
  "Type", "Prop", "Sort", "axiom", "opaque", "elab", "λ", "∀", "∃",
]);

export const leanTactics = new Set([
  "sorry", "rfl", "simp", "simp_all", "exact", "apply", "intro", "intros",
  "rw", "rewrite", "induction", "cases", "rcases", "obtain", "constructor",
  "omega", "decide", "trivial", "assumption", "contradiction", "exfalso",
  "unfold", "refine", "use", "exists", "left", "right", "specialize",
  "generalize", "subst", "linarith", "ring", "norm_num", "aesop", "first",
  "repeat", "try", "all_goals", "any_goals", "next", "case", "funext", "ext",
]);

// These sets are read by the grammar's tokenizer, so they are changed in
// place; the editor then asks CodeMirror to parse the open files again.
export const alburhanKeywords = new Set<string>(alburhan.keywords);
export const alburhanTactics = new Set<string>(alburhan.tactics);

/** Where the Arabic words in use come from. */
export let vocabularySource: "project" | "fallback" = "fallback";

/** Use the project's own words, or the fallback list when it declares none. */
export function setProjectVocabulary(words: { keywords: string[]; tactics: string[] } | null) {
  alburhanKeywords.clear();
  alburhanTactics.clear();
  const own = !!words && words.keywords.length + words.tactics.length > 0;
  for (const k of own ? words!.keywords : alburhan.keywords) alburhanKeywords.add(k);
  for (const k of own ? words!.tactics : alburhan.tactics) if (!alburhanKeywords.has(k)) alburhanTactics.add(k);
  vocabularySource = own ? "project" : "fallback";
}
