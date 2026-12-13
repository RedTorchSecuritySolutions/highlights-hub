// Shared by the Obsidian plugin (esbuild), the web converter (Vite) and vitest:
// provides the virtual module "hh:sql-wasm" = sql.js WASM, gzip-compressed and
// base64-inlined, so neither host ever fetches a .wasm file (no network, CSP
// connect-src 'none', Obsidian mobile).
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { gzipSync } from "fflate";

export const VIRTUAL_ID = "hh:sql-wasm";
const require = createRequire(import.meta.url);

let cached;
export function sqlWasmModuleSource() {
  if (!cached) {
    const wasm = readFileSync(require.resolve("sql.js/dist/sql-wasm-browser.wasm"));
    const gz = gzipSync(new Uint8Array(wasm), { level: 9, mtime: 0 });
    cached = `export const SQL_WASM_GZ_B64 = ${JSON.stringify(Buffer.from(gz).toString("base64"))};\nexport const SQL_WASM_BYTES = ${wasm.length};\n`;
  }
  return cached;
}

/** esbuild plugin. */
export const esbuildSqlWasm = {
  name: "hh-sql-wasm",
  setup(build) {
    build.onResolve({ filter: /^hh:sql-wasm$/ }, () => ({ path: VIRTUAL_ID, namespace: "hh-sql-wasm" }));
    build.onLoad({ filter: /.*/, namespace: "hh-sql-wasm" }, () => ({ contents: sqlWasmModuleSource(), loader: "js" }));
  },
};

/** Vite / vitest plugin. */
export function viteSqlWasm() {
  return {
    name: "hh-sql-wasm",
    enforce: "pre",
    resolveId(id) {
      return id === VIRTUAL_ID ? "\0" + VIRTUAL_ID : null;
    },
    load(id) {
      return id === "\0" + VIRTUAL_ID ? sqlWasmModuleSource() : null;
    },
  };
}
