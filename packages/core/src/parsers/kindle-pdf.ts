/**
 * Kindle notebook PDF export parser ("Export notes" → email → PDF).
 *
 * STATUS: UNVERIFIED. No public, licence-compatible real Kindle notebook PDF was
 * found. The layout implemented here follows public descriptions and the test
 * markup of obsidian-kindle-highlight-import (MIT):
 *
 *   <Title>                       (first page, may wrap)
 *   by <Author>[; <Author>...]
 *   Highlight (<colour>) [and Note] | Page <n>
 *   <highlight text, wrapped>
 *   <note paragraph>              (only when "and Note")
 *   Note | Page <n>               (standalone note)
 *   Bookmark | Page <n>           (dropped)
 *
 * TODO(real-sample): verify against 2-3 real exports (device + Android app,
 * EN + one other locale): heading wording, how the note paragraph is
 * distinguished, headers/footers, chapter lines, and Scribe handwritten notes.
 *
 * Two layers: `parseKindlePdfLines` (pure, testable on line arrays) and
 * `parseKindlePdf` (pdf.js text extraction → lines with "" paragraph breaks).
 */
import { highlightHash } from "../hash.js";
import type { Highlight, ParseResult, ParseWarning } from "../model.js";
import { BookCollector, compact, last } from "../util/collect.js";

const HEADING_RE =
  /^(highlight|note|bookmark|subrayado|nota|marcador|markierung|notiz|lesezeichen|surlignement|signet|evidenziazione|segnalibro|destaque)\s*(?:\(([^)]*)\))?\s*(and note|y nota|und notiz|et note|e nota)?\s*[|·]\s*(?:page|p[áa]gina|seite|pagina|location|posici[oó]n|position|emplacement|posizione)\s*([0-9ivxlcdm]+(?:-[0-9ivxlcdm]+)?)\s*$/i;
const NOTE_KIND = /^(note|nota|notiz)$/i;
const BOOKMARK_KIND = /^(bookmark|marcador|lesezeichen|signet|segnalibro)$/i;

interface Block {
  kind: "highlight" | "note" | "bookmark";
  withNote: boolean;
  color?: string;
  page: string;
  paragraphs: string[][];
}

function joinLines(lines: string[]): string {
  return lines.reduce((acc, l) => (acc === "" ? l : acc.endsWith("-") ? acc + l : `${acc} ${l}`), "").trim();
}

/** Parse pre-extracted text: one array of lines per page; "" marks a paragraph break. */
export function parseKindlePdfLines(pages: string[][]): ParseResult {
  const lines: string[] = [];
  pages.forEach((p, i) => {
    if (i > 0) lines.push(""); // page break = paragraph break
    lines.push(...p.map((l) => l.replace(/\s+/g, " ").trim()));
  });

  const firstHeading = lines.findIndex((l) => HEADING_RE.test(l));
  if (firstHeading < 0) throw new Error("Not a Kindle notebook PDF: no 'Highlight | Page' headings found.");

  const front = lines.slice(0, firstHeading).filter(Boolean);
  const byIdx = front.findIndex((l) => /^by\s+/i.test(l) || /^(de|von|par|di)\s+/i.test(l));
  const title = joinLines(byIdx >= 0 ? front.slice(0, byIdx) : front.slice(0, 1)) || "Untitled";
  const author = byIdx >= 0 ? front[byIdx]!.replace(/^\S+\s+/, "").trim() : "";

  const blocks: Block[] = [];
  for (const line of lines.slice(firstHeading)) {
    const m = HEADING_RE.exec(line);
    if (m) {
      const kindWord = m[1]!;
      const block: Block = {
        kind: BOOKMARK_KIND.test(kindWord) ? "bookmark" : NOTE_KIND.test(kindWord) ? "note" : "highlight",
        withNote: Boolean(m[3]),
        page: m[4]!,
        paragraphs: [[]],
      };
      if (m[2]) block.color = m[2].trim().toLowerCase();
      blocks.push(block);
      continue;
    }
    const cur = last(blocks)!;
    if (line === "") {
      if (last(cur.paragraphs)!.length) cur.paragraphs.push([]);
    } else last(cur.paragraphs)!.push(line);
  }

  const book = { title, author };
  const warnings: ParseWarning[] = [];
  const out: Highlight[] = [];
  for (const b of blocks) {
    const paras = b.paragraphs.filter((p) => p.length).map(joinLines);
    if (b.kind === "bookmark" || !paras.length) continue;
    if (b.kind === "note") {
      const note = paras.join("\n\n");
      out.push(compact<Highlight>({ text: "", note, page: b.page, hash: highlightHash(book, `\u0000note:${note}`, b.page) }));
      warnings.push({ kind: "unattached-note", message: "Standalone note (no highlight in the PDF heading).", book: title, location: b.page });
      continue;
    }
    let textParas = paras;
    let note: string | undefined;
    if (b.withNote && paras.length > 1) {
      note = last(paras);
      textParas = paras.slice(0, -1);
    }
    const text = textParas.join("\n\n");
    out.push(compact<Highlight>({ text, note, page: b.page, color: b.color, hash: highlightHash(book, text, b.page) }));
  }

  const c = new BookCollector("kindle-pdf");
  for (const h of out) c.add(title, author, h);
  return { books: c.result(), warnings };
}

/** Minimal surface of pdf.js we use, so hosts can inject their own copy (Obsidian: `loadPdfJs()`). */
export interface PdfJsLike {
  getDocument(src: { data: Uint8Array; [k: string]: unknown }): {
    promise: Promise<{
      numPages: number;
      getPage(n: number): Promise<{ getTextContent(): Promise<{ items: unknown[] }> }>;
      destroy?(): Promise<void>;
    }>;
  };
}

interface TextItem {
  str: string;
  transform: number[];
  height?: number;
}

export async function extractPdfLines(bytes: Uint8Array, pdfjs: PdfJsLike): Promise<string[][]> {
  const doc = await pdfjs.getDocument({ data: bytes, isEvalSupported: false, disableFontFace: true, verbosity: 0 }).promise;
  const pages: string[][] = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const items = (await page.getTextContent()).items.filter((i): i is TextItem => typeof (i as TextItem).str === "string");
      // Group runs into visual lines by baseline y.
      const rows: { y: number; h: number; parts: { x: number; s: string }[] }[] = [];
      for (const it of items) {
        if (!it.str.trim()) continue;
        const x = it.transform[4] ?? 0;
        const y = it.transform[5] ?? 0;
        const h = it.height || Math.abs(it.transform[3] ?? 0) || 10;
        const row = rows.find((r) => Math.abs(r.y - y) < Math.max(2, h * 0.3));
        if (row) row.parts.push({ x, s: it.str });
        else rows.push({ y, h, parts: [{ x, s: it.str }] });
      }
      rows.sort((a, b) => b.y - a.y);
      const lines: string[] = [];
      rows.forEach((r, i) => {
        const prev = rows[i - 1];
        if (prev && prev.y - r.y > 1.6 * Math.max(prev.h, r.h)) lines.push("");
        lines.push(
          r.parts
            .sort((a, b) => a.x - b.x)
            .map((p) => p.s)
            .join(" ")
            .replace(/\s+/g, " ")
            .trim(),
        );
      });
      pages.push(lines);
    }
  } finally {
    await doc.destroy?.();
  }
  return pages;
}

export async function parseKindlePdf(bytes: Uint8Array, opts: { pdfjs?: PdfJsLike } = {}): Promise<ParseResult> {
  const pdfjs = opts.pdfjs ?? ((await import("pdfjs-dist/legacy/build/pdf.mjs")) as unknown as PdfJsLike);
  // pdf.js may transfer (detach) the buffer it is given; hand it a copy.
  return parseKindlePdfLines(await extractPdfLines(bytes.slice(), pdfjs));
}
