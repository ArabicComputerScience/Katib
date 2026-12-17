// Enter leaves a space at the end of the line it ends, in a right-to-left file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { insertNewlineAndIndent } from "@codemirror/commands";
import { endSpace, rtlCode } from "../../src/editor/bidi";

/** The text after pressing Enter at `|`, and where the caret is (`|`). */
function enter(text: string): string {
  const at = text.indexOf("|");
  let state = EditorState.create({ doc: text.replace("|", ""), selection: { anchor: at }, extensions: [rtlCode] });
  insertNewlineAndIndent({ state, dispatch: (tr) => { state = tr.state; } });
  const head = state.selection.main.head, doc = state.doc.toString();
  return doc.slice(0, head) + "|" + doc.slice(head);
}

test("Enter: a space at the end of the line, once", () => {
  assert.equal(enter("قيم 1 + 2|"), "قيم 1 + 2 \n|");
  assert.equal(enter("قيم 1 + 2 |"), "قيم 1 + 2 \n|");
  assert.equal(enter("عرف س =: 1|\nقيم س"), "عرف س =: 1 \n|\nقيم س");
  // in the middle of a line, before the part that moves down
  assert.equal(enter("قيم 1| + 2"), "قيم 1 \n|+ 2");
});

test("Enter: nothing added to an empty line, a paste, or a left-to-right file", () => {
  assert.equal(enter("قيم 1\n|"), "قيم 1\n\n|");
  let state = EditorState.create({ doc: "قيم 1", extensions: [rtlCode] });
  state = state.update({ changes: { from: 5, insert: "\nقيم 2" }, userEvent: "input.paste" }).state;
  assert.equal(state.doc.toString(), "قيم 1\nقيم 2");
  assert.equal(enter("theorem t : 1 = 1 := rfl|"), "theorem t : 1 = 1 := rfl\n|");
  assert.ok(endSpace);
});
