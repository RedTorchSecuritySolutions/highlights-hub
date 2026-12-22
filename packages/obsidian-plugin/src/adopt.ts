/**
 * "Adopt notes from the Kindle plugin": find notes written by
 * hadynz/obsidian-kindle-plugin, preview them, then wrap their highlights in a
 * Highlights Hub managed block (marker lines only; see core adopt/kindle-plugin.ts).
 *
 * Writes go through `vault.process`, which re-runs the adoption on the note's
 * current content, so a note edited between preview and confirm is still handled
 * safely. Nothing is created, renamed or deleted.
 */
import type { App, TFile } from "obsidian";
import { adoptKindlePluginNote, bookAliasKeys, noteBookKey, type AdoptResult } from "@highlights-hub/core";
import type { HighlightsHubSettings } from "./settings";

export interface AdoptCandidate {
  file: TFile;
  result: AdoptResult;
}

export interface AdoptPlan {
  /** Markdown files read. */
  scanned: number;
  adoptable: AdoptCandidate[];
  alreadyAdopted: AdoptCandidate[];
  unsupported: AdoptCandidate[];
  /** Highlights in the adoptable notes. */
  highlights: number;
  /** Of those, highlights whose text was edited after the Kindle plugin synced it. */
  edited: number;
}

export interface AdoptOutcome {
  adopted: string[];
  highlights: number;
  /** Notes that changed between the preview and the write and are no longer adoptable. */
  skipped: { path: string; reason: string }[];
}

/** Cheap pre-filter: both frontmatter styles contain one of these strings. */
const MAYBE_KINDLE = /kindle-sync|kindle-bookId|kindle-title/;

function frontmatterFromCache(app: App, file: TFile): Record<string, unknown> | undefined {
  const cache = (app as { metadataCache?: { getFileCache?: (f: TFile) => { frontmatter?: Record<string, unknown> } | null } }).metadataCache;
  return cache?.getFileCache?.(file)?.frontmatter ?? undefined;
}

/** Our own frontmatter reader first; Obsidian's metadata cache as a fallback for YAML it cannot read. */
function adopt(app: App, file: TFile, content: string): AdoptResult {
  const r = adoptKindlePluginNote(content, { markerSyntax: "html" });
  if (r.status !== "not-kindle-plugin") return r;
  const fm = frontmatterFromCache(app, file);
  return fm ? adoptKindlePluginNote(content, { markerSyntax: "html", frontmatter: fm }) : r;
}

/** Dry run: read every Markdown note and classify Kindle plugin notes. Writes nothing. */
export async function planAdoption(app: App): Promise<AdoptPlan> {
  const plan: AdoptPlan = { scanned: 0, adoptable: [], alreadyAdopted: [], unsupported: [], highlights: 0, edited: 0 };
  const files = app.vault.getMarkdownFiles().sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  for (const file of files) {
    plan.scanned++;
    const content = await app.vault.cachedRead(file);
    if (!MAYBE_KINDLE.test(content.slice(0, 64 * 1024))) continue;
    const result = adopt(app, file, content);
    const c = { file, result };
    if (result.status === "adoptable") {
      plan.adoptable.push(c);
      plan.highlights += result.highlights.length;
      plan.edited += result.highlights.filter((h) => h.edited).length;
    } else if (result.status === "already-adopted") plan.alreadyAdopted.push(c);
    else if (result.status === "unsupported") plan.unsupported.push(c);
  }
  return plan;
}

/** Register a note so imports update it in place: every alias key of its book, plus its own book marker. */
export function linkNote(settings: HighlightsHubSettings, path: string, book: { title: string; author: string }, ownKey?: string): void {
  for (const k of bookAliasKeys(book)) settings.linkedNotes[k] = path;
  if (ownKey) settings.linkedNotes[ownKey] = path;
}

/** Apply a plan. The caller saves settings afterwards (links were added). */
export async function applyAdoption(app: App, settings: HighlightsHubSettings, plan: AdoptPlan): Promise<AdoptOutcome> {
  const out: AdoptOutcome = { adopted: [], highlights: 0, skipped: [] };
  for (const { file } of plan.adoptable) {
    let result: AdoptResult | undefined;
    await app.vault.process(file, (data) => {
      result = adopt(app, file, data);
      return result.status === "adoptable" ? result.content : data;
    });
    const r = result!;
    if (r.status === "adoptable") {
      out.adopted.push(file.path);
      out.highlights += r.highlights.length;
      linkNote(settings, file.path, r.book!, r.bookKey);
    } else if (r.status === "already-adopted" && r.book) {
      linkNote(settings, file.path, r.book, noteBookKey(await app.vault.cachedRead(file)));
    } else {
      out.skipped.push({ path: file.path, reason: r.reason ?? "The note changed and is no longer a Kindle plugin note." });
    }
  }
  // Notes adopted earlier (e.g. before a reinstall) are linked again; their content is not touched.
  for (const { file, result } of plan.alreadyAdopted) {
    if (result.book) linkNote(settings, file.path, result.book, noteBookKey(result.content));
  }
  return out;
}

/** Keep links pointing at notes the user renames or moves inside Obsidian. Returns true if anything changed. */
export function followRename(settings: HighlightsHubSettings, file: { path: string }, oldPath: string): boolean {
  let changed = false;
  for (const [k, p] of Object.entries(settings.linkedNotes)) {
    if (p === oldPath) {
      settings.linkedNotes[k] = file.path;
      changed = true;
    } else if (p.startsWith(oldPath + "/")) {
      // A folder was renamed.
      settings.linkedNotes[k] = file.path + p.slice(oldPath.length);
      changed = true;
    }
  }
  return changed;
}

export function summarizeAdoption(o: AdoptOutcome): string {
  const n = o.adopted.length;
  const parts = [`${n} ${n === 1 ? "note" : "notes"}`, `${o.highlights} ${o.highlights === 1 ? "highlight" : "highlights"}`];
  if (o.skipped.length) parts.push(`${o.skipped.length} skipped`);
  return `Kindle plugin notes adopted: ${parts.join(", ")}.`;
}
