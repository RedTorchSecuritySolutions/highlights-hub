/**
 * Kindle app "notebook" HTML export parser (Kindle for iOS/Android/PC "Export notebook").
 *
 * Works on a flat scan of elements carrying the Kindle class names
 * (bookTitle, authors, sectionHeading, noteHeading, noteText) instead of a DOM,
 * because real exports are malformed: newer ones open `<div class='noteText'>`
 * and close it with `</h3>`. Each element's content runs to the start of the
 * next recognised element.
 *
 * Markup variants handled:
 *  - old: <div class="noteHeading">Highlight (<span class="highlight_yellow">yellow</span>) -  Location 590</div>
 *  - newer: <h3 class='noteHeading'>Highlight(<span ...>blue</span>) - Chapter &gt; Page 3 · Location 42</h3>
 *           <div class='noteText'>...</h3>
 *  - note headings with or without a type word ("Note - Location 9" / "Page 28 · Location 264")
 *  - localised type words (ES/DE/FR/IT/PT/JA/ZH) and page/location labels.
 */
import { highlightHash } from "../hash.js";
import type { Highlight, ParseResult, ParseWarning } from "../model.js";
import { BookCollector, compact } from "../util/collect.js";
import { htmlToText } from "../util/html.js";
import { BOOKMARK_WORDS, HIGHLIGHT_WORDS, LOCATION_RE } from "./kindle-clippings.js";

const KNOWN = new Set(["bookTitle", "authors", "citation", "sectionHeading", "noteHeading", "noteText", "notebookFor"]);
const OPEN_TAG = /<([a-z][a-z0-9]*)\b[^>]*?\bclass\s*=\s*(["'])([^"']*)\2[^>]*>/gi;
const PAGE_RE = /(?:page|p[áa]gina|seite|pagina|ページ|页|頁)\s*([0-9ivxlcdm]+)/i;

interface El {
  cls: string;
  raw: string;
}

function scan(html: string): El[] {
  const body = html.replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<script[\s\S]*?<\/script>/gi, "");
  const hits: { cls: string; start: number; end: number }[] = [];
  for (const m of body.matchAll(OPEN_TAG)) {
    const cls = m[3]!.split(/\s+/).find((c) => KNOWN.has(c));
    if (cls) hits.push({ cls, start: m.index!, end: m.index! + m[0].length });
  }
  return hits.map((h, i) => {
    const stop = hits[i + 1]?.start ?? body.search(/<\/body>|$/i);
    return { cls: h.cls, raw: body.slice(h.end, Math.max(h.end, stop)) };
  });
}

interface Heading {
  kind: "highlight" | "note" | "bookmark";
  color?: string;
  page?: string;
  location?: string;
  chapterPath?: string;
}

function parseHeading(raw: string): Heading {
  const color = /highlight_([a-z]+)/i.exec(raw)?.[1]?.toLowerCase();
  const text = htmlToText(raw);
  const dash = text.search(/\s[-–]\s/);
  const kindPart = dash >= 0 ? text.slice(0, dash) : "";
  const posPart = dash >= 0 ? text.slice(dash).replace(/^\s[-–]\s/, "") : text;

  let kind: Heading["kind"];
  if (color || HIGHLIGHT_WORDS.test(kindPart)) kind = "highlight";
  else if (BOOKMARK_WORDS.test(kindPart)) kind = "bookmark";
  else kind = "note";

  const parts = posPart.split(/\s*>\s*/);
  const last = parts.pop() ?? "";
  const h: Heading = { kind };
  if (color) h.color = color;
  const page = PAGE_RE.exec(last)?.[1];
  const loc = LOCATION_RE.exec(last)?.[1];
  if (page) h.page = page;
  if (loc) h.location = loc;
  if (parts.length) h.chapterPath = parts.join(" > ");
  return h;
}

export function parseKindleHtml(html: string): ParseResult {
  const els = scan(html);
  const titleEl = els.find((e) => e.cls === "bookTitle");
  if (!titleEl || !els.some((e) => e.cls === "noteHeading" || e.cls === "noteText")) {
    throw new Error("Not a Kindle notebook export: no bookTitle / noteHeading elements found.");
  }
  const title = htmlToText(titleEl.raw);
  const author = htmlToText(els.find((e) => e.cls === "authors")?.raw ?? "");
  const bookRef = { title, author };
  const warnings: ParseWarning[] = [];
  const out: Highlight[] = [];

  let chapter: string | undefined;
  let lastHighlight: Highlight | undefined;
  for (let i = 0; i < els.length; i++) {
    const el = els[i]!;
    if (el.cls === "sectionHeading") {
      chapter = htmlToText(el.raw) || undefined;
      continue;
    }
    if (el.cls !== "noteHeading") continue;
    const head = parseHeading(el.raw);
    const next = els[i + 1];
    const body = next?.cls === "noteText" ? htmlToText(next.raw) : "";
    if (next?.cls === "noteText") i++;
    if (head.kind === "bookmark") continue;
    const chap = chapter ?? head.chapterPath;
    const anchor = head.location ?? head.page;

    if (head.kind === "highlight") {
      if (!body) continue;
      const h = compact<Highlight>({
        text: body,
        location: head.location,
        page: head.page,
        color: head.color,
        chapter: chap,
        hash: highlightHash(bookRef, body, anchor),
      });
      out.push(h);
      lastHighlight = h;
      continue;
    }

    // Note: attach to the preceding highlight at the same position.
    if (!body) continue;
    const prev = lastHighlight;
    const samePos = prev && ((head.location && prev.location === head.location) || (!head.location && head.page && prev.page === head.page));
    if (prev && samePos) {
      prev.note = prev.note ? `${prev.note}\n\n${body}` : body;
    } else {
      out.push(compact<Highlight>({ text: "", note: body, location: head.location, page: head.page, chapter: chap, hash: highlightHash(bookRef, `\u0000note:${body}`, anchor) }));
      const w: ParseWarning = { kind: "unattached-note", message: "Note has no matching highlight; kept as a standalone note.", book: title };
      if (anchor) w.location = anchor;
      warnings.push(w);
    }
  }

  const c = new BookCollector("kindle-html");
  for (const h of out) c.add(title, author, h);
  return { books: c.result(), warnings };
}
