/**
 * tts-engine — thin typed wrapper around sherpa-onnx-node's OfflineTts.
 *
 * Configures the Kokoro model and generates raw Float32Array PCM samples
 * at the model's native sample rate (24 kHz).
 *
 * @module tts-engine
 */

import { fileURLToPath } from "node:url";
import { Worker, isMainThread, parentPort } from "node:worker_threads";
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

if (!isMainThread && parentPort) {
	// biome-ignore lint/suspicious/noExplicitAny: Native handles
	let ttsInstance: any = null;
	let config: TtsEngineConfig | null = null;

	// biome-ignore lint/suspicious/noExplicitAny: Worker messaging
	parentPort.on("message", async (msg: any) => {
		try {
			if (msg.type === "init") {
				config = msg.config;
				const ns = await loadSherpaNamespace();
				ttsInstance = new ns.OfflineTts({
					model: {
						kokoro: {
							model: config?.paths.modelPath,
							voices: config?.paths.voicesPath,
							tokens: config?.paths.tokensPath,
							dataDir: config?.paths.dataDirPath,
						},
						numThreads: config?.numThreads ?? DEFAULT_NUM_THREADS,
						provider: config?.provider ?? DEFAULT_PROVIDER,
					},
				});
				parentPort?.postMessage({ id: msg.id, type: "init_done" });
			} else if (msg.type === "speak") {
				if (!ttsInstance || !config) throw new Error("TTS Engine not initialized in worker");
				const audio = ttsInstance.generate({
					text: msg.text,
					sid: config.speakerId ?? 0,
					speed: config.speed ?? 1.0,
				});
				// Copy the samples to a new Float32Array so its underlying ArrayBuffer is transferable
				// sherpa-onnx might return a view into a non-transferable buffer
				const samplesCopy = new Float32Array(audio.samples);
				parentPort?.postMessage(
					{ id: msg.id, type: "speak_done", samples: samplesCopy, sampleRate: audio.sampleRate },
					[samplesCopy.buffer],
				);
			} else if (msg.type === "release") {
				ttsInstance = null;
				parentPort?.postMessage({ id: msg.id, type: "release_done" });
				process.exit(0);
			}
		} catch (err) {
			const error = err instanceof Error ? err.message : String(err);
			parentPort?.postMessage({ id: msg.id, type: "error", error });
		}
	});

	async function loadSherpaNamespace() {
		// biome-ignore lint/suspicious/noExplicitAny: dynamic module
		const mod = (await import("sherpa-onnx-node")) as any;
		return mod.default ?? mod;
	}
}

/**
 * Create a new TTS Engine instance.
 *
 * @param config Configuration options.
 * @returns The initialized TTS Engine.
 */
export async function createTtsEngine(config: TtsEngineConfig): Promise<TtsEngine> {
	if (!isMainThread) throw new Error("createTtsEngine called in worker thread");

	const worker = new Worker(fileURLToPath(import.meta.url));
	let msgIdSeq = 0;
	// biome-ignore lint/suspicious/noExplicitAny: Worker messages use any
	const pending = new Map<number, { resolve: (val: any) => void; reject: (err: any) => void }>();

	worker.on("message", (msg) => {
		const p = pending.get(msg.id);
		if (p) {
			pending.delete(msg.id);
			if (msg.type === "error") {
				p.reject(new Error(msg.error));
			} else {
				p.resolve(msg);
			}
		}
	});

	worker.on("error", (err) => {
		for (const p of pending.values()) {
			p.reject(err);
		}
		pending.clear();
	});

	// biome-ignore lint/suspicious/noExplicitAny: Worker messages use any
	function sendMsg(msg: any): Promise<any> {
		return new Promise((resolve, reject) => {
			const id = ++msgIdSeq;
			pending.set(id, { resolve, reject });
			worker.postMessage({ id, ...msg });
		});
	}

	await sendMsg({ type: "init", config });

	return {
		async speak(text: string) {
			const res = await sendMsg({ type: "speak", text });
			return { samples: res.samples, sampleRate: res.sampleRate };
		},
		release() {
			sendMsg({ type: "release" }).catch(() => {});
			worker.terminate();
		},
	};
}
