/**
 * Plan day 10 hardening: large libraries, malformed input (seeded fuzzing),
 * Unicode / RTL text, duplicate books.
 */
import { describe, expect, it } from "vitest";
import initSqlJs from "sql.js";
import {
  adoptKindlePluginNote,
  combineBooks,
  detectFormat,
  highlightHash,
  mergeNote,
  parseAny,
  parseKindleClippings,
  parseKindleHtml,
  parseKOReaderJson,
  parseKoboSqlite,
  parseLuaData,
  parseReadwiseCsv,
  renderFileName,
  renderNote,
  toYamlFrontmatter,
  type BookHighlights,
} from "../src/index.js";
import { fixtureBytes, fixtureText } from "./helpers.js";

/** Deterministic PRNG (mulberry32) so fuzz failures are reproducible. */
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const enc = new TextEncoder();
const clipping = (title: string, author: string, loc: number, text: string, minute = 0) =>
  `${title} (${author})\n- Your Highlight on page ${Math.floor(loc / 15) + 1} | Location ${loc}-${loc + 2} | Added on Monday, March 6, 2017 7:${String(minute % 60).padStart(2, "0")}:00 AM\n\n${text}\n==========\n`;

const elapsed = (t0: number) => performance.now() - t0;

describe("large libraries (5k+ highlights)", () => {
  // 6,000 highlights: one 5,000-highlight book plus 50 books of 20.
  const parts: string[] = [];
  for (let i = 0; i < 5000; i++) parts.push(clipping("The Big Book", "Writer, Prolific", 10 + i * 7, `Big book passage number ${i}, with some words to make it realistic.`, i));
  for (let b = 0; b < 50; b++) for (let i = 0; i < 20; i++) parts.push(clipping(`Small Book ${b}`, `Author ${b}`, 100 + i * 11, `Small book ${b} passage ${i}.`, i));
  const big = parts.join("");

  it("parses 6,000 clippings in under 5 s and keeps every highlight", () => {
    const t0 = performance.now();
    const r = parseKindleClippings(big);
    const ms = elapsed(t0);
    expect(r.books).toHaveLength(51);
    expect(r.books.reduce((n, b) => n + b.highlights.length, 0)).toBe(6000);
    expect(new Set(r.books.flatMap((b) => b.highlights.map((h) => h.hash))).size).toBe(6000);
    expect(ms).toBeLessThan(5000);
  });

  it("renders, re-merges idempotently, and appends 1 new entry to a 5,000-entry note quickly", () => {
    const book = parseKindleClippings(big).books[0]!;
    let t0 = performance.now();
    const note = renderNote(book);
    expect(elapsed(t0)).toBeLessThan(3000);
    t0 = performance.now();
    expect(mergeNote(note, book).content).toBe(note);
    expect(elapsed(t0)).toBeLessThan(3000);
    const extra = parseKindleClippings(clipping("The Big Book", "Writer, Prolific", 999999, "One more.")).books[0]!;
    const r = mergeNote(note, { ...book, highlights: [...book.highlights, ...extra.highlights] });
    expect(r.added).toBe(1);
    expect(r.content.length).toBeGreaterThan(note.length);
    expect(r.content.startsWith(note.slice(0, note.indexOf("<!-- highlights-hub:end -->")))).toBe(true);
  });

  it("combines 6,000 highlights from two overlapping sources in under 3 s", () => {
    const a = parseKindleClippings(big);
    const t0 = performance.now();
    const books = combineBooks([a, a]);
    expect(elapsed(t0)).toBeLessThan(3000);
    expect(books.reduce((n, b) => n + b.highlights.length, 0)).toBe(6000);
  });

  it("parses a 5,000-entry Kindle notebook HTML and KOReader JSON", () => {
    const html = `<html><body><div class="bookTitle">Huge</div><div class="authors">Someone</div>${Array.from({ length: 5000 }, (_, i) => `<div class="noteHeading">Highlight (<span class="highlight_yellow">yellow</span>) - Location ${i + 1}</div><div class="noteText">Passage ${i} &amp; more</div>`).join("")}</body></html>`;
    let t0 = performance.now();
    expect(parseKindleHtml(html).books[0]!.highlights).toHaveLength(5000);
    expect(elapsed(t0)).toBeLessThan(5000);
    const json = JSON.stringify({ title: "Huge", author: "Someone", entries: Array.from({ length: 5000 }, (_, i) => ({ text: `Passage ${i % 2500}`, chapter: `Ch ${i % 10}`, page: i, time: 1700000000 + i })) });
    t0 = performance.now();
    const k = parseKOReaderJson(json).books[0]!;
    expect(k.highlights).toHaveLength(5000);
    expect(new Set(k.highlights.map((h) => h.hash)).size).toBe(5000); // repeated text, occurrence index keeps them apart
    expect(elapsed(t0)).toBeLessThan(5000);
  });

  it("parses a 5,000-row Kobo database", async () => {
    const SQL = await initSqlJs();
    const db = new SQL.Database();
    db.run("CREATE TABLE content (ContentID TEXT, ContentType INTEGER, Title TEXT, Attribution TEXT, VolumeIndex INTEGER)");
    db.run("CREATE TABLE Bookmark (BookmarkID TEXT, VolumeID TEXT, ContentID TEXT, StartContainerPath TEXT, StartOffset INTEGER, Text TEXT, Annotation TEXT, DateCreated TEXT, ChapterProgress REAL, Type TEXT, Hidden TEXT)");
    db.run("INSERT INTO content VALUES ('vol', 6, 'Kobo Huge', 'Someone', 0), ('vol!ch1', 9, 'Chapter 1', NULL, 1)");
    db.run("BEGIN");
    const st = db.prepare("INSERT INTO Bookmark VALUES (?, 'vol', 'vol!ch1', ?, 0, ?, NULL, '2024-01-01T10:00:00', ?, 'highlight', 'false')");
    for (let i = 0; i < 5000; i++) st.run([`b${i}`, `span#kobo\\.1\\.${i}`, `Kobo passage ${i}`, i / 5000]);
    st.free();
    db.run("COMMIT");
    const bytes = db.export();
    const t0 = performance.now();
    const r = await parseKoboSqlite(bytes, { sqlJs: SQL });
    expect(r.books[0]!.highlights).toHaveLength(5000);
    expect(elapsed(t0)).toBeLessThan(10000);
  });
});

describe("malformed input (seeded fuzzing)", () => {
  const textFixtures = [
    "kindle-clippings/synthetic-en-edge-cases.txt",
    "kindle-clippings/kindletools-sample-es.txt",
    "kindle-clippings/synthetic-ja.txt",
    "kindle-html/krystofl-example_notebook.html",
    "kindle-html/synthetic-new-markup-h3.html",
    "koreader/synthetic-2024-metadata.epub.lua",
    "koreader/synthetic-legacy-metadata.pdf.lua",
    "koreader/kindleclip-sample-koreader-export.json",
    "readwise/synthetic-readwise-export.csv",
  ];

  function mutate(src: Uint8Array, rand: () => number): Uint8Array {
    const b = Array.from(src);
    const ops = 1 + Math.floor(rand() * 8);
    for (let k = 0; k < ops; k++) {
      const op = Math.floor(rand() * 6);
      const at = Math.floor(rand() * Math.max(1, b.length));
      if (op === 0) b[at] = Math.floor(rand() * 256); // byte flip
      else if (op === 1) b.splice(at, Math.floor(rand() * 64)); // delete run
      else if (op === 2) b.splice(at, 0, ...Array.from({ length: Math.floor(rand() * 32) }, () => Math.floor(rand() * 256))); // insert garbage
      else if (op === 3) b.length = at; // truncate
      else if (op === 4) b.splice(at, 0, ...b.slice(Math.floor(rand() * b.length), Math.floor(rand() * b.length))); // duplicate a slice
      else b.splice(at, 0, ...Array.from(enc.encode(["==========\n", "{", "}", "<div class='noteText'>", "\"entries\":", "\\", "\u202E", "\uFEFF", "\r"][Math.floor(rand() * 9)]!)));
    }
    return new Uint8Array(b);
  }

  it("450 mutated text exports: every parse resolves or throws an Error, quickly", async () => {
    const rand = rng(20261213);
    let ok = 0;
    let rejected = 0;
    for (const f of textFixtures) {
      const base = fixtureBytes(f);
      for (let i = 0; i < 50; i++) {
        const input = mutate(base, rand);
        const t0 = performance.now();
        try {
          const r = await parseAny(f, input);
          expect(Array.isArray(r.books)).toBe(true);
          for (const b of r.books) for (const h of b.highlights) expect(h.hash).toMatch(/^[0-9a-f]{16}$/);
          renderNote(r.books[0] ?? { book: { title: "x", author: "", source: "kobo" }, highlights: [] });
          ok++;
        } catch (e) {
          expect(e, `${f} #${i}`).toBeInstanceOf(Error);
          rejected++;
        }
        expect(elapsed(t0), `${f} #${i}`).toBeLessThan(2000);
      }
    }
    expect(ok + rejected).toBe(textFixtures.length * 50);
    expect(ok).toBeGreaterThan(100); // most mutations still parse something
  });

  it("mutated SQLite and PDF files fail cleanly", async () => {
    const rand = rng(7);
    for (const f of ["kobo/synthetic-KoboReader.sqlite", "kindle-pdf/synthetic-kindle-notebook.pdf"]) {
      const base = fixtureBytes(f);
      for (let i = 0; i < 12; i++) {
        const input = mutate(base, rand);
        try {
          await parseAny(f, input);
        } catch (e) {
          expect(e, `${f} #${i}`).toBeInstanceOf(Error);
        }
      }
    }
  });

  it("random garbage is rejected as unrecognised", async () => {
    const rand = rng(99);
    for (let i = 0; i < 50; i++) {
      const bytes = new Uint8Array(Array.from({ length: 1 + Math.floor(rand() * 4096) }, () => Math.floor(rand() * 256)));
      expect(detectFormat("x.bin", bytes)).toBeUndefined();
      await expect(parseAny("x.bin", bytes)).rejects.toThrow(/Unrecognised/);
    }
  });

  it("pathological Lua input is rejected, not executed or stack-overflowed", () => {
    expect(() => parseLuaData(`return ${"{".repeat(100000)}${"}".repeat(100000)}`)).toThrow(Error);
    expect(() => parseLuaData("return { a = os.execute('x') }")).toThrow(Error);
    expect(() => parseLuaData('return { ["s"] = "unterminated }')).toThrow(Error);
  });

  it("empty and whitespace-only files do not crash", async () => {
    for (const s of ["", " ", "\n\n", "\uFEFF", "==========\n"]) await expect(parseAny("My Clippings.txt", enc.encode(s))).rejects.toThrow(Error);
    expect(parseKindleClippings("").books).toEqual([]);
    expect(() => parseKindleHtml("")).toThrow(/Not a Kindle notebook/);
  });
});

describe("Unicode and right-to-left text", () => {
  it("NFC and NFD forms of the same highlight hash identically", () => {
    const nfc = "Café crème, naïve résumé".normalize("NFC");
    const nfd = nfc.normalize("NFD");
    expect(nfc).not.toBe(nfd);
    expect(highlightHash({ title: "Émile", author: "Zoë" }, nfc, "10")).toBe(highlightHash({ title: "Émile".normalize("NFD"), author: "Zoë".normalize("NFD") }, nfd, "10"));
  });

  it("Hebrew, Arabic, CJK and emoji survive parse → render unchanged", () => {
    const r = parseKindleClippings(
      clipping("ספר הדקדוק", "כהן, דנה", 10, "שלום עולם, זה משפט בעברית.") +
        clipping("كتاب الحكمة", "ابن رشد", 20, "مرحبا بالعالم، هذه جملة عربية.") +
        clipping("吾輩は猫である", "夏目漱石", 30, "吾輩は猫である。名前はまだ無い。") +
        clipping("Emoji 📚", "Doe, Jane", 40, "Family: 👨‍👩‍👧‍👦, flag: 🇮🇱, skin tone: 👋🏽"),
    );
    expect(r.books.map((b) => b.book.title)).toEqual(["ספר הדקדוק", "كتاب الحكمة", "吾輩は猫である", "Emoji 📚"]);
    const notes = r.books.map((b) => renderNote(b));
    expect(notes[0]).toContain("> שלום עולם, זה משפט בעברית.");
    expect(notes[0]).toContain("by דנה כהן"); // "Last, First" flip works for RTL names too
    expect(notes[1]).toContain("> مرحبا بالعالم، هذه جملة عربية.");
    expect(notes[3]).toContain("👨‍👩‍👧‍👦");
  });

  it("file names never contain bidi override controls, lone surrogates or Windows-reserved names", () => {
    const evil = renderFileName({ title: "invoice\u202Eexe.md", author: "", source: "kobo" }, "{{title}}");
    expect(evil).not.toMatch(/[\u202A-\u202E\u2066-\u2069\u200E\u200F]/);
    const long = renderFileName({ title: "📚".repeat(200), author: "", source: "kobo" }, "{{title}}");
    expect(long.endsWith(".md")).toBe(true);
    expect(long).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
    for (const name of ["CON", "nul", "COM1", "Lpt9", "aux"]) expect(renderFileName({ title: name, author: "", source: "kobo" }, "{{title}}")).toBe(`${name}_.md`);
    expect(renderFileName({ title: "Console", author: "", source: "kobo" }, "{{title}}")).toBe("Console.md");
  });

  it("frontmatter escapes YAML line separators and control characters", () => {
    const fm = toYamlFrontmatter({ title: "a\u2028b\u2029c\u0085d\u0007e" });
    expect(fm).toBe('---\ntitle: "a\\u2028b\\u2029c\\u0085d\\u0007e"\n---\n');
    expect(JSON.parse(fm.split("\n")[1]!.slice("title: ".length))).toBe("a\u2028b\u2029c\u0085d\u0007e");
  });

  it("zero-width and soft-hyphen differences do not create duplicates", () => {
    const a = parseKindleClippings(clipping("Book", "A", 10, "co\u00ADoperate with\u200B care"));
    const b = parseKindleClippings(clipping("Book", "A", 10, "cooperate with care"));
    expect(a.books[0]!.highlights[0]!.hash).toBe(b.books[0]!.highlights[0]!.hash);
  });
});

describe("duplicate books", () => {
  it("title/author spelling variants within one export merge into one book", () => {
    const r = parseKindleClippings(clipping("Pride and Prejudice", "Austen, Jane", 10, "One.") + clipping("Pride  and prejudice", "Austen, Jane", 20, "Two."));
    const books = combineBooks([r, parseKindleClippings(clipping("PRIDE AND PREJUDICE", "Jane Austen", 30, "Three."))]);
    expect(books).toHaveLength(1);
    expect(books[0]!.highlights.map((h) => h.text)).toEqual(["One.", "Two.", "Three."]);
  });

  it("same title, different authors stay separate books", () => {
    const books = combineBooks([parseKindleClippings(clipping("Poems", "Dickinson, Emily", 1, "Hope.") + clipping("Poems", "Frost, Robert", 1, "Roads."))]);
    expect(books.map((b) => b.book.author)).toEqual(["Dickinson, Emily", "Frost, Robert"]);
  });

  it("importing the same file twice in one batch adds nothing twice", () => {
    const r = parseKindleClippings(clipping("Book", "A", 10, "Once."));
    const books = combineBooks([r, r, r]);
    expect(books[0]!.highlights).toHaveLength(1);
    const note = renderNote(books[0] as BookHighlights);
    expect(note.match(/Once\./g)).toHaveLength(1);
  });
});

describe("switching from Readwise and the Kindle plugin", () => {
  it("parses a 20,000-row Readwise CSV (multi-line quoted fields) in under 5 s", () => {
    const rows = ["Highlight,Book Title,Book Author,Amazon Book ID,Note,Color,Tags,Location Type,Location,Highlighted at,Document tags"];
    for (let i = 0; i < 20_000; i++) {
      rows.push(`"Passage ${i}, with ""quotes""\nand a second line.",Book ${i % 200},Author ${i % 200},,${i % 7 ? "" : '"a note, with a comma"'},yellow,${i % 5 ? "" : '"t1,t2"'},location,${i},2020-01-01 00:00:00+00:00,doc`);
    }
    const t0 = performance.now();
    const r = parseReadwiseCsv(rows.join("\r\n"));
    expect(elapsed(t0)).toBeLessThan(5000);
    expect(r.books).toHaveLength(200);
    expect(r.books.reduce((n, b) => n + b.highlights.length, 0)).toBe(20_000);
    expect(r.books[0]!.highlights[0]!.text).toBe('Passage 0, with "quotes"\nand a second line.');
  });

  it("adopts a 2,000-highlight Kindle plugin note quickly", () => {
    const head = "---\nkindle-sync:\n  bookId: '1'\n  title: Big\n  author: A\n  highlightsCount: 2000\n---\n# Big\n## Metadata\n* Author: [[A]]\n\n## Highlights\n";
    const body = Array.from({ length: 2000 }, (_, i) => `Text ${i}. — location: [${i}]() ^ref-${i}\n\n---`).join("\n");
    const t0 = performance.now();
    const r = adoptKindlePluginNote(head + body + "\n");
    expect(elapsed(t0)).toBeLessThan(2000);
    expect(r.highlights).toHaveLength(2000);
  });

  it("300 mutated Kindle plugin notes: adoption never throws and only ever inserts marker lines", () => {
    const rand = rng(20261222);
    const strip = (s: string) => s.replace(/^<!-- (highlights-hub:(start|end)|hh-book:[0-9a-f]{16}|hh:[0-9a-f]{16} t:[0-9a-f]{16} s:adopted) -->\r?\n/gm, "");
    const notes = ["kindle-plugin/Melville-Moby Dick.md", "kindle-plugin/Austen-Pride and Prejudice.md", "kindle-plugin/Shelley-Frankenstein.md"].map(fixtureText);
    const pieces = ["\n---\n", " ^ref-123", " — location: [5]()", "\n## Highlights\n", "kindle-sync:", "<!-- highlights-hub:start -->", "\r\n", "'", ">-\n  "];
    let adopted = 0;
    for (let i = 0; i < 300; i++) {
      const base = notes[i % notes.length]!;
      let s = base;
      for (let k = 0, n = 1 + Math.floor(rand() * 4); k < n; k++) {
        const at = Math.floor(rand() * s.length);
        const op = Math.floor(rand() * 3);
        if (op === 0) s = s.slice(0, at) + s.slice(at + Math.floor(rand() * 40));
        else if (op === 1) s = s.slice(0, at) + pieces[Math.floor(rand() * pieces.length)] + s.slice(at);
        else s = s.slice(0, at) + String.fromCharCode(Math.floor(rand() * 0x3000)) + s.slice(at);
      }
      const r = adoptKindlePluginNote(s);
      if (r.status === "adoptable") {
        adopted++;
        // Only marker lines are added (plus a final line break when the note ended on the last "---").
        expect(strip(r.content).replace(/\r?\n$/, ""), `#${i}`).toBe(s.replace(/\r?\n$/, ""));
        expect(adoptKindlePluginNote(r.content).status, `#${i}`).toBe("already-adopted");
      } else expect(r.content, `#${i}`).toBe(s);
    }
    expect(adopted).toBeGreaterThan(50);
  });
});
