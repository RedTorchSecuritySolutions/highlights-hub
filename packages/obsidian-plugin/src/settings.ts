import { DEFAULT_HIGHLIGHT_TEMPLATE, DEFAULT_NOTE_TEMPLATE, LEGACY_DEFAULT_HIGHLIGHT_TEMPLATES } from "@highlights-hub/core";

export interface HighlightsHubSettings {
  /** Vault folder for book notes. */
  outputFolder: string;
  /** File name pattern. Vars: {{title}}, {{author}}, {{author_raw}}, {{source}}. */
  fileNamePattern: string;
  /** Whole-note template; must contain {{highlights}}. */
  noteTemplate: string;
  /** Per-highlight template. */
  highlightTemplate: string;
  /** Vault folder that "Re-sync" re-imports. Set by the folder import command or in settings. */
  sourceFolder: string;
  /**
   * Notes outside the output folder that imports should update, by book key
   * (full and short-title keys) -> vault path. Filled by "Adopt notes from the
   * Kindle plugin"; kept current when those notes are renamed or moved in Obsidian.
   */
  linkedNotes: Record<string, string>;
}

export const DEFAULT_SETTINGS: HighlightsHubSettings = {
  outputFolder: "Highlights",
  fileNamePattern: "{{title}} - {{author}}",
  noteTemplate: DEFAULT_NOTE_TEMPLATE,
  highlightTemplate: DEFAULT_HIGHLIGHT_TEMPLATE,
  sourceFolder: "",
  linkedNotes: {},
};

type StringKey = Exclude<keyof HighlightsHubSettings, "linkedNotes">;
const STRING_KEYS: StringKey[] = ["outputFolder", "fileNamePattern", "noteTemplate", "highlightTemplate", "sourceFolder"];

/** Merge stored data over defaults, ignoring unknown keys and wrong types. */
export function sanitizeSettings(data: unknown): HighlightsHubSettings {
  const out: HighlightsHubSettings = { ...DEFAULT_SETTINGS, linkedNotes: {} };
  if (data && typeof data === "object") {
    const d = data as Record<string, unknown>;
    for (const k of STRING_KEYS) {
      const v = d[k];
      if (typeof v === "string") out[k] = v;
    }
    const links = d.linkedNotes;
    if (links && typeof links === "object" && !Array.isArray(links)) {
      for (const [k, v] of Object.entries(links as Record<string, unknown>)) if (/^[0-9a-f]{16}$/.test(k) && typeof v === "string" && v) out.linkedNotes[k] = v;
    }
  }
  if (!/\{\{\s*highlights\s*\}\}/.test(out.noteTemplate)) out.noteTemplate = DEFAULT_SETTINGS.noteTemplate;
  if (!out.fileNamePattern.trim()) out.fileNamePattern = DEFAULT_SETTINGS.fileNamePattern;
  // An untouched earlier default template follows the current default (1.1 added {{tags}}).
  if (LEGACY_DEFAULT_HIGHLIGHT_TEMPLATES.includes(out.highlightTemplate)) out.highlightTemplate = DEFAULT_SETTINGS.highlightTemplate;
  return out;
}

export const NOTE_TEMPLATE_VARS = "{{frontmatter}}, {{title}}, {{author}}, {{author_raw}}, {{source}}, {{highlights}} (required)";
export const HIGHLIGHT_TEMPLATE_VARS = "{{text}}, {{quote}}, {{note}}, {{location}}, {{page}}, {{chapter}}, {{color}}, {{tags}}, {{date}}, {{day}}, {{meta}}";
