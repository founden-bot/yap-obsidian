import {
  Editor,
  FuzzySuggestModal,
  MarkdownView,
  Menu,
  Notice,
  Plugin,
  TAbstractFile,
  TFile,
  normalizePath,
  requestUrl,
} from "obsidian";
import { getPlansUrl, hasActivePro, refreshAccount, type HttpPostFn } from "./account";
import { decodeAudioToMono16k, startMicRecording, type MicRecordingSession } from "./audio";
import { YapSettingTab } from "./settings";
import { LocalSpeechEngine, type SpeechProgress } from "./speech-engine";
import {
  addWord,
  applyWikilinks,
  extractVaultWords,
  formatTimestamp,
  formatTranscriptMarkdown,
  polish,
  smartSpace,
  writeMine,
} from "./text-processing";
import {
  AUDIO_EXTENSIONS,
  DEFAULT_SETTINGS,
  FREE_LIMITS,
  ORT_WASM,
  PRO_LIMITS,
  YAP_LINKS,
  type YapPluginSettings,
} from "./types";

interface InternalPluginsHost {
  internalPlugins?: {
    getPluginById?: (id: string) => { instance?: { options?: { folder?: unknown } } } | undefined;
  };
}

type PluginState = "idle" | "recording" | "transcribing" | "preparing";

class AudioFilePickerModal extends FuzzySuggestModal<TFile> {
  constructor(
    plugin: YapDictationPlugin,
    private readonly files: TFile[],
    private readonly onChoose: (file: TFile) => void
  ) {
    super(plugin.app);
    this.setPlaceholder("Choose an audio file in your vault to transcribe locally...");
  }

  getItems(): TFile[] {
    return this.files;
  }

  getItemText(item: TFile): string {
    return item.path;
  }

  onChooseItem(item: TFile): void {
    this.onChoose(item);
  }
}

export default class YapDictationPlugin extends Plugin {
  settings: YapPluginSettings = { ...DEFAULT_SETTINGS };
  private engine!: LocalSpeechEngine;
  private state: PluginState = "idle";
  private recording: MicRecordingSession | null = null;
  private recordTimer: number | null = null;
  private ribbonEl: HTMLElement | null = null;
  private statusEl: HTMLElement | null = null;
  private statusTextEl: HTMLElement | null = null;
  private targetEditor: Editor | null = null;

  readonly httpPost: HttpPostFn = async (url, body, token) => {
    const res = await requestUrl({
      url,
      method: "POST",
      contentType: "application/json",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: JSON.stringify(body),
      throw: false,
    });
    let json: Record<string, unknown> = {};
    try {
      json = (res.json as Record<string, unknown>) ?? JSON.parse(res.text || "{}");
    } catch {
      json = {};
    }
    return { status: res.status, json };
  };

  async onload(): Promise<void> {
    await this.loadSettings();

    const cacheDir = normalizePath(
      `${this.manifest.dir ?? `${this.app.vault.configDir}/plugins/yap-voice-dictation`}/cache`
    );
    const wasmPath = normalizePath(`${cacheDir}/${ORT_WASM.filename}`);

    this.engine = new LocalSpeechEngine({
      readCachedWasm: async () => {
        try {
          if (await this.app.vault.adapter.exists(wasmPath)) {
            return await this.app.vault.adapter.readBinary(wasmPath);
          }
        } catch {
          // Cache miss.
        }
        return null;
      },
      writeCachedWasm: async (bytes) => {
        if (!(await this.app.vault.adapter.exists(cacheDir))) {
          await this.app.vault.adapter.mkdir(cacheDir);
        }
        await this.app.vault.adapter.writeBinary(wasmPath, bytes);
      },
      downloadBinary: async (url) => {
        const res = await requestUrl({ url, method: "GET", throw: true });
        return res.arrayBuffer;
      },
    });

    this.ribbonEl = this.addRibbonIcon("mic", "Yap: Start or stop voice dictation", () => {
      void this.toggleDictation();
    });

    this.statusEl = this.addStatusBarItem();
    this.statusEl.addClass("yap-status-bar");
    this.statusEl.createSpan({ cls: "yap-status-dot" });
    this.statusTextEl = this.statusEl.createSpan({ text: "Yap" });
    this.statusEl.setAttr("aria-label", "Click to start or stop Yap voice dictation");
    this.registerDomEvent(this.statusEl, "click", () => {
      void this.toggleDictation();
    });

    this.addCommand({
      id: "toggle-dictation",
      name: "Start or stop voice dictation",
      editorCallback: (editor) => {
        void this.toggleDictation(editor);
      },
    });

    this.addCommand({
      id: "cancel-dictation",
      name: "Cancel current dictation",
      callback: () => {
        this.cancelDictation();
      },
    });

    this.addCommand({
      id: "transcribe-vault-audio",
      name: "Transcribe audio file in vault",
      callback: () => {
        const audioFiles = this.app.vault
          .getFiles()
          .filter((f) => AUDIO_EXTENSIONS.has(f.extension.toLowerCase()));
        if (!audioFiles.length) {
          new Notice("No audio files found in this vault.");
          return;
        }
        new AudioFilePickerModal(this, audioFiles, (file) => {
          void this.transcribeVaultFile(file);
        }).open();
      },
    });

    this.addCommand({
      id: "dictate-daily-note",
      name: "Dictate into today's daily note",
      callback: async () => {
        const editor = await this.openTodayDailyNote();
        if (editor) await this.toggleDictation(editor);
      },
    });

    this.addCommand({
      id: "add-selection-to-words",
      name: "Add selected text to custom words",
      editorCallback: async (editor) => {
        const selected = editor.getSelection().trim();
        if (!selected) {
          new Notice("Select a word or name first.");
          return;
        }
        const next = addWord(this.settings.customWords, selected);
        if (!next) {
          new Notice("Selected text could not be saved as a custom word.");
          return;
        }
        this.settings.customWords = next;
        await this.saveSettings();
        if (!hasActivePro(this.settings.account) && next.length > FREE_LIMITS.words) {
          new Notice(
            `Saved "${selected}" (free tier activates first ${FREE_LIMITS.words} words; unlock up to ${PRO_LIMITS.words} in Settings > Yap > Pro account).`
          );
        } else {
          new Notice(`Saved "${selected}" to Yap custom words.`);
        }
      },
    });

    this.addCommand({
      id: "open-pro-plans",
      name: "Open Yap Pro plans",
      callback: async () => {
        const url = await getPlansUrl(this.settings.account, YAP_LINKS.proPage, this.httpPost, "obsidian");
        window.open(url, "_blank", "noopener,noreferrer");
      },
    });

    this.addCommand({
      id: "prepare-offline-model",
      name: "Download or verify offline speech model",
      callback: async () => {
        try {
          await this.prepareModel();
          new Notice("Yap offline speech model is ready.");
        } catch (err) {
          new Notice(err instanceof Error ? err.message : "Could not download speech model.");
        }
      },
    });

    this.registerEvent(
      this.app.workspace.on("file-menu", (menu: Menu, file: TAbstractFile) => {
        if (file instanceof TFile && AUDIO_EXTENSIONS.has(file.extension.toLowerCase())) {
          menu.addItem((item) => {
            item
              .setTitle("Transcribe with Yap (offline)")
              .setIcon("mic")
              .onClick(() => {
                void this.transcribeVaultFile(file);
              });
          });
        }
      })
    );

    this.addSettingTab(new YapSettingTab(this.app, this));
    this.updateUi();
  }

  onunload(): void {
    this.stopRecordTimer();
    this.recording?.cancel();
    this.recording = null;
    this.engine?.dispose();
  }

  async loadSettings(): Promise<void> {
    const saved = (await this.loadData()) as Partial<YapPluginSettings> | null;
    this.settings = Object.assign({}, DEFAULT_SETTINGS, saved ?? {});
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  async refreshProAccount(): Promise<void> {
    if (!this.settings.account) return;
    const updated = await refreshAccount(this.settings.account, this.httpPost);
    this.settings.account = updated;
    await this.saveSettings();
  }

  private async refreshAccountIfDue(): Promise<void> {
    const acc = this.settings.account;
    if (acc && Date.now() >= (acc.checkAgainAt || 0)) {
      await this.refreshProAccount();
    }
  }

  private updateUi(detail?: string): void {
    if (this.ribbonEl) {
      this.ribbonEl.toggleClass("yap-ribbon-recording", this.state === "recording");
    }
    if (this.statusEl && this.statusTextEl) {
      this.statusEl.toggleClass("is-recording", this.state === "recording");
      this.statusEl.toggleClass("is-busy", this.state === "transcribing" || this.state === "preparing");
      if (this.state === "recording") {
        const secs = this.recording ? (Date.now() - this.recording.startedAt) / 1000 : 0;
        this.statusTextEl.setText(`Listening ${formatTimestamp(secs)}`);
      } else if (this.state === "preparing") {
        this.statusTextEl.setText(detail || "Preparing model...");
      } else if (this.state === "transcribing") {
        this.statusTextEl.setText(detail || "Transcribing...");
      } else {
        this.statusTextEl.setText("Yap");
      }
    }
  }

  private stopRecordTimer(): void {
    if (this.recordTimer !== null) {
      window.clearInterval(this.recordTimer);
      this.recordTimer = null;
    }
  }

  private handleProgress = (p: SpeechProgress): void => {
    if (p.stage === "wasm") {
      this.updateUi("Downloading runtime...");
    } else if (p.stage === "model") {
      const mb = p.loadedBytes ? ` (${Math.round(p.loadedBytes / 1_000_000)} MB)` : "";
      this.updateUi(`Downloading model${mb}...`);
    } else if (p.stage === "warming") {
      this.updateUi("Warming model...");
    } else if (p.stage === "transcribing" && p.chunkIndex && p.chunkCount) {
      this.updateUi(`Transcribing ${p.chunkIndex}/${p.chunkCount}...`);
    }
  };

  async prepareModel(): Promise<void> {
    if (this.state !== "idle") return;
    this.state = "preparing";
    this.updateUi("Preparing model...");
    try {
      await this.engine.prepare(this.settings.language, this.settings.modelTier, this.handleProgress);
    } finally {
      this.state = "idle";
      this.updateUi();
    }
  }

  countVaultVocabulary(): number {
    return this.collectVaultVocabulary(true).words.length;
  }

  private collectVaultVocabulary(pro: boolean): { words: ReturnType<typeof extractVaultWords>; titles: string[] } {
    if (!this.settings.useVaultWords) return { words: [], titles: [] };
    const files = this.app.vault.getMarkdownFiles();
    const titles: string[] = [];
    const aliases: string[] = [];
    for (const file of files) {
      titles.push(file.basename);
      const fm = this.app.metadataCache.getFileCache(file)?.frontmatter;
      const rawAliases: unknown = fm?.aliases ?? fm?.alias;
      if (Array.isArray(rawAliases)) {
        for (const a of rawAliases) {
          if (typeof a === "string") aliases.push(a);
        }
      } else if (typeof rawAliases === "string") {
        aliases.push(rawAliases);
      }
    }
    const limit = pro ? PRO_LIMITS.vaultWords : FREE_LIMITS.vaultWords;
    const words = extractVaultWords(titles, aliases, limit);
    return { words, titles: words.map((w) => w.word) };
  }

  private postProcessText(raw: string, language: string): string {
    const pro = hasActivePro(this.settings.account);
    const cleaned = polish(raw, {
      language,
      applyCommands: this.settings.spokenPunctuation,
      removeFillers: this.settings.removeFillers,
      autoPunctuate: this.settings.autoPunctuate,
    });
    if (!cleaned) return "";

    const activeCustom = this.settings.customWords.slice(0, pro ? PRO_LIMITS.words : FREE_LIMITS.words);
    const activeTexts = this.settings.savedTexts.slice(0, pro ? PRO_LIMITS.savedTexts : FREE_LIMITS.savedTexts);
    const vaultVocab = this.collectVaultVocabulary(pro);

    // User-authored custom words take priority over automatic vault note titles.
    const mergedWords = [...activeCustom, ...vaultVocab.words];
    let text = writeMine(cleaned, { words: mergedWords, texts: activeTexts });

    if (pro && this.settings.autoWikilinkVaultTitles && vaultVocab.titles.length > 0) {
      text = applyWikilinks(text, vaultVocab.titles);
    }
    return text;
  }

  private insertIntoEditor(editor: Editor, text: string): void {
    const cursor = editor.getCursor("from");
    const line = editor.getLine(cursor.line) ?? "";
    const prevChar = cursor.ch > 0 ? line.charAt(cursor.ch - 1) : "";
    const toInsert = smartSpace(prevChar, text);
    editor.replaceSelection(toInsert);
  }

  async toggleDictation(explicitEditor?: Editor): Promise<void> {
    if (this.state === "preparing" || this.state === "transcribing") {
      new Notice("Yap is currently processing speech. Please wait a moment.");
      return;
    }

    if (this.state === "recording" && this.recording) {
      this.stopRecordTimer();
      const session = this.recording;
      this.recording = null;
      this.state = "transcribing";
      this.updateUi("Transcribing...");
      try {
        const pcm = await session.stop();
        if (pcm.length < 4800) {
          new Notice("No speech detected.");
          return;
        }
        await this.refreshAccountIfDue();
        const res = await this.engine.transcribe(
          pcm,
          this.settings.language,
          this.settings.modelTier,
          this.handleProgress
        );
        const text = this.postProcessText(res.text, res.language);
        if (!text) {
          new Notice("No speech detected.");
          return;
        }
        const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
        const editor = this.targetEditor ?? activeView?.editor ?? null;
        if (editor) {
          this.insertIntoEditor(editor, text);
        } else if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
          new Notice("Copied dictation to clipboard.");
        }
      } catch (err) {
        new Notice(err instanceof Error ? err.message : "Dictation failed.");
      } finally {
        this.targetEditor = null;
        this.state = "idle";
        this.updateUi();
      }
      return;
    }

    const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
    this.targetEditor = explicitEditor ?? activeView?.editor ?? null;
    try {
      this.recording = await startMicRecording();
      this.state = "recording";
      this.updateUi();
      this.recordTimer = window.setInterval(() => this.updateUi(), 500);
      new Notice("Yap is listening. Click the mic icon or run the command again to finish.");
    } catch (err) {
      this.targetEditor = null;
      this.state = "idle";
      this.updateUi();
      new Notice(err instanceof Error ? err.message : "Could not open microphone.");
    }
  }

  cancelDictation(): void {
    if (this.state !== "recording" || !this.recording) return;
    this.stopRecordTimer();
    this.recording.cancel();
    this.recording = null;
    this.targetEditor = null;
    this.state = "idle";
    this.updateUi();
    new Notice("Dictation cancelled.");
  }

  async transcribeVaultFile(file: TFile): Promise<void> {
    if (this.state !== "idle") {
      new Notice("Yap is busy. Finish or cancel the current dictation first.");
      return;
    }
    this.state = "transcribing";
    this.updateUi("Decoding audio...");
    try {
      await this.refreshAccountIfDue();
      const pro = hasActivePro(this.settings.account);
      const maxMinutes = pro ? PRO_LIMITS.audioMinutes : FREE_LIMITS.audioMinutes;
      const bytes = await this.app.vault.readBinary(file);
      const pcm = await decodeAudioToMono16k(bytes);
      if (pcm.length < 4800) {
        new Notice("Audio file is empty or too short to transcribe.");
        return;
      }
      const { segments, language, truncated } = await this.engine.transcribeInSegments(
        pcm,
        this.settings.language,
        this.settings.modelTier,
        maxMinutes * 60,
        this.handleProgress
      );
      const processed = segments.map((s) => ({
        startSec: s.startSec,
        text: this.postProcessText(s.text, language),
      }));
      const markdown = formatTranscriptMarkdown(file.name, processed, {
        includeTimestamps: this.settings.includeTimestamps,
        truncatedAtMinutes: truncated ? maxMinutes : null,
      });

      const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
      if (this.settings.transcriptDestination === "cursor" && activeView?.editor) {
        this.insertIntoEditor(activeView.editor, `\n${markdown}`);
        new Notice(
          truncated
            ? `Inserted first ${maxMinutes} minutes of ${file.name} (free limit). Upgrade to Yap Pro in Settings for up to ${PRO_LIMITS.audioMinutes} minutes.`
            : `Inserted transcript for ${file.name}.`
        );
      } else {
        const folder = file.parent?.path && file.parent.path !== "/" ? `${file.parent.path}/` : "";
        let targetPath = normalizePath(`${folder}${file.basename} transcript.md`);
        let suffix = 2;
        while (await this.app.vault.adapter.exists(targetPath)) {
          targetPath = normalizePath(`${folder}${file.basename} transcript ${suffix++}.md`);
        }
        const created = await this.app.vault.create(targetPath, markdown);
        await this.app.workspace.getLeaf(false).openFile(created);
        new Notice(
          truncated
            ? `Created ${created.basename} (stopped at ${maxMinutes}-minute free limit). Upgrade to Yap Pro in Settings for full-length files.`
            : `Created ${created.basename}.`
        );
      }
    } catch (err) {
      new Notice(err instanceof Error ? err.message : "Could not transcribe audio file.");
    } finally {
      this.state = "idle";
      this.updateUi();
    }
  }

  private async openTodayDailyNote(): Promise<Editor | null> {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const dd = String(now.getDate()).padStart(2, "0");
    const dateName = `${yyyy}-${mm}-${dd}`;

    // Respect core Daily Notes folder setting if configured.
    const host = this.app as unknown as InternalPluginsHost;
    const dailyPlugin = host.internalPlugins?.getPluginById?.("daily-notes");
    const folder = typeof dailyPlugin?.instance?.options?.folder === "string"
      ? dailyPlugin.instance.options.folder.trim()
      : "";
    const notePath = normalizePath(folder ? `${folder}/${dateName}.md` : `${dateName}.md`);

    const existing = this.app.vault.getAbstractFileByPath(notePath);
    let file: TFile;
    if (existing instanceof TFile) {
      file = existing;
    } else {
      if (folder && !(await this.app.vault.adapter.exists(normalizePath(folder)))) {
        await this.app.vault.createFolder(normalizePath(folder));
      }
      file = await this.app.vault.create(notePath, `# ${dateName}\n\n`);
    }
    const leaf = this.app.workspace.getLeaf(false);
    await leaf.openFile(file);
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (!view) return null;
    const lastLine = view.editor.lastLine();
    view.editor.setCursor({ line: lastLine, ch: view.editor.getLine(lastLine).length });
    return view.editor;
  }
}
