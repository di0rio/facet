import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Tauri embeds the built files from dist/ (tauri.conf.json `frontendDist`) in the binary.
export default defineConfig({
  root: "web",
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    // WebKitGTK 2.4x on the oldest supported distros: no newer syntax than this.
    target: "safari16",
    // The files ship inside the app and load from disk: one big chunk costs nothing to download.
    chunkSizeWarningLimit: 2000,
  },
});
