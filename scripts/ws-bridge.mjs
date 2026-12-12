#!/usr/bin/env node
// Bridge that lets the editor run in a normal browser (used by `npm run
// bridge` in development and by the Docker image). It starts the Lean server
// for a project folder and relays LSP messages over a WebSocket, plus file
// reads and writes inside that folder. Each browser tab gets its own Lean
// server process and can switch between the projects in ALBURHAN_PROJECTS.
//
//   node scripts/ws-bridge.mjs [project-folder]
//   ALBURHAN_LSP_CMD="node scripts/mock-lean-server.mjs" node scripts/ws-bridge.mjs
//
// Settings (environment variables):
//   ALBURHAN_LSP_CMD     command for the Lean server (default: lake serve)
//   ALBURHAN_HOST        address to listen on (default 127.0.0.1; Docker: 0.0.0.0)
//   ALBURHAN_BRIDGE_PORT port (default 1421)
//   ALBURHAN_PROJECTS    folder whose sub-folders are Lean projects the page can
//                      switch to (Docker: /projects). Default: the folder
//                      that holds the starting project.
//   ALBURHAN_OPEN_ANYWHERE=1  the page may open and browse any folder of this
//                      machine, not only ALBURHAN_PROJECTS (development only)
//   KATIB_HOST_MOUNTS  folders of the computer that runs Docker, shared with
//                      the container: "inside=outside" pairs separated by
//                      "|", e.g. "/host/c=C:\|/host/d=D:\" (Windows) or
//                      "/host=/" (Ubuntu). The page may open anything under
//                      them, and sees and types the computer's own paths
//                      (C:\Users\..., /home/...), not the container's.
//   KATIB_ALBURHAN_LIB   built AlBurhan modules (.lake/build/lib/lean of an AlBurhan
//                      checkout), given to projects without AlBurhan of their own
//   KATIB_HOST_HOME    the user's folder on that computer (C:\Users\name or
//                      /home/name), offered first in the folder window.
//   ALBURHAN_STATIC      folder with the built web page (vite build output).
//                      When set, the page is served over HTTP on the same
//                      port and the WebSocket lives at /lsp.
//   KATIB_TOKEN        the secret that Katib on GitHub Pages must send
//                      (default: a new random one at each start, printed
//                      inside the link to that page)
//   KATIB_PAGES_ORIGINS  web sites (origins, separated by spaces) that may
//                      connect with the token (default: Katib on GitHub Pages)
//
// Which pages may connect: pages this bridge served, pages of the computer
// itself (http://localhost…: the development server), and, with the token,
// Katib on GitHub Pages. Every other web site is refused, so a site open in
// the same browser cannot reach your files. Programs that are not browsers
// (no Origin header) may connect. On 127.0.0.1 the bridge also refuses other
// host names for its address (DNS rebinding).
//
// Anyone who can reach the port from an allowed page can edit the project and
// run Lean code (which can run programs). Only listen beyond 127.0.0.1 on a
// network you trust.

import { spawn } from "node:child_process";
import { randomBytes, timingSafeEqual } from "node:crypto";
import http from "node:http";
import { readFile, writeFile, readdir, stat, lstat, mkdir, realpath, rm, rename } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import { frame, createReader } from "./lsp-framing.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const startRoot = path.resolve(process.argv[2] ?? path.join(here, "..", "examples", "hello"));
const projectsDir = path.resolve(process.env.ALBURHAN_PROJECTS ?? path.dirname(startRoot));
const port = Number(process.env.ALBURHAN_BRIDGE_PORT ?? 1421);
const host = process.env.ALBURHAN_HOST ?? "127.0.0.1";
const staticDir = process.env.ALBURHAN_STATIC ? path.resolve(process.env.ALBURHAN_STATIC) : null;
const cmdLine = (process.env.ALBURHAN_LSP_CMD ?? "lake serve").split(/\s+/);
const SKIP = new Set([".lake", ".git", "build", "lake-packages", "node_modules", "target"]);
// Lake packages that are large and declare no AlBurhan syntax (see files.rs).
const BIG_PACKAGES = new Set(["mathlib", "batteries", "aesop", "qq", "proofwidgets", "plausible",
  "leansearchclient", "importgraph", "cli", "lean4-cli", "std", "doc-gen4", "verso"]);
// Folders the page may open or browse: the projects folder and the starting
// project. ALBURHAN_OPEN_ANYWHERE=1 lifts the limit (a bridge on 127.0.0.1 for
// development); never set it on a bridge that others can reach.
const openAnywhere = process.env.ALBURHAN_OPEN_ANYWHERE === "1";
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
 *  sub-folder of ALBURHAN_PROJECTS (one or two levels down) with a lakefile. */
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

// ---- The computer's own folders, shared with the container -----------------

/** One shared folder: `inside` the container, `outside` on the computer (as
 *  the user knows it: `C:\` or `/`), and how the outside path is written. */
const hostMounts = (process.env.KATIB_HOST_MOUNTS ?? "").split("|").map((pair) => {
  const at = pair.indexOf("=");
  if (at <= 0) return null;
  const inside = path.posix.resolve(pair.slice(0, at).trim());
  let outside = pair.slice(at + 1).trim();
  if (!outside) return null;
  const windows = /^[A-Za-z]:/.test(outside) || outside.startsWith("\\\\");
  if (windows) { outside = outside.replace(/\//g, "\\"); if (!outside.endsWith("\\")) outside += "\\"; }
  else outside = path.posix.resolve(outside);
  return { inside, outside, windows };
}).filter(Boolean);

/** A container path as the user knows it on the computer (`/host/c/Users/x` -> `C:\Users\x`). */
function toShown(p) {
  if (typeof p !== "string") return p;
  for (const m of hostMounts) {
    if (!within(p, m.inside)) continue;
    const rest = path.posix.relative(m.inside, p);
    if (m.windows) return rest ? m.outside + rest.split("/").join("\\") : m.outside;
    return rest ? path.posix.join(m.outside, rest) : m.outside;
  }
  return p;
}

/** A path the user typed or pasted, as the container reaches it. Container
 *  paths that the page may already open are kept as they are. */
function fromShown(p) {
  if (typeof p !== "string" || !hostMounts.length) return p;
  const t = p.trim().replace(/^"(.*)"$/, "$1");
  const winLike = /^[A-Za-z]:([\\/]|$)/.test(t) || t.startsWith("\\\\");
  if (!winLike && areas().some((a) => within(path.posix.resolve(t), a))) return t;
  let best = null;
  for (const m of hostMounts) {
    if (m.windows !== winLike) continue;
    if (winLike) {
      const norm = t.replace(/\//g, "\\");
      const full = /^[A-Za-z]:$/.test(norm) ? norm + "\\" : norm;
      const base = m.outside.toLowerCase();
      if ((full.toLowerCase() + (full.endsWith("\\") ? "" : "\\")).startsWith(base) && (!best || m.outside.length > best.m.outside.length))
        best = { m, rest: full.slice(m.outside.length).split("\\").filter(Boolean) };
    } else {
      const abs = path.posix.resolve(t);
      if (within(abs, m.outside) && (!best || m.outside.length > best.m.outside.length))
        best = { m, rest: path.posix.relative(m.outside, abs).split("/").filter(Boolean) };
    }
  }
  if (best) return path.posix.join(best.m.inside, ...best.rest);
  if (winLike) throw new Error("this drive is not shared with Katib's Docker container: " + t
    + " (shared: " + hostMounts.map((m) => m.outside).join(" ") + ")");
  return t;
}

/** Folders the page may open: the projects folder, the starting project and the shared folders. */
function areas() { return [projectsDir, startRoot, ...hostMounts.map((m) => m.inside)]; }

/** The real path of `p` if the page may open or browse it, else an error. */
async function allowedPlace(p) {
  if (typeof p !== "string" || !p.trim()) throw new Error("not a folder Katib may open: " + p);
  p = fromShown(p);
  if (!path.isAbsolute(p)) throw new Error("not a folder Katib may open: " + p);
  const real = await realpath(path.resolve(p)).catch(() => { throw new Error("not found: " + toShown(p)); });
  if (openAnywhere) return real;
  for (const area of areas()) {
    const top = await realpath(area).catch(() => area);
    if (within(real, top)) return real;
  }
  throw new Error("not a folder Katib may open: " + toShown(p) + " (only folders under " + projectsDir + ")");
}

/** The Lake project that holds `dir`: `dir` itself or the nearest folder above it
 *  with a lakefile, without leaving the folders the page may open. */
async function projectRootFor(dir) {
  const tops = openAnywhere ? [] : await Promise.all(areas().map((a) => realpath(a).catch(() => a)));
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
  const root = await projectRootFor(real);
  if (root === "/" || hostMounts.some((m) => m.inside === root)) throw new Error("a whole drive is not a project: " + toShown(root));
  return { root, file: undefined };
}

/** A folder as the "open a project" window lists it. */
async function browse(p) {
  let dir = p;
  if (!dir) dir = homeInside() ?? (openAnywhere ? path.dirname(startRoot) : projectsDir);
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
      let alburhan = false;
      // AlBurhan files, or the AlBurhan library itself (its examples are in a subfolder).
      try { alburhan = (await readdir(full)).some((n) => n.endsWith(".brhn") || n === "AlBurhan.lean"); } catch { /* unreadable */ }
      entries.push({ name: e.name, path: full, shown: toShown(full), kind: "dir", lake: await isLake(full), alburhan });
    } else if (isSource(e.name)) entries.push({ name: e.name, path: full, shown: toShown(full), kind: "file" });
  }
  entries.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "dir" ? -1 : 1));
  const up = path.dirname(dir);
  let parent = up === dir ? null : up;
  if (parent && !openAnywhere) parent = await allowedPlace(parent).catch(() => null);
  return { path: dir, shown: toShown(dir), parent, entries, lake: await isLake(dir), places: await places() };
}

/** The user's own folder on the computer, as the container reaches it. */
function homeInside() {
  const home = process.env.KATIB_HOST_HOME;
  if (!home || !hostMounts.length) return null;
  try { return fromShown(home); } catch { return null; }
}

/** Where the folder window may start: the user's folder, every shared drive, the projects folder. */
async function places() {
  const out = [];
  const add = async (name, p) => {
    if (out.some((o) => o.path === p)) return;
    try { if ((await stat(p)).isDirectory()) out.push({ name, path: p, shown: toShown(p) }); } catch { /* missing */ }
  };
  const home = homeInside();
  if (home) {
    await add("~", home);
    await add("Desktop", path.join(home, "Desktop"));
    await add("Documents", path.join(home, "Documents"));
  }
  for (const m of hostMounts) await add(m.outside, m.inside);
  await add(path.basename(projectsDir) || projectsDir, projectsDir);
  if (openAnywhere) await add("~", process.env.HOME ?? process.env.USERPROFILE ?? "/");
  return out;
}

// ---- The AlBurhan library for every project ------------------------------------

// KATIB_ALBURHAN_LIB: the folder with AlBurhan's built modules (`.lake/build/lib/lean`
// of a built AlBurhan checkout; the Docker image has one). A project that has no
// AlBurhan of its own (no `AlBurhan.lean`, no `.lake/packages/alburhan`) gets it on
// Lean's search path, so its `.brhn` files work without any setup. Lake adds
// the project's own folders in front of LEAN_PATH, so a project's own AlBurhan wins.
const alburhanLib = process.env.KATIB_ALBURHAN_LIB ? path.resolve(process.env.KATIB_ALBURHAN_LIB) : null;

async function hasOwnAlBurhan(root) {
  if (await isFile(path.join(root, "AlBurhan.lean"))) return true;
  try { return (await readdir(path.join(root, ".lake", "packages"))).some((n) => n.toLowerCase() === "alburhan"); }
  catch { return false; }
}

/** The environment of the Lean server of `root`. */
async function leanEnv(root) {
  const env = { ...process.env };
  if (alburhanLib && !(await hasOwnAlBurhan(root)))
    env.LEAN_PATH = [process.env.LEAN_PATH, alburhanLib].filter(Boolean).join(path.delimiter);
  return env;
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

// ---- Which pages may connect ------------------------------------------------

const PAGES_URL = "https://arabiccomputerscience.github.io/Katib/";
const token = process.env.KATIB_TOKEN || randomBytes(24).toString("hex");
const pagesOrigins = new Set((process.env.KATIB_PAGES_ORIGINS ?? new URL(PAGES_URL).origin).split(/\s+/).filter(Boolean));
const LOCAL_NAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);
const loopbackOnly = LOCAL_NAMES.has(host) || host === "::1";

const hostName = (h) => { try { return new URL("http://" + h).hostname; } catch { return ""; } };
function sameSecret(given) {
  const a = Buffer.from(String(given ?? "")), b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Why a WebSocket connection is refused, or "" when it may connect. */
function refusal(origin, hostHeader, givenToken) {
  if (loopbackOnly && !LOCAL_NAMES.has(hostName(hostHeader ?? ""))) return "wrong host name";
  if (!origin) return ""; // not a browser
  let o;
  try { o = new URL(origin); } catch { return "bad origin"; }
  if (o.host === hostHeader) return ""; // a page this bridge served
  if (o.protocol === "http:" && LOCAL_NAMES.has(o.hostname)) return ""; // the development server
  if (pagesOrigins.has(o.origin)) return sameSecret(givenToken) ? "" : "missing or wrong token";
  return "this web site may not use the bridge";
}

function verifyClient(info, done) {
  const token = new URL(info.req.url ?? "/", "http://x").searchParams.get("token");
  const why = refusal(info.origin, info.req.headers.host, token);
  if (!why) return done(true);
  console.log(`refused a page of ${info.origin ?? "?"}: ${why}`);
  done(false, 403, why);
}

let wss;
let wsAddress;
if (staticDir) {
  const server = http.createServer(serveStatic);
  wss = new WebSocketServer({ server, path: "/lsp", verifyClient });
  server.listen(port, host);
  wsAddress = `ws://${loopbackOnly ? host : "127.0.0.1"}:${port}/lsp`;
  console.log(`Katib, the AlBurhan editor, on http://${host}:${port}/ (WebSocket /lsp), project ${startRoot}, projects in ${projectsDir}, server: ${cmdLine.join(" ")}`);
} else {
  wss = new WebSocketServer({ host, port, verifyClient });
  wsAddress = `ws://${loopbackOnly ? host : "127.0.0.1"}:${port}`;
  console.log(`AlBurhan bridge on ws://${host}:${port}, project ${startRoot}, projects in ${projectsDir}, server: ${cmdLine.join(" ")}`);
}
console.log(`Katib on GitHub Pages can use this bridge with this link (keep it private):\n    ${PAGES_URL}#bridge=${encodeURIComponent(`${wsAddress}?token=${token}`)}`);

wss.on("connection", (ws) => {
  let child = null;
  let root = startRoot; // each page has its own open project
  const out = (obj) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(obj));
  const start = async () => {
    child?.kill();
    child = null;
    const env = await leanEnv(root);
    child = spawn(cmdLine[0], cmdLine.slice(1), { cwd: root, env, stdio: ["pipe", "pipe", "pipe"] });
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
        if (msg.op === "projectInfo") value = { ...(await projectInfo(root)), shownRoot: toShown(root) };
        else if (msg.op === "listProjects") value = await listProjects();
        else if (msg.op === "openProject") {
          const o = await openPlace(msg.path);
          root = o.root;
          value = { ...(await projectInfo(root)), shownRoot: toShown(root), file: o.file };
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
