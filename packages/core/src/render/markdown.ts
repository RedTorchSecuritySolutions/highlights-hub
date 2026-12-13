/**
 * Markdown renderer and merge engine.
 *
 * A book note = YAML frontmatter + user-editable text + one managed block:
 *
 *   <!-- highlights-hub:start -->
 *   <!-- hh-book:<book key> -->
 *   <!-- hh-limit:<count>:<locations> -->          (only with clipping-limit placeholders)
 *   > [!warning] N highlights hidden by the publisher clipping limit (locations ...)
 *
 *   <!-- hh:<hash> t:<text key> s:<location system> -->
 *   > highlight ...
 *
 *   <!-- hh:<hash> t:<text key> s:<location system> -->
 *   ...
 *   <!-- highlights-hub:end -->
 *
 * Re-import (`mergeNote`) only inserts entries that are not already present
 * anywhere in the note (same hash, or same normalised text from a different
 * location system), directly before the end marker. The block is never re-sorted.
 * Nothing else in the file is modified: not the frontmatter, not user text, not
 * existing entries. The only managed text that can change is the clipping-limit
 * callout (its count and locations are updated when a new export reports more).
 */
import { bookKey, DedupeIndex, locationSystem, mergeClippingLimits, textKey } from "../combine.js";
import type { Book, BookHighlights, ClippingLimit, Highlight, LocationSystem } from "../model.js";
import { displayAuthor } from "../normalize.js";

export const BLOCK_START = "<!-- highlights-hub:start -->";
export const BLOCK_END = "<!-- highlights-hub:end -->";
const MARKER_RE = /<!-- hh:([0-9a-f]{16})(?: t:([0-9a-f]{16}) s:([a-z]+))? -->/g;
const BOOK_MARKER_RE = /<!-- hh-book:([0-9a-f]{16}) -->/;
const LIMIT_REGION_RE = /<!-- hh-limit:(\d+):([^\s>]*) -->\r?\n(?:>[^\n]*(?:\r?\n|$))*/;

export type TemplateValue = string | number | boolean | undefined | null;
export type TemplateContext = Record<string, TemplateValue>;

/**
 * Tiny Mustache-like engine: {{var}}, {{#var}}...{{/var}} (rendered if truthy),
 * {{^var}}...{{/var}} (rendered if falsy). Values are inserted verbatim and are
 * never re-expanded.
 */
export function renderTemplate(tpl: string, ctx: TemplateContext): string {
  const truthy = (k: string) => {
    const v = ctx[k];
    return v !== undefined && v !== null && v !== false && v !== "" && v !== 0;
  };
  let prev: string;
  let out = tpl;
  do {
    prev = out;
    out = out.replace(/\{\{([#^])\s*([\w.]+)\s*\}\}([\s\S]*?)\{\{\/\s*\2\s*\}\}/g, (_m, kind: string, key: string, inner: string) =>
      (kind === "#") === truthy(key) ? inner : "",
    );
  } while (out !== prev);
  return out.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_m, key: string) => {
    const v = ctx[key];
    return v === undefined || v === null || v === false ? "" : String(v);
  });
}

export type FrontmatterSpec = Record<string, string | string[]>;

/** JSON string literal that is also a safe YAML double-quoted scalar (YAML 1.1 treats NEL/LS/PS as line breaks). */
const yamlString = (v: string) => JSON.stringify(v).replace(/[\u0085\u2028\u2029\u007f-\u009f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

export function toYamlFrontmatter(fields: Record<string, string | string[] | undefined>): string {
  const lines: string[] = [];
  for (const [k, v] of Object.entries(fields)) {
    const key = /^[A-Za-z0-9_-]+$/.test(k) ? k : JSON.stringify(k);
    if (Array.isArray(v)) {
      const items = v.filter((x) => x !== "");
      if (!items.length) continue;
      lines.push(`${key}:`, ...items.map((x) => `  - ${yamlString(x)}`));
    } else if (v !== undefined && v !== "") {
      lines.push(`${key}: ${yamlString(v)}`);
    }
  }
  return lines.length ? `---\n${lines.join("\n")}\n---\n` : "";
}

export interface RenderOptions {
  /** Whole-note template. Must contain {{highlights}} (the managed block). Book vars: title, author, source, frontmatter. */
  noteTemplate?: string;
  /** Per-highlight template. Vars: text, quote, note, location, page, color, date, day, chapter, hash, meta. */
  highlightTemplate?: string;
  /** Frontmatter fields (values are templates over the book vars), or false for none. */
  frontmatter?: FrontmatterSpec | false;
}

export const DEFAULT_NOTE_TEMPLATE = "{{#frontmatter}}{{frontmatter}}\n{{/frontmatter}}# {{title}}\n\n{{#author}}by {{author}}\n\n{{/author}}{{highlights}}\n";
export const DEFAULT_HIGHLIGHT_TEMPLATE = "{{quote}}{{#note}}\n\n**Note:** {{note}}{{/note}}{{#meta}}\n\n*{{meta}}*{{/meta}}";
export const DEFAULT_FRONTMATTER: FrontmatterSpec = { title: "{{title}}", author: "{{author}}", author_raw: "{{author_raw}}", source: "{{source}}", tags: ["books"] };

/** Keep user content from forging block or hash markers. */
const neutralise = (s: string | undefined) => (s === undefined ? undefined : s.replace(/<!--/g, "&lt;!--"));

/** Book template vars: title, author (display form, "First Last"), author_raw (as exported), source. */
function bookContext(book: Book): TemplateContext {
  return { title: neutralise(book.title), author: neutralise(displayAuthor(book.author)), author_raw: neutralise(book.author), source: book.source };
}

function highlightContext(h: Highlight): TemplateContext {
  const text = neutralise(h.text) ?? "";
  const day = h.date?.slice(0, 10);
  const meta = [h.chapter, h.page && `p. ${h.page}`, h.location && `loc. ${h.location}`, day].filter(Boolean).join(" · ");
  return {
    text,
    quote: text ? text.split("\n").map((l) => (l ? `> ${l}` : ">")).join("\n") : "",
    note: neutralise(h.note),
    location: h.location,
    page: h.page,
    color: h.color,
    date: h.date,
    day,
    chapter: neutralise(h.chapter),
    hash: h.hash,
    meta: neutralise(meta),
  };
}

export function hashMarker(h: Highlight, system: LocationSystem): string {
  return `<!-- hh:${h.hash} t:${textKey(h)} s:${system} -->`;
}

export function renderHighlight(h: Highlight, opts: RenderOptions = {}, system: LocationSystem = locationSystem(h, h.origin ?? "kindle-clippings")): string {
  const body = renderTemplate(opts.highlightTemplate ?? DEFAULT_HIGHLIGHT_TEMPLATE, highlightContext(h)).trim();
  return `${hashMarker(h, system)}\n${body}`;
}

function renderEntries(hs: Highlight[], source: Book["source"], opts: RenderOptions): string {
  return hs.map((h) => `${renderHighlight(h, opts, locationSystem(h, source))}\n\n`).join("");
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** The clipping-limit callout region (marker line + callout line, no trailing blank line). */
export function renderClippingLimit(cl: ClippingLimit, eol = "\n"): string {
  const locs = cl.locations.map((l) => neutralise(l)!.replace(/[\r\n]/g, " "));
  const where = locs.length ? ` (${plural(locs.length, "location", "locations")} ${locs.join(", ")})` : "";
  const marker = `<!-- hh-limit:${cl.count}:${cl.locations.map(encodeURIComponent).join(",")} -->`;
  const callout = `> [!warning] ${cl.count} ${plural(cl.count, "highlight", "highlights")} hidden by the publisher clipping limit${where}`;
  return `${marker}${eol}${callout}${eol}`;
}

function parseClippingLimit(content: string): { cl: ClippingLimit; index: number; length: number } | undefined {
  const m = LIMIT_REGION_RE.exec(content);
  if (!m) return undefined;
  const locations = m[2] ? m[2].split(",").filter(Boolean).map((l) => { try { return decodeURIComponent(l); } catch { return l; } }) : [];
  return { cl: { count: Number(m[1]), locations }, index: m.index, length: m[0].length };
}

const sameLimit = (a: ClippingLimit | undefined, b: ClippingLimit | undefined) =>
  !!a && !!b && a.count === b.count && a.locations.length === b.locations.length && a.locations.every((l, i) => l === b.locations[i]);

/** Book identity key recorded in a note (`<!-- hh-book:… -->`), if any. Hosts use it to detect file-name collisions. */
export function noteBookKey(content: string): string | undefined {
  return BOOK_MARKER_RE.exec(content)?.[1];
}

function blockHeader(bh: BookHighlights, eol = "\n"): string {
  const limit = bh.clippingLimit && bh.clippingLimit.count > 0 ? renderClippingLimit(bh.clippingLimit, eol) + eol : "";
  return `<!-- hh-book:${bookKey(bh.book)} -->${eol}${limit}`;
}

export function renderNote(bh: BookHighlights, opts: RenderOptions = {}): string {
  const tpl = opts.noteTemplate ?? DEFAULT_NOTE_TEMPLATE;
  if (!/\{\{\s*highlights\s*\}\}/.test(tpl)) throw new Error("noteTemplate must contain {{highlights}}");
  const ctx = bookContext(bh.book);
  const fmSpec = opts.frontmatter === false ? undefined : (opts.frontmatter ?? DEFAULT_FRONTMATTER);
  const fm = fmSpec
    ? toYamlFrontmatter(Object.fromEntries(Object.entries(fmSpec).map(([k, v]) => [k, Array.isArray(v) ? v.map((x) => renderTemplate(x, ctx)) : renderTemplate(v, ctx)])))
    : "";
  const hs = dedupeForNote(bh, new DedupeIndex());
  const block = `${BLOCK_START}\n${blockHeader(bh)}${renderEntries(hs, bh.book.source, opts)}${BLOCK_END}`;
  // Substitute the block last so its content is never template-expanded.
  const [before, after] = renderTemplate(tpl.replace(/\{\{\s*highlights\s*\}\}/, "\u0000HH\u0000"), { ...ctx, frontmatter: fm }).split("\u0000HH\u0000");
  return `${before ?? ""}${block}${after ?? ""}`;
}

function dedupeForNote(bh: BookHighlights, index: DedupeIndex): Highlight[] {
  return bh.highlights.filter((h) => index.offer(h, locationSystem(h, bh.book.source)));
}

/** File name for a book note. Pattern vars: title, author (display form), author_raw, source. */
export function renderFileName(book: Book, pattern = "{{title}} - {{author}}"): string {
  const raw = renderTemplate(pattern, { title: book.title, author: displayAuthor(book.author), author_raw: book.author, source: book.source });
  const clean = raw
    .normalize("NFC")
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
    // Bidi embedding/override/isolate controls can disguise a file name (e.g. "invoice\u202Etxt.exe").
    .replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, "")
    .replace(/:/g, " - ")
    .replace(/"/g, "")
    .replace(/[\\/*?|#^[\]<>]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s.-]+|[\s.-]+$/g, "")
    .trim();
  // Truncate by code point (never split a surrogate pair), then re-trim.
  let name = Array.from(clean).slice(0, 120).join("").replace(/[\s.-]+$/g, "") || "Untitled";
  // Reserved device names break sync to Windows.
  if (/^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(name)) name += "_";
  return `${name}.md`;
}

export function extractHashes(content: string): Set<string> {
  return new Set([...content.matchAll(MARKER_RE)].map((m) => m[1]!));
}

export interface MergeResult {
  content: string;
  added: number;
  skipped: number;
  /** True when the clipping-limit callout was added or its count/locations changed. */
  limitUpdated?: boolean;
}

/** Create (existing === undefined) or update a book note. Append-only inside the managed block; never re-sorts. */
export function mergeNote(existing: string | undefined, bh: BookHighlights, opts: RenderOptions = {}): MergeResult {
  if (existing === undefined) {
    const n = dedupeForNote(bh, new DedupeIndex()).length;
    return { content: renderNote(bh, opts), added: n, skipped: bh.highlights.length - n, limitUpdated: !!bh.clippingLimit?.count };
  }
  const index = new DedupeIndex();
  for (const m of existing.matchAll(MARKER_RE)) index.addKnown(m[1]!, m[2], m[3]);
  const fresh = dedupeForNote(bh, index);

  const oldLimit = parseClippingLimit(existing);
  const newLimit = bh.clippingLimit?.count ? mergeClippingLimits(oldLimit?.cl, bh.clippingLimit) : undefined;
  const limitChanged = !!newLimit && !sameLimit(oldLimit?.cl, newLimit);
  if (!fresh.length && !limitChanged) return { content: existing, added: 0, skipped: bh.highlights.length };

  const eol = existing.includes("\r\n") ? "\r\n" : "\n";
  const entries = renderEntries(fresh, bh.book.source, opts).replace(/\r?\n/g, eol);
  let content = existing;
  const start = content.indexOf(BLOCK_START);
  const end = start >= 0 ? content.indexOf(BLOCK_END, start + BLOCK_START.length) : -1;

  if (start >= 0 && end > start) {
    if (fresh.length) {
      const prefix = content.slice(0, end);
      const pad = prefix.endsWith(BLOCK_START + eol) || prefix.endsWith(eol + eol) ? "" : prefix.endsWith(eol) ? eol : eol + eol;
      content = prefix + pad + entries + content.slice(end);
    }
    if (limitChanged) {
      const region = renderClippingLimit(newLimit!, eol);
      if (oldLimit) {
        content = content.slice(0, oldLimit.index) + region + content.slice(oldLimit.index + oldLimit.length);
      } else {
        // Insert right after the book marker (or the start marker for notes without one).
        const bm = BOOK_MARKER_RE.exec(content.slice(start));
        const anchorEnd = bm ? start + bm.index + bm[0].length : start + BLOCK_START.length;
        const lineEnd = content.startsWith(eol, anchorEnd) ? anchorEnd + eol.length : anchorEnd;
        content = content.slice(0, lineEnd) + region + eol + content.slice(lineEnd);
      }
    }
  } else {
    const sep = existing === "" || existing.endsWith(eol + eol) ? "" : existing.endsWith(eol) ? eol : eol + eol;
    const header = blockHeader({ ...bh, ...(newLimit ? { clippingLimit: newLimit } : {}) }, eol);
    content = existing + sep + BLOCK_START + eol + header + entries + BLOCK_END + eol;
  }
  return { content, added: fresh.length, skipped: bh.highlights.length - fresh.length, limitUpdated: limitChanged };
}
