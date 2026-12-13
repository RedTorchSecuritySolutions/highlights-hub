# Third-party notices

Code bundled into the release artefacts:

| Component | Used in | Licence | Source |
|---|---|---|---|
| sql.js 1.x (Emscripten build of SQLite) | Obsidian plugin `main.js`, web converter | MIT (SQLite itself is public domain) | https://github.com/sql-js/sql.js |
| fflate 0.8.x | Obsidian plugin `main.js` (gunzip of the inlined WASM), web converter (zip) | MIT | https://github.com/101arrowz/fflate |
| pdf.js (pdfjs-dist 6.x) | Web converter only. The Obsidian plugin uses the copy built into Obsidian. | Apache-2.0 | https://github.com/mozilla/pdf.js |

Licence texts are kept in each package under `node_modules/<package>/LICENSE` and are preserved as legal comments where the bundler finds them.
