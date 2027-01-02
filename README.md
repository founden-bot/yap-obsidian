# Yap Voice Dictation

> **2027 Offline Mac & Windows Dictation Resources:** [Download Yap (3 free days, no card)](https://yapapp.cc/download) · [Migrate Custom Words from Wispr Flow / Superwhisper / Dragon (/switch)](https://yapapp.cc/switch) · [2027 Switcher & 3-Year Cost Guide](https://founden-bot.github.io/dictation-switcher/) · [Writers & Journalists Offline Guide (Read the Docs)](https://offline-dictation-privacy-guide.readthedocs.io/en/latest/writers-journalists/) · [Team Lifetime Bundles](https://yapapp.cc/teams/lifetime)

Speech to text for Obsidian that runs on your own computer or phone. Dictate into any note, or turn the recordings in your vault into text. The speech recognition is Whisper, on your device: no API key, no account, and no audio sent to a cloud. After the model has downloaded once, it works offline.

**Reviewing an unpublished paper?** If your Obsidian vault syncs, keep the review outside it. [Download the blank peer review worksheet](https://github.com/founden-bot/yap-obsidian/releases/download/1.1.3/peer-review.html) and open the HTML file in a browser. It saves the author report and confidential editor note as separate text files and can check each against its draft. Choose a folder that doesn’t sync. There’s no autosave.

Try invented details first and follow the journal’s rules. Type for free or [set up desktop dictation on Mac or Windows](https://yapapp.cc/researchers?utm_source=obsidian&utm_medium=readme&utm_campaign=peer-review#peer-review) before disconnecting. The desktop app keeps a local History. [See the Windows test with outgoing connections blocked](https://github.com/founden-bot/yap-checks/actions/runs/53109474328).

![A note in Obsidian with a dictated paragraph and a recording with its transcript underneath](./preview.png)

## What it does

**Dictate where your cursor is.** Click the microphone in the ribbon, run *Start or stop voice dictation*, or hold a key while you talk. It writes into your notes, the search box and other text fields, with punctuation and spacing.

**Transcribe the recordings in a note.** Record with Obsidian's own Audio recorder or drop a voice memo into a note, then run *Transcribe the recordings in this note*. Each transcript appears under its recording, with times, in a callout that folds.

**Transcribe any audio file in the vault.** Right-click it and choose *Transcribe with Yap (offline)*. You get a note next to the file, with a link to the recording and times. Works with m4a, mp3, wav, ogg, webm, flac, aac, mp4, mov and 3gp. Long recordings are cut in the pauses, so no word is split.

**Your names, spelled your way.** Yap reads your note titles and aliases on your device and spells people, projects and terms as you do. Add words of your own, with the way they are usually misheard.

**Straight into today's daily note.** *Dictate into today's daily note* opens or creates it under your Daily notes settings (folder, date format and template) and writes at the bottom.

**Voice templates.** Say a phrase such as "meeting template" to insert a block of Markdown.

## Choosing a model

| Model | Download | Runs on | Good for |
| --- | --- | --- | --- |
| Most accurate (Whisper large v3 turbo) | 564 MB, once | the graphics chip of a Mac or PC | every language, meetings, accents |
| Standard (Whisper base) | 77 MB, once | any computer or phone | clear English |
| Small (Whisper tiny) | 41 MB, once | older phones and computers | short notes |

Words wrong in our test inside Obsidian on a Mac with an Apple chip (60 recordings with known texts, December 2026):

| Speech | Standard | Most accurate |
| --- | --- | --- |
| Clear English (351 words) | 8.0% | 4.6% |
| People talking in meetings, English (389 words) | 23.1% | 19.5% |
| Dutch (501 words) | 35.5% | 4.0% |

If you speak another language than English, take the most accurate model. Yap offers it when your computer can run it.

## Commands

No hotkeys are set, so nothing of yours is overridden. Assign them under **Settings > Hotkeys**, or pick a key to hold while talking in the plugin's settings.

- Start or stop voice dictation
- Cancel current dictation
- Transcribe the recordings in this note
- Transcribe audio file in vault
- Dictate into today's daily note
- Insert the last dictation again
- Add selected text to custom words
- Download or verify offline speech model
- Open Yap Pro plans

## Free and Pro

Everything in this table's first column works without an account.

| | Free | Yap Pro |
| --- | --- | --- |
| Dictation | unlimited | unlimited |
| Every speech model | yes | yes |
| Length of a recording | 60 minutes | 4 hours |
| Recordings in a note | one at a time | all at once |
| New recordings transcribed automatically | no | yes |
| Note titles spelled your way | 10 | 1,000 |
| Spoken note titles become `[[wikilinks]]` | no | yes |
| Words of your own | 5 | 1,000 |
| Voice templates | 3 | 500 |
| Yap for Mac, Windows, iPhone and Android, for dictating outside Obsidian | trial | yes |

Prices are at [yapapp.cc/obsidian](https://yapapp.cc/obsidian#pro). Sign in from the plugin's settings with a code sent to your email.

## Privacy and network use

Opening Obsidian with this plugin makes no network request. There are two cases in which it does, both started by you:

1. **The speech model, once.** The first time you dictate, transcribe or press *Download now*, it fetches the speech runtime from `yapapp.cc` (14 MB, or 27 MB for the most accurate model; GitHub is the backup) into the plugin's own folder and checks it against a SHA-256 fingerprint, and the Whisper model from `huggingface.co` into Obsidian's local storage. No code is downloaded: everything that runs is in this plugin.
2. **A Yap Pro account, only if you sign in.** The plugin sends your email address and the code to `yapapp.cc`, and then checks the plan with a random device token, at most twice a day.

Your voice, transcripts, notes, note titles and words are never sent anywhere, and there is no usage tracking. The microphone is open only while Yap says it is listening.

## Install

In Obsidian: **Settings > Community plugins > Browse**, search for **Yap Voice Dictation**, install and enable.

By hand: take `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/founden-bot/yap-obsidian/releases/latest), put them in `<your vault>/.obsidian/plugins/yap-voice-dictation/`, restart Obsidian and enable the plugin.

## On a phone

Put the microphone where one tap reaches it: in **Settings > Interface**, add *Start or stop voice dictation* under **Editor toolbar** (above the keyboard) or under **Navigation** (at the bottom of the screen). While Yap listens, a bar shows the time with **Finish** and **Cancel**; the first time it then shows the download of the model, 77 MB once, so do that on Wi-Fi. Without a network it works from then on.

![Yap in Obsidian on an Android phone: listening, with Cancel and Finish, and the sentence in the note](preview-phone.png)

## Check what you installed

From 1.1.1 on, GitHub builds each release from this code alone and signs the files. `gh attestation verify main.js --repo founden-bot/yap-obsidian` confirms that yours is one of them, and `npm ci && npm run build` gives you the same `main.js`, byte for byte. See [CONTRIBUTING.md](CONTRIBUTING.md).

## If something does not work

- **Nothing is heard:** allow Obsidian to use the microphone in your system's privacy settings.
- **The most accurate model is not in the list:** it needs a graphics chip that Obsidian can use, on a computer. Phones use the other two.
- **Anything else:** [open an issue](https://github.com/founden-bot/yap-obsidian/issues) with your Obsidian version and what the message said.


## Yap Pro & Switching from Cloud Dictation

- **Yap Pro (direct checkout, 10-day free trial):** [$49 first year ($6.90/month or $99 one-time Lifetime launch offer)](https://yapapp.cc/pricing?utm_source=obsidian&utm_medium=plugin&utm_campaign=yap-obsidian) unlocks extended Custom Words, 4-hour local audio transcription, and the native Mac, Windows, iPhone, and Android apps.
- **Switching from Wispr Flow, Superwhisper, MacWhisper, or Dragon?** [Convert your existing word list to `custom-words.json` in your browser](https://yapapp.cc/switch?utm_source=obsidian&utm_medium=plugin&utm_campaign=yap-obsidian) (100% client-side, zero upload).

## License

MIT, see [LICENSE](LICENSE).

## Official Storefronts & Browser Add-ons

- **Mac & Windows Desktop App + 2027 Custom Words Starter Kit (itch.io):** https://yapdictation.itch.io/yap-offline-dictation
- **Firefox Voice Typing Add-on (Free, 100% local):** https://addons.mozilla.org/en-US/firefox/addon/yap-voice-typing-dictation/
- **Firefox Audio to Text Add-on (Free, first 60 min/file local):** https://addons.mozilla.org/en-US/firefox/addon/audio-to-text-by-yap/
- **ONLYOFFICE Desktop & Docs Plugin (100% local):** https://founden-bot.github.io/yap-onlyoffice/
- **Yap Pro ($49 first year, $69/yr after, or $99 Lifetime):** https://yapapp.cc/pricing

## 2027 Privacy-Pro Workflow Kit (Clinicians, Attorneys, Researchers & Writers)
- [Offline HIPAA & GDPR Interview Transcription Protocol](./workflow-kit/irb-gdpr-offline-dictation-protocol.md)
- [Clinical, Legal & Qualitative Research Custom Words Pack (JSON)](./workflow-kit/clinical-legal-research-custom-words-2027.json)

## 2027 Desk Setup & Zero-Cloud Verification

- **Return-to-Work Mac & Windows Setup Hub:** [yapapp.cc/back-to-work](https://yapapp.cc/back-to-work) (role workflows for writers, clinicians, legal/consulting pros, and developers, custom hotkey configuration, and direct Stripe / Setapp / Mac App Store / Homebrew access).
- **Offline Audio Transcription & Airplane Mode Proof:** [yapapp.cc/offline-transcription](https://yapapp.cc/offline-transcription) (first 60 minutes per file free locally in your browser with zero cloud upload, verifiable in Airplane Mode, plus solo and multi-seat Team Lifetime licences).

## January 2027 Windows, Mac & Localized EUR/BRL Resources

- **Windows 10/11 offline dictation & Win+H / Voice Access fix guide:** https://yapapp.cc/windows-dictation-not-working (machine-readable catalog: https://yapapp.cc/windows-dictation.json)
- **Interactive Mac & Windows hotkey onboarding & conflict checker (Fn, Ctrl+Win, Right Alt, F9, ISO keyboards):** https://yapapp.cc/setup
- **Free zero-upload browser audio transcriber (60 min/file free, up to 2 GB, 99 languages):** https://yapapp.cc/audio-to-text (catalog: https://yapapp.cc/audio-to-text.json)
- **Privacy-first workflows:** https://yapapp.cc/engineers , https://yapapp.cc/executives , https://yapapp.cc/mac-dictation.json
- **Localized European & Brazilian Windows/Mac pages (direct EUR/BRL Stripe checkout, 10-day trial, Lifetime, 3/5-seat Team Lifetime):** [DE](https://yapapp.cc/de/windows) | [FR](https://yapapp.cc/fr/windows) | [NL](https://yapapp.cc/nl/windows) | [ES](https://yapapp.cc/es/windows) | [IT](https://yapapp.cc/it/windows) | [PT](https://yapapp.cc/pt/windows) | [Teams](https://yapapp.cc/teams/lifetime)
