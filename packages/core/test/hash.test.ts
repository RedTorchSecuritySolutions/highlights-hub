import { describe, expect, it } from "vitest";
import { fnv1a64, highlightHash, normalizeAuthor, normalizeLocation, normalizeText } from "../src/index.js";

describe("fnv1a64", () => {
  it("matches the published FNV-1a 64-bit test vectors", () => {
    expect(fnv1a64("")).toBe("cbf29ce484222325");
    expect(fnv1a64("a")).toBe("af63dc4c8601ec8c");
    expect(fnv1a64("foobar")).toBe("85944171f73967e8");
  });
});

describe("normalisation", () => {
  it("folds case, whitespace, typographic quotes, dashes, soft hyphens and BOMs", () => {
    expect(normalizeText("\uFEFF  “Hello”\u00A0 —  it’s   ﬁne\u00AD\u200B ")).toBe('"hello" - it\'s fine');
  });

  it("treats 'Last, First' and 'First Last' as the same author", () => {
    expect(normalizeAuthor("Dawkins, Richard")).toBe(normalizeAuthor("Richard Dawkins"));
    expect(normalizeAuthor("Doe, John; Doe, Jane")).toBe(normalizeAuthor("Jane Doe; John Doe"));
  });

  it("reduces a location range to its start so the same highlight matches across formats", () => {
    expect(normalizeLocation("1406-1407")).toBe("1406");
    expect(normalizeLocation(" Location 1406 ")).toBe("1406");
    expect(normalizeLocation("/body/DocFragment[3]/body/p[4]/text().0")).toBe("/body/docfragment[3]/body/p[4]/text().0");
    expect(normalizeLocation(undefined)).toBe("");
  });
});

describe("highlightHash", () => {
  const book = { title: "The Selfish Gene", author: "Richard Dawkins" };

  it("is stable for the same input and 16 hex chars long", () => {
    const a = highlightHash(book, "Perhaps consciousness arises", "1406-1407");
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(highlightHash(book, "Perhaps consciousness arises", "1406-1407")).toBe(a);
  });

  it("ignores cosmetic differences between exports (author order, quotes, spacing, range end)", () => {
    const a = highlightHash(book, "It’s  a “gene” machine", "1406-1407");
    const b = highlightHash({ title: " the selfish gene ", author: "Dawkins, Richard" }, "It's a \"gene\" machine", "1406");
    expect(b).toBe(a);
  });

  it("changes when book, text or location change", () => {
    const a = highlightHash(book, "text", "10");
    expect(highlightHash({ ...book, title: "Other" }, "text", "10")).not.toBe(a);
    expect(highlightHash(book, "text2", "10")).not.toBe(a);
    expect(highlightHash(book, "text", "11")).not.toBe(a);
  });
});
