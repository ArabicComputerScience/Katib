// A window that shows what a change across files will do, line by line,
// before anything is written. Used for renaming files (import lines) and
// renaming names (every use).

import { ar } from "../i18n";

export interface PreviewFile {
  file: string;
  lines: { line: number; before: string; after: string }[];
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Resolves true when the user presses Apply, false otherwise. */
export function showPreview(title: string, note: string, files: PreviewFile[], applyLabel = ar.apply): Promise<boolean> {
  document.querySelector(".preview-dialog")?.remove();
  return new Promise((resolve) => {
    const dialog = el("div", "graph-dialog preview-dialog");
    dialog.setAttribute("role", "dialog");
    const box = el("div", "graph-box");
    const head = el("div", "graph-head");
    head.append(el("h2", "", title));
    const body = el("div", "preview-body");
    if (note) body.append(el("p", "muted", note));
    let shown = 0;
    for (const f of files) {
      const h = el("h3", "preview-file");
      const name = el("bdi", "", f.file);
      name.setAttribute("dir", "auto");
      h.append(name, el("span", "muted", " · " + ar.placesCount(f.lines.length)));
      body.append(h);
      for (const l of f.lines) {
        if (shown++ > 300) break;
        const row = el("div", "preview-row");
        const num = el("span", "preview-line", String(l.line));
        const before = el("pre", "preview-before", l.before);
        const after = el("pre", "preview-after", l.after);
        for (const p of [before, after]) p.setAttribute("dir", "auto");
        row.append(num, before, after);
        body.append(row);
      }
    }
    const foot = el("div", "preview-foot");
    const apply = el("button", "btn primary preview-apply", applyLabel);
    const cancel = el("button", "btn preview-cancel", ar.cancel);
    foot.append(apply, cancel);
    box.append(head, body, foot);
    dialog.append(box);
    document.body.append(dialog);
    const done = (ok: boolean) => { dialog.remove(); resolve(ok); };
    apply.onclick = () => done(true);
    cancel.onclick = () => done(false);
    dialog.addEventListener("click", (e) => { if (e.target === dialog) done(false); });
    dialog.addEventListener("keydown", (e) => { if (e.key === "Escape") done(false); });
    apply.focus();
  });
}

/** A one-line question with a text box (rename, new file), as a small window. */
export function askText(title: string, hint: string, value: string, okLabel = ar.apply): Promise<string | null> {
  document.querySelector(".ask-dialog")?.remove();
  return new Promise((resolve) => {
    const dialog = el("div", "graph-dialog ask-dialog");
    dialog.setAttribute("role", "dialog");
    const box = el("form", "graph-box ask-box");
    box.append(el("h2", "", title));
    if (hint) box.append(el("p", "muted", hint));
    const input = el("input", "ask-input");
    input.value = value;
    input.dir = "auto";
    input.spellcheck = false;
    const foot = el("div", "preview-foot");
    const ok = el("button", "btn primary", okLabel);
    ok.type = "submit";
    const cancel = el("button", "btn", ar.cancel);
    cancel.type = "button";
    foot.append(ok, cancel);
    box.append(input, foot);
    dialog.append(box);
    document.body.append(dialog);
    const done = (v: string | null) => { dialog.remove(); resolve(v); };
    box.onsubmit = (e) => { e.preventDefault(); done(input.value); };
    cancel.onclick = () => done(null);
    dialog.addEventListener("keydown", (e) => { if (e.key === "Escape") done(null); });
    input.focus();
    // Select the name without its extension, as file managers do.
    const slash = value.lastIndexOf("/") + 1, dot = value.lastIndexOf(".");
    input.setSelectionRange(slash, dot > slash ? dot : value.length);
  });
}

/** A yes/no question as a small window (Delete…). */
export function askYes(title: string, text: string, yesLabel: string, danger = false): Promise<boolean> {
  return new Promise((resolve) => {
    const dialog = el("div", "graph-dialog ask-dialog");
    dialog.setAttribute("role", "dialog");
    const box = el("div", "graph-box ask-box");
    box.append(el("h2", "", title));
    for (const line of text.split("\n")) box.append(el("p", "ask-text", line));
    const foot = el("div", "preview-foot");
    const yes = el("button", "btn " + (danger ? "danger" : "primary"), yesLabel);
    const no = el("button", "btn", ar.cancel);
    foot.append(yes, no);
    box.append(foot);
    dialog.append(box);
    document.body.append(dialog);
    const done = (v: boolean) => { dialog.remove(); resolve(v); };
    yes.onclick = () => done(true);
    no.onclick = () => done(false);
    dialog.addEventListener("keydown", (e) => { if (e.key === "Escape") done(false); });
    no.focus();
  });
}
