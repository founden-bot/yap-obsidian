# Yap for Obsidian

Local on-device voice dictation and vault audio transcription for Obsidian. Speak directly into your notes or transcribe `.m4a`, `.mp3`, `.wav`, `.ogg`, `.webm`, and `.flac` recordings stored in your vault. Speech recognition runs on your own device with Whisper via WebAssembly: no OpenAI API key, no cloud audio upload, and full offline support after the one-time model download.

![Yap for Obsidian preview](./preview.png)

## Features

- **100% on-device speech recognition:** Audio never leaves your computer or phone. Works completely offline once the local Whisper speech model is downloaded.
- **Live voice dictation into any note:** Click the microphone icon in the ribbon, click the status bar indicator, or run **Yap: Start or stop voice dictation** from the Command Palette. Clean text is inserted at your cursor with automatic spacing and punctuation.
- **Daily note capture:** Run **Yap: Dictate into today's daily note** to open or create today's daily note (respecting your Daily Notes folder) and dictate straight to the bottom.
- **Offline vault audio transcription:** Right-click any audio file in the file explorer and choose **Transcribe with Yap (offline)**, or run **Yap: Transcribe audio file in vault** to create a timestamped Markdown transcript note (or insert at your cursor).
- **Vault vocabulary and custom words:** Automatically spells your vault's note titles and frontmatter aliases accurately when you speak them, plus your own custom words and misheard spellings. Highlight any word in a note and run **Yap: Add selected text to custom words**.
- **Voice templates:** Define trigger phrases (for example, `meeting template`) that expand into reusable Markdown blocks when spoken.
- **99 languages:** Choose English (faster English-only Whisper model), any specific language, or automatic language detection.
- **Desktop and mobile:** Zero Node.js or native binary dependencies. Runs on macOS, Windows, Linux, iOS, and Android.

## Commands

No default hotkeys are set so your existing shortcuts are never overridden. Assign any hotkey you like in **Settings > Hotkeys**:

- `Yap: Start or stop voice dictation`
- `Yap: Cancel current dictation`
- `Yap: Transcribe audio file in vault`
- `Yap: Dictate into today's daily note`
- `Yap: Add selected text to custom words`
- `Yap: Download or verify offline speech model`
- `Yap: Open Yap Pro plans`

## Free features and optional Yap Pro account

Dictation is free with no account required:

- **Free (no account):** Unlimited live voice dictation into your notes, vault audio transcription up to 10 minutes per file, up to 5 custom words, up to 10 automatic vault note titles, and up to 3 saved voice templates.
- **Yap Pro (optional paid plan):** Unlocks unlimited custom words (up to 1,000), full-vault note-title spelling (up to 1,000 titles), optional `[[wikilink]]` auto-linking of spoken note titles, unlimited saved voice templates (up to 500), unlimited-length local audio transcription, and [Yap desktop and mobile apps](https://yapapp.cc/obsidian) for dictating into every app outside Obsidian.

Plans and pricing are listed at [yapapp.cc/obsidian#pro](https://yapapp.cc/obsidian#pro). You can sign in optionally from plugin settings using a 6-digit email verification code.

## Network and privacy disclosure

By default, loading this plugin makes **zero network requests**. Network access occurs only in two explicit user-initiated cases:

1. **One-time local speech model download (when you first dictate, transcribe an audio file, or click "Download or verify model"):**
   - Downloads the SHA-256-verified ONNX WebAssembly binary (`ort-wasm-simd-threaded.wasm`, ~14 MB) from `https://yapapp.cc/dictation/vendor/ort/ort-wasm-simd-threaded.wasm` into `.obsidian/plugins/yap-voice-dictation/cache/`.
   - Downloads the pinned quantized Whisper ONNX model weights (`onnx-community/whisper-base.en` ~77 MB, `onnx-community/whisper-base`, or `onnx-community/whisper-tiny.en` ~41 MB) from `huggingface.co` into local browser cache.
   - No remote JavaScript is ever downloaded or executed. After the download finishes, dictation and audio transcription run 100% offline.
2. **Optional Yap Pro account sign-in (only if you sign in under Settings):**
   - Communicates only with `https://yapapp.cc/api/account/code`, `/api/account/verify`, `/api/desktop/license`, and `/api/desktop/link` using a random local device token to verify your Pro entitlement (checked at most twice a day, with a 7-day offline grace window).
   - No audio, transcripts, notes, vault titles, custom words, or telemetry are ever sent anywhere.

## Installation

### From Obsidian Community Plugins
1. Open **Settings > Community plugins > Browse**.
2. Search for **Yap** and click **Install**, then **Enable**.

### Manual installation
1. Download `yap-obsidian-1.0.2.zip` (or `main.js`, `manifest.json`, and `styles.css`) from the latest [GitHub Release](https://github.com/founden-bot/yap-obsidian/releases) or [yapapp.cc/obsidian](https://yapapp.cc/obsidian).
2. Extract the files into `<your-vault>/.obsidian/plugins/yap-voice-dictation/`.
3. Reload Obsidian and enable **Yap** under **Settings > Community plugins**.

## Voice-to-Prompt Workflows & Team Lifetime Licences

- **Obsidian & developer voice-to-prompt blueprints (16 silent templates, CC BY 4.0):** [yapapp.cc/workflows](https://yapapp.cc/workflows?utm_source=github&utm_medium=readme&utm_campaign=yap-obsidian&utm_content=workflows) and [founden-bot/offline-voice-coding-kit](https://github.com/founden-bot/offline-voice-coding-kit)
- **Team & Lab Lifetime Bundles (pay once, zero renewals):** Buy 3 ($267), 5 ($395), or 10 ($690) transferable Yap Pro seats once on Stripe (covering this Obsidian plugin, Mac, Windows, iPhone, and Android) at [yapapp.cc/teams/lifetime](https://yapapp.cc/teams/lifetime?utm_source=github&utm_medium=readme&utm_campaign=yap-obsidian&utm_content=teams), or share our [printable IT & privacy procurement kits](https://yapapp.cc/procurement?utm_source=github&utm_medium=readme&utm_campaign=yap-obsidian&utm_content=procurement).

## Try Offline Now or Own Yap Pro Lifetime (No Subscription Required)

Built for Obsidian writers & PKM who want speech recognition that never leaves their device:

- **Try local audio-to-text in your browser (zero install, zero upload):** [yapapp.cc/audio-to-text](https://yapapp.cc/audio-to-text?utm_source=github&utm_medium=readme&utm_campaign=yap-obsidian&utm_content=demo)
- **3-Year Offline vs Cloud Cost Calculator & Playbooks:** [Savings Calculator](https://yapapp.cc/calculator?utm_source=github&utm_medium=readme&utm_campaign=yap-obsidian&utm_content=calculator) · [Hands-Free & Privacy Playbooks](https://yapapp.cc/playbooks/rsi-accessibility-hands-free-dictation?utm_source=github&utm_medium=readme&utm_campaign=yap-obsidian&utm_content=playbook)
- **Zero-Login Stripe Checkout:** [Own Yap Pro Lifetime ($99 launch through Jan 7, regular $129 once)](https://yapapp.cc/pricing?utm_source=github&utm_medium=readme&utm_campaign=yap-obsidian&utm_content=lifetime#prepaid) or [Team Lifetime Packs (3/5/10 seats with VAT/EIN invoice)](https://yapapp.cc/teams/lifetime?utm_source=github&utm_medium=readme&utm_campaign=yap-obsidian&utm_content=teams#order)

## Real Product Walkthrough Demos (Recorded on Apple Silicon Mac)

- **[Watch Demo 1 (57s MP4): Offline Voice Coding, Live Local Browser Transcription & 3-Year Savings Calculator](https://youtu.be/LyuFIJhJ3Yo) ([MP4 download](https://github.com/founden-bot/offline-voice-coding-kit/releases/download/v1.2.0/yap-offline-voice-coding-mac-demo.mp4))**
- **[Watch Demo 2 (60s MP4): Private Offline Dictation for Writers, Clinicians, HIPAA/GDPR Teams & Zero-Login Stripe Checkout](https://youtu.be/-yBC3hoR2hU) ([MP4 download](https://github.com/founden-bot/offline-voice-coding-kit/releases/download/v1.2.0/yap-private-mac-dictation-teams-demo.mp4))**

## License

MIT. See [LICENSE](LICENSE).

- **Self-hosted Nextcloud & LibreOffice Writer:** [Yap for Nextcloud (AGPL-3.0, browser-local Whisper, zero GPU server)](https://yapapp.cc/nextcloud?utm_source=github&utm_medium=readme&utm_campaign=yap-obsidian&utm_content=nextcloud) ([Deutsch](https://yapapp.cc/de/nextcloud)) and [Yap for LibreOffice Writer (.oxt, MIT)](https://yapapp.cc/libreoffice?utm_source=github&utm_medium=readme&utm_campaign=yap-obsidian&utm_content=libreoffice) ([Deutsch](https://yapapp.cc/de/libreoffice)).
