/**
 * Minimal in-memory mock of the Obsidian API surface the plugin uses.
 * Aliased to "obsidian" in vitest.config.ts and passed as `require("obsidian")`
 * when the built dist/main.js is evaluated in tests.
 *
 * Fidelity notes: vault paths are case-sensitive here (Obsidian on macOS/Windows
 * is case-insensitive); `process` is synchronous-atomic; DOM elements are a tiny
 * fake tree that records text only (there is no innerHTML at all).
 */

export class FakeEl {
  children: FakeEl[] = [];
  text = "";
  cls = "";
  rows = 0;
  constructor(public tag = "div") {}
  createEl(tag: string, o: { text?: string; cls?: string } = {}): FakeEl {
    const el = new FakeEl(tag);
    if (o.text !== undefined) el.text = o.text;
    if (o.cls) el.cls = o.cls;
    this.children.push(el);
    return el;
  }
  createDiv(o: { text?: string; cls?: string } = {}): FakeEl {
    return this.createEl("div", o);
  }
  empty(): void {
    this.children = [];
    this.text = "";
  }
  setText(t: string): void {
    this.text = t;
  }
  appendChild(c: FakeEl): FakeEl {
    this.children = this.children.filter((x) => x !== c);
    this.children.push(c);
    return c;
  }
  /** All text in document order. */
  allText(): string[] {
    return [this.text, ...this.children.flatMap((c) => c.allText())].filter(Boolean);
  }
}

export function normalizePath(p: string): string {
  const out = p
    .replace(/\\/g, "/")
    .replace(/\/+/g, "/")
    .replace(/^\/|\/$/g, "")
    .normalize("NFC");
  return out === "" ? "/" : out;
}

export class TAbstractFile {
  vault!: Vault;
  path = "";
  name = "";
  parent: TFolder | null = null;
}

export class TFile extends TAbstractFile {
  basename = "";
  extension = "";
  stat = { ctime: 0, mtime: 0, size: 0 };
}

export class TFolder extends TAbstractFile {
  children: TAbstractFile[] = [];
  isRoot(): boolean {
    return this.path === "/";
  }
}

type Data = string | Uint8Array;
const enc = new TextEncoder();
const dec = new TextDecoder();

export class Vault {
  readonly root: TFolder;
  private readonly items = new Map<string, TAbstractFile>();
  private readonly data = new Map<string, Data>();
  /** Every write, for assertions. */
  readonly writes: { op: string; path: string }[] = [];

  constructor() {
    this.root = new TFolder();
    this.root.path = "/";
    this.root.name = "";
    this.root.vault = this;
    this.items.set("/", this.root);
  }

  private parentOf(path: string): TFolder {
    const i = path.lastIndexOf("/");
    const parentPath = i < 0 ? "/" : path.slice(0, i);
    const parent = this.items.get(parentPath);
    if (!(parent instanceof TFolder)) throw new Error(`Parent folder does not exist: ${parentPath}`);
    return parent;
  }

  private attach(f: TAbstractFile, path: string) {
    if (this.items.has(path)) throw new Error(`File already exists: ${path}`);
    f.vault = this;
    f.path = path;
    f.name = path.split("/").pop()!;
    f.parent = this.parentOf(path);
    f.parent.children.push(f);
    this.items.set(path, f);
  }

  getAbstractFileByPath(path: string): TAbstractFile | null {
    return this.items.get(path) ?? null;
  }
  getFileByPath(path: string): TFile | null {
    const f = this.items.get(path);
    return f instanceof TFile ? f : null;
  }
  getFolderByPath(path: string): TFolder | null {
    const f = this.items.get(path);
    return f instanceof TFolder ? f : null;
  }
  getAllLoadedFiles(): TAbstractFile[] {
    return [...this.items.values()];
  }
  getMarkdownFiles(): TFile[] {
    return [...this.items.values()].filter((f): f is TFile => f instanceof TFile && f.extension === "md");
  }

  async createFolder(path: string): Promise<TFolder> {
    const f = new TFolder();
    this.attach(f, path);
    this.writes.push({ op: "createFolder", path });
    return f;
  }

  private newFile(path: string, data: Data): TFile {
    const f = new TFile();
    this.attach(f, path);
    const name = f.name;
    const dot = name.lastIndexOf(".");
    f.basename = dot > 0 ? name.slice(0, dot) : name;
    f.extension = dot > 0 ? name.slice(dot + 1) : "";
    this.data.set(path, data);
    f.stat.size = typeof data === "string" ? enc.encode(data).length : data.length;
    return f;
  }

  async create(path: string, data: string): Promise<TFile> {
    this.writes.push({ op: "create", path });
    return this.newFile(path, data);
  }
  async createBinary(path: string, data: ArrayBuffer | Uint8Array): Promise<TFile> {
    this.writes.push({ op: "createBinary", path });
    return this.newFile(path, new Uint8Array(data instanceof Uint8Array ? data : new Uint8Array(data)));
  }
  async read(file: TFile): Promise<string> {
    const d = this.data.get(file.path);
    if (d === undefined) throw new Error(`No such file: ${file.path}`);
    return typeof d === "string" ? d : dec.decode(d);
  }
  cachedRead(file: TFile): Promise<string> {
    return this.read(file);
  }
  async readBinary(file: TFile): Promise<ArrayBuffer> {
    const d = this.data.get(file.path);
    if (d === undefined) throw new Error(`No such file: ${file.path}`);
    const bytes = typeof d === "string" ? enc.encode(d) : d;
    return bytes.slice().buffer;
  }
  async modify(file: TFile, data: string): Promise<void> {
    this.writes.push({ op: "modify", path: file.path });
    this.data.set(file.path, data);
  }
  async process(file: TFile, fn: (data: string) => string): Promise<string> {
    const next = fn(await this.read(file));
    this.writes.push({ op: "process", path: file.path });
    this.data.set(file.path, next);
    return next;
  }

  private readonly handlers = new Map<string, ((...args: unknown[]) => unknown)[]>();
  on(name: string, cb: (...args: unknown[]) => unknown): { name: string } {
    const list = this.handlers.get(name) ?? [];
    list.push(cb);
    this.handlers.set(name, list);
    return { name };
  }
  trigger(name: string, ...args: unknown[]): void {
    for (const cb of this.handlers.get(name) ?? []) cb(...args);
  }
  /** Move a file (not folders) and fire "rename" like Obsidian does. */
  async rename(file: TAbstractFile, newPath: string): Promise<void> {
    const oldPath = file.path;
    const data = this.data.get(oldPath);
    const parts = newPath.split("/");
    for (let i = 1; i < parts.length; i++) {
      const p = parts.slice(0, i).join("/");
      if (!this.items.has(p)) await this.createFolder(p);
    }
    file.parent!.children = file.parent!.children.filter((c) => c !== file);
    this.items.delete(oldPath);
    this.data.delete(oldPath);
    this.attach(file, newPath);
    if (data !== undefined) this.data.set(newPath, data);
    if (file instanceof TFile) {
      const dot = file.name.lastIndexOf(".");
      file.basename = dot > 0 ? file.name.slice(0, dot) : file.name;
      file.extension = dot > 0 ? file.name.slice(dot + 1) : "";
    }
    this.writes.push({ op: "rename", path: newPath });
    this.trigger("rename", file, oldPath);
  }

  /** Test helper: create parent folders as needed. */
  async seed(path: string, data: Data): Promise<TFile> {
    const parts = path.split("/");
    for (let i = 1; i < parts.length; i++) {
      const p = parts.slice(0, i).join("/");
      if (!this.items.has(p)) await this.createFolder(p);
    }
    return this.newFile(path, data);
  }
  /** Test helper. */
  text(path: string): string | undefined {
    const d = this.data.get(path);
    return d === undefined ? undefined : typeof d === "string" ? d : dec.decode(d);
  }
}

export class App {
  vault = new Vault();
  fileManager = {};
  workspace = {};
}

export class Notice {
  static log: string[] = [];
  hidden = false;
  constructor(public message: string, public timeout?: number) {
    Notice.log.push(message);
  }
  setMessage(m: string): this {
    this.message = m;
    return this;
  }
  hide(): void {
    this.hidden = true;
  }
}

export class Component {
  load(): void {}
  unload(): void {}
  register(): void {}
  registerEvent(): void {}
}

export interface Command {
  id: string;
  name: string;
  callback?: () => unknown;
  hotkeys?: unknown[];
}

export class Plugin extends Component {
  settings?: unknown;
  commands: Command[] = [];
  settingTabs: PluginSettingTab[] = [];
  private stored: unknown = null;
  constructor(public app: App, public manifest: Record<string, unknown> = {}) {
    super();
  }
  onload(): void | Promise<void> {}
  onunload(): void {}
  addCommand(c: Command): Command {
    this.commands.push(c);
    return c;
  }
  addSettingTab(t: PluginSettingTab): void {
    this.settingTabs.push(t);
  }
  addRibbonIcon(): FakeEl {
    return new FakeEl();
  }
  async loadData(): Promise<unknown> {
    return this.stored === null ? null : JSON.parse(JSON.stringify(this.stored));
  }
  async saveData(d: unknown): Promise<void> {
    this.stored = JSON.parse(JSON.stringify(d));
  }
}

export class Modal {
  static opened: Modal[] = [];
  contentEl = new FakeEl();
  titleEl = new FakeEl("h2");
  constructor(public app: App) {}
  open(): void {
    Modal.opened.push(this);
    void this.onOpen();
  }
  close(): void {
    this.onClose();
  }
  onOpen(): void | Promise<void> {}
  onClose(): void {}
}

export class SuggestModal<T> extends Modal {
  placeholder = "";
  setPlaceholder(p: string): void {
    this.placeholder = p;
  }
  // Subclasses implement these.
  getSuggestions(_q: string): T[] {
    return [];
  }
}

export interface FuzzyMatch<T> {
  item: T;
}

export abstract class FuzzySuggestModal<T> extends SuggestModal<FuzzyMatch<T>> {
  abstract getItems(): T[];
  abstract getItemText(item: T): string;
  abstract onChooseItem(item: T, evt?: unknown): void;
}

export class PluginSettingTab {
  containerEl = new FakeEl();
  constructor(public app: App, public plugin: Plugin) {}
  display(): void {}
  hide(): void {}
}

class ValueComponent {
  value = "";
  placeholder = "";
  handler?: (v: string) => unknown;
  inputEl = { rows: 0 };
  setValue(v: string): this {
    this.value = v;
    return this;
  }
  getValue(): string {
    return this.value;
  }
  setPlaceholder(p: string): this {
    this.placeholder = p;
    return this;
  }
  onChange(cb: (v: string) => unknown): this {
    this.handler = cb;
    return this;
  }
  /** Test helper: simulate typing. */
  async type(v: string): Promise<void> {
    this.value = v;
    await this.handler?.(v);
  }
}
export class TextComponent extends ValueComponent {}
export class TextAreaComponent extends ValueComponent {}

export class ButtonComponent {
  text = "";
  handler?: () => unknown;
  setButtonText(t: string): this {
    this.text = t;
    return this;
  }
  setCta(): this {
    return this;
  }
  onClick(cb: () => unknown): this {
    this.handler = cb;
    return this;
  }
  async click(): Promise<void> {
    await this.handler?.();
  }
}

export class Setting {
  static all: Setting[] = [];
  name = "";
  desc = "";
  heading = false;
  controls: (TextComponent | TextAreaComponent | ButtonComponent)[] = [];
  settingEl: FakeEl;
  constructor(containerEl: FakeEl) {
    this.settingEl = containerEl.createDiv({ cls: "setting-item" });
    Setting.all.push(this);
  }
  setName(n: string): this {
    this.name = n;
    this.settingEl.createDiv({ text: n, cls: "setting-item-name" });
    return this;
  }
  setDesc(d: string): this {
    this.desc = d;
    return this;
  }
  setHeading(): this {
    this.heading = true;
    return this;
  }
  addText(cb: (c: TextComponent) => unknown): this {
    const c = new TextComponent();
    cb(c);
    this.controls.push(c);
    return this;
  }
  addTextArea(cb: (c: TextAreaComponent) => unknown): this {
    const c = new TextAreaComponent();
    cb(c);
    this.controls.push(c);
    return this;
  }
  addButton(cb: (c: ButtonComponent) => unknown): this {
    const c = new ButtonComponent();
    cb(c);
    this.controls.push(c);
    return this;
  }
}

/** Obsidian returns its bundled pdf.js; tests use pdfjs-dist's Node-compatible legacy build. */
export async function loadPdfJs(): Promise<unknown> {
  return import("pdfjs-dist/legacy/build/pdf.mjs");
}

export function resetMockState(): void {
  Notice.log = [];
  Modal.opened = [];
  Setting.all = [];
}
