/** Where a set of highlights came from. */
export type SourceKind = "kindle-clippings" | "kindle-html" | "kindle-pdf" | "kobo" | "koreader" | "readwise";

export interface Book {
  title: string;
  /** Author exactly as exported ("Austen, Jane"); "" when there is none. Display form: `displayAuthor()`. */
  author: string;
  source: SourceKind;
  /** Book-level tags (Readwise "Document tags"), in Obsidian tag form without "#". Added to the frontmatter `tags` list. */
  tags?: string[];
}

export interface Highlight {
  /** Highlighted passage. "" for a standalone note that is not attached to any highlight. */
  text: string;
  note?: string;
  /** Human-readable location (Kindle location number/range, chapter progress, ...). */
  location?: string;
  /** Page label as printed by the export ("12", "25-26", "xii"). */
  page?: string;
  /** Lower-case colour name when the export carries one ("yellow", "blue", ...). */
  color?: string;
  /** ISO-8601 date-time, local time without zone unless the source records one. */
  date?: string;
  /** Chapter / section title when the export carries one (extension to the base model). */
  chapter?: string;
  /** Highlight tags (Readwise "Tags"), in Obsidian tag form without "#". */
  tags?: string[];
  /** Stable id: fnv1a64(normalised book + text + location anchor). See hash.ts. */
  hash: string;
  /**
   * Source of this highlight when it differs from (or was merged into) the book's source.
   * Set by `combineBooks`; parsers leave it unset.
   */
  origin?: SourceKind;
}

/**
 * Location system a highlight is anchored in. Exact-text cross-source dedupe
 * (`combineBooks`, `mergeNote`) only applies between different systems.
 */
export type LocationSystem = "loc" | "page" | "chapter" | "kobo" | "readwise" | "adopted" | "none";

/** Highlights Kindle refused to export because the publisher clipping limit was reached. */
export interface ClippingLimit {
  /** Number of placeholder entries seen. */
  count: number;
  /** Their locations (or pages), unique, in first-seen order. */
  locations: string[];
}

export interface BookHighlights {
  book: Book;
  highlights: Highlight[];
  /** Present when the export contained clipping-limit placeholders for this book. */
  clippingLimit?: ClippingLimit;
}

export interface ParseWarning {
  kind: "clipping-limit" | "malformed-entry" | "unattached-note" | "unknown-entry" | "skipped";
  message: string;
  book?: string;
  location?: string;
}

export interface ParseResult {
  books: BookHighlights[];
  warnings: ParseWarning[];
}
