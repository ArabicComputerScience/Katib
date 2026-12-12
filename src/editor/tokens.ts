// External tokens for the AlBurhan grammar: nested block comments and
// keyword specialisation (the keyword lists live in keywords.ts, so they
// can later be generated from the AlBurhan library).

import { ExternalTokenizer, type Stack } from "@lezer/lr";
import {
  BlockComment, DocComment,
  Keyword, Tactic, ArabicKeyword, ArabicTactic,
} from "./alburhan.grammar.terms";
import { leanKeywords, leanTactics, alburhanKeywords, alburhanTactics } from "./keywords";

const SLASH = 47, DASH = 45, BANG = 33;

/** `/- ... -/` comments, which nest in Lean. `/--` and `/-!` are doc comments. */
export const blockComment = new ExternalTokenizer((input) => {
  if (input.next != SLASH || input.peek(1) != DASH) return;
  const third = input.peek(2);
  const doc = third == DASH || third == BANG;
  input.advance(2);
  let depth = 1;
  while (depth > 0 && input.next >= 0) {
    const c: number = input.next;
    if (c == SLASH && input.peek(1) == DASH) { depth++; input.advance(2); }
    else if (c == DASH && input.peek(1) == SLASH) { depth--; input.advance(2); }
    else input.advance();
  }
  input.acceptToken(doc ? DocComment : BlockComment);
});

export function latinKeyword(value: string, _stack: Stack) {
  if (leanKeywords.has(value)) return Keyword;
  if (leanTactics.has(value)) return Tactic;
  return -1;
}

export function arabicKeyword(value: string, _stack: Stack) {
  if (alburhanKeywords.has(value)) return ArabicKeyword;
  if (alburhanTactics.has(value)) return ArabicTactic;
  return -1;
}
