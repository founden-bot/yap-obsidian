// Bundled Web Worker entry point for local on-device Whisper speech recognition.
// Compiled by build.mjs together with Yap's pinned @huggingface/transformers and speech-language.mjs
// so zero remote JavaScript is ever downloaded at runtime.
// @ts-expect-error Bundled vendored ESM library
import * as transformers from "../../apps/app/public/dictation/vendor/transformers/transformers.min.js";
// @ts-expect-error Bundled speech language detector
import { detectSpeechLanguage, speechLanguage } from "../../apps/app/public/dictation/speech-language.mjs";

interface WorkerRequest {
  id: number;
  dispose?: boolean;
  model: string;
  revision: string;
  multilingual: boolean;
  language: string;
  audio?: Float32Array;
  wasmUrl?: string;
  mjsUrl?: string;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let loadedPipeline: any = null;
let loadedKey = "";
let queue = Promise.resolve();

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function ensureModel(req: WorkerRequest): Promise<any> {
  const key = `${req.model}@${req.revision}`;
  if (loadedPipeline && loadedKey === key) return loadedPipeline;
  if (loadedPipeline) {
    try {
      await loadedPipeline.dispose();
    } catch {
      // Ignore disposal errors when switching models.
    }
    loadedPipeline = null;
    loadedKey = "";
  }

  const { pipeline, env } = transformers;
  env.allowLocalModels = false;
  env.useWasmCache = false;
  if (req.mjsUrl && req.wasmUrl) {
    env.backends.onnx.wasm.wasmPaths = {
      mjs: req.mjsUrl,
      wasm: req.wasmUrl,
    };
  }
  env.backends.onnx.wasm.numThreads = self.crossOriginIsolated ? 2 : 1;

  const files = new Map<string, number>();
  let lastProgressAt = 0;

  self.postMessage({ type: "status", stage: "model", loadedBytes: 0 });
  const loaded = await pipeline("automatic-speech-recognition", req.model, {
    revision: req.revision,
    device: "wasm",
    dtype: "q8",
    progress_callback: (ev: { status?: string; file?: string; loaded?: number; progress?: number }) => {
      if (ev.status !== "progress" || !ev.file?.endsWith(".onnx")) return;
      if (typeof ev.loaded === "number" && Number.isFinite(ev.loaded)) files.set(ev.file, ev.loaded);
      const now = Date.now();
      if (now - lastProgressAt < 200 && ev.progress !== 100) return;
      lastProgressAt = now;
      let total = 0;
      for (const v of files.values()) total += v;
      self.postMessage({ type: "status", stage: "model", loadedBytes: total });
    },
  });

  self.postMessage({ type: "status", stage: "warming" });
  const warmup = {
    max_new_tokens: 1,
    ...(req.multilingual ? { language: req.language === "auto" ? "en" : req.language, task: "transcribe" } : {}),
  };
  await loaded(new Float32Array(16_000), warmup);

  loadedPipeline = loaded;
  loadedKey = key;
  self.postMessage({ type: "status", stage: "ready" });
  return loaded;
}

self.onmessage = ({ data }: MessageEvent<WorkerRequest>) => {
  if (data.dispose) {
    queue = queue
      .catch(() => {})
      .then(async () => {
        try {
          await loadedPipeline?.dispose?.();
        } finally {
          loadedPipeline = null;
          loadedKey = "";
          self.postMessage({ type: "disposed" });
          self.close();
        }
      });
    return;
  }

  queue = queue
    .catch(() => {})
    .then(async () => {
      try {
        const model = await ensureModel(data);
        if (!data.audio || data.audio.length === 0) {
          self.postMessage({ id: data.id, text: "", language: data.language });
          return;
        }
        const effectiveLang = speechLanguage(data.language || "auto");
        const detected =
          data.multilingual && effectiveLang === "auto"
            ? await detectSpeechLanguage(model, data.audio, undefined, transformers.LogitsProcessorList)
            : effectiveLang;
        const options = {
          chunk_length_s: 30,
          stride_length_s: 5,
          ...(data.multilingual ? { language: detected, task: "transcribe" } : {}),
        };
        const result = await model(data.audio, options);
        self.postMessage({
          id: data.id,
          text: String(result?.text ?? ""),
          language: detected,
        });
      } catch (err) {
        self.postMessage({
          id: data.id,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    });
};
