"""Katib's local server: serves the page and, on /lsp, a WebSocket that
relays Lean's language server and the project's files. Same protocol as
scripts/ws-bridge.mjs (see src/host/websocket.ts).

Only this computer can connect (127.0.0.1), and only with the token printed
in the address, like Jupyter: Lean code can run programs, so nobody else
should reach the server. Pages from other web sites are refused, except Katib
on GitHub Pages, which still needs the token.
"""
from __future__ import annotations

import asyncio
import hmac
import json
import mimetypes
import os
import shlex
import sys
from http import HTTPStatus
from pathlib import Path
from urllib.parse import urlsplit, parse_qs, unquote

from .project import Project
from .websocket import WebSocket, Closed, accept_key

STATIC = Path(__file__).parent / "static"
MIME = {".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
        ".html": "text/html; charset=utf-8", ".svg": "image/svg+xml", ".json": "application/json",
        ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".png": "image/png", ".ico": "image/x-icon"}
COOKIE = "katib_token"
# Katib on GitHub Pages may use this server too, with the token in the address.
PAGES_URL = "https://arabiccomputerscience.github.io/Katib/"
PAGES_ORIGIN = "https://arabiccomputerscience.github.io"


def frame(text: str) -> bytes:
    body = text.encode("utf-8")
    return f"Content-Length: {len(body)}\r\n\r\n".encode("ascii") + body


class LspReader:
    """Splits Lean's output (Content-Length framing) into messages."""

    def __init__(self):
        self.buf = b""

    def feed(self, chunk: bytes):
        self.buf += chunk
        while True:
            sep = self.buf.find(b"\r\n\r\n")
            if sep < 0:
                return
            length = None
            for line in self.buf[:sep].split(b"\r\n"):
                k, _, v = line.partition(b":")
                if k.strip().lower() == b"content-length":
                    length = int(v.strip())
            if length is None:
                self.buf = self.buf[sep + 4:]
                continue
            if len(self.buf) < sep + 4 + length:
                return
            yield self.buf[sep + 4: sep + 4 + length].decode("utf-8")
            self.buf = self.buf[sep + 4 + length:]


class Server:
    def __init__(self, start: Path, projects_dir: Path, token: str, port: int, lsp_cmd: list[str] | None,
                 static: Path = STATIC, quiet: bool = False):
        self.start = start
        self.projects_dir = projects_dir
        self.token = token
        self.port = port
        self.lsp_cmd = lsp_cmd
        self.static = static
        self.quiet = quiet

    # ---- HTTP ------------------------------------------------------------

    def allowed_host(self, headers: dict) -> bool:
        """Refuse other names for this address (DNS rebinding)."""
        host = headers.get("host", "")
        return host in {f"127.0.0.1:{self.port}", f"localhost:{self.port}", f"[::1]:{self.port}"}

    def has_token(self, query: dict, headers: dict) -> bool:
        given = (query.get("token") or [""])[0]
        if not given:
            for part in headers.get("cookie", "").split(";"):
                k, _, v = part.strip().partition("=")
                if k == COOKIE:
                    given = v
        return bool(given) and hmac.compare_digest(given.encode(), self.token.encode())

    async def handle(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter):
        try:
            head = await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), 30)
        except (asyncio.IncompleteReadError, asyncio.LimitOverrunError, asyncio.TimeoutError, ConnectionError):
            writer.close()
            return
        lines = head.decode("latin-1").split("\r\n")
        try:
            method, target, _ = lines[0].split(" ", 2)
        except ValueError:
            writer.close()
            return
        headers = {}
        for line in lines[1:]:
            k, _, v = line.partition(":")
            if k:
                headers[k.strip().lower()] = v.strip()
        url = urlsplit(target)
        query = parse_qs(url.query)
        if not self.allowed_host(headers):
            return await self.reply(writer, 403, b"Katib only answers on 127.0.0.1 or localhost.")
        if url.path == "/lsp":
            origin = headers.get("origin")
            if origin and origin not in {f"http://127.0.0.1:{self.port}", f"http://localhost:{self.port}",
                                         f"http://[::1]:{self.port}", PAGES_ORIGIN}:
                return await self.reply(writer, 403, b"wrong origin")
            if not self.has_token(query, headers):
                return await self.reply(writer, 403, b"missing or wrong token")
            if headers.get("upgrade", "").lower() != "websocket" or "sec-websocket-key" not in headers:
                return await self.reply(writer, 400, b"WebSocket expected")
            writer.write(("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                          f"Sec-WebSocket-Accept: {accept_key(headers['sec-websocket-key'])}\r\n\r\n").encode("ascii"))
            await writer.drain()
            return await self.session(WebSocket(reader, writer))
        if method not in ("GET", "HEAD"):
            return await self.reply(writer, 405, b"")
        return await self.serve_static(writer, url.path, query, headers, method == "HEAD")

    async def reply(self, writer, status: int, body: bytes, extra: dict | None = None, head_only=False):
        phrase = HTTPStatus(status).phrase
        hdrs = {"Content-Type": "text/plain; charset=utf-8", "Content-Length": str(len(body)),
                "X-Content-Type-Options": "nosniff", "Connection": "close", **(extra or {})}
        writer.write((f"HTTP/1.1 {status} {phrase}\r\n" + "".join(f"{k}: {v}\r\n" for k, v in hdrs.items()) + "\r\n").encode("latin-1"))
        if not head_only:
            writer.write(body)
        try:
            await writer.drain()
        finally:
            writer.close()

    async def serve_static(self, writer, path: str, query, headers, head_only: bool):
        rel = unquote(path)
        if rel.endswith("/"):
            rel += "index.html"
        is_page = rel == "/index.html"
        extra = {}
        if is_page:
            if not self.has_token(query, headers):
                return await self.reply(writer, 403, (
                    "Katib needs the address with its token. Copy it from the terminal where katib runs, "
                    "or run katib again.\n").encode("utf-8"))
            extra = {"Set-Cookie": f"{COOKIE}={self.token}; Path=/; HttpOnly; SameSite=Strict",
                     "Cache-Control": "no-cache", "Referrer-Policy": "no-referrer"}
        root = self.static.resolve()
        file = (root / rel.lstrip("/")).resolve()
        if not str(file).startswith(str(root) + os.sep) or not file.is_file():
            return await self.reply(writer, 404, b"not found")
        body = file.read_bytes()
        ctype = MIME.get(file.suffix) or mimetypes.guess_type(file.name)[0] or "application/octet-stream"
        extra.setdefault("Cache-Control", "public, max-age=3600")
        return await self.reply(writer, 200, body, {"Content-Type": ctype, **extra}, head_only)

    # ---- One page: Lean and files ---------------------------------------

    async def session(self, ws: WebSocket):
        project = Project(self.start, self.projects_dir)
        state = {"child": None}

        async def out(obj):
            await ws.send(json.dumps(obj, ensure_ascii=False))

        async def pump_stdout(child):
            reader = LspReader()
            while True:
                chunk = await child.stdout.read(65536)
                if not chunk:
                    break
                for m in reader.feed(chunk):
                    await out({"t": "lsp", "m": m})
            code = await child.wait()
            if state["child"] is child:
                await out({"t": "exit", "code": code})

        async def pump_stderr(child):
            while True:
                line = await child.stderr.readline()
                if not line:
                    break
                text = line.decode("utf-8", "replace").rstrip()
                if text:
                    await out({"t": "log", "line": text})

        async def start():
            stop(state["child"])
            # Lean with AlBurhan (the alburhan package): its library on Lean's
            # path, and its Lean version in a folder that names none.
            from alburhan.bridge import lean_env, lsp_command, version_warning
            root = project.root
            cmd = self.lsp_cmd or lsp_command(root)
            warning = version_warning(root)
            try:
                child = await asyncio.create_subprocess_exec(
                    *cmd, cwd=str(root), env=lean_env(root), stdin=asyncio.subprocess.PIPE,
                    stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
            except OSError as e:
                state["child"] = None
                await out({"t": "started", "command": " ".join(cmd)})
                await out({"t": "log", "line": f"cannot start the Lean server ({' '.join(cmd)}): {e}"})
                await out({"t": "exit", "code": None})
                return
            state["child"] = child
            asyncio.ensure_future(pump_stdout(child))
            asyncio.ensure_future(pump_stderr(child))
            await out({"t": "started", "command": " ".join(cmd)})
            if warning:
                await out({"t": "log", "line": warning})

        try:
            while True:
                msg = json.loads(await ws.receive())
                t = msg.get("t")
                if t == "start":
                    await start()
                elif t == "lsp":
                    child = state["child"]
                    if child and child.stdin and not child.stdin.is_closing():
                        child.stdin.write(frame(msg["m"]))
                        try:
                            await child.stdin.drain()
                        except ConnectionError:
                            pass
                elif t == "req":
                    try:
                        value = project.handle(msg)
                        await out({"t": "res", "id": msg.get("id"), "ok": True, "value": value})
                    except Exception as e:  # report every failure to the page
                        await out({"t": "res", "id": msg.get("id"), "ok": False, "error": str(e)})
        except (Closed, json.JSONDecodeError):
            pass
        finally:
            stop(state["child"])
            await ws.close()


def stop(child):
    if child and child.returncode is None:
        try:
            child.kill()
        except ProcessLookupError:
            pass


async def serve(server: Server, ready=None):
    srv = await asyncio.start_server(server.handle, "127.0.0.1", server.port, limit=1 << 20)
    if ready:
        ready(srv)
    async with srv:
        await srv.serve_forever()


def parse_cmd(text: str) -> list[str]:
    return shlex.split(text, posix=sys.platform != "win32")
