// Injected into the Obsidian plugin bundle. esbuild `define` rewrites every
// global `fetch` / `XMLHttpRequest` / `WebSocket` / `EventSource` reference
// (only the sql.js Emscripten loader has any, on a path we never take because
// the WASM is inlined) to this function, so the shipped main.js cannot reach the network.
export function __hhNoNetwork() {
  throw new Error("Highlights Hub makes no network requests.");
}
