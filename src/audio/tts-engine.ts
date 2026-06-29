/**
 * tts-engine — thin typed wrapper around sherpa-onnx-node's OfflineTts.
 *
 * Configures the Kokoro model and generates raw Float32Array PCM samples
 * at the model's native sample rate (24 kHz).
 *
 * @module tts-engine
 */

import type { TtsModelPaths } from "./model-download.js";

const DEFAULT_NUM_THREADS = 2;
const DEFAULT_PROVIDER = "cpu";

/**
 * Configuration options for the TTS engine.
 */
export interface TtsEngineConfig {
	/** Paths to the Kokoro model files */
	readonly paths: TtsModelPaths;
	/** Speaker index within the model. Default: 0 */
	readonly speakerId?: number;
	/** Playback speed multiplier. Default: 1.0 */
	readonly speed?: number;
	/** Number of CPU threads to allocate for inference. Default: 2 */
	readonly numThreads?: number;
	/** Execution provider (e.g. "cpu", "cuda"). Default: "cpu" */
	readonly provider?: string;
}

/**
 * The initialized TTS Engine instance.
 */
export interface TtsEngine {
	/**
	 * Synthesize text into raw Float32 mono PCM samples.
	 *
	 * @param text The text to read aloud.
	 * @returns The raw audio samples and sample rate.
	 */
	speak(text: string): Promise<{ readonly samples: Float32Array; readonly sampleRate: number }>;
	/**
	 * Release resources. Currently a no-op as the native handle is GC-managed.
	 */
	release(): void;
}

/**
 * Create a new TTS Engine instance.
 *
 * @param config Configuration options.
 * @returns The initialized TTS Engine.
 */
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

/**
 * Load the sherpa-onnx-node namespace, handling ESM/CJS interop.
 *
 * @returns The OfflineTts constructor from the namespace.
 */
async function loadSherpaNamespace(): Promise<{ OfflineTts: typeof import("sherpa-onnx-node").OfflineTts }> {
	const mod = (await import("sherpa-onnx-node")) as Record<string, unknown> & {
		default?: Record<string, unknown>;
	};
	return (mod.default ?? mod) as { OfflineTts: typeof import("sherpa-onnx-node").OfflineTts };
}
