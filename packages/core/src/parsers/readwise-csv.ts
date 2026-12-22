/**
 * Readwise "Export all highlights" CSV (readwise.io/export, CSV option).
 *
 * Header (current exports, see fixtures/SOURCES.md):
 *   Highlight, Book Title, Book Author, Amazon Book ID, Note, Color, Tags,
 *   Location Type, Location, Highlighted at, Document tags
 * Older exports lack "Document tags". Columns are matched by header name
 * (case-insensitive), so order and extra columns do not matter; only
 * "Highlight" and "Book Title" are required.
 *
 * Location Type (Readwise API: page, location, none, order, offset, time_offset;
 * articles from read-later apps export it empty with Location "0"):
 *   - location     Kindle location. Kept as `location`, and used as the hash anchor
 *                  exactly like the Kindle parsers do.
 *   - page         Page number. Kept as `page` (anchor too).
 *   - order        Position index Readwise assigns (articles, tweets, KOReader).
 *   - offset       Character offset (Readwise Reader).
 *   - time_offset  Seconds into a recording (podcasts).
 *                  These three are not shown; they order the highlights and
 *                  are part of the hash anchor ("order 12", ...).
 *   - none / empty No position.
 *
 * Dedupe: every Readwise highlight is in the "readwise" location system (see
 * combine.ts). Readwise shortens book titles (it drops subtitles), so its hashes
 * often differ from those of a later Kindle import of the same book; being a
 * separate system lets the exact-text rule catch those duplicates instead.
 *
 * "Highlighted at" is UTC ("2011-01-30 04:56:00+00:00"); it is converted to naive
 * local time on the importing device, like the KOReader JSON timestamps.
 */
import { highlightHash } from "../hash.js";
import type { BookHighlights, Highlight, ParseResult, ParseWarning } from "../model.js";
import { BookCollector, compact } from "../util/collect.js";
import { parseCsv } from "../util/csv.js";
import { fromUnixSeconds, normalizeIsoish } from "../util/dates.js";

const COLUMNS = {
  text: "highlight",
  title: "book title",
  author: "book author",
  asin: "amazon book id",
  note: "note",
  color: "color",
  tags: "tags",
  locType: "location type",
  loc: "location",
  date: "highlighted at",
  docTags: "document tags",
} as const;
type Column = keyof typeof COLUMNS;

/** True for a header row of the Readwise highlights CSV. */
export function isReadwiseHeader(cells: string[]): boolean {
  const set = new Set(cells.map((c) => c.trim().toLowerCase()));
  return set.has("highlight") && set.has("book title") && (set.has("book author") || set.has("location type") || set.has("highlighted at"));
}

/** Obsidian tag form: no leading "#", whitespace becomes "-", empty and duplicate tags dropped. */
export function cleanTags(raw: string | undefined): string[] {
  if (!raw) return [];
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const t = part.trim().replace(/^#+/, "").replace(/\s+/g, "-").replace(/[,#]/g, "");
    if (t && !out.includes(t)) out.push(t);
  }
  return out;
}

/** Readwise UTC timestamp to naive local ISO. Values without a zone are taken as UTC (Readwise's default). */
export function readwiseDate(raw: string | undefined): string | undefined {
  const s = raw?.trim();
  if (!s) return undefined;
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i.exec(s);
  if (!m) return normalizeIsoish(s);
  const [, y, mo, d, h, mi, sec, zone] = m;
  let ms = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(sec ?? 0));
  if (zone && zone.toUpperCase() !== "Z") {
    const z = /^([+-])(\d{2}):?(\d{2})$/.exec(zone)!;
    const offset = (Number(z[2]) * 60 + Number(z[3])) * 60_000;
    ms -= z[1] === "+" ? offset : -offset;
  }
  return fromUnixSeconds(ms / 1000);
}

const POSITIONAL = new Set(["location", "page", "order", "offset", "time_offset"]);

interface Row {
  h: Highlight;
  pos?: number;
}

export function parseReadwiseCsv(text: string): ParseResult {
  const rows = parseCsv(text);
  const header = rows[0];
  if (!header || !isReadwiseHeader(header)) throw new Error("Not a Readwise CSV export: the header has no Highlight / Book Title columns.");
  const index = new Map(header.map((h, i) => [h.trim().toLowerCase(), i] as const));
  const col = (row: string[], c: Column): string => {
    const i = index.get(COLUMNS[c]);
    return i === undefined ? "" : (row[i] ?? "");
  };

  const warnings: ParseWarning[] = [];
  const collector = new BookCollector("readwise");
  // Rows per book (the collector groups spelling variants of one book together).
  const byBook = new Map<BookHighlights, Row[]>();

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r]!;
    if (row.every((c) => c.trim() === "")) continue;
    const body = col(row, "text").replace(/\r\n?/g, "\n").trim();
    const note = col(row, "note").replace(/\r\n?/g, "\n").trim();
    const title = col(row, "title").trim() || "Untitled";
    const author = col(row, "author").trim();
    if (!body && !note) {
      warnings.push({ kind: "malformed-entry", message: `Row ${r + 1} has no highlight text; skipped.`, book: title });
      continue;
    }
    const type = col(row, "locType").trim().toLowerCase();
    const loc = col(row, "loc").trim();
    const num = /^\d+$/.test(loc) ? Number(loc) : undefined;
    let anchor: string | undefined;
    const h: Highlight = { text: body, hash: "" };
    if (type === "location" && loc) {
      h.location = loc;
      anchor = loc;
    } else if (type === "page" && loc) {
      h.page = loc;
      anchor = loc;
    } else if (type && type !== "none" && loc) {
      anchor = `${type} ${loc}`;
    }
    if (note) h.note = note;
    const color = col(row, "color").trim().toLowerCase();
    if (color) h.color = color;
    const date = readwiseDate(col(row, "date"));
    if (date) h.date = date;
    const tags = cleanTags(col(row, "tags"));
    if (tags.length) h.tags = tags;
    h.hash = highlightHash({ title, author }, body || `\u0000note:${note}`, anchor);
    compact(h);

    const bh = collector.book(title, author);
    let list = byBook.get(bh);
    if (!list) byBook.set(bh, (list = []));
    list.push({ h, ...(POSITIONAL.has(type) && num !== undefined ? { pos: num } : {}) });
    for (const t of cleanTags(col(row, "docTags"))) {
      const known = (bh.book.tags ??= []);
      if (!known.includes(t)) known.push(t);
    }
  }

  for (const [bh, list] of byBook) {
    // Reading order when every row has a numeric position; otherwise the export's own order.
    const ordered = list.every((x) => x.pos !== undefined) ? list.map((x, i) => ({ ...x, i })).sort((a, b) => a.pos! - b.pos! || a.i - b.i) : list;
    for (const x of ordered) bh.highlights.push(x.h);
  }
  return { books: collector.result(), warnings };
}
