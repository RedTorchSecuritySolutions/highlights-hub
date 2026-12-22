import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { App, FakeEl, Modal, Notice, resetMockState, Setting, TextAreaComponent, TextComponent, ButtonComponent } from "./obsidian-mock";
import HighlightsHubPlugin from "../src/main";
import { importSources, listSourceFiles, readVaultSources, summarize } from "../src/importer";
import { obsidianRuntime } from "../src/runtime";
import { DEFAULT_SETTINGS, sanitizeSettings } from "../src/settings";
import { HighlightsHubSettingTab, PDF_BETA_NOTE, ReportModal } from "../src/ui";
import { appWithFixtures, fixtureFiles, trapNetwork } from "./helpers";
import type { App as ObsidianApp } from "obsidian";

const asApp = (a: App) => a as unknown as ObsidianApp;

async function loadPlugin(app = new App()): Promise<HighlightsHubPlugin> {
  const p = new HighlightsHubPlugin(asApp(app), { id: "highlights-hub" } as never);
  await p.onload();
  return p;
}

const notes = (app: App) => app.vault.getMarkdownFiles().map((f) => f.path).sort();

let net: ReturnType<typeof trapNetwork>;
beforeEach(() => {
  resetMockState();
  net = trapNetwork();
});
afterEach(() => {
  net.restore();
});

describe("plugin wiring", () => {
  it("registers four commands with sentence-case names and no default hotkeys", async () => {
    const p = await loadPlugin();
    const cmds = (p as unknown as { commands: { id: string; name: string; hotkeys?: unknown }[] }).commands;
    expect(cmds.map((c) => c.id)).toEqual(["import-files", "import-folder", "resync", "adopt-kindle-plugin-notes"]);
    for (const c of cmds) {
      expect(c.hotkeys).toBeUndefined();
      expect(c.name[0]).toBe(c.name[0]!.toUpperCase());
      // Sentence case; proper nouns (Kindle) keep their capital.
      expect(c.name.slice(1).replace(/\bKindle\b/g, "kindle")).toBe(c.name.slice(1).toLowerCase());
      expect(c.name.toLowerCase()).not.toContain("highlights hub"); // Obsidian prefixes the plugin name
    }
  });

  it("loads defaults and sanitises stored settings", async () => {
    expect((await loadPlugin()).settings).toEqual(DEFAULT_SETTINGS);
    const s = sanitizeSettings({ outputFolder: "Books", noteTemplate: "no slot", fileNamePattern: "  ", extra: 1, sourceFolder: 5 });
    expect(s.outputFolder).toBe("Books");
    expect(s.noteTemplate).toBe(DEFAULT_SETTINGS.noteTemplate);
    expect(s.fileNamePattern).toBe(DEFAULT_SETTINGS.fileNamePattern);
    expect(s.sourceFolder).toBe("");
    expect("extra" in s).toBe(false);
  });
});

describe("import every fixture through the Vault API", () => {
  it("recognises and imports all fixture files, with no network use", async () => {
    const app = await appWithFixtures();
    const p = await loadPlugin(app);
    const r = (await p.importFolder(app.vault.getFolderByPath("Exports") as never))!;
    expect(r.files).toBe(fixtureFiles().length);
    expect(r.failed).toEqual([]);
    // kindletools-malformed.txt holds only broken blocks (no metadata line), so sniffing rejects it.
    expect(r.unsupported).toEqual(["Exports/kindle-clippings/kindletools-malformed.txt"]);
    expect(r.parsed).toBe(fixtureFiles().length - 1);
    expect(r.formats.sort()).toEqual(["kindle-clippings", "kindle-html", "kindle-pdf", "kobo", "koreader-json", "koreader-lua", "readwise-csv"]);
    expect(r.created.length).toBe(r.books);
    expect(r.books).toBeGreaterThan(10);
    expect(notes(app).every((n) => n.startsWith("Highlights/"))).toBe(true);
    expect(p.settings.sourceFolder).toBe("Exports");
    expect(net.calls).toEqual([]);
    // A PDF was imported, so the report modal shows the beta note.
    const modal = Modal.opened.find((m) => m instanceof ReportModal)!;
    expect(modal.contentEl.allText()).toContain(PDF_BETA_NOTE);
    expect(Notice.log.at(-1)).toMatch(/^Highlights imported: \d+ books, \d+ new highlights/);
  });

  it("re-sync is idempotent: no file changes, nothing added", async () => {
    const app = await appWithFixtures();
    const p = await loadPlugin(app);
    await p.importFolder(app.vault.getFolderByPath("Exports") as never);
    const before = new Map(notes(app).map((n) => [n, app.vault.text(n)]));
    const r = (await p.resync())!;
    expect(r.added).toBe(0);
    expect(r.created).toEqual([]);
    expect(r.updated).toEqual([]);
    expect(r.unchanged.length).toBe(before.size);
    for (const [n, t] of before) expect(app.vault.text(n)).toBe(t);
    // A no-op re-sync shows only the notice, not the report modal.
    expect(Modal.opened.filter((m) => m instanceof ReportModal)).toHaveLength(1);
  });

  it("re-sync keeps user edits and appends only new highlights", async () => {
    const app = new App();
    const clip = (loc: number, text: string) => `Emma (Austen, Jane)\n- Your Highlight on Location ${loc}-${loc + 1} | Added on Monday, March 6, 2017 7:15:00 AM\n\n${text}\n==========\n`;
    const src = await app.vault.seed("Exports/My Clippings.txt", clip(10, "One."));
    const p = await loadPlugin(app);
    await p.importFolder(app.vault.getFolderByPath("Exports") as never);
    const path = "Highlights/Emma - Jane Austen.md";
    const edited = app.vault.text(path)!.replace("# Emma", "# Emma\n\nMy summary.") + "\nAfter the block.\n";
    await app.vault.modify(app.vault.getFileByPath(path)!, edited);
    await app.vault.modify(src, clip(10, "One.") + clip(5, "Earlier but new."));
    const r = (await p.resync())!;
    expect(r.added).toBe(1);
    const out = app.vault.text(path)!;
    expect(out).toContain("My summary.");
    expect(out.endsWith("\nAfter the block.\n")).toBe(true);
    expect(out.indexOf("Earlier but new.")).toBeGreaterThan(out.indexOf("One."));
  });

  it("does not import its own output folder or unrelated files", async () => {
    const app = await appWithFixtures();
    await app.vault.seed("Exports/Highlights/old.json", '{"not":"koreader"}');
    await app.vault.seed("Exports/readme.md", "# hi");
    await app.vault.seed("Exports/settings.json", '{"theme":"dark"}');
    const p = await loadPlugin(app);
    p.settings.outputFolder = "Exports/Highlights";
    const files = listSourceFiles(app.vault.getFolderByPath("Exports") as never, p.settings.outputFolder);
    expect(files.some((f) => f.path.startsWith("Exports/Highlights/"))).toBe(false);
    expect(files.some((f) => f.path.endsWith(".md"))).toBe(false);
    const r = await importSources(asApp(app), p.settings, await readVaultSources(asApp(app), files), obsidianRuntime);
    expect(r.unsupported).toEqual(["Exports/kindle-clippings/kindletools-malformed.txt", "Exports/settings.json"]);
  });
});

describe("file names and duplicate books", () => {
  const book = (title: string, author: string, text: string) =>
    `${title} (${author})\n- Your Highlight on Location 1-2 | Added on Monday, March 6, 2017 7:15:00 AM\n\n${text}\n==========\n`;

  it("two different books with the same file name get distinct notes, stably across re-imports", async () => {
    const app = new App();
    const settings = { ...DEFAULT_SETTINGS, fileNamePattern: "{{title}}" };
    const src = [{ name: "a.txt", bytes: new TextEncoder().encode(book("Poems", "Dickinson, Emily", "Hope is the thing.") + book("Poems", "Frost, Robert", "Two roads diverged.")) }];
    const r1 = await importSources(asApp(app), settings, src, obsidianRuntime);
    expect(r1.created).toEqual(["Highlights/Poems.md", "Highlights/Poems (2).md"]);
    const r2 = await importSources(asApp(app), settings, src.slice().reverse(), obsidianRuntime);
    expect(r2.created).toEqual([]);
    expect(r2.added).toBe(0);
    expect(app.vault.text("Highlights/Poems.md")).toContain("Hope is the thing.");
    expect(app.vault.text("Highlights/Poems (2).md")).toContain("Two roads diverged.");
    expect(app.vault.text("Highlights/Poems (2).md")).not.toContain("Hope is the thing.");
  });

  it("the same book from two files (and two formats) becomes one note", async () => {
    const app = new App();
    const a = { name: "a.txt", bytes: new TextEncoder().encode(book("Emma", "Austen, Jane", "Handsome, clever, and rich.")) };
    const b = { name: "b.json", bytes: new TextEncoder().encode(JSON.stringify({ title: "Emma", author: "Jane Austen", entries: [{ text: "Handsome, clever, and rich.", chapter: "I" }, { text: "Only KOReader.", chapter: "I" }] })) };
    const r = await importSources(asApp(app), DEFAULT_SETTINGS, [a, b], obsidianRuntime);
    expect(r.created).toEqual(["Highlights/Emma - Jane Austen.md"]);
    expect(r.added).toBe(2);
    expect(app.vault.text(r.created[0]!)!.match(/Handsome, clever/g)).toHaveLength(1);
  });

  it("merges into a pre-existing user note of the same name without a book marker", async () => {
    const app = new App();
    await app.vault.seed("Highlights/Emma - Jane Austen.md", "My own Emma note.\n");
    const r = await importSources(asApp(app), DEFAULT_SETTINGS, [{ name: "a.txt", bytes: new TextEncoder().encode(book("Emma", "Austen, Jane", "Text.")) }], obsidianRuntime);
    expect(r.updated).toEqual(["Highlights/Emma - Jane Austen.md"]);
    expect(app.vault.text("Highlights/Emma - Jane Austen.md")!.startsWith("My own Emma note.\n")).toBe(true);
  });

  it("creates nested output folders and reports a file blocking the folder path", async () => {
    const app = new App();
    const one = [{ name: "a.txt", bytes: new TextEncoder().encode(book("Emma", "Austen, Jane", "Text.")) }];
    const r = await importSources(asApp(app), { ...DEFAULT_SETTINGS, outputFolder: "Reading/Books/" }, one, obsidianRuntime);
    expect(r.created).toEqual(["Reading/Books/Emma - Jane Austen.md"]);
    await app.vault.seed("Blocked", "a file");
    await expect(importSources(asApp(app), { ...DEFAULT_SETTINGS, outputFolder: "Blocked/Books" }, one, obsidianRuntime)).rejects.toThrow(/not a folder/);
  });
});

describe("errors, reports and guards", () => {
  it("reports unsupported, corrupt and oversized files without throwing", async () => {
    const app = new App();
    const r = await importSources(
      asApp(app),
      DEFAULT_SETTINGS,
      [
        { name: "x.bin", bytes: new Uint8Array([1, 2, 3]) },
        { name: "KoboReader.sqlite", bytes: new TextEncoder().encode("SQLite format 3\u0000garbage") },
        { name: "notebook.pdf", bytes: new TextEncoder().encode("%PDF-1.4 truncated") },
        { name: "metadata.epub.lua", bytes: new TextEncoder().encode("return { os.execute('rm -rf /') }") },
      ],
      obsidianRuntime,
    );
    expect(r.unsupported).toEqual(["x.bin"]);
    expect(r.failed.map((f) => f.name)).toEqual(["KoboReader.sqlite", "notebook.pdf", "metadata.epub.lua"]);
    expect(r.books).toBe(0);
    expect(summarize(r)).toBe("Highlights imported: 0 books, 0 new highlights, 1 unsupported file, 3 failed.");
    expect(net.calls).toEqual([]);
  });

  it("re-sync without a source folder explains what to do", async () => {
    const p = await loadPlugin();
    expect(await p.resync()).toBeUndefined();
    expect(Notice.log.at(-1)).toMatch(/^Choose a source folder first/);
    p.settings.sourceFolder = "Gone";
    await p.resync();
    expect(Notice.log.at(-1)).toBe('Source folder "Gone" was not found.');
  });

  it("runs one import at a time", async () => {
    const app = await appWithFixtures();
    const p = await loadPlugin(app);
    const folder = app.vault.getFolderByPath("Exports") as never;
    const [a, b] = await Promise.all([p.importFolder(folder), p.importFolder(folder)]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
    expect(Notice.log).toContain("An import is already running.");
  });
});

describe("settings tab", () => {
  it("renders sentence-case settings and saves edits; rejects a note template without {{highlights}}", async () => {
    const p = await loadPlugin();
    const tab = new HighlightsHubSettingTab(asApp(p.app as unknown as App), p);
    tab.display();
    const names = Setting.all.map((s) => s.name);
    expect(names).toEqual(["Output folder", "File name pattern", "Source folder for re-sync", "Templates", "Note template", "Highlight template", "Reset templates", "Supported exports"]);
    for (const n of names) expect(n.slice(1)).toBe(n.slice(1).toLowerCase());
    const byName = (n: string) => Setting.all.find((s) => s.name === n)!;
    await (byName("Output folder").controls[0] as TextComponent).type("Books/Notes");
    expect(p.settings.outputFolder).toBe("Books/Notes");
    await (byName("Note template").controls[0] as TextAreaComponent).type("# {{title}}");
    expect(p.settings.noteTemplate).toBe(DEFAULT_SETTINGS.noteTemplate);
    expect((tab.containerEl as unknown as FakeEl).allText().join("\n")).toContain("must contain {{highlights}}");
    await (byName("Note template").controls[0] as TextAreaComponent).type("# {{title}}\n{{highlights}}");
    expect(p.settings.noteTemplate).toBe("# {{title}}\n{{highlights}}");
    await (byName("Reset templates").controls[0] as ButtonComponent).click();
    expect(p.settings.noteTemplate).toBe(DEFAULT_SETTINGS.noteTemplate);
    const text = (tab.containerEl as unknown as FakeEl).allText().join("\n");
    expect(text).toContain("Kindle: notebook PDF (beta)");
    expect(text).toContain("no network requests");
    expect(await p.loadData()).toMatchObject({ outputFolder: "Books/Notes" });
  });
});
