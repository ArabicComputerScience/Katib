"""Finding Lean, and installing it on first run.

Lean comes through elan, Lean's own installer (like rustup for Rust): elan
reads the project's `lean-toolchain` file and fetches that Lean version.
Katib only asks before installing and shows elan's own progress. Paths with
spaces or Arabic letters are passed as separate arguments, never through a
shell, so they need no quoting.
"""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path

ELAN_SH = "https://raw.githubusercontent.com/leanprover/elan/master/elan-init.sh"
ELAN_PS1 = "https://raw.githubusercontent.com/leanprover/elan/master/elan-init.ps1"
WINDOWS = sys.platform == "win32"


def elan_home() -> Path:
    return Path(os.environ.get("ELAN_HOME") or Path.home() / ".elan")


def add_elan_to_path() -> None:
    """elan puts `lean`, `lake` and `elan` in ~/.elan/bin; a terminal opened
    before the install does not know that folder yet."""
    bin_dir = str(elan_home() / "bin")
    parts = os.environ.get("PATH", "").split(os.pathsep)
    if bin_dir not in parts:
        os.environ["PATH"] = os.pathsep.join([bin_dir, *parts])


def find(cmd: str) -> str | None:
    add_elan_to_path()
    return shutil.which(cmd)


def project_toolchain(root: Path) -> str | None:
    f = root / "lean-toolchain"
    try:
        text = f.read_text(encoding="utf-8").strip()
    except OSError:
        return None
    return text or None


def installed_toolchains() -> list[str]:
    elan = find("elan")
    if not elan:
        return []
    try:
        out = subprocess.run([elan, "toolchain", "list"], capture_output=True, text=True, timeout=60).stdout
    except (OSError, subprocess.SubprocessError):
        return []
    return [line.split()[0] for line in out.splitlines() if line.strip()]


def toolchain_installed(tc: str) -> bool:
    """`leanprover/lean4:v4.36.0` is listed by elan as
    `leanprover/lean4:v4.36.0` (newer elan) or `leanprover--lean4---v4.36.0`."""
    names = installed_toolchains()
    flat = tc.replace("/", "--").replace(":", "---")
    return any(n in (tc, flat) or n.startswith(tc + " ") for n in names)


def ask(question: str, yes: bool) -> bool:
    if yes:
        print(question + " yes (--yes)")
        return True
    if not sys.stdin or not sys.stdin.isatty():
        print(question + " (no terminal to answer: run again with --yes to allow it)")
        return False
    answer = input(question + " [Y/n] ").strip().lower()
    return answer in ("", "y", "yes", "o", "oui", "نعم", "ن")


def download(url: str, dest: Path) -> None:
    print(f"  downloading {url}")
    with urllib.request.urlopen(url, timeout=60) as r, open(dest, "wb") as f:
        shutil.copyfileobj(r, f)


def install_elan() -> bool:
    with tempfile.TemporaryDirectory(prefix="katib-") as tmp:
        if WINDOWS:
            script = Path(tmp) / "elan-init.ps1"
            download(ELAN_PS1, script)
            cmd = ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(script),
                   "-NoPrompt", "1", "-DefaultToolchain", "none"]
        else:
            script = Path(tmp) / "elan-init.sh"
            download(ELAN_SH, script)
            cmd = ["sh", str(script), "-y", "--default-toolchain", "none"]
        print("  running elan's installer…")
        code = subprocess.call(cmd)
    add_elan_to_path()
    return code == 0 and find("elan") is not None


def install_toolchain(tc: str) -> bool:
    elan = find("elan")
    if not elan:
        return False
    print(f"  installing Lean {tc} (elan shows its progress below)…")
    return subprocess.call([elan, "toolchain", "install", tc]) == 0


def ensure_lean(root: Path, yes: bool = False) -> bool:
    """Make sure `lake` exists and the project's Lean version is installed.
    Asks before installing anything. Returns False when Lean is missing."""
    tc = project_toolchain(root)
    if not find("elan") and not find("lake"):
        print("Lean is not installed on this computer.")
        if not ask("Install elan, Lean's installer, in your user folder now?", yes):
            print("Katib opens without Lean: you can edit files, but no checking, goals or errors.")
            return False
        if not install_elan():
            print("elan could not be installed. See https://lean-lang.org/install/ to install it by hand.")
            return False
    if tc and find("elan") and not toolchain_installed(tc):
        print(f"This project uses Lean {tc}, which is not installed yet.")
        if not ask(f"Download Lean {tc} now (a few hundred MB)?", yes):
            return False
        if not install_toolchain(tc):
            print(f"Lean {tc} could not be installed.")
            return False
    if not tc and not find("lake"):
        print("This folder has no lean-toolchain file and no Lean is set as default.")
        return False
    manifest = root / "lake-manifest.json"
    if manifest.is_file() and "mathlib" in manifest.read_text(encoding="utf-8", errors="replace").lower() \
            and not (root / ".lake" / "packages" / "mathlib" / ".lake" / "build").is_dir():
        print("Tip: this project uses Mathlib. Run `lake exe cache get` in it once, so Lean does not build Mathlib itself.")
    return True


def lsp_command() -> list[str]:
    """The Lean server Katib talks to: `lake serve` in the project folder."""
    lake = find("lake") or "lake"
    return [lake, "serve"]
