/**
 * Ambient type declarations for sherpa-onnx-node TTS.
 * Mirrors nodejs-addon-examples/test-offline-tts-kokoro-en.js from k2-fsa/sherpa-onnx.
 *
 * @module sherpa-onnx-tts.d
 */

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
