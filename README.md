# Highlights Hub

Turn e-reader highlight exports into clean Markdown book notes. Re-importing adds only new
highlights and never touches what you wrote. Everything runs locally; nothing is uploaded.

Supported inputs (`@highlights-hub/core`):

| Input | Parser | Notes |
|---|---|---|
| Kindle `My Clippings.txt` | `parseKindleClippings` | dedupes extended highlights, reports clipping-limit placeholders, attaches notes; EN/ES/DE/FR/IT/PT/NL/JA/ZH keywords |
| Kindle app notebook HTML | `parseKindleHtml` | old `<div>` and newer `<h3>`/unclosed markup, colours, chapters |
| Kindle notebook PDF | `parseKindlePdf` | pdf.js; **UNVERIFIED** against a real export |
| Kobo `KoboReader.sqlite` | `parseKoboSqlite` | sql.js (WASM) |
| KOReader | `parseKOReaderLua`, `parseKOReaderJson` | `metadata.*.lua` sidecars (2024+ and legacy), exporter JSON |

`parseAny(fileName, bytes)` sniffs the format. `renderNote` / `mergeNote` produce the Markdown.

## Packages

- `packages/core`: model, parsers, renderer, merge engine. No DOM or Node APIs at runtime.
- `packages/obsidian-plugin`: Obsidian plugin (stub; plan days 7-8).
- `packages/web`: static browser converter (stub; plan day 9).

## Develop

```
npm install
npm test           # vitest
npm run typecheck  # tsc --strict
npm run build      # esbuild bundles
npm run fixtures   # regenerate the synthetic Kobo DB and Kindle PDF
```

## Note format

```markdown
---
title: "Pride and Prejudice"
author: "Austen, Jane"
source: "kindle-clippings"
tags:
  - "books"
---

# Pride and Prejudice

Anything you write here is kept.

<!-- highlights-hub:start -->
<!-- hh:491089c22cfdcf5d -->
> It is a truth universally acknowledged, ...

**Note:** The famous opening line.

*p. 1 · loc. 7-9 · 2017-03-05*

<!-- highlights-hub:end -->
```

Each highlight carries a stable hash (FNV-1a 64 over the normalised book title + author, text and
location anchor). A re-import appends only hashes not already in the note, just before the end
marker.

See `STATUS.md` for current state and `fixtures/SOURCES.md` for fixture provenance.

License: MIT.
