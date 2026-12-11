// Host over a WebSocket, talking to scripts/ws-bridge.mjs.
// Protocol (JSON text frames):
//   client -> bridge: {t:"start"} | {t:"lsp", m} | {t:"req", id, op, path?, text?}
//   bridge -> client: {t:"started", command} | {t:"lsp", m} | {t:"exit", code}
//                     | {t:"log", line} | {t:"res", id, ok, value?, error?}

import type { Host, ProjectInfo } from "./types";

export class WebSocketHost implements Host {
  readonly kind = "websocket" as const;
  private ws: WebSocket;
  private ready: Promise<void>;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  private onMessage: (m: string) => void = () => {};
  private onExit: (code: number | null) => void = () => {};
  private onLog: (l: string) => void = () => {};
  private started: ((cmd: string) => void) | null = null;

  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ready = new Promise((resolve, reject) => {
      this.ws.onopen = () => resolve();
      this.ws.onerror = () => reject(new Error("cannot reach the Lean bridge at " + url));
    });
    this.ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.t === "lsp") this.onMessage(msg.m);
      else if (msg.t === "exit") this.onExit(msg.code);
      else if (msg.t === "log") this.onLog(msg.line);
      else if (msg.t === "started") this.started?.(msg.command);
      else if (msg.t === "res") {
        const p = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.ok) p?.resolve(msg.value); else p?.reject(new Error(msg.error));
      }
    };
  }

  private async send(obj: unknown) {
    await this.ready;
    this.ws.send(JSON.stringify(obj));
  }

  private request<T>(op: string, extra: object = {}): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.send({ t: "req", id, op, ...extra }).catch(reject);
    });
  }

  async startLsp(onMessage: (m: string) => void, onExit: (code: number | null) => void,
                 onLog: (l: string) => void) {
    this.onMessage = onMessage;
    this.onExit = onExit;
    this.onLog = onLog;
    const command = new Promise<string>((r) => (this.started = r));
    await this.send({ t: "start" });
    return { command: await command };
  }

  sendLsp(message: string) { return this.send({ t: "lsp", m: message }); }
  projectInfo() { return this.request<ProjectInfo>("projectInfo"); }
  async chooseProject() { return null; }
  readFile(path: string) { return this.request<string>("read", { path }); }
  writeFile(path: string, text: string) { return this.request<void>("write", { path, text }); }
}
