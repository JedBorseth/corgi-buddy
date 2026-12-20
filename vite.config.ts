import { defineConfig } from "vite";

export default defineConfig({
  root: "src",
  base: "./",
  publicDir: "../public",
  build: { outDir: "../dist", emptyOutDir: true, target: "chrome130", chunkSizeWarningLimit: 1200 },
  server: { port: 5199, strictPort: true },
  test: { root: ".", include: ["tests/**/*.test.ts"] },
} as never);
