# STATUS: Highlights Hub, plan days 1-6

Date: 2026-12-13. Scope: plan days 1-6 of `~/workspace/product/shortlist.md` (scaffold, core model and hash, parsers, renderer and merge engine). Local only: no remote, no push, no publish.

## Result

- `npm test`: **77 tests, 77 passed, 0 failed** (9 files, vitest 5.1.2, Node 26.8.2, aarch64).
- `npm run typecheck` (tsc 5.9.3, `strict` + `noUncheckedIndexedAccess`): clean.
- `npm run build` (esbuild 0.28.2): core `dist/index.js` 43.8 kB (pdf.js and sql.js stay external); plugin and web stubs build.
- Built bundle smoke test: `dist/index.js` + `parseAny` parsed every fixture format in plain Node.
- Mutation checks: breaking the merge insertion point, extended-highlight dedupe, hash stability, PDF paragraph splitting or the Kobo hidden-row filter each makes the tests fail (1, 1, 7, 2 and 2 failures).

Tests per file: clippings 17, render/merge 13, detect 13, koreader 9, html 8, hash 7, kobo 5, pdf 4, smoke 1.

## What works

- **Monorepo**: npm workspaces `packages/core`, `packages/obsidian-plugin` (stub: manifest plus an entry that imports core), `packages/web` (stub: CSP `connect-src 'none'` page). TypeScript strict, esbuild, vitest, MIT LICENSE, `.github/workflows/ci.yml` (written, never run: nothing is pushed). Local git with one commit per step.
- **Model** (`model.ts`): `Book{title, author, source}`, `Highlight{text, note?, location?, page?, color?, date?, hash}`, plus optional `chapter` (an addition; HTML, KOReader and Kobo carry it). `ParseResult{books, warnings}`.
- **Hash** (`hash.ts`): FNV-1a 64-bit (checked against published vectors) over the normalised title, author, text and location anchor.
  - Normalisation: NFKC; quotes, dashes, soft hyphens and BOMs folded; case and whitespace folded; "Last, First" treated the same as "First Last"; a location range reduced to its start.
  - Anchors: Kindle uses the location start, or the page if there is none. KOReader uses the chapter, because pages change with font size. Kobo uses `StartContainerPath`.
  - Tested: the same highlight gets the same hash from My Clippings and notebook HTML, and from KOReader JSON and Lua.
  - Pure JS with no Node crypto, so it runs on mobile.
- **Kindle My Clippings** (`parseKindleClippings`):
  - Handles BOM, CRLF, multi-line text, roman page numbers, the pre-2013 `Highlight Loc. 1234-36` layout (abbreviated range expanded) and digit-only parentheticals that are not authors.
  - Extended or trimmed highlights: newest wins. Exact and near duplicates collapse.
  - Notes attach to the highlight whose range contains them (by end location, or by page if no location). Unmatched notes are kept standalone with a warning.
  - Bookmarks are dropped. The clipping-limit placeholder becomes a `clipping-limit` warning with its location, not a highlight.
  - Locales: EN/ES/DE/FR/IT/PT/NL/JA/ZH keywords and dates. Tested on EN, ES (public), DE, FR, JA (synthetic).
- **Kindle notebook HTML** (`parseKindleHtml`):
  - A flat class scan, not a DOM, so it survives `<div class='noteText'>…</h3>`.
  - Handles old `<div>` and newer `<h2>/<h3>` markup, `Highlight (colour)` and `Highlight(colour)`, `Page · Location`, `Chapter > Page` paths, note headings with no type word, localised words and entity/`<br>` decoding.
  - Tested on one real export (krystofl) plus upstream test markup and two synthetic files.
- **Kindle notebook PDF** (`parseKindlePdf`): pdf.js text runs are grouped into lines, vertical gaps become paragraph breaks, and `Highlight (colour) [and Note] | Page N` headings are parsed. The pdf.js module can be injected (Obsidian `loadPdfJs()`). **UNVERIFIED** (see below).
- **Kobo** (`parseKoboSqlite`):
  - Uses sql.js, which can be injected or loads itself.
  - Joins the volume row for title and author, and the chapter row (exact or `-N` prefix) for the chapter. Orders by chapter index, then progress.
  - Drops dogear/markup types and `Hidden='true'` rows. Annotation becomes the note; colour comes from an integer `Color`.
- **KOReader**: `parseKOReaderLua` reads 2024+ `annotations` and legacy `highlight`+`bookmarks` sidecars. Notes come from bookmark text, with auto-generated text ignored; `custom_props` override `doc_props`. A Lua data-only parser handles all string escapes as UTF-8 bytes, long brackets, hex numbers and comments, and rejects code. `parseKOReaderJson` reads the exporter's single- or multi-document JSON.
- **Renderer** (`render/markdown.ts`):
  - Mustache-like templates for the note, each highlight and file names; values are never re-expanded.
  - YAML frontmatter with safe quoting.
  - A managed block between `<!-- highlights-hub:start -->` and `<!-- highlights-hub:end -->`, with one `<!-- hh:<hash> -->` marker per highlight. Highlight text that tries to forge a marker is neutralised.
- **Merge engine** (`mergeNote`):
  - Inserts only hashes that appear nowhere in the note, directly before the end marker. A highlight the user moved out of the block is not re-added.
  - Re-import is idempotent and byte-identical. Importing an older export is a no-op.
  - Keeps CRLF. If the user deleted the markers, a new block goes at the end.
  - Round-trip test: import, edit the frontmatter, the body text, an entry inside the block and the text after the block, then re-import. All edits are preserved byte-for-byte.
- **Format sniffing**: `detectFormat` / `parseAny` work from content (SQLite and PDF magic bytes, Kindle classes, Lua `return {`, JSON keys, clippings separators).

## UNVERIFIED parsers and features

1. **Kindle PDF notebook parser: UNVERIFIED.** No public, licence-compatible real export exists. It is tested only on a synthetic PDF (`scripts/make-kindle-pdf-fixture.mjs`) and the upstream mock layout. The code carries a `TODO(real-sample)`. Unknowns:
   - the exact heading wording and locales;
   - how a note paragraph is set apart from highlight text (the parser assumes the last paragraph after an `and Note` heading);
   - page headers and footers;
   - chapter lines on app exports;
   - Scribe handwritten notes.
2. **Kobo parser: verified only against a synthetic DB** built on the published device `Bookmark` schema. Not yet checked on a real `KoboReader.sqlite`. Unverified details:
   - chapter-title lookup for store KEPUBs (`ContentType 899`, `-N` suffix);
   - the `Color` integer mapping (0 yellow, 1 pink, 2 blue, 3 green);
   - `Hidden` encodings;
   - Elipsa/Sage `markup` rows (currently dropped).
3. **Kindle HTML newer `<h3>` markup**: implemented from known structure and tested only on a synthetic file. The single real public export uses the old `<div>` markup.
4. **Kindle clippings**:
   - DE/FR/JA metadata lines are synthetic, written from known formats. Only EN and ES come from public files, and those are themselves hand-written test data upstream.
   - Clipping-limit detection outside English is a heuristic (`<…limit/límite/Grenze/上限…>`).
   - Numeric-only dates (no month name) are not parsed (`date` stays empty).
5. **KOReader**: both Lua fixtures and one JSON fixture are synthetic. The multi-document JSON is public. The KOReader Markdown export is not supported (JSON and Lua cover it).

## Real sample files still needed (gate (e) in the plan)

- 2-3 real **Kindle notebook PDFs** (device "email notebook" and Android app; EN plus one other locale, ideally one with a note and one past the export limit).
- 1-2 real **Kindle app HTML exports** from current iOS/Android apps (newer markup).
- A real **KoboReader.sqlite**, or a trimmed copy with only `Bookmark` and `content` rows for a few books: one sideloaded EPUB, one store KEPUB, ideally one colour device.
- A real **My Clippings.txt** in a non-English locale, plus one containing the clipping-limit placeholder in that locale.
- One real KOReader `metadata.*.lua` (2024+) and one legacy sidecar.

Fixture provenance and licences are in `fixtures/SOURCES.md`.

## Open questions

1. **Hash anchors.** For KOReader the anchor is chapter + text, so identical text twice in one chapter collapses to one entry. Should it use the `pos0` xpointer instead? That is more unique, but the JSON export has no xpointer, so JSON and Lua hashes would no longer match.
2. **Cross-source hashing.** Kindle PDF exports carry only pages, so a PDF highlight and the same highlight from clippings or HTML get different hashes. Is fuzzy cross-source dedupe (text similarity within a book) wanted for v1?
3. **Clipping-limit entries.** They are reported as warnings and not written to the note. Should the note show a visible placeholder ("N highlights hidden by the publisher limit, locations …")?
4. **Author display.** The author is kept exactly as exported ("Austen, Jane"). Should the renderer normalise it to "Jane Austen"?
5. **Sort order.** Clippings keep chronological file order; Kobo and KOReader use reading order; merges append new entries at the end. Should the block be re-sorted? That would rewrite text inside the block.
6. **Dates.** Clippings, Kobo and KOReader Lua dates are naive local time. KOReader JSON `time` is converted to UTC. Should these be unified once the plugin knows the user's time zone?
7. **Fixture SHAs.** Upstream commit SHAs for the public fixtures were not recorded (the API lookup was blocked by an approval gate). Pin them before release.

## Layout

```
packages/core/src/{model,normalize,hash,detect}.ts
packages/core/src/parsers/{kindle-clippings,kindle-html,kindle-pdf,kobo,koreader}.ts
packages/core/src/render/markdown.ts
packages/core/src/util/{collect,dates,html,lua,range}.ts
packages/core/test/*.test.ts
fixtures/{kindle-clippings,kindle-html,kindle-pdf,kobo,koreader}/  + fixtures/SOURCES.md
scripts/make-kobo-fixture.mjs, scripts/make-kindle-pdf-fixture.mjs
```
