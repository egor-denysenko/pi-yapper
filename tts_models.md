# TTS Model Analysis for a New Pi Extension (`rpiv-speak`)

## Executive Summary

Your existing `rpiv-voice` extension already depends on `sherpa-onnx-node`. The most frictionless path for a new TTS extension is to **reuse that same `sherpa-onnx-node` dependency** and its `OfflineTts` API, which natively supports three TTS model architectures: **Kokoro**, **VITS/Piper**, and **Matcha-TTS**.

> [!IMPORTANT]
> **Top Recommendation: Kokoro-82M** — It is the best-in-class model for this use case: highest naturalness for its size, Apache 2.0 licensed, first-class `sherpa-onnx-node` support, and trivially easy to configure (same pattern as Whisper downloads).

---

## Candidate Models — Deep Dive

### 1. 🏆 Kokoro-82M (Recommended)

| Property | Detail |
| :--- | :--- |
| **Architecture** | StyleTTS 2 variant (decoder-only, flow-based) |
| **Parameters** | 82M |
| **Download Size** | ~345 MB (English archive `kokoro-en-v0_19.tar.bz2`) |
| **On-Disk** | ~350 MB extracted (`model.onnx` + `voices.bin` + `tokens.txt` + `espeak-ng-data/`) |
| **Sample Rate** | 24 kHz |
| **License** | **Apache 2.0** (fully permissive, commercial OK) |
| **sherpa-onnx support** | First-class, dedicated `kokoro` config key in `OfflineTts` |
| **Speakers** | 11 English voices (EN model), 53–103 voices (multi-lang models) |
| **Languages** | English (primary), Chinese+English (multi-lang models), expanding |

#### Why It Wins

- **Quality:** Widely regarded as the best open-weight TTS model per parameter. In blind listening tests it consistently outperforms models 10× its size. Natural prosody, rhythm, and intonation — not "robotic."
- **Speed:** Real-time or better on any modern CPU (RTF ~0.4–0.5). No GPU required.
- **Integration Ease:** `sherpa-onnx-node` has a dedicated `kokoro` config key. The setup is nearly identical to how Whisper models are loaded — download an archive, extract, point config at the files.
- **License:** Apache 2.0 — no GPL compliance concerns for the monorepo.

#### File Structure (After Extraction)

```
~/.pi/models/kokoro-en/
├── model.onnx          # Main ONNX model (~300 MB)
├── voices.bin          # Speaker embeddings
├── tokens.txt          # Token vocabulary
└── espeak-ng-data/     # Bundled phonemizer data (self-contained)
```

#### Node.js API Pattern

```typescript
import sherpa from "sherpa-onnx-node";

const tts = sherpa.createOfflineTts({
  model: {
    kokoro: {
      model:   "/path/to/model.onnx",
      voices:  "/path/to/voices.bin",
      tokens:  "/path/to/tokens.txt",
      dataDir: "/path/to/espeak-ng-data",
    },
    numThreads: 2,
    provider: "cpu",
  },
});

const audio = tts.generate({
  text: "Hello from Pi!",
  sid: 0,     // speaker index
  speed: 1.0, // playback speed multiplier
});
// audio.samples: Float32Array, audio.sampleRate: 24000
```

#### Available Variants on GitHub Releases

| Archive | Languages | Speakers | Notes |
| :--- | :--- | :--- | :--- |
| `kokoro-en-v0_19.tar.bz2` | English | 11 | Best quality for English-only use |
| `kokoro-multi-lang-v1_0.tar.bz2` | Chinese + English | 53 | Requires extra lexicon files |
| `kokoro-multi-lang-v1_1.tar.bz2` | Chinese + English | 103 | Latest, broadest speaker set |

---

### 2. Piper TTS (VITS Architecture)

| Property | Detail |
| :--- | :--- |
| **Architecture** | VITS / VITS2 |
| **Parameters** | Varies per voice (typically 15–80M) |
| **Download Size** | 15–100 MB per voice model |
| **Sample Rate** | 16–22 kHz (varies) |
| **License** | **GPL-3.0** (copyleft — affects distribution) |
| **sherpa-onnx support** | First-class, dedicated `vits` config key in `OfflineTts` |
| **Speakers** | Hundreds of pre-trained voices |
| **Languages** | **35+ languages** — widest language coverage of any offline TTS |

#### Strengths

- **Language Coverage:** Unmatched. If you need Ukrainian, Arabic, Swahili, or Catalan TTS, Piper likely has a voice. This is its killer feature.
- **Speed:** The fastest of all candidates. RTF < 0.01 on modern CPUs (a 10-second clip generates in ~80 ms). Near-instant.
- **Tiny Footprint:** Individual voice files are often under 50 MB. Perfect for resource-constrained devices.

#### Weaknesses

- **Quality:** Mid-range. Voices are clear and functional but noticeably more "synthetic" than Kokoro. Acceptable for notifications/alerts, less ideal for long-form narration.
- **License:** GPL-3.0. This could create compliance obligations if `rpiv-speak` ships Piper model files bundled in the npm package. Dynamic downloading (like Whisper) mitigates this, but legal review is recommended.
- **Quality Tiers:** Models come in `x_low`, `low`, `medium`, `high` qualities. Only `medium`/`high` sound good; `low` can sound quite poor.

#### File Structure (After Extraction)

```
~/.pi/models/piper-en-us-amy/
├── en_US-amy-medium.onnx       # Voice model
├── en_US-amy-medium.onnx.json  # Config metadata
└── espeak-ng-data/             # Shared phonemizer
```

---

### 3. Matcha-TTS

| Property | Detail |
| :--- | :--- |
| **Architecture** | Conditional Flow Matching + HiFi-GAN vocoder |
| **Parameters** | Varies (~20–60M) |
| **Download Size** | ~50–100 MB per voice |
| **License** | MIT / Apache 2.0 (varies by voice) |
| **sherpa-onnx support** | First-class, dedicated `matcha` config key |
| **Languages** | English, Chinese, limited others |

#### Strengths

- **Modern Architecture:** Flow-matching produces clearer, more expressive speech than vanilla VITS.
- **Speed:** Very fast, sits between Piper and Kokoro in benchmarks.

#### Weaknesses

- **Fewer Pre-Trained Voices:** Much smaller catalogue compared to Piper or Kokoro.
- **Two-Stage Pipeline:** Requires a separate vocoder (HiFi-GAN) ONNX file alongside the main model, adding config complexity.
- **Less Community Momentum:** Not as widely adopted or tested as Kokoro or Piper.

---

### 4. Orpheus TTS (3B)

| Property | Detail |
| :--- | :--- |
| **Architecture** | Llama-3 based Speech-LLM |
| **Parameters** | **3 billion** |
| **Download Size** | ~2–6 GB (depending on quantization) |
| **License** | Apache 2.0 |
| **sherpa-onnx support** | ❌ **Not supported** — requires llama.cpp / vLLM |
| **Languages** | English |

#### Strengths

- **Expressiveness:** The most human-like, emotionally nuanced TTS available in the open-source space. Handles laughter, sighs, emphasis, and conversational tone naturally.

#### Why It's Disqualified

- **No `sherpa-onnx` support.** Would require an entirely separate runtime (`llama.cpp`, GGUF weights, a separate FastAPI server). This breaks the "easy as Whisper" requirement completely.
- **Resource-heavy.** 8 GB+ RAM minimum. Unusable on low-end hardware.
- **Slow on CPU.** RTF > 1.0 without GPU acceleration — speech generates slower than real-time.

---

### 5. F5-TTS

| Property | Detail |
| :--- | :--- |
| **Architecture** | Diffusion Transformer (DiT) with flow matching |
| **Parameters** | ~300M |
| **License** | CC-BY-NC (non-commercial) |
| **sherpa-onnx support** | ❌ Partial / experimental |

#### Why It's Disqualified

- **Non-commercial license** makes it unsuitable for a library published to npm.
- Primary strength is zero-shot voice cloning, which is not relevant for a coding-assistant TTS extension.

---

## Head-to-Head Comparison Matrix

| Criterion | Kokoro-82M | Piper (VITS) | Matcha-TTS | Orpheus 3B | F5-TTS |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Voice Quality** | ⭐⭐⭐⭐⭐ | ⭐⭐⭐ | ⭐⭐⭐⭐ | ⭐⭐⭐⭐⭐ | ⭐⭐⭐⭐⭐ |
| **Speed (CPU)** | ⭐⭐⭐⭐ | ⭐⭐⭐⭐⭐ | ⭐⭐⭐⭐ | ⭐⭐ | ⭐⭐⭐ |
| **Model Size** | ⭐⭐⭐⭐ | ⭐⭐⭐⭐⭐ | ⭐⭐⭐⭐ | ⭐ | ⭐⭐⭐ |
| **Language Coverage** | ⭐⭐⭐ | ⭐⭐⭐⭐⭐ | ⭐⭐ | ⭐⭐ | ⭐⭐ |
| **sherpa-onnx-node** | ✅ Native | ✅ Native | ✅ Native | ❌ | ❌ |
| **License** | Apache 2.0 ✅ | GPL-3.0 ⚠️ | Apache 2.0 ✅ | Apache 2.0 ✅ | CC-BY-NC ❌ |
| **Ease of Setup** | ⭐⭐⭐⭐⭐ | ⭐⭐⭐⭐ | ⭐⭐⭐ | ⭐ | ⭐⭐ |
| **Pre-Trained Voices** | 11–103 | Hundreds | ~10 | ~1 | ~1 |

---

## Recommended Architecture for `rpiv-speak`

Given that:
- `rpiv-voice` already depends on `sherpa-onnx-node` (^1.13.0)
- The monorepo uses `rpiv-config` for JSON configuration at `~/.config/`
- The download pattern (fetch archive → extract → sentinel → verify) is proven in `model-download.ts`

The implementation would mirror `rpiv-voice` almost exactly:

```mermaid
graph TD
    A["~/.config/rpiv-speak/speak.json"] -->|reads| B["speak-config.ts"]
    B -->|ttsModelType: 'kokoro-en'| C["tts-model-download.ts"]
    C -->|fetches from GitHub| D["~/.pi/models/kokoro-en/"]
    D -->|model.onnx, voices.bin, tokens.txt| E["tts-engine.ts"]
    E -->|sherpa-onnx-node OfflineTts| F["Audio PCM output"]
    F -->|speaker/pipe| G["Audio playback"]
```

### Configuration File (`~/.config/rpiv-speak/speak.json`)

```json
{
  "ttsModelType": "kokoro-en",
  "speakerId": 0,
  "speed": 1.0
}
```

### Why Kokoro Is "As Easy As Whisper"

| Aspect | Whisper (STT, current) | Kokoro (TTS, proposed) |
| :--- | :--- | :--- |
| Runtime | `sherpa-onnx-node` | `sherpa-onnx-node` (same dep!) |
| Config pattern | `loadVoiceConfig()` | `loadSpeakConfig()` (identical) |
| Download source | `github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/` | `github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/` |
| Archive format | `.tar.bz2`, strip-1 | `.tar.bz2`, strip-1 |
| Sentinel file | `.download-complete` | `.download-complete` |
| Model selection | `whisperModelType: "base"` | `ttsModelType: "kokoro-en"` |

> [!TIP]
> **Stretch goal:** You could optionally support Piper as a secondary engine for users who need one of Piper's 35+ languages that Kokoro doesn't cover, using the same configurable pattern (`ttsModelType: "piper-en-us-amy-medium"`). The `sherpa-onnx-node` API handles both through different config keys (`kokoro` vs `vits`), so the engine abstraction would be thin.
