#!/usr/bin/env node
/**
 * Real-app smoke test for the 1.1 switching features, inside the Obsidian desktop app
 * under Xvfb, driven over the Chrome DevTools Protocol (same setup as obsidian-smoke.mjs).
 *
 *   npm run build -w packages/obsidian-plugin && node scripts/obsidian-smoke-switch.mjs
 *
 * Vault (under .cache/obsidian-smoke-switch/): three notes written by
 * hadynz/obsidian-kindle-plugin (fixtures/kindle-plugin, one with user edits, one CRLF)
 * in "Kindle/", plus a Readwise CSV and a My Clippings.txt in "Exports/".
 * Steps: run the "Adopt notes from the Kindle plugin" command, read the dry-run modal,
 * check nothing was written, click "Adopt 3 notes", check only marker lines were added,
 * run the command again (nothing to adopt), import Exports (Readwise + clippings: the
 * adopted notes get only new highlights), rename an adopted note and re-sync, and
 * screenshot the modal and the adopted note in Reading view and Live Preview.
 * Records every network request. Prints a JSON summary; exit 0 = pass.
 */
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const OBS = process.env.OBSIDIAN_DIR ?? join(ROOT, ".cache/obsidian/obsidian-1.15.1-arm64");
const WORK = join(ROOT, ".cache/obsidian-smoke-switch");
const HOME = join(WORK, "home");
const VAULT = join(WORK, "vault");
const PORT = 9833 + Math.floor(Math.random() * 500);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fx = (rel) => readFileSync(join(ROOT, "fixtures", rel), "utf8");

const MOBY = fx("kindle-plugin/Melville-Moby Dick.md");
const MOBY_EDITED = MOBY.replace("---\n# Moby", "rating: 5\n---\n# Moby")
  .replace("## Highlights\n", "Read for the book club.\n\n## Highlights\n")
  .replace("Queequeg's island.\n\n---\n", "Queequeg's island.\n\n---\nMy own paragraph between two highlights.\n\n")
  .replace("Call me Ishmael.", "Call me Ishmael!")
  .concat("\n## Discussion questions\n\n1. Why Ishmael?\n");
const clip = (title, loc, text) => `${title}\r\n- Your Highlight on Location ${loc} | Added on Sunday, May 5, 2024 10:00:00 AM\r\n\r\n${text}\r\n==========\r\n`;
const MOBY_TITLE = "Moby Dick; Or, The Whale (Herman Melville)";

rmSync(WORK, { recursive: true, force: true });
mkdirSync(join(HOME, ".config/obsidian"), { recursive: true });
mkdirSync(join(VAULT, ".obsidian/plugins/highlights-hub"), { recursive: true });
mkdirSync(join(VAULT, "Kindle/Nested"), { recursive: true });
mkdirSync(join(VAULT, "Exports"), { recursive: true });
cpSync(join(ROOT, "packages/obsidian-plugin/dist"), join(VAULT, ".obsidian/plugins/highlights-hub"), { recursive: true });
const ORIGINAL = {
  "Kindle/Melville-Moby Dick.md": MOBY_EDITED,
  "Kindle/Austen-Pride and Prejudice.md": fx("kindle-plugin/Austen-Pride and Prejudice.md"),
  "Kindle/Nested/Shelley-Frankenstein.md": fx("kindle-plugin/Shelley-Frankenstein.md").replace(/\n/g, "\r\n"),
};
for (const [p, t] of Object.entries(ORIGINAL)) writeFileSync(join(VAULT, p), t);
writeFileSync(join(VAULT, "Notes.md"), "# My notes\n\nNothing to do with Kindle.\n");
cpSync(join(ROOT, "fixtures/readwise/synthetic-readwise-export.csv"), join(VAULT, "Exports/readwise-export.csv"));
writeFileSync(
  join(VAULT, "Exports/My Clippings.txt"),
  "\uFEFF" +
    clip(MOBY_TITLE, "1530-1531", "It is not down in any map; true places never are.") +
    clip(MOBY_TITLE, "9000-9002", "A highlight made after switching.") +
    clip("Pride and Prejudice (Austen, Jane)", "5-6", "It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife."),
);
writeFileSync(join(VAULT, ".obsidian/community-plugins.json"), JSON.stringify(["highlights-hub"]));
writeFileSync(join(VAULT, ".obsidian/app.json"), JSON.stringify({ promptDelete: false }));
writeFileSync(join(HOME, ".config/obsidian/obsidian.json"), JSON.stringify({ vaults: { hhswitch00000001: { path: VAULT, ts: Date.now(), open: true } }, updateDisabled: true }));

if (!existsSync(join(OBS, "obsidian"))) throw new Error(`Obsidian binary not found in ${OBS}`);
const env = { ...process.env, HOME, XDG_CONFIG_HOME: join(HOME, ".config") };
const proc = spawn("xvfb-run", ["-a", "-s", "-screen 0 1400x900x24", join(OBS, "obsidian"), "--no-sandbox", "--disable-gpu", `--remote-debugging-port=${PORT}`, "--remote-debugging-address=127.0.0.1"], {
  env,
  stdio: ["ignore", "pipe", "pipe"],
  detached: true,
});
let log = "";
proc.stdout.on("data", (d) => (log += d));
proc.stderr.on("data", (d) => (log += d));

const STRIP = String.raw`^(<!--|%%) (highlights-hub:(start|end)|hh-book:[0-9a-f]{16}|hh:[0-9a-f]{16} t:[0-9a-f]{16} s:adopted) (-->|%%)\r?\n`;
const result = { obsidianDir: OBS, pass: false };
// The plugin's modal, found by its title (other app dialogs may be open too).
const OUR_MODAL = `[...document.querySelectorAll(".modal-container .modal")].find((m) => m.querySelector(".modal-title")?.textContent === "Adopt notes from the Kindle plugin")`;
let browser;
try {
  for (let i = 0; i < 90 && !browser; i++) {
    await sleep(1000);
    try {
      browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${PORT}`, defaultViewport: null });
    } catch {
      /* not up yet */
    }
  }
  if (!browser) throw new Error("Obsidian did not expose the debugging port");
  let page;
  for (let i = 0; i < 60 && !page; i++) {
    for (const p of await browser.pages()) if (await p.evaluate(() => typeof window.app?.vault === "object").catch(() => false)) page = p;
    if (!page) await sleep(1000);
  }
  if (!page) throw new Error("No Obsidian window with a loaded vault");
  await page.evaluate(() => new Promise((r) => (window.app.workspace.layoutReady ? r() : window.app.workspace.onLayoutReady(r))));
  result.appVersion = await page.evaluate(() => window.electron?.ipcRenderer?.sendSync?.("version") ?? navigator.userAgent);

  const cdp = await page.createCDPSession();
  await cdp.send("Network.enable");
  const requests = [];
  cdp.on("Network.requestWillBeSent", (e) => requests.push(`${e.request.method} ${e.request.url.slice(0, 160)}`));

  result.enable = await page.evaluate(async () => {
    const pl = window.app.plugins;
    await pl.setEnable(true);
    await pl.loadManifests();
    await pl.enablePluginAndSave("highlights-hub");
    return { loaded: !!pl.plugins["highlights-hub"], version: pl.manifests["highlights-hub"]?.version, commands: Object.keys(window.app.commands.commands).filter((c) => c.startsWith("highlights-hub:")) };
  });
  await sleep(1500); // let the metadata cache index the vault
  // The first-open "trust this vault" dialog stays behind the plugin's modals; close it.
  await page.evaluate(() => document.querySelectorAll(".modal-close-button").forEach((b) => b.click()));
  await sleep(300);
  result.metadataCacheFrontmatter = await page.evaluate(() => {
    const f = window.app.vault.getAbstractFileByPath("Kindle/Melville-Moby Dick.md");
    return window.app.metadataCache.getFileCache(f)?.frontmatter ?? null;
  });
  requests.length = 0;

  // 1. Dry run through the real command.
  result.preview = await page.evaluate(async (sel) => {
    const find = () => eval(sel);
    window.app.commands.executeCommandById("highlights-hub:adopt-kindle-plugin-notes");
    for (let i = 0; i < 50 && !find(); i++) await new Promise((r) => setTimeout(r, 100));
    const modal = find();
    return { title: modal?.querySelector(".modal-title")?.textContent ?? null, text: modal?.querySelector(".modal-content")?.innerText ?? null, buttons: [...(modal?.querySelectorAll("button") ?? [])].map((b) => b.textContent) };
  }, OUR_MODAL);
  await sleep(500);
  await page.screenshot({ path: join(WORK, "1-adopt-preview.png") });
  result.unchangedAfterPreview = await page.evaluate(async (orig) => {
    const out = {};
    for (const [p, t] of Object.entries(orig)) out[p] = (await window.app.vault.adapter.read(p)) === t;
    return out;
  }, ORIGINAL);

  // 2. Confirm.
  result.confirm = await page.evaluate(async (sel) => {
    const b = [...(eval(sel)?.querySelectorAll("button") ?? [])].find((x) => /^Adopt \d+ notes?$/.test(x.textContent));
    if (!b) return { clicked: false };
    b.click();
    for (let i = 0; i < 50 && !document.querySelector(".notice"); i++) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 500));
    return { clicked: true, modalClosed: !eval(sel), notices: [...document.querySelectorAll(".notice")].map((n) => n.textContent), linkedNotes: window.app.plugins.plugins["highlights-hub"].settings.linkedNotes };
  }, OUR_MODAL);
  result.adopted = await page.evaluate(
    async (orig, strip) => {
      const re = new RegExp(strip, "gm");
      const out = {};
      for (const [p, t] of Object.entries(orig)) {
        const now = await window.app.vault.adapter.read(p);
        out[p] = { hasBlock: now.includes("highlights-hub:start"), onlyMarkersAdded: now.replace(re, "") === t, hashMarkers: (now.match(/s:adopted/g) ?? []).length };
      }
      out["Notes.md"] = { untouched: (await window.app.vault.adapter.read("Notes.md")) === "# My notes\n\nNothing to do with Kindle.\n" };
      return out;
    },
    ORIGINAL,
    STRIP,
  );

  // 3. Second run: nothing to adopt.
  result.secondRun = await page.evaluate(async (sel) => {
    const find = () => eval(sel);
    document.querySelectorAll(".notice").forEach((n) => n.remove());
    const before = {};
    for (const f of window.app.vault.getMarkdownFiles()) before[f.path] = await window.app.vault.adapter.read(f.path);
    window.app.commands.executeCommandById("highlights-hub:adopt-kindle-plugin-notes");
    for (let i = 0; i < 50 && !find(); i++) await new Promise((r) => setTimeout(r, 100));
    const modal = find();
    const text = modal?.querySelector(".modal-content")?.innerText ?? null;
    const buttons = [...(modal?.querySelectorAll("button") ?? [])].map((b) => b.textContent);
    let changed = 0;
    for (const f of window.app.vault.getMarkdownFiles()) if ((await window.app.vault.adapter.read(f.path)) !== before[f.path]) changed++;
    return { text, buttons, filesChanged: changed };
  }, OUR_MODAL);
  await page.screenshot({ path: join(WORK, "2-adopt-second-run.png") });
  await page.evaluate(() => document.querySelectorAll(".modal-close-button").forEach((b) => b.click()));

  // 4. Import Readwise CSV + My Clippings.
  result.import = await page.evaluate(async () => {
    const p = window.app.plugins.plugins["highlights-hub"];
    const r = await p.importFolder(window.app.vault.getAbstractFileByPath("Exports"));
    const moby = await window.app.vault.adapter.read("Kindle/Melville-Moby Dick.md");
    const end = moby.indexOf("<!-- highlights-hub:end -->");
    return {
      formats: r.formats.sort(),
      books: r.books,
      added: r.added,
      skipped: r.skipped,
      created: r.created,
      updated: r.updated,
      unchanged: r.unchanged,
      failed: r.failed,
      mobyNewInsideBlock: moby.indexOf("A highlight made after switching.") > 0 && moby.indexOf("A highlight made after switching.") < end,
      mobyMapLineCount: (moby.match(/true places never are/g) ?? []).length,
      mobyUserSectionAfterBlock: moby.indexOf("## Discussion questions") > end,
    };
  });
  result.resync = await page.evaluate(async () => {
    document.querySelectorAll(".modal-close-button").forEach((b) => b.click());
    const r = await window.app.plugins.plugins["highlights-hub"].resync();
    return { added: r.added, created: r.created.length, updated: r.updated.length };
  });

  // 5. Rename an adopted note in Obsidian; imports follow it.
  result.rename = await page.evaluate(async () => {
    const p = window.app.plugins.plugins["highlights-hub"];
    if (!window.app.vault.getAbstractFileByPath("Books")) await window.app.vault.createFolder("Books");
    await window.app.fileManager.renameFile(window.app.vault.getAbstractFileByPath("Kindle/Austen-Pride and Prejudice.md"), "Books/Pride and Prejudice.md");
    await new Promise((r) => setTimeout(r, 300));
    const linked = Object.values(p.settings.linkedNotes);
    const clipFile = window.app.vault.getAbstractFileByPath("Exports/My Clippings.txt");
    await window.app.vault.append(clipFile, "Pride and Prejudice (Austen, Jane)\r\n- Your Highlight on Location 900-901 | Added on Sunday, May 5, 2024 10:00:00 AM\r\n\r\nA later Austen highlight.\r\n==========\r\n");
    const r = await p.resync();
    const saved = JSON.parse(await window.app.vault.adapter.read(".obsidian/plugins/highlights-hub/data.json"));
    return { followed: linked.includes("Books/Pride and Prejudice.md"), stale: linked.includes("Kindle/Austen-Pride and Prejudice.md"), updated: r.updated, created: r.created, savedLinks: Object.values(saved.linkedNotes ?? {}).includes("Books/Pride and Prejudice.md") };
  });

  // 6. Screenshots of the adopted note.
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press("Escape");
    await sleep(200);
  }
  await page.evaluate(async () => {
    document.querySelectorAll(".modal-close-button").forEach((b) => b.click());
    document.querySelectorAll(".notice").forEach((n) => n.remove());
    await window.app.workspace.getLeaf().openFile(window.app.vault.getAbstractFileByPath("Kindle/Melville-Moby Dick.md"));
  });
  await sleep(1200);
  await page.evaluate(() => window.app.workspace.activeLeaf?.setViewState({ type: "markdown", state: { ...window.app.workspace.activeLeaf.getViewState().state, mode: "preview" } }));
  await sleep(1200);
  result.reading = await page.evaluate(() => {
    const el = window.app.workspace.activeLeaf.view.containerEl.querySelector(".markdown-reading-view, .markdown-preview-view");
    const t = el?.innerText ?? "";
    return { markersVisible: /highlights-hub:|hh:[0-9a-f]{16}|hh-book:/.test(t), hasNewHighlight: t.includes("A highlight made after switching."), hasBlockRefText: t.includes("Call me Ishmael!") };
  });
  await page.screenshot({ path: join(WORK, "3-adopted-note-reading.png") });
  await page.evaluate(async () => {
    const leaf = window.app.workspace.activeLeaf;
    await leaf.setViewState({ type: "markdown", state: { ...leaf.getViewState().state, mode: "source", source: false } });
    leaf.view.editor?.setCursor({ line: 0, ch: 0 });
  });
  await sleep(1200);
  await page.screenshot({ path: join(WORK, "4-adopted-note-live-preview.png") });

  result.requests = requests;
  result.consoleErrorsSample = log.split("\n").filter((l) => /highlights|Error/i.test(l)).slice(0, 10);
  const adopted = Object.entries(result.adopted).filter(([p]) => p !== "Notes.md");
  result.pass =
    result.enable.loaded &&
    result.enable.commands.includes("highlights-hub:adopt-kindle-plugin-notes") &&
    result.preview.title === "Adopt notes from the Kindle plugin" &&
    /Found 3 notes with 7 highlights/.test(result.preview.text ?? "") &&
    result.preview.buttons.includes("Adopt 3 notes") &&
    Object.values(result.unchangedAfterPreview).every(Boolean) &&
    result.confirm.clicked &&
    result.confirm.modalClosed &&
    adopted.every(([, v]) => v.hasBlock && v.onlyMarkersAdded) &&
    result.adopted["Notes.md"].untouched &&
    /No new notes to adopt/.test(result.secondRun.text ?? "") &&
    result.secondRun.filesChanged === 0 &&
    result.import.failed.length === 0 &&
    JSON.stringify(result.import.formats) === JSON.stringify(["kindle-clippings", "readwise-csv"]) &&
    result.import.mobyNewInsideBlock &&
    result.import.mobyMapLineCount === 1 &&
    result.import.mobyUserSectionAfterBlock &&
    result.import.updated.includes("Kindle/Melville-Moby Dick.md") &&
    result.resync.added === 0 &&
    result.resync.updated === 0 &&
    result.rename.followed &&
    !result.rename.stale &&
    result.rename.savedLinks &&
    JSON.stringify(result.rename.updated) === JSON.stringify(["Books/Pride and Prejudice.md"]) &&
    result.rename.created.length === 0 &&
    !result.reading.markersVisible &&
    result.reading.hasNewHighlight &&
    result.requests.filter((r) => !/^\w+ (blob|data|app|capacitor):/.test(r)).length === 0;
} catch (e) {
  result.error = String(e?.stack ?? e);
  result.log = log.slice(-3000);
} finally {
  try {
    await browser?.disconnect();
  } catch {}
  try {
    process.kill(-proc.pid, "SIGTERM");
  } catch {}
}
result.screenshots = ["1-adopt-preview.png", "2-adopt-second-run.png", "3-adopted-note-reading.png", "4-adopted-note-live-preview.png"].map((n) => join(WORK, n)).filter(existsSync);
console.log(JSON.stringify(result, null, 2));
process.exit(result.pass ? 0 : 1);
