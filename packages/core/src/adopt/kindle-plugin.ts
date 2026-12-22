/**
 * Adopting notes written by hadynz/obsidian-kindle-plugin ("Kindle Highlights").
 *
 * Source read: hadynz/obsidian-kindle-plugin@2639ea1f (2.3.1); the templates and
 * the highlight ids are unchanged since 1.9.2.
 *   - Frontmatter, 1.x: a nested `kindle-sync:` mapping with bookId, title, author,
 *     asin, lastAnnotatedDate, bookImageUrl, highlightsCount.
 *     2.x (2026): flat `kindle-bookId`, `kindle-title`, `kindle-author`, `kindle-asin`,
 *     `kindle-lastAnnotatedDate`, `kindle-bookImageUrl`, `kindle-highlightsCount`.
 *   - Default highlight template, wrapped in `{% blockref "text", "id" %}`:
 *         {{ text }} — location: [{{ location }}]({{ appLink }})
 *
 *         {% if note %}{{note}}{% endif %}
 *
 *         ---
 *     The wrapper appends ` ^ref-<id>` to the FIRST line of the text (for a
 *     one-line text that is the location line), and the id is fletcher16 of the
 *     lower-cased text. appLink is empty for My Clippings imports: `[123]()`.
 *
 * Adoption keeps every byte of the note and only inserts marker lines:
 *   <!-- highlights-hub:start -->     before the first highlight
 *   <!-- hh-book:<key> -->
 *   <!-- hh:<hash> t:<text key> s:adopted -->   before each highlight
 *   <!-- highlights-hub:end -->       after the last highlight's `---`
 * Frontmatter, metadata, block references, user text between and after the
 * highlights all stay as they are. A note that already has a managed block is
 * left alone, so adopting twice changes nothing.
 *
 * Hashes use the book's frontmatter title/author, the highlight text and its
 * location, the same as the Kindle parsers. Adopted highlights are in their own
 * location system ("adopted"), so a later Kindle import also skips exact-text
 * duplicates whose hash differs (e.g. a slightly different book title).
 */
import { bookKey, textKey } from "../combine.js";
import { fletcher16, highlightHash } from "../hash.js";
import { blockMarkers, markerComment, type MarkerSyntax } from "../render/markdown.js";
import { readFrontmatter, type YamlMap, type YamlValue } from "../util/yaml.js";

export interface KindlePluginBook {
  title: string;
  author: string;
  asin?: string;
  bookId?: string;
  /** Count the Kindle plugin recorded at its last sync. */
  highlightsCount?: number;
  /** "kindle-sync" = plugin 1.x nested mapping; "kindle-properties" = plugin 2.x flat properties. */
  frontmatter: "kindle-sync" | "kindle-properties";
}

export interface AdoptedHighlight {
  text: string;
  location?: string;
  note?: string;
  /** The `^ref-<id>` block id the Kindle plugin wrote. */
  refId: string;
  hash: string;
  /** True when the text no longer matches the id, i.e. it was edited after syncing. */
  edited: boolean;
}

export type AdoptStatus = "adoptable" | "already-adopted" | "not-kindle-plugin" | "unsupported";

export interface AdoptResult {
  status: AdoptStatus;
  /** Why an "unsupported" note was skipped. */
  reason?: string;
  book?: KindlePluginBook;
  /** `hh-book` key written for an adoptable note. */
  bookKey?: string;
  highlights: AdoptedHighlight[];
  /** The adopted note; for every other status, the input unchanged. */
  content: string;
}

const str = (v: YamlValue | unknown): string | undefined => {
  if (v === null || v === undefined) return undefined;
  if (typeof v === "string") return v.trim() || undefined;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return undefined;
};

/** The Kindle plugin's book record in a note's frontmatter, if there is one. */
export function kindlePluginBook(data: Record<string, unknown> | YamlMap | null | undefined): KindlePluginBook | undefined {
  if (!data || typeof data !== "object") return undefined;
  const nested = (data as Record<string, unknown>)["kindle-sync"];
  let get: (k: string) => string | undefined;
  let kind: KindlePluginBook["frontmatter"];
  if (nested && typeof nested === "object" && !Array.isArray(nested)) {
    const o = nested as Record<string, unknown>;
    get = (k) => str(o[k]);
    kind = "kindle-sync";
  } else if ("kindle-bookId" in data || "kindle-title" in data) {
    const o = data as Record<string, unknown>;
    get = (k) => str(o[`kindle-${k}`]);
    kind = "kindle-properties";
  } else return undefined;
  const title = get("title");
  if (!title || (get("bookId") === undefined && kind === "kindle-sync" && get("highlightsCount") === undefined)) return undefined;
  const book: KindlePluginBook = { title, author: get("author") ?? "", frontmatter: kind };
  const asin = get("asin");
  const bookId = get("bookId");
  const count = Number(get("highlightsCount"));
  if (asin) book.asin = asin;
  if (bookId) book.bookId = bookId;
  if (Number.isFinite(count) && get("highlightsCount") !== undefined) book.highlightsCount = count;
  return book;
}

const START_ANY = /(<!--|%%) highlights-hub:start (-->|%%)/;
const REF_TAIL = /\s\^ref-([A-Za-z0-9_-]+)[ \t]*$/;
const LOC_TAIL = / — location: \[([^\]\n]*)\]\(([^)\n]*)\)[ \t]*$/;
const SEPARATOR = /^---[ \t]*$/;

interface LineInfo {
  text: string; // without the line break
  start: number;
  next: number; // offset after the line break
}

function splitLines(content: string, from: number): LineInfo[] {
  const out: LineInfo[] = [];
  let pos = from;
  while (pos < content.length) {
    const nl = content.indexOf("\n", pos);
    const end = nl < 0 ? content.length : nl;
    const text = content.slice(pos, end).replace(/\r$/, "");
    out.push({ text, start: pos, next: nl < 0 ? content.length : nl + 1 });
    pos = nl < 0 ? content.length : nl + 1;
  }
  return out;
}

interface Entry {
  first: number; // line index
  last: number; // line index of the `---`
  h: AdoptedHighlight;
}

/**
 * Parse and wrap one note. Never throws; anything that does not match the
 * Kindle plugin's default template exactly is reported as "unsupported" and left alone.
 */
export function adoptKindlePluginNote(content: string, opts: { frontmatter?: Record<string, unknown> | null; markerSyntax?: MarkerSyntax } = {}): AdoptResult {
  const unchanged = (status: AdoptStatus, extra: Partial<AdoptResult> = {}): AdoptResult => ({ status, highlights: [], content, ...extra });
  const fm = readFrontmatter(content);
  if (!fm) return unchanged("not-kindle-plugin");
  const book = kindlePluginBook(opts.frontmatter ?? fm.data);
  if (!book) return unchanged("not-kindle-plugin");
  if (START_ANY.test(content)) return unchanged("already-adopted", { book });

  const lines = splitLines(content, fm.end);
  const heading = lines.findIndex((l) => /^##\s+Highlights\s*$/.test(l.text));
  const from = heading >= 0 ? heading + 1 : 0;
  const entries: Entry[] = [];
  const bookRef = { title: book.title, author: book.author };
  const fail = (lineNo: number, why: string) =>
    unchanged("unsupported", { book, reason: `Line ${content.slice(0, lines[lineNo]!.start).split("\n").length}: ${why}. Only the Kindle plugin's default highlight template is supported.` });

  for (let i = from; i < lines.length; i++) {
    const ref = REF_TAIL.exec(lines[i]!.text);
    if (!ref) continue;
    const refId = ref[1]!;
    const firstLine = lines[i]!.text.slice(0, ref.index);
    // Location line: the first line of this entry ending in "— location: [..](..)".
    let j = i;
    let loc: RegExpExecArray | null = null;
    for (; j < lines.length; j++) {
      const t = j === i ? firstLine : lines[j]!.text;
      if (j > i && (REF_TAIL.test(t) || SEPARATOR.test(t))) break;
      loc = LOC_TAIL.exec(t);
      if (loc) break;
    }
    if (!loc || j >= lines.length) return fail(i, "highlight has no \"— location: [..](..)\" line");
    // Separator: the next `---` line, with no other highlight before it.
    let k = j + 1;
    for (; k < lines.length; k++) {
      if (SEPARATOR.test(lines[k]!.text)) break;
      if (REF_TAIL.test(lines[k]!.text)) return fail(k, "highlight starts before the previous one's \"---\" separator");
    }
    if (k >= lines.length) return fail(i, "highlight has no closing \"---\" line");
    const textLines = j === i ? [firstLine.slice(0, loc.index)] : [firstLine, ...lines.slice(i + 1, j).map((l) => l.text), lines[j]!.text.slice(0, loc.index)];
    const text = textLines.join("\n").trim();
    const note = lines
      .slice(j + 1, k)
      .map((l) => l.text)
      .join("\n")
      .trim();
    const location = loc[1]!.trim();
    if (!text) return fail(i, "highlight text is empty");
    const h: AdoptedHighlight = { text, refId, hash: highlightHash(bookRef, text, location || undefined), edited: fletcher16(text.toLowerCase()) !== refId };
    if (location) h.location = location;
    if (note) h.note = note;
    entries.push({ first: i, last: k, h });
    i = k;
  }
  if (!entries.length) return unchanged("unsupported", { book, reason: "No highlights in the Kindle plugin's default template were found." });

  // Only marker lines are inserted; every existing byte is kept, in order.
  const syntax = opts.markerSyntax ?? "html";
  const eol = content.includes("\r\n") ? "\r\n" : "\n";
  const key = bookKey(bookRef);
  const { start, end } = blockMarkers(syntax);
  const inserts: { at: number; text: string }[] = [];
  entries.forEach((e, n) => {
    const marker = markerComment(`hh:${e.h.hash} t:${textKey({ text: e.h.text, hash: e.h.hash })} s:adopted`, syntax);
    const head = n === 0 ? `${start}${eol}${markerComment(`hh-book:${key}`, syntax)}${eol}` : "";
    inserts.push({ at: lines[e.first]!.start, text: `${head}${marker}${eol}` });
  });
  const lastLine = lines[entries[entries.length - 1]!.last]!;
  const closesFile = lastLine.next === content.length && !content.endsWith("\n");
  inserts.push({ at: lastLine.next, text: `${closesFile ? eol : ""}${end}${eol}` });

  let out = "";
  let pos = 0;
  for (const ins of inserts) {
    out += content.slice(pos, ins.at) + ins.text;
    pos = ins.at;
  }
  out += content.slice(pos);
  return { status: "adoptable", book, bookKey: key, highlights: entries.map((e) => e.h), content: out };
}
