import { invoke, Channel } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import type { Host, ProjectInfo, ProjectChoice } from "./types";

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export class TauriHost implements Host {
  readonly kind = "tauri" as const;
  private generation = 0;
  private unlisten: Array<() => void> = [];

  async startLsp(onMessage: (m: string) => void, onExit: (code: number | null) => void,
                 onLog: (line: string) => void) {
    this.unlisten.forEach((u) => u());
    this.unlisten = [];
    const channel = new Channel<string>();
    channel.onmessage = onMessage;
    const info = await invoke<{ generation: number; command: string }>("lsp_start", { onMessage: channel });
    this.generation = info.generation;
    this.unlisten.push(await listen<{ generation: number; code: number | null }>("lsp-exit", (e) => {
      if (e.payload.generation === this.generation) onExit(e.payload.code);
    }));
    this.unlisten.push(await listen<string>("lsp-stderr", (e) => onLog(e.payload)));
    return { command: info.command };
  }

  sendLsp(message: string) {
    return invoke<void>("lsp_send", { message });
  }

  projectInfo() {
    return invoke<ProjectInfo>("project_info");
  }

  async chooseProject() {
    const dir = await open({ directory: true, multiple: false, title: "اختر مجلد المشروع" });
    if (typeof dir !== "string") return null;
    return invoke<ProjectInfo>("open_project", { path: dir });
  }

  /** The desktop app opens any folder with the dialog; recent folders are kept by the page. */
  async listProjects(): Promise<ProjectChoice[]> { return []; }

  openProject(path: string) {
    return invoke<ProjectInfo>("open_project", { path });
  }

  readFile(path: string) {
    return invoke<string>("read_text_file", { path });
  }

  readExternal(path: string) {
    return invoke<string>("read_external_file", { path });
  }

  writeFile(path: string, contents: string) {
    return invoke<void>("write_text_file", { path, contents });
  }

  createFolder(path: string) {
    return invoke<void>("create_folder", { path });
  }
  deletePath(path: string) {
    return invoke<void>("delete_path", { path });
  }
  renamePath(from: string, to: string) {
    return invoke<void>("rename_path", { from, to });
  }
}
