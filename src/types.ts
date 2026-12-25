export interface CustomWord {
  word: string;
  heard: string[];
}

export interface SavedText {
  name: string;
  text: string;
}

export interface AccountLease {
  kind: "lease";
  allowed: boolean;
  expiresAt: number;
  issuedAt?: number;
  until?: number;
  email?: string;
  state?: string;
  plan?: string;
}

export interface YapAccount {
  token: string;
  email: string;
  lease: AccountLease;
  checkAgainAt: number;
}

export type ModelTier = "base" | "tiny";
export type TranscriptDestination = "new-note" | "cursor";

export interface YapPluginSettings {
  language: string;
  modelTier: ModelTier;
  spokenPunctuation: boolean;
  removeFillers: boolean;
  autoPunctuate: boolean;
  useVaultWords: boolean;
  autoWikilinkVaultTitles: boolean;
  includeTimestamps: boolean;
  transcriptDestination: TranscriptDestination;
  customWords: CustomWord[];
  savedTexts: SavedText[];
  account: YapAccount | null;
}

export const FREE_LIMITS = {
  words: 5,
  vaultWords: 10,
  savedTexts: 3,
  audioMinutes: 10,
} as const;

export const PRO_LIMITS = {
  words: 1000,
  vaultWords: 1000,
  savedTexts: 500,
  audioMinutes: 240,
} as const;

export const DEFAULT_SETTINGS: YapPluginSettings = {
  language: "en",
  modelTier: "base",
  spokenPunctuation: false,
  removeFillers: true,
  autoPunctuate: true,
  useVaultWords: true,
  autoWikilinkVaultTitles: false,
  includeTimestamps: true,
  transcriptDestination: "new-note",
  customWords: [],
  savedTexts: [],
  account: null,
};

export const AUDIO_EXTENSIONS = new Set([
  "m4a",
  "mp3",
  "wav",
  "ogg",
  "webm",
  "flac",
  "aac",
  "mp4",
]);

export const SPEECH_MODELS = {
  base: {
    english: {
      model: "onnx-community/whisper-base.en",
      revision: "51eefc0af78b103839eda9e7e4f4186acc6517fe",
      approxMb: 77,
    },
    multilingual: {
      model: "onnx-community/whisper-base",
      revision: "1846881b6b3a3024392c1eea3ad983695bc23925",
      approxMb: 77,
    },
  },
  tiny: {
    english: {
      model: "onnx-community/whisper-tiny.en",
      revision: "794207fec2761281fe63a23a94b7e9f53a4efbc1",
      approxMb: 41,
    },
    multilingual: {
      model: "onnx-community/whisper-tiny",
      revision: "ff4177021cc41f7db950912b73ea4fdf7d01d8e7",
      approxMb: 41,
    },
  },
} as const;

export const ORT_WASM = {
  filename: "ort-wasm-simd-threaded.wasm",
  sha256: "06ba057753da3847e4c24f02d91ab133455b0817c69a44993a9a53a2146df9e3",
  urls: [
    "https://yapapp.cc/dictation/vendor/ort/ort-wasm-simd-threaded.wasm",
    "https://github.com/founden-bot/yap-logseq/releases/download/v1.0.0/ort-wasm-simd-threaded.wasm",
  ],
} as const;

export const YAP_LINKS = {
  obsidianPage: "https://yapapp.cc/obsidian?utm_source=obsidian&utm_medium=plugin&utm_campaign=obsidian-plugin",
  proPage: "https://yapapp.cc/obsidian?utm_source=obsidian&utm_medium=plugin&utm_campaign=obsidian-plugin&from=plugin#pro",
  logseqProPage: "https://yapapp.cc/logseq?utm_source=logseq&utm_medium=plugin&utm_campaign=logseq-plugin&from=plugin#pro",
  pricingPage: "https://yapapp.cc/pricing?utm_source=obsidian&utm_medium=plugin&utm_campaign=obsidian-plugin",
  downloadPage: "https://yapapp.cc/download?utm_source=obsidian&utm_medium=plugin&utm_campaign=obsidian-plugin",
  supportPage: "https://yapapp.cc/support",
} as const;

export const COMMON_LANGUAGES: ReadonlyArray<{ code: string; label: string }> = [
  { code: "en", label: "English (fastest, highest accuracy)" },
  { code: "auto", label: "Auto-detect (99 languages)" },
  { code: "de", label: "German" },
  { code: "es", label: "Spanish" },
  { code: "fr", label: "French" },
  { code: "nl", label: "Dutch" },
  { code: "it", label: "Italian" },
  { code: "pt", label: "Portuguese" },
  { code: "pl", label: "Polish" },
  { code: "uk", label: "Ukrainian" },
  { code: "ja", label: "Japanese" },
  { code: "ko", label: "Korean" },
  { code: "zh", label: "Chinese" },
  { code: "sv", label: "Swedish" },
  { code: "da", label: "Danish" },
  { code: "no", label: "Norwegian" },
  { code: "fi", label: "Finnish" },
  { code: "cs", label: "Czech" },
  { code: "hu", label: "Hungarian" },
  { code: "ro", label: "Romanian" },
  { code: "tr", label: "Turkish" },
  { code: "ar", label: "Arabic" },
  { code: "he", label: "Hebrew" },
  { code: "hi", label: "Hindi" },
  { code: "ru", label: "Russian" },
];
