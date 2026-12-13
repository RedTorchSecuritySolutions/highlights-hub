import { build } from "esbuild";
import { copyFileSync, mkdirSync, statSync } from "node:fs";
import { esbuildSqlWasm } from "../../scripts/sql-wasm-module.mjs";
import { coreFromSource, stubCoreFallbacks } from "../../scripts/esbuild-shared.mjs";

const dev = process.argv.includes("--dev");
mkdirSync("dist", { recursive: true });

await build({
  entryPoints: ["src/main.ts"],
  bundle: true,
  format: "cjs",
  platform: "browser",
  // Obsidian mobile uses the system WebView; es2020 keeps BigInt (hash) and lowers newer syntax.
  target: "es2020",
  outfile: "dist/main.js",
  external: ["obsidian", "electron", "@codemirror/*", "@lezer/*"],
  plugins: [coreFromSource, stubCoreFallbacks, esbuildSqlWasm],
  inject: ["../../scripts/no-network-shim.js"],
  define: { fetch: "__hhNoNetwork", XMLHttpRequest: "__hhNoNetwork", WebSocket: "__hhNoNetwork", EventSource: "__hhNoNetwork" },
  minify: !dev,
  sourcemap: dev ? "inline" : false,
  treeShaking: true,
  legalComments: "eof",
  logLevel: "info",
});

// manifest.json and versions.json live at the repository root (the directory reads them there).
copyFileSync("../../manifest.json", "dist/manifest.json");
copyFileSync("styles.css", "dist/styles.css");
console.log(`dist/main.js ${(statSync("dist/main.js").size / 1024).toFixed(1)} kB (release folder: dist/)`);
