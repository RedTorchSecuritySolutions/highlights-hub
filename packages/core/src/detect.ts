import type { ParseResult } from "./model.js";
import { parseKindleClippings } from "./parsers/kindle-clippings.js";
import { parseKindleHtml } from "./parsers/kindle-html.js";
import { parseKindlePdf, type PdfJsLike } from "./parsers/kindle-pdf.js";
import { parseKoboSqlite, type KoboOptions } from "./parsers/kobo.js";
import { parseKOReaderJson, parseKOReaderLua } from "./parsers/koreader.js";
import { isReadwiseHeader, parseReadwiseCsv } from "./parsers/readwise-csv.js";
import { csvHeader } from "./util/csv.js";

export type InputFormat = "kindle-clippings" | "kindle-html" | "kindle-pdf" | "kobo" | "koreader-lua" | "koreader-json" | "readwise-csv";

const startsWith = (b: Uint8Array, sig: string) => sig.split("").every((c, i) => b[i] === c.charCodeAt(0));
const decoder = new TextDecoder("utf-8");

/** Sniff the export type from content (file name is only a tie-breaker). */
export function detectFormat(fileName: string, bytes: Uint8Array): InputFormat | undefined {
  if (startsWith(bytes, "SQLite format 3\u0000")) return "kobo";
  if (startsWith(bytes, "%PDF-")) return "kindle-pdf";
  const head = decoder.decode(bytes.subarray(0, 64 * 1024)).replace(/^\uFEFF/, "");
  const trimmed = head.trimStart();
  // Readwise CSV: decided by the header row alone (a highlight may quote any other format).
  if (/^[^\r\n]{0,2000}book title/i.test(head) && isReadwiseHeader(csvHeader(head))) return "readwise-csv";
  if (/class\s*=\s*["'][^"']*\b(bookTitle|noteHeading)\b/.test(head)) return "kindle-html";
  if (trimmed.startsWith("{") && /"(entries|documents)"\s*:/.test(head)) return "koreader-json";
  if (/^(--[^\n]*\n\s*)*return\s*\{/.test(trimmed) || /metadata\.[a-z0-9]+\.lua$/i.test(fileName)) return "koreader-lua";
  if (/^={10}\s*$/m.test(head) && /^\s*-\s.*\|/m.test(head)) return "kindle-clippings";
  return undefined;
}

export interface ParseAnyOptions extends KoboOptions {
  pdfjs?: PdfJsLike;
}

export async function parseAny(fileName: string, bytes: Uint8Array, opts: ParseAnyOptions = {}): Promise<ParseResult> {
  const fmt = detectFormat(fileName, bytes);
  const text = () => decoder.decode(bytes);
  switch (fmt) {
    case "kobo":
      return parseKoboSqlite(bytes, opts);
    case "kindle-pdf":
      return parseKindlePdf(bytes, opts.pdfjs ? { pdfjs: opts.pdfjs } : {});
    case "kindle-html":
      return parseKindleHtml(text());
    case "koreader-json":
      return parseKOReaderJson(text());
    case "koreader-lua":
      return parseKOReaderLua(text(), { fileName });
    case "kindle-clippings":
      return parseKindleClippings(text());
    case "readwise-csv":
      return parseReadwiseCsv(text());
    default:
      throw new Error(`Unrecognised highlights export: ${fileName}`);
  }
}
