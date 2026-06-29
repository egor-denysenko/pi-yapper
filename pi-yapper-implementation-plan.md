# Implementation Plan: `pi-yapper` — TTS Extension for Pi

## Companion Document

This plan is paired with **[tts_models.md](file:///home/bronco/tts_models.md)**,
which contains the full comparative analysis of TTS models (Kokoro-82M, Piper,
Matcha-TTS, Orpheus 3B, F5-TTS) that led to the Kokoro-82M selection. Read it
first for context on model trade-offs, architecture decisions, file structures,
and the sherpa-onnx-node `OfflineTts` API surface.

---

## Overview

`pi-yapper` is a **standalone Pi extension** (its own Git repository) that
provides **local, offline Text-to-Speech** via `sherpa-onnx-node`'s `OfflineTts`
API using the **Kokoro-82M** model. It registers a `/yap` command that speaks
text aloud.

The architecture draws inspiration from `rpiv-voice` (the STT extension inside
`rpiv-mono`) but lives in its own repo with its own toolchain setup. This
document is a step-by-step implementation plan for an agent to execute.

> **IMPORTANT**: This is a **brand new repository**, not a package inside
> `rpiv-mono`. The agent must scaffold the entire project from scratch including
> `tsconfig.json`, `vitest.config.ts`, `biome.json`, and all tooling.

---

## 1. Repository Scaffold

### 1.1 Initialize the repo

```bash
mkdir pi-yapper && cd pi-yapper
git init
pnpm init
```

### 1.2 `package.json` (root)

```json
{
  "name": "@juicesharp/pi-yapper",
  "version": "0.1.0",
  "private": false,
  "description": "Pi extension — Text-to-speech via /yap. Local on-device TTS with sherpa-onnx Kokoro-82M.",
  "keywords": [
    "pi-package",
    "pi-extension",
    "tts",
    "text-to-speech",
    "sherpa-onnx",
    "kokoro"
  ],
  "type": "module",
  "license": "MIT",
  "author": "juicesharp",
  "repository": {
    "type": "git",
    "url": "git+https://github.com/juicesharp/pi-yapper.git"
  },
  "homepage": "https://github.com/juicesharp/pi-yapper#readme",
  "bugs": {
    "url": "https://github.com/juicesharp/pi-yapper/issues"
  },
  "publishConfig": {
    "access": "public"
  },
  "main": "./index.ts",
  "scripts": {
    "test": "vitest run",
    "test:watch": "vitest",
    "check": "biome check . && tsc --noEmit",
    "format": "biome format --write ."
  },
  "files": [
    "index.ts",
    "src/audio/model-download.ts",
    "src/audio/tts-engine.ts",
    "src/audio/sherpa-onnx-tts.d.ts",
    "src/audio/pcm-playback.ts",
    "src/command/yap-command.ts",
    "src/config/yapper-config.ts",
    "src/config/config-io.ts",
    "README.md",
    "CHANGELOG.md",
    "LICENSE"
  ],
  "pi": {
    "extensions": [
      "./index.ts"
    ]
  },
  "dependencies": {
    "sherpa-onnx-node": "^1.13.0"
  },
  "devDependencies": {
    "@biomejs/biome": "^1.9.0",
    "typescript": "^5.5.0",
    "vitest": "^3.2.0"
  },
  "peerDependencies": {
    "@earendil-works/pi-coding-agent": "*"
  }
}
```

> **KEY DIFFERENCES FROM rpiv-mono PACKAGES**:
> - **No `@juicesharp/rpiv-config` dependency** — config I/O is inlined in
>   `src/config/config-io.ts` (a slim subset of rpiv-config's `loadJsonConfig`
>   / `saveJsonConfig`).
> - **No `@juicesharp/rpiv-i18n` peer dependency** — i18n is nice-to-have but
>   not needed for v0.1. UI strings are hardcoded English with a `t()` shim
>   that can be upgraded later.
> - **No ship-manifest test** — that utility comes from `rpiv-test-utils` which
>   is internal to the monorepo.
> - **Version starts at `0.1.0`**, not `1.20.0`.

### 1.3 `tsconfig.json`

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "Node16",
    "moduleResolution": "Node16",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "declaration": true,
    "declarationMap": true,
    "sourceMap": true,
    "outDir": "dist",
    "rootDir": "."
  },
  "include": ["index.ts", "src/**/*.ts"],
  "exclude": ["node_modules", "dist", "**/*.test.ts"]
}
```

### 1.4 `vitest.config.ts`

```typescript
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    include: ["src/**/*.test.ts"],
  },
});
```

### 1.5 `biome.json`

```json
{
  "$schema": "https://biomejs.dev/schemas/1.9.0/schema.json",
  "organizeImports": { "enabled": true },
  "formatter": {
    "enabled": true,
    "indentStyle": "tab",
    "lineWidth": 120
  },
  "linter": {
    "enabled": true,
    "rules": {
      "recommended": true
    }
  },
  "javascript": {
    "formatter": {
      "quoteStyle": "double",
      "trailingCommas": "all"
    }
  }
}
```

### 1.6 Boilerplate files

- `LICENSE` — MIT license
- `README.md` — Brief description, install instructions, usage (`/yap Hello world`)
- `CHANGELOG.md` — Initial `## 0.1.0` entry
- `.gitignore` — `node_modules/`, `dist/`, `.pi/`

---

## 2. Config I/O — `src/config/config-io.ts`

Since this repo does **not** depend on `@juicesharp/rpiv-config`, inline the
two essential functions. This is a slim subset (~40 lines) of the rpiv-config
module. Study `rpiv-mono/packages/rpiv-config/config.ts` for the reference
implementation.

```typescript
// src/config/config-io.ts
/**
 * Minimal JSON config I/O — standalone equivalent of rpiv-config's
 * loadJsonConfig / saveJsonConfig / configPath. No TypeBox, no guidance
 * fields, no model-key codec — just the config plumbing pi-yapper needs.
 */

import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

const CONFIG_FILE_MODE = 0o600;

/**
 * Resolve a config file path under `~/.config/<name>/`.
 */
export function configPath(name: string, file = "config.json"): string {
	return join(homedir(), ".config", name, file);
}

/**
 * Load and parse a JSON config file. Returns `{}` for missing files,
 * malformed JSON, or non-plain-object values.
 */
export function loadJsonConfig<T>(path: string): T {
	if (!existsSync(path)) return {} as T;
	try {
		const parsed = JSON.parse(readFileSync(path, "utf-8")) as unknown;
		if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return {} as T;
		return parsed as T;
	} catch {
		return {} as T;
	}
}

/**
 * Persist a config object as formatted JSON. Returns true on success.
 */
export function saveJsonConfig(path: string, data: unknown): boolean {
	try {
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`, "utf-8");
	} catch {
		return false;
	}
	try {
		chmodSync(path, CONFIG_FILE_MODE);
	} catch {
		// best-effort
	}
	return true;
}
```

### Test file: `src/config/config-io.test.ts`

- Test `configPath` returns `~/.config/<name>/<file>`
- Test `loadJsonConfig` returns `{}` on missing file
- Test `loadJsonConfig` returns `{}` on malformed JSON
- Test `loadJsonConfig` returns parsed object on valid JSON
- Test `saveJsonConfig` creates directories, writes JSON, returns true
- Test `saveJsonConfig` returns false on write failure

---

## 3. Configuration — `src/config/yapper-config.ts`

Inspired by `rpiv-voice/config/voice-config.ts` but using the local `config-io`.

### Interface

```typescript
// src/config/yapper-config.ts

import { configPath, loadJsonConfig, saveJsonConfig } from "./config-io.js";

const CONFIG_PATH = configPath("pi-yapper", "yapper.json");

export interface YapperConfig {
	/** Kokoro model variant. Default: "kokoro-en" */
	readonly ttsModelType?: string;
	/** Speaker index within the model. Default: 0 */
	readonly speakerId?: number;
	/** Playback speed multiplier. Default: 1.0 */
	readonly speed?: number;
}

export function loadYapperConfig(): YapperConfig {
	return loadJsonConfig<YapperConfig>(CONFIG_PATH);
}

export function saveYapperConfig(config: YapperConfig): boolean {
	return saveJsonConfig(CONFIG_PATH, config);
}
```

### Config file location

`~/.config/pi-yapper/yapper.json`

```json
{
  "ttsModelType": "kokoro-en",
  "speakerId": 0,
  "speed": 1.0
}
```

### Supported `ttsModelType` values

| Value | Archive on GitHub | Description |
| :--- | :--- | :--- |
| `"kokoro-en"` (default) | `kokoro-en-v0_19.tar.bz2` | English-only, 11 speakers, ~345 MB |
| `"kokoro-multi-lang-v1_0"` | `kokoro-multi-lang-v1_0.tar.bz2` | Chinese+English, 53 speakers |
| `"kokoro-multi-lang-v1_1"` | `kokoro-multi-lang-v1_1.tar.bz2` | Chinese+English, 103 speakers |

### Test file: `src/config/yapper-config.test.ts`

- Test: returns `{}` when config file is missing
- Test: returns `{}` when JSON is corrupted
- Test: roundtrips `ttsModelType`
- Test: roundtrips `speakerId`
- Test: roundtrips `speed`

---

## 4. Model Download — `src/audio/model-download.ts`

Study `rpiv-mono/packages/rpiv-voice/audio/model-download.ts` as the reference
implementation — the structure is near-identical. The differences are listed
below.

### Key differences from the Whisper downloader

| Aspect | Whisper (rpiv-voice) | Kokoro (pi-yapper) |
| :--- | :--- | :--- |
| Release tag | `asr-models` | `tts-models` |
| Archive naming | `sherpa-onnx-whisper-${flavour}.tar.bz2` | `${flavour}.tar.bz2` (e.g. `kokoro-en-v0_19.tar.bz2`) |
| Default dir | `~/.pi/models/whisper-base/` | `~/.pi/models/kokoro-en/` |
| Required files | `*-encoder.int8.onnx`, `*-decoder.int8.onnx`, `*-tokens.txt` | `model.onnx`, `voices.bin`, `tokens.txt`, `espeak-ng-data/` (directory) |
| FP32 pruning | Yes (deletes `*-encoder.onnx`, `*-decoder.onnx`) | No (Kokoro archives only ship a single model) |
| Config reader | `loadVoiceConfig().whisperModelType` | `loadYapperConfig().ttsModelType` |
| i18n | Uses `t()` from i18n-bridge | Uses inline English strings (v0.1) |

### Constants & helpers

```typescript
// src/audio/model-download.ts

import { execFile } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { loadYapperConfig } from "../config/yapper-config.js";

const execFileAsync = promisify(execFile);

export const MODELS_DIR = join(homedir(), ".pi", "models");
export const SENTINEL_FILE = ".download-complete";

const MODEL_RELEASE_TAG = "tts-models";
const TAR_BIN = "tar";
const TAR_FLAGS: readonly string[] = ["-xjf"];
const TAR_STRIP_FLAG = "--strip-components=1";

// ── Archive mapping ──────────────────────────────────────────────────────
const ARCHIVE_MAP: Record<string, string> = {
  "kokoro-en": "kokoro-en-v0_19.tar.bz2",
  "kokoro-multi-lang-v1_0": "kokoro-multi-lang-v1_0.tar.bz2",
  "kokoro-multi-lang-v1_1": "kokoro-multi-lang-v1_1.tar.bz2",
};

function getDefaultModelType(): string {
  return "kokoro-en";
}

function getTtsModelType(): string {
  const config = loadYapperConfig();
  return config.ttsModelType || getDefaultModelType();
}

export function getModelDir(modelType: string): string {
  return join(MODELS_DIR, modelType);
}

function getArchiveName(modelType: string): string {
  return ARCHIVE_MAP[modelType] ?? `${modelType}.tar.bz2`;
}

function getDownloadUrl(archiveName: string): string {
  return `https://github.com/k2-fsa/sherpa-onnx/releases/download/${MODEL_RELEASE_TAG}/${archiveName}`;
}
```

### Public API

```typescript
export interface TtsModelPaths {
  modelPath: string;     // model.onnx
  voicesPath: string;    // voices.bin
  tokensPath: string;    // tokens.txt
  dataDirPath: string;   // espeak-ng-data/
}

export type ProgressCallback = (progress: { message?: string }) => void;

export class ModelInstallError extends Error {
  constructor(public readonly stage: string, message: string) {
    super(message);
    this.name = "ModelInstallError";
  }
}

export function isModelDownloaded(): boolean {
  const modelType = getTtsModelType();
  return existsSync(join(getModelDir(modelType), SENTINEL_FILE));
}

export function getModelPaths(): TtsModelPaths {
  const modelType = getTtsModelType();
  const modelDir = getModelDir(modelType);
  return {
    modelPath: join(modelDir, "model.onnx"),
    voicesPath: join(modelDir, "voices.bin"),
    tokensPath: join(modelDir, "tokens.txt"),
    dataDirPath: join(modelDir, "espeak-ng-data"),
  };
}

export function assertModelIntact(): void {
  const paths = getModelPaths();
  for (const p of [paths.modelPath, paths.voicesPath, paths.tokensPath, paths.dataDirPath]) {
    if (!existsSync(p)) throw new Error(`Model verification failed: missing ${p}`);
  }
}

export function removeModelInstall(): void {
  const modelType = getTtsModelType();
  const dir = getModelDir(modelType);
  rmSync(dir, { recursive: true, force: true });
}

export async function ensureModelDownloaded(
  onProgress: ProgressCallback,
  signal?: AbortSignal,
): Promise<TtsModelPaths> {
  // 1. Early return if sentinel present
  // 2. mkdir modelDir
  // 3. Download archive via fetch() → file stream
  // 4. Extract with tar --strip-components=1
  // 5. Delete archive
  // 6. Verify required files (model.onnx, voices.bin, tokens.txt, espeak-ng-data/)
  // 7. Write sentinel
  // 8. Return getModelPaths()
  // On any failure: removeModelInstall() and rethrow as ModelInstallError
}
```

### Verification function

```typescript
function verifyModelFiles(modelDir: string): void {
  const requiredFiles = ["model.onnx", "voices.bin", "tokens.txt"];
  for (const name of requiredFiles) {
    if (!existsSync(join(modelDir, name))) {
      throw new Error(`Model verification failed: missing ${name}`);
    }
  }
  if (!existsSync(join(modelDir, "espeak-ng-data"))) {
    throw new Error("Model verification failed: missing espeak-ng-data/");
  }
}
```

### Test file: `src/audio/model-download.test.ts`

Study `rpiv-mono/packages/rpiv-voice/audio/model-download.test.ts` for patterns:
- Mock `node:fs` and `../config/yapper-config.js`
- Test `isModelDownloaded` (sentinel present / missing)
- Test `getModelPaths` (default / custom modelType)
- Test `ensureModelDownloaded` (skip when already downloaded)
- Test failure rollback (network error, HTTP non-200)
- Test progress reporting

---

## 5. TTS Engine — `src/audio/tts-engine.ts`

Thin typed wrapper around `sherpa-onnx-node`'s `OfflineTts`. Study
`rpiv-mono/packages/rpiv-voice/audio/stt-engine.ts` for the pattern.

### Type declarations: `src/audio/sherpa-onnx-tts.d.ts`

```typescript
// Ambient type declarations for sherpa-onnx-node TTS (no .d.ts shipped upstream).
// Mirrors nodejs-addon-examples/test-offline-tts-kokoro-en.js from k2-fsa/sherpa-onnx.

declare module "sherpa-onnx-node" {
  export interface KokoroModelConfig {
    model: string;
    voices: string;
    tokens: string;
    dataDir: string;
    lengthScale?: number;
    dictDir?: string;
  }

  export interface OfflineTtsModelConfig {
    kokoro: KokoroModelConfig;
    numThreads?: number;
    provider?: string;
    debug?: boolean;
  }

  export interface OfflineTtsConfig {
    model: OfflineTtsModelConfig;
    maxNumSentences?: number;
  }

  export interface GeneratedAudio {
    samples: Float32Array;
    sampleRate: number;
  }

  export interface OfflineTts {
    generate(options: { text: string; sid?: number; speed?: number }): GeneratedAudio;
  }

  export interface OfflineTtsCtor {
    new (config: OfflineTtsConfig): OfflineTts;
  }

  export const OfflineTts: OfflineTtsCtor;
}
```

> **NOTE**: Since this is a standalone repo, there is no conflict with
> rpiv-voice's `sherpa-onnx-node.d.ts` — this is the only ambient declaration
> for the module.

### Engine wrapper

```typescript
// src/audio/tts-engine.ts

import type { TtsModelPaths } from "./model-download.js";

const DEFAULT_NUM_THREADS = 2;
const DEFAULT_PROVIDER = "cpu";

export interface TtsEngineConfig {
  paths: TtsModelPaths;
  speakerId?: number;
  speed?: number;
  numThreads?: number;
  provider?: string;
}

export interface TtsEngine {
  speak(text: string): Promise<{ samples: Float32Array; sampleRate: number }>;
  release(): void;
}

export async function createTtsEngine(config: TtsEngineConfig): Promise<TtsEngine> {
  const ns = await loadSherpaNamespace();

  const tts = new ns.OfflineTts({
    model: {
      kokoro: {
        model: config.paths.modelPath,
        voices: config.paths.voicesPath,
        tokens: config.paths.tokensPath,
        dataDir: config.paths.dataDirPath,
      },
      numThreads: config.numThreads ?? DEFAULT_NUM_THREADS,
      provider: config.provider ?? DEFAULT_PROVIDER,
    },
  });

  return {
    async speak(text: string) {
      const audio = tts.generate({
        text,
        sid: config.speakerId ?? 0,
        speed: config.speed ?? 1.0,
      });
      return { samples: audio.samples, sampleRate: audio.sampleRate };
    },
    release() {
      // No destructor exposed — GC managed (same pattern as rpiv-voice)
    },
  };
}

// sherpa-onnx-node ships as CJS; under ESM dynamic import everything
// lives on `.default`. Fall back to the namespace itself in case a
// future ESM build flattens the shape.
async function loadSherpaNamespace(): Promise<{ OfflineTts: any }> {
  const mod = (await import("sherpa-onnx-node")) as Record<string, unknown> & {
    default?: Record<string, unknown>;
  };
  return (mod.default ?? mod) as { OfflineTts: any };
}
```

### Test file: `src/audio/tts-engine.test.ts`

- Mock `sherpa-onnx-node` with a fake `OfflineTts` constructor
- Test that `createTtsEngine` passes correct paths through to the config
- Test that `speak()` calls `generate()` with correct `sid` and `speed`
- Test default values for `numThreads`, `provider`, `speakerId`, `speed`

---

## 6. Audio Playback — `src/audio/pcm-playback.ts`

This is the **one truly new piece** — the STT extension reads from the mic; TTS
needs to write to the speaker.

### Strategy

Use Node.js `child_process` to pipe raw PCM to `aplay` (Linux/ALSA):

```typescript
// src/audio/pcm-playback.ts

import { spawn } from "node:child_process";
import { Readable } from "node:stream";

/**
 * Play raw PCM float32 samples through the system speaker.
 *
 * Uses `aplay` (Linux/ALSA). Returns a Promise that resolves when
 * playback completes.
 */
export async function playPcm(
  samples: Float32Array,
  sampleRate: number,
  signal?: AbortSignal,
): Promise<void> {
  const int16 = float32ToInt16(samples);
  const buffer = Buffer.from(int16.buffer, int16.byteOffset, int16.byteLength);

  return new Promise<void>((resolve, reject) => {
    const proc = spawn("aplay", [
      "-f", "S16_LE",      // signed 16-bit little-endian
      "-r", String(sampleRate),
      "-c", "1",           // mono
      "-t", "raw",         // raw PCM
      "-q",                // quiet
    ], { stdio: ["pipe", "ignore", "ignore"] });

    signal?.addEventListener("abort", () => proc.kill(), { once: true });

    proc.on("close", (code) => {
      if (code === 0 || proc.killed) resolve();
      else reject(new Error(`aplay exited with code ${code}`));
    });
    proc.on("error", reject);

    const readable = Readable.from(buffer);
    readable.pipe(proc.stdin);
  });
}

export function float32ToInt16(samples: Float32Array): Int16Array {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}
```

> **NOTE**: `aplay` is available on all Linux systems with ALSA. For macOS
> support later, detect `process.platform` and fall back to `afplay` or
> `sox play`. For v0.1, Linux-only via `aplay` is sufficient.

### Test file: `src/audio/pcm-playback.test.ts`

- Test `float32ToInt16` conversion (edge values: 0, 1, -1, clipping)
- Mock `child_process.spawn` to test the playback invocation
- Test abort signal kills the process

---

## 7. Command Handler — `src/command/yap-command.ts`

### Registration

```typescript
// src/command/yap-command.ts

import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import {
  assertModelIntact,
  ensureModelDownloaded,
  getModelPaths,
  isModelDownloaded,
  ModelInstallError,
  removeModelInstall,
} from "../audio/model-download.js";
import { createTtsEngine, type TtsEngine } from "../audio/tts-engine.js";
import { playPcm } from "../audio/pcm-playback.js";
import { loadYapperConfig } from "../config/yapper-config.js";

export const YAP_COMMAND_NAME = "yap";

export function registerYapCommand(pi: ExtensionAPI): void {
  pi.registerCommand(YAP_COMMAND_NAME, {
    description: "Speak text aloud — local TTS, no cloud",
    handler: (args: string, ctx: ExtensionCommandContext) => handleYapCommand(args, ctx),
  });
}
```

### Handler flow

```typescript
async function handleYapCommand(text: string, ctx: ExtensionCommandContext): Promise<void> {
  const textToSpeak = text.trim();
  if (!textToSpeak) {
    ctx.ui.notify("No text provided. Usage: /yap <text to speak>", "error");
    return;
  }

  // ── 1. Ensure model is downloaded ──────────────────────────────────────
  if (!isModelDownloaded()) {
    try {
      ctx.ui.setStatus("Downloading Kokoro TTS model…");
      await ensureModelDownloaded((p) => {
        if (p.message) ctx.ui.setStatus(p.message);
      });
    } catch (e) {
      const msg = e instanceof ModelInstallError
        ? downloadErrorMessage(e.stage)
        : "Failed to load TTS engine.";
      ctx.ui.notify(msg, "error");
      return;
    }
  }

  // ── 2. Verify model integrity ──────────────────────────────────────────
  try {
    assertModelIntact();
  } catch {
    removeModelInstall();
    ctx.ui.notify(
      "TTS model files were removed or corrupted. They will be redownloaded on next launch.",
      "error",
    );
    return;
  }

  // ── 3. Create TTS engine ───────────────────────────────────────────────
  const config = loadYapperConfig();
  let engine: TtsEngine;
  try {
    engine = await createTtsEngine({
      paths: getModelPaths(),
      speakerId: config.speakerId,
      speed: config.speed,
    });
  } catch {
    ctx.ui.notify("Failed to load TTS engine.", "error");
    return;
  }

  // ── 4. Synthesize & play ───────────────────────────────────────────────
  try {
    ctx.ui.setStatus("Speaking…");
    const audio = await engine.speak(textToSpeak);
    await playPcm(audio.samples, audio.sampleRate);
  } catch {
    ctx.ui.notify(
      "Audio playback failed. Check that an audio output device is available.",
      "error",
    );
  } finally {
    engine.release();
    ctx.ui.setStatus("");
  }
}

function downloadErrorMessage(stage: string): string {
  switch (stage) {
    case "download":
      return "Failed to download TTS model. Check your internet connection.";
    case "extract":
      return "Downloaded TTS model archive is corrupt. Please retry.";
    case "verify":
      return "TTS model files are incomplete after download. Please retry.";
    default:
      return "Failed to load TTS engine.";
  }
}
```

### Test file: `src/command/yap-command.test.ts`

Study `rpiv-mono/packages/rpiv-voice/command/voice-command.test.ts` for patterns:
- Mock all audio modules (`model-download`, `tts-engine`, `pcm-playback`, `yapper-config`)
- Test: empty text shows error notification
- Test: skips download when model is already present
- Test: invokes `ensureModelDownloaded` when model is missing
- Test: calls `engine.speak()` with the text
- Test: handles download errors with correct stage messages
- Test: handles playback errors gracefully

---

## 8. Extension Entry Point — `index.ts`

```typescript
// index.ts
/**
 * pi-yapper — Pi extension. Registers the `/yap` command for local
 * text-to-speech backed by sherpa-onnx Kokoro-82M.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerYapCommand } from "./src/command/yap-command.js";

export default function (pi: ExtensionAPI): void {
  registerYapCommand(pi);
}
```

---

## 9. File Tree Summary

```
pi-yapper/                          # ← standalone Git repo root
├── index.ts                        # Extension entry point
├── package.json                    # Package manifest
├── tsconfig.json                   # TypeScript configuration
├── vitest.config.ts                # Vitest configuration
├── biome.json                      # Biome linter/formatter config
├── .gitignore                      # node_modules, dist, .pi
├── README.md                       # Documentation
├── CHANGELOG.md                    # Changelog
├── LICENSE                         # MIT license
└── src/
    ├── audio/
    │   ├── model-download.ts       # Download, extract, verify Kokoro model
    │   ├── model-download.test.ts  # Tests for model download
    │   ├── tts-engine.ts           # sherpa-onnx-node OfflineTts wrapper
    │   ├── tts-engine.test.ts      # Tests for TTS engine
    │   ├── sherpa-onnx-tts.d.ts    # Ambient types for OfflineTts
    │   ├── pcm-playback.ts         # Play PCM via aplay
    │   └── pcm-playback.test.ts    # Tests for playback
    ├── command/
    │   ├── yap-command.ts          # /yap command handler
    │   └── yap-command.test.ts     # Tests for command handler
    └── config/
        ├── config-io.ts            # Standalone JSON config load/save
        ├── config-io.test.ts       # Tests for config I/O
        ├── yapper-config.ts        # App config (model type, speaker, speed)
        └── yapper-config.test.ts   # Tests for app config
```

---

## 10. Implementation Order

Execute in this order to maintain a green test suite at every step:

| Step | Action | Validation |
| :---: | :--- | :--- |
| 1 | Create repo scaffold: `package.json`, `tsconfig.json`, `vitest.config.ts`, `biome.json`, `.gitignore`, `LICENSE`, `README.md`, `CHANGELOG.md` | `pnpm install` succeeds |
| 2 | Create `src/config/config-io.ts` + `src/config/config-io.test.ts` | `pnpm test` passes |
| 3 | Create `src/config/yapper-config.ts` + `src/config/yapper-config.test.ts` | `pnpm test` passes |
| 4 | Create `src/audio/sherpa-onnx-tts.d.ts` | `pnpm tsc --noEmit` passes |
| 5 | Create `src/audio/model-download.ts` + `src/audio/model-download.test.ts` | `pnpm test` passes |
| 6 | Create `src/audio/tts-engine.ts` + `src/audio/tts-engine.test.ts` | `pnpm test` passes |
| 7 | Create `src/audio/pcm-playback.ts` + `src/audio/pcm-playback.test.ts` | `pnpm test` passes |
| 8 | Create `src/command/yap-command.ts` + `src/command/yap-command.test.ts` | `pnpm test` passes |
| 9 | Create `index.ts` | `pnpm test` passes |
| 10 | Run `pnpm run check` (biome + tsc) | All checks pass |
| 11 | `git add . && git commit -m "feat: initial pi-yapper extension"` | Clean commit |

> **CAUTION**: After **every step** that creates or modifies a `.ts` file, run
> `pnpm test` from the repo root to confirm nothing is broken. Do NOT
> batch-create all files and test at the end — this makes debugging failures
> much harder.

---

## 11. Reference Files to Study

These files in `rpiv-mono` (`/tmp/rpiv-mono/`) serve as the architectural
reference. The implementing agent should read them before writing code to
understand the patterns being replicated:

| Purpose | File (in rpiv-mono) |
| :--- | :--- |
| Config I/O (source for `config-io.ts`) | `packages/rpiv-config/config.ts` |
| Config pattern | `packages/rpiv-voice/config/voice-config.ts` |
| Config test pattern | `packages/rpiv-voice/config/voice-config.test.ts` |
| Model download pattern | `packages/rpiv-voice/audio/model-download.ts` |
| Model download test pattern | `packages/rpiv-voice/audio/model-download.test.ts` |
| Engine wrapper pattern | `packages/rpiv-voice/audio/stt-engine.ts` |
| Engine test pattern | `packages/rpiv-voice/audio/stt-engine.test.ts` |
| Ambient type declarations | `packages/rpiv-voice/audio/sherpa-onnx-node.d.ts` |
| Command handler pattern | `packages/rpiv-voice/command/voice-command.ts` |
| Command test pattern | `packages/rpiv-voice/command/voice-command.test.ts` |
| Extension entry point | `packages/rpiv-voice/index.ts` |
| Biome config reference | `biome.json` (root) |

---

## 12. Coding Standards

- **Tabs for indentation** (enforced by biome config above)
- **Double quotes** for strings (enforced by biome)
- **Trailing commas** in multi-line arrays/objects
- **JSDoc comments** on all exported functions
- **Module-level doc comment** at the top of every `.ts` file explaining purpose
- **`readonly` on interface properties** where the value should not be mutated
- **`vi.mock()` calls must be ABOVE all imports** in test files (vitest hoisting)
- **Use `vi.mocked()` for typed access** to mocked functions in tests
- **ESM throughout** — all imports use `.js` extension for Node16 module resolution
