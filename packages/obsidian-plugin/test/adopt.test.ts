import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { App, ButtonComponent, Modal, Notice, resetMockState, Setting } from "./obsidian-mock";
import HighlightsHubPlugin from "../src/main";
import { AdoptPreviewModal } from "../src/ui";
import { DEFAULT_SETTINGS, sanitizeSettings } from "../src/settings";
import { FIXTURES, trapNetwork } from "./helpers";
import { LEGACY_DEFAULT_HIGHLIGHT_TEMPLATES } from "@highlights-hub/core";
import type { App as ObsidianApp } from "obsidian";

const asApp = (a: App) => a as unknown as ObsidianApp;
const fixture = (rel: string) => readFileSync(join(FIXTURES, rel), "utf8");
const MOBY = fixture("kindle-plugin/Melville-Moby Dick.md");
const AUSTEN = fixture("kindle-plugin/Austen-Pride and Prejudice.md");
const SHELLEY = fixture("kindle-plugin/Shelley-Frankenstein.md");
const stripMarkers = (s: string) => s.replace(/^(<!--|%%) (highlights-hub:(start|end)|hh-book:[0-9a-f]{16}|hh:[0-9a-f]{16} t:[0-9a-f]{16} s:adopted) (-->|%%)\r?\n/gm, "");

/** The Moby Dick note after a user worked in it: own frontmatter key, text above, between and after the highlights, an edited highlight. */
const MOBY_EDITED = MOBY.replace("---\n# Moby", "rating: 5\n---\n# Moby")
  .replace("## Highlights\n", "Read for the book club.\n\n## Highlights\n")
  .replace("Queequeg's island.\n\n---\n", "Queequeg's island.\n\n---\nMy own paragraph between two highlights.\n\n")
  .replace("Call me Ishmael.", "Call me Ishmael!")
  .concat("\n## Discussion questions\n\n1. Why Ishmael?\n");
const CUSTOM_TEMPLATE = MOBY.replace(/ — location: \[(\d+)\]\([^)]*\)/g, " (loc $1)");

async function loadPlugin(app: App): Promise<HighlightsHubPlugin> {
  const p = new HighlightsHubPlugin(asApp(app), { id: "highlights-hub" } as never);
  await p.onload();
  return p;
}

async function kindleVault(): Promise<App> {
  const app = new App();
  await app.vault.seed("Kindle/Melville-Moby Dick.md", MOBY_EDITED);
  await app.vault.seed("Kindle/Austen-Pride and Prejudice.md", AUSTEN);
  await app.vault.seed("Kindle/Nested/Shelley-Frankenstein.md", SHELLEY.replace(/\n/g, "\r\n"));
  await app.vault.seed("Kindle/Custom-Template.md", CUSTOM_TEMPLATE);
  await app.vault.seed("Notes/Ordinary.md", "---\ntags: [x]\n---\nI wrote about kindle-sync here.\n");
  return app;
}

const snapshot = (app: App) => Object.fromEntries(app.vault.getMarkdownFiles().map((f) => [f.path, app.vault.text(f.path)]));
const button = (label: RegExp) => Setting.all.flatMap((s) => s.controls).find((c): c is ButtonComponent => c instanceof ButtonComponent && label.test(c.text));
const modalText = (m: Modal | AdoptPreviewModal) => {
  const mm = m as unknown as Modal;
  return [mm.titleEl.text, ...mm.contentEl.allText()].join("\n");
};

const clip = (title: string, loc: string, text: string) => `${title}\r\n- Your Highlight on Location ${loc} | Added on Sunday, May 5, 2024 10:00:00 AM\r\n\r\n${text}\r\n==========\r\n`;

let net: ReturnType<typeof trapNetwork>;
beforeEach(() => {
  resetMockState();
  net = trapNetwork();
});
afterEach(() => {
  expect(net.calls).toEqual([]);
  net.restore();
});

describe("Adopt notes from the Kindle plugin", () => {
  it("registers the command", async () => {
    const p = await loadPlugin(new App());
    const cmd = (p as unknown as { commands: { id: string; name: string }[] }).commands.find((c) => c.id === "adopt-kindle-plugin-notes")!;
    expect(cmd.name).toBe("Adopt notes from the Kindle plugin");
  });

  it("previews N notes and M highlights without writing anything", async () => {
    const app = await kindleVault();
    const before = snapshot(app);
    const writes = app.vault.writes.length;
    const p = await loadPlugin(app);
    const modal = (await p.previewAdoption())!;
    expect(modal).toBeInstanceOf(AdoptPreviewModal);
    const text = modalText(modal);
    expect(text).toContain("Found 3 notes with 7 highlights from the Kindle plugin.");
    expect(text).toContain("1 highlight was edited after syncing; it is kept as you wrote it.");
    expect(text).toContain("Kindle/Melville-Moby Dick.md: 3 highlights");
    expect(text).toContain("Kindle/Nested/Shelley-Frankenstein.md: 2 highlights");
    expect(text).toMatch(/Kindle\/Custom-Template\.md: Line \d+: .*default highlight template/);
    expect(text).not.toContain("Ordinary");
    expect(button(/^Adopt 3 notes$/)).toBeDefined();
    // Cancel: nothing written.
    await button(/^Cancel$/)!.click();
    expect(snapshot(app)).toEqual(before);
    expect(app.vault.writes.length).toBe(writes);
    expect(p.settings.linkedNotes).toEqual({});
  });

  it("adopts on confirm: marker lines only, user edits kept, nothing deleted; a second run changes nothing", async () => {
    const app = await kindleVault();
    const before = snapshot(app);
    const p = await loadPlugin(app);
    await p.previewAdoption();
    const writesBefore = app.vault.writes.length;
    await button(/^Adopt 3 notes$/)!.click();
    expect(Notice.log).toContain("Kindle plugin notes adopted: 3 notes, 7 highlights.");
    const after = snapshot(app);
    expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort()); // no file created, moved or deleted
    expect(app.vault.writes.slice(writesBefore).every((w) => w.op === "process")).toBe(true);
    for (const path of ["Kindle/Melville-Moby Dick.md", "Kindle/Austen-Pride and Prejudice.md", "Kindle/Nested/Shelley-Frankenstein.md"]) {
      expect(after[path]).toContain("highlights-hub:start");
      expect(stripMarkers(after[path]!)).toBe(before[path]);
    }
    expect(after["Kindle/Custom-Template.md"]).toBe(CUSTOM_TEMPLATE);
    expect(after["Notes/Ordinary.md"]).toBe(before["Notes/Ordinary.md"]);
    const moby = after["Kindle/Melville-Moby Dick.md"]!;
    expect(moby).toContain("rating: 5\n");
    expect(moby.indexOf("## Discussion questions")).toBeGreaterThan(moby.indexOf("<!-- highlights-hub:end -->"));
    expect(Object.values(p.settings.linkedNotes)).toContain("Kindle/Nested/Shelley-Frankenstein.md");

    // Second run: preview reports nothing to adopt, no writes.
    resetMockState();
    const writes2 = app.vault.writes.length;
    const m2 = (await p.previewAdoption())!;
    expect(modalText(m2)).toContain("No new notes to adopt. 3 notes were adopted before");
    expect(button(/^Adopt/)).toBeUndefined();
    expect(snapshot(app)).toEqual(after);
    expect(app.vault.writes.length).toBe(writes2);
  });

  it("later My Clippings imports append only new highlights to the adopted notes, wherever they are", async () => {
    const app = await kindleVault();
    const p = await loadPlugin(app);
    await p.adopt((await p.previewAdoption())!.plan);
    const adopted = snapshot(app);
    const moby = "Moby Dick; Or, The Whale (Herman Melville)";
    const clippings =
      "\uFEFF" +
      clip(moby, "1530-1531", "It is not down in any map; true places never are.") +
      clip(moby, "9000-9002", "A highlight made after switching.") +
      clip("Pride and Prejudice (Austen, Jane)", "5-6", "It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.") +
      clip("A New Book (Someone)", "10-11", "Fresh text.");
    await app.vault.seed("Exports/My Clippings.txt", clippings);
    const r = (await p.importFolder(app.vault.getFolderByPath("Exports") as never))!;
    expect(r.added).toBe(2); // the new Moby Dick highlight + the new book
    expect(r.skipped).toBe(2);
    expect(r.updated).toEqual(["Kindle/Melville-Moby Dick.md"]);
    expect(r.unchanged).toEqual(["Kindle/Austen-Pride and Prejudice.md"]);
    expect(r.created).toEqual(["Highlights/A New Book - Someone.md"]);
    const mobyNow = app.vault.text("Kindle/Melville-Moby Dick.md")!;
    const endAt = adopted["Kindle/Melville-Moby Dick.md"]!.indexOf("<!-- highlights-hub:end -->");
    expect(mobyNow.startsWith(adopted["Kindle/Melville-Moby Dick.md"]!.slice(0, endAt))).toBe(true);
    expect(mobyNow.endsWith(adopted["Kindle/Melville-Moby Dick.md"]!.slice(endAt))).toBe(true);
    expect(mobyNow.slice(endAt)).toContain("A highlight made after switching.");
    // The edited highlight ("Call me Ishmael!") is not in this export; nothing re-adds the original either.
    expect(mobyNow.match(/Call me Ishmael/g)).toHaveLength(1);
    // Re-sync is a no-op.
    const again = (await p.resync())!;
    expect(again.added).toBe(0);
    expect(again.updated).toEqual([]);
  });

  it("follows adopted notes that are renamed or moved", async () => {
    const app = await kindleVault();
    const p = await loadPlugin(app);
    await p.adopt((await p.previewAdoption())!.plan);
    await app.vault.rename(app.vault.getFileByPath("Kindle/Austen-Pride and Prejudice.md")!, "Books/Austen/Pride and Prejudice.md");
    expect(Object.values(p.settings.linkedNotes)).toContain("Books/Austen/Pride and Prejudice.md");
    expect(Object.values(p.settings.linkedNotes)).not.toContain("Kindle/Austen-Pride and Prejudice.md");
    await app.vault.seed("Exports/My Clippings.txt", clip("Pride and Prejudice (Austen, Jane)", "900-901", "A later Austen highlight."));
    const r = (await p.importFolder(app.vault.getFolderByPath("Exports") as never))!;
    expect(r.updated).toEqual(["Books/Austen/Pride and Prejudice.md"]);
    expect(r.created).toEqual([]);
    // Settings survive a reload.
    const reloaded = sanitizeSettings(await (p as unknown as { loadData(): Promise<unknown> }).loadData());
    expect(reloaded.linkedNotes).toEqual(p.settings.linkedNotes);
  });

  it("ignores a stale link (note moved outside Obsidian) and creates a normal note", async () => {
    const app = await kindleVault();
    const p = await loadPlugin(app);
    await p.adopt((await p.previewAdoption())!.plan);
    // A move outside Obsidian fires no rename event: the link points at a path that no longer exists.
    for (const k of Object.keys(p.settings.linkedNotes)) if (p.settings.linkedNotes[k] === "Kindle/Austen-Pride and Prejudice.md") p.settings.linkedNotes[k] = "Gone/Austen.md";
    await app.vault.seed("Exports/My Clippings.txt", clip("Pride and Prejudice (Austen, Jane)", "900-901", "A later Austen highlight."));
    const r = (await p.importFolder(app.vault.getFolderByPath("Exports") as never))!;
    expect(r.created).toEqual(["Highlights/Pride and Prejudice - Jane Austen.md"]);
    expect(app.vault.text("Kindle/Melville-Moby Dick.md")).not.toContain("Austen highlight");
  });
});

describe("Readwise CSV in the plugin", () => {
  it("imports the Readwise export by folder import, and a later Kindle import of a subtitled title updates the same note", async () => {
    const app = new App();
    await app.vault.seed("Exports/readwise-data.csv", new Uint8Array(readFileSync(join(FIXTURES, "readwise/synthetic-readwise-export.csv"))));
    const p = await loadPlugin(app);
    const r = (await p.importFolder(app.vault.getFolderByPath("Exports") as never))!;
    expect(r.formats).toEqual(["readwise-csv"]);
    expect(r.books).toBe(7);
    expect(r.added).toBe(12);
    expect(r.created).toContain("Highlights/Moby Dick - Herman Melville.md");
    expect(app.vault.text("Highlights/Moby Dick - Herman Melville.md")).toContain('  - "sea-stories"');

    await app.vault.seed(
      "Exports/My Clippings.txt",
      clip("Frankenstein: The 1818 Text (Shelley, Mary Wollstonecraft)", "3000-3001", "Beware; for I am fearless, and therefore powerful.") +
        clip("Frankenstein: The 1818 Text (Shelley, Mary Wollstonecraft)", "3100-3101", "A highlight only on the Kindle."),
    );
    const r2 = (await p.resync())!;
    expect(r2.created).toEqual([]);
    expect(r2.updated).toEqual(["Highlights/Frankenstein - Mary Wollstonecraft Shelley.md"]);
    expect(r2.added).toBe(1);
    const note = app.vault.text("Highlights/Frankenstein - Mary Wollstonecraft Shelley.md")!;
    expect(note.match(/Beware; for I am fearless/g)).toHaveLength(1);
    expect(note).toContain("A highlight only on the Kindle.");
  });
});

describe("settings upgrade", () => {
  it("upgrades an untouched 1.0 default highlight template and keeps custom ones", () => {
    expect(sanitizeSettings({ highlightTemplate: LEGACY_DEFAULT_HIGHLIGHT_TEMPLATES[0] }).highlightTemplate).toBe(DEFAULT_SETTINGS.highlightTemplate);
    expect(sanitizeSettings({ highlightTemplate: "{{quote}}" }).highlightTemplate).toBe("{{quote}}");
    expect(DEFAULT_SETTINGS.highlightTemplate).toContain("{{tags}}");
  });

  it("sanitises linked notes and never shares the defaults object", () => {
    const s = sanitizeSettings({ linkedNotes: { "0123456789abcdef": "A.md", bad: "B.md", fedcba9876543210: 5 } });
    expect(s.linkedNotes).toEqual({ "0123456789abcdef": "A.md" });
    s.linkedNotes.x = "y";
    expect(DEFAULT_SETTINGS.linkedNotes).toEqual({});
    expect(sanitizeSettings(null).linkedNotes).not.toBe(DEFAULT_SETTINGS.linkedNotes);
  });
});
