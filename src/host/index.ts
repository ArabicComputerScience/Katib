import type { Host } from "./types";
import { TauriHost, isTauri } from "./tauri";
import { WebSocketHost } from "./websocket";

export * from "./types";

export function createHost(): Host {
  if (isTauri()) return new TauriHost();
  return new WebSocketHost(bridgeUrl());
}

/** The page is the copy of Katib on GitHub Pages (or another web site): Lean
 *  runs on the user's computer, behind a bridge the user starts and names. */
export const onPages = import.meta.env.VITE_ALBURHAN_BRIDGE === "pages";

const BRIDGE_KEY = "katib.bridge";

/** Use this bridge address (ws://127.0.0.1:…?token=…) from now on in this tab. */
export function rememberBridge(url: string) {
  sessionStorage.setItem(BRIDGE_KEY, url);
}

// Where the Lean bridge is: ?bridge=ws://… or #bridge=ws://… wins (the link
// the bridge prints; the part after # never reaches the web server); a build
// made with VITE_ALBURHAN_BRIDGE=same-origin (the Docker image) talks to /lsp
// on the server that served the page, so it also works from a phone on the
// same network; the GitHub Pages build (=pages) uses the address given last
// in this tab; otherwise the development bridge on localhost:1421.
function bridgeUrl(): string {
  const params = new URLSearchParams(location.search);
  const hash = new URLSearchParams(location.hash.slice(1));
  const asked = params.get("bridge") ?? hash.get("bridge");
  if (asked) {
    if (onPages) {
      // Keep the token out of the address bar and the history; a reload finds it here.
      rememberBridge(asked);
      params.delete("bridge");
      hash.delete("bridge");
      const q = params.toString(), h = hash.toString();
      history.replaceState(null, "", location.pathname + (q ? "?" + q : "") + (h ? "#" + h : ""));
    }
    return asked;
  }
  if (import.meta.env.VITE_ALBURHAN_BRIDGE === "same-origin") {
    // `pip install alkatib` serves the page with ?token=… (like Jupyter): the
    // server also keeps it in a cookie, and the page passes it on to /lsp.
    const token = params.get("token");
    let url = `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/lsp`;
    if (token) {
      url += "?token=" + encodeURIComponent(token);
      params.delete("token"); // keep the secret out of the address bar and history
      const rest = params.toString();
      history.replaceState(null, "", location.pathname + (rest ? "?" + rest : "") + location.hash);
    }
    return url;
  }
  if (onPages) return sessionStorage.getItem(BRIDGE_KEY) ?? "ws://127.0.0.1:1421";
  return "ws://localhost:1421";
}
