/**
 * Generates synthetic notes exactly as hadynz/obsidian-kindle-plugin writes them,
 * by running that plugin's own rendering pipeline: its default templates, its
 * nunjucks extensions (blockref, trim), its trimMultipleLines, fletcher16 ids and
 * gray-matter frontmatter merge. Source pinned at
 * hadynz/obsidian-kindle-plugin@2639ea1f8b9a8984d9d6814f255895c641529106 (2.3.1, MIT);
 * the templates and the clippings mapper are unchanged since 1.9.2.
 *
 * Dev-only. Needs the plugin's own render dependencies, installed outside the repo deps:
 *   npm i --prefix .cache/kp-gen nunjucks@3 gray-matter@4.0.3 fletcher@0.0.3
 *   node scripts/make-kindle-plugin-fixtures.cjs
 * Output: fixtures/kindle-plugin/*.md (all content synthetic or public domain).
 */
const { mkdirSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const gen = join(__dirname, "..", ".cache", "kp-gen", "node_modules");
const nunjucks = require(join(gen, "nunjucks"));
const matter = require(join(gen, "gray-matter"));
const fletcher16 = require(join(gen, "fletcher"));

// --- verbatim templates (src/rendering/templates/*.njk) ---
const bookTemplate = `# {{title}}
## Metadata
{% trim %}
{% if authorUrl %}
* Author: [{{author}}]({{authorUrl}})
{% elif author %}
* Author: [[{{author}}]]
{% endif %}
{% if asin %}* ASIN: {{asin}}{% endif %}
{% if isbn %}* ISBN: {{isbn}}{% endif %}
{% if pages %}* Pages: {{pages}}{% endif %}
{% if publication %}* Publication: {{publication}}{% endif %}
{% if publisher %}* Publisher: {{publisher}}{% endif %}
{% if url %}* Reference: {{url}}{% endif %}
{% if appLink %}* [Kindle link]({{appLink}}){% endif %}
{% endtrim %}

## Highlights
{{highlights}}
`;
const defaultHighlightTemplate = `{{ text }} — location: [{{ location }}]({{ appLink }})

{% if note %}{{note}}{% endif %}

---
`;
const highlightTemplateWrapper = `{% blockref "text", "id" %}
{{ content }}
{% endblockref %}
`;

// --- src/utils (hash, shortenTitle, StringBuffer) ---
const hash = (value) => fletcher16(Buffer.from(value.toLowerCase())).toString();
const shortenTitle = (title) =>
  title.replace(/ *\([^)]*\) */g, "").replace(/:([^:]*)$/g, "").replace(/[']/g, "").replace("[", "(").replace("]", ")").trim();
class StringBuffer {
  constructor(c) { this.lines = c.split("\n"); }
  getLine(n) { return this.lines[n - 1]; }
  replace(l) { this.lines[l.line] = l.content; return this; }
  toString() { return this.lines.join("\n"); }
}

// --- src/rendering/nunjucks.extensions.ts (transcribed) ---
function TrimAllEmptyLinesExtension() {
  this.tags = ["trim"];
  this.parse = function (parser, nodes) {
    const tok = parser.nextToken();
    const args = parser.parseSignature(null, true);
    parser.advanceAfterBlockEnd(tok.value);
    const body = parser.parseUntilBlocks("trim", "endtrim");
    parser.advanceAfterBlockEnd();
    return new nodes.CallExtension(this, "run", args, [body]);
  };
  this.run = function (_context, bodyCallback) {
    return new nunjucks.runtime.SafeString(bodyCallback().replace(/(^[ \t]*\n)/gm, "").trim());
  };
}
const getRecursiveValue = (subclass) => {
  const firstChild = subclass.children?.[0];
  if (firstChild == null) return null;
  return firstChild.args == null ? firstChild.value : getRecursiveValue(firstChild.args);
};
function BlockReferenceExtension() {
  this.tags = ["blockref"];
  this.parse = function (parser, nodes) {
    const tok = parser.nextToken();
    const args = parser.parseSignature(null, true);
    parser.advanceAfterBlockEnd(tok.value);
    const body = parser.parseUntilBlocks("blockref", "endblockref");
    parser.advanceAfterBlockEnd();
    const needle = args.children[0].value;
    const needleSubclass = body.children.find((c) => getRecursiveValue(c) === needle);
    this.lineNumber = needleSubclass?.lineno;
    return new nodes.CallExtension(this, "run", args, [body]);
  };
  this.run = function (context, _needle, highlightId, bodyCallback) {
    const rendered = bodyCallback();
    if (this.lineNumber == null) return rendered;
    const buffer = new StringBuffer(rendered);
    const blockRef = `^ref-${context.ctx[highlightId]}`;
    buffer.replace({ line: this.lineNumber, content: `${buffer.getLine(this.lineNumber + 1)} ${blockRef}` });
    return new nunjucks.runtime.SafeString(buffer.toString());
  };
}

// --- src/rendering/renderer/* ---
const trimMultipleLines = (content) => content.trim().replace(/(\n){3,}/, "\n\n");
const appLinkFor = (asin, h) => (asin == null ? null : h?.location != null ? `kindle://book?action=open&asin=${asin}&location=${h.location}` : `kindle://book?action=open&asin=${asin}`);

function renderHighlight(h, book) {
  const env = new nunjucks.Environment(null, { autoescape: false });
  env.addExtension("BlockRef", new BlockReferenceExtension());
  const tpl = highlightTemplateWrapper.replace("{{ content }}", defaultHighlightTemplate);
  return trimMultipleLines(env.renderString(tpl, { ...h, title: shortenTitle(book.title), longTitle: book.title, author: book.author, appLink: appLinkFor(book.asin, h) }));
}

function renderFile(book, highlights, metadata = {}) {
  const env = new nunjucks.Environment(null, { autoescape: false });
  env.addExtension("Trim", new TrimAllEmptyLinesExtension());
  const rendered = highlights.map((h) => renderHighlight(h, book)).join("\n");
  return env.renderString(bookTemplate, {
    title: shortenTitle(book.title),
    longTitle: book.title,
    author: book.author,
    asin: book.asin,
    url: book.url,
    appLink: appLinkFor(book.asin),
    authorUrl: metadata.authorUrl,
    publisher: metadata.publisher,
    highlightsCount: highlights.length,
    highlights: rendered,
  });
}

// --- src/fileManager (1.x nested "kindle-sync" and 2.x flat "kindle-*") ---
const sanitize = (o) => JSON.parse(JSON.stringify(o, (_k, v) => (v === null ? undefined : v)));
const mergeFrontmatter = (text, fm) => {
  const { data, content } = matter(text);
  return matter.stringify(content, Object.assign({}, data, sanitize(fm)));
};
const toFrontmatter = (book, n) => ({
  bookId: book.id,
  title: book.title,
  author: book.author,
  asin: book.asin,
  lastAnnotatedDate: book.lastAnnotatedDate ?? null,
  bookImageUrl: book.imageUrl,
  highlightsCount: n,
});
function noteV1(book, highlights, metadata) {
  return mergeFrontmatter(renderFile(book, highlights, metadata), { "kindle-sync": toFrontmatter(book, highlights.length) });
}
function noteV2(book, highlights, metadata) {
  const f = toFrontmatter(book, highlights.length);
  const flat = { "kindle-bookId": f.bookId, "kindle-title": f.title, "kindle-author": f.author, "kindle-highlightsCount": f.highlightsCount };
  if (f.asin) flat["kindle-asin"] = f.asin;
  if (f.lastAnnotatedDate) flat["kindle-lastAnnotatedDate"] = f.lastAnnotatedDate;
  if (f.bookImageUrl) flat["kindle-bookImageUrl"] = f.bookImageUrl;
  return mergeFrontmatter(renderFile(book, highlights, metadata), flat);
}

const hl = (text, location, note) => ({ id: hash(text), text, location, note });
const amazonBook = (title, author, asin, date) => ({
  id: hash(title), title, author, asin,
  url: `https://www.amazon.com/dp/${asin}`,
  imageUrl: `https://m.media-amazon.com/images/I/${asin}._SX1024.jpg`,
  lastAnnotatedDate: date,
});

const out = join(__dirname, "..", "fixtures", "kindle-plugin");
mkdirSync(out, { recursive: true });
const files = {
  // 1.x, Amazon sync: nested kindle-sync frontmatter, kindle:// links, a note, a two-line highlight.
  "Melville-Moby Dick.md": noteV1(
    amazonBook("Moby Dick; Or, The Whale", "Herman Melville", "B000FC0YNS", "2023-03-14"),
    [
      hl("Call me Ishmael.", "45"),
      hl("It is not down in any map; true places never are.", "1530", "Queequeg's island."),
      hl("There is a wisdom that is woe;\nbut there is a woe that is madness.", "7712"),
    ],
    { authorUrl: "https://www.amazon.com/Herman-Melville/e/B000AQ2A84" },
  ),
  // 1.x, My Clippings sync: no ASIN, so the location link target is empty; title has no subtitle.
  "Austen-Pride and Prejudice.md": noteV1(
    { id: hash("Pride and Prejudice"), title: "Pride and Prejudice", author: "Jane Austen" },
    [
      hl("It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.", "5"),
      hl("I could easily forgive his pride, if he had not mortified mine.", "302", "Elizabeth on Darcy."),
    ],
  ),
  // 2.x flat kindle-* properties; title over 80 characters (gray-matter folds it).
  "Shelley-Frankenstein.md": noteV2(
    amazonBook("Frankenstein; Or, The Modern Prometheus: The 1818 Text, Annotated Edition for Readers and Students", "Mary Wollstonecraft Shelley", "B0SYNTH001", "2026-03-01"),
    [hl("Beware; for I am fearless, and therefore powerful.", "4210"), hl("Nothing is so painful to the human mind as a great and sudden change.", "5120", "Grief.")],
  ),
};
for (const [name, content] of Object.entries(files)) writeFileSync(join(out, name), content);
console.log(Object.keys(files).join("\n"));
