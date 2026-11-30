import react from "@vitejs/plugin-react";
import { defineConfig } from "electron-vite";

// Semua dependensi (termasuk @testpulse/shared dan zod) dibundel, sehingga aplikasi terpaket tidak butuh node_modules.
export default defineConfig({
  main: {
    build: { externalizeDeps: false },
  },
  preload: {
    build: {
      externalizeDeps: false,
      // Preload dengan sandbox: true wajib CommonJS.
      rollupOptions: { output: { format: "cjs", entryFileNames: "[name].cjs" } },
    },
  },
  renderer: {
    plugins: [react()],
    build: { minify: true },
  },
});
