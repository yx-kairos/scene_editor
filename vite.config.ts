import { defineConfig } from "vite";
import { fileURLToPath, URL } from "node:url";

// Project site under https://yx-kairos.github.io/scene_editor/
const base = process.env.GITHUB_ACTIONS === "true" ? "/scene_editor/" : "/";

export default defineConfig({
  base,
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  server: {
    port: 5173,
    open: false,
  },
  // Pre-bundle everything on first dev start. A mid-session "new dependencies
  // optimized" re-run leaves the browser holding chunk URLs from two runs,
  // which duplicates @babylonjs/core (two ShaderStores) and breaks all
  // materials (shader fetch falls back to index.html → black viewport).
  optimizeDeps: {
    include: ["@babylonjs/core", "@supabase/supabase-js", "zod"],
  },
  build: {
    target: "es2022",
    sourcemap: true,
    outDir: "dist",
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL("./index.html", import.meta.url)),
        list: fileURLToPath(new URL("./list.html", import.meta.url)),
        model: fileURLToPath(new URL("./model.html", import.meta.url)),
      },
    },
  },
});
