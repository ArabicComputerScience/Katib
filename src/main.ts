// Katib, the Burhan editor: application shell.
//
// Layout (right to left): file list | editor | goals panel, with a status
// bar underneath. One CodeMirror view shows the open file; each file keeps
// its own editor state (text, undo history, cursor) while you switch.

import "./style.css";
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter,
  drawSelection, dropCursor, highlightSpecialChars, rectangularSelection } from "@codemirror/view";
import { EditorState, type Extension } from "@codemirror/state";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, foldGutter, foldKeymap, indentOnInput, indentUnit } from "@codemirror/language";
import { closeBrackets, closeBracketsKeymap, completionKeymap } from "@codemirror/autocomplete";
import { lintGutter, lintKeymap, forEachDiagnostic, type Diagnostic } from "@codemirror/lint";
import { searchKeymap, highlightSelectionMatches } from "@codemirror/search";

import { createHost, pathToUri, joinPath, type Host, type ProjectInfo } from "./host";
import { LeanConnection, type FileProgress, type PlainGoal, type PlainTermGoal } from "./lsp/lean";
import { burhan, burhanLanguage } from "./editor/language";
import { rtlCode, fileDirection, toggleFileDirection } from "./editor/bidi";
import { abbreviations, abbrevCompletions } from "./editor/abbrev";
import { hamzaCheck } from "./editor/hamza";
import { GoalsPanel } from "./ui/goals";
import { progressGutter, setProcessing } from "./ui/progress";
import { ar } from "./i18n";
import katibIcon from "./assets/logo/katib-icon.svg";

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// ---- Layout -------------------------------------------------------------

const root = document.getElementById("app")!;
const header = h("header", "app-header");
const brand = h("div", "brand");
// The editor is called Katib (كاتب, from Al-Baqarah 2:282); Burhan is the language.
const brandIcon = h("img", "brand-icon");
brandIcon.src = katibIcon;
brandIcon.alt = "";
brand.append(brandIcon, h("span", "brand-ar", ar.appName), h("span", "brand-lat", "Katib"), h("span", "brand-tag", ar.appTagline));
const openFolderBtn = h("button", "btn", ar.openFolder);
const projectLabel = h("bdi", "project-path");
header.append(brand, projectLabel, openFolderBtn);

const sidebar = h("nav", "sidebar");
sidebar.append(h("h2", "", ar.files));
const fileList = h("ul", "file-list");
sidebar.append(fileList);

const editorArea = h("main", "editor-area");
const tabBar = h("div", "tab-bar");
const editorHost = h("div", "editor-host");
editorArea.append(tabBar, editorHost);

const goals = new GoalsPanel();

const statusBar = h("footer", "status-bar");
const serverStatus = h("span", "status-server", ar.serverStarting);
const progressStatus = h("span", "status-progress");
const saveStatus = h("span", "status-save");
const posStatus = h("span", "status-pos");
const dirToggle = h("button", "btn link status-dir", "");
dirToggle.title = ar.dirHint;
dirToggle.onclick = () => { if (view) { toggleFileDirection(view); view.focus(); } };
const logToggle = h("button", "btn link", ar.log);
statusBar.append(serverStatus, progressStatus, saveStatus, posStatus, dirToggle, logToggle);

const logPanel = h("pre", "log-panel");
logPanel.setAttribute("dir", "ltr");
logPanel.hidden = true;
logToggle.onclick = () => { logPanel.hidden = !logPanel.hidden; };

const body = h("div", "app-body");
body.append(sidebar, editorArea, goals.dom);
root.append(header, body, logPanel, statusBar);

function log(line: string) {
  logPanel.textContent += line + "\n";
  if (logPanel.textContent!.length > 200_000) logPanel.textContent = logPanel.textContent!.slice(-100_000);
  logPanel.scrollTop = logPanel.scrollHeight;
}

// ---- State --------------------------------------------------------------

const host: Host = createHost();
let project: ProjectInfo = { root: "", files: [] };
let conn: LeanConnection;
let view: EditorView | null = null;
let currentFile: string | null = null;
const states = new Map<string, EditorState>();
const dirty = new Set<string>();
const uriOf = (rel: string) => pathToUri(joinPath(project.root, rel));

// ---- Editor -------------------------------------------------------------

function editorExtensions(rel: string): Extension[] {
  return [
    lineNumbers(),
    highlightActiveLineGutter(),
    progressGutter,
    foldGutter({ openText: "⌄", closedText: "‹" }),
    lintGutter(),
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
    burhan(),
    burhanLanguage.data.of({ autocomplete: abbrevCompletions }),
    rtlCode,
    abbreviations,
    hamzaCheck,
    conn.client.plugin(uriOf(rel), "lean4"),
    keymap.of([
      { key: "Mod-s", run: () => { void save(); return true; } },
      ...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap,
      ...foldKeymap, ...completionKeymap, ...lintKeymap, indentWithTab,
    ]),
    EditorView.updateListener.of((u) => {
      if (u.docChanged && currentFile) { dirty.add(currentFile); updateTabs(); }
      if (u.docChanged || u.selectionSet) scheduleGoals();
      if (u.selectionSet || u.docChanged || u.transactions.some((t) => t.effects.length)) updatePos();
    }),
    EditorView.theme({}, { dark: false }),
  ];
}

async function openFile(rel: string) {
  if (view && currentFile) states.set(currentFile, view.state);
  let state = states.get(rel);
  if (!state) {
    const text = await host.readFile(rel);
    state = EditorState.create({ doc: text, extensions: editorExtensions(rel) });
  }
  currentFile = rel;
  if (!view) view = new EditorView({ state, parent: editorHost });
  else view.setState(state);
  (window as any).burhanView = view; // for tests and debugging
  view.focus();
  renderFiles();
  updateTabs();
  updatePos();
  scheduleGoals();
}

async function save() {
  if (!view || !currentFile) return;
  try {
    await host.writeFile(currentFile, view.state.doc.toString());
    dirty.delete(currentFile);
    saveStatus.textContent = ar.saved;
  } catch (e) {
    saveStatus.textContent = ar.saveFailed;
    log(String(e));
  }
  updateTabs();
}

function renderFiles() {
  fileList.replaceChildren();
  for (const f of project.files) {
    const li = h("li", f === currentFile ? "active" : "");
    const b = h("button", "file-btn");
    const name = h("bdi", "", f);
    name.setAttribute("dir", "ltr");
    b.append(name);
    b.onclick = () => void openFile(f);
    li.append(b);
    fileList.append(li);
  }
}

function updateTabs() {
  tabBar.replaceChildren();
  if (!currentFile) return;
  const tab = h("span", "tab active");
  const name = h("bdi", "", currentFile);
  name.setAttribute("dir", "ltr");
  tab.append(name);
  if (dirty.has(currentFile)) tab.append(h("span", "dirty", " ●"));
  tabBar.append(tab);
  saveStatus.textContent = dirty.has(currentFile) ? ar.unsaved : ar.saved;
}

function updatePos() {
  if (!view) return;
  const head = view.state.selection.main.head;
  const line = view.state.doc.lineAt(head);
  posStatus.textContent = ar.position(line.number, head - line.from + 1);
  const dir = fileDirection(view.state);
  dirToggle.textContent = dir === "rtl" ? ar.dirRtl : ar.dirLtr;
  dirToggle.dataset.dir = dir;
  goals.setCodeDirection(dir);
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
  if (!view || !currentFile) return;
  const seq = ++goalSeq;
  const state = view.state;
  const head = state.selection.main.head;
  const line = state.doc.lineAt(head);
  const position = { line: line.number - 1, character: head - line.from };
  const uri = uriOf(currentFile);
  goals.setLoading();
  let goal: PlainGoal | null = null, term: PlainTermGoal | null = null;
  try {
    conn.client.sync();
    [goal, term] = await Promise.all([
      conn.plainGoal(uri, position).catch(() => null),
      conn.plainTermGoal(uri, position).catch(() => null),
    ]);
  } catch { /* server not ready yet */ }
  if (seq !== goalSeq || !view) return;
  goals.show(goal, term, diagnosticsAtCursor(view.state));
}

function onProgress(p: FileProgress) {
  if (!view || !currentFile || p.textDocument.uri !== uriOf(currentFile)) return;
  const doc = view.state.doc;
  const toPos = (l: number, c: number) => {
    if (l >= doc.lines) return doc.length;
    const line = doc.line(l + 1);
    return Math.min(line.from + c, line.to);
  };
  const ranges = p.processing.map((r) => ({
    from: toPos(r.range.start.line, r.range.start.character),
    to: toPos(r.range.end.line, r.range.end.character),
  }));
  view.dispatch({ effects: setProcessing.of(ranges) });
  progressStatus.textContent = p.processing.length
    ? ar.checking(p.processing[0].range.start.line + 1) : ar.checked;
  if (!p.processing.length) scheduleGoals();
}

// ---- Start --------------------------------------------------------------

async function loadProject(info: ProjectInfo) {
  project = info;
  projectLabel.textContent = info.root;
  projectLabel.setAttribute("dir", "ltr");
  states.clear();
  dirty.clear();
  conn = new LeanConnection(host, pathToUri(info.root));
  conn.onState((s) => {
    serverStatus.textContent = { starting: ar.serverStarting, ready: ar.serverReady,
      restarting: ar.serverRestarting, failed: ar.serverFailed }[s];
    serverStatus.dataset.state = s;
    if (s === "ready") scheduleGoals();
  });
  conn.onProgress(onProgress);
  conn.onLog(log);
  await conn.start();
  log("Lean server: " + conn.command);
  const first = info.files.find((f) => /Basic\.lean$/.test(f)) ?? info.files[0];
  currentFile = null;
  if (view) { view.destroy(); view = null; }
  if (first) await openFile(first); else renderFiles();
}

openFolderBtn.onclick = async () => {
  const info = await host.chooseProject();
  if (info) await loadProject(info);
};
if (host.kind !== "tauri") openFolderBtn.hidden = true;

async function boot() {
  try {
    await loadProject(await host.projectInfo());
  } catch (e) {
    serverStatus.textContent = ar.serverFailed;
    log(String(e));
    logPanel.hidden = false;
  }
}
void boot();
