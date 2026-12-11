import type { Host } from "./types";
import { TauriHost, isTauri } from "./tauri";
import { WebSocketHost } from "./websocket";

export * from "./types";

export function createHost(): Host {
  if (isTauri()) return new TauriHost();
  const url = new URLSearchParams(location.search).get("bridge") ?? "ws://localhost:1421";
  return new WebSocketHost(url);
}
