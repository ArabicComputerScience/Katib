"""Files of a Lean project, for the page: list, read, write, create,
rename, delete. Every path the page sends is checked to stay inside the
open project (also through links), the same rules as the desktop app
(src-tauri/src/files.rs) and the Node bridge (scripts/ws-bridge.mjs)."""
from __future__ import annotations

import os
import shutil
import sys
from pathlib import Path

SKIP = {".lake", ".git", "build", "lake-packages", "node_modules", "target"}
# Lake packages that are large and declare no Burhan syntax.
BIG_PACKAGES = {"mathlib", "batteries", "aesop", "qq", "proofwidgets", "plausible",
                "leansearchclient", "importgraph", "cli", "lean4-cli", "std", "doc-gen4", "verso"}
CASE_INSENSITIVE = sys.platform in ("win32", "darwin")


def shown(name: str) -> bool:
    return name.endswith((".lean", ".md")) or name in ("lakefile.toml", "lean-toolchain")


def list_files(folder: Path, rel: str = "", out: list[str] | None = None, keep=shown, depth: int = 0) -> list[str]:
    out = [] if out is None else out
    if depth > 10 or len(out) > 3000:
        return out
    try:
        entries = sorted(os.scandir(folder), key=lambda e: e.name)
    except OSError:
        return out
    for e in entries:
        try:
            is_dir = e.is_dir()
        except OSError:
            continue
        if is_dir:
            if e.name not in SKIP and not e.name.startswith("."):
                list_files(Path(e.path), rel + e.name + "/", out, keep, depth + 1)
        elif keep(e.name):
            out.append(rel + e.name)
    return out


def is_lake(folder: Path) -> bool:
    return any((folder / f).is_file() for f in ("lakefile.lean", "lakefile.toml", "lean-toolchain"))


def project_info(root: Path) -> dict:
    packages: list[str] = []
    pkg_dir = root / ".lake" / "packages"
    if pkg_dir.is_dir():
        for e in sorted(os.scandir(pkg_dir), key=lambda e: e.name):
            if e.is_dir() and e.name.lower() not in BIG_PACKAGES:
                list_files(Path(e.path), f".lake/packages/{e.name}/", packages, lambda n: n.endswith(".lean"))
    return {"root": str(root), "files": list_files(root), "packages": packages[:1500], "lake": is_lake(root)}


def list_projects(start: Path, projects_dir: Path) -> list[dict]:
    """The starting project, and every folder (one or two levels down in
    `projects_dir`) that is a Lean project."""
    out = [{"name": start.name, "path": str(start)}]

    def add(p: Path) -> None:
        if not any(o["path"] == str(p) for o in out):
            try:
                name = str(p.relative_to(projects_dir)) or p.name
            except ValueError:
                name = p.name
            out.append({"name": name.replace("\\", "/") if name != "." else p.name, "path": str(p)})

    if is_lake(projects_dir):
        add(projects_dir)
    try:
        entries = sorted(os.scandir(projects_dir), key=lambda e: e.name)
    except OSError:
        entries = []
    for e in entries:
        if not e.is_dir() or e.name.startswith(".") or e.name in SKIP:
            continue
        p = Path(e.path)
        if is_lake(p):
            add(p)
            continue
        try:
            for f in sorted(os.scandir(p), key=lambda f: f.name):
                if f.is_dir() and not f.name.startswith(".") and is_lake(Path(f.path)):
                    add(Path(f.path))
        except OSError:
            pass
    return out


def _norm(p: str) -> str:
    return os.path.normcase(os.path.normpath(p))


def _within(child: str, parent: str) -> bool:
    c, p = _norm(child), _norm(parent)
    return c == p or c.startswith(p.rstrip(os.sep) + os.sep)


def inside(root: Path, rel) -> Path:
    """The path of `rel` inside `root`; refuses anything that leaves it."""
    if not isinstance(rel, str) or not rel or "\0" in rel:
        raise ValueError("outside the project")
    parts = rel.replace("\\", "/").split("/")
    if rel.startswith(("/", "\\")) or os.path.isabs(rel) or ".." in parts or (len(rel) > 1 and rel[1] == ":"):
        raise ValueError("outside the project")
    p = Path(os.path.normpath(os.path.join(root, *[x for x in parts if x not in ("", ".")])))
    if not _within(str(p), str(root)):
        raise ValueError("outside the project")
    existing = p
    while not os.path.lexists(existing) and existing != existing.parent:
        existing = existing.parent
    if not _within(os.path.realpath(existing), os.path.realpath(root)):
        raise ValueError("outside the project")
    return p


def inside_not_root(root: Path, rel) -> Path:
    p = inside(root, rel)
    if _norm(str(p)) == _norm(str(root)):
        raise ValueError("this is the project folder itself")
    return p


class Project:
    """What one page may do: one open project at a time, chosen among
    the projects next to the starting one."""

    def __init__(self, start: Path, projects_dir: Path):
        self.start = start
        self.projects_dir = projects_dir
        self.root = start

    def handle(self, msg: dict):
        op = msg.get("op")
        if op == "projectInfo":
            return project_info(self.root)
        if op == "listProjects":
            return list_projects(self.start, self.projects_dir)
        if op == "openProject":
            wanted = str(msg.get("path", ""))
            for o in list_projects(self.start, self.projects_dir):
                if _norm(o["path"]) == _norm(os.path.abspath(wanted)):
                    self.root = Path(o["path"])
                    return project_info(self.root)
            raise ValueError("not a project Katib may open: " + wanted)
        if op == "read":
            with open(inside(self.root, msg.get("path")), encoding="utf-8", newline="") as f:
                return f.read()  # keep Windows line ends as they are
        if op == "write":
            p = inside(self.root, msg.get("path"))
            p.parent.mkdir(parents=True, exist_ok=True)
            text = msg.get("text")
            if not isinstance(text, str):
                raise ValueError("no text to write")
            with open(p, "w", encoding="utf-8", newline="") as f:
                f.write(text)
            return None
        if op == "mkdir":
            p = inside_not_root(self.root, msg.get("path"))
            if os.path.lexists(p):
                raise ValueError("a file or folder with this name already exists")
            p.mkdir(parents=True)
            return None
        if op == "delete":
            p = inside_not_root(self.root, msg.get("path"))
            if p.is_dir() and not p.is_symlink():
                shutil.rmtree(p)
            else:
                p.unlink()
            return None
        if op == "rename":
            src = inside_not_root(self.root, msg.get("from"))
            dst = inside_not_root(self.root, msg.get("to"))
            if not os.path.lexists(src):
                raise ValueError("the file to rename was not found")
            same = CASE_INSENSITIVE and _norm(str(src)) == _norm(str(dst))
            if os.path.lexists(dst) and not same:
                raise ValueError("a file or folder with the new name already exists")
            if _within(str(dst), str(src)) and not same:
                raise ValueError("a folder cannot move inside itself")
            dst.parent.mkdir(parents=True, exist_ok=True)
            os.rename(src, dst)
            return None
        if op == "readExternal":
            # Lean sources outside the project (Lean's library, packages), read-only.
            path = msg.get("path")
            if not isinstance(path, str) or not os.path.isabs(path) or not path.endswith(".lean"):
                raise ValueError("only Lean source files")
            with open(path, encoding="utf-8", newline="") as f:
                return f.read()
        raise ValueError(f"unknown op {op}")
