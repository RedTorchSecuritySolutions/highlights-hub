# Obsidian community directory: submission checklist

Sources: the official "Plugin guidelines" and "Submit your plugin" pages from obsidianmd/obsidian-developer-docs
(`en/Plugins/Releasing/`, fetched 2026-12-13). Submission now happens at community.obsidian.md with an Obsidian
account linked to the GitHub account that owns the repository. The directory reads `manifest.json` at the HEAD of
the default branch, and Obsidian downloads `main.js`, `manifest.json` and `styles.css` from the GitHub release whose
tag equals the manifest `version`.

Legend: [x] done and checked (how), [ ] open, [gate] needs Eric.

## Repository and release files
- [x] `README.md` at the root: purpose, usage, per-device export guide, privacy statement. Images use relative paths (`docs/screenshots/...`).
- [x] `LICENSE` (MIT) at the root; `THIRD_PARTY_NOTICES.md` for bundled code.
- [x] `manifest.json` at the root: `id` `highlights-hub` (no "obsidian"), `name` Highlights Hub, `author` Reese, `version` 0.1.0 (x.y.z), `minAppVersion` 1.5.7 (newest API used: `Vault.getFolderByPath`, 1.5.7), `isDesktopOnly` false, no `fundingUrl`. Checked by `bundle.test.ts`.
- [x] Description: under 250 characters, ends with a period, no "Obsidian", no "This plugin". Checked by `bundle.test.ts`.
- [x] `versions.json` at the root maps 0.1.0 to 1.5.7. Checked by `bundle.test.ts`.
- [x] Release assets built: `packages/obsidian-plugin/dist/{main.js, manifest.json, styles.css}` (`npm run build -w packages/obsidian-plugin`).
- [ ] Set the version to 1.0.0 (manifest, versions.json, package.json) when tagging the first public release.
- [ ] Unique id: confirm `highlights-hub` is not taken in `community-plugins.json` immediately before submitting.
- [gate] GitHub repository under the agreed account/org, then push.
- [gate] GitHub release with tag = manifest version and the three assets attached (CI workflow for releases not yet written).
- [gate] Obsidian account, link GitHub at community.obsidian.md, add the plugin, address automated review feedback.

## Plugin guidelines (official list)
General
- [x] No global `app` / `window.app`; uses `this.app` (bundle test greps for `window.app`).
- [x] No unnecessary console logging (no `console.log` in sources).
- [x] Code organised in folders; no placeholder class names (`HighlightsHubPlugin`, `HighlightsHubSettingTab`).

Mobile
- [x] No Node.js or Electron APIs (bundle test: no `require()` except `obsidian`; esbuild marks `electron` external and nothing imports it).
- [x] No regex lookbehind (bundle test); no `Array.prototype.at/findLast` in sources (ES2021 lib type check).
- [ ] Not run on a real phone or tablet. The real-app smoke test was desktop Obsidian 1.15.1 (Linux arm64, Xvfb).

UI text
- [x] General settings at the top without a heading; section headings "Templates" and "Supported exports" via `setHeading()`, without the word "settings".
- [x] Sentence case everywhere (plugin test asserts command and setting names).
- [x] `setHeading()` instead of `<h1>`/`<h2>`.

Security
- [x] No `innerHTML`, `outerHTML` or `insertAdjacentHTML` (bundle test; UI uses `createEl({ text })` / `setText`; the web page uses `textContent`).
- [x] Zero network requests (no `requestUrl`/`fetch`/XHR/WebSocket in `main.js`; runtime tests trap them; real-app smoke recorded only `app://obsidian.md/lib/pdfjs/*` loads of Obsidian's own pdf.js).
- [x] Lua sidecars are parsed as data only; code is rejected, never executed.

Resource management
- [x] Nothing to clean up: no intervals, DOM listeners on the workspace, views or leaves. The file picker's `<input>` is never attached to the document.
- [x] Does not detach leaves in `onunload`.

Commands
- [x] No default hotkeys (plugin test asserts `hotkeys` is undefined).
- [x] Unconditional commands use `callback`.
- [x] Command names do not repeat the plugin name (Obsidian prefixes it).

Workspace
- [x] Does not use `workspace.activeLeaf`; manages no custom views.

Vault
- [x] Background edits use `Vault.process` (atomic); new notes use `Vault.create`; no `Vault.modify`, no Adapter API.
- [x] Frontmatter is only written when a note is created (never rewritten), so `processFrontMatter` is not needed.
- [x] Looks files up by path (`getAbstractFileByPath`, `getFolderByPath`); folder import walks only the chosen folder.
- [x] User paths go through `normalizePath()`.

Styling
- [x] `styles.css` uses theme variables only (`--text-warning`); no inline colours.

TypeScript
- [x] `const`/`let` only; async/await throughout; `strict` + `noUncheckedIndexedAccess`.

## Product-specific
- [x] Kindle PDF marked BETA in the settings tab, the import report, the web page and the README, with a "send us a failing file" note and no contact details.
- [x] Privacy statement in README, settings tab and web page.
- [ ] Real sample files (Kindle PDF, current Kindle app HTML, KoboReader.sqlite, KOReader sidecars, non-English clippings) before calling those parsers verified.
- [x] Marker style decided (2026-12-13): the plugin writes `%%...%%`; the web converter writes HTML comments; both are read; a note keeps its existing syntax.
- [ ] Live Preview still shows the markers as dimmed lines, with either syntax (Obsidian 1.15.1, `docs/screenshots/live-preview-markers.png`). Hiding them needs a CodeMirror editor extension; open product question.
- [ ] README GIF (plan day 11 asked for one; two static screenshots are included).
