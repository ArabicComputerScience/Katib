declare module "*.grammar.js" {
  import type { LRParser } from "@lezer/lr";
  export const parser: LRParser;
}
declare module "*.grammar.terms" {
  export const BlockComment: number, DocComment: number, Keyword: number, Tactic: number,
    ArabicKeyword: number, ArabicTactic: number;
}
