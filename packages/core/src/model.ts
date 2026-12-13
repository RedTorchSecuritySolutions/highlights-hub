/** Where a set of highlights came from. */
export type SourceKind = "kindle-clippings" | "kindle-html" | "kindle-pdf" | "kobo" | "koreader";

export interface Book {
  title: string;
  /** Display author string; "" when the export has none (e.g. sideloaded documents). */
  author: string;
  source: SourceKind;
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
  /** Stable id: fnv1a64(normalised book + text + location anchor). See hash.ts. */
  hash: string;
}

export interface BookHighlights {
  book: Book;
  highlights: Highlight[];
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
