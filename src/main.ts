import {
  Editor,
  FuzzySuggestModal,
  MarkdownView,
  Menu,
  Notice,
  Platform,
  Plugin,
  TAbstractFile,
  TFile,
  moment,
  normalizePath,
  requestUrl,
} from "obsidian";
import { getPlansUrl, hasActivePro, refreshAccount, type HttpPostFn } from "./account";
import { decodeAudioToMono16k, startMicRecording, type MicRecordingSession } from "./audio";
import { YapSettingTab } from "./settings";
import { hasGraphicsChip, LocalSpeechEngine, type SpeechProgress } from "./speech-engine";
import {
  addWord,
  applyWikilinks,
  extractVaultWords,
  formatTimestamp,
  formatTranscriptCallout,
  formatTranscriptMarkdown,
  polish,
  smartSpace,
  transcriptCalloutTitle,
  type TranscriptSegment,
  writeMine,
} from "./text-processing";
import {
  AUDIO_EXTENSIONS,
  DEFAULT_SETTINGS,
  FREE_LIMITS,
  PRO_LIMITS,
  YAP_LINKS,
  type ModelTier,
  type YapPluginSettings,
} from "./types";

interface InternalPluginsHost {
  internalPlugins?: {
    getPluginById?: (id: string) => { instance?: { options?: { folder?: unknown; format?: unknown; template?: unknown } } } | undefined;
  };
}

/** Where the words go: a note's editor, or a text field such as a search box or a property. */
type Target = Editor | HTMLInputElement | HTMLTextAreaElement;

interface FileTranscript {
  segments: TranscriptSegment[];
  truncatedAtMinutes: number | null;
}

/** Obsidian's own moment: its type says namespace, the value is the function. */
const now = moment as unknown as () => { format: (pattern: string) => string };

const MIN_SAMPLES = 4800;
const PIECE_SAMPLES = 28 * 16_000;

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
  private phoneBar: { notice: Notice; el: HTMLElement; textEl: HTMLElement; actionsEl: HTMLElement } | null = null;
  private target: Target | null = null;
  private lastText = "";
  private holding = false;
  private attempt = 0;
  private readonly arrived: TFile[] = [];
  private readonly ownRecordings = new Set<string>();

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
    this.engine = new LocalSpeechEngine({
      readCachedWasm: async (filename) => {
        const at = normalizePath(`${cacheDir}/${filename}`);
        try {
          if (await this.app.vault.adapter.exists(at)) return await this.app.vault.adapter.readBinary(at);
        } catch {
          // Cache miss.
        }
        return null;
      },
      writeCachedWasm: async (filename, bytes) => {
        if (!(await this.app.vault.adapter.exists(cacheDir))) {
          await this.app.vault.adapter.mkdir(cacheDir);
        }
        await this.app.vault.adapter.writeBinary(normalizePath(`${cacheDir}/${filename}`), bytes);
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
      icon: "mic",
      callback: () => {
        void this.toggleDictation();
      },
    });

    this.addCommand({
      id: "cancel-dictation",
      name: "Cancel current dictation",
      icon: "mic-off",
      callback: () => {
        this.cancelDictation();
      },
    });

    this.addCommand({
      id: "transcribe-vault-audio",
      name: "Transcribe audio file in vault",
      icon: "file-audio",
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
      id: "transcribe-note-recordings",
      name: "Transcribe the recordings in this note",
      icon: "captions",
      checkCallback: (checking) => {
        const note = this.app.workspace.getActiveFile();
        if (!note || note.extension !== "md" || !this.recordingsIn(note).length) return false;
        if (!checking) void this.transcribeNoteRecordings(note);
        return true;
      },
    });

    this.addCommand({
      id: "insert-last-dictation",
      name: "Insert the last dictation again",
      icon: "clipboard-paste",
      callback: async () => {
        if (!this.lastText) {
          new Notice("Nothing dictated yet since Obsidian started.");
          return;
        }
        await this.place(this.findTarget(), this.lastText);
      },
    });

    this.addCommand({
      id: "dictate-daily-note",
      name: "Dictate into today's daily note",
      icon: "calendar-plus",
      callback: async () => {
        if (this.state !== "idle") {
          await this.toggleDictation();
          return;
        }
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

    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu: Menu, _editor, info) => {
        const note = info.file;
        if (!note || !this.recordingsIn(note).length) return;
        menu.addItem((item) => {
          item
            .setTitle("Transcribe the recordings in this note")
            .setIcon("mic")
            .onClick(() => {
              void this.transcribeNoteRecordings(note);
            });
        });
      })
    );

    // Obsidian announces every existing file while it opens, so new ones count from there on.
    this.app.workspace.onLayoutReady(() => {
      this.registerEvent(
        this.app.vault.on("create", (file) => {
          if (file instanceof TFile && AUDIO_EXTENSIONS.has(file.extension.toLowerCase())) void this.recordingArrived(file);
        })
      );
    });

    const listen = (doc: Document) => {
      this.registerDomEvent(doc, "keydown", (event) => this.holdKeyDown(event), { capture: true });
      this.registerDomEvent(doc, "keyup", (event) => this.holdKeyUp(event), { capture: true });
    };
    listen(this.app.workspace.containerEl.ownerDocument);
    this.registerEvent(this.app.workspace.on("window-open", (win) => listen(win.doc)));

    this.addSettingTab(new YapSettingTab(this.app, this));
    this.updateUi();
  }

  onunload(): void {
    this.stopRecordTimer();
    this.recording?.cancel();
    this.recording = null;
    this.arrived.length = 0;
    this.phoneBar?.notice.hide();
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
    const text =
      this.state === "recording"
        ? `Listening ${formatTimestamp(this.recording ? (Date.now() - this.recording.startedAt) / 1000 : 0)}`
        : this.state === "preparing"
          ? detail || "Preparing model..."
          : this.state === "transcribing"
            ? detail || "Transcribing..."
            : "";
    this.ribbonEl?.toggleClass("yap-ribbon-recording", this.state === "recording");
    this.statusEl?.toggleClass("is-recording", this.state === "recording");
    this.statusEl?.toggleClass("is-busy", this.state === "transcribing" || this.state === "preparing");
    this.statusTextEl?.setText(text || "Yap");
    if (Platform.isMobile) this.updatePhoneBar(text);
  }

  /** Phones have no status bar, so what it says stands above the note there, with a way to finish or cancel. */
  private updatePhoneBar(text: string): void {
    if (!text) {
      this.phoneBar?.notice.hide();
      this.phoneBar = null;
      return;
    }
    if (!this.phoneBar?.el.isConnected) {
      const content = createFragment();
      const el = content.createDiv({ cls: "yap-phone-bar" });
      const textEl = el.createSpan({ cls: "yap-phone-text" });
      const actionsEl = el.createDiv({ cls: "yap-phone-actions" });
      const cancel = actionsEl.createEl("button", { text: "Cancel" });
      const finish = actionsEl.createEl("button", { text: "Finish", cls: "mod-cta" });
      cancel.addEventListener("click", () => this.cancelDictation());
      finish.addEventListener("click", () => void this.finishDictation());
      // A touch here leaves the keyboard and the bar where they are.
      el.addEventListener("mousedown", (event) => event.preventDefault());
      el.addEventListener("click", (event) => event.stopPropagation());
      this.phoneBar = { notice: new Notice(content, 0), el, textEl, actionsEl };
    }
    this.phoneBar.textEl.setText(text);
    this.phoneBar.actionsEl.toggle(this.state === "recording");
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
    } else if (p.stage === "model" && p.saved) {
      this.updateUi("Opening the speech model...");
    } else if (p.stage === "model") {
      const mb = p.loadedBytes
        ? ` ${Math.min(Math.round(p.loadedBytes / 1_000_000), p.totalMb ?? Infinity)} of ${p.totalMb ?? "?"} MB`
        : "";
      this.updateUi(`Downloading model${mb}...`);
    } else if (p.stage === "warming") {
      this.updateUi("Starting model...");
    } else if (p.stage === "transcribing" && p.chunkIndex && p.chunkCount && p.chunkCount > 1) {
      this.updateUi(`Transcribing ${p.chunkIndex}/${p.chunkCount}...`);
    }
  };

  async prepareModel(onText?: (text: string) => void): Promise<void> {
    if (this.state !== "idle") return;
    this.state = "preparing";
    this.updateUi("Preparing model...");
    try {
      await this.engine.prepare(this.settings.language, await this.usableTier(), (p) => {
        this.handleProgress(p);
        if (p.stage === "model" && !p.saved && p.loadedBytes && p.totalMb) {
          onText?.(`${Math.min(100, Math.round(p.loadedBytes / 10_000 / p.totalMb))}%`);
        }
      });
    } finally {
      this.state = "idle";
      this.updateUi();
    }
  }

  /** The chosen model, or the standard one where this device cannot run the most accurate one. */
  private async usableTier(): Promise<ModelTier> {
    if (this.settings.modelTier !== "best") return this.settings.modelTier;
    return (await this.canRunBest()) ? "best" : "base";
  }

  /** Runs a job on the chosen model; where the graphics chip fails it, the standard model finishes the job. */
  private async withModel<T>(job: (tier: ModelTier) => Promise<T>): Promise<T> {
    const tier = await this.usableTier();
    try {
      return await job(tier);
    } catch (err) {
      if (tier !== "best") throw err;
      const done = await job("base");
      new Notice("The most accurate model did not run on this computer this time, so Yap used the standard one.");
      return done;
    }
  }

  async canRunBest(): Promise<boolean> {
    return !Platform.isMobile && (await hasGraphicsChip());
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

  private findTarget(): Target | null {
    const focused = activeDocument.activeElement;
    if (focused?.closest(".prompt")) return this.app.workspace.activeEditor?.editor ?? null;
    if (focused?.tagName === "TEXTAREA") return focused as HTMLTextAreaElement;
    if (focused?.tagName === "INPUT" && /^(text|search|url|)$/.test((focused as HTMLInputElement).type)) return focused as HTMLInputElement;
    return this.app.workspace.activeEditor?.editor ?? this.app.workspace.getActiveViewOfType(MarkdownView)?.editor ?? null;
  }

  /** Puts the words where they were asked for; without such a place they go to the clipboard, never lost. */
  private async place(target: Target | null, text: string): Promise<void> {
    if (target && "setRangeText" in target) {
      if (target.isConnected) {
        const from = target.selectionStart ?? target.value.length;
        target.setRangeText(smartSpace(target.value.charAt(from - 1), text), from, target.selectionEnd ?? from, "end");
        target.dispatchEvent(new Event("input", { bubbles: true }));
        return;
      }
    } else if (target) {
      this.insertIntoEditor(target, text);
      return;
    }
    await navigator.clipboard.writeText(text);
    new Notice("Copied the dictation: open a note and paste it.");
  }

  async toggleDictation(explicitEditor?: Editor): Promise<void> {
    if (this.state === "preparing" || this.state === "transcribing") {
      new Notice("Yap is still writing the last recording. Please wait a moment.");
      return;
    }
    if (this.state === "recording") {
      await this.finishDictation();
      return;
    }

    this.target = explicitEditor ?? this.findTarget();
    this.state = "recording";
    const attempt = ++this.attempt;
    try {
      const session = await startMicRecording();
      // Cancelled while the computer was still opening the microphone.
      if (attempt !== this.attempt) {
        session.cancel();
        return;
      }
      this.recording = session;
      this.updateUi();
      this.recordTimer = window.setInterval(() => this.updateUi(), 500);
      if (this.settings.dictations < 3 && !this.holding && !Platform.isMobile) {
        new Notice("Yap is listening. Click the microphone or run the command again to finish.");
      }
    } catch (err) {
      if (attempt !== this.attempt) return;
      this.target = null;
      this.state = "idle";
      this.updateUi();
      new Notice(
        err instanceof DOMException && err.name === "NotAllowedError"
          ? "Obsidian may not use the microphone yet. Allow it in your system's privacy settings, then try again."
          : err instanceof DOMException && err.name === "NotFoundError"
            ? "No microphone found. Connect one, then try again."
            : err instanceof Error
              ? err.message
              : "Could not open the microphone."
      );
    }
  }

  private async finishDictation(): Promise<void> {
    const session = this.recording;
    if (!session) return;
    this.stopRecordTimer();
    this.recording = null;
    this.state = "transcribing";
    this.updateUi("Transcribing...");
    const target = this.target;
    let kept = "";
    try {
      const recorded = await session.stop();
      if (!recorded || recorded.pcm.length < MIN_SAMPLES) {
        new Notice("No speech detected.");
        return;
      }
      if (this.settings.keepRecording) kept = await this.keepRecording(recorded.bytes, recorded.extension);
      await this.refreshAccountIfDue();
      const { language } = this.settings;
      const raw = await this.withModel(async (tier) => {
        if (recorded.pcm.length <= PIECE_SAMPLES) {
          return this.engine.transcribe(recorded.pcm, language, tier, this.handleProgress);
        }
        const long = await this.engine.transcribeInSegments(recorded.pcm, language, tier, Infinity, this.handleProgress);
        return { text: long.segments.map((s) => s.text).join(" "), language: long.language };
      });
      const text = this.postProcessText(raw.text, raw.language);
      if (!text && !kept) {
        new Notice("No speech detected.");
        return;
      }
      if (text) this.lastText = text;
      await this.place(target, kept ? `${kept}\n\n${text}\n` : text);
      if (text) await this.countDictation();
    } catch (err) {
      const why = err instanceof Error ? err.message : "Dictation failed.";
      if (kept) await this.place(target, `${kept}\n`).catch(() => {});
      new Notice(kept ? `${why} Your recording is kept in the note.` : why);
    } finally {
      this.target = null;
      this.settle();
    }
  }

  private settle(): void {
    this.state = "idle";
    this.updateUi();
    void this.transcribeArrived();
  }

  /** The recording as a file where this vault keeps its attachments; returns its embed. */
  private async keepRecording(bytes: ArrayBuffer, extension: string): Promise<string> {
    const name = `Recording ${now().format("YYYYMMDDHHmmss")}.${extension}`;
    const path = await this.app.fileManager.getAvailablePathForAttachment(name, this.app.workspace.getActiveFile()?.path ?? "");
    this.ownRecordings.add(path);
    const file = await this.app.vault.createBinary(path, bytes);
    return `![[${file.name}]]`;
  }

  /**
   * Once, the offer of the most accurate model where this computer can run it: after the second dictation in English,
   * after the first in another language, where the standard model gets about a third of the words wrong
   * (Dutch, 501 words, measured in Obsidian: 36% against 4%).
   */
  private async countDictation(): Promise<void> {
    this.settings.dictations += 1;
    await this.saveSettings();
    if (this.settings.dictations !== (this.settings.language === "en" ? 2 : 1) || this.settings.modelTier === "best" || !(await this.canRunBest())) return;
    const text = createFragment();
    text.createDiv({ text: "This computer can run Yap's most accurate model, free: one download of 564 MB, then it works offline too." });
    const use = text.createEl("button", { text: "Use the most accurate model", cls: "mod-cta yap-notice-button" });
    const notice = new Notice(text, 20_000);
    use.addEventListener("click", () => {
      notice.hide();
      this.settings.modelTier = "best";
      void this.saveSettings()
        .then(() => this.prepareModel())
        .then(() => new Notice("Yap now uses the most accurate model."))
        .catch((err: unknown) => new Notice(err instanceof Error ? err.message : "Could not download the model."));
    });
  }

  private holdKeyDown(event: KeyboardEvent): void {
    if (!this.settings.holdKey) return;
    if (event.code !== this.settings.holdKey) {
      // Another key joined: this was a shortcut, not a dictation.
      if (this.holding) {
        this.holding = false;
        this.cancelDictation(true);
      }
      return;
    }
    if (event.repeat || this.holding || this.state !== "idle") return;
    this.holding = true;
    void this.toggleDictation();
  }

  private holdKeyUp(event: KeyboardEvent): void {
    if (!this.holding || event.code !== this.settings.holdKey) return;
    this.holding = false;
    if (!this.recording || Date.now() - this.recording.startedAt < 300) {
      this.cancelDictation(true);
      return;
    }
    void this.finishDictation();
  }

  cancelDictation(quiet = false): void {
    if (this.state !== "recording") return;
    this.attempt += 1;
    this.stopRecordTimer();
    this.recording?.cancel();
    this.recording = null;
    this.target = null;
    this.settle();
    if (!quiet) new Notice("Dictation cancelled.");
  }

  private isBusy(): boolean {
    if (this.state === "idle") return false;
    new Notice("Yap is busy. Finish or cancel the current dictation first.");
    return true;
  }

  /** One recording of the vault as text, up to the minutes this plan covers. Null when it holds no sound. */
  private async readRecording(file: TFile): Promise<FileTranscript | null> {
    this.updateUi("Reading recording...");
    await this.refreshAccountIfDue();
    const maxMinutes = (hasActivePro(this.settings.account) ? PRO_LIMITS : FREE_LIMITS).audioMinutes;
    const pcm = await decodeAudioToMono16k(await this.app.vault.readBinary(file));
    if (pcm.length < MIN_SAMPLES) return null;
    const { segments, language, truncated } = await this.withModel((tier) =>
      this.engine.transcribeInSegments(pcm, this.settings.language, tier, maxMinutes * 60, this.handleProgress)
    );
    return {
      segments: segments.map((s) => ({ startSec: s.startSec, text: this.postProcessText(s.text, language) })),
      truncatedAtMinutes: truncated ? maxMinutes : null,
    };
  }

  private transcriptOptions(found: FileTranscript) {
    return { includeTimestamps: this.settings.includeTimestamps, truncatedAtMinutes: found.truncatedAtMinutes };
  }

  private async writeTranscriptNote(file: TFile, found: FileTranscript): Promise<TFile> {
    const folder = file.parent?.path && file.parent.path !== "/" ? `${file.parent.path}/` : "";
    let path = normalizePath(`${folder}${file.basename} transcript.md`);
    for (let n = 2; await this.app.vault.adapter.exists(path); n++) {
      path = normalizePath(`${folder}${file.basename} transcript ${n}.md`);
    }
    return this.app.vault.create(path, formatTranscriptMarkdown(file.name, found.segments, this.transcriptOptions(found)));
  }

  async transcribeVaultFile(file: TFile): Promise<void> {
    if (this.isBusy()) return;
    this.state = "transcribing";
    const editor = this.app.workspace.getActiveViewOfType(MarkdownView)?.editor;
    try {
      const found = await this.readRecording(file);
      if (!found) {
        new Notice("This recording is empty or too short to transcribe.");
        return;
      }
      const stopped = found.truncatedAtMinutes
        ? ` It stops at ${found.truncatedAtMinutes} minutes, the free limit: Yap Pro reads up to ${PRO_LIMITS.audioMinutes / 60} hours.`
        : "";
      if (this.settings.transcriptDestination === "cursor" && editor) {
        this.insertIntoEditor(editor, `\n${formatTranscriptMarkdown(file.name, found.segments, this.transcriptOptions(found))}`);
        new Notice(`Inserted the transcript of ${file.name}.${stopped}`);
      } else {
        const created = await this.writeTranscriptNote(file, found);
        await this.app.workspace.getLeaf(false).openFile(created);
        new Notice(`Created ${created.basename}.${stopped}`);
      }
    } catch (err) {
      new Notice(err instanceof Error ? err.message : "Could not transcribe this recording.");
    } finally {
      this.settle();
    }
  }

  /** The recordings embedded in a note, in their order, each once. */
  private recordingsIn(note: TFile): TFile[] {
    const files = (this.app.metadataCache.getFileCache(note)?.embeds ?? [])
      .map((embed) => this.app.metadataCache.getFirstLinkpathDest(embed.link.split("#")[0], note.path))
      .filter((file): file is TFile => !!file && AUDIO_EXTENSIONS.has(file.extension.toLowerCase()));
    return [...new Set(files)];
  }

  /** Writes each recording's words under it, in the same note. Free takes the next one, Pro all of them. */
  async transcribeNoteRecordings(note: TFile): Promise<void> {
    if (this.isBusy()) return;
    this.state = "transcribing";
    try {
      const before = await this.app.vault.read(note);
      const waiting = this.recordingsIn(note).filter((file) => !before.includes(transcriptCalloutTitle(file.name)));
      if (!waiting.length) {
        new Notice("Every recording in this note already has its transcript.");
        return;
      }
      const taken = hasActivePro(this.settings.account) ? waiting : waiting.slice(0, 1);
      let written = 0;
      for (const file of taken) {
        const found = await this.readRecording(file);
        if (!found) continue;
        const callout = formatTranscriptCallout(file.name, found.segments, this.transcriptOptions(found));
        await this.app.vault.process(note, (content) => {
          const lines = content.split("\n");
          const at = lines.findIndex((line) => this.lineEmbeds(line, file, note));
          const next = at < 0 ? lines.length : at + 1;
          lines.splice(next, 0, "", callout, ...(lines[next]?.trim() ? [""] : []));
          return lines.join("\n");
        });
        written += 1;
      }
      const left = waiting.length - taken.length;
      new Notice(
        !written
          ? "These recordings are empty or too short to transcribe."
          : left
            ? `Wrote the transcript under the first recording. ${left} more in this note: run it again for the next one, or Yap Pro does them all at once.`
            : written === 1
              ? "Wrote the transcript under its recording."
              : `Wrote ${written} transcripts, each under its recording.`
      );
    } catch (err) {
      new Notice(err instanceof Error ? err.message : "Could not transcribe the recordings in this note.");
    } finally {
      this.settle();
    }
  }

  private lineEmbeds(line: string, file: TFile, note: TFile): boolean {
    const links = [...line.matchAll(/!\[\[([^\]|#]+)[^\]]*\]\]|!\[[^\]]*\]\(<?([^)>]+)>?\)/g)].map((m) => m[1] ?? m[2].replace(/%20/g, " "));
    return links.some((link) => this.app.metadataCache.getFirstLinkpathDest(link.trim(), note.path) === file);
  }

  /** Pro, when switched on: a recording that lands in the vault (from a phone, a recorder, a sync) gets its transcript by itself. */
  private async recordingArrived(file: TFile): Promise<void> {
    if (!this.settings.autoTranscribe || !hasActivePro(this.settings.account) || this.ownRecordings.has(file.path)) return;
    // A sync can still be writing it: it is read once its size has stood still.
    for (let i = 0, size = -1; i < 60; i++) {
      await new Promise((r) => window.setTimeout(r, 2_000));
      const seen = (await this.app.vault.adapter.stat(file.path))?.size ?? 0;
      if (seen && seen === size) {
        this.arrived.push(file);
        await this.transcribeArrived();
        return;
      }
      size = seen;
    }
  }

  private async transcribeArrived(): Promise<void> {
    if (this.state !== "idle") return;
    const file = this.arrived.shift();
    if (!file) return;
    this.state = "transcribing";
    try {
      const folder = file.parent?.path && file.parent.path !== "/" ? `${file.parent.path}/` : "";
      if (!(await this.app.vault.adapter.exists(normalizePath(`${folder}${file.basename} transcript.md`)))) {
        const found = await this.readRecording(file);
        if (found?.segments.length) new Notice(`Yap wrote ${(await this.writeTranscriptNote(file, found)).basename}.`);
      }
    } catch {
      new Notice(`Yap could not transcribe ${file.name}.`);
    } finally {
      this.settle();
    }
  }

  /** Today's daily note under the vault's own Daily notes settings (folder, date format, template). */
  private async openTodayDailyNote(): Promise<Editor | null> {
    const options = (this.app as unknown as InternalPluginsHost).internalPlugins?.getPluginById?.("daily-notes")?.instance?.options;
    const setting = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
    const name = now().format(setting(options?.format) || "YYYY-MM-DD");
    const folder = setting(options?.folder);
    const path = normalizePath(`${folder ? `${folder}/` : ""}${name}.md`);

    let file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) {
      const parent = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
      if (parent && !(await this.app.vault.adapter.exists(parent))) await this.app.vault.createFolder(parent);
      const template = setting(options?.template);
      const source = template ? this.app.metadataCache.getFirstLinkpathDest(normalizePath(template), "") : null;
      const title = path.slice(path.lastIndexOf("/") + 1, -3);
      const content = (source ? await this.app.vault.read(source) : "").replace(
        /\{\{\s*(title|date|time)\s*(?::([^}]+))?\}\}/gi,
        (_all, what: string, format?: string) =>
          what.toLowerCase() === "title"
            ? title
            : now().format(format?.trim() || (what.toLowerCase() === "time" ? "HH:mm" : "YYYY-MM-DD"))
      );
      file = await this.app.vault.create(path, content);
    }
    if (!(file instanceof TFile)) return null;
    const leaf = this.app.workspace.getLeaf(false);
    await leaf.openFile(file);
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (!view) return null;
    const lastLine = view.editor.lastLine();
    view.editor.setCursor({ line: lastLine, ch: view.editor.getLine(lastLine).length });
    return view.editor;
  }
}
