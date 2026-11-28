import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import tauri from "./src-tauri/tauri.conf.json";
import { browserBridge } from "./browserBridge";

export default defineConfig(({ mode }) => ({
  plugins: mode === "arko-live" ? [browserBridge()] : [],
  publicDir: false,
  esbuild: { jsx: "automatic" },
  envDir: false,
  server: {
    host: "127.0.0.1",
    port: 5184,
    strictPort: true,
    cors: false,
    headers: {
      "Content-Security-Policy": mode === "tauri"
        ? tauri.app.security.devCsp
        : "frame-ancestors 'none'; connect-src 'self' ws://127.0.0.1:5184 ipc: http://ipc.localhost",
    },
    fs: { allow: [fileURLToPath(new URL(".", import.meta.url)), fileURLToPath(new URL("../assets", import.meta.url))] },
    watch: { ignored: ["**/src-tauri/**"] },
  },
  test: { environment: "jsdom", include: ["src/**/*.test.tsx"] },
}));
