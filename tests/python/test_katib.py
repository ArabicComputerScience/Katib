"""Tests of the `pip install alkatib` package (python/katib).

    PYTHONPATH=python python3 -m unittest discover -s tests/python
"""
import os
import stat
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from katib import lean
from katib.project import Project, inside, list_projects
from katib.server import LspReader, frame
from katib.websocket import accept_key


def real(p: Path) -> Path:
    return Path(os.path.realpath(p))


class Files(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.root = self.dir / "Lean arabic"
        (self.root / "البرهان").mkdir(parents=True)
        (self.root / "lean-toolchain").write_text("leanprover/lean4:v4.36.0\n")
        (self.root / "البرهان.lean").write_text("import «البرهان».«صيغة»\n", encoding="utf-8")
        (self.root / "البرهان" / "صيغة.lean").write_text("-- صيغة\n", encoding="utf-8")
        (self.dir / "hello").mkdir()
        (self.dir / "hello" / "lakefile.toml").write_text('name = "hello"\n')
        self.p = Project(self.root, self.dir)

    def tearDown(self):
        self.tmp.cleanup()

    def test_info_and_projects(self):
        info = self.p.handle({"op": "projectInfo"})
        self.assertEqual(sorted(info["files"]), ["lean-toolchain", "البرهان.lean", "البرهان/صيغة.lean"])
        self.assertTrue(info["lake"])
        names = [p["name"] for p in list_projects(self.root, self.dir)]
        self.assertEqual(names[0], "Lean arabic")
        self.assertIn("hello", names)
        self.p.handle({"op": "openProject", "path": str(self.dir / "hello")})
        self.assertEqual(self.p.root, real(self.dir / "hello"))
        for bad in ["/", "relative/path", "", None, str(self.dir / "missing")]:
            with self.assertRaises(ValueError, msg=bad):
                self.p.handle({"op": "openProject", "path": bad})

    def test_open_any_folder_or_alburhan_file(self):
        # An AlBurhan project like Zouhair's: a Lake library and .brhn files next to it.
        alburhan = self.dir / "Burhan And Katib" / "AlBurhan"
        (alburhan / "AlBurhan").mkdir(parents=True)
        (alburhan / "lakefile.lean").write_text("import Lake\n", encoding="utf-8")
        (alburhan / "AlBurhan" / "Syntax.lean").write_text("-- syntax\n", encoding="utf-8")
        (alburhan / "Examples.brhn").write_text("import AlBurhan\n\nقيم 1 + 1\n", encoding="utf-8")
        (alburhan / "#Examples.brhn#").write_text("autosave\n", encoding="utf-8")
        # A sub-folder opens the project that holds it.
        info = self.p.handle({"op": "openProject", "path": str(alburhan / "AlBurhan")})
        self.assertEqual(info["root"], str(real(alburhan)))
        self.assertIn("Examples.brhn", info["files"])
        self.assertIn("AlBurhan/Syntax.lean", info["files"])
        self.assertNotIn("#Examples.brhn#", info["files"])
        self.assertNotIn("file", info)
        # A .brhn file opens its project and names the file.
        info = self.p.handle({"op": "openProject", "path": str(alburhan / "Examples.brhn")})
        self.assertEqual((info["root"], info["file"]), (str(real(alburhan)), "Examples.brhn"))
        self.assertEqual(self.p.handle({"op": "read", "path": "Examples.brhn"}), "import AlBurhan\n\nقيم 1 + 1\n")
        with self.assertRaises(ValueError):
            self.p.handle({"op": "openProject", "path": str(alburhan / "lakefile.lean").replace(".lean", ".txt")})

    def test_browse(self):
        (self.dir / "notes").mkdir()
        (self.dir / "notes" / "a.brhn").write_text("import AlBurhan\n", encoding="utf-8")
        (self.dir / ".hidden").mkdir()
        listing = self.p.handle({"op": "browse", "path": str(self.dir)})
        self.assertEqual(listing["path"], str(real(self.dir)))
        by_name = {e["name"]: e for e in listing["entries"]}
        self.assertNotIn(".hidden", by_name)
        self.assertTrue(by_name["hello"]["lake"])
        self.assertTrue(by_name["Lean arabic"]["lake"])
        self.assertFalse(by_name["notes"]["lake"])
        self.assertTrue(by_name["notes"]["alburhan"])
        self.assertEqual(self.p.handle({"op": "browse", "path": str(self.dir / "notes")})["entries"],
                         [{"name": "a.brhn", "path": str(real(self.dir) / "notes" / "a.brhn"), "kind": "file"}])
        # Without a path: the folder that holds the open project.
        self.assertEqual(self.p.handle({"op": "browse"})["path"], str(self.dir))
        self.assertTrue(any(p["name"] == "~" for p in listing["places"]))
        with self.assertRaises(ValueError):
            self.p.handle({"op": "browse", "path": "relative"})

    def test_paths_stay_inside(self):
        for bad in ["../x.lean", "/etc/passwd", "C:/x", "a/../../x", "", None]:
            with self.assertRaises(ValueError, msg=bad):
                inside(self.root, bad)
        self.assertEqual(inside(self.root, "البرهان/صيغة.lean"), self.root / "البرهان" / "صيغة.lean")
        if hasattr(os, "symlink"):
            os.symlink(self.dir, self.root / "link")
            with self.assertRaises(ValueError):
                inside(self.root, "link/hello/lakefile.toml")

    def test_write_rename_delete(self):
        self.p.handle({"op": "write", "path": "البرهان/جديد/ملف.lean", "text": "عرف «س» := 1\r\n"})
        self.assertEqual(self.p.handle({"op": "read", "path": "البرهان/جديد/ملف.lean"}), "عرف «س» := 1\r\n")
        self.p.handle({"op": "rename", "from": "البرهان/جديد", "to": "أجزاء/جديد"})
        self.assertTrue((self.root / "أجزاء" / "جديد" / "ملف.lean").is_file())
        with self.assertRaises(ValueError):
            self.p.handle({"op": "rename", "from": "أجزاء", "to": "أجزاء/داخل"})
        with self.assertRaises(ValueError):
            self.p.handle({"op": "rename", "from": "البرهان.lean", "to": "البرهان/صيغة.lean"})
        with self.assertRaises(ValueError):
            self.p.handle({"op": "mkdir", "path": "البرهان"})
        for root_itself in [".", "./", "البرهان/.."]:
            with self.assertRaises(ValueError):
                self.p.handle({"op": "delete", "path": root_itself})
        self.p.handle({"op": "delete", "path": "أجزاء"})
        self.assertFalse((self.root / "أجزاء").exists())
        self.assertTrue(self.root.is_dir())


class Protocol(unittest.TestCase):
    def test_websocket_key(self):  # the example from RFC 6455
        self.assertEqual(accept_key("dGhlIHNhbXBsZSBub25jZQ=="), "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=")

    def test_lsp_framing(self):
        r = LspReader()
        data = frame('{"a":"البرهان"}') + frame("{}")
        got = list(r.feed(data[:7])) + list(r.feed(data[7:30])) + list(r.feed(data[30:]))
        self.assertEqual(got, ['{"a":"البرهان"}', "{}"])


@unittest.skipIf(sys.platform == "win32", "uses a shell script as a fake elan")
class FindingLean(unittest.TestCase):
    def test_installed_toolchain_needs_no_question(self):
        with tempfile.TemporaryDirectory() as home:
            bin_dir = Path(home) / "bin"
            bin_dir.mkdir()
            for name, out in [("elan", "leanprover/lean4:v4.36.0 (default)"), ("lake", "")]:
                f = bin_dir / name
                f.write_text(f"#!/bin/sh\necho '{out}'\n")
                f.chmod(f.stat().st_mode | stat.S_IEXEC)
            root = Path(home) / "proj"
            root.mkdir()
            (root / "lean-toolchain").write_text("leanprover/lean4:v4.36.0\n")
            with mock.patch.dict(os.environ, {"ELAN_HOME": home, "PATH": "/usr/bin:/bin"}), \
                    mock.patch.object(lean, "ask", side_effect=AssertionError("asked")):
                self.assertTrue(lean.ensure_lean(root))
                self.assertEqual(lean.lsp_command(), [str(bin_dir / "lake"), "serve"])

    def test_missing_lean_is_not_installed_without_a_yes(self):
        with tempfile.TemporaryDirectory() as home:
            root = Path(home) / "proj"
            root.mkdir()
            (root / "lean-toolchain").write_text("leanprover/lean4:v4.36.0\n")
            with mock.patch.dict(os.environ, {"ELAN_HOME": home, "PATH": "/usr/bin:/bin"}), \
                    mock.patch.object(lean, "ask", return_value=False), \
                    mock.patch.object(lean, "install_elan", side_effect=AssertionError("installed")):
                self.assertFalse(lean.ensure_lean(root))


if __name__ == "__main__":
    unittest.main()


class WhoMayConnect(unittest.IsolatedAsyncioTestCase):
    """The /lsp WebSocket: Katib's own page, or Katib on GitHub Pages, and
    always with the token."""

    async def asyncSetUp(self):
        import asyncio
        import socket
        from katib.server import Server
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            self.port = s.getsockname()[1]
        self.server = Server(root, root, "s3cret", self.port, None, static=root, quiet=True)
        self.srv = await asyncio.start_server(self.server.handle, "127.0.0.1", self.port)

    async def asyncTearDown(self):
        self.srv.close()
        await self.srv.wait_closed()
        self.tmp.cleanup()

    async def status(self, query="", origin=None, host=None):
        import asyncio
        reader, writer = await asyncio.open_connection("127.0.0.1", self.port)
        head = (f"GET /lsp{query} HTTP/1.1\r\nHost: {host or f'127.0.0.1:{self.port}'}\r\n"
                "Upgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\n"
                "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n")
        if origin:
            head += f"Origin: {origin}\r\n"
        writer.write((head + "\r\n").encode())
        await writer.drain()
        line = await reader.readline()
        writer.close()
        return int(line.split()[1])

    async def test_own_page_with_token(self):
        self.assertEqual(await self.status("?token=s3cret", f"http://127.0.0.1:{self.port}"), 101)

    async def test_pages_with_token(self):
        self.assertEqual(await self.status("?token=s3cret", "https://arabiccomputerscience.github.io"), 101)

    async def test_pages_without_token(self):
        self.assertEqual(await self.status("", "https://arabiccomputerscience.github.io"), 403)
        self.assertEqual(await self.status("?token=nope", "https://arabiccomputerscience.github.io"), 403)

    async def test_other_site_refused_even_with_token(self):
        self.assertEqual(await self.status("?token=s3cret", "https://evil.example"), 403)
        self.assertEqual(await self.status("?token=s3cret", "https://someone.github.io"), 403)

    async def test_other_host_name_refused(self):
        self.assertEqual(await self.status("?token=s3cret", None, "evil.example"), 403)
