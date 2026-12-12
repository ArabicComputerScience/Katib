import { defineConfig } from "vite";

// Tauri expects a fixed dev port; 1421 is used by the Lean WebSocket bridge.
// KATIB_BASE: the folder the page is served from (GitHub Pages: /Katib/).
export default defineConfig({
  base: process.env.KATIB_BASE ?? "/",
  clearScreen: false,
  server: { port: 1420, strictPort: true, host: "127.0.0.1" },
  build: { target: ["es2021", "safari15"], sourcemap: true, chunkSizeWarningLimit: 2000 },
});
