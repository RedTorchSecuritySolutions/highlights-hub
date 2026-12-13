import { describe, expect, it } from "vitest";
import { highlightHash, parseKindleClippings, parseKindleHtml } from "../src/index.js";
import { fixtureText } from "./helpers.js";

const parse = (rel: string) => parseKindleHtml(fixtureText(`kindle-html/${rel}`));

describe("Kindle notebook HTML: old <div> markup (krystofl/kindle-notes-to-md example, real export)", () => {
  const r = parse("krystofl-example_notebook.html");
  const b = r.books[0]!;

  it("reads title and authors", () => {
    expect(r.books).toHaveLength(1);
    expect(b.book).toEqual({ title: "On Writing: A Memoir of the Craft", author: "Stephen King", source: "kindle-html" });
  });

  it("reads every highlight with colour, location and chapter; notes attach to the highlight at the same location", () => {
    expect(b.highlights).toHaveLength(11);
    expect(b.highlights[0]).toMatchObject({ color: "yellow", location: "590", chapter: "Chapter 1" });
    expect(b.highlights[0]!.text).toMatch(/^“When you write a story/);
    const toolbox = b.highlights.find((h) => h.location === "1445")!;
    expect(toolbox.chapter).toBe("Chapter 3 Toolbox");
    expect(toolbox.note).toBe("Yes! Write what you want, and don't try to impress anyone.");
    expect(b.highlights.slice(-1)[0]).toMatchObject({ location: "3251", chapter: "Chapter 5 On Living: A Postscript" });
    expect(r.warnings).toEqual([]);
  });
});

describe("Kindle notebook HTML: no-space 'Highlight(colour)' + 'Page · Location' (obsidian-kindle-highlight-import test markup)", () => {
  const r = parse("leon-inline-notebook.html");
  const b = r.books[0]!;

  it("reads page and location; a heading with no type word is a note", () => {
    expect(b.book.title).toBe("Armageddon Averted: The Soviet Collapse, 1970-2000");
    expect(b.book.author).toBe("Kotkin, Stephen");
    expect(b.highlights.map((h) => [h.text, h.page, h.location, h.chapter])).toEqual([
      ["First quote.", "20", "173", "Introduction"],
      ["Second quote.", "23", "202", "Introduction"],
      ["Third quote.", "28", "264", "1 History's Cruel Tricks"],
    ]);
    expect(b.highlights[2]!.note).toBe("First note.");
  });
});

describe("Kindle notebook HTML: newer <h2>/<h3> markup with unclosed noteText (synthetic)", () => {
  const r = parse("synthetic-new-markup-h3.html");
  const b = r.books[0]!;

  it("survives </h3> closing a <div>, decodes entities, keeps <br> as a newline", () => {
    expect(b.book.title).toBe("Frankenstein; Or, The Modern Prometheus");
    expect(b.book.author).toBe("Shelley, Mary Wollstonecraft");
    expect(b.highlights.map((h) => h.color)).toEqual(["blue", "pink", "yellow", undefined]);
    expect(b.highlights[0]).toMatchObject({ page: "3", location: "42", chapter: "Letter 1", note: "Opening of the frame narrative & Walton’s voice." });
    expect(b.highlights[2]!.text).toBe(
      "I had worked hard for nearly two years, for the sole purpose of infusing life into an inanimate body.\nFor this I had deprived myself of rest and health.",
    );
  });

  it("drops bookmarks and keeps an unmatched note standalone with a warning", () => {
    expect(b.highlights.some((h) => h.location === "70")).toBe(false);
    expect(b.highlights[3]).toMatchObject({ text: "", note: "Standalone note: the creature's first moment.", location: "905" });
    expect(r.warnings.map((w) => w.kind)).toEqual(["unattached-note"]);
  });
});

describe("Kindle notebook HTML: Spanish headings (synthetic)", () => {
  it("parses localised heading words and colour class", () => {
    const b = parse("synthetic-es-div.html").books[0]!;
    expect(b.highlights).toHaveLength(1);
    expect(b.highlights[0]).toMatchObject({ color: "orange", page: "1", location: "12", chapter: "Capítulo primero", note: "Primera frase." });
  });
});

describe("Kindle notebook HTML: robustness", () => {
  it("throws a clear error when the file is not a Kindle notebook", () => {
    expect(() => parseKindleHtml("<html><body><p>hello</p></body></html>")).toThrow(/Kindle notebook/);
  });

  it("gives the same hash as My Clippings for the same highlight (cross-format stability)", () => {
    const html = parseKindleHtml(
      `<div class="bookTitle">Pride and Prejudice</div><div class="authors">Jane Austen</div>
       <div class="noteHeading">Highlight (<span class="highlight_yellow">yellow</span>) - Page 1 · Location 7</div>
       <div class="noteText">It is a truth universally acknowledged.</div>`,
    );
    const clip = parseKindleClippings(
      "Pride and Prejudice (Austen, Jane)\n- Your Highlight on page 1 | Location 7-9 | Added on Sunday, March 5, 2017 9:41:47 PM\n\nIt is a truth universally acknowledged.\n==========\n",
    );
    const h = html.books[0]!.highlights[0]!.hash;
    expect(h).toBe(clip.books[0]!.highlights[0]!.hash);
    expect(h).toBe(highlightHash({ title: "Pride and Prejudice", author: "Jane Austen" }, "It is a truth universally acknowledged.", "7"));
  });
});
