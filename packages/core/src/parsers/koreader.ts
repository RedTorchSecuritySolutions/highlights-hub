/**
 * KOReader parsers:
 *  - `parseKOReaderLua`: book sidecar `<book>.sdr/metadata.<ext>.lua`
 *      * 2024+ format: `annotations` array (text, note, chapter, pageno, pos0/pos1, datetime, color, drawer)
 *      * legacy format: `highlight[page][i]` + `bookmarks[i]` (note lives in bookmark.text unless it is
 *        KOReader's auto-generated "Page N ... @ YYYY-MM-DD hh:mm:ss" text)
 *  - `parseKOReaderJson`: Exporter plugin JSON (single document or `{ documents: [...] }`).
 *
 * Hash anchor = chapter title (not page: KOReader page numbers change with font/layout)
 * plus an occurrence index for repeated identical text in one chapter, so the JSON
 * and Lua exports of the same highlight produce the same hash. JSON `time` (Unix
 * seconds) is converted to naive local time like every other source.
 */
import { highlightHash } from "../hash.js";
import { normalizeText } from "../normalize.js";
import type { Highlight, ParseResult, ParseWarning } from "../model.js";
import { BookCollector, cleanMultiline, compact } from "../util/collect.js";
import { fromUnixSeconds, normalizeIsoish } from "../util/dates.js";
import { isTable, luaArray, parseLuaData, type LuaTable, type LuaValue } from "../util/lua.js";

const str = (v: LuaValue | unknown): string | undefined => (typeof v === "string" && v.trim() ? v : typeof v === "number" ? String(v) : undefined);
const AUTO_TEXT = /@\s*\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\s*$/;

function joinAuthors(a: string | undefined): string {
  return (a ?? "")
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .join("; ");
}

function baseName(path: string | undefined): string | undefined {
  if (!path) return undefined;
  const file = path.split(/[\\/]/).pop() ?? "";
  return file.replace(/\.[^.]+$/, "") || undefined;
}

/**
 * Hash anchor = chapter, plus an occurrence index when the same text appears
 * more than once in the same chapter (first occurrence: plain chapter, so its
 * hash is unchanged; later ones: chapter + "#n"). Lua sidecars and the
 * exporter JSON list highlights in reading order, so both get the same index.
 */
type Occurrences = Map<string, number>;

function makeHighlight(book: { title: string; author: string }, f: Omit<Highlight, "hash">, seen: Occurrences): Highlight {
  const text = cleanMultiline(f.text);
  const note = f.note ? cleanMultiline(f.note) : undefined;
  const chapter = f.chapter ?? "";
  const key = `${normalizeText(chapter)}\u241F${normalizeText(text)}`;
  const n = seen.get(key) ?? 0;
  seen.set(key, n + 1);
  const anchor = n === 0 ? chapter : `${chapter}\u241F#${n}`;
  return compact<Highlight>({ ...f, text, note, hash: highlightHash(book, text, anchor) });
}

export function parseKOReaderLua(source: string, opts: { fileName?: string } = {}): ParseResult {
  const root = parseLuaData(source);
  if (!isTable(root)) throw new Error("KOReader metadata: expected `return { ... }`");
  const warnings: ParseWarning[] = [];
  const doc = isTable(root["doc_props"]) ? root["doc_props"] : {};
  const custom = isTable(root["custom_props"]) ? root["custom_props"] : {};
  const stats = isTable(root["stats"]) ? root["stats"] : {};
  const title = str(custom["title"]) ?? str(doc["title"]) ?? str(stats["title"]) ?? baseName(str(root["doc_path"])) ?? baseName(opts.fileName) ?? "Untitled";
  const author = joinAuthors(str(custom["authors"]) ?? str(doc["authors"]) ?? str(stats["authors"]));
  const book = { title, author };
  const out: Highlight[] = [];
  const seen: Occurrences = new Map();

  if (isTable(root["annotations"])) {
    for (const a of luaArray(root["annotations"])) {
      if (!isTable(a)) continue;
      const isHighlight = a["pos0"] !== undefined || a["drawer"] !== undefined;
      const text = str(a["text"]);
      if (!isHighlight) continue; // page bookmark
      if (!text) continue;
      out.push(
        makeHighlight(book, {
          text,
          note: str(a["note"]),
          chapter: str(a["chapter"]),
          page: str(a["pageno"]) ?? (typeof a["page"] === "number" ? String(a["page"]) : undefined),
          color: str(a["color"])?.toLowerCase(),
          date: normalizeIsoish(str(a["datetime"])),
        }, seen),
      );
    }
  } else if (isTable(root["highlight"])) {
    const bookmarks = luaArray(root["bookmarks"]).filter(isTable);
    const samePos = (x: LuaValue | undefined, y: LuaValue | undefined) => x !== undefined && JSON.stringify(x) === JSON.stringify(y);
    const hl = root["highlight"] as LuaTable;
    const pages = Object.keys(hl).sort((p, q) => Number(p) - Number(q));
    for (const page of pages) {
      const items = luaArray(hl[page]).filter(isTable);
      items.sort((x, y) => String(x["datetime"] ?? "").localeCompare(String(y["datetime"] ?? "")));
      for (const h of items) {
        const text = str(h["text"]);
        if (!text) continue;
        const bm = bookmarks.find((b) => samePos(b["pos0"], h["pos0"]) || (b["datetime"] !== undefined && b["datetime"] === h["datetime"]));
        const bmText = bm ? str(bm["text"]) : undefined;
        const note = bmText && !AUTO_TEXT.test(bmText) && bmText.trim() !== text.trim() ? bmText : undefined;
        out.push(
          makeHighlight(book, {
            text,
            note,
            chapter: str(h["chapter"]),
            page: /^\d+$/.test(page) ? page : undefined,
            color: str(h["color"])?.toLowerCase(),
            date: normalizeIsoish(str(h["datetime"])),
          }, seen),
        );
      }
    }
  }

  const c = new BookCollector("koreader");
  for (const h of out) c.add(title, author, h);
  return { books: c.result(), warnings };
}

interface KoJsonEntry {
  text?: unknown;
  note?: unknown;
  chapter?: unknown;
  page?: unknown;
  time?: unknown;
  color?: unknown;
  sort?: unknown;
}
interface KoJsonDoc {
  title?: unknown;
  author?: unknown;
  file?: unknown;
  entries?: KoJsonEntry[];
}

export function parseKOReaderJson(source: string): ParseResult {
  const data = JSON.parse(source) as KoJsonDoc & { documents?: KoJsonDoc[] };
  const docs: KoJsonDoc[] = Array.isArray(data.documents) ? data.documents : [data];
  const c = new BookCollector("koreader");
  const warnings: ParseWarning[] = [];
  for (const d of docs) {
    const title = str(d.title) ?? baseName(str(d.file)) ?? "Untitled";
    const author = joinAuthors(str(d.author));
    const book = { title, author };
    const seen: Occurrences = new Map();
    for (const e of Array.isArray(d.entries) ? d.entries : []) {
      if (e.sort === "bookmark") continue;
      const text = str(e.text);
      if (!text) continue;
      c.add(
        title,
        author,
        makeHighlight(book, {
          text,
          note: str(e.note),
          chapter: str(e.chapter),
          page: str(e.page),
          color: str(e.color)?.toLowerCase(),
          date: typeof e.time === "number" ? fromUnixSeconds(e.time) : undefined,
        }, seen),
      );
    }
  }
  return { books: c.result(), warnings };
}
