#!/usr/bin/env node
/**
 * Real-app smoke test: runs the built plugin inside the Obsidian desktop app
 * (Linux arm64/x64 tarball) under Xvfb, driven over the Chrome DevTools Protocol.
 *
 *   OBSIDIAN_DIR=.cache/obsidian/obsidian-1.15.1-arm64 node scripts/obsidian-smoke.mjs
 *
 * Everything lives under .cache/obsidian-smoke/ (HOME, XDG_CONFIG_HOME and the vault
 * are redirected there), so nothing outside the repo is touched.
 * Steps: copy dist/ into <vault>/.obsidian/plugins/highlights-hub, copy fixtures to
 * <vault>/Exports, start Obsidian, enable the plugin, run importFolder + resync through
 * the plugin instance, record network requests made during the import, open the
 * settings tab and take screenshots. Also checks marker syntax: every new note uses
 * HTML-comment markers, and a note converted by hand to Obsidian %% markers keeps
 * them on re-sync. Records which marker lines Live Preview displays
 * (observation only: Obsidian shows comments of both syntaxes, dimmed, in Editing view).
 * Prints a JSON summary; exit 0 = pass.
 */
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const OBS = process.env.OBSIDIAN_DIR ?? join(ROOT, ".cache/obsidian/obsidian-1.15.1-arm64");
const WORK = join(ROOT, ".cache/obsidian-smoke");
const HOME = join(WORK, "home");
const VAULT = join(WORK, "vault");
const PORT = 9333 + Math.floor(Math.random() * 500);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

rmSync(WORK, { recursive: true, force: true });
mkdirSync(join(HOME, ".config/obsidian"), { recursive: true });
mkdirSync(join(VAULT, ".obsidian/plugins/highlights-hub"), { recursive: true });
cpSync(join(ROOT, "packages/obsidian-plugin/dist"), join(VAULT, ".obsidian/plugins/highlights-hub"), { recursive: true });
cpSync(join(ROOT, "fixtures"), join(VAULT, "Exports"), { recursive: true });
rmSync(join(VAULT, "Exports/SOURCES.md"));
rmSync(join(VAULT, "Exports/kindle-plugin"), { recursive: true }); // notes, not exports (covered by obsidian-smoke-switch.mjs)
writeFileSync(join(VAULT, ".obsidian/community-plugins.json"), JSON.stringify(["highlights-hub"]));
writeFileSync(join(VAULT, ".obsidian/app.json"), JSON.stringify({ promptDelete: false }));
writeFileSync(join(HOME, ".config/obsidian/obsidian.json"), JSON.stringify({ vaults: { hhsmoke0000000001: { path: VAULT, ts: Date.now(), open: true } }, updateDisabled: true }));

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

const result = { obsidianDir: OBS, pass: false };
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
  result.appVersion = await page.evaluate(() => (window.electron?.ipcRenderer?.sendSync?.("version") ?? navigator.userAgent));

  // Leave restricted mode and enable the plugin (what the user does in Settings → Community plugins).
  result.enable = await page.evaluate(async () => {
    const pl = window.app.plugins;
    await pl.setEnable(true);
    await pl.loadManifests();
    await pl.enablePluginAndSave("highlights-hub");
    const p = pl.plugins["highlights-hub"];
    return {
      loaded: !!p,
      manifest: pl.manifests["highlights-hub"],
      commands: Object.keys(window.app.commands.commands).filter((c) => c.startsWith("highlights-hub:")),
    };
  });
  await page.screenshot({ path: join(WORK, "1-after-enable.png") });

  const cdp = await page.createCDPSession();
  await cdp.send("Network.enable");
  const requests = [];
  let recording = false;
  cdp.on("Network.requestWillBeSent", (e) => recording && requests.push(`${e.request.method} ${e.request.url.slice(0, 160)}`));

  recording = true;
  result.import = await page.evaluate(async () => {
    const p = window.app.plugins.plugins["highlights-hub"];
    const r = await p.importFolder(window.app.vault.getAbstractFileByPath("Exports"));
    return { files: r.files, parsed: r.parsed, books: r.books, added: r.added, created: r.created.length, failed: r.failed, unsupported: r.unsupported, formats: r.formats.sort() };
  });
  await sleep(1000);
  await page.screenshot({ path: join(WORK, "2-import-report.png") });
  result.resync = await page.evaluate(async () => {
    document.querySelectorAll(".modal-close-button").forEach((b) => b.click());
    const r = await window.app.plugins.plugins["highlights-hub"].resync();
    return { added: r.added, created: r.created.length, updated: r.updated.length, unchanged: r.unchanged.length };
  });
  recording = false;
  result.requestsDuringImport = requests;

  // Marker syntax in the real app.
  result.markers = await page.evaluate(async () => {
    const HTML_ANY = /<!--\s*(highlights-hub:|hh:|hh-book:|hh-limit:)/;
    const OBS_ANY = /%% (highlights-hub:|hh:|hh-book:|hh-limit:)/;
    const syntaxOf = (t) => (HTML_ANY.test(t) && OBS_ANY.test(t) ? "mixed" : HTML_ANY.test(t) ? "html" : OBS_ANY.test(t) ? "obsidian" : "none");
    const notes = window.app.vault.getMarkdownFiles().filter((f) => f.path.startsWith("Highlights/"));
    const counts = {};
    for (const f of notes) {
      const s = syntaxOf(await window.app.vault.read(f));
      counts[s] = (counts[s] ?? 0) + 1;
    }
    // A note in the other marker syntax (hand-converted, or made by an older version), last highlight missing:
    // re-sync must restore it and keep that note's syntax.
    const p = window.app.plugins.plugins["highlights-hub"];
    const written = Object.keys(counts).length === 1 ? Object.keys(counts)[0] : "mixed";
    const toOther =
      written === "html"
        ? (t) => t.replace(/<!-- ((?:highlights-hub|hh|hh-book|hh-limit):[^\n]*?) -->/g, "%% $1 %%")
        : (t) => t.replace(/%% ((?:highlights-hub|hh|hh-book|hh-limit):[^\n]*?) %%/g, "<!-- $1 -->");
    const entryRe = written === "html" ? /%% hh:/g : /<!-- hh:/g;
    const endMarker = written === "html" ? "%% highlights-hub:end %%" : "<!-- highlights-hub:end -->";
    let legacy = null;
    for (const f of notes) {
      if (f.basename.startsWith("Pride and Prejudice")) continue;
      const t = await window.app.vault.read(f);
      const other = toOther(t);
      if ((other.match(entryRe) ?? []).length < 2) continue;
      const lastEntry = other.lastIndexOf(written === "html" ? "%% hh:" : "<!-- hh:");
      const end = other.indexOf(endMarker);
      const trimmed = other.slice(0, lastEntry) + other.slice(end);
      await window.app.vault.modify(f, trimmed);
      const r = await p.resync();
      const after = await window.app.vault.read(f);
      const r2 = await p.resync();
      legacy = { path: f.path, written, before: syntaxOf(trimmed), added: r.added, updated: r.updated, after: syntaxOf(after), restoredEntries: (after.match(entryRe) ?? []).length === (other.match(entryRe) ?? []).length, secondResyncAdded: r2.added, secondResyncUpdated: r2.updated.length };
      break;
    }
    return { syntaxCounts: counts, legacy };
  });

  result.vault = await page.evaluate(async () => {
    const notes = window.app.vault.getMarkdownFiles().filter((f) => f.path.startsWith("Highlights/"));
    const pdfNote = notes.find((f) => f.basename.startsWith("The Pragmatic Reader") || f.basename.includes("Notebook")) ?? null;
    const sample = notes.find((f) => f.basename.startsWith("Pride and Prejudice"));
    return {
      notes: notes.length,
      sampleNote: sample ? (await window.app.vault.read(sample)).slice(0, 1200) : null,
      pdfNote: pdfNote?.path ?? null,
    };
  });

  // Open a note and the settings tab for screenshots.
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press("Escape");
    await sleep(200);
  }
  await page.evaluate(async () => {
    document.querySelectorAll(".modal-close-button").forEach((b) => b.click());
    document.querySelectorAll(".notice").forEach((n) => n.remove());
    const f = window.app.vault.getMarkdownFiles().find((x) => x.path.startsWith("Highlights/Pride and Prejudice"));
    if (f) await window.app.workspace.getLeaf().openFile(f);
  });
  await sleep(1500);
  // Live Preview explicitly (mode "source" with source:false), cursor parked at the top.
  const livePreviewCheck = async () => {
    await page.evaluate(async () => {
      const leaf = window.app.workspace.activeLeaf;
      await leaf.setViewState({ type: "markdown", state: { ...leaf.getViewState().state, mode: "source", source: false } });
      leaf.view.editor?.setCursor({ line: 0, ch: 0 });
      leaf.view.editor?.blur?.();
      document.activeElement?.blur?.();
    });
    await sleep(1200);
    return page.evaluate(() => {
      const view = window.app.workspace.activeLeaf.view;
      const root = view.containerEl.querySelector(".markdown-source-view");
      const lines = [...view.containerEl.querySelectorAll(".cm-content .cm-line")];
      const visible = lines.map((l) => l.innerText).filter((t) => /highlights-hub:|hh:[0-9a-f]|hh-book:|hh-limit:|%%|<!--/.test(t));
      return {
        file: view.file?.path ?? null,
        livePreview: !!root?.classList.contains("is-live-preview"),
        renderedLines: lines.length,
        calloutRendered: !!view.containerEl.querySelector(".cm-content .callout"),
        visibleMarkerLines: visible,
      };
    });
  };
  result.livePreview = await livePreviewCheck();
  await page.screenshot({ path: join(WORK, "3-note-live-preview.png") });
  await page.evaluate(() => window.app.workspace.activeLeaf?.setViewState({ type: "markdown", state: { ...window.app.workspace.activeLeaf.getViewState().state, mode: "preview" } }));
  await sleep(1000);
  await page.screenshot({ path: join(WORK, "3b-note-reading.png") });
  // For comparison: the legacy HTML-marker note in Live Preview (markers show as dimmed lines).
  if (result.markers.legacy) {
    await page.evaluate(async (path) => window.app.workspace.getLeaf().openFile(window.app.vault.getAbstractFileByPath(path)), result.markers.legacy.path);
    await sleep(1000);
    result.livePreviewLegacyHtml = await livePreviewCheck();
    await page.screenshot({ path: join(WORK, "3c-legacy-html-live-preview.png") });
  }
  result.settingsOpen = await page.evaluate(() => {
    try {
      window.app.commands.executeCommandById("app:open-settings");
      const tab = window.app.setting.openTabById("highlights-hub");
      return { ok: true, tab: !!tab, active: window.app.setting.activeTab?.id ?? null };
    } catch (e) {
      return { ok: false, error: String(e) };
    }
  });
  await sleep(1500);
  await page.screenshot({ path: join(WORK, "4-settings.png") });
  // Read the rendered tab from the tab object itself (newer Obsidian may show settings in its own window).
  result.settingsText = await page.evaluate(() => [...(window.app.setting.activeTab?.containerEl.querySelectorAll(".setting-item-name") ?? [])].map((e) => e.textContent));
  result.pages = await Promise.all((await browser.pages()).map((p) => p.url()));
  for (const p of await browser.pages()) {
    if (p !== page && (await p.$(".setting-item-name").catch(() => null))) await p.screenshot({ path: join(WORK, "4-settings.png") });
  }
  result.consoleErrorsSample = log.split("\n").filter((l) => /highlights|Error/i.test(l)).slice(0, 10);

  result.pass =
    result.enable.loaded &&
    result.enable.commands.length === 4 &&
    result.import.failed.length === 0 &&
    result.import.formats.includes("kindle-pdf") &&
    result.import.formats.includes("kobo") &&
    result.resync.added === 0 &&
    result.resync.updated === 0 &&
    JSON.stringify(Object.keys(result.markers.syntaxCounts)) === JSON.stringify(["html"]) &&
    result.markers.legacy?.before === "obsidian" &&
    result.markers.legacy.after === "obsidian" &&
    result.markers.legacy.added >= 1 &&
    result.markers.legacy.restoredEntries &&
    result.markers.legacy.secondResyncAdded === 0 &&
    result.markers.legacy.secondResyncUpdated === 0 &&
    result.livePreview.livePreview &&
    result.livePreview.renderedLines > 0 &&
    result.livePreview.calloutRendered &&
    result.settingsText.includes("Output folder") &&
    result.requestsDuringImport.filter((r) => !/^\w+ (blob|data|app|capacitor):/.test(r)).length === 0;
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
result.screenshots = ["1-after-enable.png", "2-import-report.png", "3-note-live-preview.png", "3b-note-reading.png", "3c-legacy-html-live-preview.png", "4-settings.png"].map((n) => join(WORK, n)).filter(existsSync);
console.log(JSON.stringify(result, null, 2));
process.exit(result.pass ? 0 : 1);
