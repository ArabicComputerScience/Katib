// "Connect to Lean on your computer": shown by Katib on GitHub Pages when no
// bridge answers. Lean and the files stay on the user's computer; the page
// only needs the address (with its token) that the bridge prints.

import { rememberBridge } from "../host";
import { ar } from "../i18n";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** The bridge address in what the user pasted: the whole link the bridge
 *  prints (…/Katib/#bridge=…) or the ws:// address alone. */
export function bridgeFromPaste(text: string): string | null {
  const t = text.trim();
  if (/^wss?:\/\//.test(t)) return t;
  const at = t.indexOf("bridge=");
  if (at < 0) return null;
  try {
    const url = decodeURIComponent(t.slice(at + "bridge=".length).split("&")[0]);
    return /^wss?:\/\//.test(url) ? url : null;
  } catch { return null; }
}

export function showConnect(reason: string) {
  document.querySelector(".connect-dialog")?.remove();
  const dialog = el("div", "graph-dialog connect-dialog");
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-label", ar.connectTitle);
  const box = el("div", "graph-box connect-box");
  const head = el("div", "graph-head");
  head.append(el("h2", "", ar.connectTitle));

  const body = el("div", "connect-body");
  body.append(el("p", "", ar.connectWhy));
  const steps = el("ol");
  const step = (text: string, ...codes: string[]) => {
    const li = el("li", "", text + " ");
    codes.forEach((code, i) => {
      if (i) li.append(" ← ");
      const c = el("code", "", code);
      c.dir = "ltr";
      li.append(c);
    });
    steps.append(li);
  };
  step(ar.connectPip, "katib");
  step(ar.connectNpm, "npm run bridge");
  body.append(steps, el("p", "", ar.connectPaste));

  const form = el("form", "connect-form");
  const input = el("input");
  input.type = "text";
  input.dir = "ltr";
  input.placeholder = "ws://127.0.0.1:1421?token=…";
  input.setAttribute("aria-label", ar.connectAddress);
  input.spellcheck = false;
  const go = el("button", "btn primary", ar.connectGo);
  go.type = "submit";
  form.append(input, go);
  const problem = el("p", "connect-problem");
  problem.setAttribute("role", "alert");
  body.append(form, problem, el("p", "connect-note", ar.connectLocalNetwork),
    el("p", "connect-note", ar.connectPrivate), el("p", "connect-note", ar.connectSafari));
  const detail = el("p", "connect-note", reason);
  detail.dir = "ltr";
  body.append(detail);
  // Chrome blocks a web site from reaching this computer until the user allows
  // "local network access"; when that was refused, say where to allow it.
  navigator.permissions?.query({ name: "local-network-access" as PermissionName })
    .then((p) => { if (p.state === "denied") problem.textContent = ar.connectLocalDenied; })
    .catch(() => { /* a browser without this permission */ });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const url = bridgeFromPaste(input.value);
    if (!url) { problem.textContent = ar.connectBad; return; }
    rememberBridge(url);
    location.reload();
  });

  box.append(head, body);
  dialog.append(box);
  document.body.append(dialog);
  input.focus();
}
