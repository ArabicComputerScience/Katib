// Lean's language server, seen from the editor.
//
// @codemirror/lsp-client does the standard LSP work (initialize, document
// sync, diagnostics, hover, completion). This file adds what is specific
// to Lean: goals at the cursor ($/lean/plainGoal, $/lean/plainTermGoal)
// and the checking progress notification ($/lean/fileProgress).

import { LSPClient, type Transport, serverDiagnostics, hoverTooltips,
  serverCompletion, jumpToDefinitionKeymap, findReferencesKeymap } from "@codemirror/lsp-client";
import { keymap } from "@codemirror/view";
import type { Host } from "../host";
import { KatibWorkspace } from "./workspace";
import { withoutGuillemetsDeep } from "../project/sources";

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
 *  In a Burhan file, Arabic names are written as they are: `مربع`, not
 *  `«مربع»`. Lean's answers still put them in «» (its own parser needs them),
 *  so for Burhan files the transport takes the «» off goals, hovers,
 *  completions and messages before the editor sees them. */
export class HostTransport implements Transport {
  private handlers = new Set<(m: string) => void>();
  /** Ids of pending requests about a Burhan file. */
  private burhanIds = new Set<number | string>();
  private lastCompletionBurhan = false;
  isBurhan: (uri: string) => boolean = () => false;
  constructor(private host: Host) {}
  send(message: string) {
    if (SHOWN.test(message)) {
      try {
        const m = JSON.parse(message);
        let burhan = typeof m.params?.textDocument?.uri === "string" && this.isBurhan(m.params.textDocument.uri);
        if (m.method === "textDocument/completion") this.lastCompletionBurhan = burhan;
        if (m.method === "completionItem/resolve") burhan = this.lastCompletionBurhan;
        if (burhan && m.id !== undefined) {
          this.burhanIds.add(m.id);
          if (this.burhanIds.size > 200) this.burhanIds.delete(this.burhanIds.values().next().value!);
        }
      } catch { /* not JSON: send as is */ }
    }
    this.host.sendLsp(message).catch((e) => console.error("LSP send failed", e));
  }
  subscribe(h: (m: string) => void) { this.handlers.add(h); }
  unsubscribe(h: (m: string) => void) { this.handlers.delete(h); }
  deliver(m: string) {
    if (m.includes("«")) m = this.forBurhan(m);
    for (const h of this.handlers) h(m);
  }
  private forBurhan(m: string): string {
    try {
      const msg = JSON.parse(m);
      if (msg.id !== undefined && msg.method === undefined && this.burhanIds.delete(msg.id)) {
        msg.result = withoutGuillemetsDeep(msg.result);
        return JSON.stringify(msg);
      }
      if (msg.method === "textDocument/publishDiagnostics" && typeof msg.params?.uri === "string" && this.isBurhan(msg.params.uri)) {
        msg.params.diagnostics = withoutGuillemetsDeep(msg.params.diagnostics);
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
        serverCompletion(),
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

  /** Which files are Burhan files (their Arabic names are shown without «»). */
  set isBurhan(test: (uri: string) => boolean) { this.transport.isBurhan = test; }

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
