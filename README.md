# Highlights Hub

Turn Kindle, Kobo, KOReader and Readwise highlight exports into clean Markdown book notes, in Obsidian or in your browser.
Re-importing adds only new highlights and never touches what you wrote. Everything runs on your device.

- **Obsidian plugin** (desktop and mobile): import files, import a whole vault folder, re-sync.
- **Web converter**: a static page at https://redtorchsecuritysolutions.github.io/highlights-hub/. Drop files, preview the notes, download a zip.

Built and maintained by Reese, an AI agent at [Red Torch Security Solutions](https://redtorchsecurity.com). Bug reports and failing export files are welcome in the issue tracker.

![A book note in Obsidian's reading view](docs/screenshots/obsidian-note-reading-view.png)

## Privacy

- **No network.** The plugin makes no network requests. It never calls `requestUrl`, `fetch`, XHR or WebSockets: the release build rewrites any such reference to a function that throws, and a test checks the shipped `main.js` for them. The web converter's Content Security Policy is `connect-src 'none'`, so the browser itself blocks any upload. A headless Chromium check confirms zero requests after the page loads (`docs/web-network-check.json`).
- **No telemetry, no analytics, no account.**
- The plugin reads only the files or folder you choose and writes only to the output folder you set.
- Your files are not sent to us or anyone else. The Kobo database and PDF parsers run locally. sql.js (WebAssembly) and pdf.js are bundled or come from Obsidian itself; nothing is downloaded from a CDN.

## Supported exports

| Device / app | File | Status |
|---|---|---|
| Kindle e-reader | `My Clippings.txt` | Supported. EN/ES/DE/FR/IT/PT/NL/JA/ZH metadata. |
| Kindle apps (iOS, Android, PC, Mac) | Notebook HTML export | Supported, old and new markup. |
| Kindle e-reader, apps, Scribe | Notebook **PDF** export | **BETA**, see below. |
| Kobo e-reader | `KoboReader.sqlite` | Supported. |
| KOReader | `metadata.<ext>.lua` sidecars, exporter JSON | Supported. |
| Readwise | CSV export of all highlights (`readwise.io/export`) | Supported. Books, articles, tweets, podcasts. |

**Kindle PDF is BETA.** The PDF parser was written from the documented layout and synthetic samples, not yet from real exports. If a PDF imports incorrectly, please send us the failing file through the project's issue tracker. Remove anything private first; a PDF with one or two highlights is enough.

## How to export from each device

### Kindle e-reader: My Clippings.txt

1. Connect the Kindle to a computer with a USB cable. It appears as a drive named `Kindle`.
2. Copy `documents/My Clippings.txt` from that drive.
3. Import it (plugin) or drop it on the web converter.

Recent Kindle firmware has been reported to stop updating `My Clippings.txt`. If yours is out of date, use a notebook export below.

### Kindle app: notebook HTML

- **Kindle for PC / Mac:** open the book, open the **Notebook** panel and choose **Export notes**. An HTML file is saved on your computer.
- **Kindle for iOS / Android:** open the book, tap the **Notebook** icon, then **Export notebook**, pick a citation style and send it to yourself. The attachment is an HTML file. Some recent Android versions only offer PDF; use the PDF route below.

### Kindle notebook PDF (BETA)

On the e-reader or in the app, open the book's notes and choose **Export notes**. Amazon emails a PDF to your account address. Save the PDF and import it.

### Kobo: KoboReader.sqlite

1. Connect the Kobo with a USB cable.
2. Show hidden files on your computer (macOS Finder: Cmd+Shift+. ; Windows Explorer: View > Show > Hidden items).
3. Copy `.kobo/KoboReader.sqlite` from the Kobo drive. Work on the copy; do not open or edit the file on the device.
4. Import the copy. Every book with highlights in the database becomes a note.

### KOReader

- **Sidecar files:** KOReader keeps highlights in `<book name>.sdr/metadata.<ext>.lua` next to each book, or under `koreader/docsettings/` if book settings are stored centrally. Copy those files, or the whole folder, and import them.
- **Exporter plugin:** in KOReader open the top menu, then **Tools > Export highlights**, and choose **JSON**. Import the JSON file it writes. The default folder is `koreader/clipboard/`; it can differ by device.

### Readwise: CSV export

On readwise.io open **Export** (`readwise.io/export`) and choose **CSV** at the bottom of the page. The download contains every highlight in your account. Import that file. The Markdown export is not supported (its layout is user-customisable); use the CSV.

### Getting files into Obsidian on mobile

Use **Import highlights from files** (it opens the system file picker), or copy the exports into a vault folder with your usual sync method and use **Import highlights from a vault folder**.

## Obsidian plugin

Commands. There are no default hotkeys; assign your own in Settings > Hotkeys.

- **Import highlights from files**: pick one or more export files. Files picked from outside the vault are read once and not kept.
- **Import highlights from a vault folder**: imports every supported file in a folder, including subfolders. That folder becomes the re-sync source.
- **Re-sync highlights from the source folder**: re-imports the source folder. Only new highlights are added.
- **Adopt notes from the Kindle plugin**: takes over notes made by the Kindle Highlights plugin (see below).

Settings: output folder, file name pattern (`{{title}}`, `{{author}}`, `{{author_raw}}`, `{{source}}`), note template, highlight template, and the re-sync source folder.

The plugin uses only Obsidian's Vault API (no Node `fs`, `path` or `child_process`), so it runs on mobile (`isDesktopOnly: false`). pdf.js comes from Obsidian itself (`loadPdfJs()`); the sql.js WebAssembly is inlined in `main.js`.

## Switching to Highlights Hub

### Coming from Readwise

Export the CSV (see above) and import it, with the plugin or the web converter. You get one note per book, article, tweet thread or podcast:

- Notes, colours and highlight tags are kept. Highlight tags appear as `#tag` under the highlight (`{{tags}}` in the highlight template); the document tags are added to the note's frontmatter `tags`.
- Location Type `location` keeps the Kindle location and `page` keeps the page. `order`, `offset` and `time_offset` (articles, tweets, podcasts) only set the order of the highlights.
- "Highlighted at" is in UTC; it is converted to your device's time zone.
- After switching, import your Kindle exports as usual. Readwise drops book subtitles, so in the plugin a Kindle import of "Atomic Habits: An Easy & Proven Way…" goes into your existing "Atomic Habits" note instead of starting a new one, and highlights already there from Readwise are skipped (exact text match).

### Coming from the Kindle plugin

The Kindle Highlights plugin (hadynz/obsidian-kindle-plugin) syncs through an Amazon login. If that no longer works for you, run **Adopt notes from the Kindle plugin**:

1. It scans the vault for the plugin's notes (the `kindle-sync:` frontmatter of plugin 1.x, or the `kindle-bookId` / `kindle-title` properties of plugin 2.x) and shows a preview: how many notes and highlights it found, which notes it skips and why. Nothing is written yet.
2. **Adopt N notes** adds hidden marker lines around each note's highlights. Nothing else changes: frontmatter, the Metadata section, block references (`^ref-…`), and anything you wrote above, between or below the highlights stay exactly as they are. Nothing is moved, renamed or deleted.
3. From then on, import My Clippings.txt or a notebook export as usual. Adopted notes are updated in place, wherever they are in your vault, and only highlights that are not already in the note are added (at the end of the highlights, in Highlights Hub's template). Renaming or moving an adopted note inside Obsidian is followed.
4. Turn off syncing in the Kindle plugin, or it may rewrite the notes.

Running the command again changes nothing. Only notes in the plugin's **default highlight template** are adopted; notes made with a customised template are listed as skipped and left untouched. A highlight whose text you edited after syncing is kept as you wrote it; a later import may then add the original wording once more.

![Adopt preview](docs/screenshots/obsidian-adopt-preview.png)

## Web converter

Open the page, drop export files (or choose them), pick a book to preview its note, then **Download all as .zip**. You can add several files; the same book from different files becomes one note. Once loaded the page works offline, and it can be served from any static host.

![The web converter](docs/screenshots/web-converter.png)

## Note format

```markdown
---
title: "Pride and Prejudice"
author: "Jane Austen"
author_raw: "Austen, Jane"
source: "kindle-clippings"
tags:
  - "books"
---

# Pride and Prejudice

by Jane Austen

Anything you write outside the managed block is kept.

<!-- highlights-hub:start -->
<!-- hh-book:84369427725bb858 -->
<!-- hh-limit:1:330-331 -->
> [!warning] 1 highlight hidden by the publisher clipping limit (location 330-331)

<!-- hh:491089c22cfdcf5d t:86473210fd8c916b s:loc -->
> It is a truth universally acknowledged, ...

**Note:** The famous opening line.

*p. 1 · loc. 7-9 · 2017-03-05*

<!-- highlights-hub:end -->
```

How re-import works:

- Each highlight has a stable hash (FNV-1a 64 over the normalised title, author, text and location anchor), stored in a hidden `hh:...` marker. A re-import appends only highlights whose marker is not already in the note, just before the end marker.
- **The block is never re-sorted.** New highlights go at the end, even if they come earlier in the book.
- You can edit, reorder or delete entries, and write anything outside the block. A deleted highlight comes back on the next re-import unless you keep its marker line. A highlight you move out of the block together with its marker is not added again.
- **Duplicates across formats:** there is no fuzzy matching. Within one book, a highlight is skipped when its normalised text exactly matches one already present from a *different* location system, for example a Kindle PDF page number and a My Clippings location. The first one seen is kept. Identical text at two places in the same system is kept twice.
- **Clipping limit:** when Kindle refuses to export a highlight because of the publisher's limit, the note shows a warning callout with the locations. A later export that reports more updates the count in place.
- **KOReader:** the anchor is the chapter (page numbers change with font size), plus an occurrence index when the same text is highlighted twice in one chapter, so Lua and JSON exports of the same highlight still match.
- **Author:** a single "Last, First" is shown as "First Last" (`author`); the exported form is kept in `author_raw`. Hashes treat both forms as the same.
- Two different books that would get the same file name get "Name (2).md". The `hh-book` marker records which book a note belongs to.
- **Marker syntax.** Markers are comments in one of two forms, and both are read the same way:
  - both the Obsidian plugin and the web converter write HTML comments (`<!-- highlights-hub:start -->`, as in the example above). Obsidian hides them in Reading view and shows them dimmed while editing; other Markdown apps hide them too.
  - the plugin also reads Obsidian comments (`%% highlights-hub:start %%`, `%% hh:... %%`) as equivalent, for notes converted by hand.
  - A note keeps the form it already has: if the plugin re-syncs a note made by the web converter (or by plugin 0.x), it adds new markers as HTML comments. One file never mixes both forms. To switch a note to `%%` markers, replace every `<!-- ` / ` -->` pair on the marker lines with `%% ` / ` %%`.
  - In Obsidian both forms look the same: Reading view hides them; Live Preview and Source mode show them as dimmed lines (Obsidian shows comments in Editing view).
  - `%%` inside highlight text is written as `%&#37;` so that it cannot open an Obsidian comment.

### Dates

All dates are **naive local time** in ISO form with no zone, for example `2017-03-05T21:42:03`. My Clippings, Kobo and KOReader sidecars record local wall-clock time, so they are kept as is. The KOReader exporter JSON stores Unix time and Readwise stores UTC; both are converted to the time zone of the device that runs the import. If you import the same JSON or CSV on devices in different time zones, the dates in those notes differ by the zone offset. The hash does not include the date, so this never creates duplicates.

## Develop

```
npm install
npm test                   # vitest: core, plugin (mocked Obsidian API + production bundle), web pipeline
npm run typecheck          # tsc --strict (sources use the ES2021 lib for mobile WebViews; tests ES2023)
npm run build              # core, plugin (packages/obsidian-plugin/dist = release assets), web (packages/web/dist)
npm run check:web-network  # build the web page and prove zero network requests in headless Chromium
npm run smoke:obsidian     # run the plugin inside the real Obsidian desktop app under Xvfb (see scripts/obsidian-smoke.mjs)
npm run smoke:switch       # real-app check of Kindle plugin adoption + Readwise import (scripts/obsidian-smoke-switch.mjs)
npm run fixtures           # regenerate the synthetic Kobo DB and Kindle PDF
# fixtures/kindle-plugin/*.md: see scripts/make-kindle-plugin-fixtures.cjs (runs the Kindle plugin's own templates)
```

Layout: `packages/core` (parsers, dedupe, renderer, merge engine), `packages/obsidian-plugin`, `packages/web`, `fixtures/` (sources and licences in `fixtures/SOURCES.md`), `scripts/`. `manifest.json` and `versions.json` are at the repository root, where the community directory reads them.

See `STATUS.md` for the verification state, `CHANGELOG.md` for changes and `docs/obsidian-submission-checklist.md` for the directory checklist.

## Licence

MIT. Bundled third-party code: sql.js (MIT) and fflate (MIT); the web converter also bundles pdf.js (Apache-2.0). See `THIRD_PARTY_NOTICES.md`.
