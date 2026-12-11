import { defineConfig } from "vite";

// Tauri expects a fixed dev port; 1421 is used by the Lean WebSocket bridge.
export default defineConfig({
  clearScreen: false,
  server: { port: 1420, strictPort: true, host: "127.0.0.1" },
  build: { target: ["es2021", "safari15"], sourcemap: true, chunkSizeWarningLimit: 2000 },
});
