#!/usr/bin/env node
// Bridge that lets the editor run in a normal browser (used by `npm run
// bridge` in development and by the Docker image). It starts the Lean server
// for a project folder and relays LSP messages over a WebSocket, plus file
// reads and writes inside that folder. Each browser tab gets its own Lean
// server process.
//
//   node scripts/ws-bridge.mjs [project-folder]
//   BURHAN_LSP_CMD="node scripts/mock-lean-server.mjs" node scripts/ws-bridge.mjs
//
// Settings (environment variables):
//   BURHAN_LSP_CMD     command for the Lean server (default: lake serve)
//   BURHAN_HOST        address to listen on (default 127.0.0.1; Docker: 0.0.0.0)
//   BURHAN_BRIDGE_PORT port (default 1421)
//   BURHAN_STATIC      folder with the built web page (vite build output).
//                      When set, the page is served over HTTP on the same
//                      port and the WebSocket lives at /lsp.
//
// There is no login: anyone who can reach the port can edit the project and
// run Lean code (which can run programs). Only listen beyond 127.0.0.1 on a
// network you trust.

import { spawn } from "node:child_process";
import http from "node:http";
import { readFile, writeFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import { frame, createReader } from "./lsp-framing.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.argv[2] ?? path.join(here, "..", "examples", "hello"));
const port = Number(process.env.BURHAN_BRIDGE_PORT ?? 1421);
const host = process.env.BURHAN_HOST ?? "127.0.0.1";
const staticDir = process.env.BURHAN_STATIC ? path.resolve(process.env.BURHAN_STATIC) : null;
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

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon",
  ".ttf": "font/ttf", ".woff": "font/woff", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8",
};

async function serveStatic(req, res) {
  try {
    const url = new URL(req.url ?? "/", "http://x");
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith("/")) rel += "index.html";
    const file = path.resolve(staticDir, "." + rel);
    if (file !== staticDir && !file.startsWith(staticDir + path.sep)) throw new Error("outside");
    const body = await readFile(file);
    res.writeHead(200, {
      "content-type": MIME[path.extname(file)] ?? "application/octet-stream",
      "cache-control": rel === "/index.html" ? "no-cache" : "public, max-age=3600",
      "x-content-type-options": "nosniff",
    });
    res.end(body);
  } catch {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("not found");
  }
}

let wss;
if (staticDir) {
  const server = http.createServer(serveStatic);
  wss = new WebSocketServer({ server, path: "/lsp" });
  server.listen(port, host);
  console.log(`Katib, the Burhan editor, on http://${host}:${port}/ (WebSocket /lsp), project ${root}, server: ${cmdLine.join(" ")}`);
} else {
  wss = new WebSocketServer({ host, port });
  console.log(`Burhan bridge on ws://${host}:${port}, project ${root}, server: ${cmdLine.join(" ")}`);
}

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
