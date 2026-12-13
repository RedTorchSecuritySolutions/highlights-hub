import { build } from "esbuild";

await build({
  entryPoints: ["src/main.ts"],
  bundle: true,
  format: "cjs",
  platform: "browser",
  target: "es2020",
  outfile: "dist/main.js",
  external: ["obsidian", "electron", "pdfjs-dist", "sql.js"],
  logLevel: "info",
});
