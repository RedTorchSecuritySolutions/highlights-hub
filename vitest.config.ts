import { defineConfig } from "vitest/config";
// @ts-expect-error plain .mjs helper without types
import { viteSqlWasm } from "./scripts/sql-wasm-module.mjs";

export default defineConfig({
  plugins: [viteSqlWasm()],
  resolve: {
    alias: [
      // Obsidian's API package ships types only; tests use an in-memory mock.
      { find: /^obsidian$/, replacement: new URL("./packages/obsidian-plugin/test/obsidian-mock.ts", import.meta.url).pathname },
      // Test hosts against core source, never a stale dist/.
      { find: /^@highlights-hub\/core$/, replacement: new URL("./packages/core/src/index.ts", import.meta.url).pathname },
    ],
  },
  test: {
    include: ["packages/*/test/**/*.test.ts"],
    environment: "node",
    setupFiles: ["packages/core/test/setup-tz.ts"],
    testTimeout: 30000,
  },
});
