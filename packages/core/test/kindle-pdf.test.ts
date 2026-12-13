import { describe, expect, it } from "vitest";
import { parseKindlePdf, parseKindlePdfLines } from "../src/index.js";
import { fixtureBytes } from "./helpers.js";

// UNVERIFIED: no public, licence-compatible real Kindle notebook PDF exists.
// These tests pin the parser to the publicly described layout and to a synthetic PDF.

describe("Kindle PDF notebook: line-level parser", () => {
  it("parses the layout used by obsidian-kindle-highlight-import's PDF test (pages of lines, '' = paragraph break)", () => {
    const r = parseKindlePdfLines([
      ["Sample Book", "by Doe, John; Doe, Jane", "", "Highlight (yellow) and Note | Page 1", "", "First highlight text", ""],
      ["first note", "Highlight (yellow) | Page 2", "", "Second highlight text", ""],
    ]);
    expect(r.books[0]!.book).toEqual({ title: "Sample Book", author: "Doe, John; Doe, Jane", source: "kindle-pdf" });
    expect(r.books[0]!.highlights.map((h) => [h.text, h.note, h.page, h.color])).toEqual([
      ["First highlight text", "first note", "1", "yellow"],
      ["Second highlight text", undefined, "2", "yellow"],
    ]);
  });

  it("throws when there is no Kindle heading at all", () => {
    expect(() => parseKindlePdfLines([["Just a PDF", "with text"]])).toThrow(/Kindle notebook/);
  });
});

describe("Kindle PDF notebook: real pdf.js extraction of a synthetic PDF", async () => {
  const r = await parseKindlePdf(fixtureBytes("kindle-pdf/synthetic-kindle-notebook.pdf"));
  const b = r.books[0]!;

  it("reads title and author from the first page", () => {
    expect(b.book).toEqual({ title: "Pride and Prejudice", author: "Austen, Jane", source: "kindle-pdf" });
  });

  it("joins wrapped lines, splits 'and Note' bodies into text + note (across a page break), drops bookmarks", () => {
    expect(b.highlights.map((h) => [h.color, h.page])).toEqual([
      ["yellow", "1"],
      ["blue", "5"],
      ["pink", "31"],
      [undefined, "61"],
      ["orange", "88"],
    ]);
    expect(b.highlights[0]!.text).toBe("It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.");
    expect(b.highlights[1]!.note).toBe("Pride wounded. Compare with Darcy's letter.");
    expect(b.highlights[2]).toMatchObject({ text: "Happiness in marriage is entirely a matter of chance.", note: "Charlotte's pragmatism, the note continues on the next page." });
    expect(b.highlights[3]).toMatchObject({ text: "", note: "A standalone note with no highlight." });
    expect(b.highlights[4]!.text).toBe(
      "Vanity and pride are different things, though the words are often used synonymously. A person may be proud without being vain.",
    );
    expect(r.warnings.map((w) => w.kind)).toEqual(["unattached-note"]);
  });
});
