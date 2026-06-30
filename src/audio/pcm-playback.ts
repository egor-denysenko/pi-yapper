/**
 * pcm-playback — Playback of raw PCM float32 samples by converting to
 * 16-bit signed integer and piping to the system's `aplay` command.
 *
 * @module pcm-playback
 */

import { spawn, spawnSync } from "node:child_process";
import { Readable } from "node:stream";

let activePlaybackProcess: ReturnType<typeof spawn> | null = null;

function getPlayerCommand(): { cmd: string; args: (rate: number) => string[] } {
	if (spawnSync("command", ["-v", "aplay"]).status === 0) {
		return { cmd: "aplay", args: (rate) => ["-f", "S16_LE", "-r", String(rate), "-c", "1", "-t", "raw", "-q"] };
	}
	if (spawnSync("command", ["-v", "paplay"]).status === 0) {
		return { cmd: "paplay", args: (rate) => ["--raw", "--channels=1", `--rate=${rate}`, "--format=s16le"] };
	}
	if (spawnSync("command", ["-v", "play"]).status === 0) {
		return {
			cmd: "play",
			args: (rate) => ["-t", "raw", "-r", String(rate), "-e", "signed", "-b", "16", "-c", "1", "-"],
		};
	}
	if (spawnSync("command", ["-v", "ffplay"]).status === 0) {
		return {
			cmd: "ffplay",
			args: (rate) => [
				"-f",
				"s16le",
				"-ar",
				String(rate),
				"-ac",
				"1",
				"-i",
				"-",
				"-nodisp",
				"-autoexit",
				"-loglevel",
				"quiet",
			],
		};
	}
	// Fallback to aplay and hope for the best
	return { cmd: "aplay", args: (rate) => ["-f", "S16_LE", "-r", String(rate), "-c", "1", "-t", "raw", "-q"] };
}

let playerCommandCache: { cmd: string; args: (rate: number) => string[] } | null = null;

/**
 * Forcefully terminate any active audio playback.
 */
export function stopPlayback(): void {
	if (activePlaybackProcess) {
		activePlaybackProcess.kill();
		activePlaybackProcess = null;
	}
}

/**
 * Play raw PCM float32 samples through the system speaker using `aplay` (ALSA) or fallback players.
 *
 * @param samples Raw Float32 mono audio samples (values in range -1.0 to 1.0).
 * @param sampleRate The audio sample rate (e.g. 24000).
 * @param signal Optional AbortSignal to cancel playback.
 * @returns A promise that resolves when playback completes or is aborted.
 */
export async function playPcm(samples: Float32Array, sampleRate: number, signal?: AbortSignal): Promise<void> {
	const int16 = float32ToInt16(samples);
	const buffer = Buffer.from(int16.buffer, int16.byteOffset, int16.byteLength);

	if (!playerCommandCache) {
		playerCommandCache = getPlayerCommand();
	}
	const cmd = playerCommandCache.cmd;
	const args = playerCommandCache.args(sampleRate);

	return new Promise<void>((resolve, reject) => {
		const proc = spawn(cmd, args, { stdio: ["pipe", "ignore", "ignore"] });

		activePlaybackProcess = proc;

		const onAbort = () => {
			proc.kill();
		};

		signal?.addEventListener("abort", onAbort, { once: true });

		proc.on("close", (code) => {
			signal?.removeEventListener("abort", onAbort);
			if (activePlaybackProcess === proc) {
				activePlaybackProcess = null;
			}
			if (code === 0 || proc.killed) {
				resolve();
			} else {
				reject(new Error(`aplay exited with code ${code}`));
			}
		});

		proc.on("error", (err) => {
			signal?.removeEventListener("abort", onAbort);
			if (activePlaybackProcess === proc) {
				activePlaybackProcess = null;
			}
			reject(err);
		});

		const readable = Readable.from(buffer);
		readable.pipe(proc.stdin);
	});
}

/**
 * Convert Float32Array PCM samples (-1.0 to 1.0) to Int16Array PCM samples.
 * Clips values exceeding the target range to avoid overflow artifacts.
 *
 * @param samples The input Float32Array samples.
 * @returns The converted Int16Array samples.
 */
export function float32ToInt16(samples: Float32Array): Int16Array {
	const out = new Int16Array(samples.length);
	for (let i = 0; i < samples.length; i++) {
		const s = Math.max(-1, Math.min(1, samples[i]));
		out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
	}
	return out;
}
