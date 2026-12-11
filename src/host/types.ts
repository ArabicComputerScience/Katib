// The "host" is whatever runs the Lean server and touches the disk.
// In the desktop app it is the Rust core (tauri.ts); in a browser it is a
// small WebSocket bridge (websocket.ts), used for development and, later,
// for a web version backed by a Lean server on a cluster.
// Keeping every Tauri call behind this interface is what keeps a switch to
// Electron, or to the web, cheap.

export interface ProjectInfo {
  /** Absolute path of the project folder. */
  root: string;
  /** `.lean` files relative to `root`, with "/" separators. */
  files: string[];
}

export interface Host {
  readonly kind: "tauri" | "websocket";
  /** Start (or restart) the language server for the open project. */
  startLsp(onMessage: (msg: string) => void, onExit: (code: number | null) => void,
           onLog: (line: string) => void): Promise<{ command: string }>;
  sendLsp(message: string): Promise<void>;
  projectInfo(): Promise<ProjectInfo>;
  /** Let the user pick another project folder. Null if cancelled or unsupported. */
  chooseProject(): Promise<ProjectInfo | null>;
  readFile(relPath: string): Promise<string>;
  writeFile(relPath: string, text: string): Promise<void>;
}

/** file:// URI for an absolute path, on Windows or Unix. */
export function pathToUri(path: string): string {
  let p = path.replace(/\\/g, "/");
  if (!p.startsWith("/")) p = "/" + p; // C:/x -> /C:/x
  return "file://" + p.split("/").map((seg) => encodeURIComponent(seg).replace(/%3A/g, ":")).join("/");
}

export function joinPath(root: string, rel: string): string {
  const sep = root.includes("\\") && !root.includes("/") ? "\\" : "/";
  return root.replace(/[\\/]+$/, "") + sep + rel.split("/").join(sep);
}
