// The AlBurhan language for CodeMirror: parser, highlighting, folding and
// bracket matching, all from one Lezer grammar.

import { LRLanguage, LanguageSupport, foldNodeProp, foldInside, indentNodeProp,
  HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { styleTags, tags as t } from "@lezer/highlight";
import { parser } from "./alburhan.grammar.js";

export const alburhanLanguage = LRLanguage.define({
  name: "alburhan",
  parser: parser.configure({
    props: [
      styleTags({
        "Keyword ArabicKeyword HashCommand": t.keyword,
        "Tactic ArabicTactic": t.controlKeyword,
        "Identifier ArabicIdent": t.variableName,
        QuotedIdent: t.special(t.variableName),
        Number: t.number,
        String: t.string,
        Char: t.character,
        LineComment: t.lineComment,
        BlockComment: t.blockComment,
        DocComment: t.docComment,
        Operator: t.operator,
        MathSymbol: t.special(t.operator),
        Punct: t.separator,
        "( )": t.paren,
        "[ ]": t.squareBracket,
        "{ } ⦃ ⦄": t.brace,
        "⟨ ⟩": t.angleBracket,
      }),
      foldNodeProp.add({
        "Paren Brack Brace Angle StrictBrace": foldInside,
        "BlockComment DocComment": (node) => ({ from: node.from + 2, to: node.to - 2 }),
      }),
      indentNodeProp.add({
        "Paren Brack Brace Angle StrictBrace": (cx) => cx.baseIndent + cx.unit,
      }),
    ],
  }),
  languageData: {
    commentTokens: { line: "--", block: { open: "/-", close: "-/" } },
    closeBrackets: { brackets: ["(", "[", "{", "⟨", "⦃", "\"", "«"] },
  },
});

// Colours readable for Arabic and Latin. They are CSS variables (style.css),
// so night mode and high contrast change the code too.
export const alburhanHighlight = HighlightStyle.define([
  { tag: t.keyword, color: "var(--syn-keyword)", fontWeight: "bold" },
  { tag: t.controlKeyword, color: "var(--syn-control)" },
  { tag: t.special(t.variableName), color: "var(--syn-special)" },
  { tag: t.variableName, color: "var(--syn-name)" },
  { tag: t.number, color: "var(--syn-number)" },
  { tag: [t.string, t.character], color: "var(--syn-string)" },
  { tag: [t.lineComment, t.blockComment], color: "var(--syn-comment)", fontStyle: "italic" },
  { tag: t.docComment, color: "var(--syn-doc)", fontStyle: "italic" },
  { tag: t.operator, color: "var(--syn-operator)" },
  { tag: t.special(t.operator), color: "var(--syn-operator-2)", fontWeight: "bold" },
  { tag: [t.paren, t.squareBracket, t.brace, t.angleBracket], color: "var(--syn-bracket)" },
]);

export function alburhan() {
  return new LanguageSupport(alburhanLanguage, [syntaxHighlighting(alburhanHighlight)]);
}
