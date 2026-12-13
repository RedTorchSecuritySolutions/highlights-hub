// Generates fixtures/kobo/synthetic-KoboReader.sqlite (SYNTHETIC).
// Schema: the Bookmark table is the full column list reported from a real device
// (see fixtures/SOURCES.md); `content` is a subset of the real columns that the
// parser reads. Text is from public-domain books. Run: node scripts/make-kobo-fixture.mjs
import initSqlJs from "sql.js";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SQL = await initSqlJs();
const db = new SQL.Database();

db.run(`
CREATE TABLE content (
  ContentID TEXT NOT NULL, ContentType TEXT NOT NULL, MimeType TEXT NOT NULL,
  BookID TEXT, BookTitle TEXT, Title TEXT, Attribution TEXT, Language TEXT,
  VolumeIndex INTEGER DEFAULT -1, ___UserID TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (ContentID)
);
CREATE TABLE Bookmark (
  BookmarkID TEXT NOT NULL, VolumeID TEXT NOT NULL, ContentID TEXT NOT NULL,
  StartContainerPath TEXT NOT NULL, StartContainerChildIndex INTEGER NOT NULL, StartOffset INTEGER NOT NULL,
  EndContainerPath TEXT NOT NULL, EndContainerChildIndex INTEGER NOT NULL, EndOffset INTEGER NOT NULL,
  Text TEXT, Annotation TEXT, ExtraAnnotationData BLOB, DateCreated TEXT,
  ChapterProgress REAL NOT NULL DEFAULT 0, Hidden BOOL NOT NULL DEFAULT 0, Version TEXT, DateModified TEXT,
  Creator TEXT, UUID TEXT, UserID TEXT, SyncTime TEXT, Published BIT default false, ContextString TEXT, Type TEXT,
  Color INTEGER,
  PRIMARY KEY (BookmarkID)
);
CREATE INDEX bookmark_content ON bookmark(ContentID);
CREATE INDEX bookmark_volume ON bookmark(VolumeID);
`);

// Sideloaded EPUB: chapters are ContentType 9 with "<volume>#(n)<path>" ids.
const vol1 = "file:///mnt/onboard/Austen, Jane/Pride and Prejudice - Jane Austen.epub";
db.run("INSERT INTO content VALUES (?,?,?,?,?,?,?,?,?,?)", [vol1, "6", "application/epub+zip", null, null, "Pride and Prejudice", "Jane Austen", "en", -1, "adobe_user"]);
db.run("INSERT INTO content VALUES (?,?,?,?,?,?,?,?,?,?)", [`${vol1}#(1)OEBPS/chapter01.xhtml`, "9", "application/xhtml+xml", vol1, "Pride and Prejudice", "Chapter 1", null, null, 1, "adobe_user"]);
db.run("INSERT INTO content VALUES (?,?,?,?,?,?,?,?,?,?)", [`${vol1}#(6)OEBPS/chapter06.xhtml`, "9", "application/xhtml+xml", vol1, "Pride and Prejudice", "Chapter 6", null, null, 6, "adobe_user"]);

// Store KEPUB: volume id is a UUID; chapters are ContentType 899.
const vol2 = "9f1f6d2a-2b7c-4c55-9d0e-6d1a7e3b5c41";
db.run("INSERT INTO content VALUES (?,?,?,?,?,?,?,?,?,?)", [vol2, "6", "application/x-kobo-epub+zip", null, null, "Moby Dick; Or, The Whale", "Herman Melville", "en", -1, "kobo_user"]);
db.run("INSERT INTO content VALUES (?,?,?,?,?,?,?,?,?,?)", [`${vol2}!OEBPS!Text/chapter001.xhtml-1`, "899", "application/xhtml+xml", vol2, "Moby Dick; Or, The Whale", "CHAPTER 1. Loomings.", null, null, 3, "kobo_user"]);

const bm = (id, volume, contentId, start, text, annotation, created, progress, type, opts = {}) =>
  db.run(
    `INSERT INTO Bookmark (BookmarkID, VolumeID, ContentID, StartContainerPath, StartContainerChildIndex, StartOffset,
      EndContainerPath, EndContainerChildIndex, EndOffset, Text, Annotation, DateCreated, ChapterProgress, Hidden, UserID, Type, Color)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [id, volume, contentId, start, -99, 0, start.replace(/:\d+\)$/, ":999)"), -99, 0, text, annotation, created, progress, opts.hidden ?? "false", "user-1", type, opts.color ?? null],
  );

// Inserted out of reading order on purpose (DateCreated order != book order).
bm("b-0002", vol1, `${vol1}#(6)OEBPS/chapter06.xhtml`, "OEBPS/chapter06.xhtml#point(/1/4/2/18/1:0)",
  "Happiness in marriage is entirely a matter of chance.", "Charlotte's view.\nCompare Elizabeth.", "2023-05-02T20:11:09.000", 0.42, "note", { color: 2 });
bm("b-0001", vol1, `${vol1}#(1)OEBPS/chapter01.xhtml`, "OEBPS/chapter01.xhtml#point(/1/4/2/2/1:0)",
  "It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.", null, "2023-05-01T19:00:00.123", 0.01, "highlight", { color: 0 });
bm("b-0003", vol1, `${vol1}#(1)OEBPS/chapter01.xhtml`, "OEBPS/chapter01.xhtml#point(/1/4/2/30/1:0)",
  null, null, "2023-05-01T19:30:00.000", 0.5, "dogear");
bm("b-0004", vol1, `${vol1}#(1)OEBPS/chapter01.xhtml`, "OEBPS/chapter01.xhtml#point(/1/4/2/12/1:5)",
  "A deleted highlight that should not appear.", null, "2023-05-01T19:10:00.000", 0.2, "highlight", { hidden: "true" });
bm("b-0005", vol2, `${vol2}!OEBPS!Text/chapter001.xhtml`, "span#kobo\\.1\\.1",
  "  Call me Ishmael.  ", "", "2024-01-15T08:00:00Z", 0.0, "highlight");
bm("b-0006", vol2, `${vol2}!OEBPS!Text/chapter001.xhtml`, "span#kobo\\.3\\.2",
  "Whenever I find myself growing grim about the mouth;\nwhenever it is a damp, drizzly November in my soul", null, "2024-01-15T08:05:00Z", 0.1, "highlight");

const out = join(root, "fixtures", "kobo", "synthetic-KoboReader.sqlite");
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, Buffer.from(db.export()));
console.log("wrote", out);
