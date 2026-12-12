import type { Host } from "./types";
import { TauriHost, isTauri } from "./tauri";
import { WebSocketHost } from "./websocket";

export * from "./types";

export function createHost(): Host {
  if (isTauri()) return new TauriHost();
  return new WebSocketHost(bridgeUrl());
}

// Where the Lean bridge is: ?bridge=ws://… wins; a build made with
// VITE_ALBURHAN_BRIDGE=same-origin (the Docker image) talks to /lsp on the
// server that served the page, so it also works from a phone on the same
// network; otherwise the development bridge on localhost:1421.
function bridgeUrl(): string {
  const asked = new URLSearchParams(location.search).get("bridge");
  if (asked) return asked;
  if (import.meta.env.VITE_ALBURHAN_BRIDGE === "same-origin") {
    // `pip install katib` serves the page with ?token=… (like Jupyter): the
    // server also keeps it in a cookie, and the page passes it on to /lsp.
    const params = new URLSearchParams(location.search);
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
  return "ws://localhost:1421";
}
