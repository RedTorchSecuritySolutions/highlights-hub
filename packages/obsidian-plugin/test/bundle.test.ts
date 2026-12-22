/**
 * Exercises the production bundle (dist/main.js) exactly as shipped: built with
 * esbuild, evaluated as CommonJS with `require("obsidian")` served by the mock.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as mock from "./obsidian-mock";
import { appWithFixtures, fixtureFiles, ROOT, trapNetwork } from "./helpers";

const PKG = join(ROOT, "packages/obsidian-plugin");
let code = "";
let PluginClass: new (app: unknown, manifest: unknown) => {
  onload(): Promise<void>;
  importFolder(f: unknown): Promise<{ files: number; parsed: number; failed: unknown[]; books: number; added: number; formats: string[] } | undefined>;
  resync(): Promise<{ added: number; updated: string[] } | undefined>;
  commands: { id: string }[];
};

beforeAll(() => {
  execFileSync(process.execPath, ["esbuild.config.mjs"], { cwd: PKG, stdio: "pipe" });
  code = readFileSync(join(PKG, "dist/main.js"), "utf8");
  const module = { exports: {} as Record<string, unknown> };
  const requireShim = (id: string) => {
    if (id === "obsidian") return mock;
    throw new Error(`main.js required an unexpected module: ${id}`);
  };
  new Function("require", "module", "exports", code)(requireShim, module, module.exports);
  PluginClass = module.exports.default as typeof PluginClass;
}, 60000);

let net: ReturnType<typeof trapNetwork>;
beforeEach(() => {
  mock.resetMockState();
  net = trapNetwork();
});
afterEach(() => net.restore());

describe("dist/main.js", () => {
  it("contains no network, Node or HTML-injection APIs", () => {
    for (const bad of [/requestUrl/, /\bfetch\s*\(/, /XMLHttpRequest/, /WebSocket/, /EventSource/, /sendBeacon/, /innerHTML/, /outerHTML/, /insertAdjacentHTML/, /require\("(?!obsidian")[^"]+"\)/, /child_process/, /\beval\(/]) {
      expect(code, String(bad)).not.toMatch(bad);
    }
    expect(code.length).toBeLessThan(1024 * 1024);
    // Regex lookbehind breaks on iOS < 16.4 (Obsidian mobile guideline).
    expect(code).not.toMatch(/\(\?<[=!]/);
    // No global `app` (guideline: use this.app).
    expect(code).not.toMatch(/\bwindow\.app\b/);
  });

  it("loads and imports every fixture from a vault folder, then re-syncs as a no-op", async () => {
    const app = await appWithFixtures();
    const p = new PluginClass(app, { id: "highlights-hub" });
    await p.onload();
    expect(p.commands.map((c) => c.id)).toEqual(["import-files", "import-folder", "resync", "adopt-kindle-plugin-notes"]);
    const r = (await p.importFolder(app.vault.getFolderByPath("Exports")))!;
    expect(r.files).toBe(fixtureFiles().length);
    expect(r.parsed).toBe(fixtureFiles().length - 1); // kindletools-malformed.txt is not a recognisable export
    expect(r.failed).toEqual([]);
    expect(r.formats.sort()).toEqual(["kindle-clippings", "kindle-html", "kindle-pdf", "kobo", "koreader-json", "koreader-lua", "readwise-csv"]);
    expect(app.vault.getMarkdownFiles().length).toBe(r.books);
    const again = (await p.resync())!;
    expect(again.added).toBe(0);
    expect(again.updated).toEqual([]);
    expect(net.calls).toEqual([]);
  });
});

describe("release metadata", () => {
  // The community directory reads manifest.json (and Obsidian reads versions.json) at the repository root.
  const manifest = JSON.parse(readFileSync(join(ROOT, "manifest.json"), "utf8"));
  const versions = JSON.parse(readFileSync(join(ROOT, "versions.json"), "utf8"));
  const pkg = JSON.parse(readFileSync(join(PKG, "package.json"), "utf8"));

  it("manifest follows the community plugin rules", () => {
    expect(manifest).toMatchObject({ id: "highlights-hub", name: "Highlights Hub", author: "Reese", isDesktopOnly: false });
    expect(manifest.id).not.toMatch(/obsidian/);
    expect(manifest.description).not.toMatch(/obsidian|this plugin/i);
    expect(manifest.description.length).toBeLessThanOrEqual(250);
    expect(manifest.description.endsWith(".")).toBe(true);
    expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(manifest.fundingUrl).toBeUndefined();
  });

  it("versions.json maps the current version to minAppVersion; package.json agrees", () => {
    expect(versions[manifest.version]).toBe(manifest.minAppVersion);
    expect(pkg.version).toBe(manifest.version);
    expect(JSON.parse(readFileSync(join(PKG, "dist/manifest.json"), "utf8"))).toEqual(manifest);
  });

  it("every package, the core VERSION constant and the release workflow agree with the manifest version", () => {
    for (const p of ["package.json", "packages/core/package.json", "packages/obsidian-plugin/package.json", "packages/web/package.json"]) {
      const j = JSON.parse(readFileSync(join(ROOT, p), "utf8"));
      expect([p, j.version]).toEqual([p, manifest.version]);
      for (const dep of Object.entries({ ...j.dependencies }).filter(([k]) => k === "@highlights-hub/core")) expect(dep[1]).toBe(manifest.version);
    }
    expect(readFileSync(join(ROOT, "packages/core/src/index.ts"), "utf8")).toContain(`export const VERSION = "${manifest.version}";`);
    expect(readFileSync(join(ROOT, "CHANGELOG.md"), "utf8")).toContain(`## [${manifest.version}]`);
    // Obsidian requires the release tag to equal the manifest version (no "v" prefix); the workflow enforces it.
    expect(readFileSync(join(ROOT, ".github/workflows/release.yml"), "utf8")).toMatch(/manifest\.json.*version/);
  });

  it("the community-plugins.json draft entry matches the manifest", () => {
    const entry = JSON.parse(readFileSync(join(ROOT, "docs/launch/obsidian-releases-entry.json"), "utf8"));
    expect(Object.keys(entry).sort()).toEqual(["author", "description", "id", "name", "repo"]);
    expect({ id: entry.id, name: entry.name, author: entry.author, description: entry.description }).toEqual({
      id: manifest.id,
      name: manifest.name,
      author: manifest.author,
      description: manifest.description,
    });
    expect(entry.repo).toBe("RedTorchSecuritySolutions/highlights-hub");
  });
});
