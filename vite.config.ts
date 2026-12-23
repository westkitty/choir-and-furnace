import { defineConfig } from "vite";

export default defineConfig({
  base: "/choir-and-furnace/",
  build: {
    outDir: "dist",
    sourcemap: false,
    target: "es2022",
  },
});
