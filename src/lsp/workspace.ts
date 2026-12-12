// Several files open at once against one Lean server.
//
// @codemirror/lsp-client keeps a "workspace": the files the server knows are
// open. Katib keeps one editor per open tab, so each file stays open in Lean
// (didOpen once, didClose when its tab closes) and Lean keeps its checked
// state while you move between tabs. This workspace also:
//   * opens a file in a tab when Lean points to another file (go to
//     definition, find references),
//   * lets the list of references show files that are not open,
//   * "restarts" a file (didClose + didOpen), which makes Lean rebuild the
//     imports of that file. Katib does this for the files that import a
//     file you just saved, so they see your change.

import { Workspace, LSPPlugin, type WorkspaceFile, type LSPClient } from "@codemirror/lsp-client";
import { Text } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { uriKey } from "../host/types";

type WorkspaceFileUpdate = ReturnType<Workspace["syncFiles"]>[number];

class KatibFile implements WorkspaceFile {
  constructor(public uri: string, public languageId: string, public version: number,
              public doc: Text, public view: EditorView | null) {}
  getView() { return this.view; }
}

export interface WorkspaceHooks {
  /** Show the file with this URI in an editor (open a tab if needed). */
  display(uri: string): Promise<EditorView | null>;
  /** Text of a file that is not open, for the list of references. */
  read(uri: string): Promise<string | null>;
}

export class KatibWorkspace extends Workspace {
  files: KatibFile[] = [];
  /** Text of files read for the list of references without being opened. */
  readonly closedDocs = new Map<string, Text>();
  private versions: Record<string, number> = Object.create(null);
  static hooks: WorkspaceHooks = { display: async () => null, read: async () => null };

  constructor(client: LSPClient) {
    super(client);
    // The list of references maps every result through a "workspace
    // mapping", which only knows open files and throws for the others, so
    // a reference in a file that is not open would empty the whole list.
    // Map positions in those files directly (they have no unsaved edits).
    const make = client.workspaceMapping.bind(client);
    client.workspaceMapping = () => {
      const mapping = make();
      const own = mapping.mapPosition.bind(mapping);
      mapping.mapPosition = ((uri: string, pos: { line: number; character: number }, ...rest: any[]) => {
        const open = this.getFile(uri);
        if (open && open.uri !== uri) return own(open.uri, pos, ...rest);
        const doc = !open && this.closedDocs.get(uri);
        if (!doc) return own(uri, pos, ...rest);
        if (pos.line >= doc.lines) return doc.length;
        const line = doc.line(pos.line + 1);
        return Math.min(line.from + pos.character, line.to);
      }) as typeof mapping.mapPosition;
      return mapping;
    };
  }

  private nextVersion(uri: string) {
    return (this.versions[uri] = (this.versions[uri] ?? -1) + 1);
  }

  getFile(uri: string): WorkspaceFile | null {
    const k = uriKey(uri);
    return this.files.find((f) => f.uri === uri) ?? this.files.find((f) => uriKey(f.uri) === k) ?? null;
  }

  syncFiles(): readonly WorkspaceFileUpdate[] {
    const out: WorkspaceFileUpdate[] = [];
    for (const file of this.files) {
      if (!file.view) continue;
      const plugin = LSPPlugin.get(file.view);
      if (!plugin) continue;
      const changes = plugin.unsyncedChanges;
      if (!changes.empty) {
        out.push({ changes, file, prevDoc: file.doc });
        file.doc = file.view.state.doc;
        file.version = this.nextVersion(file.uri);
        plugin.clear();
      }
    }
    return out;
  }

  openFile(uri: string, languageId: string, view: EditorView) {
    const old = this.files.find((f) => f.uri === uri);
    if (old) { old.view = view; return; } // the same tab, rebuilt
    const file = new KatibFile(uri, languageId, this.nextVersion(uri), view.state.doc, view);
    this.files.push(file);
    this.client.didOpen(file);
  }

  closeFile(uri: string, view: EditorView) {
    const file = this.files.find((f) => f.uri === uri);
    if (!file || (file.view && file.view !== view)) return;
    this.files = this.files.filter((f) => f !== file);
    this.client.didClose(uri);
  }

  async requestFile(uri: string): Promise<WorkspaceFile | null> {
    const open = this.getFile(uri);
    if (open) return open;
    const text = await KatibWorkspace.hooks.read(uri).catch(() => null);
    if (text === null) return null;
    const doc = Text.of(text.split(/\r?\n/));
    this.closedDocs.set(uri, doc);
    return new KatibFile(uri, "lean4", 0, doc, null);
  }

  async displayFile(uri: string): Promise<EditorView | null> {
    return KatibWorkspace.hooks.display(uri);
  }

  /** Close and reopen a file in Lean, so it is checked again against the
   *  current version of everything it imports. */
  restartFile(uri: string): boolean {
    const file = this.files.find((f) => f.uri === uri);
    if (!file || !this.client.connected) return false;
    this.client.sync();
    this.client.didClose(uri);
    file.version = this.nextVersion(uri);
    file.doc = file.view ? file.view.state.doc : file.doc;
    this.client.didOpen(file);
    return true;
  }
}
