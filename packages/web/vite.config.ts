import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
// @ts-expect-error plain .mjs helper without types
import { viteSqlWasm } from "../../scripts/sql-wasm-module.mjs";
// @ts-expect-error plain .mjs helper without types
import { viteStubCoreFallbacks } from "../../scripts/esbuild-shared.mjs";

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  base: "./", // relative URLs: dist/ works from any static host or sub-path
  plugins: [viteSqlWasm(), viteStubCoreFallbacks()],
  resolve: {
    alias: [{ find: /^@highlights-hub\/core$/, replacement: fileURLToPath(new URL("../core/src/index.ts", import.meta.url)) }],
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
    // The modulepreload polyfill uses fetch(); CSP forbids it and nothing needs it (single entry, no lazy chunks).
    modulePreload: { polyfill: false },
    chunkSizeWarningLimit: 4096,
    sourcemap: false,
    assetsInlineLimit: 0,
  },
});
