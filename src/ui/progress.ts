// Lean's checking progress ($/lean/fileProgress) drawn as a bar in the
// gutter, on the right-hand side in a right-to-left editor.

import { StateField, StateEffect, RangeSet } from "@codemirror/state";
import { gutter, GutterMarker, EditorView } from "@codemirror/view";

export const setProcessing = StateEffect.define<Array<{ from: number; to: number }>>();

class ProcessingMarker extends GutterMarker {
  elementClass = "cm-processing";
  toDOM() { return document.createElement("span"); }
}
const marker = new ProcessingMarker();

const processingField = StateField.define<RangeSet<GutterMarker>>({
  create: () => RangeSet.empty,
  update(set, tr) {
    set = set.map(tr.changes);
    for (const e of tr.effects) if (e.is(setProcessing)) {
      const doc = tr.state.doc;
      const ranges: ReturnType<typeof marker.range>[] = [];
      for (const r of e.value) {
        const first = doc.lineAt(Math.min(r.from, doc.length)).number;
        const last = doc.lineAt(Math.min(r.to, doc.length)).number;
        for (let n = first; n <= last; n++) ranges.push(marker.range(doc.line(n).from));
      }
      set = RangeSet.of(ranges, true);
    }
    return set;
  },
});

export const progressGutter = [
  processingField,
  gutter({
    class: "cm-progress-gutter",
    markers: (view: EditorView) => view.state.field(processingField),
    initialSpacer: () => marker,
  }),
];
