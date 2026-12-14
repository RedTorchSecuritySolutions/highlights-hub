# Changelog

All notable changes. Versions follow [Semantic Versioning](https://semver.org/). Nothing has been released or published yet.

## [1.0.1] - 2026-12-14

- Listing: clearer description (My Clippings.txt, notebook HTML/PDF, Kobo, KOReader; no account or Readwise subscription needed).
- README: link to the web converter; note that the plugin is built and maintained by an AI agent.

## [1.0.0] - unreleased

First public release (0.1.0 was never released; its changes are folded in here).

### Added
- Two marker syntaxes, read as equivalent: HTML comments (`<!-- highlights-hub:start -->`, `<!-- hh:... -->`) and Obsidian comments (`%% highlights-hub:start %%`, `%% hh:... %%`). New notes from both the plugin and the web converter use HTML comments; an existing note keeps the syntax it already has.
- Release tooling: `.github/workflows/release.yml` (tag = manifest version; draft GitHub release with `main.js`, `manifest.json`, `styles.css`), `ci.yml`, and a disabled GitHub Pages workflow for the web converter.
- Obsidian plugin (`packages/obsidian-plugin`, desktop and mobile):
  - commands: import highlights from files (system file picker), import every supported file from a vault folder, re-sync the source folder;
  - settings tab: output folder, file name pattern, note template, highlight template, re-sync source folder, reset templates;
  - import report with failures, unsupported files, parser warnings, clipping-limit totals and the Kindle PDF beta notice;
  - Vault API only (`create`, `process`, `createFolder`, `readBinary`); no Node APIs; no network APIs (build-time guard); sql.js WASM inlined (gzip + base64); pdf.js from Obsidian's `loadPdfJs()`.
- Web converter (`packages/web`, Vite static site): drag-and-drop or file picker, per-book preview, zip download (fflate), CSP `default-src 'none'; connect-src 'none'`, everything bundled (no CDN, no worker fetch, no WASM fetch).
- Exact cross-source dedupe within a book: identical normalised text from a different location system (e.g. Kindle PDF page vs My Clippings location) is skipped; first seen wins. No fuzzy matching.
- Clipping-limit callout in notes: `> [!warning] N highlights hidden by the publisher clipping limit (locations ...)`, updated in place when a later export reports more.
- Author display: a single "Last, First" renders as "First Last"; the raw value is kept in frontmatter `author_raw` and as template variable `{{author_raw}}`.
- KOReader hash anchor: occurrence index for identical text repeated within one chapter (first occurrence keeps its previous hash; Lua and JSON still match).
- Book identity marker (`<!-- hh-book:... -->`) so distinct books that map to one file name get "Name (2).md" and stay separate across re-imports.
- Hardening tests: 6,000-highlight clippings library, 5,000-entry HTML/KOReader/Kobo inputs, 400+ seeded fuzz mutations across all formats, Unicode NFC/NFD, Hebrew/Arabic/CJK/emoji, duplicate books.
- Real-app smoke test (`scripts/obsidian-smoke.mjs`): Obsidian 1.15.1 arm64 under Xvfb, driven over CDP.
- Headless Chromium network check for the web converter (`packages/web/scripts/check-no-network.mjs`).
- Upstream fixture commit SHAs pinned in `fixtures/SOURCES.md` (re-downloaded and byte-compared).

### Changed
- `%%` inside highlight text, notes, titles and chapters is written as `%&#37;`, so it cannot open an Obsidian comment that would hide the rest of the note.
- All packages, `manifest.json` and `versions.json` are at 1.0.0 (`minAppVersion` 1.5.7).
- Hash markers now carry a text key and location system: `<!-- hh:<hash> t:<text key> s:<system> -->`. Older `<!-- hh:<hash> -->` markers are still recognised.
- KOReader exporter JSON dates are naive local time (were UTC), matching every other source.
- The managed block is never re-sorted; new entries are appended at the end (documented and tested).
- File names: bidi control characters removed, truncation by code point (no split emoji), Windows reserved names (`CON`, `NUL`, ...) suffixed with `_`.
- YAML frontmatter escapes U+2028, U+2029, NEL and C1 controls.
- Core avoids `Array.prototype.at/findLast/findLastIndex` and regex lookbehind (Obsidian mobile on older iOS); sources type-check against the ES2021 lib.
- `manifest.json` and `versions.json` moved to the repository root.

### Fixed
- Kindle My Clippings dedupe no longer re-normalises every pair (a 6,000-highlight library parses in about 1 s).

## [0.0.1] - 2026-12-13 (internal)

- Core library: Kindle My Clippings, Kindle notebook HTML, Kindle notebook PDF (unverified), Kobo SQLite and KOReader (Lua, JSON) parsers; stable FNV-1a highlight hash; Markdown renderer and append-only merge engine.
