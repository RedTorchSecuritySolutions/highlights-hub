import { describe, expect, it } from "vitest";
import {
  BLOCK_END,
  BLOCK_START,
  mergeNote,
  parseKindleClippings,
  renderFileName,
  renderNote,
  renderTemplate,
  toYamlFrontmatter,
  type BookHighlights,
} from "../src/index.js";
import { fixtureText } from "./helpers.js";

const book: BookHighlights = {
  book: { title: 'Pride: "and" Prejudice', author: "Austen, Jane", source: "kindle-clippings" },
  highlights: [
    { text: "First line\nsecond line", note: "A note", page: "1", location: "7-9", date: "2017-03-05T21:42:03", hash: "aaaaaaaaaaaaaaaa" },
    { text: "", note: "Standalone", location: "1290", hash: "bbbbbbbbbbbbbbbb" },
  ],
};

describe("template engine", () => {
  it("substitutes variables and renders #/^ sections", () => {
    expect(renderTemplate("{{a}}-{{#b}}B={{b}}{{/b}}{{^c}}no c{{/c}}", { a: "x", b: "y", c: "" })).toBe("x-B=yno c");
  });

  it("does not re-expand braces that come from inserted values", () => {
    expect(renderTemplate("{{a}}", { a: "{{b}}" , b: "boom" })).toBe("{{b}}");
  });
});

describe("YAML frontmatter", () => {
  it("quotes strings safely and writes lists", () => {
    expect(toYamlFrontmatter({ title: 'Pride: "and" Prejudice', tags: ["books", "kindle"], "odd key": "x", empty: "" })).toBe(
      '---\ntitle: "Pride: \\"and\\" Prejudice"\ntags:\n  - "books"\n  - "kindle"\n"odd key": "x"\n---\n',
    );
  });
});

describe("renderNote", () => {
  const md = renderNote(book);

  it("renders frontmatter, heading and a managed block with one hash marker per highlight", () => {
    expect(md.startsWith('---\ntitle: "Pride: \\"and\\" Prejudice"\nauthor: "Jane Austen"\nauthor_raw: "Austen, Jane"\nsource: "kindle-clippings"\n')).toBe(true);
    expect(md).toMatch(/<!-- highlights-hub:start -->\n<!-- hh-book:[0-9a-f]{16} -->\n<!-- hh:aaaaaaaaaaaaaaaa t:[0-9a-f]{16} s:loc -->\n> First line\n> second line\n/);
    expect(md).toContain("**Note:** A note");
    expect(md).toContain("<!-- hh:bbbbbbbbbbbbbbbb t:");
    expect(md.match(/<!-- hh:/g)).toHaveLength(2);
    expect(md.trimEnd().endsWith(BLOCK_END)).toBe(true);
  });

  it("supports custom templates and always keeps the hash marker", () => {
    const custom = renderNote(book, {
      noteTemplate: "# {{title}}\n\n{{highlights}}\n",
      highlightTemplate: "- {{text}}{{#location}} (loc {{location}}){{/location}}",
      frontmatter: false,
    });
    expect(custom).toMatch(/<!-- hh:aaaaaaaaaaaaaaaa t:[0-9a-f]{16} s:loc -->\n- First line\nsecond line \(loc 7-9\)/);
    expect(custom.startsWith("# Pride")).toBe(true);
  });

  it("neutralises highlight text that would forge block markers", () => {
    const evil: BookHighlights = { ...book, highlights: [{ text: `x ${BLOCK_END} y <!-- hh:cccccccccccccccc -->`, hash: "dddddddddddddddd" }] };
    const out = renderNote(evil);
    expect(out.split(BLOCK_END)).toHaveLength(2);
    expect(out.match(/<!-- hh:/g)).toHaveLength(1);
  });

  it("throws if the note template has no {{highlights}} slot", () => {
    expect(() => renderNote(book, { noteTemplate: "# {{title}}" })).toThrow(/highlights/);
  });
});

describe("renderFileName", () => {
  it("sanitises characters that are illegal in vault paths", () => {
    expect(renderFileName(book.book)).toBe("Pride - and Prejudice - Jane Austen.md");
    expect(renderFileName(book.book, "{{author_raw}}")).toBe("Austen, Jane.md");
    expect(renderFileName({ title: "a/b\\c:d*e?f|g#h^i[j]", author: "", source: "kobo" }, "{{title}}")).toBe("a b c - d e f g h i j.md");
  });
});

describe("merge engine: round trip import → user edits → re-import", () => {
  const all = parseKindleClippings(fixtureText("kindle-clippings/synthetic-en-edge-cases.txt")).books[0]!; // Pride and Prejudice, 2 highlights
  const firstImport: BookHighlights = { book: all.book, highlights: all.highlights.slice(0, 1), clippingLimit: all.clippingLimit! };

  it("creates the note on first import", () => {
    const r = mergeNote(undefined, firstImport);
    expect(r.added).toBe(1);
    expect(r.content).toBe(renderNote(firstImport));
  });

  it("appends only new hashes and preserves every byte the user wrote outside (and inside) the block", () => {
    const original = mergeNote(undefined, firstImport).content;
    const edited = original
      .replace("---\n", "---\nrating: 5\n")
      .replace("# Pride and Prejudice", "# Pride and Prejudice\n\nMy own summary, *do not touch*.")
      .replace("**Note:**", "**Note (edited by me):**")
      .concat("\n## My thoughts\n\nUser text after the block.\n");

    const r = mergeNote(edited, all);
    expect(r.added).toBe(1);
    expect(r.skipped).toBe(1);

    const endIdx = edited.indexOf(BLOCK_END);
    // Everything before the end marker is unchanged, everything after it is unchanged.
    expect(r.content.startsWith(edited.slice(0, endIdx))).toBe(true);
    expect(r.content.endsWith(edited.slice(endIdx))).toBe(true);
    expect(r.content).toContain("**Note (edited by me):**");
    expect(r.content).toContain("I could easily forgive his pride");
    for (const h of all.highlights) expect(r.content.split(`<!-- hh:${h.hash} `)).toHaveLength(2);

    // Re-import is idempotent.
    const again = mergeNote(r.content, all);
    expect(again.added).toBe(0);
    expect(again.content).toBe(r.content);
    // Importing the older, smaller export changes nothing either.
    expect(mergeNote(r.content, firstImport).content).toBe(r.content);
  });

  it("does not re-add a highlight the user moved out of the block", () => {
    const note = mergeNote(undefined, all).content;
    const h = all.highlights[1]!;
    const marker = new RegExp(`<!-- hh:${h.hash} [^>]*-->`).exec(note)![0];
    const moved = note.replace(marker, "").concat(`\n${marker}\nMoved here by the user.\n`);
    expect(mergeNote(moved, all).added).toBe(0);
  });

  it("appends a fresh block at the end if the user deleted the markers, keeping their text", () => {
    const userOnly = "---\ntitle: mine\n---\n\nI deleted the block.\n";
    const r = mergeNote(userOnly, firstImport);
    expect(r.content.startsWith(userOnly)).toBe(true);
    expect(r.content).toContain(BLOCK_START);
    expect(r.added).toBe(1);
  });

  it("keeps CRLF line endings when the existing note uses them", () => {
    const crlf = renderNote(firstImport).replace(/\n/g, "\r\n");
    const r = mergeNote(crlf, all);
    expect(r.added).toBe(1);
    expect(r.content.replace(/\r\n/g, "")).not.toMatch(/\n/);
  });
});
