"""The `katib` command.

    katib [folder or file]         open a Lean or AlBurhan project (default: this folder);
                                   a .lean or .brhn file opens its project and the file
    katib example [folder]         copy the small Arabic example project
    katib --help
"""
from __future__ import annotations

import argparse
import asyncio
import errno
import os
import secrets
import shutil
import socket
import sys
import webbrowser
from pathlib import Path
from urllib.parse import quote

from . import __version__
from .project import is_lake
from .server import Server, serve, parse_cmd, STATIC, PAGES_URL

EXAMPLES = Path(__file__).parent / "examples"


def project_root(path: Path) -> Path:
    """A .lean or .brhn file opens the project that holds it."""
    if path.is_file():
        folder = path.parent
        for p in [folder, *folder.parents]:
            if is_lake(p):
                return p
        return folder
    return path


def free_port(start: int) -> int:
    for port in range(start, start + 50):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind(("127.0.0.1", port))
                return port
            except OSError as e:
                if e.errno not in (errno.EADDRINUSE, getattr(errno, "WSAEADDRINUSE", -1), errno.EACCES):
                    raise
    raise SystemExit(f"No free port between {start} and {start + 49}; choose one with --port.")


def example(args: list[str]) -> int:
    dest = Path(args[0] if args else "alburhan-arabic").resolve()
    if dest.exists():
        print(f"{dest} already exists; choose another folder: katib example <folder>")
        return 1
    shutil.copytree(EXAMPLES / "alburhan-arabic", dest)
    print(f"The Arabic example project is in {dest}")
    print(f'Open it with:  katib "{dest}"')
    return 0


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    if argv[:1] == ["example"]:
        return example(argv[1:])
    ap = argparse.ArgumentParser(prog="katib", description="Katib (كاتب), the editor for AlBurhan and Lean 4, in your browser.")
    ap.add_argument("path", nargs="?", default=".", help="a Lean or AlBurhan project folder, or a .lean / .brhn file in it (default: this folder)")
    ap.add_argument("--port", type=int, default=8890, help="first port to try (default 8890)")
    ap.add_argument("--no-browser", action="store_true", help="do not open the browser, only print the address")
    ap.add_argument("--yes", action="store_true", help="install Lean without asking if it is missing")
    ap.add_argument("--version", action="version", version=f"katib {__version__}")
    a = ap.parse_args(argv)

    if hasattr(sys.stdout, "reconfigure"):
        try:
            # Arabic paths in a Windows console; each line at once, also into a file or a pipe
            sys.stdout.reconfigure(encoding="utf-8", errors="replace", line_buffering=True)
        except Exception:
            pass
    path = Path(a.path).expanduser()
    if not path.exists():
        print(f"Not found: {path}")
        return 1
    start = project_root(path.resolve())
    projects_dir = start.parent if is_lake(start) else start
    if not (STATIC / "index.html").is_file():
        print("This copy of Katib has no web page built (katib/static). Build it with scripts/build-wheel.sh.")
        return 1

    lsp_env = os.environ.get("KATIB_LSP_CMD") or os.environ.get("ALBURHAN_LSP_CMD")
    lsp_cmd = parse_cmd(lsp_env) if lsp_env else None
    if not lsp_cmd:
        # The project's Lean version, or, in a folder of files, the one AlBurhan is built with.
        from alburhan.cli import ensure_alburhan_lean
        ensure_alburhan_lean(start, a.yes)

    token = secrets.token_hex(24)
    port = free_port(a.port)
    url = f"http://127.0.0.1:{port}/?token={token}"
    if start != Path(start.anchor):
        url += "&project=" + quote(str(start))
    if path.is_file():
        try:
            url += "&file=" + quote(path.resolve().relative_to(start).as_posix())
        except ValueError:
            pass

    def ready(_srv):
        print(f"Katib {__version__}: {start}")
        print("Open this address in your browser (it is only for you, keep it private):")
        print(f"    {url}")
        print("Or use Katib on GitHub Pages with this link (also private):")
        print(f"    {PAGES_URL}#bridge=" + quote(f"ws://127.0.0.1:{port}/lsp?token={token}", safe=""))
        print("Press Ctrl+C to stop Katib.")
        if not a.no_browser:
            try:
                webbrowser.open(url)
            except Exception:
                pass

    server = Server(start, projects_dir, token, port, lsp_cmd)
    try:
        asyncio.run(serve(server, ready))
    except KeyboardInterrupt:
        print("\nKatib stopped.")
    return 0
