/**
 * yap-command — Registers and handles the `/yap` extension command.
 *
 * Checks/downloads the Kokoro TTS model, instantiates the TTS engine,
 * synthesizes the input text, and plays the resulting audio.
 *
 * @module yap-command
 */

import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import {
	ModelInstallError,
	assertModelIntact,
	ensureModelDownloaded,
	getModelPaths,
	isModelDownloaded,
	removeModelInstall,
} from "../audio/model-download.js";
import { playPcm, stopPlayback } from "../audio/pcm-playback.js";
import { type TtsEngine, createTtsEngine } from "../audio/tts-engine.js";
import { loadYapperConfig } from "../config/yapper-config.js";

export const YAP_COMMAND_NAME = "yap";

/**
 * Register the /yap command with Pi.
 *
 * @param pi The Pi extension API surface.
 */
let exitListenersRegistered = false;

export function registerYapCommand(pi: ExtensionAPI): void {
	pi.registerCommand(YAP_COMMAND_NAME, {
		description: "Speak text aloud — local TTS, no cloud",
		handler: (args: string, ctx: ExtensionCommandContext) => handleYapCommand(args, ctx),
	});

	pi.on("session_start", async (event, ctx) => {
		if (event.reason === "startup" || event.reason === "reload") {
			if (!isModelDownloaded()) {
				try {
					ctx.ui.setStatus(YAP_COMMAND_NAME, "Downloading Kokoro TTS model…");
					await ensureModelDownloaded((p) => {
						if (p.phase === "downloading") {
							const percent = p.percent;
							let progressText = "";
							if (percent === undefined) {
								const mb = p.bytesReceived ? (p.bytesReceived / 1024 / 1024).toFixed(1) : "0.0";
								progressText = `Downloading Kokoro model: ${mb} MB`;
							} else {
								const width = 15;
								const completed = Math.round((percent / 100) * width);
								const remaining = width - completed;
								const bar = "█".repeat(completed) + "░".repeat(remaining);
								progressText = `Downloading Kokoro model: [${bar}] ${percent}%`;
							}
							ctx.ui.setStatus(YAP_COMMAND_NAME, progressText);
						} else {
							ctx.ui.setStatus(YAP_COMMAND_NAME, p.message);
						}
					});
				} catch {
					ctx.ui.notify("Failed to download Kokoro TTS model at startup.", "error");
				} finally {
					ctx.ui.setStatus(YAP_COMMAND_NAME, undefined);
				}
			}
		}
	});

	pi.on("session_shutdown", () => {
		stopPlayback();
	});

	if (!exitListenersRegistered) {
		process.on("exit", stopPlayback);
		process.on("SIGINT", stopPlayback);
		process.on("SIGTERM", stopPlayback);
		exitListenersRegistered = true;
	}
}

/**
 * Internal command handler for /yap.
 *
 * @param text The text to speak.
 * @param ctx The command context from Pi.
 */
async function handleYapCommand(text: string, ctx: ExtensionCommandContext): Promise<void> {
	const textToSpeak = text.trim();
	if (!textToSpeak) {
		ctx.ui.notify("No text provided. Usage: /yap <text to speak>", "error");
		return;
	}

	// ── 1. Ensure model is downloaded ──────────────────────────────────────
	if (!isModelDownloaded()) {
		try {
			ctx.ui.setStatus(YAP_COMMAND_NAME, "Downloading Kokoro TTS model…");
			await ensureModelDownloaded((p) => {
				if (p.message) {
					ctx.ui.setStatus(YAP_COMMAND_NAME, p.message);
				}
			});
		} catch (e) {
			const msg = e instanceof ModelInstallError ? downloadErrorMessage(e.stage) : "Failed to load TTS engine.";
			ctx.ui.notify(msg, "error");
			return;
		}
	}

	// ── 2. Verify model integrity ──────────────────────────────────────────
	try {
		assertModelIntact();
	} catch {
		removeModelInstall();
		ctx.ui.notify("TTS model files were removed or corrupted. They will be redownloaded on next launch.", "error");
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

	// ── 4. Synthesize & play sentence-by-sentence ──────────────────────────
	try {
		const sentences = splitIntoSentences(textToSpeak);
		ctx.ui.setStatus(YAP_COMMAND_NAME, "Speaking…");
		for (const sentence of sentences) {
			if (ctx.signal?.aborted) {
				break;
			}
			const audio = await engine.speak(sentence);
			await playPcm(audio.samples, audio.sampleRate, ctx.signal);
		}
	} catch {
		ctx.ui.notify("Audio playback failed. Check that an audio output device is available.", "error");
	} finally {
		engine.release();
		ctx.ui.setStatus(YAP_COMMAND_NAME, undefined);
	}
}

/**
 * Maps a ModelInstallStage to a human-friendly error message.
 *
 * @param stage The model install stage.
 * @returns The user-facing error message.
 */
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

/**
 * Splits a text into smaller segments/sentences to avoid blocking the event loop
 * and allow progressive speech playback.
 *
 * @param text The input text to split.
 * @returns An array of sentence strings.
 */
export function splitIntoSentences(text: string): string[] {
	// Split by sentence-ending punctuation (., !, ?, ;, and newlines)
	const segments = text.split(/([.!?;\n]+)/);
	const results: string[] = [];
	let current = "";

	for (const seg of segments) {
		if (!seg) continue;

		if (seg.match(/^[.!?;\n]+$/)) {
			current += seg;
			if (current.trim()) {
				results.push(current.trim());
			}
			current = "";
		} else {
			if (current) {
				results.push(current.trim());
				current = "";
			}
			current = seg;
		}
	}
	if (current.trim()) {
		results.push(current.trim());
	}

	const finalResults: string[] = [];
	for (const sentence of results) {
		if (sentence.length > 200) {
			finalResults.push(...splitLongSentence(sentence, 200));
		} else {
			finalResults.push(sentence);
		}
	}

	return finalResults.filter((s) => s.length > 0);
}

/**
 * Splits a long sentence segment at punctuation boundaries (commas, colons).
 *
 * @param text The long sentence segment.
 * @param maxLength Maximum characters per split.
 * @returns Sub-sentence chunks.
 */
function splitLongSentence(text: string, maxLength: number): string[] {
	const parts = text.split(/([,，:]+)/);
	const results: string[] = [];
	let current = "";

	for (const part of parts) {
		if (!part) continue;

		if (part.match(/^[,，:]+$/)) {
			current += part;
			if (current.length > maxLength) {
				results.push(...splitByWords(current, maxLength));
			} else {
				results.push(current);
			}
			current = "";
		} else {
			if (current) {
				if (current.length > maxLength) {
					results.push(...splitByWords(current, maxLength));
				} else {
					results.push(current);
				}
				current = "";
			}
			current = part;
		}
	}
	if (current) {
		if (current.length > maxLength) {
			results.push(...splitByWords(current, maxLength));
		} else {
			results.push(current);
		}
	}
	return results;
}

/**
 * Splits a word string at space boundaries into chunks less than maxLength.
 *
 * @param text Word string.
 * @param maxLength Maximum characters per chunk.
 * @returns Word chunks.
 */
function splitByWords(text: string, maxLength: number): string[] {
	const words = text.split(/\s+/);
	const chunks: string[] = [];
	let currentChunk = "";

	for (const word of words) {
		if (`${currentChunk} ${word}`.trim().length > maxLength) {
			if (currentChunk.trim()) {
				chunks.push(currentChunk.trim());
			}
			currentChunk = word;
		} else {
			currentChunk = currentChunk ? `${currentChunk} ${word}` : word;
		}
	}
	if (currentChunk.trim()) {
		chunks.push(currentChunk.trim());
	}
	return chunks;
}
