/**
 * Web converter UI. All user-derived text is written with textContent; nothing
 * is ever assigned to innerHTML.
 */
import "./style.css";
import { convert, zipNotes, type Conversion, type InputFile } from "./convert";
import { browserRuntime } from "./runtime";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const drop = $<HTMLElement>("drop");
const input = $<HTMLInputElement>("file-input");
const pattern = $<HTMLInputElement>("pattern");
const status = $<HTMLElement>("status");
const problems = $<HTMLUListElement>("problems");
const results = $<HTMLElement>("results");
const booksEl = $<HTMLUListElement>("books");
const preview = $<HTMLPreElement>("preview");
const beta = $<HTMLElement>("beta");

let files: InputFile[] = [];
let current: Conversion | undefined;

function li(text: string, cls?: string): HTMLLIElement {
  const el = document.createElement("li");
  el.textContent = text;
  if (cls) el.className = cls;
  return el;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function render(c: Conversion): void {
  current = c;
  const ok = c.files.filter((f) => !f.error).length;
  status.textContent = `${plural(c.notes.length, "book", "books")}, ${plural(c.highlights, "highlight", "highlights")} from ${ok} of ${plural(c.files.length, "file", "files")}.`;
  problems.replaceChildren(
    ...c.files.filter((f) => f.error).map((f) => li(`${f.name}: ${f.error}`, "error")),
    ...(c.hiddenByClippingLimit
      ? [li(`${plural(c.hiddenByClippingLimit, "highlight was", "highlights were")} not exported by Kindle because of the publisher clipping limit; the notes show a warning with their locations.`, "warn")]
      : []),
    ...c.warnings
      .filter((w) => w.kind !== "clipping-limit")
      .slice(0, 50)
      .map((w) => li(w.message, "warn")),
  );
  beta.hidden = !c.usedBetaPdf;
  results.hidden = c.notes.length === 0;
  booksEl.replaceChildren(
    ...c.notes.map((n, i) => {
      const item = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = `${n.fileName} (${n.book.highlights.length})`;
      b.dataset.index = String(i);
      b.addEventListener("click", () => show(i));
      item.appendChild(b);
      return item;
    }),
  );
  if (c.notes.length) show(0);
  else preview.textContent = "";
  document.body.dataset.state = "done";
}

function show(i: number): void {
  const n = current?.notes[i];
  preview.textContent = n ? n.content : "";
  for (const b of booksEl.querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.index === String(i)));
}

async function run(): Promise<void> {
  if (!files.length) return;
  document.body.dataset.state = "working";
  status.textContent = "Converting…";
  try {
    render(await convert(files, browserRuntime, { fileNamePattern: pattern.value.trim() }));
  } catch (e) {
    status.textContent = `Conversion failed: ${e instanceof Error ? e.message : String(e)}`;
    document.body.dataset.state = "error";
  }
}

async function add(list: FileList | File[]): Promise<void> {
  const picked = Array.from(list);
  if (!picked.length) return;
  files = files.concat(await Promise.all(picked.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))));
  await run();
}

input.addEventListener("change", () => {
  if (input.files) void add(input.files).then(() => (input.value = ""));
});
for (const ev of ["dragenter", "dragover"]) {
  drop.addEventListener(ev, (e) => {
    e.preventDefault();
    drop.classList.add("over");
  });
}
for (const ev of ["dragleave", "drop"]) drop.addEventListener(ev, () => drop.classList.remove("over"));
drop.addEventListener("drop", (e) => {
  e.preventDefault();
  if (e.dataTransfer?.files) void add(e.dataTransfer.files);
});
// Dropping outside the zone must not navigate away to the file.
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => e.preventDefault());
pattern.addEventListener("change", () => void run());

$<HTMLButtonElement>("download").addEventListener("click", () => {
  if (!current?.notes.length) return;
  const blob = new Blob([zipNotes(current.notes) as BlobPart], { type: "application/zip" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "highlights.zip";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
});

$<HTMLButtonElement>("clear").addEventListener("click", () => {
  files = [];
  current = undefined;
  results.hidden = true;
  beta.hidden = true;
  problems.replaceChildren();
  status.textContent = "";
  preview.textContent = "";
  delete document.body.dataset.state;
});

document.body.dataset.ready = "true";
