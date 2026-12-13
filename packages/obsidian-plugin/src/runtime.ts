import { loadPdfJs } from "obsidian";
import { loadInlineSqlJs } from "@highlights-hub/core/host/sqljs";
import type { PdfJsLike } from "@highlights-hub/core";
import type { ParserRuntime } from "./importer";

/**
 * Mobile-safe parser runtime:
 *  - pdf.js: Obsidian's own bundled copy via `loadPdfJs()` (worker already configured; nothing downloaded).
 *  - sql.js: browser loader + WASM inlined in main.js (gzip/base64), initialised on first Kobo import.
 */
export const obsidianRuntime: ParserRuntime = {
  sqlJs: () => loadInlineSqlJs(),
  pdfjs: async () => (await loadPdfJs()) as PdfJsLike,
};
