/**
 * UI pieces. All text goes through `createEl({ text })` / `setText` (never
 * innerHTML), labels are sentence case, and no default hotkeys are set.
 */
import { App, FuzzySuggestModal, Modal, PluginSettingTab, Setting, TFolder } from "obsidian";
import type HighlightsHubPlugin from "./main";
import type { ImportReport } from "./importer";
import { DEFAULT_SETTINGS, HIGHLIGHT_TEMPLATE_VARS, NOTE_TEMPLATE_VARS } from "./settings";

export const PDF_BETA_NOTE =
  "Kindle PDF import is in beta: it was built from the documented layout, not yet from real exports. If a PDF imports incorrectly, please send us the failing file through the project's issue tracker (remove anything private first).";

export class FolderSuggestModal extends FuzzySuggestModal<TFolder> {
  constructor(app: App, private readonly onPick: (folder: TFolder) => void) {
    super(app);
    this.setPlaceholder("Choose the folder that holds your highlight exports");
  }
  getItems(): TFolder[] {
    return this.app.vault.getAllLoadedFiles().filter((f): f is TFolder => f instanceof TFolder);
  }
  getItemText(folder: TFolder): string {
    return folder.path === "/" || folder.path === "" ? "/" : folder.path;
  }
  onChooseItem(folder: TFolder): void {
    this.onPick(folder);
  }
}

/** Details shown after an import that had warnings, failures, skipped files or a PDF (beta). */
export class ReportModal extends Modal {
  constructor(app: App, private readonly report: ImportReport, private readonly summary: string) {
    super(app);
  }
  override onOpen(): void {
    const { contentEl, report } = this;
    this.titleEl.setText("Import report");
    contentEl.createEl("p", { text: this.summary });
    if (report.formats.includes("kindle-pdf")) contentEl.createEl("p", { text: PDF_BETA_NOTE, cls: "highlights-hub-beta" });
    if (report.hiddenByClippingLimit) {
      contentEl.createEl("p", {
        text: `${report.hiddenByClippingLimit === 1 ? "1 highlight was" : `${report.hiddenByClippingLimit} highlights were`} not exported by Kindle because of the publisher clipping limit. The notes show a warning callout with their locations.`,
      });
    }
    const list = (heading: string, items: string[]) => {
      if (!items.length) return;
      new Setting(contentEl).setName(heading).setHeading();
      const ul = contentEl.createEl("ul");
      for (const item of items.slice(0, 200)) ul.createEl("li", { text: item });
      if (items.length > 200) ul.createEl("li", { text: `… and ${items.length - 200} more` });
    };
    list("Failed", report.failed.map((f) => `${f.name}: ${f.error}`));
    list("Not a supported export", report.unsupported);
    list("Warnings", report.warnings.filter((w) => w.kind !== "clipping-limit").map((w) => w.message));
    list("Created", report.created);
    list("Updated", report.updated);
  }
  override onClose(): void {
    this.contentEl.empty();
  }
}

export class HighlightsHubSettingTab extends PluginSettingTab {
  constructor(app: App, private readonly plugin: HighlightsHubPlugin) {
    super(app, plugin);
  }

  override display(): void {
    const { containerEl, plugin } = this;
    containerEl.empty();
    const s = plugin.settings;
    const save = () => plugin.saveSettings();

    new Setting(containerEl)
      .setName("Output folder")
      .setDesc("Book notes are created in this vault folder.")
      .addText((t) =>
        t.setPlaceholder(DEFAULT_SETTINGS.outputFolder).setValue(s.outputFolder).onChange(async (v) => {
          s.outputFolder = v.trim() || DEFAULT_SETTINGS.outputFolder;
          await save();
        }),
      );

    new Setting(containerEl)
      .setName("File name pattern")
      .setDesc("Variables: {{title}}, {{author}}, {{author_raw}}, {{source}}. Characters that are not allowed in file names are removed.")
      .addText((t) =>
        t.setPlaceholder(DEFAULT_SETTINGS.fileNamePattern).setValue(s.fileNamePattern).onChange(async (v) => {
          s.fileNamePattern = v.trim() || DEFAULT_SETTINGS.fileNamePattern;
          await save();
        }),
      );

    new Setting(containerEl)
      .setName("Source folder for re-sync")
      .setDesc("The re-sync command re-imports every supported file in this vault folder. Importing a folder sets it.")
      .addText((t) =>
        t.setPlaceholder("Exports").setValue(s.sourceFolder).onChange(async (v) => {
          s.sourceFolder = v.trim();
          await save();
        }),
      );

    new Setting(containerEl).setName("Templates").setHeading();

    const noteStatus = containerEl.createDiv();
    new Setting(containerEl)
      .setName("Note template")
      .setDesc(`Used when a book note is created. Variables: ${NOTE_TEMPLATE_VARS}.`)
      .addTextArea((t) => {
        t.inputEl.rows = 8;
        t.setValue(s.noteTemplate).onChange(async (v) => {
          if (!/\{\{\s*highlights\s*\}\}/.test(v)) {
            noteStatus.setText("The note template must contain {{highlights}}. The last valid template is kept.");
            return;
          }
          noteStatus.setText("");
          s.noteTemplate = v;
          await save();
        });
      });
    containerEl.appendChild(noteStatus);

    new Setting(containerEl)
      .setName("Highlight template")
      .setDesc(`Used for each new highlight. Variables: ${HIGHLIGHT_TEMPLATE_VARS}. A hidden marker is always added above each highlight so re-imports can skip it.`)
      .addTextArea((t) => {
        t.inputEl.rows = 5;
        t.setValue(s.highlightTemplate).onChange(async (v) => {
          s.highlightTemplate = v;
          await save();
        });
      });

    new Setting(containerEl)
      .setName("Reset templates")
      .setDesc("Restore the default note and highlight templates. Existing notes are not changed.")
      .addButton((b) =>
        b.setButtonText("Reset").onClick(async () => {
          s.noteTemplate = DEFAULT_SETTINGS.noteTemplate;
          s.highlightTemplate = DEFAULT_SETTINGS.highlightTemplate;
          await save();
          this.display();
        }),
      );

    new Setting(containerEl).setName("Supported exports").setHeading();
    const ul = containerEl.createEl("ul");
    for (const line of [
      "Kindle: My Clippings.txt, notebook HTML",
      "Kindle: notebook PDF (beta)",
      "Kobo: KoboReader.sqlite",
      "KOReader: metadata.*.lua sidecars and exporter JSON",
    ])
      ul.createEl("li", { text: line });
    containerEl.createEl("p", { text: PDF_BETA_NOTE });
    containerEl.createEl("p", { text: "Everything runs on this device. The plugin makes no network requests and collects no telemetry." });
  }
}
