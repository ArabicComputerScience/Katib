import type { Host } from "./types";
import { TauriHost, isTauri } from "./tauri";
import { WebSocketHost } from "./websocket";

export * from "./types";

export function createHost(): Host {
  if (isTauri()) return new TauriHost();
  return new WebSocketHost(bridgeUrl());
}

// Where the Lean bridge is: ?bridge=ws://… wins; a build made with
// VITE_BURHAN_BRIDGE=same-origin (the Docker image) talks to /lsp on the
// server that served the page, so it also works from a phone on the same
// network; otherwise the development bridge on localhost:1421.
function bridgeUrl(): string {
  const asked = new URLSearchParams(location.search).get("bridge");
  if (asked) return asked;
  if (import.meta.env.VITE_BURHAN_BRIDGE === "same-origin")
    return `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/lsp`;
  return "ws://localhost:1421";
}
