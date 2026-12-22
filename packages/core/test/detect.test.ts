import { describe, expect, it } from "vitest";
import { detectFormat, parseAny } from "../src/index.js";
import { fixtureBytes } from "./helpers.js";

const cases: [string, string][] = [
  ["kindle-clippings/synthetic-en-edge-cases.txt", "kindle-clippings"],
  ["kindle-html/krystofl-example_notebook.html", "kindle-html"],
  ["kindle-pdf/synthetic-kindle-notebook.pdf", "kindle-pdf"],
  ["kobo/synthetic-KoboReader.sqlite", "kobo"],
  ["koreader/synthetic-2024-metadata.epub.lua", "koreader-lua"],
  ["koreader/kindleclip-sample-koreader-export.json", "koreader-json"],
  ["readwise/synthetic-readwise-export.csv", "readwise-csv"],
  ["readwise/synthetic-readwise-export-10-columns.csv", "readwise-csv"],
];

describe("detectFormat / parseAny", () => {
  it.each(cases)("detects %s as %s from content, regardless of file name", (rel, kind) => {
    expect(detectFormat("upload.bin", fixtureBytes(rel))).toBe(kind);
  });

  it("returns undefined for unknown content", () => {
    expect(detectFormat("x.txt", new TextEncoder().encode("hello world"))).toBeUndefined();
  });

  it.each(cases)("parseAny(%s) yields at least one book", async (rel) => {
    const r = await parseAny(rel.split("/").pop()!, fixtureBytes(rel));
    expect(r.books.length).toBeGreaterThan(0);
    expect(r.books.every((b) => b.highlights.every((h) => /^[0-9a-f]{16}$/.test(h.hash)))).toBe(true);
  });
});
