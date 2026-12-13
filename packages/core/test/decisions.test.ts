/** Tests for the v1 product decisions recorded in STATUS.md ("Decisions"). */
import { afterEach, describe, expect, it } from "vitest";
import {
  BLOCK_END,
  combineBooks,
  displayAuthor,
  highlightHash,
  mergeNote,
  noteBookKey,
  parseKindleClippings,
  parseKindlePdfLines,
  parseKOReaderJson,
  parseKOReaderLua,
  renderFileName,
  renderNote,
  type BookHighlights,
} from "../src/index.js";
import { fromUnixSeconds } from "../src/util/dates.js";

const hashes = (r: { books: BookHighlights[] }) => r.books.flatMap((b) => b.highlights.map((h) => h.hash));
const markerOrder = (md: string) => [...md.matchAll(/<!-- hh:([0-9a-f]{16}) /g)].map((m) => m[1]);

describe("(1) KOReader hash anchor: chapter + text + occurrence index", () => {
  const lua = parseKOReaderLua(`return { ["doc_props"] = { ["title"] = "T", ["authors"] = "A" }, ["annotations"] = {
    [1] = { ["text"] = "Again.", ["chapter"] = "Ch 1", ["pageno"] = 3, ["pos0"] = "/a", ["drawer"] = "lighten" },
    [2] = { ["text"] = "Again.", ["chapter"] = "Ch 1", ["pageno"] = 7, ["pos0"] = "/b", ["drawer"] = "lighten" },
    [3] = { ["text"] = "Again.", ["chapter"] = "Ch 2", ["pageno"] = 9, ["pos0"] = "/c", ["drawer"] = "lighten" } } }`);
  const json = parseKOReaderJson(JSON.stringify({ title: "T", author: "A", entries: [
    { text: "Again.", chapter: "Ch 1", page: 3 }, { text: "Again.", chapter: "Ch 1", page: 7 }, { text: "Again.", chapter: "Ch 2", page: 9 },
  ] }));

  it("keeps repeated identical text in one chapter as separate highlights", () => {
    expect(new Set(hashes(lua)).size).toBe(3);
  });
  it("Lua and JSON hashes still match one-to-one", () => {
    expect(hashes(json)).toEqual(hashes(lua));
  });
  it("the first occurrence keeps the pre-index hash (existing notes stay valid)", () => {
    expect(hashes(lua)[0]).toBe(highlightHash({ title: "T", author: "A" }, "Again.", "Ch 1"));
    expect(hashes(lua)[2]).toBe(highlightHash({ title: "T", author: "A" }, "Again.", "Ch 2"));
  });
});

describe("(2) cross-source exact dedupe on normalised text", () => {
  const clip = parseKindleClippings(
    "Emma (Austen, Jane)\n- Your Highlight on page 3 | Location 40-41 | Added on Monday, March 6, 2017 7:15:00 AM\n\nEmma Woodhouse, handsome, clever, and rich.\n==========\n" +
      "Emma (Austen, Jane)\n- Your Highlight on page 9 | Location 120-121 | Added on Monday, March 6, 2017 7:16:00 AM\n\nOnly in clippings.\n==========\n",
  );
  const pdf = parseKindlePdfLines([["Emma", "by Jane Austen", "Highlight (yellow) | Page 3", "Emma Woodhouse, handsome,", "clever, and rich.", "", "Highlight (blue) | Page 12", "Only in the PDF."]]);

  it("PDF page vs clippings location with identical text collapses to the first-seen entry", () => {
    const [book, ...rest] = combineBooks([clip, pdf]);
    expect(rest).toHaveLength(0);
    expect(book!.highlights.map((h) => h.text)).toEqual(["Emma Woodhouse, handsome, clever, and rich.", "Only in clippings.", "Only in the PDF."]);
    expect(book!.highlights[0]!.location).toBe("40-41"); // first seen = clippings
    expect(book!.highlights[2]!.origin).toBe("kindle-pdf");
    const reversed = combineBooks([pdf, clip])[0]!;
    expect(reversed.highlights[0]!.page).toBe("3");
    expect(reversed.highlights[0]!.location).toBeUndefined();
  });

  it("identical text at two positions in the SAME location system is kept twice", () => {
    const twice = parseKindleClippings(
      "B (A)\n- Your Highlight on Location 10-11 | Added on Monday, March 6, 2017 7:15:00 AM\n\nRepeat me.\n==========\n" +
        "B (A)\n- Your Highlight on Location 900-901 | Added on Monday, March 6, 2017 7:16:00 AM\n\nRepeat me.\n==========\n",
    );
    expect(combineBooks([twice])[0]!.highlights).toHaveLength(2);
  });

  it("mergeNote dedupes a PDF import against a note created from clippings", () => {
    const note = mergeNote(undefined, clip.books[0]!).content;
    const r = mergeNote(note, pdf.books[0]!);
    expect(r.added).toBe(1);
    expect(r.content.match(/Emma Woodhouse/g)).toHaveLength(1);
    expect(r.content).toContain("Only in the PDF.");
    expect(mergeNote(r.content, pdf.books[0]!).added).toBe(0);
  });

  it("does not fuzzy-match: different wording is not deduped", () => {
    const near = parseKindlePdfLines([["Emma", "by Jane Austen", "Highlight (yellow) | Page 3", "Emma Woodhouse, handsome, clever and rich"]]);
    expect(combineBooks([clip, near])[0]!.highlights).toHaveLength(3);
  });
});

describe("(3) clipping-limit callout", () => {
  const clip = (locs: string[]) =>
    parseKindleClippings(
      locs
        .map((l) => `Locked (Doe, Jane)\n- Your Highlight on Location ${l} | Added on Monday, March 6, 2017 7:15:00 AM\n\n<You have reached the clipping limit for this item>\n==========\n`)
        .join("") + "Locked (Doe, Jane)\n- Your Highlight on Location 5-6 | Added on Monday, March 6, 2017 7:10:00 AM\n\nVisible text.\n==========\n",
    ).books[0]!;

  it("renders a visible Obsidian warning callout inside the managed block", () => {
    const md = renderNote(clip(["100-101", "200-202"]));
    expect(md).toContain("> [!warning] 2 highlights hidden by the publisher clipping limit (locations 100-101, 200-202)\n");
    expect(md.indexOf("[!warning]")).toBeLessThan(md.indexOf("Visible text."));
    expect(renderNote(clip(["7-8"]))).toContain("> [!warning] 1 highlight hidden by the publisher clipping limit (location 7-8)\n");
  });

  it("re-import of the same export is byte-identical; a bigger export updates the count in place", () => {
    const first = mergeNote(undefined, clip(["100-101"])).content;
    expect(mergeNote(first, clip(["100-101"])).content).toBe(first);
    const r = mergeNote(first, clip(["100-101", "300-301"]));
    expect(r.limitUpdated).toBe(true);
    expect(r.added).toBe(0);
    expect(r.content.match(/\[!warning\]/g)).toHaveLength(1);
    expect(r.content).toContain("2 highlights hidden by the publisher clipping limit (locations 100-101, 300-301)");
    // An import with no limit info (e.g. a PDF) never removes the callout.
    expect(mergeNote(r.content, { ...clip([]), clippingLimit: undefined } as BookHighlights).content).toBe(r.content);
  });

  it("adds the callout to an older note that has none, without touching other text", () => {
    const plain = mergeNote(undefined, { ...clip([]) }).content;
    const r = mergeNote(plain, clip(["9-9"]));
    expect(r.content).toContain("> [!warning] 1 highlight hidden");
    expect(r.content.replace(/<!-- hh-limit:[^\n]*\n[^\n]*\n\n/, "")).toBe(plain);
  });
});

describe("(4) author display", () => {
  it("flips a single 'Last, First'", () => {
    expect(displayAuthor("Austen, Jane")).toBe("Jane Austen");
    expect(displayAuthor("Le Guin, Ursula K.")).toBe("Ursula K. Le Guin");
  });
  it("leaves everything else alone", () => {
    expect(displayAuthor("Jane Austen")).toBe("Jane Austen");
    expect(displayAuthor("Austen, Jane; Brontë, Charlotte")).toBe("Austen, Jane; Brontë, Charlotte");
    expect(displayAuthor("King, Jr.")).toBe("King, Jr.");
    expect(displayAuthor("Strunk, William, White, E. B.")).toBe("Strunk, William, White, E. B.");
    expect(displayAuthor("")).toBe("");
  });
  it("keeps the raw value in frontmatter author_raw and uses the display form elsewhere", () => {
    const bh: BookHighlights = { book: { title: "Emma", author: "Austen, Jane", source: "kindle-clippings" }, highlights: [{ text: "x", location: "1", hash: "0000000000000001" }] };
    const md = renderNote(bh);
    expect(md).toContain('author: "Jane Austen"\nauthor_raw: "Austen, Jane"\n');
    expect(md).toContain("by Jane Austen");
    expect(renderFileName(bh.book)).toBe("Emma - Jane Austen.md");
  });
});

describe("(5) the managed block is never re-sorted", () => {
  it("appends earlier-located new highlights at the end and leaves existing order intact", () => {
    const mk = (loc: number, text: string) => `B (A)\n- Your Highlight on Location ${loc}-${loc + 1} | Added on Monday, March 6, 2017 7:15:00 AM\n\n${text}\n==========\n`;
    const late = parseKindleClippings(mk(900, "Late one.") + mk(500, "Middle one.")).books[0]!;
    const all = parseKindleClippings(mk(900, "Late one.") + mk(500, "Middle one.") + mk(10, "Early one.")).books[0]!;
    const note = mergeNote(undefined, late).content;
    const r = mergeNote(note, all);
    const order = markerOrder(r.content);
    expect(order).toEqual([...markerOrder(note), all.highlights.find((h) => h.text === "Early one.")!.hash]);
    expect(r.content.indexOf("Early one.")).toBeGreaterThan(r.content.indexOf("Middle one."));
    expect(r.content.indexOf("Early one.")).toBeLessThan(r.content.indexOf(BLOCK_END));
  });
});

describe("(6) dates: naive local ISO without Z for every source", () => {
  const saved = process.env.TZ;
  afterEach(() => {
    process.env.TZ = saved;
  });
  it("KOReader JSON Unix time is converted to the importing device's local wall clock", () => {
    process.env.TZ = "America/New_York";
    expect(fromUnixSeconds(1757200000)).toBe("2025-09-06T19:06:40");
    process.env.TZ = "Asia/Kolkata";
    expect(fromUnixSeconds(1757200000)).toBe("2025-09-07T04:36:40");
    const r = parseKOReaderJson(JSON.stringify({ title: "T", entries: [{ text: "x", time: 1757200000 }] }));
    expect(r.books[0]!.highlights[0]!.date).toBe("2025-09-07T04:36:40");
  });
  it("no source emits a zone suffix", () => {
    const d = [
      parseKOReaderJson(JSON.stringify({ title: "T", entries: [{ text: "x", time: 1 }] })).books[0]!.highlights[0]!.date,
      parseKindleClippings("B (A)\n- Your Highlight on Location 1-2 | Added on Monday, March 6, 2017 7:15:00 PM\n\nx\n==========\n").books[0]!.highlights[0]!.date,
    ];
    for (const x of d) expect(x).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
  });
  it("rejects out-of-range Unix times", () => {
    expect(fromUnixSeconds(1e20)).toBeUndefined();
    expect(fromUnixSeconds(Number.NaN)).toBeUndefined();
  });
});

describe("book identity marker", () => {
  it("records a book key so hosts can detect two books mapping to one file name", () => {
    const a = renderNote({ book: { title: "Same", author: "One", source: "kobo" }, highlights: [{ text: "x", hash: "0000000000000001" }] });
    const b = renderNote({ book: { title: "Same", author: "Two", source: "kobo" }, highlights: [{ text: "x", hash: "0000000000000001" }] });
    expect(noteBookKey(a)).toMatch(/^[0-9a-f]{16}$/);
    expect(noteBookKey(a)).not.toBe(noteBookKey(b));
    expect(noteBookKey(renderNote({ book: { title: "same", author: "One", source: "kindle-pdf" }, highlights: [{ text: "y", hash: "0000000000000002" }] }))).toBe(noteBookKey(a));
  });
});
