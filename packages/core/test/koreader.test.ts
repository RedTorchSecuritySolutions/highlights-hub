import { describe, expect, it } from "vitest";
import { highlightHash, parseKOReaderJson, parseKOReaderLua, parseLuaData } from "../src/index.js";
import { fixtureText } from "./helpers.js";

describe("Lua data parser", () => {
  it("reads strings with every escape form, long brackets, numbers, booleans and comments", () => {
    const v = parseLuaData(String.raw`-- header
      return {
        ["a"] = "q\"uote\n\t\\ \65\066\x43 \u{1F600} \226\128\148",
        b = 'single \'q\'',
        c = [==[long ]] string]==],
        d = -12.5e1, e = 0x1F, f = true, g = false, h = nil,
        --[[ block
        comment ]]
        [10] = "ten"; [1] = "one",
        "positional",
        cont = "x\
y",
        z = "a\z
             b",
      }`) as Record<string, unknown>;
    expect(v["a"]).toBe('q"uote\n\t\\ ABC \u{1F600} \u2014');
    expect(v["b"]).toBe("single 'q'");
    expect(v["c"]).toBe("long ]] string");
    expect(v["d"]).toBe(-125);
    expect(v["e"]).toBe(31);
    expect(v["f"]).toBe(true);
    expect(v["g"]).toBe(false);
    expect("h" in v).toBe(false);
    expect(v["10"]).toBe("ten");
    expect(v["1"]).toBe("positional"); // positional entries take the next array slot, as in Lua (overrides [1])
    expect(v["cont"]).toBe("x\ny");
    expect(v["z"]).toBe("ab");
  });

  it("rejects code (function calls) instead of running it", () => {
    expect(() => parseLuaData('return { a = os.execute("rm -rf /") }')).toThrow();
  });
});

describe("KOReader metadata.lua: 2024+ 'annotations' format (synthetic)", () => {
  const r = parseKOReaderLua(fixtureText("koreader/synthetic-2024-metadata.epub.lua"));
  const b = r.books[0]!;

  it("reads doc_props, skips bookmarks, keeps colour, note, chapter, page and date", () => {
    expect(b.book).toEqual({ title: "Frankenstein; Or, The Modern Prometheus", author: "Mary Wollstonecraft Shelley", source: "koreader" });
    expect(b.highlights).toHaveLength(3);
    expect(b.highlights[0]).toMatchObject({
      color: "yellow",
      note: "Walton's ambition mirrors Victor's.",
      chapter: "Letter 1",
      page: "12",
      date: "2024-08-03T21:14:05",
    });
    expect(b.highlights[2]!.text).toBe('"How can I describe my emotions at this catastrophe" — he asked.\nSecond paragraph of the same highlight.');
  });

  it("hash ignores page numbers (they change with font size) and uses the chapter", () => {
    const h = b.highlights[1]!;
    expect(h.hash).toBe(highlightHash(b.book, h.text, "Chapter 5"));
  });
});

describe("KOReader metadata.lua: legacy 'highlight' + 'bookmarks' format, PDF positions (synthetic)", () => {
  const r = parseKOReaderLua(fixtureText("koreader/synthetic-legacy-metadata.pdf.lua"));
  const b = r.books[0]!;

  it("prefers custom_props title, joins notes from bookmarks, ignores auto-generated bookmark text", () => {
    expect(b.book.title).toBe("Moby Dick; Or, The Whale");
    expect(b.book.author).toBe("Herman Melville");
    expect(b.highlights.map((h) => h.text)).toEqual([
      "Call me Ishmael.",
      "Whenever I find myself growing grim about the mouth; whenever it is a damp, drizzly November in my soul",
    ]);
    expect(b.highlights[0]!.note).toBe("The narrator introduces himself.");
    expect(b.highlights[1]!.note).toBeUndefined();
    expect(b.highlights[0]!.page).toBe("3");
  });

  it("falls back to the file name when there is no title anywhere", () => {
    const r2 = parseKOReaderLua(`return { ["doc_path"] = "/books/Some Book.epub", ["annotations"] = { [1] = { ["text"] = "x", ["pos0"] = "a", ["drawer"] = "lighten" } } }`);
    expect(r2.books[0]!.book.title).toBe("Some Book");
  });
});

describe("KOReader JSON export", () => {
  it("multi-document export (kindleclip sample, public)", () => {
    const r = parseKOReaderJson(fixtureText("koreader/kindleclip-sample-koreader-export.json"));
    expect(r.books.map((b) => [b.book.title, b.book.author, b.highlights.length])).toEqual([
      ["Meditations", "Gregory Hays", 2],
      ["Project Hail Mary", "Andy Weir", 2],
    ]);
    const m = r.books[0]!.highlights[1]!;
    expect(m).toMatchObject({ note: "Marcus quoting his teacher. Fits the honesty thread.", chapter: "Book XII", page: "53" });
    expect(m.date).toBe(new Date(1757200000 * 1000).toISOString().slice(0, 19));
  });

  it("single-document export (synthetic) with colours and multi-line notes", () => {
    const r = parseKOReaderJson(fixtureText("koreader/synthetic-single-export.json"));
    const b = r.books[0]!;
    expect(b.book).toEqual({ title: "Pride and Prejudice", author: "Jane Austen", source: "koreader" });
    expect(b.highlights.map((h) => h.color)).toEqual(["yellow", "green"]);
    expect(b.highlights[1]!.note).toBe("Charlotte's pragmatism.\nCompare with Elizabeth.");
  });

  it("JSON and metadata.lua give the same hash for the same highlight", () => {
    const json = parseKOReaderJson(JSON.stringify({ title: "T", author: "A", entries: [{ text: "Same words.", chapter: "Ch 1", page: 3, time: 1 }] }));
    const lua = parseKOReaderLua(`return { ["doc_props"] = { ["title"] = "T", ["authors"] = "A" }, ["annotations"] = { [1] = { ["text"] = "Same words.", ["chapter"] = "Ch 1", ["pageno"] = 9, ["pos0"] = "/x", ["drawer"] = "lighten" } } }`);
    expect(json.books[0]!.highlights[0]!.hash).toBe(lua.books[0]!.highlights[0]!.hash);
  });
});
