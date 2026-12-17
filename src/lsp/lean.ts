// Lean's language server, seen from the editor.
//
// @codemirror/lsp-client does the standard LSP work (initialize, document
// sync, diagnostics, hover, completion). This file adds what is specific
// to Lean: goals at the cursor ($/lean/plainGoal, $/lean/plainTermGoal)
// and the checking progress notification ($/lean/fileProgress).

import { LSPClient, type Transport, serverDiagnostics, hoverTooltips,
  serverCompletionSource, jumpToDefinitionKeymap, findReferencesKeymap } from "@codemirror/lsp-client";
import { keymap } from "@codemirror/view";
import { EditorState } from "@codemirror/state";
import { autocompletion, type CompletionContext } from "@codemirror/autocomplete";
import { typingAbbreviation } from "../editor/abbrev";
import type { Host } from "../host";
import { KatibWorkspace } from "./workspace";
import { forAlBurhanDeep } from "../project/sources";
import { arabicMessage } from "./messages";
import { HIDDEN_HEADER, HIDDEN_LINES, applyChange, needsHiddenHeader, shiftLines } from "./header";

function leanCompletions(ctx: CompletionContext) {
  return typingAbbreviation(ctx.state) ? null : serverCompletionSource(ctx);
}

export interface Position { line: number; character: number }
export interface Range { start: Position; end: Position }

/** Result of $/lean/plainGoal. */
export interface PlainGoal { rendered: string; goals: string[] }
/** Result of $/lean/plainTermGoal. */
export interface PlainTermGoal { goal: string; range: Range }
/** Params of $/lean/fileProgress. */
export interface FileProgress {
  textDocument: { uri: string; version?: number };
  processing: Array<{ range: Range; kind?: number }>;
}

type Listener<T> = (value: T) => void;

/** Requests whose answers are text shown to the user (or typed in by completion). */
const SHOWN = /"method"\s*:\s*"(?:textDocument\/(?:hover|completion|signatureHelp)|completionItem\/resolve|\$\/lean\/plain(?:Term)?Goal)"/;

/** A Transport for lsp-client that goes through the host.
 *
 *  In an AlBurhan file, Arabic names are written as they are: `مربع`, not
 *  `«مربع»`. Lean's answers still put them in «» (its own parser needs them),
 *  so for AlBurhan files the transport takes the «» off goals, hovers,
 *  completions and messages before the editor sees them, and translates the
 *  common phrases of its messages into Arabic (src/lsp/messages.ts). */
export class HostTransport implements Transport {
  private handlers = new Set<(m: string) => void>();
  /** Ids of pending requests about an AlBurhan file. */
  private alburhanIds = new Set<number | string>();
  private lastCompletionAlBurhan = false;
  /** AlBurhan files open in Lean: their text as the editor has it, and whether
   *  Lean gets the hidden `import AlBurhan` line (src/lsp/header.ts). */
  private open = new Map<string, { text: string; hidden: boolean }>();
  /** Ids of pending requests about a file with the hidden line. */
  private shiftedIds = new Set<number | string>();
  isAlBurhan: (uri: string) => boolean = () => false;
  /** Files that may start without `import AlBurhan` (`.brhn` files). */
  mayHideImport: (uri: string) => boolean = () => false;
  constructor(private host: Host) {}

  private hidden = (uri: string) => this.open.get(uri)?.hidden === true;
  private out(m: unknown) {
    const s = typeof m === "string" ? m : JSON.stringify(m);
    this.host.sendLsp(s).catch((e) => console.error("LSP send failed", e));
  }

  send(message: string) {
    let m: any = null;
    try { m = JSON.parse(message); } catch { /* not JSON: send as is */ }
    if (!m) { this.out(message); return; }
    const uri: unknown = m.params?.textDocument?.uri;
    if (SHOWN.test(message)) {
      let alburhan = typeof uri === "string" && this.isAlBurhan(uri);
      if (m.method === "textDocument/completion") this.lastCompletionAlBurhan = alburhan;
      if (m.method === "completionItem/resolve") alburhan = this.lastCompletionAlBurhan;
      if (alburhan && m.id !== undefined) {
        this.alburhanIds.add(m.id);
        if (this.alburhanIds.size > 200) this.alburhanIds.delete(this.alburhanIds.values().next().value!);
      }
    }
    if (typeof uri !== "string") { this.out(message); return; }

    if (m.method === "textDocument/didOpen") {
      if (!this.mayHideImport(uri)) { this.out(message); return; }
      const text: string = m.params.textDocument.text ?? "";
      const hidden = needsHiddenHeader(text);
      this.open.set(uri, { text, hidden });
      if (hidden) m.params.textDocument.text = HIDDEN_HEADER + text;
      this.out(m);
      return;
    }
    const doc = this.open.get(uri);
    if (m.method === "textDocument/didChange" && doc) {
      let text = doc.text;
      for (const c of m.params.contentChanges ?? []) text = applyChange(text, c);
      const hidden = needsHiddenHeader(text);
      if (hidden !== doc.hidden) {
        // An `import` line was written or taken away: Lean reads the file anew.
        this.out({ jsonrpc: "2.0", method: "textDocument/didClose", params: { textDocument: { uri } } });
        this.out({ jsonrpc: "2.0", method: "textDocument/didOpen", params: { textDocument: {
          uri, languageId: "lean4", version: m.params.textDocument.version, text: (hidden ? HIDDEN_HEADER : "") + text } } });
      } else if (hidden) {
        m.params.contentChanges = (m.params.contentChanges ?? []).map((c: any) =>
          c.range ? { ...c, range: shiftLines(c.range, HIDDEN_LINES, () => true, true) } : { ...c, text: HIDDEN_HEADER + c.text });
        this.out(m);
      } else this.out(m);
      this.open.set(uri, { text, hidden });
      return;
    }
    if (m.method === "textDocument/didClose") { this.open.delete(uri); this.out(message); return; }
    if (this.hidden(uri)) {
      // A request about a file with the hidden line: one line down for Lean.
      m.params = shiftLines(m.params, HIDDEN_LINES, this.hidden, true);
      if (m.id !== undefined && m.method !== undefined) {
        this.shiftedIds.add(m.id);
        if (this.shiftedIds.size > 200) this.shiftedIds.delete(this.shiftedIds.values().next().value!);
      }
      this.out(m);
      return;
    }
    this.out(message);
  }
  subscribe(h: (m: string) => void) { this.handlers.add(h); }
  unsubscribe(h: (m: string) => void) { this.handlers.delete(h); }
  deliver(m: string) {
    if ([...this.open.values()].some((d) => d.hidden)) m = this.unshift(m);
    if (m.includes('"textDocument/publishDiagnostics"')) m = this.inArabic(m);
    if (m.includes("«") || m.includes(" → ")) m = this.forAlBurhan(m);
    for (const h of this.handlers) h(m);
  }
  /** Lean's positions in files with the hidden line, one line up for the editor. */
  private unshift(m: string): string {
    try {
      const msg = JSON.parse(m);
      if (msg.id !== undefined && msg.method === undefined && this.shiftedIds.delete(msg.id)) {
        msg.result = shiftLines(msg.result, -HIDDEN_LINES, this.hidden, true);
        return JSON.stringify(msg);
      }
      const uri = msg.params?.uri ?? msg.params?.textDocument?.uri;
      if (msg.method !== undefined && typeof uri === "string" && this.hidden(uri)) {
        msg.params = shiftLines(msg.params, -HIDDEN_LINES, this.hidden, true);
        return JSON.stringify(msg);
      }
      if (msg.id !== undefined && msg.method === undefined && msg.result && typeof msg.result === "object") {
        // Answers about other files may point into one with the hidden line (a definition).
        const shifted = shiftLines(msg.result, -HIDDEN_LINES, this.hidden, false);
        if (JSON.stringify(shifted) !== JSON.stringify(msg.result)) { msg.result = shifted; return JSON.stringify(msg); }
      }
    } catch { /* not JSON: pass it on */ }
    return m;
  }
  /** The messages of an AlBurhan file, in Arabic. */
  private inArabic(m: string): string {
    try {
      const msg = JSON.parse(m);
      if (msg.method !== "textDocument/publishDiagnostics" || typeof msg.params?.uri !== "string" ||
        !this.isAlBurhan(msg.params.uri) || !Array.isArray(msg.params.diagnostics)) return m;
      for (const d of msg.params.diagnostics) if (typeof d.message === "string") d.message = arabicMessage(d.message);
      return JSON.stringify(msg);
    } catch { return m; }
  }
  /** Lean's answers and messages for an AlBurhan file, as AlBurhan writes them (forAlBurhanText). */
  private forAlBurhan(m: string): string {
    try {
      const msg = JSON.parse(m);
      if (msg.id !== undefined && msg.method === undefined && this.alburhanIds.delete(msg.id)) {
        msg.result = forAlBurhanDeep(msg.result);
        return JSON.stringify(msg);
      }
      if (msg.method === "textDocument/publishDiagnostics" && typeof msg.params?.uri === "string" && this.isAlBurhan(msg.params.uri)) {
        msg.params.diagnostics = forAlBurhanDeep(msg.params.diagnostics);
        return JSON.stringify(msg);
      }
    } catch { /* not JSON: pass it on */ }
    return m;
  }
}


export type ServerState = "starting" | "ready" | "restarting" | "failed";

export class LeanConnection {
  readonly client: LSPClient;
  private transport: HostTransport;
  private progressListeners = new Set<Listener<FileProgress>>();
  private stateListeners = new Set<Listener<ServerState>>();
  private logListeners = new Set<Listener<string>>();
  private restarts = 0;
  command = "";

  constructor(private host: Host, rootUri: string) {
    this.transport = new HostTransport(host);
    this.client = new LSPClient({
      rootUri,
      workspace: (c) => new KatibWorkspace(c),
      // Lean answers goal requests only once the file is checked up to the
      // cursor, which can take a while on a big file.
      timeout: 120_000,
      extensions: [
        serverDiagnostics(),
        hoverTooltips({ hoverTime: 350 }),
        // Lean's completions, except while a \ abbreviation is typed
        // (src/editor/abbrev.ts).
        autocompletion(),
        EditorState.languageData.of(() => [{ autocomplete: leanCompletions }]),
        keymap.of([...jumpToDefinitionKeymap, ...findReferencesKeymap]),
      ],
      notificationHandlers: {
        "$/lean/fileProgress": (_c, params: FileProgress) => {
          for (const l of this.progressListeners) l(params);
          return true;
        },
      },
    });
  }

  async start() {
    this.setState("starting");
    try {
      const { command } = await this.host.startLsp(
        (m) => this.transport.deliver(m),
        (code) => this.onExit(code),
        (line) => { for (const l of this.logListeners) l(line); },
      );
      this.command = command;
      this.client.connect(this.transport);
      await this.client.initializing;
      this.setState("ready");
      // A server that stays up for a minute resets the restart budget.
      const restartsNow = this.restarts;
      setTimeout(() => { if (this.restarts === restartsNow) this.restarts = 0; }, 60_000);
    } catch (e) {
      this.log(String(e));
      this.setState("failed");
    }
  }

  /** Stop using this server, because another project opens: nothing more is
   *  sent to it and it is not restarted. Call it before closing the editors,
   *  or their `didClose` (sent a moment later) would reach the next project's
   *  server before its `initialize`, and real Lean stops on that. */
  dispose() {
    this.disposed = true;
    this.client.disconnect();
  }
  private disposed = false;

  private async onExit(code: number | null) {
    if (this.disposed) return;
    this.client.disconnect();
    this.log(`Lean server stopped (exit code ${code ?? "?"})`);
    if (++this.restarts > 5) { this.setState("failed"); return; }
    this.setState("restarting");
    await new Promise((r) => setTimeout(r, 1000));
    await this.start();
  }

  private setState(s: ServerState) { for (const l of this.stateListeners) l(s); }
  private log(line: string) { for (const l of this.logListeners) l(line); }

  onProgress(l: Listener<FileProgress>) { this.progressListeners.add(l); }
  onState(l: Listener<ServerState>) { this.stateListeners.add(l); }
  onLog(l: Listener<string>) { this.logListeners.add(l); }

  get workspace() { return this.client.workspace as KatibWorkspace; }

  /** Which files are AlBurhan files (their Arabic names are shown without «»). */
  set isAlBurhan(test: (uri: string) => boolean) { this.transport.isAlBurhan = test; }
  /** Which files may start without `import AlBurhan` (Katib adds it for Lean). */
  set mayHideImport(test: (uri: string) => boolean) { this.transport.mayHideImport = test; }

  /** Tell Lean a file was saved (it may then report that files importing it are out of date). */
  didSave(uri: string) {
    if (this.client.connected) this.client.notification("textDocument/didSave", { textDocument: { uri } });
  }

  /** Check a file again from the start, rebuilding what it imports. */
  restartFile(uri: string) { return this.workspace.restartFile(uri); }

  plainGoal(uri: string, position: Position) {
    return this.client.request<object, PlainGoal | null>("$/lean/plainGoal",
      { textDocument: { uri }, position });
  }

  plainTermGoal(uri: string, position: Position) {
    return this.client.request<object, PlainTermGoal | null>("$/lean/plainTermGoal",
      { textDocument: { uri }, position });
  }
}
