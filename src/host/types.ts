// The "host" is whatever runs the Lean server and touches the disk.
// In the desktop app it is the Rust core (tauri.ts); in a browser it is a
// small WebSocket bridge (websocket.ts), used for development and, later,
// for a web version backed by a Lean server on a cluster.
// Keeping every Tauri call behind this interface is what keeps a switch to
// Electron, or to the web, cheap.

export interface ProjectInfo {
  /** Absolute path of the project folder. */
  root: string;
  /** Files relative to `root`, with "/" separators: `.lean` and `.brhn` sources,
   *  plus the lakefile, lean-toolchain and Markdown notes, which open as plain text. */
  files: string[];
  /** `.lean` files of the Lake packages (`.lake/packages/...`, big libraries
   *  left out), read only to learn the Arabic words they declare. */
  packages?: string[];
  /** True when the folder is a Lake project (it has a lakefile or a lean-toolchain). */
  lake?: boolean;
  /** When a source file was opened (not a folder): its path relative to `root`. */
  file?: string;
  /** `root` as the user knows it on their computer, when that differs (Docker:
   *  `C:\Users\name\proj` for the container's `/host/c/Users/name/proj`). */
  shownRoot?: string;
}

/** One entry of a folder, as the "open a project" window lists it. */
export interface FolderEntry {
  name: string;
  /** Absolute path, as the server reaches it (pass this back). */
  path: string;
  /** The same path as the user knows it on their computer, when it differs. */
  shown?: string;
  kind: "dir" | "file";
  /** A folder that is a Lake project (it has a lakefile or a lean-toolchain). */
  lake?: boolean;
  /** A folder with AlBurhan files (`.brhn`) directly inside. */
  alburhan?: boolean;
}

/** A folder seen from the "open a project" window. */
export interface FolderListing {
  /** Absolute path of the folder. */
  path: string;
  /** The same path as the user knows it on their computer, when it differs. */
  shown?: string;
  /** The folder above, or null at the top (a drive, `/`, or the folder Katib may not leave). */
  parent: string | null;
  /** Sub-folders, then the source files (`.lean`, `.brhn`) in it. */
  entries: FolderEntry[];
  /** True when this folder is itself a Lake project. */
  lake: boolean;
  /** Places to start from: drives on Windows, the home folder, the projects folder. */
  places: { name: string; path: string; shown?: string }[];
}

/** A project the user can switch to from the project menu. */
export interface ProjectChoice {
  /** What to show: the folder's name. */
  name: string;
  /** What to pass to `openProject`. */
  path: string;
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
  /** Projects that can be opened without a folder dialog (the Docker version
   *  lists the Lean projects under /projects). */
  listProjects(): Promise<ProjectChoice[]>;
  /** Open a project by path: a folder (the Lake project that holds it opens),
   *  or a `.lean` / `.brhn` file (its project opens, and `file` names it). */
  openProject(path: string): Promise<ProjectInfo>;
  /** List a folder for the "open a project" window (browser versions; the
   *  desktop app uses the system's folder dialog). Without a path: a folder
   *  near the open project. Undefined when the host has its own dialog. */
  browse?(path?: string): Promise<FolderListing>;
  readFile(relPath: string): Promise<string>;
  writeFile(relPath: string, text: string): Promise<void>;
  /** Make an empty folder in the project. */
  createFolder(relPath: string): Promise<void>;
  /** Delete a file, or a folder and everything in it (Katib asks first). */
  deletePath(relPath: string): Promise<void>;
  /** Rename or move a file or folder inside the project; never overwrites. */
  renamePath(from: string, to: string): Promise<void>;
  /** Read a `.lean` file outside the project (Lean's own library, Mathlib…),
   *  for go-to-definition. Read-only. */
  readExternal(absPath: string): Promise<string>;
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

/** Absolute path for a file:// URI (the reverse of pathToUri). */
export function uriToPath(uri: string): string | null {
  if (!uri.startsWith("file://")) return null;
  let p = uri.slice(7);
  // file://host/share/... is a Windows UNC path.
  if (!p.startsWith("/")) p = "//" + p;
  try { p = decodeURIComponent(p); } catch { /* keep as is */ }
  if (/^\/[A-Za-z]:/.test(p)) p = p.slice(1); // /C:/x -> C:/x
  return p;
}

/** A form of a path that is the same however it was written: "/" separators,
 *  lower-case drive letter, no trailing slash. Windows paths compare without case. */
export function pathKey(path: string): string {
  let p = path.replace(/\\/g, "/").replace(/\/+$/, "");
  if (/^[A-Za-z]:/.test(p)) p = (p[0].toLowerCase() + p.slice(1)).toLowerCase();
  return p;
}

/** Two URIs for the same file can differ (`%3A` or `:`, `C:` or `c:`). */
export function uriKey(uri: string): string {
  const p = uriToPath(uri);
  return p === null ? uri : "file:" + pathKey(p);
}

/** Path of `uri` relative to the project root, or null if the file is outside it. */
export function relFromUri(root: string, uri: string): string | null {
  const p = uriToPath(uri);
  if (p === null) return null;
  const r = pathKey(root), k = pathKey(p);
  if (!k.startsWith(r + "/")) return null;
  // Keep the original spelling of the relative part (case matters on Linux).
  const raw = p.replace(/\\/g, "/");
  return raw.slice(raw.length - (k.length - r.length - 1));
}
