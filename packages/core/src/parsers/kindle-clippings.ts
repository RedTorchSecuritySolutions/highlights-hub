/**
 * Kindle "My Clippings.txt" parser.
 *
 * Entry layout (all firmware/locales seen so far):
 *   <title> (<author>)
 *   - <kind> <page/location info> | ... | <added-on date>
 *   <blank>
 *   <text, possibly multi-line>
 *   ==========
 *
 * Handles: BOMs, CRLF, extended/trimmed highlights (newest version wins),
 * exact duplicates, notes attached to the highlight ending at the note's
 * location, bookmarks (dropped), the clipping-limit placeholder (reported as a
 * warning), the pre-2013 "Highlight Loc. 1234-36" layout, and EN/ES/DE/FR/IT/PT/NL/JA/ZH
 * metadata keywords.
 */
import { highlightHash } from "../hash.js";
import type { Highlight, ParseResult, ParseWarning } from "../model.js";
import { normalizeText } from "../normalize.js";
import { BookCollector, cleanMultiline, compact, findLast, findLastIndex, last } from "../util/collect.js";
import { parseLooseDate } from "../util/dates.js";
import { expandRange, overlaps, parseRange, type Range } from "../util/range.js";

type Kind = "highlight" | "note" | "bookmark" | "unknown";

export const BOOKMARK_WORDS = /(bookmark|marcador|lesezeichen|signet|segnalibro|ブックマーク|书签|書籤|bladwijzer|закладка)/i;
export const HIGHLIGHT_WORDS = /(highlight|clip\b|subrayado|markierung|surlignement|evidenziazione|destaque|ハイライト|标注|標註|markering|выделение)/i;
export const NOTE_WORDS = /(\bnote\b|\bnota\b|notiz|メモ|笔记|筆記|notitie|заметка)/i;
export const LOCATION_RE =
  /(?:location|loc\.|posici[oó]n|ubicaci[oó]n|position|emplacement|posizione|posi[cç][aã]o|positie|位置\s*no\.|位置|место)\s*#?\s*(\d+(?:\s*[-–]\s*\d+)?)/i;
const PAGE_AFTER_RE = /(?:\bpages?|\bp[áa]gina|\bseite|\bpag\.|\bстраница)\s+([0-9ivxlcdm]+(?:\s*[-–]\s*[0-9ivxlcdm]+)?)(?![\w])/i;
const PAGE_BEFORE_RE = /([0-9ivxlcdm]+(?:-[0-9ivxlcdm]+)?)\s*(?:ページ|页|頁)/i;
const CLIPPING_LIMIT_RE = /^<[^<>]*(clipping|limit|l[íi]mite|grenze|上限|限制|剪贴)[^<>]*>$/i;
const SEPARATOR_RE = /^={5,}\s*$/;

interface Entry {
  title: string;
  author: string;
  kind: Kind;
  text: string;
  page?: string;
  location?: string;
  date?: string;
  loc?: Range;
  pg?: Range;
  order: number;
  /** normalizeText(text), cached: dedupe compares every pair within a book. */
  nt?: string;
}

export function splitTitleAuthor(line: string): { title: string; author: string } {
  const clean = line.replace(/\uFEFF/g, "").trim();
  const m = /^(.*)\(([^()]*)\)\s*$/.exec(clean);
  if (m && m[1]!.trim() && !/\d/.test(m[2]!)) return { title: m[1]!.trim(), author: m[2]!.trim() };
  return { title: clean, author: "" };
}

function classify(meta: string): Kind {
  if (BOOKMARK_WORDS.test(meta)) return "bookmark";
  if (HIGHLIGHT_WORDS.test(meta)) return "highlight";
  if (NOTE_WORDS.test(meta)) return "note";
  return "unknown";
}

function parseMeta(meta: string): Pick<Entry, "kind" | "page" | "location" | "date"> {
  const body = meta.replace(/^\s*-\s*/, "");
  const segments = body.split("|").map((s) => s.trim());
  const dateIdx = findLastIndex(segments, (s) => /\d{4}/.test(s));
  const dateSeg = dateIdx >= 0 ? segments[dateIdx] : undefined;
  const posText = segments.filter((_, i) => i !== dateIdx).join(" | ");

  const loc = LOCATION_RE.exec(posText);
  const page = PAGE_AFTER_RE.exec(posText) ?? PAGE_BEFORE_RE.exec(posText);
  const out: Pick<Entry, "kind" | "page" | "location" | "date"> = { kind: classify(body) };
  if (loc) out.location = expandRange(loc[1]!.replace(/\s+/g, ""));
  if (page) out.page = page[1]!.replace(/\s+/g, "");
  const date = parseLooseDate(dateSeg);
  if (date) out.date = date;
  return out;
}

function samePosition(a: Entry, b: Entry): boolean {
  if (a.loc && b.loc) return overlaps(a.loc, b.loc);
  if (!a.loc && !b.loc && a.pg && b.pg) return overlaps(a.pg, b.pg);
  return !a.loc && !b.loc && !a.pg && !b.pg;
}

function nearPosition(a: Entry, b: Entry): boolean {
  if (a.loc && b.loc) return Math.abs(a.loc.start - b.loc.start) <= 5;
  if (a.pg && b.pg) return Math.abs(a.pg.start - b.pg.start) <= 1;
  return samePosition(a, b);
}

export function parseKindleClippings(input: string): ParseResult {
  const warnings: ParseWarning[] = [];
  const collector = new BookCollector("kindle-clippings");
  const lines = input.replace(/\uFEFF/g, "").replace(/\r\n?/g, "\n").split("\n");

  // 1. Split into raw blocks.
  const blocks: string[][] = [];
  let cur: string[] = [];
  for (const line of lines) {
    if (SEPARATOR_RE.test(line)) {
      blocks.push(cur);
      cur = [];
    } else cur.push(line);
  }
  if (cur.some((l) => l.trim())) blocks.push(cur);

  // 2. Parse entries.
  const entries: Entry[] = [];
  blocks.forEach((block, order) => {
    while (block.length && !block[0]!.trim()) block.shift();
    if (!block.length) return;
    const [titleLine, metaLine, ...rest] = block;
    const looksLikeMeta = metaLine !== undefined && (/^\s*-\s/.test(metaLine) || metaLine.includes("|"));
    if (!looksLikeMeta) {
      warnings.push({ kind: "malformed-entry", message: `Unrecognised entry starting "${titleLine!.trim().slice(0, 60)}"` });
      return;
    }
    const { title, author } = splitTitleAuthor(titleLine!);
    const meta = parseMeta(metaLine!);
    const text = cleanMultiline(rest.join("\n"));
    const e: Entry = { title, author, text, order, ...meta };
    const loc = parseRange(e.location);
    const pg = parseRange(e.page);
    if (loc) e.loc = loc;
    if (pg) e.pg = pg;

    if (e.kind === "bookmark") return;
    if (e.kind === "unknown") {
      if (!text) {
        warnings.push({ kind: "unknown-entry", message: `Skipped entry with unknown type: "${metaLine!.trim()}"`, book: title });
        return;
      }
      e.kind = "highlight";
    }
    if (e.kind === "highlight" && CLIPPING_LIMIT_RE.test(text.trim())) {
      const w: ParseWarning = {
        kind: "clipping-limit",
        message: "Publisher clipping limit reached: Kindle did not export this highlight's text.",
        book: title,
      };
      if (e.location ?? e.page) w.location = (e.location ?? e.page)!;
      warnings.push(w);
      collector.limit(title, author, w.location);
      return;
    }
    if (!text) return;
    entries.push(e);
  });

  // 3. Dedupe highlights per book: extended/trimmed versions (newest wins) and exact duplicates.
  const byBook = new Map<string, { title: string; author: string; highlights: Entry[]; notes: Entry[] }>();
  for (const e of entries) {
    const key = `${normalizeText(e.title)}\u241F${normalizeText(e.author)}`;
    let b = byBook.get(key);
    if (!b) byBook.set(key, (b = { title: e.title, author: e.author, highlights: [], notes: [] }));
    if (e.kind === "note") {
      b.notes.push(e);
      continue;
    }
    const nt = (e.nt = normalizeText(e.text));
    const idx = b.highlights.findIndex((k) => {
      const nk = k.nt!;
      if (nk === nt) return nearPosition(k, e);
      return samePosition(k, e) && (nk.includes(nt) || nt.includes(nk));
    });
    if (idx < 0) b.highlights.push(e);
    else if (b.highlights[idx]!.nt !== nt) b.highlights[idx] = { ...e, order: b.highlights[idx]!.order };
  }

  // 4. Attach notes, build output.
  for (const b of byBook.values()) {
    const notesFor = new Map<Entry, string[]>();
    const standalone: Entry[] = [];
    for (const n of b.notes) {
      let target: Entry | undefined;
      if (n.loc) {
        const point = n.loc.start;
        const hits = b.highlights.filter((h) => h.loc && point >= h.loc.start - 1 && point <= h.loc.end + 1);
        target = findLast(hits, (h) => h.loc!.end === point) ?? last(hits);
      } else if (n.pg) {
        const point = n.pg.start;
        target = findLast(b.highlights, (h) => !h.loc && !!h.pg && point >= h.pg.start && point <= h.pg.end);
      }
      if (target) notesFor.set(target, [...(notesFor.get(target) ?? []), n.text]);
      else {
        standalone.push(n);
        const w: ParseWarning = { kind: "unattached-note", message: "Note has no matching highlight; kept as a standalone note.", book: b.title };
        if (n.location ?? n.page) w.location = (n.location ?? n.page)!;
        warnings.push(w);
      }
    }
    const book = { title: b.title, author: b.author };
    const out: Highlight[] = [];
    for (const e of [...b.highlights, ...standalone].sort((x, y) => x.order - y.order)) {
      const anchor = e.location ?? e.page;
      if (e.kind === "note") {
        out.push(
          compact<Highlight>({
            text: "",
            note: e.text,
            location: e.location,
            page: e.page,
            date: e.date,
            hash: highlightHash(book, `\u0000note:${e.text}`, anchor),
          }),
        );
      } else {
        const notes = notesFor.get(e);
        out.push(
          compact<Highlight>({
            text: e.text,
            note: notes?.join("\n\n"),
            location: e.location,
            page: e.page,
            date: e.date,
            hash: highlightHash(book, e.text, anchor),
          }),
        );
      }
    }
    for (const h of out) collector.add(b.title, b.author, h);
  }
  return { books: collector.result(), warnings };
}
