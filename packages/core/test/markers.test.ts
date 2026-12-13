import { describe, expect, it } from "vitest";
import {
  BLOCK_END,
  BLOCK_START,
  OBSIDIAN_BLOCK_END,
  OBSIDIAN_BLOCK_START,
  detectMarkerSyntax,
  extractHashes,
  mergeNote,
  noteBookKey,
  renderNote,
  type BookHighlights,
  type MarkerSyntax,
} from "../src/index.js";

/**
 * Marker syntax decision (product owner, 2026-12-13): the merge engine reads HTML
 * comments and Obsidian %% comments as equivalent; the Obsidian plugin writes %%,
 * the web converter writes HTML; an existing file keeps its syntax; never mix.
 */

const H = (n: number, text: string, location = `${n * 10}-${n * 10 + 1}`) => ({ text, location, hash: n.toString(16).padStart(16, "0") });
const base: BookHighlights = {
  book: { title: "Emma", author: "Austen, Jane", source: "kindle-clippings" },
  highlights: [H(1, "Handsome, clever, and rich."), H(2, "One half of the world.")],
  clippingLimit: { count: 2, locations: ["500-501", "600 a"] },
};
const more: BookHighlights = { ...base, highlights: [...base.highlights, H(3, "A new one.")], clippingLimit: { count: 3, locations: ["500-501", "600 a", "700-701"] } };

const HTML_ANY = /<!--\s*(highlights-hub:|hh:|hh-book:|hh-limit:)/;
const OBS_ANY = /%% (highlights-hub:|hh:|hh-book:|hh-limit:)/;
/** True if the note uses only `syntax` for its markers. */
function onlySyntax(md: string, syntax: MarkerSyntax): boolean {
  return syntax === "html" ? HTML_ANY.test(md) && !OBS_ANY.test(md) : OBS_ANY.test(md) && !HTML_ANY.test(md);
}
/** Convert every marker in a note to the other syntax (test-side, independent of the engine). */
const toObsidian = (md: string) => md.replace(/<!-- ((?:highlights-hub|hh|hh-book|hh-limit)[:][^\n]*?) -->/g, "%% $1 %%");

describe("marker syntaxes: parse both", () => {
  const html = renderNote(base);
  const obs = renderNote(base, { markerSyntax: "obsidian" });

  it("default output is HTML; obsidian output is the same note with %% markers", () => {
    expect(html).toContain(BLOCK_START);
    expect(onlySyntax(html, "html")).toBe(true);
    expect(obs).toContain(OBSIDIAN_BLOCK_START);
    expect(obs).toContain(OBSIDIAN_BLOCK_END);
    expect(onlySyntax(obs, "obsidian")).toBe(true);
    expect(obs).toBe(toObsidian(html));
    expect(obs).toContain("%% hh-limit:2:500-501,600%20a %%\n> [!warning] 2 highlights hidden");
  });

  it("reads hashes, book key and syntax identically from both", () => {
    expect(detectMarkerSyntax(html)).toBe("html");
    expect(detectMarkerSyntax(obs)).toBe("obsidian");
    expect(detectMarkerSyntax("# Just a note\n")).toBeUndefined();
    expect([...extractHashes(obs)]).toEqual([...extractHashes(html)]);
    expect(extractHashes(obs).size).toBe(2);
    expect(noteBookKey(obs)).toBe(noteBookKey(html));
    expect(noteBookKey(obs)).toMatch(/^[0-9a-f]{16}$/);
  });

  it("treats both syntaxes as equivalent for dedupe (same hash or cross-system text)", () => {
    // HTML note, then the same highlights merged under the other writer's preference.
    expect(mergeNote(html, base, { markerSyntax: "obsidian" }).added).toBe(0);
    expect(mergeNote(obs, base, { markerSyntax: "html" }).added).toBe(0);
    const pdfSame: BookHighlights = { book: { ...base.book, source: "kindle-pdf" }, highlights: [{ text: "Handsome, clever, and rich.", page: "3", hash: "ffffffffffffffff" }] };
    expect(mergeNote(obs, pdfSame).added).toBe(0);
  });

  it("ignores mismatched openers/closers and keeps %% in highlight text from forging markers", () => {
    expect(extractHashes("<!-- hh:00000000000000aa %%\n%% hh:00000000000000bb -->\n").size).toBe(0);
    const evil: BookHighlights = { ...base, clippingLimit: undefined, highlights: [{ text: `x ${OBSIDIAN_BLOCK_END} y %% hh:cccccccccccccccc %% 100%%`, hash: "dddddddddddddddd" }] };
    for (const syntax of ["html", "obsidian"] as const) {
      const out = renderNote(evil, { markerSyntax: syntax });
      expect(out.split(OBSIDIAN_BLOCK_END)).toHaveLength(syntax === "obsidian" ? 2 : 1);
      expect([...extractHashes(out)]).toEqual(["dddddddddddddddd"]);
      // No stray %% in the highlight body that would open an Obsidian comment.
      expect(out.split("\n").filter((l) => l.startsWith(">")).join("\n")).not.toContain("%%");
      expect(out).toContain("100%&#37;");
    }
  });
});

describe("marker syntaxes: round trips", () => {
  for (const syntax of ["html", "obsidian"] as const) {
    it(`${syntax}: re-merge is a byte no-op, and new entries + limit update stay ${syntax}`, () => {
      const note = mergeNote(undefined, base, { markerSyntax: syntax }).content;
      expect(mergeNote(note, base, { markerSyntax: syntax }).content).toBe(note);
      // The writer's preference is irrelevant once the note has markers.
      const other = syntax === "html" ? "obsidian" : "html";
      const r = mergeNote(note, more, { markerSyntax: other });
      expect(r.added).toBe(1);
      expect(r.limitUpdated).toBe(true);
      expect(onlySyntax(r.content, syntax)).toBe(true);
      expect(r.content).toBe(renderNote(more, { markerSyntax: syntax }));
      expect(mergeNote(r.content, more, { markerSyntax: other }).content).toBe(r.content);
    });

    it(`${syntax}: CRLF notes and user edits are preserved`, () => {
      const note = renderNote(base, { markerSyntax: syntax }).replace(/\n/g, "\r\n").replace("# Emma", "# Emma\r\n\r\nMy summary.");
      const r = mergeNote(note, more);
      expect(r.added).toBe(1);
      expect(r.content).toContain("My summary.");
      expect(r.content.replace(/\r\n/g, "")).not.toContain("\n");
      expect(onlySyntax(r.content, syntax)).toBe(true);
      const { start, end } = syntax === "html" ? { start: BLOCK_START, end: BLOCK_END } : { start: OBSIDIAN_BLOCK_START, end: OBSIDIAN_BLOCK_END };
      expect(r.content.indexOf("A new one.")).toBeGreaterThan(r.content.indexOf(start));
      expect(r.content.indexOf("A new one.")).toBeLessThan(r.content.indexOf(end));
    });
  }

  it("a user note without markers takes the writer's syntax", () => {
    const r = mergeNote("My own Emma note.\n", base, { markerSyntax: "obsidian" });
    expect(r.content.startsWith("My own Emma note.\n\n%% highlights-hub:start %%\n")).toBe(true);
    expect(onlySyntax(r.content, "obsidian")).toBe(true);
    expect(onlySyntax(mergeNote("Mine.\n", base).content, "html")).toBe(true);
  });

  it("a note whose markers were hand-converted to the other syntax still merges cleanly", () => {
    const converted = toObsidian(renderNote(base));
    const r = mergeNote(converted, more);
    expect(r.added).toBe(1);
    expect(onlySyntax(r.content, "obsidian")).toBe(true);
  });
});
