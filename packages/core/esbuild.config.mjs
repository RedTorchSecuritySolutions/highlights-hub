import { build } from "esbuild";

await build({
  entryPoints: ["src/index.ts"],
  bundle: true,
  format: "esm",
  platform: "neutral",
  target: "es2022",
  outfile: "dist/index.js",
  sourcemap: true,
  // Heavy runtime deps (pdf.js, sql.js WASM) are bundled by the host (plugin / web).
  external: ["pdfjs-dist", "pdfjs-dist/*", "sql.js"],
  mainFields: ["module", "main"],
  logLevel: "info",
});
