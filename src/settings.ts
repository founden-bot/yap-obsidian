import { App, Notice, PluginSettingTab, Setting } from "obsidian";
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

export class YapSettingTab extends PluginSettingTab {
  private pendingEmail = "";

  constructor(app: App, private readonly plugin: YapDictationPlugin) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    const pro = hasActivePro(this.plugin.settings.account);
    const freeTrial = isFreeTrial(this.plugin.settings.account);
    const wordLimit = pro ? PRO_LIMITS.words : FREE_LIMITS.words;
    const textLimit = pro ? PRO_LIMITS.savedTexts : FREE_LIMITS.savedTexts;
    const vaultLimit = pro ? PRO_LIMITS.vaultWords : FREE_LIMITS.vaultWords;
    const totalVaultTitles = this.plugin.countVaultVocabulary();
    const openUpgrade = () => {
      void (async () => {
        const url = await getPlansUrl(
          this.plugin.settings.account,
          YAP_LINKS.proPage,
          this.plugin.httpPost,
          "obsidian"
        );
        window.open(url, "_blank", "noopener,noreferrer");
      })();
    };

    new Setting(containerEl)
      .setName("Language")
      .setDesc("The language you speak. With English, the standard model is one made for English alone.")
      .addDropdown((dropdown) => {
        for (const item of COMMON_LANGUAGES) {
          dropdown.addOption(item.code, item.label);
        }
        dropdown.setValue(this.plugin.settings.language).onChange(async (value) => {
          this.plugin.settings.language = value;
          await this.plugin.saveSettings();
        });
      });

    const modelSetting = new Setting(containerEl)
      .setName("Speech model")
      .setDesc("Downloaded once, then used offline. Your voice never leaves this device.")
      .addDropdown((dropdown) => {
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
    modelSetting.addButton((btn) => {
      btn.setButtonText("Download now").onClick(async () => {
        btn.setDisabled(true).setButtonText("Downloading...");
        try {
          await this.plugin.prepareModel((text) => btn.setButtonText(text));
          new Notice("The speech model is ready.");
        } catch (err) {
          new Notice(err instanceof Error ? err.message : "Could not download the speech model.");
        } finally {
          btn.setDisabled(false).setButtonText("Download now");
        }
      });
    });

    new Setting(containerEl)
      .setName("Hold a key to talk")
      .setDesc("Hold it while you speak and let go to write. A command and the microphone icon start and stop too.")
      .addDropdown((dropdown) => {
        for (const key of HOLD_KEYS) dropdown.addOption(key.code, key.label);
        dropdown.setValue(this.plugin.settings.holdKey).onChange(async (value) => {
          this.plugin.settings.holdKey = value;
          await this.plugin.saveSettings();
        });
      });

    new Setting(containerEl)
      .setName("Keep the recording")
      .setDesc("Save what you said as an audio file with your attachments and embed it above the text.")
      .addToggle((toggle) => {
        toggle.setValue(this.plugin.settings.keepRecording).onChange(async (value) => {
          this.plugin.settings.keepRecording = value;
          await this.plugin.saveSettings();
        });
      });

    new Setting(containerEl)
      .setName("Remove filler words")
      .setDesc("Remove hesitation sounds like um, uh, and erm from English dictation.")
      .addToggle((toggle) => {
        toggle.setValue(this.plugin.settings.removeFillers).onChange(async (value) => {
          this.plugin.settings.removeFillers = value;
          await this.plugin.saveSettings();
        });
      });

    new Setting(containerEl)
      .setName("Spoken punctuation commands")
      .setDesc("Convert phrases like new paragraph, period, comma, and question mark in English.")
      .addToggle((toggle) => {
        toggle.setValue(this.plugin.settings.spokenPunctuation).onChange(async (value) => {
          this.plugin.settings.spokenPunctuation = value;
          await this.plugin.saveSettings();
        });
      });

    new Setting(containerEl)
      .setName("Automatic end punctuation")
      .setDesc("Add a closing period when a dictated sentence finishes without punctuation.")
      .addToggle((toggle) => {
        toggle.setValue(this.plugin.settings.autoPunctuate).onChange(async (value) => {
          this.plugin.settings.autoPunctuate = value;
          await this.plugin.saveSettings();
        });
      });

    // Vault vocabulary section
    new Setting(containerEl).setName("Vault vocabulary").setHeading();

    const vaultSetting = new Setting(containerEl)
      .setName("Spell vault note titles accurately")
      .setDesc(
        pro
          ? `Using ${Math.min(totalVaultTitles, PRO_LIMITS.vaultWords)} of ${PRO_LIMITS.vaultWords} note titles and aliases from this vault so names and project terms are spelled your way.`
          : totalVaultTitles > FREE_LIMITS.vaultWords
            ? `Using ${FREE_LIMITS.vaultWords} of ${totalVaultTitles} note titles in this vault free. Upgrade to Yap Pro to spell up to ${PRO_LIMITS.vaultWords} titles.`
            : `Uses up to ${FREE_LIMITS.vaultWords} note titles free (up to ${PRO_LIMITS.vaultWords} with Yap Pro).`
      )
      .addToggle((toggle) => {
        toggle.setValue(this.plugin.settings.useVaultWords).onChange(async (value) => {
          this.plugin.settings.useVaultWords = value;
          await this.plugin.saveSettings();
        });
      });
    if (!pro && totalVaultTitles > FREE_LIMITS.vaultWords) {
      vaultSetting.addButton((btn) => {
        btn.setButtonText("Unlock all").onClick(openUpgrade);
      });
    }

    const wikilinkSetting = new Setting(containerEl)
      .setName("Auto-link spoken vault note titles")
      .setDesc(
        pro
          ? "Wrap exact spoken matches of your vault note titles in [[wikilinks]]."
          : `Wrap exact spoken matches of vault note titles in [[wikilinks]] (requires Yap Pro; currently using ${vaultLimit} titles for spelling).`
      )
      .addToggle((toggle) => {
        toggle
          .setValue(pro && this.plugin.settings.autoWikilinkVaultTitles)
          .setDisabled(!pro)
          .onChange(async (value) => {
            this.plugin.settings.autoWikilinkVaultTitles = value;
            await this.plugin.saveSettings();
          });
      });
    if (!pro) {
      wikilinkSetting.addButton((btn) => {
        btn.setButtonText("Unlock with Pro").onClick(openUpgrade);
      });
    }

    // Audio file transcription section
    new Setting(containerEl).setName("Audio transcription").setHeading();

    new Setting(containerEl)
      .setName("Transcript destination")
      .setDesc("Choose whether transcribing an audio file creates a new note beside the recording or inserts into the open note.")
      .addDropdown((dropdown) => {
        dropdown
          .addOption("new-note", "Create a new Markdown note")
          .addOption("cursor", "Insert at cursor in active note")
          .setValue(this.plugin.settings.transcriptDestination)
          .onChange(async (value) => {
            this.plugin.settings.transcriptDestination = value === "cursor" ? "cursor" : "new-note";
            await this.plugin.saveSettings();
          });
      });

    new Setting(containerEl)
      .setName("Include timestamps")
      .setDesc("Prefix each transcribed audio segment with [MM:SS].")
      .addToggle((toggle) => {
        toggle.setValue(this.plugin.settings.includeTimestamps).onChange(async (value) => {
          this.plugin.settings.includeTimestamps = value;
          await this.plugin.saveSettings();
        });
      });

    const arriveSetting = new Setting(containerEl)
      .setName("Transcribe new recordings automatically")
      .setDesc(
        pro
          ? "A recording that lands in this vault, from your phone or a recorder, gets its transcript note without a click."
          : "A recording that lands in this vault, from your phone or a recorder, gets its transcript note without a click (Yap Pro)."
      )
      .addToggle((toggle) => {
        toggle
          .setValue(pro && this.plugin.settings.autoTranscribe)
          .setDisabled(!pro)
          .onChange(async (value) => {
            this.plugin.settings.autoTranscribe = value;
            await this.plugin.saveSettings();
          });
      });
    if (!pro) {
      arriveSetting.addButton((btn) => {
        btn.setButtonText("Unlock with Pro").onClick(openUpgrade);
      });
    }

    // Custom words section
    new Setting(containerEl).setName("Custom words").setHeading();
    const wordDesc = containerEl.createEl("p", {
      cls: "yap-settings-note",
      text: pro
        ? `Saved locally in this vault (${this.plugin.settings.customWords.length} of ${wordLimit}). Add names, acronyms, or terms and optional misheard spellings.`
        : `First ${FREE_LIMITS.words} custom words are active free (${PRO_LIMITS.words} with Yap Pro). All words stay stored locally on your device.`,
    });
    wordDesc.setAttr("data-yap-role", "words-note");

    const addWordRow = containerEl.createDiv({ cls: "yap-add-row" });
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
        this.display();
      })();
    });

    if (this.plugin.settings.customWords.length > 0) {
      const listEl = containerEl.createDiv({ cls: "yap-word-list" });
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
            this.display();
          })();
        });
      });
    }

    // Saved voice templates section
    new Setting(containerEl).setName("Voice templates").setHeading();
    containerEl.createEl("p", {
      cls: "yap-settings-note",
      text: pro
        ? `Say a trigger phrase to insert a reusable Markdown block (${this.plugin.settings.savedTexts.length} of ${textLimit}).`
        : `Say a trigger phrase to insert a Markdown block (first ${FREE_LIMITS.savedTexts} active free, ${PRO_LIMITS.savedTexts} with Yap Pro).`,
    });

    const addTextRow = containerEl.createDiv({ cls: "yap-add-row" });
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
        this.display();
      })();
    });

    if (this.plugin.settings.savedTexts.length > 0) {
      const listEl = containerEl.createDiv({ cls: "yap-word-list" });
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
            this.display();
          })();
        });
      });
    }

    // Optional Pro account section
    new Setting(containerEl).setName("Pro account (optional)").setHeading();
    const box = containerEl.createDiv({ cls: "yap-pro-box" });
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
        upgradeBtn.addEventListener("click", openUpgrade);
      }
      const refreshBtn = actions.createEl("button", { text: "Refresh plan status" });
      refreshBtn.addEventListener("click", () => {
        void (async () => {
          refreshBtn.disabled = true;
          await this.plugin.refreshProAccount();
          this.display();
        })();
      });
      const signOutBtn = actions.createEl("button", { text: "Sign out" });
      signOutBtn.addEventListener("click", () => {
        void (async () => {
          this.plugin.settings.account = null;
          await this.plugin.saveSettings();
          this.display();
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
            this.display();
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
              this.display();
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
