// "Open a project": a window that walks the folders of the computer (or, in
// Docker, the folders under /projects and the computer's shared drives) through the server, since a web page
// cannot read folder paths itself. Lake projects and folders with AlBurhan
// files are marked. Opening a folder opens the Lake project that holds it;
// opening a .lean or .brhn file opens its project and that file.

import type { FolderListing, FolderEntry } from "../host";
import { ar } from "../i18n";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}


export interface PickerOptions {
  browse(path?: string): Promise<FolderListing>;
  /** Where to start (the folder that holds the open project, say). */
  start?: string;
  /** Projects opened before, newest first. */
  recent: string[];
}

/** Resolves with the path of the chosen folder or file, or null when cancelled. */
export function pickProject(opts: PickerOptions): Promise<string | null> {
  document.querySelector(".picker-dialog")?.remove();
  return new Promise((resolve) => {
    const dialog = el("div", "graph-dialog picker-dialog");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-label", ar.pickerTitle);
    const box = el("div", "graph-box picker-box");
    const head = el("div", "graph-head");
    const close = el("button", "btn", ar.close);
    head.append(el("h2", "", ar.pickerTitle), close);

    const bar = el("form", "picker-bar");
    const up = el("button", "btn small picker-up", "↑ " + ar.pickerUp);
    up.type = "button";
    const input = el("input", "ask-input picker-path");
    input.dir = "ltr";
    input.spellcheck = false;
    input.placeholder = ar.pickerPathHint;
    input.setAttribute("aria-label", ar.pickerPathHint);
    const go = el("button", "btn small", ar.pickerGo);
    go.type = "submit";
    bar.append(up, input, go);

    const places = el("div", "picker-places");
    const list = el("ul", "picker-list");
    list.setAttribute("role", "listbox");
    const status = el("p", "muted picker-status");
    const foot = el("div", "preview-foot");
    const open = el("button", "btn primary picker-open", ar.pickerOpenThis);
    const cancel = el("button", "btn", ar.cancel);
    foot.append(open, cancel, el("span", "picker-hint muted", ar.pickerHint));
    box.append(head, bar, places, list, status, foot);
    dialog.append(box);
    document.body.append(dialog);
    // Take the keyboard at once: the folder list may take a moment to load, and
    // Escape pressed meanwhile must close this window, not reach the editor.
    dialog.tabIndex = -1;
    dialog.focus();

    let current: FolderListing | null = null;
    let selected: FolderEntry | null = null;
    const done = (v: string | null) => { dialog.remove(); resolve(v); };

    const describe = () => {
      if (!current) return;
      const target = selected ?? null;
      if (target?.kind === "file") {
        status.textContent = ar.pickerFileNote(target.name);
        open.textContent = ar.pickerOpenFile;
      } else if (target) {
        status.textContent = target.lake ? ar.pickerLakeNote : ar.pickerInsideNote;
        open.textContent = ar.pickerOpenSelected;
      } else {
        status.textContent = current.lake ? ar.pickerLakeNote : ar.pickerInsideNote;
        open.textContent = ar.pickerOpenThis;
      }
    };

    const select = (entry: FolderEntry | null, row?: HTMLElement) => {
      selected = entry;
      for (const r of list.querySelectorAll(".picker-row")) r.classList.toggle("selected", r === row);
      describe();
    };

    const show = async (path?: string) => {
      list.replaceChildren(el("li", "muted picker-loading", ar.loading));
      let listing: FolderListing;
      try { listing = await opts.browse(path); }
      catch (e) {
        list.replaceChildren(el("li", "picker-error", ar.pickerFailed + ": " + String((e as Error).message ?? e)));
        return;
      }
      current = listing;
      selected = null;
      input.value = listing.shown ?? listing.path;
      up.disabled = !listing.parent;
      list.replaceChildren();
      if (!listing.entries.length) list.append(el("li", "muted picker-empty", ar.pickerEmpty));
      for (const entry of listing.entries) {
        const li = el("li", "picker-row " + entry.kind + (entry.lake ? " lake" : ""));
        li.setAttribute("role", "option");
        li.tabIndex = 0;
        li.dataset.path = entry.path;
        li.title = entry.shown ?? entry.path;
        li.append(el("span", "picker-icon", entry.kind === "dir" ? (entry.lake ? "◆" : "▸") : "≡"));
        const name = el("bdi", "picker-name", entry.name);
        name.setAttribute("dir", "auto");
        li.append(name);
        if (entry.lake) li.append(el("span", "picker-badge lake", ar.pickerLakeBadge));
        if (entry.alburhan || entry.name.endsWith(".brhn")) li.append(el("span", "picker-badge alburhan", ar.pickerAlBurhanBadge));
        // One click selects, a double click (or Enter) goes in a folder or opens a file.
        li.onclick = () => select(entry, li);
        li.ondblclick = () => (entry.kind === "dir" ? void show(entry.path) : done(entry.path));
        li.onkeydown = (e) => {
          if (e.key === "Enter") { e.preventDefault(); li.ondblclick!(new MouseEvent("dblclick")); }
          else if (e.key === " ") { e.preventDefault(); select(entry, li); }
          else if (e.key === "ArrowDown") { e.preventDefault(); (li.nextElementSibling as HTMLElement | null)?.focus(); }
          else if (e.key === "ArrowUp") { e.preventDefault(); (li.previousElementSibling as HTMLElement | null)?.focus(); }
          else if (e.key === "Backspace" && current?.parent) { e.preventDefault(); void show(current.parent); }
        };
        list.append(li);
      }
      places.replaceChildren();
      const chips: { name: string; path: string; shown?: string; cls: string }[] = [
        ...listing.places.map((p) => ({ ...p, cls: "place" })),
        ...opts.recent.slice(0, 6).map((p) => ({ name: p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || p, path: p, cls: "recent" })),
      ];
      for (const c of chips) {
        const b = el("button", "btn small picker-chip " + c.cls);
        b.type = "button";
        b.append(c.cls === "recent" ? el("span", "picker-chip-kind", "★ ") : el("span", "picker-chip-kind", ""));
        const n = el("bdi", "", c.name);
        n.setAttribute("dir", "auto");
        b.append(n);
        b.title = c.shown ?? c.path;
        // A recent project opens at once; a place is browsed.
        b.onclick = () => (c.cls === "recent" ? done(c.path) : void show(c.path));
        places.append(b);
      }
      describe();
      (list.querySelector(".picker-row") as HTMLElement | null)?.focus();
    };

    up.onclick = () => { if (current?.parent) void show(current.parent); };
    bar.onsubmit = (e) => { e.preventDefault(); const v = input.value.trim(); if (v) void show(v); };
    open.onclick = () => {
      const p = selected?.path ?? current?.path;
      if (p) done(p);
    };
    cancel.onclick = () => done(null);
    close.onclick = () => done(null);
    dialog.addEventListener("click", (e) => { if (e.target === dialog) done(null); });
    dialog.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); done(null); } });
    void show(opts.start);
  });
}

