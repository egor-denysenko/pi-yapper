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
import { playPcm } from "../audio/pcm-playback.js";
import { type TtsEngine, createTtsEngine } from "../audio/tts-engine.js";
import { loadYapperConfig } from "../config/yapper-config.js";

export const YAP_COMMAND_NAME = "yap";

/**
 * Register the /yap command with Pi.
 *
 * @param pi The Pi extension API surface.
 */
export function registerYapCommand(pi: ExtensionAPI): void {
	pi.registerCommand(YAP_COMMAND_NAME, {
		description: "Speak text aloud — local TTS, no cloud",
		handler: (args: string, ctx: ExtensionCommandContext) => handleYapCommand(args, ctx),
	});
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

	// ── 4. Synthesize & play ───────────────────────────────────────────────
	try {
		ctx.ui.setStatus(YAP_COMMAND_NAME, "Speaking…");
		const audio = await engine.speak(textToSpeak);
		await playPcm(audio.samples, audio.sampleRate);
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
