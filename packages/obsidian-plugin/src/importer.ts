/**
 * Import pipeline, Vault/FileManager API only (no Node fs/path), so it runs on
 * Obsidian mobile. Network: none. sql.js and pdf.js are supplied by the runtime
 * (`ParserRuntime`), never fetched.
 */
import { normalizePath, TFile, TFolder, type App } from "obsidian";
import {
  bookAliasKeys,
  bookKey,
  combineBooks,
  detectFormat,
  mergeNote,
  noteBookKey,
  parseAny,
  renderFileName,
  shortTitle,
  type BookHighlights,
  type InputFormat,
  type ParseResult,
  type ParseWarning,
  type PdfJsLike,
} from "@highlights-hub/core";
import type { SqlJsStatic } from "sql.js";
import type { HighlightsHubSettings } from "./settings";

export interface SourceFile {
  name: string;
  /** Vault path when the file lives in the vault. */
  path?: string;
  bytes: Uint8Array;
}

export interface ParserRuntime {
  sqlJs(): Promise<SqlJsStatic>;
  pdfjs(): Promise<PdfJsLike>;
}

export interface ImportReport {
  files: number;
  parsed: number;
  unsupported: string[];
  failed: { name: string; error: string }[];
  books: number;
  created: string[];
  updated: string[];
  unchanged: string[];
  added: number;
  skipped: number;
  warnings: ParseWarning[];
  formats: InputFormat[];
  hiddenByClippingLimit: number;
}

/** Extensions considered by the folder import (content sniffing decides the format). */
export const SUPPORTED_EXTENSIONS = ["txt", "html", "htm", "pdf", "sqlite", "db", "lua", "json", "csv"] as const;
export const FILE_PICKER_ACCEPT = SUPPORTED_EXTENSIONS.map((e) => `.${e}`).join(",");
/** Files above this size are skipped (a full KoboReader.sqlite is usually well below it). */
export const MAX_FILE_BYTES = 256 * 1024 * 1024;

export function emptyReport(): ImportReport {
  return { files: 0, parsed: 0, unsupported: [], failed: [], books: 0, created: [], updated: [], unchanged: [], added: 0, skipped: 0, warnings: [], formats: [], hiddenByClippingLimit: 0 };
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Every file under `folder` (recursive) with a supported extension, sorted by path for stable order. */
export function listSourceFiles(folder: TFolder, outputFolder?: string): TFile[] {
  const out: TFile[] = [];
  const exts = new Set<string>(SUPPORTED_EXTENSIONS);
  const skipPrefix = outputFolder ? normalizePath(outputFolder) + "/" : undefined;
  const walk = (f: TFolder) => {
    for (const child of f.children) {
      if (child instanceof TFolder) walk(child);
      else if (child instanceof TFile && exts.has(child.extension.toLowerCase()) && !(skipPrefix && child.path.startsWith(skipPrefix))) out.push(child);
    }
  };
  walk(folder);
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

export async function readVaultSources(app: App, files: TFile[]): Promise<SourceFile[]> {
  const out: SourceFile[] = [];
  for (const f of files) out.push({ name: f.name, path: f.path, bytes: new Uint8Array(await app.vault.readBinary(f)) });
  return out;
}

async function ensureFolder(app: App, path: string): Promise<void> {
  if (!path || path === "/") return;
  let cur = "";
  for (const part of path.split("/")) {
    cur = cur ? `${cur}/${part}` : part;
    const existing = app.vault.getAbstractFileByPath(cur);
    if (existing instanceof TFolder) continue;
    if (existing) throw new Error(`"${cur}" exists and is not a folder.`);
    await app.vault.createFolder(cur);
  }
}

function withSuffix(fileName: string, n: number): string {
  return n === 1 ? fileName : fileName.replace(/\.md$/, ` (${n}).md`);
}

/** A note registered in `settings.linkedNotes` (an adopted Kindle plugin note) for this book, if it still exists. */
export async function linkedNote(app: App, settings: HighlightsHubSettings, bh: BookHighlights): Promise<TFile | null> {
  for (const k of bookAliasKeys(bh.book)) {
    const path = settings.linkedNotes[k];
    if (!path) continue;
    const f = app.vault.getAbstractFileByPath(path);
    if (!(f instanceof TFile)) continue;
    // The note's own book marker must be registered for the same path (guards against stale links).
    const own = noteBookKey(await app.vault.cachedRead(f));
    if (own !== undefined && settings.linkedNotes[own] === path) return f;
  }
  return null;
}

async function shortTitleNote(app: App, folder: string, settings: HighlightsHubSettings, bh: BookHighlights): Promise<{ file: TFile; key: string } | null> {
  const title = shortTitle(bh.book.title);
  if (title === bh.book.title.trim()) return null;
  const book = { ...bh.book, title };
  const name = renderFileName(book, settings.fileNamePattern);
  const f = app.vault.getAbstractFileByPath(normalizePath(folder === "/" ? name : `${folder}/${name}`));
  if (!(f instanceof TFile)) return null;
  const key = bookKey(book);
  return noteBookKey(await app.vault.cachedRead(f)) === key ? { file: f, key } : null;
}

/** Parse every source. Unrecognised files and parse errors are reported, never thrown. */
export async function parseSources(sources: SourceFile[], runtime: ParserRuntime, report: ImportReport): Promise<ParseResult[]> {
  const results: ParseResult[] = [];
  for (const src of sources) {
    report.files++;
    const label = src.path ?? src.name;
    if (src.bytes.byteLength > MAX_FILE_BYTES) {
      report.failed.push({ name: label, error: "File is too large." });
      continue;
    }
    const fmt = detectFormat(src.name, src.bytes);
    if (!fmt) {
      report.unsupported.push(label);
      continue;
    }
    try {
      const opts = fmt === "kobo" ? { sqlJs: await runtime.sqlJs() } : fmt === "kindle-pdf" ? { pdfjs: await runtime.pdfjs() } : {};
      const r = await parseAny(src.name, src.bytes, opts);
      results.push(r);
      report.parsed++;
      if (!report.formats.includes(fmt)) report.formats.push(fmt);
      report.warnings.push(...r.warnings.map((w) => ({ ...w, message: `${label}: ${w.message}` })));
    } catch (e) {
      report.failed.push({ name: label, error: errorText(e) });
    }
  }
  return results;
}

/** Write (create or append-merge) one note per book. */
export async function writeBooks(app: App, settings: HighlightsHubSettings, books: BookHighlights[], report: ImportReport): Promise<void> {
  const folder = normalizePath(settings.outputFolder.trim() || "/");
  // New notes use HTML comments (decision revised 2026-12-13: Obsidian shows %% comments in Live Preview too, and other apps print them). Both syntaxes are still read; existing notes keep their own.
  const opts = { noteTemplate: settings.noteTemplate, highlightTemplate: settings.highlightTemplate, markerSyntax: "html" as const };
  if (folder !== "/") await ensureFolder(app, folder);
  const claimed = new Map<string, string>(); // path -> book key, this run
  for (const bh of books) {
    report.books++;
    report.hiddenByClippingLimit += bh.clippingLimit?.count ?? 0;
    const key = bookKey(bh.book);
    const base = renderFileName(bh.book, settings.fileNamePattern);
    let path = "";
    let file: TFile | null = await linkedNote(app, settings, bh);
    // Book key recorded for the chosen note in this run (another spelling of the book may reuse it).
    let owner = key;
    if (file) {
      path = file.path;
      owner = noteBookKey(await app.vault.cachedRead(file)) ?? key;
    }
    // Pick the first name that is free or already belongs to this book.
    for (let n = 1; !path && n < 100; n++) {
      const candidate = normalizePath(folder === "/" ? withSuffix(base, n) : `${folder}/${withSuffix(base, n)}`);
      const prior = claimed.get(candidate.toLowerCase());
      if (prior !== undefined && prior !== key) continue;
      const existing = app.vault.getAbstractFileByPath(candidate);
      if (existing && !(existing instanceof TFile)) continue;
      if (existing instanceof TFile) {
        const k = noteBookKey(await app.vault.cachedRead(existing));
        if (k !== undefined && k !== key) continue;
      }
      path = candidate;
      file = existing instanceof TFile ? existing : null;
      break;
    }
    if (!path) {
      report.failed.push({ name: bh.book.title, error: "No free file name." });
      continue;
    }
    if (!file) {
      // No note under the full title: use an existing note for the same book without its subtitle
      // (Readwise drops subtitles), so a later Kindle import does not start a second note.
      const short = await shortTitleNote(app, folder, settings, bh);
      const taken = short && claimed.get(short.file.path.toLowerCase());
      if (short && (taken === undefined || taken === short.key)) {
        path = short.file.path;
        file = short.file;
        owner = short.key;
      }
    }
    claimed.set(path.toLowerCase(), owner);
    if (!file) {
      const r = mergeNote(undefined, bh, opts);
      await app.vault.create(path, r.content);
      report.created.push(path);
      report.added += r.added;
      report.skipped += r.skipped;
    } else {
      let added = 0;
      let skipped = 0;
      let changed = false;
      await app.vault.process(file, (data) => {
        const r = mergeNote(data, bh, opts);
        added = r.added;
        skipped = r.skipped;
        changed = r.content !== data;
        return r.content;
      });
      (changed ? report.updated : report.unchanged).push(path);
      report.added += added;
      report.skipped += skipped;
    }
  }
}

export async function importSources(app: App, settings: HighlightsHubSettings, sources: SourceFile[], runtime: ParserRuntime): Promise<ImportReport> {
  const report = emptyReport();
  const results = await parseSources(sources, runtime, report);
  await writeBooks(app, settings, combineBooks(results), report);
  return report;
}

/** One-line summary for a Notice. Sentence case, no plugin-name prefix needed in the body. */
export function summarize(r: ImportReport): string {
  const parts = [`${r.books} ${r.books === 1 ? "book" : "books"}`, `${r.added} new ${r.added === 1 ? "highlight" : "highlights"}`];
  if (r.skipped) parts.push(`${r.skipped} already present`);
  if (r.unsupported.length) parts.push(`${r.unsupported.length} unsupported ${r.unsupported.length === 1 ? "file" : "files"}`);
  if (r.failed.length) parts.push(`${r.failed.length} failed`);
  return `Highlights imported: ${parts.join(", ")}.`;
}

/**
 * Open the detailed report only when it tells the user something: a failure, or
 * new content that came with caveats (beta PDF, warnings, unsupported files,
 * clipping-limit gaps). A no-op re-sync just shows the one-line notice.
 */
export function shouldShowReport(r: ImportReport): boolean {
  if (r.failed.length) return true;
  const changed = r.added > 0 || r.created.length > 0 || r.updated.length > 0;
  return changed && (r.unsupported.length > 0 || r.formats.includes("kindle-pdf") || r.hiddenByClippingLimit > 0 || r.warnings.some((w) => w.kind !== "clipping-limit"));
}
