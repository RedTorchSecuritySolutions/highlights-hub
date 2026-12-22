/**
 * UI pieces. All text goes through `createEl({ text })` / `setText` (never
 * innerHTML), labels are sentence case, and no default hotkeys are set.
 */
import { App, FuzzySuggestModal, Modal, PluginSettingTab, Setting, TFolder } from "obsidian";
import type HighlightsHubPlugin from "./main";
import type { ImportReport } from "./importer";
import type { AdoptPlan } from "./adopt";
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

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Dry-run preview for "Adopt notes from the Kindle plugin": lists what would
 * change and writes nothing until the user confirms.
 */
export class AdoptPreviewModal extends Modal {
  constructor(app: App, readonly plan: AdoptPlan, private readonly onConfirm: () => unknown) {
    super(app);
  }
  override onOpen(): void {
    const { contentEl, plan } = this;
    this.titleEl.setText("Adopt notes from the Kindle plugin");
    const n = plan.adoptable.length;
    if (!n) {
      contentEl.createEl("p", {
        text: plan.alreadyAdopted.length
          ? `No new notes to adopt. ${plural(plan.alreadyAdopted.length, "note was", "notes were")} adopted before; imports keep updating them.`
          : "No notes from the Kindle plugin (Kindle Highlights by Hady Osman) were found in this vault.",
      });
    } else {
      contentEl.createEl("p", { text: `Found ${plural(n, "note", "notes")} with ${plural(plan.highlights, "highlight", "highlights")} from the Kindle plugin.` });
      contentEl.createEl("p", {
        text: "Adopting adds hidden marker lines around each note's highlights. Later imports from My Clippings.txt or a notebook export then add only new highlights to these notes. Nothing else in the notes changes, and nothing is deleted.",
      });
      if (plan.edited) contentEl.createEl("p", { text: plan.edited === 1 ? "1 highlight was edited after syncing; it is kept as you wrote it." : `${plan.edited} highlights were edited after syncing; they are kept as you wrote them.` });
      contentEl.createEl("p", { text: "Afterwards, turn off syncing in the Kindle plugin so it does not rewrite these notes." });
    }
    const list = (heading: string, items: string[]) => {
      if (!items.length) return;
      new Setting(contentEl).setName(heading).setHeading();
      const ul = contentEl.createEl("ul");
      for (const item of items.slice(0, 200)) ul.createEl("li", { text: item });
      if (items.length > 200) ul.createEl("li", { text: `… and ${items.length - 200} more` });
    };
    list("Will be adopted", plan.adoptable.map((c) => `${c.file.path}: ${plural(c.result.highlights.length, "highlight", "highlights")}`));
    list("Skipped", plan.unsupported.map((c) => `${c.file.path}: ${c.result.reason ?? "not supported"}`));
    list("Already adopted", plan.alreadyAdopted.map((c) => c.file.path));
    const buttons = new Setting(contentEl);
    if (n) {
      buttons.addButton((b) =>
        b
          .setButtonText(`Adopt ${plural(n, "note", "notes")}`)
          .setCta()
          .onClick(async () => {
            this.close();
            await this.onConfirm();
          }),
      );
    }
    buttons.addButton((b) => b.setButtonText(n ? "Cancel" : "Close").onClick(() => this.close()));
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
      "Readwise: CSV export of all highlights",
    ])
      ul.createEl("li", { text: line });
    containerEl.createEl("p", { text: PDF_BETA_NOTE });
    containerEl.createEl("p", { text: "Everything runs on this device. The plugin makes no network requests and collects no telemetry." });
  }
}
