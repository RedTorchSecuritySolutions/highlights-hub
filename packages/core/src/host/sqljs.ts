/**
 * Host runtime for sql.js: the browser build of the Emscripten loader plus the
 * WASM binary inlined (gzip + base64, virtual module "hh:sql-wasm"). Passing
 * `wasmBinary` means sql.js never calls fetch/XMLHttpRequest. Used by the
 * Obsidian plugin and the web converter; not part of the core index.
 */
import { gunzipSync } from "fflate";
import initSqlJs from "sql.js/dist/sql-wasm-browser.js";
import type { SqlJsStatic } from "sql.js";
import { SQL_WASM_GZ_B64 } from "hh:sql-wasm";

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

let pending: Promise<SqlJsStatic> | undefined;

/** Initialise sql.js once (lazily: only when a Kobo database is imported). */
export function loadInlineSqlJs(): Promise<SqlJsStatic> {
  pending ??= initSqlJs({ wasmBinary: gunzipSync(base64ToBytes(SQL_WASM_GZ_B64)) as unknown as ArrayBuffer }).catch((e: unknown) => {
    pending = undefined;
    throw e;
  });
  return pending;
}
