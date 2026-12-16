// What `قيم` prints, laid out as the code is: in a right-to-left file the list
// `[1, 2, 3]` has its 1 on the right in the code (see editor/bidi.ts), so its
// result has too. Brackets and commas follow the line; what is between them (a
// number, a Latin word or type, a string) keeps its own direction.
// Sentences, such as Lean's English messages, are not values and stay as they are.

const ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const LETTER = /\p{L}/u;
/** A string, a bracket or separator (the `:` of a type, not of `:=`), or text between them. */
const PIECE = /"(?:[^"\\]|\\.)*"|#?[[\](){}⟨⟩]|[,،;؛]|:(?!=)|(?:[^"[\](){}⟨⟩,،;؛:#]|:=|#(?![[])|")+?(?=$|["[\](){}⟨⟩,،;؛:#])/gu;

export interface Piece { text: string; dir?: "ltr" | "auto" }
/** A line of a message; `value` lines are laid out right to left. */
export interface ResultLine { value: boolean; pieces: Piece[] }

function startsValue(line: string): boolean {
  const s = line.trim();
  if (!s) return false;
  if (!LETTER.test(s) || !/\s/.test(s) || /^#?\[/.test(s)) return true;
  return s.startsWith("(") && !/ : |=>|→|↦|∀/.test(s); // a pair, not a term with its type
}

export function layoutResult(message: string): ResultLine[] {
  let depth = 0; // open brackets of a value that goes on to the next line
  return message.split("\n").map((line) => {
    if (depth <= 0 && !startsValue(line)) return { value: false, pieces: [{ text: line }] };
    const pieces: Piece[] = [];
    const add = (text: string, dir?: Piece["dir"]) => { if (text) pieces.push(dir ? { text, dir } : { text }); };
    let at = 0;
    depth = Math.max(depth, 0);
    for (const m of line.matchAll(PIECE)) {
      add(line.slice(at, m.index));
      at = m.index! + m[0].length;
      if (/^#?[[({⟨]$/.test(m[0])) depth++;
      else if (/^[\])}⟩]$/.test(m[0])) depth--;
      if (/^(?:#?[[\](){}⟨⟩]|[,،;؛:])$/.test(m[0])) { add(m[0]); continue; }
      const word = m[0].trim(), start = m[0].indexOf(word);
      if (!word) { add(m[0]); continue; }
      add(m[0].slice(0, start));
      add(word, ARABIC.test(word) ? "auto" : "ltr");
      add(m[0].slice(start + word.length));
    }
    add(line.slice(at));
    return { value: true, pieces };
  });
}
