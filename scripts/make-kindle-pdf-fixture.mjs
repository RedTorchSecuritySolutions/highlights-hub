// Generates fixtures/kindle-pdf/synthetic-kindle-notebook.pdf (SYNTHETIC).
// Layout follows the public description of the Kindle "email notebook as PDF"
// export (title, "by <authors>", then "Highlight (<colour>) [and Note] | Page N"
// headings, text, optional note paragraph; no chapter titles on device exports).
// It is NOT a real Amazon file: the real layout is UNVERIFIED.
// Run: node scripts/make-kindle-pdf-fixture.mjs
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// Each page: list of [fontSize, text] lines or null for a paragraph gap.
const pages = [
  [
    [20, "Pride and Prejudice"],
    [11, "by Austen, Jane"],
    null,
    [10, "Highlight (yellow) | Page 1"],
    [12, "It is a truth universally acknowledged, that a single man in"],
    [12, "possession of a good fortune, must be in want of a wife."],
    null,
    [10, "Highlight (blue) and Note | Page 5"],
    [12, "I could easily forgive his pride, if he had not mortified mine."],
    null,
    [12, "Pride wounded. Compare with Darcy's letter."],
    null,
    [10, "Highlight (pink) and Note | Page 31"],
    [12, "Happiness in marriage is entirely a matter of chance."],
  ],
  [
    [12, "Charlotte's pragmatism, the note continues on the next page."],
    null,
    [10, "Bookmark | Page 50"],
    null,
    [10, "Note | Page 61"],
    [12, "A standalone note with no highlight."],
    null,
    [10, "Highlight (orange) | Page 88"],
    [12, "Vanity and pride are different things, though the words are often used"],
    [12, "synonymously. A person may be proud without being vain."],
  ],
];

const esc = (s) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
const objects = [];
const add = (body) => {
  objects.push(body);
  return objects.length;
};

const fontId = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
const pagesId = objects.length + 1 + pages.length * 2; // reserved below
const pageIds = [];
for (const lines of pages) {
  let y = 800;
  let ops = "";
  for (const line of lines) {
    if (line === null) {
      y -= 14; // paragraph gap
      continue;
    }
    const [size, text] = line;
    ops += `BT /F1 ${size} Tf 50 ${y} Td (${esc(text)}) Tj ET\n`;
    y -= size + 4;
  }
  const contentId = add(`<< /Length ${Buffer.byteLength(ops, "latin1")} >>\nstream\n${ops}endstream`);
  const pageId = add(
    `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`,
  );
  pageIds.push(pageId);
}
const realPagesId = add(`<< /Type /Pages /Kids [${pageIds.map((i) => `${i} 0 R`).join(" ")}] /Count ${pageIds.length} >>`);
if (realPagesId !== pagesId) throw new Error(`pages id mismatch ${realPagesId} != ${pagesId}`);
const catalogId = add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);

let pdf = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
const offsets = [];
objects.forEach((body, i) => {
  offsets.push(Buffer.byteLength(pdf, "latin1"));
  pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
});
const xref = Buffer.byteLength(pdf, "latin1");
pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
for (const off of offsets) pdf += `${String(off).padStart(10, "0")} 00000 n \n`;
pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;

const out = join(root, "fixtures", "kindle-pdf", "synthetic-kindle-notebook.pdf");
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, Buffer.from(pdf, "latin1"));
console.log("wrote", out, Buffer.byteLength(pdf, "latin1"), "bytes");
