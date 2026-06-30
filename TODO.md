# Pi-Yapper Handoff & TODO

This document details the completed features of the **pi-yapper** local Text-to-Speech (TTS) extension, its architecture, and future ideas.

---

## 🚀 Completed Features

### 1. TTS Core Engine & Models
* **Engine**: Fully local speech synthesis using `sherpa-onnx-node` running the Kokoro-82M ONNX model.
* **Worker Threading**: Offloaded inference to `node:worker_threads` to prevent blocking the main event loop, ensuring a smooth and responsive chat experience.
* **Model Variants**:
  - `kokoro-en` (Default, 11 voices)
  - `kokoro-multi-lang-v1_0` (53 voices, Chinese + English)
  - `kokoro-multi-lang-v1_1` (103 voices, Chinese + English)
* **Configuration**: Managed via `~/.config/pi-yapper/yapper.json` to allow customizing speaker ID, speed multiplier, custom models storage directory, auto-yapping toggles, and ONNX execution providers.

### 2. Auto-Downloader with Integrity Checks
* **Startup Verification**: Checks model presence and verifies file integrity (`model.onnx`, `voices.bin`, `tokens.txt`, `espeak-ng-data/`) on startup or reload. Wipes corrupted files.
* **Archive Caching**: Preserves downloaded `.tar.bz2` archives. SHA-256 integrity verification prevents corrupted downloads.
* **Concurrency Lock**: Prevents multiple concurrent downloads using an in-memory lock (`activeInstallPromise`).

### 3. Responsive Playback & Pre-Buffering
* **Sentence-by-Sentence Streaming**: Input text is split into segments for low-latency generation.
* **Parallel Pre-Buffering**: Synthesizes the next sentence (`N+1`) in the background while the current sentence (`N`) plays.
* **Audio Player Fallbacks**: Dynamic fallback logic auto-detects and uses `aplay`, `paplay` (PulseAudio), `play` (SoX), or `ffplay`.

### 4. Cancellation & Commands
* **Configuration Commands**: Dedicated commands (`/yap-voice`, `/yap-speed`, `/yap-auto`, `/yap-provider`, `/yap-voices`) adjust settings on the fly.
* **Playback Cancellation**: Handles immediate cancellation via `Ctrl+S` (shortcut), `AbortSignal`, and automatic shutdown handlers to kill active playback processes.
* **Interactive TUI Config**: A `/yap-config` command lets you visually customize all TTS settings, preview voices, and save configs.

---

## ## idea

Here are some possible ideas for future extensions and enhancements:

### 1. Volume & Gain Control
* **Description**: Implement digital gain scaling. Multiply the Float32 PCM samples by a gain factor (e.g. `0.0` to `2.0`) before converting to 16-bit integers in `pcm-playback.ts`.
* **Interface**: Add a `/yap-volume <level>` command and save the volume level to config.

### 2. Local Audio Caching
* **Description**: Implement a local file cache (e.g., in `.pi/cache/audio/`) for synthesized sentences.
* **Utility**: If the same sentence is synthesized again, load the cached PCM buffer instead of running ONNX inference, enabling zero-latency instant playback for common phrases.

### 3. SSML (Speech Synthesis Markup Language) Parser
* **Description**: Add support for parsing basic SSML tags (e.g., `<break time="500ms"/>`, `<emphasis>`, `<prosody pitch="...">`) to give users and the AI fine-grained control over speech cadence and emphasis.

### 4. Custom Voice/Embedding Loading
* **Description**: Allow users to load custom voice files or voice cloning embeddings (.bin format) directly via config to support custom/cloned voices.

### 5. Whisper Integration (Voice Duplex)
* **Description**: Integrate a local Whisper model to enable full speech-to-text input, allowing a completely hands-free voice-to-voice chat loop with the coding agent.

---

## 🛠️ Verification & Test Suite
* Run `pnpm run check` to verify types, formatting, and linting.
* Run `pnpm test` to execute the unit test suite (`83/83` tests currently pass).
