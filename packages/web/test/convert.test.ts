import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { loadInlineSqlJs } from "@highlights-hub/core/host/sqljs";
import type { PdfJsLike } from "@highlights-hub/core";
import { convert, renderNotes, zipNotes, type InputFile, type Runtime } from "../src/convert";

const FIXTURES = fileURLToPath(new URL("../../../fixtures/", import.meta.url));
const nodeRuntime: Runtime = {
  sqlJs: () => loadInlineSqlJs(),
  pdfjs: async () => (await import("pdfjs-dist/legacy/build/pdf.mjs")) as unknown as PdfJsLike,
};

function allFixtures(): InputFile[] {
  const out: InputFile[] = [];
  const walk = (d: string) => {
    for (const n of readdirSync(d).sort()) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (!n.endsWith(".md")) out.push({ name: relative(FIXTURES, p), bytes: new Uint8Array(readFileSync(p)) });
    }
  };
  walk(FIXTURES);
  return out;
}

const text = (s: string) => new TextEncoder().encode(s);

describe("web converter pipeline", () => {
  it("converts every fixture, flags the PDF as beta, and zips one file per note", async () => {
    const files = allFixtures();
    const c = await convert(files, nodeRuntime);
    const failed = c.files.filter((f) => f.error);
    expect(failed.map((f) => f.name)).toEqual(["kindle-clippings/kindletools-malformed.txt"]);
    expect(c.usedBetaPdf).toBe(true);
    expect(c.notes.length).toBeGreaterThan(10);
    expect(new Set(c.notes.map((n) => n.fileName.toLowerCase())).size).toBe(c.notes.length);
    const unzipped = unzipSync(zipNotes(c.notes));
    expect(Object.keys(unzipped).length).toBe(c.notes.length);
    for (const n of c.notes) expect(strFromU8(unzipped[`Highlights/${n.fileName}`]!)).toBe(n.content);
  });

  it("converts a Readwise CSV export into one note per book with tags and the readwise source", async () => {
    const c = await convert(allFixtures().filter((f) => f.name.startsWith("readwise/")), nodeRuntime);
    expect(c.files.map((f) => [f.format, f.error])).toEqual([
      ["readwise-csv", undefined],
      ["readwise-csv", undefined],
    ]);
    expect(c.notes.map((n) => n.fileName)).toContain("Moby Dick - Herman Melville.md");
    expect(c.notes).toHaveLength(8);
    expect(c.highlights).toBe(14);
    const moby = c.notes.find((n) => n.fileName === "Moby Dick - Herman Melville.md")!.content;
    expect(moby).toContain('source: "readwise"');
    expect(moby).toContain("#favorite");
    expect(moby).toContain("<!-- highlights-hub:start -->");
  });

  it("accepts .csv in the file picker", async () => {
    const { ACCEPT } = await import("../src/convert");
    expect(ACCEPT.split(",")).toContain(".csv");
    expect(readFileSync(fileURLToPath(new URL("../index.html", import.meta.url)), "utf8")).toContain(".json,.csv\"");
  });

  it("zip output is deterministic", async () => {
    const c = await convert(allFixtures().filter((f) => f.name.endsWith(".txt")), nodeRuntime);
    expect(zipNotes(c.notes)).toEqual(zipNotes(c.notes));
  });

  it("reports unsupported files instead of failing the batch", async () => {
    const c = await convert([{ name: "photo.jpg", bytes: new Uint8Array([0xff, 0xd8, 0xff]) }, ...allFixtures().filter((f) => f.name.includes("krystofl"))], nodeRuntime);
    expect(c.files[0]).toMatchObject({ name: "photo.jpg", error: "Not a supported highlights export." });
    expect(c.notes).toHaveLength(1);
  });

  it("gives distinct books that share a file name distinct entries", () => {
    const mk = (author: string) => ({ book: { title: "Poems", author, source: "kobo" as const }, highlights: [{ text: author, hash: "000000000000000" + author.length }] });
    expect(renderNotes([mk("Emily Dickinson"), mk("Robert Frost"), mk("A. N. Other")], { fileNamePattern: "{{title}}" }).map((n) => n.fileName)).toEqual(["Poems.md", "Poems (2).md", "Poems (3).md"]);
  });

  it("keeps RTL and non-Latin titles in file names and content", async () => {
    const clip = "ספר הדקדוק (כהן, דנה)\n- Your Highlight on Location 10-11 | Added on Monday, March 6, 2017 7:15:00 AM\n\nשלום עולם — مرحبا بالعالم 👋\n==========\n";
    const c = await convert([{ name: "My Clippings.txt", bytes: text(clip) }], nodeRuntime);
    expect(c.notes[0]!.fileName).toBe("ספר הדקדוק - דנה כהן.md");
    expect(c.notes[0]!.content).toContain("> שלום עולם — مرحبا بالعالم 👋");
    const unzipped = unzipSync(zipNotes(c.notes));
    expect(Object.keys(unzipped)).toEqual(["Highlights/ספר הדקדוק - דנה כהן.md"]);
  });
});
