// Keyword lists used by the highlighter.
//
// The Arabic lists are PLACEHOLDERS: the plan is to generate them from the
// Burhan library's notation and macro files at build time, so the editor
// never drifts from the language. Edit burhan-keywords.json until then.

import burhan from "./burhan-keywords.json";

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

export const burhanKeywords = new Set<string>(burhan.keywords);
export const burhanTactics = new Set<string>(burhan.tactics);
