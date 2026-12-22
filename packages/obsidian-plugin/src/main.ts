import { Notice, Plugin, TFolder } from "obsidian";
import { FILE_PICKER_ACCEPT, importSources, listSourceFiles, readVaultSources, shouldShowReport, summarize, type ImportReport, type ParserRuntime, type SourceFile } from "./importer";
import { obsidianRuntime } from "./runtime";
import { sanitizeSettings, type HighlightsHubSettings } from "./settings";
import { AdoptPreviewModal, FolderSuggestModal, HighlightsHubSettingTab, ReportModal } from "./ui";
import { applyAdoption, followRename, planAdoption, summarizeAdoption, type AdoptOutcome, type AdoptPlan } from "./adopt";

export default class HighlightsHubPlugin extends Plugin {
  declare settings: HighlightsHubSettings;
  /** Overridable for tests. */
  runtime: ParserRuntime = obsidianRuntime;
  private busy = false;

  override async onload(): Promise<void> {
    await this.loadSettings();

    // No default hotkeys (Obsidian plugin guidelines); users can assign their own.
    this.addCommand({ id: "import-files", name: "Import highlights from files", callback: () => void this.importFromPicker() });
    this.addCommand({
      id: "import-folder",
      name: "Import highlights from a vault folder",
      callback: () => new FolderSuggestModal(this.app, (f) => void this.importFolder(f)).open(),
    });
    this.addCommand({ id: "resync", name: "Re-sync highlights from the source folder", callback: () => void this.resync() });
    this.addCommand({ id: "adopt-kindle-plugin-notes", name: "Adopt notes from the Kindle plugin", callback: () => void this.previewAdoption() });

    // Adopted notes live wherever the Kindle plugin put them; follow renames and moves.
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        if (followRename(this.settings, file, oldPath)) void this.saveSettings();
      }),
    );

    this.addSettingTab(new HighlightsHubSettingTab(this.app, this));
  }

  async loadSettings(): Promise<void> {
    this.settings = sanitizeSettings(await this.loadData());
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  /** Runs one import at a time and reports the result. */
  async run(sources: SourceFile[] | (() => Promise<SourceFile[]>)): Promise<ImportReport | undefined> {
    if (this.busy) {
      new Notice("An import is already running.");
      return undefined;
    }
    this.busy = true;
    const progress = new Notice("Importing highlights…", 0);
    try {
      const files = typeof sources === "function" ? await sources() : sources;
      if (!files.length) {
        new Notice("No highlight files found.");
        return undefined;
      }
      const report = await importSources(this.app, this.settings, files, this.runtime);
      const summary = summarize(report);
      new Notice(summary);
      if (shouldShowReport(report)) new ReportModal(this.app, report, summary).open();
      return report;
    } catch (e) {
      new Notice(`Import failed: ${e instanceof Error ? e.message : String(e)}`);
      return undefined;
    } finally {
      progress.hide();
      this.busy = false;
    }
  }

  /** File picker (works on desktop and mobile). Files picked from outside the vault are read once and not kept. */
  importFromPicker(): Promise<ImportReport | undefined> {
    return new Promise((resolve) => {
      const input = activeDocument.createElement("input");
      input.type = "file";
      input.multiple = true;
      input.accept = FILE_PICKER_ACCEPT;
      input.addEventListener("change", () => {
        const list = Array.from(input.files ?? []);
        resolve(this.run(async () => Promise.all(list.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })))));
      });
      input.click();
    });
  }

  async importFolder(folder: TFolder): Promise<ImportReport | undefined> {
    this.settings.sourceFolder = folder.path;
    await this.saveSettings();
    return this.run(() => readVaultSources(this.app, listSourceFiles(folder, this.settings.outputFolder)));
  }

  /** Dry run first: scan the vault and show what adopting would change. */
  async previewAdoption(): Promise<AdoptPreviewModal | undefined> {
    if (this.busy) {
      new Notice("An import is already running.");
      return undefined;
    }
    let plan: AdoptPlan;
    try {
      plan = await planAdoption(this.app);
    } catch (e) {
      new Notice(`Could not scan the vault: ${e instanceof Error ? e.message : String(e)}`);
      return undefined;
    }
    const modal = new AdoptPreviewModal(this.app, plan, () => this.adopt(plan));
    modal.open();
    return modal;
  }

  /** Write the adoption previewed in `plan`. */
  async adopt(plan: AdoptPlan): Promise<AdoptOutcome | undefined> {
    if (this.busy) {
      new Notice("An import is already running.");
      return undefined;
    }
    this.busy = true;
    try {
      const outcome = await applyAdoption(this.app, this.settings, plan);
      await this.saveSettings();
      new Notice(summarizeAdoption(outcome));
      return outcome;
    } catch (e) {
      new Notice(`Adoption failed: ${e instanceof Error ? e.message : String(e)}`);
      return undefined;
    } finally {
      this.busy = false;
    }
  }

  async resync(): Promise<ImportReport | undefined> {
    const path = this.settings.sourceFolder;
    const folder = path ? this.app.vault.getFolderByPath(path) : null;
    if (!folder) {
      new Notice(path ? `Source folder "${path}" was not found.` : "Choose a source folder first: run the folder import or set it in the settings.");
      return undefined;
    }
    return this.run(() => readVaultSources(this.app, listSourceFiles(folder, this.settings.outputFolder)));
  }
}
