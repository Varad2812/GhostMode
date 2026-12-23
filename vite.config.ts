import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  // Connector secrets are loaded by Node. Saving them must not reload the UI mid-save.
  envDir: false,
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5180,
    strictPort: true,
    proxy: {
      "/api": "http://127.0.0.1:8787",
      "/swagger": "http://127.0.0.1:8787",
      "/auth": "http://127.0.0.1:8787",
      "/webhooks": "http://127.0.0.1:8787",
    },
  },
  build: { target: "es2022" },
});
