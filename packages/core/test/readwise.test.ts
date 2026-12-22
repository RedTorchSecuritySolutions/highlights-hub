import { describe, expect, it } from "vitest";
import {
  cleanTags,
  combineBooks,
  detectFormat,
  extractHashes,
  highlightHash,
  mergeNote,
  parseCsv,
  parseKindleClippings,
  parseReadwiseCsv,
  readwiseDate,
  renderNote,
} from "../src/index.js";
import { fixtureText } from "./helpers.js";

const enc = new TextEncoder();
const HEADER = "Highlight,Book Title,Book Author,Amazon Book ID,Note,Color,Tags,Location Type,Location,Highlighted at,Document tags";

describe("CSV reader", () => {
  it("handles quotes, doubled quotes, embedded commas and line breaks, CRLF, BOM and a missing final newline", () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, y","say ""hi""\r\nthere"\n,last')).toEqual([
      ["a", "b"],
      ["x, y", 'say "hi"\r\nthere'],
      ["", "last"],
    ]);
    expect(parseCsv("a\rb\r")).toEqual([["a"], ["b"]]);
    expect(parseCsv("")).toEqual([]);
  });

  it("is linear on a large input", () => {
    const row = '"a long highlight, with a comma and ""quotes""",Book,Author,,,yellow,,location,1,2020-01-01 00:00:00+00:00,\r\n';
    const t0 = performance.now();
    const rows = parseCsv(HEADER + "\r\n" + row.repeat(30_000));
    expect(rows.length).toBe(30_001);
    expect(performance.now() - t0).toBeLessThan(3000);
  });
});

describe("Readwise CSV export", () => {
  const r = parseReadwiseCsv(fixtureText("readwise/synthetic-readwise-export.csv"));
  const book = (t: string) => r.books.find((b) => b.book.title === t)!;

  it("groups rows into books with source readwise", () => {
    expect(r.books.map((b) => b.book.title)).toEqual([
      "Moby Dick",
      "Frankenstein",
      "Why Plain Text Lasts",
      "Read Later Article",
      "Tweets From Example Person",
      "Notes on Remembering (Podcast)",
      "Les Misérables",
    ]);
    expect(r.books.every((b) => b.book.source === "readwise")).toBe(true);
    expect(r.books.reduce((n, b) => n + b.highlights.length, 0)).toBe(12);
  });

  it("maps Location Type: location -> Kindle location, page -> page, order/offset/time -> ordering only", () => {
    const moby = book("Moby Dick").highlights;
    expect(moby.map((h) => h.location)).toEqual(["45", "1530", "7712"]); // sorted by position, not CSV order
    expect(moby.every((h) => h.page === undefined)).toBe(true);
    const frank = book("Frankenstein").highlights;
    expect(frank.map((h) => h.page)).toEqual(["5", "212", "301"]);
    expect(frank.every((h) => h.location === undefined)).toBe(true);
    for (const t of ["Why Plain Text Lasts", "Tweets From Example Person", "Notes on Remembering (Podcast)", "Read Later Article"]) {
      expect(book(t).highlights.every((h) => h.location === undefined && h.page === undefined)).toBe(true);
    }
  });

  it("uses the Kindle location as hash anchor, so same-title Kindle exports share hashes", () => {
    const h = book("Moby Dick").highlights[0]!;
    expect(h.hash).toBe(highlightHash({ title: "Moby Dick", author: "Herman Melville" }, "Call me Ishmael.", "45"));
    const clip = parseKindleClippings(
      "Moby Dick (Melville, Herman)\n- Your Highlight on Location 45-46 | Added on Tuesday, March 14, 2023 7:02:11 PM\n\nCall me Ishmael.\n==========\n",
    );
    expect(clip.books[0]!.highlights[0]!.hash).toBe(h.hash);
  });

  it("keeps notes (with quotes, commas and line breaks), colours, tags and document tags", () => {
    const beware = book("Frankenstein").highlights.find((h) => h.text.startsWith("Beware"))!;
    expect(beware.note).toBe('He says "fearless",\nnot "brave".');
    expect(beware.color).toBe("pink");
    expect(beware.tags).toEqual(["concept", "fear"]);
    expect(book("Moby Dick").book.tags).toEqual(["classics", "sea-stories"]);
    expect(book("Why Plain Text Lasts").book.tags).toEqual(["pkm", "plain-text"]);
    expect(book("Moby Dick").highlights[1]!.tags).toEqual(["favorite"]);
  });

  it("keeps multi-line highlight text and standalone notes; warns about empty rows", () => {
    expect(book("Why Plain Text Lasts").highlights[0]!.text).toBe("Plain text outlives the apps that write it.\nA file you can read in twenty years is worth more than a feature.");
    const standalone = book("Frankenstein").highlights[0]!;
    expect(standalone.text).toBe("");
    expect(standalone.note).toBe("Reread the letters at the start.");
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]!.kind).toBe("malformed-entry");
  });

  it("converts UTC timestamps to naive local time (suite runs in UTC)", () => {
    expect(book("Moby Dick").highlights[0]!.date).toBe("2023-03-14T19:02:11");
    expect(book("Les Misérables").highlights[0]!.date).toBe("2021-06-21T16:45:00"); // +02:00
    expect(book("Tweets From Example Person").highlights[0]!.date).toBe("2023-05-31T14:47:36");
    expect(book("Why Plain Text Lasts").highlights[0]!.date).toBe("2024-05-01T10:00:00"); // no zone = UTC
    expect(readwiseDate("")).toBeUndefined();
    expect(readwiseDate("2020-07-14")).toBe("2020-07-14T00:00:00");
  });

  it("converts to the importing device's zone", () => {
    const tz = process.env.TZ;
    process.env.TZ = "America/New_York";
    try {
      expect(readwiseDate("2023-03-14 19:02:11+00:00")).toBe("2023-03-14T15:02:11");
    } finally {
      process.env.TZ = tz;
    }
  });

  it("reads older 10-column exports with a BOM, by header name", () => {
    const old = parseReadwiseCsv(fixtureText("readwise/synthetic-readwise-export-10-columns.csv"));
    expect(old.books).toHaveLength(1);
    expect(old.books[0]!.book).toEqual({ title: "Pride and Prejudice", author: "Jane Austen", source: "readwise" });
    expect(old.books[0]!.highlights[1]!.note).toBe("Elizabeth on Darcy.");
    // Column order does not matter.
    const shuffled = parseReadwiseCsv("Book Title,Location,Location Type,Highlight\nX,7,page,Some text\n");
    expect(shuffled.books[0]!.highlights[0]).toMatchObject({ text: "Some text", page: "7" });
  });

  it("detects the format from the header only", () => {
    expect(detectFormat("export.csv", enc.encode(`${HEADER}\r\nx,y,,,,,,,,,\r\n`))).toBe("readwise-csv");
    expect(detectFormat("other.csv", enc.encode("Title,Author,Highlight\nx,y,z\n"))).toBeUndefined();
    expect(() => parseReadwiseCsv("Title,URL\nx,y\n")).toThrow(/Readwise/);
  });

  it("renders tags in the note and the document tags in frontmatter; re-import adds nothing", () => {
    const note = renderNote(book("Moby Dick"));
    expect(note).toContain('tags:\n  - "books"\n  - "classics"\n  - "sea-stories"\n');
    expect(note).toContain("#favorite");
    expect(note).toContain("s:readwise");
    const again = mergeNote(note, parseReadwiseCsv(fixtureText("readwise/synthetic-readwise-export.csv")).books[0]!);
    expect(again.added).toBe(0);
    expect(again.content).toBe(note);
  });

  it("neutralises marker syntax in highlight text", () => {
    const note = renderNote(book("Why Plain Text Lasts"));
    expect(note).toContain("&lt;!-- this --> and %&#37; that %&#37;");
    expect(extractHashes(note).size).toBe(2);
  });

  it("a later Kindle import of a book whose title has a subtitle skips the exact-text duplicates", () => {
    const rw = parseReadwiseCsv(`${HEADER}\nThe quote.,Atomic Notes,Jane Writer,,,yellow,,location,100,2024-01-01 00:00:00+00:00,\n`);
    const note = renderNote(rw.books[0]!);
    const clip = parseKindleClippings(
      "Atomic Notes: A Subtitle Readwise Drops (Writer, Jane)\n- Your Highlight on Location 100-101 | Added on Monday, January 1, 2024 12:00:00 AM\n\nThe quote.\n==========\nAtomic Notes: A Subtitle Readwise Drops (Writer, Jane)\n- Your Highlight on Location 200-201 | Added on Monday, January 1, 2024 12:00:00 AM\n\nA new one.\n==========\n",
    );
    expect(clip.books[0]!.highlights[0]!.hash).not.toBe(rw.books[0]!.highlights[0]!.hash); // different title
    const r2 = mergeNote(note, clip.books[0]!);
    expect(r2.added).toBe(1);
    expect(r2.content).toContain("A new one.");
    expect(r2.content.split("The quote.").length).toBe(2);
    // Combining both files in one import keeps one copy as well.
    expect(combineBooks([rw, { books: [{ ...clip.books[0]!, book: { ...clip.books[0]!.book, title: "Atomic Notes" } }], warnings: [] }])[0]!.highlights).toHaveLength(2);
  });

  it("cleans tags into Obsidian form", () => {
    expect(cleanTags(" #to read , favorite,favorite,,a#b ")).toEqual(["to-read", "favorite", "ab"]);
  });
});
