#!/usr/bin/env node
// Development bridge: lets the editor run in a normal browser.
// It starts the Lean server for a project folder and relays LSP messages
// over a WebSocket, plus file reads and writes inside that folder.
// The same design can later serve a web version of Burhan backed by a Lean
// server on a cluster (but add authentication first).
//
//   node scripts/ws-bridge.mjs [project-folder]
//   BURHAN_LSP_CMD="node scripts/mock-lean-server.mjs" node scripts/ws-bridge.mjs
//
// Listens on 127.0.0.1:1421 only.

import { spawn } from "node:child_process";
import { readFile, writeFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import { frame, createReader } from "./lsp-framing.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.argv[2] ?? path.join(here, "..", "examples", "hello"));
const port = Number(process.env.BURHAN_BRIDGE_PORT ?? 1421);
const cmdLine = (process.env.BURHAN_LSP_CMD ?? "lake serve").split(/\s+/);
const SKIP = new Set([".lake", ".git", "build", "lake-packages", "node_modules"]);

async function listLean(dir, rel = "", out = []) {
  for (const e of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    if (e.isDirectory()) {
      if (!SKIP.has(e.name) && !e.name.startsWith(".")) await listLean(path.join(dir, e.name), rel + e.name + "/", out);
    } else if (e.name.endsWith(".lean")) out.push(rel + e.name);
  }
  return out;
}

function inside(rel) {
  const p = path.resolve(root, rel);
  if (p !== root && !p.startsWith(root + path.sep)) throw new Error("outside the project");
  return p;
}

const wss = new WebSocketServer({ host: "127.0.0.1", port });
console.log(`Burhan bridge on ws://127.0.0.1:${port}, project ${root}, server: ${cmdLine.join(" ")}`);

wss.on("connection", (ws) => {
  let child = null;
  const out = (obj) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(obj));
  const start = () => {
    child?.kill();
    child = spawn(cmdLine[0], cmdLine.slice(1), { cwd: root, stdio: ["pipe", "pipe", "pipe"] });
    const me = child;
    child.stdout.on("data", createReader((m) => out({ t: "lsp", m })));
    child.stderr.on("data", (d) => String(d).split("\n").filter(Boolean).forEach((line) => out({ t: "log", line })));
    child.on("error", (e) => out({ t: "log", line: String(e) }));
    child.on("exit", (code) => { if (me === child) out({ t: "exit", code }); });
    out({ t: "started", command: cmdLine.join(" ") });
  };
  ws.on("message", async (data) => {
    const msg = JSON.parse(String(data));
    if (msg.t === "start") return start();
    if (msg.t === "lsp") return child?.stdin.write(frame(msg.m));
    if (msg.t === "req") {
      try {
        let value;
        if (msg.op === "projectInfo") value = { root, files: await listLean(root) };
        else if (msg.op === "read") value = await readFile(inside(msg.path), "utf8");
        else if (msg.op === "write") { await writeFile(inside(msg.path), msg.text, "utf8"); value = null; }
        else throw new Error("unknown op " + msg.op);
        out({ t: "res", id: msg.id, ok: true, value });
      } catch (e) {
        out({ t: "res", id: msg.id, ok: false, error: String(e.message ?? e) });
      }
    }
  });
  ws.on("close", () => child?.kill());
});
