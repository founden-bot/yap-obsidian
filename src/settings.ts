import { App, Notice, Platform, PluginSettingTab, requireApiVersion, Setting } from "obsidian";
import type { SettingDefinitionItem } from "obsidian";
import { getPlansUrl, hasActivePro, isFreeTrial, sendSignInCode, verifySignInCode } from "./account";
import { addWord, normalizeTexts, normalizeWords } from "./text-processing";
import {
  COMMON_LANGUAGES,
  FREE_LIMITS,
  HOLD_KEYS,
  PRO_LIMITS,
  YAP_LINKS,
} from "./types";
import type YapDictationPlugin from "./main";

/** One line of the settings page. `build` adds its controls; a `block` draws something of its own instead (a list, a form). */
interface Row {
  name: string;
  desc?: string;
  aliases?: string[];
  build?: (setting: Setting) => void;
  block?: (el: HTMLElement) => void;
}

interface Section {
  heading?: string;
  rows: Row[];
}

type ToggleKey =
  | "keepRecording"
  | "removeFillers"
  | "spokenPunctuation"
  | "autoPunctuate"
  | "useVaultWords"
  | "includeTimestamps"
  | "autoWikilinkVaultTitles"
  | "autoTranscribe";

export class YapSettingTab extends PluginSettingTab {
  private pendingEmail = "";

  constructor(app: App, private readonly plugin: YapDictationPlugin) {
    super(app, plugin);
  }

  /** Obsidian 1.13 and later draws the page from this list, and finds each line in its settings search. */
  getSettingDefinitions(): SettingDefinitionItem[] {
    return this.sections().map((section) => ({
      type: "group" as const,
      heading: section.heading,
      items: section.rows.map((row) => ({
        name: row.name,
        desc: row.desc,
        aliases: row.aliases,
        render: (setting: Setting) => this.fill(setting, row),
      })),
    }));
  }

  /** Obsidian before 1.13 draws the page itself, from the same list. */
  display(): void {
    this.containerEl.empty();
    for (const section of this.sections()) {
      if (section.heading) new Setting(this.containerEl).setName(section.heading).setHeading();
      for (const row of section.rows) {
        const setting = new Setting(this.containerEl);
        if (!row.block) {
          setting.setName(row.name);
          if (row.desc) setting.setDesc(row.desc);
        }
        this.fill(setting, row);
      }
    }
  }

  private fill(setting: Setting, row: Row): void {
    row.build?.(setting);
    if (!row.block) return;
    setting.settingEl.empty();
    setting.settingEl.addClass("yap-settings-block");
    row.block(setting.settingEl);
  }

  /** Draws the page again after something on it changed. */
  private refresh(): void {
    if (requireApiVersion("1.13.0")) this.update();
    else this.display();
  }

  private readonly openUpgrade = (): void => {
    void (async () => {
      const url = await getPlansUrl(this.plugin.settings.account, YAP_LINKS.proPage, this.plugin.httpPost, "obsidian");
      window.open(url, "_blank", "noopener,noreferrer");
    })();
  };

  /** A switch for one setting. With `pro` it is off and locked until Yap Pro is active. */
  private toggle(setting: Setting, key: ToggleKey, pro = true): void {
    setting.addToggle((toggle) => {
      toggle
        .setValue(pro && this.plugin.settings[key])
        .setDisabled(!pro)
        .onChange(async (value) => {
          this.plugin.settings[key] = value;
          await this.plugin.saveSettings();
        });
    });
  }

  private unlockButton(setting: Setting, text: string): void {
    setting.addButton((btn) => {
      btn.setButtonText(text).onClick(this.openUpgrade);
    });
  }

  private sections(): Section[] {
    const pro = hasActivePro(this.plugin.settings.account);
    const freeTrial = isFreeTrial(this.plugin.settings.account);
    const wordLimit = pro ? PRO_LIMITS.words : FREE_LIMITS.words;
    const textLimit = pro ? PRO_LIMITS.savedTexts : FREE_LIMITS.savedTexts;
    const vaultLimit = pro ? PRO_LIMITS.vaultWords : FREE_LIMITS.vaultWords;
    // Obsidian also asks for this list while it starts, before the vault is read.
    const totalVaultTitles = this.app.workspace.layoutReady ? this.plugin.countVaultVocabulary() : 0;

    return [
      {
        rows: [
          {
            name: "Language",
            desc: "The language you speak. With English, the standard model is one made for English alone.",
            build: (setting) => {
              setting.addDropdown((dropdown) => {
                for (const item of COMMON_LANGUAGES) dropdown.addOption(item.code, item.label);
                dropdown.setValue(this.plugin.settings.language).onChange(async (value) => {
                  this.plugin.settings.language = value;
                  await this.plugin.saveSettings();
                });
              });
            },
          },
          {
            name: "Speech model",
            desc: "Downloaded once, then used offline. Your voice never leaves this device.",
            aliases: ["Whisper"],
            build: (setting) => this.modelRow(setting),
          },
          Platform.isMobile
            ? {
                name: "One tap to dictate",
                desc: "Add Start or stop voice dictation in Obsidian's own Settings > Interface: under Editor toolbar it stands above the keyboard, under Navigation at the bottom of the screen.",
                aliases: ["Microphone", "Toolbar"],
              }
            : {
                name: "Hold a key to talk",
                desc: "Hold it while you speak and let go to write. A command and the microphone icon start and stop too.",
                aliases: ["Push to talk"],
                build: (setting) => {
                  setting.addDropdown((dropdown) => {
                    for (const key of HOLD_KEYS) dropdown.addOption(key.code, key.label);
                    dropdown.setValue(this.plugin.settings.holdKey).onChange(async (value) => {
                      this.plugin.settings.holdKey = value;
                      await this.plugin.saveSettings();
                    });
                  });
                },
              },
          {
            name: "Keep the recording",
            desc: "Save what you said as an audio file with your attachments and embed it above the text.",
            build: (setting) => this.toggle(setting, "keepRecording"),
          },
          {
            name: "Remove filler words",
            desc: "Remove hesitation sounds like um, uh, and erm from English dictation.",
            build: (setting) => this.toggle(setting, "removeFillers"),
          },
          {
            name: "Spoken punctuation commands",
            desc: "Convert phrases like new paragraph, period, comma, and question mark in English.",
            build: (setting) => this.toggle(setting, "spokenPunctuation"),
          },
          {
            name: "Automatic end punctuation",
            desc: "Add a closing period when a dictated sentence finishes without punctuation.",
            build: (setting) => this.toggle(setting, "autoPunctuate"),
          },
        ],
      },
      {
        heading: "Vault vocabulary",
        rows: [
          {
            name: "Spell vault note titles accurately",
            desc: pro
              ? `Using ${Math.min(totalVaultTitles, PRO_LIMITS.vaultWords)} of ${PRO_LIMITS.vaultWords} note titles and aliases from this vault so names and project terms are spelled your way.`
              : totalVaultTitles > FREE_LIMITS.vaultWords
                ? `Using ${FREE_LIMITS.vaultWords} of ${totalVaultTitles} note titles in this vault free. Upgrade to Yap Pro to spell up to ${PRO_LIMITS.vaultWords} titles.`
                : `Uses up to ${FREE_LIMITS.vaultWords} note titles free (up to ${PRO_LIMITS.vaultWords} with Yap Pro).`,
            build: (setting) => {
              this.toggle(setting, "useVaultWords");
              if (!pro && totalVaultTitles > FREE_LIMITS.vaultWords) this.unlockButton(setting, "Unlock all");
            },
          },
          {
            name: "Auto-link spoken vault note titles",
            desc: pro
              ? "Wrap exact spoken matches of your vault note titles in [[wikilinks]]."
              : `Wrap exact spoken matches of vault note titles in [[wikilinks]] (requires Yap Pro; currently using ${vaultLimit} titles for spelling).`,
            build: (setting) => {
              this.toggle(setting, "autoWikilinkVaultTitles", pro);
              if (!pro) this.unlockButton(setting, "Unlock with Pro");
            },
          },
        ],
      },
      {
        heading: "Audio transcription",
        rows: [
          {
            name: "Transcript destination",
            desc: "Choose whether transcribing an audio file creates a new note beside the recording or inserts into the open note.",
            build: (setting) => {
              setting.addDropdown((dropdown) => {
                dropdown
                  .addOption("new-note", "Create a new Markdown note")
                  .addOption("cursor", "Insert at cursor in active note")
                  .setValue(this.plugin.settings.transcriptDestination)
                  .onChange(async (value) => {
                    this.plugin.settings.transcriptDestination = value === "cursor" ? "cursor" : "new-note";
                    await this.plugin.saveSettings();
                  });
              });
            },
          },
          {
            name: "Include timestamps",
            desc: "Prefix each transcribed audio segment with [MM:SS].",
            build: (setting) => this.toggle(setting, "includeTimestamps"),
          },
          {
            name: "Transcribe new recordings automatically",
            desc: `A recording that lands in this vault, from your phone or a recorder, gets its transcript note without a click${pro ? "." : " (Yap Pro)."}`,
            build: (setting) => {
              this.toggle(setting, "autoTranscribe", pro);
              if (!pro) this.unlockButton(setting, "Unlock with Pro");
            },
          },
        ],
      },
      {
        heading: "Custom words",
        rows: [{ name: "Your own words and how they are heard", block: (el) => this.wordsBlock(el, pro, wordLimit) }],
      },
      {
        heading: "Voice templates",
        rows: [{ name: "Text inserted by a spoken phrase", block: (el) => this.textsBlock(el, pro, textLimit) }],
      },
      {
        heading: "Pro account (optional)",
        rows: [{ name: "Yap Pro account", block: (el) => this.accountBlock(el, pro, freeTrial) }],
      },
    ];
  }

  private modelRow(setting: Setting): void {
    setting.addDropdown((dropdown) => {
      dropdown
        .addOption("base", "Standard (77 MB)")
        .addOption("tiny", "Small, for phones and older computers (41 MB)")
        .setValue(this.plugin.settings.modelTier)
        .onChange(async (value) => {
          this.plugin.settings.modelTier = value === "best" || value === "tiny" ? value : "base";
          await this.plugin.saveSettings();
        });
      void this.plugin.canRunBest().then((can) => {
        if (!can) return;
        dropdown.addOption("best", "Most accurate, on the graphics chip (564 MB)");
        dropdown.selectEl.prepend(dropdown.selectEl.options[dropdown.selectEl.options.length - 1]);
        dropdown.setValue(this.plugin.settings.modelTier);
      });
    });
    setting.addButton((btn) => {
      const download = async () => {
        btn.setDisabled(true).setButtonText("Downloading...");
        try {
          await this.plugin.prepareModel((text) => {
            btn.setButtonText(text);
          });
          new Notice("The speech model is ready.");
        } catch (err) {
          new Notice(err instanceof Error ? err.message : "Could not download the speech model.");
        } finally {
          btn.setDisabled(false).setButtonText("Download now");
        }
      };
      btn.setButtonText("Download now").onClick(() => void download());
    });
  }

  private wordsBlock(el: HTMLElement, pro: boolean, wordLimit: number): void {
    el.createEl("p", {
      cls: "yap-settings-note",
      text: pro
        ? `Saved locally in this vault (${this.plugin.settings.customWords.length} of ${wordLimit}). Add names, acronyms, or terms and optional misheard spellings.`
        : `First ${FREE_LIMITS.words} custom words are active free (${PRO_LIMITS.words} with Yap Pro). All words stay stored locally on your device.`,
    });

    const addWordRow = el.createDiv({ cls: "yap-add-row" });
    const wordInput = addWordRow.createEl("input", {
      type: "text",
      placeholder: "Correct spelling (e.g. Krstić or PostgreSQL)",
    });
    const heardInput = addWordRow.createEl("input", {
      type: "text",
      placeholder: "Often heard as (optional, e.g. Kirstitsch)",
    });
    const addWordBtn = addWordRow.createEl("button", { text: "Add word" });
    addWordBtn.addEventListener("click", () => {
      void (async () => {
        const next = addWord(this.plugin.settings.customWords, wordInput.value, heardInput.value);
        if (!next) {
          new Notice("Enter a valid word to save.");
          return;
        }
        this.plugin.settings.customWords = next;
        await this.plugin.saveSettings();
        this.refresh();
      })();
    });

    if (this.plugin.settings.customWords.length > 0) {
      const listEl = el.createDiv({ cls: "yap-word-list" });
      this.plugin.settings.customWords.forEach((entry, idx) => {
        const paused = idx >= wordLimit;
        const row = listEl.createDiv({ cls: paused ? "yap-word-row is-paused" : "yap-word-row" });
        const main = row.createDiv({ cls: "yap-word-main" });
        main.createSpan({ cls: "yap-word-label", text: entry.word });
        if (entry.heard.length > 0 || paused) {
          const subText = [
            entry.heard.length ? `Heard as: ${entry.heard.join(", ")}` : "",
            paused ? "Inactive on free tier" : "",
          ]
            .filter(Boolean)
            .join(" | ");
          main.createSpan({ cls: "yap-word-sub", text: subText });
        }
        const removeBtn = row.createEl("button", { text: "Remove" });
        removeBtn.addEventListener("click", () => {
          void (async () => {
            this.plugin.settings.customWords = normalizeWords(
              this.plugin.settings.customWords.filter((_, i) => i !== idx)
            );
            await this.plugin.saveSettings();
            this.refresh();
          })();
        });
      });
    }
  }

  private textsBlock(el: HTMLElement, pro: boolean, textLimit: number): void {
    el.createEl("p", {
      cls: "yap-settings-note",
      text: pro
        ? `Say a trigger phrase to insert a reusable Markdown block (${this.plugin.settings.savedTexts.length} of ${textLimit}).`
        : `Say a trigger phrase to insert a Markdown block (first ${FREE_LIMITS.savedTexts} active free, ${PRO_LIMITS.savedTexts} with Yap Pro).`,
    });

    const addTextRow = el.createDiv({ cls: "yap-add-row" });
    const nameInput = addTextRow.createEl("input", {
      type: "text",
      placeholder: "Trigger phrase (e.g. meeting template)",
    });
    const bodyInput = addTextRow.createEl("textarea", {
      placeholder: "Text to insert when you say the trigger phrase",
    });
    bodyInput.rows = 2;
    const addTextBtn = addTextRow.createEl("button", { text: "Add template" });
    addTextBtn.addEventListener("click", () => {
      void (async () => {
        const next = normalizeTexts([
          ...this.plugin.settings.savedTexts,
          { name: nameInput.value, text: bodyInput.value },
        ]);
        if (next.length === this.plugin.settings.savedTexts.length) {
          new Notice("Enter a unique trigger phrase and template text.");
          return;
        }
        this.plugin.settings.savedTexts = next;
        await this.plugin.saveSettings();
        this.refresh();
      })();
    });

    if (this.plugin.settings.savedTexts.length > 0) {
      const listEl = el.createDiv({ cls: "yap-word-list" });
      this.plugin.settings.savedTexts.forEach((entry, idx) => {
        const paused = idx >= textLimit;
        const row = listEl.createDiv({ cls: paused ? "yap-word-row is-paused" : "yap-word-row" });
        const main = row.createDiv({ cls: "yap-word-main" });
        main.createSpan({ cls: "yap-word-label", text: entry.name });
        const preview = entry.text.length > 80 ? `${entry.text.slice(0, 77)}...` : entry.text;
        main.createSpan({
          cls: "yap-word-sub",
          text: paused ? `${preview} (Inactive on free tier)` : preview,
        });
        const removeBtn = row.createEl("button", { text: "Remove" });
        removeBtn.addEventListener("click", () => {
          void (async () => {
            this.plugin.settings.savedTexts = this.plugin.settings.savedTexts.filter((_, i) => i !== idx);
            await this.plugin.saveSettings();
            this.refresh();
          })();
        });
      });
    }
  }

  private accountBlock(el: HTMLElement, pro: boolean, freeTrial: boolean): void {
    const box = el.createDiv({ cls: "yap-pro-box" });
    const account = this.plugin.settings.account;

    if (account) {
      const trialEndText =
        freeTrial && typeof account.lease?.until === "number"
          ? ` until ${new Date(account.lease.until).toLocaleDateString()}`
          : "";
      box.createEl("p", {
        text: freeTrial
          ? `Signed in as ${account.email}. Free trial active${trialEndText}: full-vault note-title spelling, [[wikilinks]], recordings up to ${PRO_LIMITS.audioMinutes / 60} hours and automatic transcripts are unlocked. Upgrade anytime to keep Pro.`
          : pro
            ? `Signed in as ${account.email}. Yap Pro is active: up to ${PRO_LIMITS.words} custom words, full-vault note-title spelling, [[wikilink]] auto-linking, recordings up to ${PRO_LIMITS.audioMinutes / 60} hours and automatic transcripts.`
            : `Signed in as ${account.email}. Your account does not currently have an active Yap Pro plan. Live dictation remains free.`,
      });
      const actions = box.createDiv({ cls: "yap-pro-actions" });
      if (!pro || freeTrial) {
        const upgradeBtn = actions.createEl("button", { text: "Upgrade to Yap Pro", cls: "mod-cta" });
        upgradeBtn.addEventListener("click", this.openUpgrade);
      }
      const refreshBtn = actions.createEl("button", { text: "Refresh plan status" });
      refreshBtn.addEventListener("click", () => {
        void (async () => {
          refreshBtn.disabled = true;
          await this.plugin.refreshProAccount();
          this.refresh();
        })();
      });
      const signOutBtn = actions.createEl("button", { text: "Sign out" });
      signOutBtn.addEventListener("click", () => {
        void (async () => {
          this.plugin.settings.account = null;
          await this.plugin.saveSettings();
          this.refresh();
        })();
      });
    } else {
      box.createEl("p", {
        text: `Dictation is free with no account, and so are recordings up to ${FREE_LIMITS.audioMinutes} minutes. Yap Pro adds recordings up to ${PRO_LIMITS.audioMinutes / 60} hours, every recording in a note at once, automatic transcripts of new recordings, the spelling of ${PRO_LIMITS.vaultWords.toLocaleString()} note titles with [[wikilinks]], ${PRO_LIMITS.words.toLocaleString()} words of your own, and the Yap apps for dictating outside Obsidian.`,
      });
      const emailRow = box.createDiv({ cls: "yap-add-row" });
      const emailInput = emailRow.createEl("input", {
        type: "email",
        placeholder: "you@example.com",
        value: this.pendingEmail,
      });
      const sendBtn = emailRow.createEl("button", { text: "Send 6-digit code" });
      sendBtn.addEventListener("click", () => {
        void (async () => {
          const addr = emailInput.value.trim();
          if (!addr || !addr.includes("@")) {
            new Notice("Enter a valid email address.");
            return;
          }
          sendBtn.disabled = true;
          try {
            await sendSignInCode(addr, this.plugin.httpPost);
            this.pendingEmail = addr;
            new Notice(`Sent a 6-digit sign-in code to ${addr}.`);
            this.refresh();
          } catch (err) {
            new Notice(err instanceof Error ? err.message : "Could not send code.");
            sendBtn.disabled = false;
          }
        })();
      });

      if (this.pendingEmail) {
        const codeRow = box.createDiv({ cls: "yap-add-row" });
        const codeInput = codeRow.createEl("input", {
          type: "text",
          placeholder: "Enter 6-digit code",
        });
        const verifyBtn = codeRow.createEl("button", { text: "Verify code", cls: "mod-cta" });
        verifyBtn.addEventListener("click", () => {
          void (async () => {
            const code = codeInput.value.replace(/\D/g, "");
            if (code.length !== 6) {
              new Notice("Enter the 6-digit code from your email.");
              return;
            }
            verifyBtn.disabled = true;
            try {
              const { account: signedIn } = await verifySignInCode(
                this.pendingEmail,
                code,
                this.plugin.httpPost
              );
              this.plugin.settings.account = signedIn;
              this.pendingEmail = "";
              await this.plugin.saveSettings();
              new Notice(`Signed in as ${signedIn.email}.`);
              this.refresh();
            } catch (err) {
              new Notice(err instanceof Error ? err.message : "Could not verify code.");
              verifyBtn.disabled = false;
            }
          })();
        });
      }

      const links = box.createDiv({ cls: "yap-pro-actions" });
      const learnBtn = links.createEl("button", { text: "View Yap Pro plans", cls: "mod-cta" });
      learnBtn.addEventListener("click", () => {
        window.open(YAP_LINKS.proPage, "_blank", "noopener,noreferrer");
      });
      const desktopBtn = links.createEl("button", { text: "Get Yap desktop app" });
      desktopBtn.addEventListener("click", () => {
        window.open(YAP_LINKS.downloadPage, "_blank", "noopener,noreferrer");
      });
    }
  }
}
