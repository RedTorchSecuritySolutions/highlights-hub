import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { App, resetMockState } from "./obsidian-mock";
import HighlightsHubPlugin from "../src/main";
import { importSources } from "../src/importer";
import { obsidianRuntime } from "../src/runtime";
import { DEFAULT_SETTINGS } from "../src/settings";
import { convert, type Runtime } from "../../web/src/convert";
import { appWithFixtures, trapNetwork } from "./helpers";
import type { App as ObsidianApp } from "obsidian";

/**
 * Marker syntax in the plugin: new notes get HTML comments; notes that already use %% markers (pre-release builds or hand conversion), or HTML markers (
 * the web converter) keep them. No file ever ends up with both.
 */

const asApp = (a: App) => a as unknown as ObsidianApp;
const HTML_ANY = /<!--\s*(highlights-hub:|hh:|hh-book:|hh-limit:)/;
const OBS_ANY = /%% (highlights-hub:|hh:|hh-book:|hh-limit:)/;
const syntaxOf = (md: string) => {
  const h = HTML_ANY.test(md);
  const o = OBS_ANY.test(md);
  return h && o ? "mixed" : h ? "html" : o ? "obsidian" : "none";
};
const notes = (app: App) => app.vault.getMarkdownFiles().map((f) => f.path).sort();
const enc = (s: string) => new TextEncoder().encode(s);
const clip = (title: string, author: string, loc: number, text: string) =>
  `${title} (${author})\n- Your Highlight on Location ${loc}-${loc + 1} | Added on Monday, March 6, 2017 7:15:00 AM\n\n${text}\n==========\n`;
const noRuntime: Runtime = {
  sqlJs: () => Promise.reject(new Error("not needed")),
  pdfjs: () => Promise.reject(new Error("not needed")),
};

async function loadPlugin(app: App): Promise<HighlightsHubPlugin> {
  const p = new HighlightsHubPlugin(asApp(app), { id: "highlights-hub" } as never);
  await p.onload();
  return p;
}

let net: ReturnType<typeof trapNetwork>;
beforeEach(() => {
  resetMockState();
  net = trapNetwork();
});
afterEach(() => net.restore());

describe("plugin marker syntax", () => {
  it("writes HTML markers for every new note (all fixtures), and re-sync is a no-op", async () => {
    const app = await appWithFixtures();
    const p = await loadPlugin(app);
    const r = (await p.importFolder(app.vault.getFolderByPath("Exports") as never))!;
    expect(r.created.length).toBeGreaterThan(10);
    for (const n of notes(app)) expect([n, syntaxOf(app.vault.text(n)!)]).toEqual([n, "html"]);
    const again = (await p.resync())!;
    expect(again.added).toBe(0);
    expect(again.updated).toEqual([]);
    expect(net.calls).toEqual([]);
  });

  it("a web-made note (HTML markers) re-synced by the plugin keeps HTML markers", async () => {
    const app = new App();
    const first = clip("Emma", "Austen, Jane", 10, "Handsome, clever, and rich.");
    const web = await convert([{ name: "My Clippings.txt", bytes: enc(first) }], noRuntime);
    expect(web.notes).toHaveLength(1);
    expect(syntaxOf(web.notes[0]!.content)).toBe("html");
    const path = `Highlights/${web.notes[0]!.fileName}`;
    expect(path).toBe("Highlights/Emma - Jane Austen.md");
    await app.vault.seed(path, web.notes[0]!.content);
    await app.vault.seed("Exports/My Clippings.txt", first + clip("Emma", "Austen, Jane", 30, "Later highlight."));
    const p = await loadPlugin(app);
    const r = (await p.importFolder(app.vault.getFolderByPath("Exports") as never))!;
    expect(r.created).toEqual([]);
    expect(r.updated).toEqual([path]);
    expect(r.added).toBe(1);
    const out = app.vault.text(path)!;
    expect(syntaxOf(out)).toBe("html");
    expect(out.match(/Handsome, clever/g)).toHaveLength(1);
    expect(out.startsWith(web.notes[0]!.content.slice(0, web.notes[0]!.content.indexOf("<!-- highlights-hub:end -->")))).toBe(true);
    expect((await p.resync())!.added).toBe(0);
  });

  it("mixed library: HTML notes stay HTML, %% notes stay %%, new books get HTML", async () => {
    const app = new App();
    const settings = DEFAULT_SETTINGS;
    // Old library made with HTML markers (pre-1.0 plugin output is identical to the web converter's).
    const oldSrc = clip("Emma", "Austen, Jane", 10, "Emma one.") + clip("Persuasion", "Austen, Jane", 10, "Persuasion one.");
    const web = await convert([{ name: "old.txt", bytes: enc(oldSrc) }], noRuntime);
    for (const n of web.notes) await app.vault.seed(`Highlights/${n.fileName}`, n.content);
    // One book whose note uses %% markers (e.g. a pre-release plugin build or a hand conversion).
    const mm = await convert([{ name: "mm.txt", bytes: enc(clip("Middlemarch", "Eliot, George", 10, "Middlemarch one.")) }], noRuntime);
    for (const n of mm.notes) await app.vault.seed(`Highlights/${n.fileName}`, n.content.replace(/<!-- (.*?) -->/g, "%% $1 %%"));
    expect(syntaxOf(app.vault.text("Highlights/Emma - Jane Austen.md")!)).toBe("html");
    expect(syntaxOf(app.vault.text("Highlights/Middlemarch - George Eliot.md")!)).toBe("obsidian");

    const all =
      oldSrc +
      clip("Emma", "Austen, Jane", 20, "Emma two.") +
      clip("Persuasion", "Austen, Jane", 20, "Persuasion two.") +
      clip("Middlemarch", "Eliot, George", 20, "Middlemarch two.") +
      clip("Dracula", "Stoker, Bram", 10, "Dracula one.");
    const src = [{ name: "My Clippings.txt", bytes: enc(all) }];
    const r = await importSources(asApp(app), settings, src, obsidianRuntime);
    expect(r.added).toBe(4);
    expect(r.created).toEqual(["Highlights/Dracula - Bram Stoker.md"]);
    expect(r.updated.sort()).toEqual(["Highlights/Emma - Jane Austen.md", "Highlights/Middlemarch - George Eliot.md", "Highlights/Persuasion - Jane Austen.md"]);
    const expected: Record<string, string> = {
      "Highlights/Emma - Jane Austen.md": "html",
      "Highlights/Persuasion - Jane Austen.md": "html",
      "Highlights/Middlemarch - George Eliot.md": "obsidian",
      "Highlights/Dracula - Bram Stoker.md": "html",
    };
    for (const [path, syntax] of Object.entries(expected)) {
      const t = app.vault.text(path)!;
      expect([path, syntaxOf(t)]).toEqual([path, syntax]);
      expect(t).toMatch(/ two\.| one\./);
    }
    expect(app.vault.text("Highlights/Emma - Jane Austen.md")).toContain("Emma two.");
    // A second pass changes nothing.
    const before = new Map(notes(app).map((n) => [n, app.vault.text(n)]));
    const r2 = await importSources(asApp(app), settings, src, obsidianRuntime);
    expect(r2.added).toBe(0);
    for (const [n, t] of before) expect(app.vault.text(n)).toBe(t);
  });
});
