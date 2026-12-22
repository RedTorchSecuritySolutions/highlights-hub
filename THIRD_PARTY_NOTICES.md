# Third-party notices

Code bundled into the release artefacts:

| Component | Used in | Licence | Source |
|---|---|---|---|
| sql.js 1.x (Emscripten build of SQLite) | Obsidian plugin `main.js`, web converter | MIT (SQLite itself is public domain) | https://github.com/sql-js/sql.js |
| fflate 0.8.x | Obsidian plugin `main.js` (gunzip of the inlined WASM), web converter (zip) | MIT | https://github.com/101arrowz/fflate |
| pdf.js (pdfjs-dist 6.x) | Web converter only. The Obsidian plugin uses the copy built into Obsidian. | Apache-2.0 | https://github.com/mozilla/pdf.js |

Licence texts are kept in each package under `node_modules/<package>/LICENSE` and are preserved as legal comments where the bundler finds them.

Development only (not in any release artefact):

| Component | Used in | Licence | Source |
|---|---|---|---|
| hadynz/obsidian-kindle-plugin: default templates and nunjucks extensions, transcribed | `scripts/make-kindle-plugin-fixtures.cjs` (generates `fixtures/kindle-plugin/`) | MIT (Copyright (c) 2016-21 the obsidian-kindle-plugin contributors) | https://github.com/hadynz/obsidian-kindle-plugin |
| nunjucks, gray-matter, fletcher | installed into `.cache/kp-gen` by the same script's instructions; never a repo dependency | BSD-2-Clause, MIT, MIT | npm |

The plugin's adoption code (`packages/core/src/adopt/kindle-plugin.ts`) reimplements the 16-bit Fletcher checksum from its published algorithm; no upstream code is bundled.
