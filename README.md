# pi-yapper

Local, offline Text-to-Speech (TTS) extension for the Pi coding agent, powered by the Kokoro-82M ONNX model via `sherpa-onnx-node`.

## Features

- 🎙️ **Fully Local & Offline**: All speech synthesis is processed on-device. No external APIs, cloud subscriptions, or internet connection (after initial setup) needed.
- ⚡ **Sentence-by-Sentence Streaming**: Input text is split into segments for low-latency generation. The next sentence is pre-buffered/synthesized in the background while the current sentence plays.
- 🤖 **Auto-Speech (Auto-Yap)**: Automatically speak assistant/agent responses as they complete (smartly filtering out `<thought>` blocks).
- ⚙️ **Interactive Config**: TUI configuration wizard `/yap-config` makes it easy to preview voices, adjust speed, switch models, and configure execution providers.
- 🛡️ **Auto-Downloader & Integrity Checks**: Verifies necessary model files (`model.onnx`, `voices.bin`, `tokens.txt`, `espeak-ng-data/`) at startup/first use, with automatic SHA-256 verification and redownloads on corruption.
- ⏹️ **Immediate Cancellation**: Stop ongoing speech instantly with `Ctrl+S` or on session shutdown.

---

## Installation

Add the extension to your Pi workspace or install dependencies locally:

```bash
pnpm install
```

Make sure you have an audio output device configured on your host system (the extension automatically falls back across `aplay`, `paplay`, `play`, or `ffplay`).

---

## Commands

Use the following commands inside the Pi CLI interface:

### `/yap <text>`
Speak the provided text aloud.
- **Example**: `/yap Hello, I am running completely offline!`

### `/yap-config`
Opens the interactive TUI configuration menu. 
- *Note: Only available when running in TUI mode.*
- From here, you can:
  1. Select a voice, preview it, and set it active.
  2. Toggle auto-speech on assistant responses.
  3. Adjust playback speed.
  4. Choose ONNX execution provider.
  5. Switch model variant (English vs. Multilingual).

### `/yap-voices`
Lists all available voices for the currently loaded model variant, indicating their ID, name, gender, accent, and which one is active.

### `/yap-voice [<id>]`
Gets or sets the current Kokoro speaker voice ID.
- **Example**: `/yap-voice 3` (Sets voice to `af_sarah` on English model)
- Call without arguments `/yap-voice` to show the active voice ID.

### `/yap-speed [<multiplier>]`
Gets or sets the playback speed multiplier.
- **Example**: `/yap-speed 1.25`
- Call without arguments `/yap-speed` to show the current speed.

### `/yap-auto [on|off]`
Enables or disables auto-speech of assistant responses.
- **Example**: `/yap-auto on`
- Call without arguments `/yap-auto` to toggle the current state.

### `/yap-provider [<provider>]`
Gets or sets the ONNX Runtime execution provider to accelerate inference.
- **Supported Providers**: `cpu`, `cuda`, `vulkan`, `rocm`, `directml`, `opencl`
- **Example**: `/yap-provider vulkan`
- Call without arguments `/yap-provider` to show the current provider.

---

## Global Shortcuts

- **`Ctrl+S`**: Instantly stop/abort ongoing TTS playback.

---

## Configuration

Settings are persisted in `~/.config/pi-yapper/yapper.json`.

```json
{
  "ttsModelType": "kokoro-en",
  "speakerId": 0,
  "speed": 1.0,
  "modelsDir": "~/.pi/models",
  "autoYap": false,
  "provider": "cpu"
}
```

### Configuration Options:
- **`ttsModelType`**: Model variant to use. Supported options:
  - `kokoro-en` (Default English, 11 voices)
  - `kokoro-multi-lang-v1_0` (Multilingual v1.0, 53 voices)
  - `kokoro-multi-lang-v1_1` (Multilingual v1.1, 103 voices)
- **`speakerId`**: Speaker index within the model (starts at `0`).
- **`speed`**: Speed multiplier (positive float, e.g., `1.0`).
- **`modelsDir`**: Directory where downloaded model directories are stored. Supports `~/` expansion (default is `~/.pi/models`).
- **`autoYap`**: Boolean flag to auto-speak assistant responses.
- **`provider`**: Hardware execution provider.

---

## Development

Check, format, and test the extension:

```bash
# Check formatting and types
pnpm run check

# Format source files
pnpm run format

# Run unit tests
pnpm test
```
