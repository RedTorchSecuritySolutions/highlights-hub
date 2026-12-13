import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { App } from "./obsidian-mock";

export const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
export const FIXTURES = join(ROOT, "fixtures");

/** Every fixture file (relative path), excluding docs. */
export function fixtureFiles(): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (!n.endsWith(".md")) out.push(relative(FIXTURES, p));
    }
  };
  walk(FIXTURES);
  return out.sort();
}

/** A mock app whose vault holds every fixture under `Exports/`. */
export async function appWithFixtures(folder = "Exports"): Promise<App> {
  const app = new App();
  for (const f of fixtureFiles()) await app.vault.seed(`${folder}/${f}`, new Uint8Array(readFileSync(join(FIXTURES, f))));
  return app;
}

/** Records (and blocks) any network API use during a test. */
export function trapNetwork(): { calls: string[]; restore: () => void } {
  const calls: string[] = [];
  const g = globalThis as Record<string, unknown>;
  const saved = { fetch: g.fetch, XMLHttpRequest: g.XMLHttpRequest, WebSocket: g.WebSocket };
  g.fetch = (u: unknown) => {
    calls.push(`fetch ${String(u)}`);
    throw new Error("network blocked in test");
  };
  g.XMLHttpRequest = class {
    constructor() {
      calls.push("XMLHttpRequest");
      throw new Error("network blocked in test");
    }
  };
  g.WebSocket = class {
    constructor(u: unknown) {
      calls.push(`WebSocket ${String(u)}`);
      throw new Error("network blocked in test");
    }
  };
  return { calls, restore: () => Object.assign(g, saved) };
}
