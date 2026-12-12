#!/usr/bin/env node
// Bridge that lets the editor run in a normal browser (used by `npm run
// bridge` in development and by the Docker image). It starts the Lean server
// for a project folder and relays LSP messages over a WebSocket, plus file
// reads and writes inside that folder. Each browser tab gets its own Lean
// server process and can switch between the projects in BURHAN_PROJECTS.
//
//   node scripts/ws-bridge.mjs [project-folder]
//   BURHAN_LSP_CMD="node scripts/mock-lean-server.mjs" node scripts/ws-bridge.mjs
//
// Settings (environment variables):
//   BURHAN_LSP_CMD     command for the Lean server (default: lake serve)
//   BURHAN_HOST        address to listen on (default 127.0.0.1; Docker: 0.0.0.0)
//   BURHAN_BRIDGE_PORT port (default 1421)
//   BURHAN_PROJECTS    folder whose sub-folders are Lean projects the page can
//                      switch to (Docker: /projects). Default: the folder
//                      that holds the starting project.
//   BURHAN_OPEN_ANYWHERE=1  the page may open and browse any folder of this
//                      machine, not only BURHAN_PROJECTS (development only)
//   BURHAN_STATIC      folder with the built web page (vite build output).
//                      When set, the page is served over HTTP on the same
//                      port and the WebSocket lives at /lsp.
//
// There is no login: anyone who can reach the port can edit the project and
// run Lean code (which can run programs). Only listen beyond 127.0.0.1 on a
// network you trust.

import { spawn } from "node:child_process";
import http from "node:http";
import { readFile, writeFile, readdir, stat, lstat, mkdir, realpath, rm, rename } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import { frame, createReader } from "./lsp-framing.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const startRoot = path.resolve(process.argv[2] ?? path.join(here, "..", "examples", "hello"));
const projectsDir = path.resolve(process.env.BURHAN_PROJECTS ?? path.dirname(startRoot));
const port = Number(process.env.BURHAN_BRIDGE_PORT ?? 1421);
const host = process.env.BURHAN_HOST ?? "127.0.0.1";
const staticDir = process.env.BURHAN_STATIC ? path.resolve(process.env.BURHAN_STATIC) : null;
const cmdLine = (process.env.BURHAN_LSP_CMD ?? "lake serve").split(/\s+/);
const SKIP = new Set([".lake", ".git", "build", "lake-packages", "node_modules", "target"]);
// Lake packages that are large and declare no Burhan syntax (see files.rs).
const BIG_PACKAGES = new Set(["mathlib", "batteries", "aesop", "qq", "proofwidgets", "plausible",
  "leansearchclient", "importgraph", "cli", "lean4-cli", "std", "doc-gen4", "verso"]);
// Folders the page may open or browse: the projects folder and the starting
// project. BURHAN_OPEN_ANYWHERE=1 lifts the limit (a bridge on 127.0.0.1 for
// development); never set it on a bridge that others can reach.
const openAnywhere = process.env.BURHAN_OPEN_ANYWHERE === "1";
const isSource = (name) => name.endsWith(".lean") || name.endsWith(".brhn");
const shown = (name) => isSource(name) || name.endsWith(".md") || name === "lakefile.toml" || name === "lean-toolchain";

async function listFiles(dir, rel = "", out = [], keep = shown, depth = 0) {
  if (depth > 10 || out.length > 3000) return out;
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (e.isDirectory()) {
      if (!SKIP.has(e.name) && !e.name.startsWith(".")) await listFiles(path.join(dir, e.name), rel + e.name + "/", out, keep, depth + 1);
    } else if (keep(e.name)) out.push(rel + e.name);
  }
  return out;
}

async function isFile(p) { try { return (await stat(p)).isFile(); } catch { return false; } }
async function isLake(dir) {
  for (const f of ["lakefile.lean", "lakefile.toml", "lean-toolchain"]) if (await isFile(path.join(dir, f))) return true;
  return false;
}

async function projectInfo(root) {
  const packages = [];
  const pkgDir = path.join(root, ".lake", "packages");
  try {
    for (const e of (await readdir(pkgDir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.isDirectory() && !BIG_PACKAGES.has(e.name.toLowerCase()))
        await listFiles(path.join(pkgDir, e.name), `.lake/packages/${e.name}/`, packages, (n) => n.endsWith(".lean"));
    }
  } catch { /* no packages */ }
  return { root, files: await listFiles(root), packages: packages.slice(0, 1500), lake: await isLake(root) };
}

/** The Lean projects a page may switch to: the starting one, and every
 *  sub-folder of BURHAN_PROJECTS (one or two levels down) with a lakefile. */
async function listProjects() {
  const out = [{ name: path.basename(startRoot), path: startRoot }];
  const add = (p) => { if (!out.some((o) => o.path === p)) out.push({ name: path.relative(projectsDir, p) || path.basename(p), path: p }); };
  if (await isLake(projectsDir)) add(projectsDir);
  let entries = [];
  try { entries = await readdir(projectsDir, { withFileTypes: true }); } catch { /* none */ }
  for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!e.isDirectory() || e.name.startsWith(".")) continue;
    const p = path.join(projectsDir, e.name);
    if (await isLake(p)) { add(p); continue; }
    try {
      for (const f of (await readdir(p, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name)))
        if (f.isDirectory() && !f.name.startsWith(".") && await isLake(path.join(p, f.name))) add(path.join(p, f.name));
    } catch { /* unreadable */ }
  }
  return out;
}

const within = (child, parent) => child === parent || child.startsWith(parent.endsWith(path.sep) ? parent : parent + path.sep);

/** The real path of `p` if the page may open or browse it, else an error. */
async function allowedPlace(p) {
  if (typeof p !== "string" || !path.isAbsolute(p)) throw new Error("not a folder Katib may open: " + p);
  const real = await realpath(path.resolve(p)).catch(() => { throw new Error("not found: " + p); });
  if (openAnywhere) return real;
  for (const area of [projectsDir, startRoot]) {
    const top = await realpath(area).catch(() => area);
    if (within(real, top)) return real;
  }
  throw new Error("not a folder Katib may open: " + p + " (only folders under " + projectsDir + ")");
}

/** The Lake project that holds `dir`: `dir` itself or the nearest folder above it
 *  with a lakefile, without leaving the folders the page may open. */
async function projectRootFor(dir) {
  const tops = openAnywhere ? [] : await Promise.all([projectsDir, startRoot].map((a) => realpath(a).catch(() => a)));
  for (let cur = dir; ; cur = path.dirname(cur)) {
    if (!openAnywhere && !tops.some((t) => within(cur, t))) break;
    if (await isLake(cur)) return cur;
    if (path.dirname(cur) === cur) break;
  }
  return dir;
}

/** Open a folder (the Lake project that holds it) or a source file (its project, and the file). */
async function openPlace(p) {
  const real = await allowedPlace(p);
  const st = await stat(real);
  if (st.isFile()) {
    if (!isSource(real)) throw new Error("only .lean and .brhn files open a project");
    const root = await projectRootFor(path.dirname(real));
    return { root, file: path.relative(root, real).split(path.sep).join("/") };
  }
  if (!st.isDirectory()) throw new Error("not a folder: " + p);
  return { root: await projectRootFor(real), file: undefined };
}

/** A folder as the "open a project" window lists it. */
async function browse(p) {
  let dir = p;
  if (!dir) dir = openAnywhere ? path.dirname(startRoot) : projectsDir;
  dir = await allowedPlace(dir);
  if (!(await stat(dir)).isDirectory()) dir = path.dirname(dir);
  const entries = [];
  let list = [];
  try { list = await readdir(dir, { withFileTypes: true }); } catch (e) { throw new Error("cannot read " + dir + ": " + (e.message ?? e)); }
  for (const e of list.sort((a, b) => a.name.localeCompare(b.name))) {
    if (e.name.startsWith(".")) continue;
    const full = path.join(dir, e.name);
    let isDir = e.isDirectory();
    if (e.isSymbolicLink()) { try { isDir = (await stat(full)).isDirectory(); } catch { continue; } }
    if (isDir) {
      if (SKIP.has(e.name)) continue;
      let burhan = false;
      try { burhan = (await readdir(full)).some((n) => n.endsWith(".brhn")); } catch { /* unreadable */ }
      entries.push({ name: e.name, path: full, kind: "dir", lake: await isLake(full), burhan });
    } else if (isSource(e.name)) entries.push({ name: e.name, path: full, kind: "file" });
  }
  entries.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "dir" ? -1 : 1));
  const up = path.dirname(dir);
  let parent = up === dir ? null : up;
  if (parent && !openAnywhere) parent = await allowedPlace(parent).catch(() => null);
  const places = [{ name: path.basename(projectsDir) || projectsDir, path: projectsDir }];
  if (openAnywhere) places.unshift({ name: "~", path: process.env.HOME ?? process.env.USERPROFILE ?? "/" });
  return { path: dir, parent, entries, lake: await isLake(dir), places };
}

/** Path of `rel` inside `root`, refusing anything that leaves it (also through links). */
async function inside(root, rel) {
  if (typeof rel !== "string" || path.isAbsolute(rel) || rel.split(/[\\/]/).includes("..")) throw new Error("outside the project");
  const p = path.resolve(root, rel);
  if (p !== root && !p.startsWith(root + path.sep)) throw new Error("outside the project");
  let existing = p;
  for (;;) { try { await stat(existing); break; } catch { existing = path.dirname(existing); } }
  const real = await realpath(existing), realRoot = await realpath(root);
  if (real !== realRoot && !real.startsWith(realRoot + path.sep)) throw new Error("outside the project");
  return p;
}

/** Like `inside`, but never the project folder itself (for delete and rename). */
async function insideNotRoot(root, rel) {
  const p = await inside(root, rel);
  if (p === path.resolve(root)) throw new Error("this is the project folder itself");
  return p;
}

async function exists(p) {
  try { await lstat(p); return true; } catch { return false; }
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
  console.log(`Katib, the Burhan editor, on http://${host}:${port}/ (WebSocket /lsp), project ${startRoot}, projects in ${projectsDir}, server: ${cmdLine.join(" ")}`);
} else {
  wss = new WebSocketServer({ host, port });
  console.log(`Burhan bridge on ws://${host}:${port}, project ${startRoot}, projects in ${projectsDir}, server: ${cmdLine.join(" ")}`);
}

wss.on("connection", (ws) => {
  let child = null;
  let root = startRoot; // each page has its own open project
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
        if (msg.op === "projectInfo") value = await projectInfo(root);
        else if (msg.op === "listProjects") value = await listProjects();
        else if (msg.op === "openProject") {
          const o = await openPlace(msg.path);
          root = o.root;
          value = { ...(await projectInfo(root)), file: o.file };
        } else if (msg.op === "browse") value = await browse(msg.path);
        else if (msg.op === "read") value = await readFile(await inside(root, msg.path), "utf8");
        else if (msg.op === "write") {
          const p = await inside(root, msg.path);
          await mkdir(path.dirname(p), { recursive: true });
          await writeFile(p, msg.text, "utf8");
          value = null;
        } else if (msg.op === "mkdir") {
          const p = await insideNotRoot(root, msg.path);
          if (await exists(p)) throw new Error("a file or folder with this name already exists");
          await mkdir(p, { recursive: true });
          value = null;
        } else if (msg.op === "delete") {
          await rm(await insideNotRoot(root, msg.path), { recursive: true, force: false });
          value = null;
        } else if (msg.op === "rename") {
          const from = await insideNotRoot(root, msg.from), to = await insideNotRoot(root, msg.to);
          if (!(await exists(from))) throw new Error("the file to rename was not found");
          const sameFile = from.toLowerCase() === to.toLowerCase() && process.platform !== "linux";
          if ((await exists(to)) && !sameFile) throw new Error("a file or folder with the new name already exists");
          if (to.startsWith(from + path.sep)) throw new Error("a folder cannot move inside itself");
          await mkdir(path.dirname(to), { recursive: true });
          await rename(from, to);
          value = null;
        } else if (msg.op === "readExternal") {
          // Lean sources outside the project (Lean's library, packages), read-only.
          if (typeof msg.path !== "string" || !path.isAbsolute(msg.path) || !msg.path.endsWith(".lean")) throw new Error("only Lean source files");
          value = await readFile(msg.path, "utf8");
        } else throw new Error("unknown op " + msg.op);
        out({ t: "res", id: msg.id, ok: true, value });
      } catch (e) {
        out({ t: "res", id: msg.id, ok: false, error: String(e.message ?? e) });
      }
    }
  });
  ws.on("close", () => child?.kill());
});
