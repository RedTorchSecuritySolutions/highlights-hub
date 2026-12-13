declare module "hh:sql-wasm" {
  /** sql.js WASM, gzip-compressed, base64. */
  export const SQL_WASM_GZ_B64: string;
  export const SQL_WASM_BYTES: number;
}

declare module "sql.js/dist/sql-wasm-browser.js" {
  import initSqlJs from "sql.js";
  export default initSqlJs;
}
