// The project's files as a folder tree. Folders open and close with a click
// and remember their state; files that are open in a tab are marked.
// Right-click (or the ⋯ button, or F2 / Delete on a focused row) gives the
// file actions: new file, new folder, rename or move, delete.

import { ar } from "../i18n";

export interface TreeActions {
  newFile(dir: string): void;
  newFolder(dir: string): void;
  rename(path: string, folder: boolean): void;
  remove(path: string, folder: boolean): void;
}

export interface TreeNode {
  name: string;
  path: string;          // "" for the root, "A/B" for a folder, "A/B/C.lean" for a file
  children?: TreeNode[]; // folders only
}

export function buildTree(files: string[], folders: string[] = []): TreeNode {
  const root: TreeNode = { name: "", path: "", children: [] };
  for (const dir of folders) {
    let node = root;
    const parts = dir.split("/");
    parts.forEach((part, i) => {
      let next = node.children!.find((c) => c.children && c.name === part);
      if (!next) { next = { name: part, path: parts.slice(0, i + 1).join("/"), children: [] }; node.children!.push(next); }
      node = next;
    });
  }
  for (const f of files) {
    const parts = f.split("/");
    let node = root;
    parts.forEach((part, i) => {
      const path = parts.slice(0, i + 1).join("/");
      if (i === parts.length - 1) node.children!.push({ name: part, path });
      else {
        let next = node.children!.find((c) => c.children && c.name === part);
        if (!next) { next = { name: part, path, children: [] }; node.children!.push(next); }
        node = next;
      }
    });
  }
  const sort = (n: TreeNode) => {
    n.children?.sort((a, b) => (a.children ? 0 : 1) - (b.children ? 0 : 1) || a.name.localeCompare(b.name));
    n.children?.forEach(sort);
  };
  sort(root);
  return root;
}

export class FileTree {
  readonly dom = document.createElement("ul");
  private closed = new Set<string>();
  private files: string[] = [];
  private folders: string[] = [];
  private menu: HTMLElement | null = null;

  constructor(private onOpen: (path: string) => void, private actions?: TreeActions) {
    this.dom.className = "file-list tree";
    this.dom.addEventListener("contextmenu", (e) => {
      if (!this.actions) return;
      const btn = (e.target as HTMLElement).closest<HTMLElement>(".file-btn, .folder-btn");
      e.preventDefault();
      if (btn) this.showMenu(btn.dataset.path!, btn.classList.contains("folder-btn"), e.clientX, e.clientY);
      else this.showMenu("", true, e.clientX, e.clientY);
    });
    this.dom.addEventListener("keydown", (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>(".file-btn, .folder-btn");
      if (!btn || !this.actions) return;
      const folder = btn.classList.contains("folder-btn");
      if (e.key === "F2") { e.preventDefault(); this.actions.rename(btn.dataset.path!, folder); }
      else if (e.key === "Delete") { e.preventDefault(); this.actions.remove(btn.dataset.path!, folder); }
      else if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
        e.preventDefault();
        const r = btn.getBoundingClientRect();
        this.showMenu(btn.dataset.path!, folder, r.left + 20, r.bottom);
      }
    });
    document.addEventListener("mousedown", (e) => {
      if (this.menu && !this.menu.contains(e.target as Node)) this.closeMenu();
    });
  }

  /** The actions for a file or folder ("" = the project folder). */
  showMenu(path: string, folder: boolean, x: number, y: number) {
    this.closeMenu();
    const a = this.actions!;
    const dir = folder ? path : path.split("/").slice(0, -1).join("/");
    const menu = document.createElement("div");
    menu.className = "tree-menu";
    menu.setAttribute("role", "menu");
    const item = (label: string, run: () => void, cls = "") => {
      const b = document.createElement("button");
      b.className = "tree-menu-item " + cls;
      b.setAttribute("role", "menuitem");
      b.textContent = label;
      b.onclick = () => { this.closeMenu(); run(); };
      menu.append(b);
    };
    item(ar.newFile, () => a.newFile(dir), "act-new-file");
    item(ar.newFolder, () => a.newFolder(dir), "act-new-folder");
    if (path) {
      item(ar.renameOrMove, () => a.rename(path, folder), "act-rename");
      item(ar.deleteItem, () => a.remove(path, folder), "act-delete danger");
    }
    menu.addEventListener("keydown", (e) => {
      const items = [...menu.querySelectorAll<HTMLElement>(".tree-menu-item")];
      const i = items.indexOf(document.activeElement as HTMLElement);
      if (e.key === "Escape") this.closeMenu();
      else if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length].focus(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
    });
    document.body.append(menu);
    const r = menu.getBoundingClientRect();
    menu.style.left = Math.max(4, Math.min(x, innerWidth - r.width - 4)) + "px";
    menu.style.top = Math.max(4, Math.min(y, innerHeight - r.height - 4)) + "px";
    this.menu = menu;
    (menu.firstElementChild as HTMLElement).focus();
  }

  closeMenu() { this.menu?.remove(); this.menu = null; }

  render(files: string[], active: string | null, open: Set<string>, folders: string[] = this.folders) {
    this.files = files;
    this.folders = folders;
    this.dom.replaceChildren();
    const walk = (node: TreeNode, depth: number, into: HTMLElement) => {
      for (const c of node.children ?? []) {
        const li = document.createElement("li");
        if (c.children) {
          li.className = "folder" + (this.closed.has(c.path) ? " closed" : "");
          const b = document.createElement("button");
          b.className = "folder-btn";
          b.style.setProperty("--depth", String(depth));
          b.dataset.path = c.path;
          const name = document.createElement("bdi");
          name.textContent = c.name;
          b.append(name);
          b.onclick = () => {
            if (this.closed.has(c.path)) this.closed.delete(c.path); else this.closed.add(c.path);
            this.render(this.files, active, open, this.folders);
          };
          li.append(b);
          if (!this.closed.has(c.path)) {
            const ul = document.createElement("ul");
            walk(c, depth + 1, ul);
            li.append(ul);
          }
        } else {
          li.className = (c.path === active ? "active" : "") + (open.has(c.path) ? " open" : "");
          const b = document.createElement("button");
          b.className = "file-btn";
          b.dataset.path = c.path;
          b.title = c.path;
          b.style.setProperty("--depth", String(depth));
          const name = document.createElement("bdi");
          name.className = "file-name";
          name.setAttribute("dir", "auto");
          name.textContent = c.name;
          // The full path, shown instead of the name on a phone (no folders there).
          const full = document.createElement("bdi");
          full.className = "file-full";
          full.setAttribute("dir", "auto");
          full.textContent = c.path;
          b.append(name, full);
          b.onclick = () => this.onOpen(c.path);
          li.append(b);
        }
        into.append(li);
      }
    };
    walk(buildTree(files, folders), 0, this.dom);
  }
}
