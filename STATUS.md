# STATUS: Highlights Hub, plan days 1-11

Date: 2026-12-13. Scope: plan days 7-11 of `~/workspace/product/shortlist.md` (Obsidian plugin, web converter, hardening, docs) plus the product owner's decisions on the day-6 open questions. Days 1-6 are summarised at the end. Local only: no remote, no push, no account, no publish.

## Result

- `npm test`: **137 tests, 137 passed, 0 failed** (14 files; vitest 5.1.2, Node 26.8.2, aarch64; about 12 s).
  - core: decisions 18, hardening 18, clippings 18, detect 13, render/merge 13, koreader 9, html 8, hash 7, kobo 5, pdf 4, smoke 1
  - obsidian-plugin: plugin (mocked Obsidian API) 14, bundle (the built `main.js` evaluated as shipped) 4
  - web: conversion pipeline 5
- `npm run typecheck`: clean. Sources are checked against the ES2021 lib (mobile WebViews); tests against ES2023.
- `npm run build`: clean.
- **Real Obsidian app smoke test: PASS** (`scripts/obsidian-smoke.mjs`, evidence in `docs/obsidian-smoke.json`).
  - Obsidian 1.15.1 desktop, Linux arm64 tarball, Xvfb, driven over CDP. HOME and the vault were redirected into `.cache/`.
  - The plugin enabled and registered 3 commands. Folder import of all 21 fixtures: 20 parsed (all 6 formats, including PDF via Obsidian's own pdf.js and Kobo via inline sql.js), 25 notes, 0 failures. Re-sync: 0 added, 0 updated.
  - The settings tab rendered all 8 rows. During the import the only requests were `app://obsidian.md/lib/pdfjs/*`, Obsidian loading its own bundled pdf.js. There were no network requests.
- **Web zero-network check: PASS** (`packages/web/scripts/check-no-network.mjs`, evidence in `docs/web-network-check.json`).
  - Headless Chromium 151, built `dist/` served on 127.0.0.1.
  - Before `load`: 3 requests (HTML, JS, CSS). After `load`: **0**, while uploading all 21 fixtures, converting (25 books), previewing and downloading the zip (valid `PK` file, 15.6 kB).
  - Injected `fetch` POST, `sendBeacon` and `WebSocket` probes were all blocked by CSP `connect-src` (3 violations recorded, none reached the network).
- Mutation checks on the new logic. Disabling the cross-system text dedupe, the KOReader occurrence index or the clipping-limit callout update makes 3, 2 and 2 tests fail respectively.

## Build artefacts

| Artefact | Size |
|---|---|
| `packages/obsidian-plugin/dist/main.js` (minified; includes the sql.js WASM, gzip+base64) | 566,923 B (553.6 KiB); 389 kB gzipped |
| `packages/obsidian-plugin/dist/manifest.json`, `styles.css` | 306 B, 138 B |
| `packages/web/dist/assets/index-*.js` (app + pdf.js + main-thread pdf.js worker + sql.js + WASM) | 2,209,774 B; 899 kB gzipped |
| `packages/web/dist/index.html`, CSS | 3.9 kB, 2.1 kB |
| `packages/web/dist` total | 2.22 MB |
| `packages/core/dist/index.js` (library build, pdf.js/sql.js external) | 51.6 kB |

## Decisions implemented (product owner, 2026-12-13)

1. **KOReader hash anchor.** The anchor stays chapter + text. A repeated identical text in the same chapter gets an occurrence index: the first occurrence keeps the old anchor, so its hash is unchanged; later ones get `chapter␟#n`. KOReader JSON and Lua hashes still match one-to-one. Tested.
2. **Cross-source dedupe.** No fuzzy matching. Two highlights in one book are duplicates when their normalised text is exactly equal and they come from different location systems (`loc`, `page`, `chapter`, `kobo`); the first one seen is kept. The rule is applied in `combineBooks` (multi-file imports) and in `mergeNote` (against an existing note). For that, markers now carry `t:<text key> s:<system>`; older bare markers are still read. Identical text in the same system at another position is kept. Tested, including that near-identical wording is not deduped.
3. **Clipping limit.** A visible callout inside the managed block: `> [!warning] N highlights hidden by the publisher clipping limit (locations ...)`. It is driven by an `hh-limit` marker. A later export unions the locations and updates the count in place; an import with no limit data never removes it. Books where every highlight hit the limit still get a note. Tested and seen rendered in Obsidian (screenshot).
4. **Author.** A single "Last, First" is displayed as "First Last". Lists, suffixes such as "King, Jr." and multi-comma forms are left unchanged. Frontmatter carries `author_raw`, also available as `{{author_raw}}` in templates and file names. Tested.
5. **Sort.** The managed block is never re-sorted; new entries are appended at the end. Tested with an earlier-location highlight arriving later.
6. **Dates.** Every source gives naive local ISO with no `Z`. KOReader JSON Unix time is converted in the importing device's time zone. Documented in README "Dates". Tested under TZ=America/New_York and Asia/Kolkata; the suite pins TZ=UTC.
7. **Fixture SHAs.** Pinned in `fixtures/SOURCES.md` via the unauthenticated GitHub REST API. Every PUBLIC file was re-downloaded at its pinned SHA and byte-compared: all 9 copies match, and the extracted Leon HTML is contained verbatim.

## What was built (days 7-11)

- **Obsidian plugin** (`packages/obsidian-plugin`):
  - Three commands: import from files (system file picker), import a vault folder (fuzzy folder picker, recursive), re-sync the source folder. No default hotkeys.
  - Settings tab: output folder, file name pattern, source folder, note template (rejects templates without `{{highlights}}`), highlight template, reset templates, and supported formats with the PDF beta note.
  - Import report modal. It opens only for failures, or for new content that comes with caveats.
  - Vault API only (`create`, `process`, `createFolder`, `readBinary`, `cachedRead`, `getFolderByPath`); `normalizePath` on every user path. One import runs at a time.
  - Distinct books that map to one file name get "Name (2).md", tracked by an `hh-book` marker. The plugin's own output folder is excluded from folder import. Files over 256 MiB are skipped.
  - No network. The build rewrites every global `fetch`/`XMLHttpRequest`/`WebSocket`/`EventSource` reference to a throwing stub; only sql.js's unused WASM loader had any. The bundle test greps `main.js` for network, Node, `innerHTML`, lookbehind and `window.app`.
  - pdf.js comes from Obsidian (`loadPdfJs()`). The sql.js WASM is inlined (gzip+base64, virtual module `hh:sql-wasm`) and initialised lazily on the first Kobo import.
  - `manifest.json` and `versions.json` are at the repo root (the directory reads them there): id `highlights-hub`, author Reese, `minAppVersion` 1.5.7, `isDesktopOnly` false. esbuild production build to `packages/obsidian-plugin/dist/`.
- **Web converter** (`packages/web`, Vite 8 static, `base: ./`):
  - Drag-and-drop and file picker; per-book preview (`textContent` only); deterministic zip via fflate.
  - Strict CSP: `default-src 'none'`, `connect-src 'none'`, `worker-src 'none'`, `script-src 'self' 'wasm-unsafe-eval'`.
  - pdf.js runs its worker on the main thread (bundled) and the sql.js WASM is inlined, so nothing is fetched after load.
  - Kindle PDF is marked BETA in the format list, with a "send us a failing file" note shown when a PDF is converted.
- **Hardening** (`core/test/hardening.test.ts`):
  - Size: a 6,000-highlight clippings library (51 books, one with 5,000). Measured parse, render, idempotent re-merge and combine; each step has a 3-5 s budget; the 6,000-clipping parse test takes about 1 s and the whole hardening file about 5.5 s. Also 5,000-entry HTML, KOReader JSON and Kobo DB inputs.
  - Fuzzing: 400 seeded mutations of text fixtures (each resolves, or throws an `Error`, in under 2 s), 24 mutated SQLite/PDF files, 50 random-garbage files, a 100k-deep Lua table and Lua code injection.
  - Unicode: NFC/NFD hash equality; Hebrew, Arabic, CJK and emoji round trips; zero-width and soft-hyphen folding.
  - Duplicate books: spelling variants merge, the same title with different authors stays separate, a repeated file in one batch adds nothing twice.
- **Fixes found by the hardening work.**
  - Clippings dedupe re-normalised every pair (now cached).
  - File names: bidi override controls stripped, truncation could split an emoji surrogate pair, Windows reserved names (`CON`, `NUL`…) now get `_`.
  - YAML: U+2028/2029, NEL and C1 controls are escaped.
  - `Array.prototype.at/findLast/findLastIndex` removed from core for iOS < 15.4.
- **Docs.**
  - README: per-device export guide, privacy statement, BETA note with no contact details, re-import/dedupe/dates rules, screenshots.
  - `CHANGELOG.md`, `THIRD_PARTY_NOTICES.md`.
  - `docs/obsidian-submission-checklist.md`, checked against the official Plugin guidelines and "Submit your plugin" pages.

## Untested

- **Obsidian mobile (iOS/Android): not run on a device.** Mobile safety rests on the API surface: no Node/Electron, no lookbehind, ES2021 built-ins, Vault API only, no network. Desktop was tested only on Linux arm64 (no Windows or macOS).
- **The "Import highlights from files" picker** (hidden `<input type=file>`) is not exercised in the real app or in tests. Folder import and re-sync were.
- **Web converter**: tested only in headless Chromium 151. Firefox, Safari and mobile browsers were not tried. Real drag-and-drop was not exercised (the check uploads through the file input; both paths call the same `add()`). Lighthouse was not run.
- **Obsidian's pdf.js**: only the copy shipped with 1.15.1 was exercised.
- **Large libraries**: measured in Node only, not inside Obsidian.
- **Case-insensitive file systems**: name collisions are compared case-insensitively within one run, but the mock vault is case-sensitive.
- **Parsers against real exports**: still unverified. See "UNVERIFIED parsers" below; unchanged from day 6.
- **CI** (`.github/workflows/ci.yml`): never run, because nothing is pushed.

## Remaining launch blockers

1. **Gates needing Eric:** a GitHub account/org and repo (then push); a GitHub release with tag = manifest version and `main.js`/`manifest.json`/`styles.css` attached; an Obsidian account linked to that GitHub account to submit at community.obsidian.md; static hosting for `packages/web/dist` (GitHub Pages or Cloudflare Pages).
2. **Real sample files** (gate (e)), especially a Kindle notebook PDF, since Amazon now pushes users toward PDF export. The BETA label makes this non-blocking for listing, but it is the main quality risk.
3. **Marker visibility (product decision needed before 1.0).** In Live Preview the `<!-- hh:... -->` markers show as dimmed lines (seen in the real-app screenshot). Reading view hides them. Obsidian `%%…%%` comments would hide them in Live Preview but show as text in other Markdown apps. A later change needs a migration path, so decide before 1.0.
4. **Release housekeeping:** bump to 1.0.0 (manifest, versions.json, package.json); add a release workflow; re-check id uniqueness in `community-plugins.json` on submission day; optional README GIF.
5. **One test on a real phone** (Obsidian mobile) before announcing mobile support.

## UNVERIFIED parsers (unchanged from day 6)

1. Kindle PDF notebook parser: synthetic fixture only. Heading wording and locales, note-paragraph separation, headers and footers, chapter lines and Scribe notes are all unknown. Marked BETA.
2. Kobo: synthetic DB on the published schema. Store KEPUB chapter lookup, the `Color` mapping, `Hidden` encodings and `markup` rows are unknown.
3. Kindle HTML newer `<h3>` markup: synthetic only.
4. Kindle clippings DE/FR/JA metadata: synthetic. Clipping-limit detection outside English is heuristic. Numeric-only dates are not parsed.
5. KOReader: both Lua fixtures and one JSON fixture are synthetic.

## Days 1-6 (summary)

Core parsers for Kindle My Clippings, Kindle notebook HTML, Kindle notebook PDF, Kobo SQLite and KOReader (Lua, JSON); a stable FNV-1a highlight hash; a Markdown renderer with templates and YAML frontmatter; an append-only merge engine with byte-preserving round trips; and content-based format sniffing. Details are in git history (`git log`) and in README "Note format".

## Layout

```
manifest.json, versions.json                 Obsidian release metadata (repo root)
packages/core/src/{model,normalize,hash,detect,combine}.ts, parsers/, render/, util/, host/sqljs.ts
packages/obsidian-plugin/src/{main,importer,runtime,settings,ui}.ts   test/{obsidian-mock,plugin,bundle}.ts
packages/web/{index.html,vite.config.ts}, src/{main,convert,runtime}.ts, scripts/check-no-network.mjs
scripts/{sql-wasm-module,esbuild-shared,no-network-shim,obsidian-smoke,make-*}.mjs
docs/{obsidian-submission-checklist.md, obsidian-smoke.json, web-network-check.json, screenshots/}
fixtures/ + fixtures/SOURCES.md
```
