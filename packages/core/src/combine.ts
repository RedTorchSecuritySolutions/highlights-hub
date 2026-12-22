/**
 * Combining parse results from several files, and exact cross-source dedupe.
 *
 * Rule (v1, no fuzzy matching): within one book, two highlights are the same
 * highlight when
 *   - their hashes are equal, or
 *   - their normalised text is identical AND they are anchored in different
 *     location systems (e.g. a Kindle PDF page vs a My Clippings location).
 * The first-seen entry is kept. Identical text in the SAME location system at a
 * different position is a genuinely separate highlight and is kept.
 */
import { fnv1a64 } from "./hash.js";
import type { Book, BookHighlights, ClippingLimit, Highlight, LocationSystem, ParseResult, SourceKind } from "./model.js";
import { normalizeAuthor, normalizeText, shortTitle } from "./normalize.js";

export function locationSystem(h: Highlight, bookSource: SourceKind): LocationSystem {
  const src = h.origin ?? bookSource;
  switch (src) {
    case "kindle-pdf":
      return "page";
    case "koreader":
      return "chapter";
    case "kobo":
      return "kobo";
    case "readwise":
      return "readwise";
    default:
      return h.location ? "loc" : h.page ? "page" : "none";
  }
}

/** 16-hex key of the normalised highlight text (standalone notes: the note text). */
export function textKey(h: Highlight): string {
  return fnv1a64(h.text ? normalizeText(h.text) : `\u0000note:${normalizeText(h.note)}`);
}

/** 16-hex key of the normalised book identity (title + author, author order and "Last, First" insensitive). */
export function bookKey(book: Pick<Book, "title" | "author">): string {
  return fnv1a64(`${normalizeText(book.title)}\u241F${normalizeAuthor(book.author)}`);
}

/**
 * Keys a book can be matched on: its full key and, when the title has a subtitle,
 * the key of the short title (same author). Used to find an existing note for a
 * book whose title another source spells without the subtitle (Readwise, the
 * Kindle plugin's file names).
 */
export function bookAliasKeys(book: Pick<Book, "title" | "author">): string[] {
  const full = bookKey(book);
  const short = bookKey({ title: shortTitle(book.title), author: book.author });
  return short === full ? [full] : [full, short];
}

/** Tracks seen hashes and text keys (with their location systems) for one book. */
export class DedupeIndex {
  readonly hashes = new Set<string>();
  readonly texts = new Map<string, Set<string>>();

  addKnown(hash: string, tkey?: string, system?: string): void {
    this.hashes.add(hash);
    if (tkey && system) {
      let s = this.texts.get(tkey);
      if (!s) this.texts.set(tkey, (s = new Set()));
      s.add(system);
    }
  }

  /** True if `h` duplicates something already seen. */
  isDuplicate(h: Highlight, system: LocationSystem, tkey = textKey(h)): boolean {
    if (this.hashes.has(h.hash)) return true;
    const systems = this.texts.get(tkey);
    return !!systems && [...systems].some((s) => s !== system);
  }

  /** Add `h` unless it is a duplicate; returns whether it was added. */
  offer(h: Highlight, system: LocationSystem): boolean {
    const tkey = textKey(h);
    if (this.isDuplicate(h, system, tkey)) return false;
    this.addKnown(h.hash, tkey, system);
    return true;
  }
}

/** Exact dedupe of one book's highlight list (first-seen wins). */
export function dedupeHighlights(hs: Highlight[], bookSource: SourceKind, index = new DedupeIndex()): Highlight[] {
  return hs.filter((h) => index.offer(h, locationSystem(h, bookSource)));
}

export function mergeClippingLimits(a: ClippingLimit | undefined, b: ClippingLimit | undefined): ClippingLimit | undefined {
  if (!a) return b && { count: b.count, locations: [...b.locations] };
  if (!b) return { count: a.count, locations: [...a.locations] };
  const locations = [...a.locations, ...b.locations.filter((l) => !a.locations.includes(l))];
  // Unlocated placeholders cannot be matched across files: keep the larger count of them.
  const unlocated = Math.max(a.count - a.locations.length, b.count - b.locations.length, 0);
  return { count: locations.length + unlocated, locations };
}

/**
 * Merge the books of several parse results (e.g. one import of several files).
 * Books with the same normalised title + author become one; highlights are
 * deduped per the rule above; book and highlight order is first-seen.
 */
export function combineBooks(inputs: Array<ParseResult | BookHighlights[]>): BookHighlights[] {
  const out = new Map<string, { bh: BookHighlights; index: DedupeIndex }>();
  for (const input of inputs) {
    const books = Array.isArray(input) ? input : input.books;
    for (const src of books) {
      const key = bookKey(src.book);
      let entry = out.get(key);
      if (!entry) {
        entry = { bh: { book: { ...src.book, ...(src.book.tags ? { tags: [...src.book.tags] } : {}) }, highlights: [] }, index: new DedupeIndex() };
        out.set(key, entry);
      } else if (src.book.tags?.length) {
        const tags = (entry.bh.book.tags ??= []);
        for (const t of src.book.tags) if (!tags.includes(t)) tags.push(t);
      }
      for (const h of src.highlights) {
        const tagged: Highlight = h.origin || src.book.source === entry.bh.book.source ? h : { ...h, origin: src.book.source };
        if (entry.index.offer(tagged, locationSystem(tagged, entry.bh.book.source))) entry.bh.highlights.push(tagged);
      }
      const cl = mergeClippingLimits(entry.bh.clippingLimit, src.clippingLimit);
      if (cl) entry.bh.clippingLimit = cl;
    }
  }
  return [...out.values()].map((e) => e.bh);
}
