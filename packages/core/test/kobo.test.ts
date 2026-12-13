import { describe, expect, it } from "vitest";
import { highlightHash, parseKoboSqlite } from "../src/index.js";
import { fixtureBytes } from "./helpers.js";

describe("Kobo KoboReader.sqlite (synthetic DB with the device Bookmark schema)", async () => {
  const r = await parseKoboSqlite(fixtureBytes("kobo/synthetic-KoboReader.sqlite"));

  it("groups by volume with title and author from the content table", () => {
    expect(r.books.map((b) => b.book)).toEqual([
      { title: "Pride and Prejudice", author: "Jane Austen", source: "kobo" },
      { title: "Moby Dick; Or, The Whale", author: "Herman Melville", source: "kobo" },
    ]);
  });

  it("orders by chapter then progress, drops dogears and hidden (deleted) rows", () => {
    const pp = r.books[0]!.highlights;
    expect(pp.map((h) => h.text.slice(0, 20))).toEqual(["It is a truth univer", "Happiness in marriag"]);
    expect(pp.map((h) => h.chapter)).toEqual(["Chapter 1", "Chapter 6"]);
  });

  it("reads annotation as note, DateCreated as date, colour index, and trims text", () => {
    const pp = r.books[0]!.highlights;
    expect(pp[1]).toMatchObject({ note: "Charlotte's view.\nCompare Elizabeth.", date: "2023-05-02T20:11:09", color: "blue" });
    expect(pp[0]!.color).toBe("yellow");
    const moby = r.books[1]!.highlights;
    expect(moby[0]).toMatchObject({ text: "Call me Ishmael.", chapter: "CHAPTER 1. Loomings.", date: "2024-01-15T08:00:00" });
    expect(moby[0]!.note).toBeUndefined();
    expect(moby[1]!.text).toContain("\n");
  });

  it("hash anchors on the container path, so it survives re-import", async () => {
    const again = await parseKoboSqlite(fixtureBytes("kobo/synthetic-KoboReader.sqlite"));
    expect(again.books.flatMap((b) => b.highlights.map((h) => h.hash))).toEqual(r.books.flatMap((b) => b.highlights.map((h) => h.hash)));
    const h = r.books[1]!.highlights[0]!;
    expect(h.hash).toBe(highlightHash(r.books[1]!.book, "Call me Ishmael.", "span#kobo\\.1\\.1"));
  });

  it("rejects a file that is not a Kobo database", async () => {
    await expect(parseKoboSqlite(new TextEncoder().encode("not sqlite"))).rejects.toThrow();
  });
});
