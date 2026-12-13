# STATUS: Highlights Hub 1.0.0 (release candidate, not pushed)

Date: 2026-12-13. Scope: plan days 1-11 of `~/workspace/product/shortlist.md`, the product owner's decisions, the marker-syntax decision, the 1.0.0 bump, release tooling and the launch kit. Local only: no remote, no push, no account, no release, no post.

## Pre-release pass (1.0.0)

- **Markers (owner decision).** The merge engine reads HTML-comment markers (`<!-- highlights-hub:start -->`, `<!-- hh:… -->`, `hh-book`, `hh-limit`) and Obsidian-comment markers (`%% … %%`) as equivalent. The Obsidian plugin writes `%%`; the web converter writes HTML comments. A note that already has markers keeps its syntax on re-sync (web-made and 0.x notes stay HTML); one file never mixes both. Opener/closer must pair (`<!-- … %%` is ignored). `%%` in user text is written as `%&#37;` so it cannot open an Obsidian comment (which would hide the rest of the note).
  - Tests: `core/test/markers.test.ts` (10: parse both, equivalence for dedupe, forging, round trip both incl. CRLF and limit-callout update, user note without markers, hand-converted note) and `obsidian-plugin/test/markers.test.ts` (3: all fixtures written as `%%` + no-op re-sync, a web-converter note re-synced by the plugin stays HTML, mixed library re-sync). Mutation check: letting the writer's syntax override the note's makes 4 tests fail; plugin writing HTML makes 2 fail.
- **RESOLVED (Reese, 04:57):** the plugin now writes HTML-comment markers for new notes (importer.ts); `%%` stays readable. 152/152 tests pass.
- **FINDING: `%%` markers are NOT hidden in Live Preview.** In the real app (Obsidian 1.15.1) Live Preview shows `%% … %%` marker lines dimmed, exactly like `<!-- … -->` lines; Reading view hides both. Obsidian's help says the same: "Comments are only visible in Editing view" (Live Preview is part of Editing view). The decision's premise does not hold, so the switch gives no visibility gain inside Obsidian and costs portability (other apps print `%%` lines). Screenshots: `docs/screenshots/live-preview-markers.png` (`%%`), `docs/screenshots/live-preview-legacy-html-markers.png` (HTML), `docs/screenshots/obsidian-note-reading-view.png` (Reading view, hidden). **Owner decision needed before the first push**: (a) keep `%%` as decided; (b) revert the plugin to write HTML (one line in `importer.ts`, `markerSyntax: "obsidian"` to `"html"`; reading of both stays); or (c) add a CodeMirror editor extension that hides marker lines in Live Preview (works for both syntaxes; new code, needs tests and a mobile check). Recommendation: (b) for 1.0.0, (c) later if users ask.
- **Version 1.0.0** everywhere: root and all three `package.json`, the core dependency pins, `manifest.json`, `versions.json` (`{"1.0.0": "1.5.7"}`; 0.1.0 was never released and is dropped), `VERSION` in core, CHANGELOG `## [1.0.0] - unreleased`. A test checks all of these agree.
- **Release tooling.** `.github/workflows/release.yml`: on any tag push, fails unless tag == `manifest.json` version and `versions.json` maps it to `minAppVersion`; then `npm ci`, typecheck, tests, plugin build, and `gh release create --draft` with `main.js`, `manifest.json`, `styles.css` as separate assets and the CHANGELOG section as notes. Draft on purpose: publishing is a manual gate. `ci.yml` (existing) refreshed: push/PR, Node 24, `permissions: contents: read`. `pages.yml`: GitHub Pages deploy of `packages/web/dist`, **disabled** (manual trigger only, jobs skipped unless repo variable `ENABLE_PAGES=true`). Action majors checked against the GitHub API on 2026-12-13 (checkout v7, setup-node v7, configure-pages v6, upload-pages-artifact v5, deploy-pages v5). All three files parse as YAML; the tag/version shell check and the CHANGELOG `awk` extraction were run locally. **The workflows have never run on GitHub.**
- **Launch kit** `docs/launch/`: `obsidian-releases-entry.json` (repo `OWNER/highlights-hub`; a test checks it against `manifest.json`; id and name were free among 11,611 `community-plugins.json` entries on 2026-12-13), draft posts for r/ObsidianMD, r/kindle, r/kobo (plain; PDF beta; Kobo/KOReader synthetic-sample caveat; Live Preview marker caveat; AI-authorship disclosure), `web-hosting.md`, and `README.md` with the launch order and gates.

## Result

- `npm test`: **152 tests, 152 passed, 0 failed** (16 files; vitest 5.1.2, Node 26.8.2, aarch64).
  - core: decisions 18, hardening 18, clippings 18, detect 13, render/merge 13, markers 10, koreader 9, html 8, hash 7, kobo 5, pdf 4, smoke 1
  - obsidian-plugin: plugin (mocked Obsidian API) 14, bundle (built `main.js` as shipped, release metadata) 6, markers 3
  - web: conversion pipeline 5
- `npm run typecheck`: clean. `npm run build`: clean.
- **Real Obsidian app smoke test, 1.0.0: PASS** (`scripts/obsidian-smoke.mjs`, evidence `docs/obsidian-smoke.json`).
  - Obsidian 1.15.1 desktop, Linux arm64 tarball, Xvfb, CDP; HOME and vault under `.cache/`. Manifest loaded as 1.0.0; 3 commands.
  - Folder import of 21 fixtures: 20 parsed (all 6 formats), 25 notes, 57 highlights, 0 failures. Re-sync: 0 added, 0 updated.
  - All 25 new notes use `%%` markers only. A note rewritten with HTML markers and its last highlight removed: re-sync added 1, the note stayed HTML-only, a second re-sync changed nothing.
  - Live Preview (explicit, cursor parked at the top): callout rendered; marker lines visible (dimmed), see the finding above. Recorded, not a pass criterion.
  - Settings tab: all 8 rows. Requests during import: only Obsidian's own `app://obsidian.md/lib/pdfjs/*`.
- **Web zero-network check: PASS** (re-run after the marker change; `npm run check:web-network`).
- Earlier evidence still valid: web check details in `docs/web-network-check.json`; mutation checks for dedupe, KOReader occurrence index and clipping-limit callout.

## Build artefacts

| Artefact | Size |
|---|---|
| `packages/obsidian-plugin/dist/main.js` (minified; includes the sql.js WASM, gzip+base64) | 567,679 B (554.4 KiB) |
| `packages/obsidian-plugin/dist/manifest.json`, `styles.css` | 306 B, 138 B |
| `packages/web/dist/assets/index-*.js` (app + pdf.js + main-thread pdf.js worker + sql.js + WASM) | 2,209,774 B; 899 kB gzipped |
| `packages/web/dist/index.html`, CSS | 3.9 kB, 2.1 kB |
| `packages/web/dist` total | 2.22 MB (2,224,935 B) |
| `packages/core/dist/index.js` (library build, pdf.js/sql.js external) | 51.6 kB |

## Decisions implemented (product owner, 2026-12-13)

1. **KOReader hash anchor.** The anchor stays chapter + text. A repeated identical text in the same chapter gets an occurrence index: the first occurrence keeps the old anchor, so its hash is unchanged; later ones get `chapter␟#n`. KOReader JSON and Lua hashes still match one-to-one. Tested.
2. **Cross-source dedupe.** No fuzzy matching. Two highlights in one book are duplicates when their normalised text is exactly equal and they come from different location systems (`loc`, `page`, `chapter`, `kobo`); the first one seen is kept. The rule is applied in `combineBooks` (multi-file imports) and in `mergeNote` (against an existing note). For that, markers now carry `t:<text key> s:<system>`; older bare markers are still read. Identical text in the same system at another position is kept. Tested, including that near-identical wording is not deduped.
3. **Clipping limit.** A visible callout inside the managed block: `> [!warning] N highlights hidden by the publisher clipping limit (locations ...)`. It is driven by an `hh-limit` marker. A later export unions the locations and updates the count in place; an import with no limit data never removes it. Books where every highlight hit the limit still get a note. Tested and seen rendered in Obsidian (screenshot).
4. **Author.** A single "Last, First" is displayed as "First Last". Lists, suffixes such as "King, Jr." and multi-comma forms are left unchanged. Frontmatter carries `author_raw`, also available as `{{author_raw}}` in templates and file names. Tested.
5. **Sort.** The managed block is never re-sorted; new entries are appended at the end. Tested with an earlier-location highlight arriving later.
6. **Dates.** Every source gives naive local ISO with no `Z`. KOReader JSON Unix time is converted in the importing device's time zone. Documented in README "Dates". Tested under TZ=America/New_York and Asia/Kolkata; the suite pins TZ=UTC.
7. **Fixture SHAs.** Pinned in `fixtures/SOURCES.md` via the unauthenticated GitHub REST API. Every PUBLIC file was re-downloaded at its pinned SHA and byte-compared: all 9 copies match, and the extracted Leon HTML is contained verbatim.
8. **Marker syntax** (2026-12-13): see "Pre-release pass" above.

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
- **CI, release and Pages workflows**: never run, because nothing is pushed. `gh release create` behaviour, `npm ci` on Node 24 and the Pages deploy are untested.

## Left before the first push

1. **Marker decision** (see the finding above): keep `%%`, revert the plugin to HTML, or build a Live Preview hiding extension. If reverting, also update README "Marker syntax", CHANGELOG, the checklist, `docs/launch/post-r-ObsidianMD.md` and the smoke expectations.
2. **Gates needing Eric:** GitHub account/org + repo, push, tag `1.0.0`, publish the draft release, Obsidian account linked to that GitHub account and submission at community.obsidian.md, optionally enable Pages (`docs/launch/web-hosting.md`). Replace `OWNER` (entry JSON, posts, `pages.yml` comment) and `WEB_URL` (posts).
3. **Not blocking the push, blocking quality:** real sample files (Kindle PDF first), one Obsidian mobile test on a phone before claiming mobile support, re-check id uniqueness on submission day.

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
.github/workflows/{ci,release,pages}.yml    CI, tag release (draft), Pages (disabled)
packages/core/src/{model,normalize,hash,detect,combine}.ts, parsers/, render/, util/, host/sqljs.ts
packages/obsidian-plugin/src/{main,importer,runtime,settings,ui}.ts   test/{obsidian-mock,plugin,bundle,markers}.ts
packages/web/{index.html,vite.config.ts}, src/{main,convert,runtime}.ts, scripts/check-no-network.mjs
scripts/{sql-wasm-module,esbuild-shared,no-network-shim,obsidian-smoke,make-*}.mjs
docs/{obsidian-submission-checklist.md, obsidian-smoke.json, web-network-check.json, screenshots/, launch/}
fixtures/ + fixtures/SOURCES.md
```
