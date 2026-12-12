"""Tests of the `pip install katib` package (python/katib).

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


class Files(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.root = self.dir / "Lean arabic"
        (self.root / "برهان").mkdir(parents=True)
        (self.root / "lean-toolchain").write_text("leanprover/lean4:v4.36.0\n")
        (self.root / "برهان.lean").write_text("import «برهان».«صيغة»\n", encoding="utf-8")
        (self.root / "برهان" / "صيغة.lean").write_text("-- صيغة\n", encoding="utf-8")
        (self.dir / "hello").mkdir()
        (self.dir / "hello" / "lakefile.toml").write_text('name = "hello"\n')
        self.p = Project(self.root, self.dir)

    def tearDown(self):
        self.tmp.cleanup()

    def test_info_and_projects(self):
        info = self.p.handle({"op": "projectInfo"})
        self.assertEqual(sorted(info["files"]), ["lean-toolchain", "برهان.lean", "برهان/صيغة.lean"])
        self.assertTrue(info["lake"])
        names = [p["name"] for p in list_projects(self.root, self.dir)]
        self.assertEqual(names[0], "Lean arabic")
        self.assertIn("hello", names)
        self.p.handle({"op": "openProject", "path": str(self.dir / "hello")})
        self.assertEqual(self.p.root, self.dir / "hello")
        with self.assertRaises(ValueError):
            self.p.handle({"op": "openProject", "path": "/"})

    def test_paths_stay_inside(self):
        for bad in ["../x.lean", "/etc/passwd", "C:/x", "a/../../x", "", None]:
            with self.assertRaises(ValueError, msg=bad):
                inside(self.root, bad)
        self.assertEqual(inside(self.root, "برهان/صيغة.lean"), self.root / "برهان" / "صيغة.lean")
        if hasattr(os, "symlink"):
            os.symlink(self.dir, self.root / "link")
            with self.assertRaises(ValueError):
                inside(self.root, "link/hello/lakefile.toml")

    def test_write_rename_delete(self):
        self.p.handle({"op": "write", "path": "برهان/جديد/ملف.lean", "text": "عرف «س» := 1\r\n"})
        self.assertEqual(self.p.handle({"op": "read", "path": "برهان/جديد/ملف.lean"}), "عرف «س» := 1\r\n")
        self.p.handle({"op": "rename", "from": "برهان/جديد", "to": "أجزاء/جديد"})
        self.assertTrue((self.root / "أجزاء" / "جديد" / "ملف.lean").is_file())
        with self.assertRaises(ValueError):
            self.p.handle({"op": "rename", "from": "أجزاء", "to": "أجزاء/داخل"})
        with self.assertRaises(ValueError):
            self.p.handle({"op": "rename", "from": "برهان.lean", "to": "برهان/صيغة.lean"})
        with self.assertRaises(ValueError):
            self.p.handle({"op": "mkdir", "path": "برهان"})
        for root_itself in [".", "./", "برهان/.."]:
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
        data = frame('{"a":"برهان"}') + frame("{}")
        got = list(r.feed(data[:7])) + list(r.feed(data[7:30])) + list(r.feed(data[30:]))
        self.assertEqual(got, ['{"a":"برهان"}', "{}"])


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
