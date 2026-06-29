# Pi-Yapper Handoff & TODO

This document details the current progress of the **pi-yapper** local Text-to-Speech (TTS) extension, its architecture, and suggestions for future enhancements.

---

## 🚀 Current Progress & Completed Features

### 1. TTS Core Engine & Models
* **Engine**: Fully local speech synthesis using `sherpa-onnx-node` running the Kokoro-82M ONNX model.
* **Supported Models**:
  - `kokoro-en` (Default, 11 voices)
  - `kokoro-multi-lang-v1_0` (53 voices, Chinese + English)
  - `kokoro-multi-lang-v1_1` (103 voices, Chinese + English)
* **Configuration**: Located at `~/.config/pi-yapper/yapper.json`. Allows configuring:
  - `ttsModelType` (model identifier)
  - `speakerId` (voice index)
  - `speed` (playback rate multiplier)
  - `modelsDir` (custom download path, supporting tilde expansion `~/`)

### 2. Auto-Downloader with Integrity Checks
* **Startup Hook**: Automatically listens to the `"session_start"` event. If the configured model is missing, it triggers a download.
* **Progress Bar**: Displays a live, throttle-controlled progress bar (`[████████░░░░░░░] 50%`) or status text in the Pi footer.
* **Safe Stream Downloader**: Downloads the model using a direct Web stream reader to prevent stream-corruption bugs common in Node-to-Web conversions.
* **SHA-256 Verification**: Computes the SHA-256 hash of the downloaded `.tar.bz2` archive before extraction. If the hash doesn't match expected signatures, it rolls back and cleans up.
* **Verification & Wiping**: Performs integrity checks on extracted files (e.g. `model.onnx`, `voices.bin`, `tokens.txt`, `espeak-ng-data/`). Wipes corrupted folders on launch.

### 3. Responsive Playback & Event Loop yielding
* **Sentence-by-Sentence Streaming**: The native ONNX inference blocks the main thread. To avoid freezing the Pi terminal UI, the input text is split into segments/sentences using a robust `splitIntoSentences` utility.
* **Progressive Playback**: Playback begins almost instantly (within 100–200ms) after the first sentence is synthesized, instead of waiting for the entire text block. The synthesis of subsequent sentences happens during the natural pauses of ALSA playback.
* **ALSA Playback**: Converts Float32 raw PCM output into 16-bit signed little-endian buffers and pipes them directly to the system's `aplay` command.

### 4. Cancellation & Session Lifecycle Hooks
* **Abort Support**: Supports immediate playback cancellation via `AbortSignal` on the `/yap` command.
* **Automatic Shutdown termination**: Exposes `stopPlayback()` to track and kill the spawned `aplay` process. Listening to `"session_shutdown"` and process exit signals (`exit`, `SIGINT`, `SIGTERM`) guarantees that terminating or reloading Pi halts any playing audio immediately.

---

## 📋 Future Enhancements & Improvements (TODO)

### 1. Parallel Synthesis & Pre-Buffering (Highly Recommended)
* **Goal**: Completely eliminate the synthesis pause between sentences.
* **Details**: Synthesize sentence $N+1$ in the background (using worker threads or async chunks) while sentence $N$ is being played back via `aplay`.

### 2. Configuration Commands
* **Goal**: Provide a way to change configurations dynamically from the Pi terminal.
* **Details**:
  - Implement `/yap-voice <id>` to change the active speaker.
  - Implement `/yap-speed <multiplier>` to change speed.
  - Implement `/yap-model <model-type>` to switch models.
  - Provide a `/yap-voices` command to list all speaker indexes and names for the active model.

### 3. Fallback Audio Players
* **Goal**: Support Linux/UNIX environments where ALSA/`aplay` is not present (e.g., PulseAudio or systems using SoX/FFmpeg).
* **Details**: Detect available system commands and fall back to `play` (SoX), `paplay` (PulseAudio), or `ffplay` (FFmpeg) if `aplay` is missing.

### 4. Volume Adjustment Control
* **Goal**: Add a parameter or configuration field for volume adjustment.
* **Details**: Multiply the Float32 samples by a volume multiplier (e.g. `0.0` to `1.0` or higher) during PCM conversion in `pcm-playback.ts` to adjust gain before piping to `aplay`.

### 5. Multi-Language Phonemization Support
* **Goal**: Expand support for multilingual engines.
* **Details**: Ensure the correct dictionaries in `espeak-ng-data` are loaded and initialized depending on the chosen model variant.

---

## 🛠️ Verification & Test Suite
* Run `pnpm run check` to verify types, formatting, and linting.
* Run `pnpm test` to execute the full unit test suite (`65/65` tests currently pass).
