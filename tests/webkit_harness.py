#!/usr/bin/env python3
"""Drive the AlBurhan editor in WebKitGTK (Tauri's Linux engine), headlessly.

Used by tests/check_editor.py (see tests/run-webkit-checks.sh).
This module
gives: load a page, evaluate JS and get JSON back, send real key presses
with xdotool, and save PNG snapshots.
"""
import json, subprocess, sys, time
import gi
gi.require_version("Gtk", "3.0")
gi.require_version("WebKit2", "4.1")
from gi.repository import Gtk, WebKit2, GLib


class Browser:
    def __init__(self, width=1400, height=860):
        self.win = Gtk.Window(title="alburhan-test")
        self.win.set_default_size(width, height)
        # A fresh, private context: no localStorage from an earlier run
        # (Katib remembers the last project and its open tabs there).
        self.view = WebKit2.WebView.new_with_context(WebKit2.WebContext.new_ephemeral())
        self.win.add(self.view)
        self.win.show_all()
        self.win.move(0, 0)

    def pump(self, seconds):
        end = time.time() + seconds
        while time.time() < end:
            while Gtk.events_pending():
                Gtk.main_iteration_do(False)
            time.sleep(0.01)

    def load(self, url):
        self.view.load_uri(url)
        self.pump(1.5)

    def js(self, code, timeout=10):
        """Evaluate `code` (an expression) and return its JSON value."""
        result = {}
        def done(view, res):
            try:
                v = view.evaluate_javascript_finish(res)
                result["value"] = v.to_json(0) if v else "null"
            except Exception as e:
                result["error"] = str(e)
        self.view.evaluate_javascript(f"JSON.stringify((() => {{ return ({code}); }})())", -1, None, None, None, done)
        end = time.time() + timeout
        while not result and time.time() < end:
            self.pump(0.02)
        if "error" in result:
            raise RuntimeError(result["error"])
        raw = json.loads(result.get("value", "null"))
        return json.loads(raw) if isinstance(raw, str) else raw

    def wait_for(self, code, timeout=15):
        end = time.time() + timeout
        while time.time() < end:
            try:
                if self.js(code):
                    return True
            except RuntimeError:
                pass
            self.pump(0.1)
        return False

    def keys(self, *names):
        """Real key presses through the X server."""
        self.win.present()
        self.pump(0.1)
        for n in names:
            subprocess.run(["xdotool", "key", "--clearmodifiers", n], check=True)
            self.pump(0.12)

    def type_text(self, text):
        self.win.present()
        self.pump(0.1)
        subprocess.run(["xdotool", "type", "--delay", "60", text], check=True)
        self.pump(0.4)

    def snapshot(self, path):
        result = {}
        def done(view, res):
            try:
                result["surface"] = view.get_snapshot_finish(res)
            except Exception as e:
                result["error"] = str(e)
        self.view.get_snapshot(WebKit2.SnapshotRegion.VISIBLE, WebKit2.SnapshotOptions.NONE, None, done)
        end = time.time() + 10
        while not result and time.time() < end:
            self.pump(0.05)
        if "surface" in result:
            result["surface"].write_to_png(path)
        else:
            raise RuntimeError(result.get("error", "snapshot timed out"))
