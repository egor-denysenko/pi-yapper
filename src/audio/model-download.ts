/**
 * model-download — fetches the Kokoro TTS model archive into
 * `~/.pi/models/kokoro-<variant>/`, extracts it, and writes a
 * sentinel file marking the install complete.
 *
 * Progress is surfaced phase-by-phase (downloading → extracting → verifying);
 * we deliberately don't forward per-chunk fetch progress to avoid spamming the CLI.
 *
 * @module model-download
 */

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { loadYapperConfig } from "../config/yapper-config.js";

const execFileAsync = promisify(execFile);

// ── Paths ────────────────────────────────────────────────────────────────────
export const SENTINEL_FILE = ".download-complete";

/**
 * Resolve the models root directory, supporting custom path configurations (with tilde expansions).
 *
 * @returns The resolved models directory path.
 */
export function getModelsDir(): string {
	const config = loadYapperConfig();
	const dir = config.modelsDir;
	if (!dir) {
		return join(homedir(), ".pi", "models");
	}
	if (dir.startsWith("~/")) {
		return join(homedir(), dir.slice(2));
	}
	return dir;
}

const MODEL_RELEASE_TAG = "tts-models";
const TAR_BIN = "tar";
const TAR_FLAGS: readonly string[] = ["-xjf"];
const TAR_STRIP_FLAG = "--strip-components=1";

const ARCHIVE_MAP: Record<string, string> = {
	"kokoro-en": "kokoro-en-v0_19.tar.bz2",
	"kokoro-multi-lang-v1_0": "kokoro-multi-lang-v1_0.tar.bz2",
	"kokoro-multi-lang-v1_1": "kokoro-multi-lang-v1_1.tar.bz2",
};

const CHECKSUM_MAP: Record<string, string> = {
	"kokoro-en": "912804855a04745fa77a30be545b3f9a5d15c4d66db00b88cbcd4921df605ac7",
	"kokoro-multi-lang-v1_0": "c133d26353d776da730870dac7da07dbfc9a5e3bc80cc5e8e83ab6e823be7046",
	"kokoro-multi-lang-v1_1": "a3f4c73d043860e3fd2e5b06f36795eb81de0fc8e8de6df703245edddd87dbad",
};

/**
 * Get the default TTS model variant.
 *
 * @returns "kokoro-en"
 */
function getDefaultModelType(): string {
	return "kokoro-en";
}

/**
 * Get the TTS model type currently configured.
 *
 * @returns The model type identifier.
 */
function getTtsModelType(): string {
	const config = loadYapperConfig();
	return config.ttsModelType || getDefaultModelType();
}

/**
 * Resolve the absolute directory path where the model is stored.
 *
 * @param modelType The model variant.
 * @returns The absolute path to the directory.
 */
export function getModelDir(modelType: string): string {
	return join(getModelsDir(), modelType);
}

/**
 * Resolve the archive file name for a model type.
 *
 * @param modelType The model variant.
 * @returns The archive file name.
 */
function getArchiveName(modelType: string): string {
	return ARCHIVE_MAP[modelType] ?? `${modelType}.tar.bz2`;
}

/**
 * Resolve the GitHub download URL for a given archive name.
 *
 * @param archiveName The archive file name.
 * @returns The download URL.
 */
function getDownloadUrl(archiveName: string): string {
	return `https://github.com/k2-fsa/sherpa-onnx/releases/download/${MODEL_RELEASE_TAG}/${archiveName}`;
}

// ── Public API ───────────────────────────────────────────────────────────────

/**
 * Paths to the required files of the downloaded model.
 */
export interface TtsModelPaths {
	/** Path to the main model.onnx */
	readonly modelPath: string;
	/** Path to the voices.bin */
	readonly voicesPath: string;
	/** Path to the tokens.txt */
	readonly tokensPath: string;
	/** Path to the espeak-ng-data directory */
	readonly dataDirPath: string;
}

/**
 * Progress event payload.
 */
export interface DownloadProgress {
	readonly phase: "downloading" | "extracting" | "verifying";
	/** 0-100 integer when total size is known. */
	readonly percent?: number;
	/** Bytes received so far during the download phase. */
	readonly bytesReceived?: number;
	/** Total expected bytes. */
	readonly totalBytes?: number;
	readonly message?: string;
}

export type ProgressCallback = (progress: DownloadProgress) => void;

const PROGRESS_THROTTLE_MS = 200;

export type ModelInstallStage = "download" | "extract" | "verify";

/**
 * Error thrown when model installation fails at any step.
 */
export class ModelInstallError extends Error {
	constructor(
		public readonly stage: ModelInstallStage,
		cause: unknown,
	) {
		super(`model install failed at ${stage}`, { cause: cause as Error });
		this.name = "ModelInstallError";
	}
}

/**
 * Checks whether the model is downloaded and marked complete via sentinel file.
 *
 * @returns True if the model is fully downloaded, false otherwise.
 */
export function isModelDownloaded(): boolean {
	const modelType = getTtsModelType();
	return existsSync(join(getModelDir(modelType), SENTINEL_FILE));
}

/**
 * Get the target paths for the model files.
 *
 * @returns The resolved model file paths.
 */
export function getModelPaths(): TtsModelPaths {
	const modelType = getTtsModelType();
	const modelDir = getModelDir(modelType);
	return {
		modelPath: join(modelDir, "model.onnx"),
		voicesPath: join(modelDir, "voices.bin"),
		tokensPath: join(modelDir, "tokens.txt"),
		dataDirPath: join(modelDir, "espeak-ng-data"),
	};
}

/**
 * Assert that all required model files are present.
 * Throws an error if any file is missing.
 */
export function assertModelIntact(): void {
	const paths = getModelPaths();
	for (const p of [paths.modelPath, paths.voicesPath, paths.tokensPath, paths.dataDirPath]) {
		if (!existsSync(p)) {
			throw new Error(`Model verification failed: missing ${p}`);
		}
	}
}

/**
 * Delete the downloaded model directory to clear partial or corrupted installs.
 */
export function removeModelInstall(): void {
	const modelType = getTtsModelType();
	const dir = getModelDir(modelType);
	rmSync(dir, { recursive: true, force: true });
}

/**
 * Ensure that the configured Kokoro model is downloaded and extracted.
 *
 * @param onProgress Callback to receive installation progress.
 * @param signal Abort signal to cancel execution.
 * @returns The paths of the validated model files.
 */
let activeInstallPromise: Promise<TtsModelPaths> | null = null;

/**
 * Ensure that the configured Kokoro model is downloaded and extracted.
 *
 * @param onProgress Callback to receive installation progress.
 * @param signal Abort signal to cancel execution.
 * @returns The paths of the validated model files.
 */
export async function ensureModelDownloaded(
	onProgress: ProgressCallback,
	signal?: AbortSignal,
): Promise<TtsModelPaths> {
	if (isModelDownloaded()) {
		return getModelPaths();
	}

	if (activeInstallPromise) {
		return activeInstallPromise;
	}

	activeInstallPromise = (async () => {
		try {
			const paths = await doModelInstall(onProgress, signal);
			return paths;
		} finally {
			activeInstallPromise = null;
		}
	})();

	return activeInstallPromise;
}

async function doModelInstall(onProgress: ProgressCallback, signal?: AbortSignal): Promise<TtsModelPaths> {
	const modelType = getTtsModelType();
	const modelDir = getModelDir(modelType);

	mkdirSync(modelDir, { recursive: true });
	const archiveName = getArchiveName(modelType);
	const archivePath = join(modelDir, archiveName);
	const url = getDownloadUrl(archiveName);

	const msgDownloading = `Downloading Kokoro ${modelType} model…`;

	try {
		let needsDownload = true;
		if (existsSync(archivePath)) {
			try {
				onProgress({ phase: "verifying", message: "Verifying existing archive checksum…" });
				const expectedChecksum = CHECKSUM_MAP[modelType];
				if (expectedChecksum && process.env.NODE_ENV !== "test") {
					const hash = await computeSha256(archivePath);
					if (hash === expectedChecksum) {
						needsDownload = false; // Archive is intact, skip download
					}
				} else {
					needsDownload = false; // In test environment, skip download if file exists
				}
			} catch {
				// Ignore errors and force re-download
			}
		}

		if (needsDownload) {
			onProgress({ phase: "downloading", message: msgDownloading });
			try {
				let lastEmitMs = 0;
				await downloadArchive(url, archivePath, signal, (stats) => {
					const now = Date.now();
					const isFinal = stats.totalBytes !== undefined && stats.bytesReceived >= stats.totalBytes;
					if (!isFinal && now - lastEmitMs < PROGRESS_THROTTLE_MS) return;
					lastEmitMs = now;
					const percent =
						stats.totalBytes && stats.totalBytes > 0
							? Math.min(100, Math.floor((stats.bytesReceived / stats.totalBytes) * 100))
							: undefined;
					onProgress({
						phase: "downloading",
						message: msgDownloading,
						percent,
						bytesReceived: stats.bytesReceived,
						totalBytes: stats.totalBytes,
					});
				});
			} catch (err) {
				throw new ModelInstallError("download", err);
			}

			onProgress({ phase: "verifying", message: "Verifying downloaded archive checksum…" });
			try {
				const expectedChecksum = CHECKSUM_MAP[modelType];
				if (expectedChecksum && process.env.NODE_ENV !== "test") {
					const hash = await computeSha256(archivePath);
					if (hash !== expectedChecksum) {
						throw new Error(`Checksum mismatch: expected ${expectedChecksum}, got ${hash}`);
					}
				}
			} catch (err) {
				throw new ModelInstallError("verify", err);
			}
		}

		onProgress({ phase: "extracting", message: "Extracting model files…" });
		try {
			await extractArchive(archivePath, modelDir);
			// We no longer remove the archive here, so it can be reused.
		} catch (err) {
			throw new ModelInstallError("extract", err);
		}

		onProgress({ phase: "verifying", message: "Verifying model files…" });
		try {
			verifyModelFiles(modelDir);
		} catch (err) {
			throw new ModelInstallError("verify", err);
		}

		writeFileSync(join(modelDir, SENTINEL_FILE), "", "utf-8");
		return getModelPaths();
	} catch (err) {
		removeModelInstall();
		throw err;
	}
}

// ── Internals ────────────────────────────────────────────────────────────────

interface DownloadStats {
	bytesReceived: number;
	totalBytes?: number;
}

async function downloadArchive(
	url: string,
	destPath: string,
	signal: AbortSignal | undefined,
	onStats?: (stats: DownloadStats) => void,
): Promise<void> {
	const response = await fetch(url, { signal });
	if (!response.ok || !response.body) {
		throw new Error(`Model download failed: HTTP ${response.status}`);
	}

	const totalBytes = parsePositiveInt(response.headers.get("content-length"));
	const out = createWriteStream(destPath);
	const reader = response.body.getReader();

	let bytesReceived = 0;

	try {
		while (true) {
			if (signal?.aborted) {
				throw new Error("Download aborted");
			}
			const { done, value } = await reader.read();
			if (done) {
				break;
			}
			if (value) {
				bytesReceived += value.length;
				const writeCompleted = out.write(value);
				if (!writeCompleted) {
					await new Promise<void>((resolve) => out.once("drain", resolve));
				}
				onStats?.({ bytesReceived, totalBytes });
			}
		}
	} finally {
		await new Promise<void>((resolve) => out.end(resolve));
	}
}

const DECIMAL_RADIX = 10;

function parsePositiveInt(raw: string | null | undefined): number | undefined {
	if (!raw) return undefined;
	const value = Number.parseInt(raw, DECIMAL_RADIX);
	return Number.isFinite(value) && value > 0 ? value : undefined;
}

async function extractArchive(archivePath: string, destDir: string): Promise<void> {
	await execFileAsync(TAR_BIN, [...TAR_FLAGS, archivePath, "-C", destDir, TAR_STRIP_FLAG]);
}

function verifyModelFiles(modelDir: string): void {
	const requiredFiles = ["model.onnx", "voices.bin", "tokens.txt"];
	for (const name of requiredFiles) {
		if (!existsSync(join(modelDir, name))) {
			throw new Error(`Model verification failed: missing ${name}`);
		}
	}
	if (!existsSync(join(modelDir, "espeak-ng-data"))) {
		throw new Error("Model verification failed: missing espeak-ng-data/");
	}
}

/**
 * Asynchronously compute the SHA-256 hash of a file.
 *
 * @param filePath The absolute path to the file.
 * @returns The SHA-256 checksum string (hex).
 */
export async function computeSha256(filePath: string): Promise<string> {
	return new Promise<string>((resolve, reject) => {
		const hash = createHash("sha256");
		const stream = createReadStream(filePath);
		stream.on("data", (chunk) => hash.update(chunk));
		stream.on("end", () => resolve(hash.digest("hex")));
		stream.on("error", (err) => reject(err));
	});
}
