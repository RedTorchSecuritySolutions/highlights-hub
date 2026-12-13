/**
 * Browser runtime. Everything is bundled and loaded with the page:
 *  - pdf.js runs its "worker" on the main thread (the worker module is bundled and
 *    exposed as globalThis.pdfjsWorker), so no worker script is fetched;
 *  - sql.js uses the WASM inlined into the bundle (no .wasm fetch; CSP connect-src 'none').
 */
import * as pdfjs from "pdfjs-dist/build/pdf.mjs";
import * as pdfjsWorker from "pdfjs-dist/build/pdf.worker.mjs";
import { loadInlineSqlJs } from "@highlights-hub/core/host/sqljs";
import type { PdfJsLike } from "@highlights-hub/core";
import type { Runtime } from "./convert";

(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = pdfjsWorker;

export const browserRuntime: Runtime = {
  sqlJs: () => loadInlineSqlJs(),
  pdfjs: async () => pdfjs as unknown as PdfJsLike,
};
