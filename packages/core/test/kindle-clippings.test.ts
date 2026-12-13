import { describe, expect, it } from "vitest";
import { highlightHash, parseKindleClippings, type ParseResult } from "../src/index.js";
import { fixtureText } from "./helpers.js";

const parse = (rel: string): ParseResult => parseKindleClippings(fixtureText(`kindle-clippings/${rel}`));
const bookByTitle = (r: ParseResult, title: string) => {
  const b = r.books.find((x) => x.book.title === title);
  if (!b) throw new Error(`book not found: ${title}; have ${r.books.map((x) => x.book.title).join(" | ")}`);
  return b;
};

describe("Kindle My Clippings.txt: English, edge cases (synthetic: CRLF, BOM, extended, limit, duplicates)", () => {
  const r = parse("synthetic-en-edge-cases.txt");

  it("groups by book, strips BOMs and splits title/author on the last parenthesised group", () => {
    expect(r.books.map((b) => [b.book.title, b.book.author])).toEqual([
      ["Pride and Prejudice", "Austen, Jane"],
      ["Meditations (Penguin Classics)", "Marcus Aurelius"],
      ["Annual Report (2019)", ""],
      ["Moby Dick; Or, The Whale", "Herman Melville"],
    ]);
    expect(r.books.every((b) => b.book.source === "kindle-clippings")).toBe(true);
  });

  it("keeps only the newest version of an extended highlight and attaches the note at its end location", () => {
    const pp = bookByTitle(r, "Pride and Prejudice");
    expect(pp.highlights).toHaveLength(2);
    const first = pp.highlights[0]!;
    expect(first.text).toBe("It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.");
    expect(first.location).toBe("7-9");
    expect(first.page).toBe("1");
    expect(first.note).toBe("The famous opening line. Irony.");
    expect(first.date).toBe("2017-03-05T21:42:03");
  });

  it("collapses exact duplicates and drops bookmarks", () => {
    const pp = bookByTitle(r, "Pride and Prejudice");
    expect(pp.highlights.filter((h) => h.text.startsWith("I could easily forgive"))).toHaveLength(1);
    expect(pp.highlights.some((h) => h.location === "61")).toBe(false);
  });

  it("reports the clipping-limit placeholder as a warning instead of a highlight", () => {
    const all = r.books.flatMap((b) => b.highlights);
    expect(all.some((h) => /clipping limit/i.test(h.text))).toBe(false);
    const w = r.warnings.filter((x) => x.kind === "clipping-limit");
    expect(w).toHaveLength(1);
    expect(w[0]!.book).toBe("Pride and Prejudice");
    expect(w[0]!.location).toBe("330-331");
    expect(bookByTitle(r, "Pride and Prejudice").clippingLimit).toEqual({ count: 1, locations: ["330-331"] });
  });

  it("keeps a book whose only entries hit the clipping limit, so the note can show the callout", () => {
    const only = parseKindleClippings("Locked Book (Doe, Jane)\n- Your Highlight on Location 10-11 | Added on Monday, March 6, 2017 7:15:00 AM\n\n<You have reached the clipping limit for this item>\n==========\n");
    expect(only.books).toHaveLength(1);
    expect(only.books[0]!.highlights).toHaveLength(0);
    expect(only.books[0]!.clippingLimit).toEqual({ count: 1, locations: ["10-11"] });
  });

  it("reads the pre-2013 'Highlight Loc. 1234-36' format and expands abbreviated ranges", () => {
    const m = bookByTitle(r, "Meditations (Penguin Classics)");
    const h = m.highlights.find((x) => x.text.startsWith("The happiness"))!;
    expect(h.location).toBe("1234-1236");
    expect(h.date).toBe("2017-03-07T12:05:00");
  });

  it("keeps an unattached note as a standalone entry and warns", () => {
    const m = bookByTitle(r, "Meditations (Penguin Classics)");
    const n = m.highlights.find((x) => x.text === "")!;
    expect(n.note).toBe("A note with no highlight nearby.");
    expect(n.location).toBe("1290");
    expect(r.warnings.filter((x) => x.kind === "unattached-note")).toHaveLength(1);
  });

  it("preserves multi-line text and roman page numbers", () => {
    const h = bookByTitle(r, "Moby Dick; Or, The Whale").highlights[0]!;
    expect(h.text).toBe("Call me Ishmael.\nSome years ago—never mind how long precisely—having little or no money in my purse,");
    expect(h.page).toBe("xii");
    expect(h.date).toBe("2017-03-09T23:59:59");
  });

  it("produces stable hashes built from book + text + location start", () => {
    const again = parse("synthetic-en-edge-cases.txt");
    const hashes = (x: ParseResult) => x.books.flatMap((b) => b.highlights.map((h) => h.hash));
    expect(hashes(again)).toEqual(hashes(r));
    expect(new Set(hashes(r)).size).toBe(hashes(r).length);
    const first = bookByTitle(r, "Pride and Prejudice").highlights[0]!;
    expect(first.hash).toBe(highlightHash({ title: "Pride and Prejudice", author: "Jane Austen" }, first.text, "7"));
  });
});

describe("Kindle My Clippings.txt: public fixtures", () => {
  it("kindle-tools-ts sample-en: 3 books, note attached, bookmark dropped", () => {
    const r = parse("kindletools-sample-en.txt");
    expect(r.books.map((b) => b.book.title)).toEqual(["The Great Gatsby", "1984", "Clean Code"]);
    const g = bookByTitle(r, "The Great Gatsby").highlights;
    expect(g).toHaveLength(1);
    expect(g[0]!.note).toBe("This is my note about the opening line.");
    expect(g[0]!.page).toBe("5");
    expect(g[0]!.location).toBe("100-105");
    expect(g[0]!.date).toBe("2024-01-01T10:30:45");
    expect(bookByTitle(r, "1984").highlights).toHaveLength(1);
    expect(r.warnings).toEqual([]);
  });

  it("kindle-tools-ts sample-es (Spanish locale)", () => {
    const r = parse("kindletools-sample-es.txt");
    expect(r.books).toHaveLength(1);
    const b = r.books[0]!;
    expect(b.book).toEqual({ title: "Don Quijote de la Mancha", author: "Miguel de Cervantes", source: "kindle-clippings" });
    expect(b.highlights).toHaveLength(1);
    const h = b.highlights[0]!;
    expect(h.text).toBe("En un lugar de la Mancha, de cuyo nombre no quiero acordarme");
    expect(h.note).toBe("Inicio del libro");
    expect(h.page).toBe("10");
    expect(h.location).toBe("150-160");
    expect(h.date).toBe("2024-01-01T11:00:00");
  });

  it("kindle-tools-ts standard: sideloaded document without author, mixed books", () => {
    const r = parse("kindletools-standard.txt");
    expect(bookByTitle(r, "My Book").highlights).toHaveLength(2);
    expect(bookByTitle(r, "Sideloaded Doc").book.author).toBe("");
    // A note at location 120 in a book with no highlight is kept standalone.
    expect(bookByTitle(r, "Another Book").highlights[0]!.note).toContain("note content");
  });

  it("kindle-tools-ts edge cases: leading spaces trimmed, malformed blocks reported", () => {
    expect(parse("kindletools-extra-space.txt").books[0]!.highlights[0]!.text).toBe("Some content with leading spaces");
    const bad = parse("kindletools-malformed.txt");
    expect(bad.books).toEqual([]);
    expect(bad.warnings.filter((w) => w.kind === "malformed-entry")).toHaveLength(2);
  });

  it("kindleclip sample: CRLF, page-only positions, note attached by page, near-duplicate collapsed", () => {
    const r = parse("kindleclip-sample-clippings.txt");
    const snow = bookByTitle(r, "The Snowball: Warren Buffett and the Business of Life").highlights;
    expect(snow).toHaveLength(2);
    expect(snow[0]!.page).toBe("25-26");
    expect(snow[0]!.note).toBe("Remember this one for the essay on compounding habits.");
    expect(snow[0]!.date).toBe("2025-03-03T08:14:22");
    expect(bookByTitle(r, "Meditations").highlights.map((h) => h.location)).toEqual([undefined, "890-892"]);
    expect(bookByTitle(r, "Deep Work").highlights).toHaveLength(2);
    expect(r.warnings.filter((w) => w.kind === "malformed-entry")).toHaveLength(1);
    for (const b of r.books) for (const h of b.highlights) expect(h.text).not.toMatch(/\r/);
  });

  it("KindleClippings (robertmartin8): leading separator, day-first English dates, truncated final separator", () => {
    const r = parse("kindleclippings-robertmartin8.txt");
    expect(r.books.map((b) => b.book.title)).toEqual(["Example Title: The Beginning", "Another Book? & Something & Else"]);
    const h = r.books[0]!.highlights[0]!;
    expect(h).toMatchObject({ text: "This is a highlight text.", page: "12", location: "123-124", date: "2020-01-01T12:00:00" });
    expect(r.books[1]!.highlights[0]!.text).toBe("Interesting highlight & note?");
  });
});

describe("Kindle My Clippings.txt: other locales (synthetic)", () => {
  it("German", () => {
    const r = parse("synthetic-de.txt");
    const s = bookByTitle(r, "Stolz und Vorurteil").highlights;
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ page: "7", location: "93-95", note: "Berühmter erster Satz.", date: "2017-02-04T19:32:01" });
    expect(bookByTitle(r, "Die Verwandlung").highlights[0]).toMatchObject({ location: "88-89", date: "2024-03-04T10:11:12" });
  });

  it("French", () => {
    const r = parse("synthetic-fr.txt");
    const h = bookByTitle(r, "Les Misérables").highlights;
    expect(h).toHaveLength(1);
    expect(h[0]).toMatchObject({ page: "12", location: "170-172", note: "Citation à retenir.", date: "2017-03-05T21:41:47" });
  });

  it("Japanese", () => {
    const r = parse("synthetic-ja.txt");
    const b = bookByTitle(r, "吾輩は猫である");
    expect(b.book.author).toBe("夏目漱石");
    expect(b.highlights).toHaveLength(2);
    expect(b.highlights[0]).toMatchObject({ location: "9-10", note: "有名な書き出し。", date: "2017-03-05T21:41:47" });
    expect(b.highlights[1]).toMatchObject({ page: "12", location: "150-152", date: "2017-03-06T15:05:00" });
  });
});
