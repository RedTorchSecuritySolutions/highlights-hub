import { DEFAULT_HIGHLIGHT_TEMPLATE, DEFAULT_NOTE_TEMPLATE } from "@highlights-hub/core";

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
}

export const DEFAULT_SETTINGS: HighlightsHubSettings = {
  outputFolder: "Highlights",
  fileNamePattern: "{{title}} - {{author}}",
  noteTemplate: DEFAULT_NOTE_TEMPLATE,
  highlightTemplate: DEFAULT_HIGHLIGHT_TEMPLATE,
  sourceFolder: "",
};

/** Merge stored data over defaults, ignoring unknown keys and wrong types. */
export function sanitizeSettings(data: unknown): HighlightsHubSettings {
  const out: HighlightsHubSettings = { ...DEFAULT_SETTINGS };
  if (data && typeof data === "object") {
    for (const k of Object.keys(DEFAULT_SETTINGS) as (keyof HighlightsHubSettings)[]) {
      const v = (data as Record<string, unknown>)[k];
      if (typeof v === "string") out[k] = v;
    }
  }
  if (!/\{\{\s*highlights\s*\}\}/.test(out.noteTemplate)) out.noteTemplate = DEFAULT_SETTINGS.noteTemplate;
  if (!out.fileNamePattern.trim()) out.fileNamePattern = DEFAULT_SETTINGS.fileNamePattern;
  return out;
}

export const NOTE_TEMPLATE_VARS = "{{frontmatter}}, {{title}}, {{author}}, {{author_raw}}, {{source}}, {{highlights}} (required)";
export const HIGHLIGHT_TEMPLATE_VARS = "{{text}}, {{quote}}, {{note}}, {{location}}, {{page}}, {{chapter}}, {{color}}, {{date}}, {{day}}, {{meta}}";
