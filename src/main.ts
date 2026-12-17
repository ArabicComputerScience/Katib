// Katib, the AlBurhan editor: application shell.
//
// Layout (right to left): project sidebar (file tree, relations between
// files, the language's words) | one or two editor panes with tabs | goals
// panel, with a status bar underneath. The sidebar and the goals panel are
// movable windows (ui/layout.ts): resize, undock, drag, hide, dock back.
//
// Source files are `.lean` (Lean) and `.brhn` (AlBurhan): both are checked by
// Lean; only `.lean` files are modules other files can import.
//
// Every open tab has its own CodeMirror view, kept alive while the tab is
// open, so each file stays open in Lean and keeps its checked state while
// you work in another file. Two panes show two files side by side.

import "./style.css";
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter,
  drawSelection, dropCursor, highlightSpecialChars, rectangularSelection, ViewPlugin,
  Decoration, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { EditorState, Compartment, RangeSetBuilder, type Extension } from "@codemirror/state";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, foldGutter, foldKeymap, indentOnInput, indentUnit } from "@codemirror/language";
import { closeBrackets, closeBracketsKeymap, completionKeymap, type CompletionContext } from "@codemirror/autocomplete";
import { lintGutter, lintKeymap, forEachDiagnostic, type Diagnostic } from "@codemirror/lint";
import { searchKeymap, highlightSelectionMatches } from "@codemirror/search";
import { jumpToDefinition, findReferences, LSPPlugin } from "@codemirror/lsp-client";

import { createHost, onPages, pathToUri, joinPath, relFromUri, uriToPath, uriKey,
  type Host, type ProjectInfo, type ProjectChoice } from "./host";
import { LeanConnection, type FileProgress, type PlainGoal, type PlainTermGoal } from "./lsp/lean";
import { KatibWorkspace } from "./lsp/workspace";
import { alburhan, alburhanLanguage } from "./editor/language";
import { rtlCode, fileDirection, toggleFileDirection, initialDirection } from "./editor/bidi";
import { abbreviations, abbrevCompletions, typingAbbreviation } from "./editor/abbrev";
import { hamzaCheck } from "./editor/hamza";
import { alburhanKeywords, alburhanTactics, setProjectVocabulary, vocabularySource } from "./editor/keywords";
import { GoalsPanel } from "./ui/goals";
import { symbolsPanel } from "./ui/symbols";
import { progressGutter, setProcessing } from "./ui/progress";
import { FileTree } from "./ui/filetree";
import { RelationsPanel, showGraph } from "./ui/relations";
import { buildGraph, dependentsOf, parseImports, sourceDirs, resolveModule, type ProjectGraph } from "./project/imports";
import { learnVocabulary, type Vocabulary } from "./project/vocabulary";
import { applyEdits, previewLines, movedFiles, moduleRenames, importEdits, nameAt, asLeanName, wordEdits, alburhanSpelling,
  lspEdits, countEdits, cleanPath, type FileEdits, type Edit } from "./project/refactor";
import { showPreview, askText, askYes } from "./ui/preview";
import { showConnect } from "./ui/connect";
import { Layout, movableDialogs } from "./ui/layout";
import { pickProject } from "./ui/folderpicker";
import { isSource, isAlBurhan, sourceExtension, ALBURHAN_HEADER, speaksAlBurhan } from "./project/sources";
import { ar } from "./i18n";
import katibIcon from "./assets/logo/katib-icon.svg";
import { accessibilityMenu } from "./ui/a11y";

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// ---- Layout -------------------------------------------------------------

const host: Host = createHost();
const root = document.getElementById("app")!;
const header = h("header", "app-header");
const brand = h("div", "brand");
// The editor is called Katib (كاتب, from Al-Baqarah 2:282); AlBurhan is the language.
const brandIcon = h("img", "brand-icon");
brandIcon.src = katibIcon;
brandIcon.alt = "";
brand.append(brandIcon, h("span", "brand-ar", ar.appName), h("span", "brand-lat", "Katib"), h("span", "brand-tag", ar.appTagline));
const projectSelect = h("select", "project-select");
projectSelect.title = ar.project;
const projectLabel = h("bdi", "project-path");
const openFolderBtn = h("button", "btn open-folder-btn", ar.openFolder);
openFolderBtn.title = ar.openProjectHint;
// Saves the current file, like Ctrl+S; it can be pressed only when there is something to save.
const saveBtn = h("button", "btn save-btn", ar.save);
saveBtn.title = ar.saveHint;
saveBtn.disabled = true;
saveBtn.onclick = () => { void save(); currentView()?.focus(); };
const windowTools = h("div", "window-tools");
header.append(brand, projectSelect, projectLabel, openFolderBtn, saveBtn, windowTools);

const sidebar = h("nav", "sidebar");
const filesHead = h("div", "sidebar-head");
const newFileBtn = h("button", "btn small new-file-btn", "+ ملف");
newFileBtn.title = ar.newFile;
const refreshBtn = h("button", "btn small", "⟳");
refreshBtn.title = ar.refresh;
const newFolderBtn = h("button", "btn small new-folder-btn", "+ مجلد");
newFolderBtn.title = ar.newFolder;
filesHead.append(h("h2", "", ar.files), newFileBtn, newFolderBtn, refreshBtn);
const lakeNote = h("p", "muted lake-note", ar.notLake);
lakeNote.hidden = true;
const tree = new FileTree((p) => void openFile(p), {
  newFile: (dir) => void newFile(dir),
  newFolder: (dir) => void newFolder(dir),
  rename: (path, folder) => void renameItem(path, folder),
  remove: (path, folder) => void removeItem(path, folder),
});
const relations = new RelationsPanel((p) => void openFile(p), () => openGraph());
const vocabBox = h("details", "vocabulary");
sidebar.append(filesHead, lakeNote, tree.dom, relations.dom, vocabBox);

const editorArea = h("main", "editor-area");

interface Pane { index: 0 | 1; dom: HTMLElement; tabBar: HTMLElement; host: HTMLElement; order: string[]; active: string | null }
function makePane(index: 0 | 1): Pane {
  const dom = h("section", "pane");
  dom.dataset.pane = String(index);
  const tabBar = h("div", "tab-bar");
  const hostEl = h("div", "editor-host");
  dom.append(tabBar, hostEl);
  dom.addEventListener("mousedown", () => { if (activePane !== index) focusPane(index); });
  return { index, dom, tabBar, host: hostEl, order: [], active: null };
}
const panes: [Pane, Pane] = [makePane(0), makePane(1)];
editorArea.append(panes[0].dom, panes[1].dom);
let activePane: 0 | 1 = 0;

const goals = new GoalsPanel();
// Favourite symbols, in their own window.
const symbols = symbolsPanel((text, cursor) => {
  const view = currentView();
  if (!view) return;
  if (!view.state.readOnly) {
    const { from, to } = view.state.selection.main;
    view.dispatch({
      changes: { from, to, insert: text }, selection: { anchor: from + cursor },
      userEvent: "input.symbol", scrollIntoView: true,
    });
  }
  view.focus();
});

const statusBar = h("footer", "status-bar");
const serverStatus = h("span", "status-server", ar.serverStarting);
const progressStatus = h("span", "status-progress");
const saveStatus = h("span", "status-save");
const noteStatus = h("span", "status-note");
const posStatus = h("span", "status-pos");
const restartBtn = h("button", "btn link status-restart", ar.restartFile);
restartBtn.title = ar.restartFileHint;
const dirToggle = h("button", "btn link status-dir", "");
dirToggle.title = ar.dirHint;
dirToggle.onclick = () => { const v = currentView(); if (v) { toggleFileDirection(v); v.focus(); } };
const logToggle = h("button", "btn link", ar.log);
statusBar.append(serverStatus, progressStatus, saveStatus, noteStatus, posStatus, restartBtn, dirToggle, logToggle);

const logPanel = h("pre", "log-panel");
logPanel.setAttribute("dir", "ltr");
logPanel.hidden = true;
logToggle.onclick = () => { logPanel.hidden = !logPanel.hidden; };

const body = h("div", "app-body");
body.append(sidebar, editorArea, goals.dom, symbols);
root.append(header, body, logPanel, statusBar);
// Night mode, contrast and zoom (also on a phone, unlike the window tools).
header.append(accessibilityMenu({ files: sidebar, editor: editorArea, goals: goals.dom, symbols },
  () => { for (const d of docs.values()) d.view.requestMeasure(); }));

// The project panel and the Lean panel can be resized, undocked and moved
// freely, hidden, and docked back; dialogs move by their title.
const layout = new Layout(body, editorArea, [
  { id: "files", el: sidebar, title: ar.panelFiles, width: 240, min: 160 },
  { id: "goals", el: goals.dom, title: ar.panelGoals, width: 380, min: 220 },
  { id: "symbols", el: symbols, title: ar.symbols, width: 300, min: 200, under: "goals", height: 250, hidden: true },
], () => requestAnimationFrame(() => { for (const p of panes) if (p.active) docs.get(p.active)?.view.requestMeasure(); }));
const resetLayoutBtn = h("button", "btn panel-toggle", ar.layoutReset);
resetLayoutBtn.title = ar.layoutResetHint;
resetLayoutBtn.onclick = () => layout.reset();
windowTools.append(layout.toggleButton("files", ar.showFiles), layout.toggleButton("goals", ar.showGoals), layout.toggleButton("symbols", ar.showSymbols), resetLayoutBtn);
movableDialogs();

function log(line: string) {
  logPanel.textContent += line + "\n";
  if (logPanel.textContent!.length > 200_000) logPanel.textContent = logPanel.textContent!.slice(-100_000);
  logPanel.scrollTop = logPanel.scrollHeight;
}

function note(text: string) {
  noteStatus.textContent = text;
  clearTimeout(noteTimer);
  noteTimer = setTimeout(() => { noteStatus.textContent = ""; }, 8000);
}
let noteTimer: ReturnType<typeof setTimeout> | undefined;

// ---- State --------------------------------------------------------------

/** One open tab. `key` is the path inside the project, or "ext:" + an absolute path. */
interface Doc {
  key: string;
  rel: string | null;   // null for a file outside the project
  uri: string;
  title: string;
  lean: boolean;        // talks to Lean (a .lean or .brhn file inside the project)
  readOnly: boolean;
  view: EditorView;
  pane: 0 | 1;
  dirty: boolean;
}

let project: ProjectInfo = { root: "", files: [] };
let conn: LeanConnection;
const docs = new Map<string, Doc>();
/** Text of every source file (.lean, .brhn) of the project, as last read or saved (for the import graph and the words). */
const contents = new Map<string, string>();
const packageContents = new Map<string, string>();
let srcDirs: string[] = [""];
let graph: ProjectGraph | null = null;
let vocabulary: Vocabulary = { keywords: [], tactics: [], origin: {} };
const uriOf = (rel: string) => pathToUri(joinPath(project.root, rel));
const languageSlot = new Compartment();
/** Folders made in Katib that have no file yet (the file list shows only files). */
const emptyFolders = new Set<string>();

function currentDoc(): Doc | null {
  const key = panes[activePane].active ?? panes[activePane === 0 ? 1 : 0].active;
  return key ? docs.get(key) ?? null : null;
}
function currentView(): EditorView | null { return currentDoc()?.view ?? null; }
function docByUri(uri: string): Doc | null {
  const k = uriKey(uri);
  for (const d of docs.values()) if (d.uri === uri || uriKey(d.uri) === k) return d;
  return null;
}

// ---- Editor -------------------------------------------------------------

/** Arabic words of the language, offered while typing. */
function vocabularyCompletions(ctx: CompletionContext) {
  if (typingAbbreviation(ctx.state)) return null;
  const word = ctx.matchBefore(/[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿_][؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿_0-9]*/);
  if (!word || (word.from === word.to && !ctx.explicit)) return null;
  const options = [
    ...[...alburhanKeywords].map((k) => ({ label: k, type: "keyword", detail: vocabulary.origin[k] ? "" : undefined })),
    ...[...alburhanTactics].map((k) => ({ label: k, type: "function", detail: ar.vocabTactic })),
  ];
  return { from: word.from, options, validFor: /^[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿_0-9]*$/ };
}

/** Underline module names on `import` lines that open a project file (Ctrl/Cmd+click). */
const importLinks = ViewPlugin.fromClass(class {
  decorations: DecorationSet;
  constructor(view: EditorView) { this.decorations = this.build(view); }
  update(u: ViewUpdate) { if (u.docChanged) this.decorations = this.build(u.view); }
  build(view: EditorView) {
    const b = new RangeSetBuilder<Decoration>();
    const head = view.state.doc.sliceString(0, Math.min(view.state.doc.length, 20_000));
    for (const r of parseImports(head)) {
      const file = resolveModule(r.module, contents.keys(), srcDirs);
      b.add(r.from, r.to, Decoration.mark({ class: file ? "cm-import-link" : "cm-import-external",
        attributes: { title: file ?? ar.outside } }));
    }
    return b.finish();
  }
}, { decorations: (v) => v.decorations });

/** The list of references names files by their URI: show the path as written (Arabic letters, spaces). */
const readableReferences = ViewPlugin.fromClass(class {
  update(u: ViewUpdate) {
    if (!u.transactions.some((t) => t.effects.length)) return;
    requestAnimationFrame(() => {
      for (const head of u.view.dom.querySelectorAll<HTMLElement>(".cm-lsp-reference-file")) {
        if (head.dataset.decoded) continue;
        head.dataset.decoded = "1";
        head.setAttribute("dir", "auto");
        try { head.textContent = decodeURIComponent(head.textContent ?? ""); } catch { /* keep */ }
      }
    });
  }
});

function onModClick(event: MouseEvent, view: EditorView): boolean {
  if (!(event.ctrlKey || event.metaKey) || event.button !== 0) return false;
  const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
  if (pos == null) return false;
  const imp = parseImports(view.state.doc.sliceString(0, Math.min(view.state.doc.length, 20_000)))
    .find((r) => r.from <= pos && pos <= r.to);
  if (imp) {
    const file = resolveModule(imp.module, contents.keys(), srcDirs);
    if (file) { void openFile(file); event.preventDefault(); return true; }
  }
  view.dispatch({ selection: { anchor: pos } });
  jumpToDefinition(view);
  event.preventDefault();
  return true;
}

function commonExtensions(): Extension[] {
  return [
    lineNumbers(),
    highlightActiveLineGutter(),
    foldGutter({ openText: "⌄", closedText: "‹" }),
    highlightSpecialChars(),
    history(),
    drawSelection(),
    dropCursor(),
    rectangularSelection(),
    indentOnInput(),
    indentUnit.of("  "),
    bracketMatching(),
    closeBrackets(),
    highlightActiveLine(),
    highlightSelectionMatches(),
  ];
}

function editorKeys(): Extension {
  return keymap.of([
    { key: "Mod-s", run: () => { void save(); return true; } },
    { key: "Mod-Shift-s", run: () => { void saveAll(); return true; } },    { key: "F2", run: () => { void renameSymbol(); return true; } },
    { key: "Mod-Alt-w", run: () => { const d = currentDoc(); if (d) closeTab(d.key); return true; } },
    { key: "Mod-Alt-ArrowRight", run: () => { cycleTab(-1); return true; } },
    { key: "Mod-Alt-ArrowLeft", run: () => { cycleTab(1); return true; } },
    { key: "Mod-Alt-\\", run: () => { const d = currentDoc(); if (d) moveToOtherPane(d.key); return true; } },
    ...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap,
    ...foldKeymap, ...completionKeymap, ...lintKeymap, indentWithTab,
  ]);
}

function trackChanges(key: string): Extension {
  return EditorView.updateListener.of((u) => {
    const d = docs.get(key);
    if (u.docChanged && d && !d.dirty) { d.dirty = true; renderTabs(); }
    if (u.focusChanged && u.view.hasFocus && d && (activePane !== d.pane || panes[d.pane].active !== key)) {
      activePane = d.pane;
      afterSwitch();
    }
    if (d && currentDoc() === d) {
      if (u.docChanged || u.selectionSet) scheduleGoals();
      if (u.selectionSet || u.docChanged || u.transactions.some((t) => t.effects.length)) updatePos();
    }
  });
}

function leanExtensions(rel: string): Extension[] {
  return [
    ...commonExtensions(),
    progressGutter,
    lintGutter(),
    languageSlot.of(alburhan()),
    alburhanLanguage.data.of({ autocomplete: abbrevCompletions }),
    alburhanLanguage.data.of({ autocomplete: vocabularyCompletions }),
    rtlCode,
    abbreviations,
    hamzaCheck,
    importLinks,
    readableReferences,
    EditorView.domEventHandlers({ mousedown: onModClick }),
    conn.client.plugin(uriOf(rel), "lean4"),
    editorKeys(),
    trackChanges(rel),
  ];
}

/** Lean read from outside the project (Lean's library, a package): highlighted, read-only, not checked. */
function externalExtensions(key: string): Extension[] {
  return [
    ...commonExtensions(),
    languageSlot.of(alburhan()),
    rtlCode,
    EditorState.readOnly.of(true),
    editorKeys(),
    trackChanges(key),
  ];
}

/** lakefile.toml, lean-toolchain, Markdown notes. */
function textExtensions(key: string, text: string): Extension[] {
  const dir = initialDirection(text);
  return [
    ...commonExtensions(),
    EditorView.editorAttributes.of({ dir }),
    EditorView.contentAttributes.of({ dir }),
    EditorView.perLineTextDirection.of(true),
    editorKeys(),
    trackChanges(key),
  ];
}

function createDoc(key: string, rel: string | null, absPath: string, text: string, pane: 0 | 1): Doc {
  const lean = !!rel && isSource(rel);
  const external = !rel;
  const extensions = lean ? leanExtensions(rel!) : external ? externalExtensions(key) : textExtensions(key, text);
  const doc: Doc = {
    key, rel, uri: rel ? uriOf(rel) : pathToUri(absPath),
    title: rel ?? absPath.replace(/\\/g, "/").split("/").slice(-3).join("/"),
    lean, readOnly: external, pane, dirty: false,
    view: null as unknown as EditorView,
  };
  docs.set(key, doc);
  doc.view = new EditorView({ state: EditorState.create({ doc: text, extensions }), parent: panes[pane].host });
  doc.view.dom.dataset.key = key;
  return doc;
}

/** Open a project file in a tab (or show its tab if it is already open). */
async function openFile(rel: string, opts: { pane?: 0 | 1; focus?: boolean } = {}): Promise<EditorView | null> {
  let doc = docs.get(rel);
  if (!doc) {
    let text: string;
    try { text = await host.readFile(rel); }
    catch (e) { log(`cannot open ${rel}: ${e}`); return null; }
    if (docs.has(rel)) doc = docs.get(rel)!; // opened while we were reading
    else {
      const pane = opts.pane ?? activePane;
      doc = createDoc(rel, rel, joinPath(project.root, rel), text, pane);
      panes[pane].order.push(rel);
      if (isSource(rel)) contents.set(rel, text);
    }
  }
  showDoc(doc, opts.focus !== false);
  saveSession();
  return doc.view;
}

/** Open a Lean file from outside the project, read-only (go-to-definition into Lean's library). */
async function openExternal(absPath: string): Promise<EditorView | null> {
  const key = "ext:" + absPath;
  let doc = docs.get(key);
  if (!doc) {
    let text: string;
    try { text = await host.readExternal(absPath); }
    catch (e) { log(`cannot open ${absPath}: ${e}`); return null; }
    doc = docs.get(key) ?? createDoc(key, null, absPath, text, activePane);
    if (!panes[doc.pane].order.includes(key)) panes[doc.pane].order.push(key);
  }
  showDoc(doc, true);
  return doc.view;
}

function showDoc(doc: Doc, focus: boolean) {
  const pane = panes[doc.pane];
  pane.active = doc.key;
  for (const d of docs.values()) if (d.pane === doc.pane) d.view.dom.hidden = d !== doc;
  activePane = doc.pane;
  updateSplit();
  doc.view.requestMeasure();
  if (focus) doc.view.focus();
  afterSwitch();
}

function afterSwitch() {
  const doc = currentDoc();
  (window as any).alburhanView = doc?.view ?? null; // for tests and debugging
  for (const p of panes) p.dom.classList.toggle("focused", p.index === activePane);
  renderTabs();
  renderTree();
  relations.show(graph, doc?.rel ?? null);
  updatePos();
  scheduleGoals();
}

function closeTab(key: string, force = false) {
  const doc = docs.get(key);
  if (!doc) return;
  if (!force && doc.dirty && !confirm(ar.closeUnsaved(doc.title))) return;
  const pane = panes[doc.pane];
  const i = pane.order.indexOf(key);
  pane.order.splice(i, 1);
  docs.delete(key);
  doc.view.destroy(); // tells Lean the file is closed
  if (pane.active === key) {
    pane.active = null;
    const next = pane.order[Math.min(i, pane.order.length - 1)];
    if (next) { showDoc(docs.get(next)!, true); saveSession(); return; }
    if (pane.index === 1 || panes[1].order.length) {
      // An empty side closes; the other side takes the whole width.
      if (pane.index === 0) mergeInto(0);
      activePane = 0;
    }
  }
  updateSplit();
  afterSwitch();
  saveSession();
}

/** Move every tab of the right pane into the left one (when the left one empties). */
function mergeInto(target: 0) {
  for (const key of panes[1].order) {
    const d = docs.get(key)!;
    d.pane = target;
    panes[target].host.append(d.view.dom);
    panes[target].order.push(key);
  }
  const keep = panes[1].active;
  panes[1].order = [];
  panes[1].active = null;
  if (keep) showDoc(docs.get(keep)!, true);
}

/** Show the file in the other pane, so two files are seen side by side. */
function moveToOtherPane(key: string) {
  const doc = docs.get(key);
  if (!doc) return;
  const from = panes[doc.pane], to = panes[doc.pane === 0 ? 1 : 0];
  if (from.index === 0 && from.order.length === 1 && !to.order.length) return; // nothing to put beside it
  from.order.splice(from.order.indexOf(key), 1);
  if (from.active === key) {
    from.active = from.order[from.order.length - 1] ?? null;
    if (from.active) for (const d of docs.values()) if (d.pane === from.index) d.view.dom.hidden = d.key !== from.active;
  }
  doc.pane = to.index;
  to.order.push(key);
  to.host.append(doc.view.dom);
  if (!from.order.length && from.index === 0) {
    // The left side is now empty: the moved file stays alone on the left.
    doc.pane = 0; to.order.pop(); from.order.push(key); from.host.append(doc.view.dom);
  }
  showDoc(doc, true);
  saveSession();
}

function cycleTab(step: number) {
  const pane = panes[activePane];
  if (!pane.order.length || !pane.active) return;
  const i = pane.order.indexOf(pane.active);
  const next = pane.order[(i + step + pane.order.length) % pane.order.length];
  showDoc(docs.get(next)!, true);
}

function focusPane(index: 0 | 1) {
  const key = panes[index].active;
  if (key) showDoc(docs.get(key)!, false);
}

function updateSplit() {
  const split = panes[1].order.length > 0;
  editorArea.classList.toggle("split", split);
  panes[1].dom.hidden = !split;
  for (const p of panes) if (p.active) docs.get(p.active)?.view.requestMeasure();
}

function renderTabs() {
  for (const pane of panes) {
    pane.tabBar.replaceChildren();
    for (const key of pane.order) {
      const d = docs.get(key)!;
      const tab = h("div", "tab" + (pane.active === key ? " active" : "") + (d.readOnly ? " read-only" : ""));
      tab.dataset.key = key;
      tab.title = d.rel ?? key.slice(4);
      const name = h("bdi", "tab-name", d.title.split("/").pop()!);
      name.setAttribute("dir", "auto");
      tab.append(name);
      if (d.dirty) tab.append(h("span", "dirty", "●"));
      if (d.readOnly) tab.append(h("span", "tab-ro", ar.readOnly));
      const close = h("button", "tab-close", "×");
      close.title = ar.closeTab;
      close.onclick = (e) => { e.stopPropagation(); closeTab(key); };
      tab.append(close);
      tab.onclick = () => showDoc(d, true);
      tab.onauxclick = (e) => { if (e.button === 1) closeTab(key); };
      pane.tabBar.append(tab);
    }
    const spacer = h("span", "tab-spacer");
    const split = h("button", "btn small split-btn", "⇆ " + ar.split);
    split.title = ar.splitHint;
    split.onclick = () => { if (pane.active) moveToOtherPane(pane.active); };
    split.hidden = !pane.active || (pane.index === 0 && pane.order.length < 2 && !panes[1].order.length);
    pane.tabBar.append(spacer, split);
  }
  const doc = currentDoc();
  saveStatus.textContent = !doc ? "" : doc.readOnly ? ar.readOnly : doc.dirty ? ar.unsaved : ar.saved;
  saveBtn.disabled = !doc?.dirty || doc.readOnly;
}

function renderTree() {
  const open = new Set([...docs.values()].map((d) => d.rel).filter((r): r is string => !!r));
  tree.render(project.files, currentDoc()?.rel ?? null, open,
    [...emptyFolders].filter((d) => !project.files.some((f) => f.startsWith(d + "/"))));
}

function updatePos() {
  const doc = currentDoc();
  const view = doc?.view;
  dirToggle.hidden = !doc || !(doc.lean || doc.readOnly);
  restartBtn.hidden = !doc?.lean;
  if (!view) { posStatus.textContent = ""; return; }
  const head = view.state.selection.main.head;
  const line = view.state.doc.lineAt(head);
  posStatus.textContent = ar.position(line.number, head - line.from + 1);
  if (doc!.lean || doc!.readOnly) {
    const dir = fileDirection(view.state);
    dirToggle.textContent = dir === "rtl" ? ar.dirRtl : ar.dirLtr;
    dirToggle.dataset.dir = dir;
    goals.setCodeDirection(dir);
  }
}

// ---- Saving, and the files that depend on a saved file -----------------

async function saveDoc(doc: Doc): Promise<boolean> {
  if (!doc.rel || doc.readOnly) return false;
  const text = doc.view.state.doc.toString();
  try {
    await host.writeFile(doc.rel, text);
  } catch (e) {
    note(`${ar.saveFailed}: ${doc.title}`);
    log(String(e));
    return false;
  }
  // Text typed while the file was being written is not saved yet.
  doc.dirty = doc.view.state.doc.toString() !== text;
  if (doc.lean) {
    contents.set(doc.rel, text);
    conn.didSave(doc.uri);
  }
  return true;
}

async function save() {
  const doc = currentDoc();
  if (!doc) return;
  if (await saveDoc(doc)) afterSave([doc]);
  renderTabs();
}

async function saveAll() {
  const saved: Doc[] = [];
  for (const d of docs.values()) if (d.dirty && await saveDoc(d)) saved.push(d);
  if (saved.length) { note(ar.savedAll(saved.length)); afterSave(saved); }
  renderTabs();
}

/** After a save: redraw the links between files, relearn the language's words,
 *  and check again the open files that import what was saved. */
function afterSave(saved: Doc[]) {
  const leanSaved = saved.filter((d) => d.lean && d.rel);
  if (!leanSaved.length) return;
  rebuildGraph();
  relearnVocabulary();
  const toRestart = new Set<string>();
  for (const d of leanSaved) for (const dep of dependentsOf(graph!, d.rel!)) {
    const open = docs.get(dep);
    if (open?.lean) toRestart.add(dep);
  }
  for (const s of leanSaved) toRestart.delete(s.rel!);
  for (const rel of toRestart) conn.restartFile(docs.get(rel)!.uri);
  if (toRestart.size) note(ar.rechecked(toRestart.size));
}

restartBtn.onclick = () => {
  const d = currentDoc();
  if (d?.lean) { conn.restartFile(d.uri); d.view.focus(); }
};

function rebuildGraph() {
  graph = buildGraph(contents, srcDirs);
  relations.show(graph, currentDoc()?.rel ?? null);
  // Import links in the open files depend on which modules exist.
  for (const d of docs.values()) if (d.lean) d.view.dispatch({});
}

function openGraph() {
  if (graph) showGraph(graph, currentDoc()?.rel ?? null, (f) => void openFile(f));
}

// ---- The language's words, from the project --------------------------

function relearnVocabulary() {
  const all = new Map<string, string>([...packageContents, ...contents]);
  const next = learnVocabulary(all);
  const changed = next.keywords.join() !== vocabulary.keywords.join() || next.tactics.join() !== vocabulary.tactics.join();
  vocabulary = next;
  if (!changed && vocabularySource !== "fallback") return renderVocabulary();
  setProjectVocabulary(next);
  // The grammar reads the word lists while parsing: parse the open files again.
  for (const d of docs.values()) {
    if (!(d.lean || d.readOnly)) continue;
    d.view.dispatch({ effects: languageSlot.reconfigure([]) });
    d.view.dispatch({ effects: languageSlot.reconfigure(alburhan()) });
  }
  renderVocabulary();
}

function renderVocabulary() {
  vocabBox.replaceChildren();
  const summary = h("summary", "", ar.vocabulary + " · ");
  summary.append(h("span", "muted", vocabularySource === "project"
    ? ar.vocabFromProject(vocabulary.keywords.length, vocabulary.tactics.length) : ar.vocabFallback));
  vocabBox.append(summary);
  if (vocabularySource !== "project") return;
  const ul = h("ul", "vocab-list");
  for (const [w, kind] of [...vocabulary.keywords.map((w) => [w, "kw"]), ...vocabulary.tactics.map((w) => [w, "tac"])]) {
    const li = h("li", "vocab-" + kind);
    li.append(h("span", "vocab-word", w));
    const where = vocabulary.origin[w];
    if (where) {
      const [file, line] = [where.slice(0, where.lastIndexOf(":")), Number(where.slice(where.lastIndexOf(":") + 1))];
      const b = h("button", "link-btn vocab-where");
      const t = h("bdi", "", where);
      t.setAttribute("dir", "ltr");
      b.append(t);
      b.title = where;
      if (project.files.includes(file)) b.onclick = () => void openFile(file).then((v) => {
        if (v && line <= v.state.doc.lines) v.dispatch({ selection: { anchor: v.state.doc.line(line).from }, scrollIntoView: true });
      });
      li.append(b);
    }
    ul.append(li);
  }
  vocabBox.append(ul);
}

// ---- Goals at the cursor ------------------------------------------------

let goalTimer: ReturnType<typeof setTimeout> | undefined;
let goalSeq = 0;

function scheduleGoals() {
  clearTimeout(goalTimer);
  goalTimer = setTimeout(() => void refreshGoals(), 120);
}

function diagnosticsAtCursor(state: EditorState): Diagnostic[] {
  const head = state.selection.main.head;
  const line = state.doc.lineAt(head);
  const out: Diagnostic[] = [];
  forEachDiagnostic(state, (d, from, to) => {
    if ((from <= head && head <= to) || (from <= line.to && to >= line.from)) out.push(d);
  });
  return out;
}

async function refreshGoals() {
  const doc = currentDoc();
  if (!doc || !doc.lean || !conn) { goals.show(null, null, []); return; }
  const seq = ++goalSeq;
  const state = doc.view.state;
  const head = state.selection.main.head;
  const line = state.doc.lineAt(head);
  const position = { line: line.number - 1, character: head - line.from };
  goals.setLoading();
  let goal: PlainGoal | null = null, term: PlainTermGoal | null = null;
  try {
    conn.client.sync();
    [goal, term] = await Promise.all([
      conn.plainGoal(doc.uri, position).catch(() => null),
      conn.plainTermGoal(doc.uri, position).catch(() => null),
    ]);
  } catch { /* server not ready yet */ }
  if (seq !== goalSeq || currentDoc() !== doc) return;
  goals.show(goal, term, diagnosticsAtCursor(doc.view.state));
}

function onProgress(p: FileProgress) {
  const doc = docByUri(p.textDocument.uri);
  if (!doc) return;
  const d = doc.view.state.doc;
  const toPos = (l: number, c: number) => {
    if (l >= d.lines) return d.length;
    const line = d.line(l + 1);
    return Math.min(line.from + c, line.to);
  };
  const ranges = p.processing.map((r) => ({
    from: toPos(r.range.start.line, r.range.start.character),
    to: toPos(r.range.end.line, r.range.end.character),
  }));
  doc.view.dispatch({ effects: setProcessing.of(ranges) });
  if (doc !== currentDoc()) return;
  progressStatus.textContent = p.processing.length
    ? ar.checking(p.processing[0].range.start.line + 1) : ar.checked;
  if (!p.processing.length) scheduleGoals();
}

// ---- Projects -----------------------------------------------------------

const RECENT_KEY = "katib.recentProjects";
const LAST_KEY = "katib.lastProject";
const sessionKey = () => "katib.session:" + project.root;

function recentProjects(): string[] {
  try { return JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]"); } catch { return []; }
}
function rememberProject(path: string) {
  const list = [path, ...recentProjects().filter((p) => p !== path)].slice(0, 8);
  localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  localStorage.setItem(LAST_KEY, path);
}

function saveSession() {
  if (!project.root) return;
  const s = {
    panes: panes.map((p) => p.order.filter((k) => !k.startsWith("ext:"))),
    active: panes.map((p) => (p.active && !p.active.startsWith("ext:") ? p.active : null)),
    focus: activePane,
  };
  localStorage.setItem(sessionKey(), JSON.stringify(s));
}

async function renderProjectMenu() {
  let choices: ProjectChoice[] = [];
  try { choices = await host.listProjects(); } catch (e) { log(String(e)); }
  const recent = recentProjects().filter((p) => !choices.some((c) => c.path === p));
  projectSelect.replaceChildren();
  const add = (parent: HTMLElement, label: string, value: string) => {
    const o = h("option", "", label);
    o.value = value;
    if (value === project.root) o.selected = true;
    parent.append(o);
  };
  const baseName = (p: string) => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || p;
  if (!choices.some((c) => c.path === project.root) && !recent.includes(project.root))
    add(projectSelect, baseName(project.root), project.root);
  if (choices.length) {
    const g = h("optgroup");
    g.label = ar.projectsHere;
    for (const c of choices) add(g, c.name, c.path);
    projectSelect.append(g);
  }
  if (recent.length && canChoose()) {
    const g = h("optgroup");
    g.label = ar.recentProjects;
    for (const p of recent) add(g, baseName(p), p);
    projectSelect.append(g);
  }
  if (canChoose()) add(projectSelect, ar.openFolderItem, "__open__");
  projectSelect.hidden = projectSelect.options.length < 2;
}

/** The desktop app has the system's folder dialog; the browser versions browse through the server. */
const canChoose = () => host.kind === "tauri" || typeof host.browse === "function";

projectSelect.onchange = async () => {
  const value = projectSelect.value;
  if (value === project.root) return;
  if (value === "__open__") { await chooseFolder(); return; }
  await switchProject(() => host.openProject(value));
};

/** Open another project: a folder (its Lake project opens) or a .lean / .brhn file (its project and the file). */
async function chooseFolder() {
  if (host.kind === "tauri") { await switchProject(() => host.chooseProject()); return; }
  if (!host.browse) { note(ar.pickerUnsupported); return; }
  // Start next to the open project when it is a folder of the computer; a
  // project inside Katib's Docker container starts where the server says
  // (the user's folder when the computer's drives are shared).
  const onComputer = project.shownRoot === undefined || project.shownRoot !== project.root;
  const parent = onComputer ? project.root.replace(/[\\/]+$/, "").replace(/[\\/][^\\/]*$/, "") : "";
  const picked = await pickProject({
    browse: (p) => host.browse!(p).catch((e) => {
      // A server from before this window existed does not know "browse".
      if (/unknown op/.test(String(e))) note(ar.pickerUnsupported);
      throw e;
    }),
    start: parent || undefined,
    recent: recentProjects().filter((p) => p !== project.root),
  });
  if (picked) await switchProject(() => host.openProject(picked));
  else { void renderProjectMenu(); currentView()?.focus(); }
}

async function switchProject(open: () => Promise<ProjectInfo | null>) {
  if ([...docs.values()].some((d) => d.dirty) && !confirm(ar.switchUnsaved)) { void renderProjectMenu(); return; }
  try {
    const info = await open();
    if (info) await loadProject(info);
  } catch (e) {
    const why = String((e as Error)?.message ?? e);
    log(`${ar.projectFailed}: ${why}`);
    note(`${ar.projectFailed}: ${why}`);
  }
  void renderProjectMenu();
}

openFolderBtn.onclick = () => void chooseFolder();
openFolderBtn.hidden = !canChoose();
// Ctrl+O also works when no editor has the focus (the browser's own "open file" is not useful here).
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "o" && canChoose()) {
    e.preventDefault();
    if (!document.querySelector(".picker-dialog")) void chooseFolder();
  }
});

// ---- Managing files: new, rename or move, delete ------------------------

const currentDir = () => currentDoc()?.rel?.split("/").slice(0, -1).join("/") ?? "";
newFileBtn.onclick = () => void newFile(currentDir());
newFolderBtn.onclick = () => void newFolder(currentDir());

/** Every source text (.lean, .brhn) of the project, open files as they are in the editor. */
function liveContents(): Map<string, string> {
  const m = new Map(contents);
  for (const d of docs.values()) if (d.lean && d.rel) m.set(d.rel, d.view.state.doc.toString());
  return m;
}

const exists = (p: string) => project.files.includes(p) || project.files.some((f) => f.startsWith(p + "/")) || emptyFolders.has(p);

async function newFile(dir: string) {
  // An AlBurhan project (it has .brhn files) gets an AlBurhan file; otherwise Lean.
  const alburhan = project.files.some(isAlBurhan);
  const arabic = alburhan || project.files.some((f) => /[؀-ۿ]/.test(f));
  const suggestion = (dir ? dir + "/" : "") + (arabic ? "جديد" : "New") + (alburhan ? ".brhn" : ".lean");
  const input = await askText(ar.newFile, ar.newFilePrompt, suggestion);
  if (input === null) return;
  const name = cleanPath(input);
  if (!name || !/\.(lean|brhn|md)$/.test(name) || name === "lakefile.lean") { note(ar.badFileName); return; }
  if (!project.files.includes(name)) {
    if (exists(name)) { note(ar.alreadyExists); return; }
    // A new AlBurhan file starts with the line that brings in the language.
    const text = isAlBurhan(name) ? ALBURHAN_HEADER : "";
    try { await host.writeFile(name, text); } catch (e) { log(String(e)); note(ar.fileOpFailed); return; }
    project.files = [...project.files, name].sort();
    if (isSource(name)) contents.set(name, text);
  }
  const view = await openFile(name);
  if (view && isAlBurhan(name)) view.dispatch({ selection: { anchor: view.state.doc.length } });
}

async function newFolder(dir: string) {
  const input = await askText(ar.newFolder, ar.newFolderPrompt, dir ? dir + "/" : "");
  if (input === null) return;
  const name = cleanPath(input);
  if (!name) { note(ar.badFileName); return; }
  if (exists(name)) { note(ar.alreadyExists); return; }
  try { await host.createFolder(name); } catch (e) { log(String(e)); note(ar.fileOpFailed); return; }
  emptyFolders.add(name);
  renderTree();
  note(ar.createdFolder(name));
}

/** Write edits into files: open files change in their editor and are saved,
 *  closed files are changed on disk. Lean files whose imports changed are
 *  checked again from the start. */
async function applyFileEdits(edits: FileEdits, importsChanged: boolean) {
  const saved: Doc[] = [];
  for (const [file, es] of edits) {
    const doc = docs.get(file);
    if (doc && !doc.readOnly) {
      doc.view.dispatch({ changes: es.map((e) => ({ from: e.from, to: e.to, insert: e.insert })), userEvent: "rename" });
      if (await saveDoc(doc)) saved.push(doc);
      if (importsChanged && doc.lean) conn.restartFile(doc.uri);
      continue;
    }
    try {
      const text = contents.get(file) ?? await host.readFile(file);
      const next = applyEdits(text, es);
      await host.writeFile(file, next);
      if (isSource(file)) contents.set(file, next);
    } catch (e) { log(`${file}: ${e}`); note(ar.fileOpFailed); }
  }
  rebuildGraph();
  relearnVocabulary();
  if (saved.length) afterSave(saved);
  renderTabs();
}

function previewOf(edits: FileEdits, texts: Map<string, string>) {
  return [...edits].map(([file, es]) => ({ file, lines: previewLines(texts.get(file) ?? "", es) }));
}

async function renameItem(path: string, folder: boolean) {
  const input = await askText(ar.renameFileTitle, ar.renameFileHint, path);
  if (input === null) return;
  const to = cleanPath(input);
  // A file keeps its kind: .lean stays a module, .brhn stays AlBurhan.
  if (!to || (!folder && sourceExtension(path) !== sourceExtension(to))) { note(ar.badFileName); return; }
  if (to === path) return;
  const caseOnly = to.toLowerCase() === path.toLowerCase();
  if (exists(to) && !caseOnly) { note(ar.alreadyExists); return; }
  if (to.startsWith(path + "/")) { note(ar.badFileName); return; }

  const moved = folder ? movedFiles(path, to, project.files) : new Map([[path, to]]);
  // Unsaved changes in the files that move are saved first.
  for (const old of moved.keys()) { const d = docs.get(old); if (d?.dirty) await saveDoc(d); }
  const live = liveContents();
  const edits = importEdits(live, moduleRenames(moved, srcDirs));
  if (edits.size) {
    const ok = await showPreview(ar.renameImportsTitle, ar.renameImportsNote(path, to, edits.size), previewOf(edits, live));
    if (!ok) return;
  }
  try { await host.renamePath(path, to); } catch (e) { log(String(e)); note(ar.fileOpFailed); return; }

  // The tabs of moved files reopen under their new names, in the same places.
  const focusKey = currentDoc()?.key;
  for (const [old, now] of moved) {
    const d = docs.get(old);
    if (!d) continue;
    const text = d.view.state.doc.toString();
    const pane = panes[d.pane];
    d.view.destroy(); // Lean closes the old file
    docs.delete(old);
    const fresh = createDoc(now, now, joinPath(project.root, now), text, d.pane);
    fresh.view.dom.hidden = pane.active !== old;
    pane.order[pane.order.indexOf(old)] = now;
    if (pane.active === old) pane.active = now;
  }
  project.files = project.files.map((f) => moved.get(f) ?? f).sort();
  for (const [old, now] of moved) if (contents.has(old)) { contents.set(now, contents.get(old)!); contents.delete(old); }
  for (const d of [...emptyFolders]) if (d === path || d.startsWith(path + "/")) { emptyFolders.delete(d); emptyFolders.add(to + d.slice(path.length)); }
  if (folder) emptyFolders.add(to);

  const movedEdits: FileEdits = new Map([...edits].map(([f, es]) => [moved.get(f) ?? f, es] as [string, Edit[]]));
  await applyFileEdits(movedEdits, true);
  const f = focusKey ? docs.get(moved.get(focusKey) ?? focusKey) : null;
  if (f) showDoc(f, true); else afterSwitch();
  saveSession();
  note(ar.renamed(path, to));
}

async function removeItem(path: string, folder: boolean) {
  const files = folder ? project.files.filter((f) => f.startsWith(path + "/")) : [path];
  const gone = new Set(files);
  const importers = new Set<string>();
  for (const f of files) for (const i of graph?.importedBy.get(f) ?? []) if (!gone.has(i)) importers.add(i);
  let text = folder ? ar.deleteFolder(path, files.length) : ar.deleteFile(path);
  if (importers.size) text += "\n" + ar.deleteImportedBy([...importers].join("، "));
  if (!(await askYes(ar.deleteTitle, text, ar.deleteYes, true))) return;
  try { await host.deletePath(path); } catch (e) { log(String(e)); note(ar.fileOpFailed); return; }
  for (const f of files) if (docs.has(f)) closeTab(f, true);
  project.files = project.files.filter((f) => !gone.has(f));
  for (const f of files) contents.delete(f);
  for (const d of [...emptyFolders]) if (d === path || d.startsWith(path + "/")) emptyFolders.delete(d);
  rebuildGraph();
  relearnVocabulary();
  renderTree();
  saveSession();
  note(ar.deleted(path));
}

// ---- Renaming a name in every file (F2) --------------------------------

async function renameSymbol() {
  const doc = currentDoc();
  if (!doc?.lean || !doc.rel) return;
  const view = doc.view;
  const head = view.state.selection.main.head;
  const line = view.state.doc.lineAt(head);
  const at = nameAt(line.text, head - line.from);
  if (!at) { note(ar.noNameHere); return; }
  const input = await askText(ar.renameSymbolTitle(at.name), ar.renameSymbolHint, at.name);
  if (input === null || !input.trim()) return;
  const newName = asLeanName(input);
  if (newName === at.name) return;

  const live = liveContents();
  let edits: FileEdits = new Map();
  let byLean = false;
  if (conn.client.serverCapabilities?.renameProvider) {
    try {
      conn.client.sync();
      const result: any = await conn.client.request("textDocument/rename", {
        textDocument: { uri: doc.uri },
        position: { line: line.number - 1, character: at.from + (at.name.startsWith("«") ? 1 : 0) },
        newName,
      });
      const perUri: [string, any[]][] = [];
      if (result?.changes) for (const [u, es] of Object.entries(result.changes)) perUri.push([u, es as any[]]);
      for (const dc of result?.documentChanges ?? []) if (dc.textDocument && dc.edits) perUri.push([dc.textDocument.uri, dc.edits]);
      for (const [u, es] of perUri) {
        const rel = relFromUri(project.root, u);
        if (!rel || !es.length) continue;
        const text = live.get(rel) ?? await host.readFile(rel).catch(() => null);
        if (text === null) continue;
        live.set(rel, text);
        edits.set(rel, lspEdits(text, es));
      }
      byLean = edits.size > 0;
    } catch (e) { log("rename: " + e); }
  }
  if (!byLean) edits = wordEdits(live, at.name, newName);
  edits = alburhanSpelling(edits, live);
  if (!edits.size) { note(ar.nothingFound); return; }
  const ok = await showPreview(ar.renameSymbolTitle(at.name), byLean ? ar.renameByLean : ar.renameByText, previewOf(edits, live));
  if (!ok) return;
  const { files, places } = countEdits(edits);
  await applyFileEdits(edits, false);
  note(ar.renamedSymbol(places, files));
}

refreshBtn.onclick = () => void refreshFiles();

async function refreshFiles() {
  try {
    const info = await host.projectInfo();
    project = { ...info, root: project.root };
    renderTree();
    await readProjectSources();
  } catch (e) { log(String(e)); }
}

/** Read every source file of the project (and its small packages) for the
 *  import graph and the language's words. Open files keep their editor text. */
async function readProjectSources() {
  const leanFiles = project.files.filter(isSource);
  const lakefile = project.files.includes("lakefile.toml") ? "lakefile.toml"
    : project.files.includes("lakefile.lean") ? "lakefile.lean" : null;
  srcDirs = sourceDirs(lakefile ? await host.readFile(lakefile).catch(() => null) : null);
  for (const f of [...contents.keys()]) if (!leanFiles.includes(f)) contents.delete(f);
  await inBatches(leanFiles, async (f) => {
    const open = docs.get(f);
    contents.set(f, open ? open.view.state.doc.toString() : await host.readFile(f).catch(() => ""));
  });
  rebuildGraph();
  packageContents.clear();
  await inBatches(project.packages ?? [], async (f) => {
    packageContents.set(f, await host.readFile(f).catch(() => ""));
  });
  relearnVocabulary();
}

async function inBatches<T>(items: T[], f: (x: T) => Promise<void>, size = 8) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(f));
}

async function loadProject(info: ProjectInfo) {
  // Close everything from the previous project (and its Lean server).
  conn?.dispose();
  for (const d of docs.values()) d.view.destroy();
  docs.clear();
  for (const p of panes) { p.order = []; p.active = null; }
  contents.clear();
  graph = null;
  activePane = 0;
  updateSplit();

  project = info;
  projectLabel.textContent = info.shownRoot ?? info.root;
  projectLabel.setAttribute("dir", "ltr");
  lakeNote.hidden = info.lake !== false;
  rememberProject(info.root);

  conn = new LeanConnection(host, pathToUri(info.root));
  // .brhn files may start without `import AlBurhan`: Katib adds it for Lean (src/lsp/header.ts).
  conn.mayHideImport = (uri) => { const rel = relFromUri(project.root, uri); return !!rel && isAlBurhan(rel); };
  conn.isAlBurhan = (uri) => {
    const rel = relFromUri(project.root, uri);
    return !!rel && speaksAlBurhan(rel, contents.get(rel));
  };
  KatibWorkspace.hooks = {
    display: async (uri) => {
      const rel = relFromUri(project.root, uri);
      if (rel && project.files.includes(rel)) return openFile(rel);
      const abs = uriToPath(uri);
      return abs && abs.endsWith(".lean") ? openExternal(abs) : null;
    },
    read: async (uri) => {
      const rel = relFromUri(project.root, uri);
      if (rel && project.files.includes(rel)) return host.readFile(rel);
      const abs = uriToPath(uri);
      return abs ? host.readExternal(abs) : null;
    },
  };
  conn.onState((s) => {
    serverStatus.textContent = { starting: ar.serverStarting, ready: ar.serverReady,
      restarting: ar.serverRestarting, failed: ar.serverFailed }[s];
    serverStatus.dataset.state = s;
    if (s === "ready") scheduleGoals();
  });
  conn.onProgress(onProgress);
  conn.onLog(log);
  await conn.start();
  log("Lean server: " + conn.command + "  (" + info.root + ")");

  renderTree();
  await readProjectSources();

  // Reopen the tabs of the last visit, or the first source file.
  let session: { panes: string[][]; active: (string | null)[]; focus: 0 | 1 } | null = null;
  try { session = JSON.parse(localStorage.getItem(sessionKey()) ?? "null"); } catch { /* none */ }
  const exists = (f: string) => info.files.includes(f);
  if (session && session.panes.some((p) => p.some(exists))) {
    for (const i of [0, 1] as const)
      for (const f of session.panes[i] ?? []) if (exists(f)) await openFile(f, { pane: i, focus: false });
    if (!panes[0].order.length && panes[1].order.length) mergeInto(0);
    for (const i of [1, 0] as const) {
      const a = session.active[i];
      if (a && docs.has(a) && docs.get(a)!.pane === i) showDoc(docs.get(a)!, false);
    }
    const f = panes[session.focus]?.active ?? panes[0].active;
    if (f) showDoc(docs.get(f)!, true);
  } else if (!(info.file && exists(info.file))) {
    // Start with Basic.lean if there is one, else an AlBurhan file, else the file nearest the top.
    const sources = info.files.filter((f) => isSource(f) && f !== "lakefile.lean")
      .sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b));
    const first = sources.find((f) => /(^|\/)Basic\.lean$/.test(f)) ?? sources.find(isAlBurhan) ?? sources[0] ?? info.files[0];
    if (first) await openFile(first);
  }
  // A file picked in the "open a project" window (or named on the command line) comes to the front.
  if (info.file && exists(info.file)) await openFile(info.file);
  afterSwitch();
}

// ---- Start --------------------------------------------------------------

async function boot() {
  try {
    let bootError = "";
    let info = await host.projectInfo();
    // The web version remembers the project you had open (or ?project=…, and
    // ?file=… for a file to show, as `katib file.brhn` asks).
    if (host.kind === "websocket") {
      const params = new URLSearchParams(location.search);
      const wanted = params.get("project") ?? localStorage.getItem(LAST_KEY);
      if (wanted && wanted !== info.root) {
        const choices = await host.listProjects().catch(() => [] as ProjectChoice[]);
        const hit = choices.find((c) => c.name === wanted);
        info = await host.openProject(hit?.path ?? wanted).catch((e) => {
          // Asked for by the address (the Windows or Ubuntu launcher): say why it did not open.
          if (params.get("project")) bootError = `${ar.projectFailed}: ${String((e as Error)?.message ?? e)}`;
          return info;
        });
      }
      const file = params.get("file");
      if (file && info.files.includes(file)) info = { ...info, file };
      // The address asked once; a reload keeps whatever is open by then.
      if (params.has("project") || params.has("file")) window.history.replaceState(null, "", location.pathname);
    }
    await loadProject(info);
    if (bootError) { note(bootError); log(bootError); }
  } catch (e) {
    serverStatus.textContent = ar.serverFailed;
    log(String(e));
    // On GitHub Pages, no bridge answered: say how to start one.
    if (onPages && host.kind === "websocket") { showConnect(String(e)); return; }
    logPanel.hidden = false;
  }
  void renderProjectMenu();
}
void boot();
// For tests and debugging.
(window as any).katib = { openFile, closeTab, moveToOtherPane, docs, panes, get graph() { return graph; },
  get vocabulary() { return vocabulary; }, saveAll, get conn() { return conn; }, lsp: { LSPPlugin, findReferences }, renameItem, removeItem, newFile, newFolder, renameSymbol,
  layout, chooseFolder, get project() { return project; } };
