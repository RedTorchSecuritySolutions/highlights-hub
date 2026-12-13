import type { Book, BookHighlights, Highlight, SourceKind } from "../model.js";
import { normalizeAuthor, normalizeText } from "../normalize.js";

/** Groups highlights by normalised (title, author), preserving first-seen order. */
export class BookCollector {
  private readonly byKey = new Map<string, BookHighlights>();

  constructor(private readonly source: SourceKind) {}

  book(title: string, author: string): BookHighlights {
    const key = `${normalizeText(title)}\u241F${normalizeAuthor(author)}`;
    let entry = this.byKey.get(key);
    if (!entry) {
      const book: Book = { title, author, source: this.source };
      entry = { book, highlights: [] };
      this.byKey.set(key, entry);
    }
    return entry;
  }

  add(title: string, author: string, h: Highlight): void {
    this.book(title, author).highlights.push(h);
  }

  /** Record a clipping-limit placeholder (a highlight Kindle refused to export). */
  limit(title: string, author: string, location?: string): void {
    const b = this.book(title, author);
    const cl = (b.clippingLimit ??= { count: 0, locations: [] });
    cl.count++;
    if (location && !cl.locations.includes(location)) cl.locations.push(location);
  }

  result(): BookHighlights[] {
    return [...this.byKey.values()].filter((b) => b.highlights.length > 0 || b.clippingLimit);
  }
}

/** Drop undefined/empty optional fields so objects compare and serialise cleanly. */
export function compact<T extends object>(o: T): T {
  for (const k of Object.keys(o) as (keyof T)[]) {
    const v = o[k];
    if (v === undefined || v === null || (typeof v === "string" && v === "" && k !== "text")) delete o[k];
  }
  return o;
}

/** Strip BOMs, normalise newlines, trim each line's right side and the whole block. */
export function cleanMultiline(s: string): string {
  return s
    .replace(/\uFEFF/g, "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/\s+$/, ""))
    .join("\n")
    .trim();
}

/*
 * ES2021-safe array helpers. Obsidian mobile runs in the system WebView, and
 * iOS < 15.4 lacks Array.prototype.at / findLast / findLastIndex.
 */
export function last<T>(arr: readonly T[]): T | undefined {
  return arr.length ? arr[arr.length - 1] : undefined;
}

export function findLastIndex<T>(arr: readonly T[], pred: (x: T) => boolean): number {
  for (let i = arr.length - 1; i >= 0; i--) if (pred(arr[i]!)) return i;
  return -1;
}

export function findLast<T>(arr: readonly T[], pred: (x: T) => boolean): T | undefined {
  const i = findLastIndex(arr, pred);
  return i < 0 ? undefined : arr[i];
}
