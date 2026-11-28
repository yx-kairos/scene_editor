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
  build: {
    target: "es2022",
    sourcemap: true,
    outDir: "dist",
  },
});
