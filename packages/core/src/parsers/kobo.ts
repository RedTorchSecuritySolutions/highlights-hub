/**
 * Kobo KoboReader.sqlite parser (sql.js / WASM, runs in Node, Obsidian and browsers).
 *
 * Reads Bookmark rows of Type highlight/note (dogear and markup are skipped,
 * Hidden='true' rows are deleted highlights) joined to the volume row
 * (content.ContentType = 6) for title/author and to the chapter row for the
 * chapter title. Rows are ordered by chapter VolumeIndex then ChapterProgress.
 *
 * Colour: newer colour devices store an integer `Bookmark.Color`. The mapping
 * below (0 yellow, 1 pink, 2 blue, 3 green) is UNVERIFIED against a real device.
 */
import type { Database, SqlJsStatic } from "sql.js";
import { highlightHash } from "../hash.js";
import type { Highlight, ParseResult, ParseWarning } from "../model.js";
import { BookCollector, cleanMultiline, compact } from "../util/collect.js";
import { normalizeIsoish } from "../util/dates.js";

export interface KoboOptions {
  /** Pre-initialised sql.js (hosts that load the WASM themselves: Obsidian plugin, web). */
  sqlJs?: SqlJsStatic;
  /** Passed to initSqlJs when `sqlJs` is not given (e.g. locateFile or wasmBinary). */
  sqlJsConfig?: Record<string, unknown>;
}

const KOBO_COLORS = ["yellow", "pink", "blue", "green"] as const;

async function loadSql(opts: KoboOptions): Promise<SqlJsStatic> {
  if (opts.sqlJs) return opts.sqlJs;
  const mod = (await import("sql.js")) as unknown as { default?: (c?: unknown) => Promise<SqlJsStatic> } & ((c?: unknown) => Promise<SqlJsStatic>);
  const init = mod.default ?? mod;
  return init(opts.sqlJsConfig);
}

function columns(db: Database, table: string): Set<string> {
  const res = db.exec(`PRAGMA table_info(${table})`);
  return new Set((res[0]?.values ?? []).map((row) => String(row[1])));
}

export async function parseKoboSqlite(bytes: Uint8Array, opts: KoboOptions = {}): Promise<ParseResult> {
  const SQL = await loadSql(opts);
  const db = new SQL.Database(bytes);
  try {
    const bmCols = columns(db, "Bookmark");
    if (!bmCols.has("VolumeID") || !bmCols.has("Text")) throw new Error("Not a Kobo database: Bookmark table missing.");
    const color = bmCols.has("Color") ? "b.Color" : "NULL";
    const sql = `
      SELECT b.VolumeID, b.ContentID, b.StartContainerPath, b.StartOffset, b.Text, b.Annotation, b.DateCreated,
             b.ChapterProgress, b.Type, ${color} AS Color,
             v.Title AS BookTitle, v.Attribution AS Author,
             (SELECT c.Title FROM content c WHERE c.ContentID = b.ContentID OR c.ContentID LIKE b.ContentID || '-%'
                ORDER BY (c.ContentID = b.ContentID) DESC, c.VolumeIndex LIMIT 1) AS Chapter,
             (SELECT c.VolumeIndex FROM content c WHERE c.ContentID = b.ContentID OR c.ContentID LIKE b.ContentID || '-%'
                ORDER BY (c.ContentID = b.ContentID) DESC, c.VolumeIndex LIMIT 1) AS ChapterIndex
      FROM Bookmark b
      LEFT JOIN content v ON v.ContentID = b.VolumeID AND v.ContentType = 6
      WHERE (b.Type IS NULL OR b.Type IN ('highlight', 'note'))
        AND (b.Hidden IS NULL OR lower(CAST(b.Hidden AS TEXT)) NOT IN ('true', '1'))
      ORDER BY b.VolumeID, COALESCE(ChapterIndex, 0), b.ChapterProgress, b.StartContainerPath, b.DateCreated`;
    const res = db.exec(sql)[0];
    const warnings: ParseWarning[] = [];
    const c = new BookCollector("kobo");
    // Preserve first-seen book order by earliest highlight date: collect rows first.
    const rows = (res?.values ?? []).map((v) => Object.fromEntries(res!.columns.map((k, i) => [k, v[i]])) as Record<string, unknown>);
    const volumeOrder = [...new Set(rows.slice().sort((a, b) => String(a["DateCreated"]).localeCompare(String(b["DateCreated"]))).map((r) => String(r["VolumeID"])))];
    rows.sort((a, b) => volumeOrder.indexOf(String(a["VolumeID"])) - volumeOrder.indexOf(String(b["VolumeID"])));
    for (const r of rows) {
      const text = cleanMultiline(String(r["Text"] ?? ""));
      if (!text) continue;
      const volume = String(r["VolumeID"]);
      const title = (r["BookTitle"] as string | null) ?? decodeURIComponent(volume.split("/").pop() ?? volume).replace(/\.k?epub$/i, "");
      const author = (r["Author"] as string | null) ?? "";
      const note = r["Annotation"] ? cleanMultiline(String(r["Annotation"])) : undefined;
      const colorIdx = typeof r["Color"] === "number" ? (r["Color"] as number) : undefined;
      const h = compact<Highlight>({
        text,
        note,
        chapter: (r["Chapter"] as string | null) ?? undefined,
        date: normalizeIsoish(r["DateCreated"] as string | null),
        color: colorIdx !== undefined ? KOBO_COLORS[colorIdx] : undefined,
        hash: highlightHash({ title, author }, text, String(r["StartContainerPath"] ?? "")),
      });
      c.add(title, author, h);
    }
    return { books: c.result(), warnings };
  } finally {
    db.close();
  }
}
