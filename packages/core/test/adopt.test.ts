import { describe, expect, it } from "vitest";
import {
  adoptKindlePluginNote,
  bookAliasKeys,
  bookKey,
  extractHashes,
  fletcher16,
  kindlePluginBook,
  mergeNote,
  noteBookKey,
  parseKindleClippings,
  parseKindleHtml,
  readFrontmatter,
  shortTitle,
} from "../src/index.js";
import { fixtureText } from "./helpers.js";

const MOBY = fixtureText("kindle-plugin/Melville-Moby Dick.md");
const AUSTEN = fixtureText("kindle-plugin/Austen-Pride and Prejudice.md");
const SHELLEY = fixtureText("kindle-plugin/Shelley-Frankenstein.md");

/** Adoption must only insert marker lines: removing them gives back the original bytes. */
const stripMarkers = (s: string) => s.replace(/^(<!--|%%) (highlights-hub:(start|end)|hh-book:[0-9a-f]{16}|hh:[0-9a-f]{16} t:[0-9a-f]{16} s:adopted) (-->|%%)\r?\n/gm, "");

const clipping = (title: string, loc: string, text: string) =>
  `${title}\n- Your Highlight on Location ${loc} | Added on Tuesday, March 14, 2023 7:02:11 PM\n\n${text}\n==========\n`;

describe("Kindle plugin frontmatter", () => {
  it("reads plugin 1.x nested kindle-sync and 2.x flat kindle-* properties (folded long title)", () => {
    expect(kindlePluginBook(readFrontmatter(MOBY)!.data)).toEqual({
      title: "Moby Dick; Or, The Whale",
      author: "Herman Melville",
      asin: "B000FC0YNS",
      bookId: "884",
      highlightsCount: 3,
      frontmatter: "kindle-sync",
    });
    expect(kindlePluginBook(readFrontmatter(SHELLEY)!.data)).toMatchObject({
      title: "Frankenstein; Or, The Modern Prometheus: The 1818 Text, Annotated Edition for Readers and Students",
      author: "Mary Wollstonecraft Shelley",
      frontmatter: "kindle-properties",
      highlightsCount: 2,
    });
    expect(kindlePluginBook(readFrontmatter(AUSTEN)!.data)).toMatchObject({ title: "Pride and Prejudice", author: "Jane Austen" });
    expect(kindlePluginBook({ title: "x", tags: ["a"] })).toBeUndefined();
    expect(kindlePluginBook({ "kindle-sync": "text" })).toBeUndefined();
  });

  it("YAML subset: quoting styles, block scalars, lists, flow mappings, comments", () => {
    const fm = readFrontmatter(
      [
        "---",
        "a: 'it''s'",
        'b: "tab\\tq\\"x\\u00e9"',
        "c: >-",
        "  folded",
        "  line",
        "d: |",
        "  keep",
        "  lines",
        "e: [x, 'y', \"z\"]",
        "f:",
        "  - one",
        "  - two",
        'g: {"bookId": "1", "title": "T"}',
        "h: plain # comment",
        "\"quoted key\": 1",
        "i:",
        "---",
        "body",
      ].join("\n"),
    )!;
    expect(fm.data).toEqual({ a: "it's", b: 'tab\tq"xé', c: "folded line", d: "keep\nlines\n", e: ["x", "y", "z"], f: ["one", "two"], g: { bookId: "1", title: "T" }, h: "plain", "quoted key": "1", i: null });
    expect(readFrontmatter("no frontmatter")).toBeUndefined();
    expect(readFrontmatter("---\nunclosed: 1\n")).toBeUndefined();
  });

  it("fletcher16 equals the plugin's ids (fletcher@0.0.3 over lower-cased text)", () => {
    expect(fletcher16("call me ishmael.")).toBe("27844");
    expect(fletcher16("i could easily forgive his pride, if he had not mortified mine.")).toBe("15271");
  });

  it("shortTitle drops subtitles and parenthesised notes", () => {
    expect(shortTitle("Atomic Habits: An Easy & Proven Way")).toBe("Atomic Habits");
    expect(shortTitle("Dune (Dune Chronicles, Book 1)")).toBe("Dune");
    expect(shortTitle("Moby Dick; Or, The Whale")).toBe("Moby Dick; Or, The Whale");
    expect(shortTitle("(Only parens)")).toBe("(Only parens)");
    expect(bookAliasKeys({ title: "A: B", author: "C" })).toEqual([bookKey({ title: "A: B", author: "C" }), bookKey({ title: "A", author: "C" })]);
  });
});

describe("adopting a Kindle plugin note", () => {
  it("parses every highlight of the default template (one-line, multi-line, with note, no app link)", () => {
    const r = adoptKindlePluginNote(MOBY);
    expect(r.status).toBe("adoptable");
    expect(r.highlights.map((h) => [h.text, h.location, h.note, h.refId, h.edited])).toEqual([
      ["Call me Ishmael.", "45", undefined, "27844", false],
      ["It is not down in any map; true places never are.", "1530", "Queequeg's island.", "31593", false],
      ["There is a wisdom that is woe;\nbut there is a woe that is madness.", "7712", undefined, "39501", false],
    ]);
    const a = adoptKindlePluginNote(AUSTEN);
    expect(a.highlights.map((h) => h.location)).toEqual(["5", "302"]);
    expect(a.highlights[1]!.note).toBe("Elizabeth on Darcy.");
    expect(adoptKindlePluginNote(SHELLEY).highlights).toHaveLength(2);
  });

  it("only inserts marker lines: every original byte is kept in order", () => {
    for (const note of [MOBY, AUSTEN, SHELLEY]) {
      const r = adoptKindlePluginNote(note);
      expect(stripMarkers(r.content)).toBe(note);
      expect(r.content.startsWith(note.slice(0, note.indexOf("## Highlights")))).toBe(true); // frontmatter + metadata untouched
    }
  });

  it("wraps the highlights in one managed block with a book marker and one hash marker each", () => {
    const r = adoptKindlePluginNote(MOBY);
    const c = r.content;
    expect(c).toContain("## Highlights\n<!-- highlights-hub:start -->\n<!-- hh-book:");
    expect(c.trimEnd().endsWith("---\n<!-- highlights-hub:end -->")).toBe(true);
    expect(noteBookKey(c)).toBe(bookKey({ title: "Moby Dick; Or, The Whale", author: "Herman Melville" }));
    expect(extractHashes(c).size).toBe(3);
    expect(c.match(/s:adopted/g)).toHaveLength(3);
    expect(c).toContain("^ref-27844"); // block references survive
  });

  it("is idempotent", () => {
    const once = adoptKindlePluginNote(MOBY).content;
    const twice = adoptKindlePluginNote(once);
    expect(twice.status).toBe("already-adopted");
    expect(twice.content).toBe(once);
  });

  it("keeps user edits: frontmatter, text around and between highlights, edited highlight text", () => {
    const edited = MOBY.replace("---\n# Moby", "tags:\n  - reading\n---\n# Moby") // (frontmatter key added by the user)
      .replace("## Highlights\n", "My own summary above the highlights.\n\n## Highlights\n")
      .replace("Queequeg's island.\n\n---\n", "Queequeg's island.\n\nMy comment under the second highlight.\n\n---\nA paragraph I wrote between highlights.\n\n")
      .replace("Call me Ishmael.", "Call me Ishmael!")
      .concat("\n## My thoughts\n\nA conclusion I wrote.\n");
    const r = adoptKindlePluginNote(edited);
    expect(r.status).toBe("adoptable");
    expect(stripMarkers(r.content)).toBe(edited);
    expect(r.highlights).toHaveLength(3);
    expect(r.highlights[0]).toMatchObject({ text: "Call me Ishmael!", edited: true });
    expect(r.highlights[1]!.note).toBe("Queequeg's island.\n\nMy comment under the second highlight.");
    const endAt = r.content.indexOf("<!-- highlights-hub:end -->");
    expect(r.content.indexOf("## My thoughts")).toBeGreaterThan(endAt); // trailing user section stays outside the block
    expect(r.content.indexOf("My own summary")).toBeLessThan(r.content.indexOf("<!-- highlights-hub:start -->"));
    expect(readFrontmatter(r.content)!.data.tags).toEqual(["reading"]);
  });

  it("handles CRLF notes and notes without a final newline", () => {
    const crlf = MOBY.replace(/\n/g, "\r\n");
    const r = adoptKindlePluginNote(crlf);
    expect(r.status).toBe("adoptable");
    expect(r.content.replace(/\r\n/g, "")).not.toContain("\n");
    expect(stripMarkers(r.content)).toBe(crlf);
    const bare = AUSTEN.replace(/\n$/, "");
    const b = adoptKindlePluginNote(bare);
    expect(b.content.endsWith("---\n<!-- highlights-hub:end -->\n")).toBe(true);
  });

  it("writes Obsidian comment markers when asked", () => {
    const r = adoptKindlePluginNote(AUSTEN, { markerSyntax: "obsidian" });
    expect(r.content).toContain("%% highlights-hub:start %%");
    expect(r.content).not.toContain("<!--");
  });

  it("uses host-parsed frontmatter when given (Obsidian's metadata cache)", () => {
    const r = adoptKindlePluginNote(MOBY, { frontmatter: { "kindle-sync": { bookId: 884, title: "From Cache", author: "A", highlightsCount: 3 } } });
    expect(r.book!.title).toBe("From Cache");
  });

  it("leaves unsupported and foreign notes byte-for-byte unchanged", () => {
    const custom = MOBY.replace(/ — location: \[(\d+)\]\([^)]*\)/g, " (loc $1)");
    const u = adoptKindlePluginNote(custom);
    expect(u.status).toBe("unsupported");
    expect(u.reason).toMatch(/default highlight template/);
    expect(u.content).toBe(custom);
    const noSep = MOBY.replace("Call me Ishmael. — location: [45](kindle://book?action=open&asin=B000FC0YNS&location=45) ^ref-27844\n\n---\n", "Call me Ishmael. — location: [45](kindle://book?action=open&asin=B000FC0YNS&location=45) ^ref-27844\n\n");
    expect(adoptKindlePluginNote(noSep).status).toBe("unsupported");
    expect(adoptKindlePluginNote("---\ntitle: My note\n---\nText ^ref-1\n").status).toBe("not-kindle-plugin");
    expect(adoptKindlePluginNote("# Plain\n").status).toBe("not-kindle-plugin");
    const empty = MOBY.slice(0, MOBY.indexOf("## Highlights") + 14);
    expect(adoptKindlePluginNote(empty)).toMatchObject({ status: "unsupported", content: empty });
  });

  it("later Kindle imports append only new highlights inside the block", () => {
    const adopted = adoptKindlePluginNote(MOBY).content;
    const title = "Moby Dick; Or, The Whale (Herman Melville)";
    const clips = parseKindleClippings(
      clipping(title, "45-46", "Call me Ishmael.") + clipping(title, "1530-1531", "It is not down in any map; true places never are.") + clipping(title, "9000-9001", "A brand new highlight."),
    );
    const r = mergeNote(adopted, clips.books[0]!);
    expect(r.added).toBe(1);
    expect(r.skipped).toBe(2);
    const block = r.content.slice(r.content.indexOf("<!-- highlights-hub:start -->"), r.content.indexOf("<!-- highlights-hub:end -->"));
    expect(block).toContain("A brand new highlight.");
    // Everything before the end marker is kept byte for byte; the new entry goes right before it.
    const endAt = adopted.indexOf("<!-- highlights-hub:end -->");
    expect(r.content.startsWith(adopted.slice(0, endAt))).toBe(true);
    expect(r.content.endsWith(adopted.slice(endAt))).toBe(true);
    expect(mergeNote(r.content, clips.books[0]!).added).toBe(0);
  });

  it("skips exact-text duplicates even when the other export names the book differently", () => {
    const adopted = adoptKindlePluginNote(MOBY).content;
    const html = parseKindleHtml(
      `<div class="bookTitle">Moby Dick</div><div class="authors">Herman Melville</div>` +
        `<div class="noteHeading">Highlight (<span class="highlight_yellow">yellow</span>) - Location 45</div><div class="noteText">Call me Ishmael.</div>` +
        `<div class="noteHeading">Highlight (<span class="highlight_yellow">yellow</span>) - Location 60</div><div class="noteText">Some years ago.</div>`,
    );
    const r = mergeNote(adopted, html.books[0]!);
    expect(r.added).toBe(1);
    expect(r.content.split("Call me Ishmael.").length).toBe(2);
  });
});
