/**
 * Markdown renderer and merge engine.
 *
 * A book note = YAML frontmatter + user-editable text + one managed block:
 *
 *   <!-- highlights-hub:start -->
 *   <!-- hh:<hash> -->
 *   > highlight ...
 *
 *   <!-- hh:<hash> -->
 *   ...
 *   <!-- highlights-hub:end -->
 *
 * Re-import (`mergeNote`) only inserts entries whose hash marker is not already
 * present anywhere in the note, directly before the end marker. Nothing else in
 * the file is modified: not the frontmatter, not user text, not existing entries.
 */
import type { Book, BookHighlights, Highlight } from "../model.js";

export const BLOCK_START = "<!-- highlights-hub:start -->";
export const BLOCK_END = "<!-- highlights-hub:end -->";
const MARKER_RE = /<!-- hh:([0-9a-f]{16}) -->/g;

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

export function toYamlFrontmatter(fields: Record<string, string | string[] | undefined>): string {
  const lines: string[] = [];
  for (const [k, v] of Object.entries(fields)) {
    const key = /^[A-Za-z0-9_-]+$/.test(k) ? k : JSON.stringify(k);
    if (Array.isArray(v)) {
      const items = v.filter((x) => x !== "");
      if (!items.length) continue;
      lines.push(`${key}:`, ...items.map((x) => `  - ${JSON.stringify(x)}`));
    } else if (v !== undefined && v !== "") {
      lines.push(`${key}: ${JSON.stringify(v)}`);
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
export const DEFAULT_FRONTMATTER: FrontmatterSpec = { title: "{{title}}", author: "{{author}}", source: "{{source}}", tags: ["books"] };

/** Keep user content from forging block or hash markers. */
const neutralise = (s: string | undefined) => (s === undefined ? undefined : s.replace(/<!--/g, "&lt;!--"));

function bookContext(book: Book): TemplateContext {
  return { title: neutralise(book.title), author: neutralise(book.author), source: book.source };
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

export function renderHighlight(h: Highlight, opts: RenderOptions = {}): string {
  const body = renderTemplate(opts.highlightTemplate ?? DEFAULT_HIGHLIGHT_TEMPLATE, highlightContext(h)).trim();
  return `<!-- hh:${h.hash} -->\n${body}`;
}

function renderEntries(hs: Highlight[], opts: RenderOptions): string {
  return hs.map((h) => `${renderHighlight(h, opts)}\n\n`).join("");
}

function uniqueByHash(hs: Highlight[]): Highlight[] {
  const seen = new Set<string>();
  return hs.filter((h) => (seen.has(h.hash) ? false : (seen.add(h.hash), true)));
}

export function renderNote(bh: BookHighlights, opts: RenderOptions = {}): string {
  const tpl = opts.noteTemplate ?? DEFAULT_NOTE_TEMPLATE;
  if (!/\{\{\s*highlights\s*\}\}/.test(tpl)) throw new Error("noteTemplate must contain {{highlights}}");
  const ctx = bookContext(bh.book);
  const fmSpec = opts.frontmatter === false ? undefined : (opts.frontmatter ?? DEFAULT_FRONTMATTER);
  const fm = fmSpec
    ? toYamlFrontmatter(Object.fromEntries(Object.entries(fmSpec).map(([k, v]) => [k, Array.isArray(v) ? v.map((x) => renderTemplate(x, ctx)) : renderTemplate(v, ctx)])))
    : "";
  const block = `${BLOCK_START}\n${renderEntries(uniqueByHash(bh.highlights), opts)}${BLOCK_END}`;
  // Substitute the block last so its content is never template-expanded.
  const [before, after] = renderTemplate(tpl.replace(/\{\{\s*highlights\s*\}\}/, "\u0000HH\u0000"), { ...ctx, frontmatter: fm }).split("\u0000HH\u0000");
  return `${before ?? ""}${block}${after ?? ""}`;
}

export function renderFileName(book: Book, pattern = "{{title}} - {{author}}"): string {
  const raw = renderTemplate(pattern, { title: book.title, author: book.author, source: book.source });
  const clean = raw
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/:/g, " - ")
    .replace(/"/g, "")
    .replace(/[\\/*?|#^[\]<>]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s.-]+|[\s.-]+$/g, "")
    .slice(0, 120)
    .trim();
  return `${clean || "Untitled"}.md`;
}

export function extractHashes(content: string): Set<string> {
  return new Set([...content.matchAll(MARKER_RE)].map((m) => m[1]!));
}

export interface MergeResult {
  content: string;
  added: number;
  skipped: number;
}

/** Create (existing === undefined) or update a book note. Append-only inside the managed block. */
export function mergeNote(existing: string | undefined, bh: BookHighlights, opts: RenderOptions = {}): MergeResult {
  const incoming = uniqueByHash(bh.highlights);
  if (existing === undefined) {
    return { content: renderNote(bh, opts), added: incoming.length, skipped: bh.highlights.length - incoming.length };
  }
  const present = extractHashes(existing);
  const fresh = incoming.filter((h) => !present.has(h.hash));
  if (!fresh.length) return { content: existing, added: 0, skipped: bh.highlights.length };

  const eol = existing.includes("\r\n") ? "\r\n" : "\n";
  const entries = renderEntries(fresh, opts).replace(/\r?\n/g, eol);
  const start = existing.indexOf(BLOCK_START);
  const end = start >= 0 ? existing.indexOf(BLOCK_END, start + BLOCK_START.length) : -1;

  let content: string;
  if (start >= 0 && end > start) {
    const prefix = existing.slice(0, end);
    const pad = prefix.endsWith(BLOCK_START + eol) || prefix.endsWith(eol + eol) ? "" : prefix.endsWith(eol) ? eol : eol + eol;
    content = prefix + pad + entries + existing.slice(end);
  } else {
    const sep = existing === "" || existing.endsWith(eol + eol) ? "" : existing.endsWith(eol) ? eol : eol + eol;
    content = existing + sep + BLOCK_START + eol + entries + BLOCK_END + eol;
  }
  return { content, added: fresh.length, skipped: bh.highlights.length - fresh.length };
}
