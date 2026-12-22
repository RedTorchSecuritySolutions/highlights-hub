/**
 * Pure conversion pipeline for the web converter (no DOM): files → book notes → zip.
 * Shares parsers, dedupe, rendering and file naming with the Obsidian plugin.
 */
import {
  bookKey,
  combineBooks,
  detectFormat,
  mergeNote,
  parseAny,
  renderFileName,
  type BookHighlights,
  type InputFormat,
  type ParseResult,
  type ParseWarning,
  type PdfJsLike,
} from "@highlights-hub/core";
import { zipSync, type Zippable } from "fflate";
import type { SqlJsStatic } from "sql.js";

export interface InputFile {
  name: string;
  bytes: Uint8Array;
}

export interface Runtime {
  sqlJs(): Promise<SqlJsStatic>;
  pdfjs(): Promise<PdfJsLike>;
}

export interface FileOutcome {
  name: string;
  format?: InputFormat;
  books: number;
  error?: string;
}

export interface Note {
  fileName: string;
  content: string;
  book: BookHighlights;
}

export interface Conversion {
  files: FileOutcome[];
  notes: Note[];
  warnings: ParseWarning[];
  highlights: number;
  hiddenByClippingLimit: number;
  usedBetaPdf: boolean;
}

export const MAX_FILE_BYTES = 256 * 1024 * 1024;
export const ACCEPT = ".txt,.html,.htm,.pdf,.sqlite,.db,.lua,.json,.csv";

export async function parseFiles(files: InputFile[], runtime: Runtime): Promise<{ outcomes: FileOutcome[]; results: ParseResult[] }> {
  const outcomes: FileOutcome[] = [];
  const results: ParseResult[] = [];
  for (const f of files) {
    if (f.bytes.byteLength > MAX_FILE_BYTES) {
      outcomes.push({ name: f.name, books: 0, error: "File is too large." });
      continue;
    }
    const format = detectFormat(f.name, f.bytes);
    if (!format) {
      outcomes.push({ name: f.name, books: 0, error: "Not a supported highlights export." });
      continue;
    }
    try {
      const opts = format === "kobo" ? { sqlJs: await runtime.sqlJs() } : format === "kindle-pdf" ? { pdfjs: await runtime.pdfjs() } : {};
      const r = await parseAny(f.name, f.bytes, opts);
      r.warnings = r.warnings.map((w) => ({ ...w, message: `${f.name}: ${w.message}` }));
      results.push(r);
      outcomes.push({ name: f.name, format, books: r.books.length });
    } catch (e) {
      outcomes.push({ name: f.name, format, books: 0, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return { outcomes, results };
}

export interface RenderSettings {
  fileNamePattern?: string;
}

/** One note per book; distinct books that map to one file name get " (2)", " (3)", ... */
export function renderNotes(books: BookHighlights[], settings: RenderSettings = {}): Note[] {
  const used = new Map<string, string>();
  const notes: Note[] = [];
  for (const bh of books) {
    const base = renderFileName(bh.book, settings.fileNamePattern || undefined);
    const key = bookKey(bh.book);
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()) && used.get(name.toLowerCase()) !== key; n++) name = base.replace(/\.md$/, ` (${n}).md`);
    used.set(name.toLowerCase(), key);
    notes.push({ fileName: name, content: mergeNote(undefined, bh, { markerSyntax: "html" }).content, book: bh });
  }
  return notes;
}

export async function convert(files: InputFile[], runtime: Runtime, settings: RenderSettings = {}): Promise<Conversion> {
  const { outcomes, results } = await parseFiles(files, runtime);
  const books = combineBooks(results);
  const notes = renderNotes(books, settings);
  return {
    files: outcomes,
    notes,
    warnings: results.flatMap((r) => r.warnings),
    highlights: books.reduce((n, b) => n + b.highlights.length, 0),
    hiddenByClippingLimit: books.reduce((n, b) => n + (b.clippingLimit?.count ?? 0), 0),
    usedBetaPdf: outcomes.some((o) => o.format === "kindle-pdf" && !o.error),
  };
}

const enc = new TextEncoder();
/** Fixed timestamp so the same input gives a byte-identical zip. */
const ZIP_MTIME = new Date(2020, 0, 1);

export function zipNotes(notes: Note[], folder = "Highlights"): Uint8Array {
  const files: Zippable = {};
  for (const n of notes) files[`${folder}/${n.fileName}`] = [enc.encode(n.content), { mtime: ZIP_MTIME }];
  return zipSync(files, { level: 6 });
}
