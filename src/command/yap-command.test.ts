/**
 * Tests for yap-command.ts.
 *
 * @module yap-command.test
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
	const ensureModelDownloaded = vi.fn();
	const isModelDownloaded = vi.fn(() => true);
	const assertModelIntact = vi.fn();
	const removeModelInstall = vi.fn();
	const getModelPaths = vi.fn(() => ({
		modelPath: "/m/model.onnx",
		voicesPath: "/m/voices.bin",
		tokensPath: "/m/tokens.txt",
		dataDirPath: "/m/espeak-ng-data",
	}));
	class ModelInstallError extends Error {
		constructor(public readonly stage: "download" | "extract" | "verify") {
			super(`install failed: ${stage}`);
			this.name = "ModelInstallError";
		}
	}

	const ttsEngineRelease = vi.fn();
	const ttsEngineSpeak = vi.fn(async () => ({
		samples: new Float32Array([0.1, -0.1]),
		sampleRate: 24000,
	}));
	const createTtsEngine = vi.fn(async () => ({
		speak: ttsEngineSpeak,
		release: ttsEngineRelease,
	}));

	const playPcm = vi.fn(async () => {});
	const stopPlayback = vi.fn();

	const loadYapperConfig = vi.fn(() => ({
		speakerId: 0,
		speed: 1.0,
	}));

	return {
		ensureModelDownloaded,
		isModelDownloaded,
		assertModelIntact,
		removeModelInstall,
		getModelPaths,
		ModelInstallError,
		ttsEngineRelease,
		ttsEngineSpeak,
		createTtsEngine,
		playPcm,
		stopPlayback,
		loadYapperConfig,
	};
});

// vi.mock calls must be ABOVE all imports in test files (vitest hoisting)
vi.mock("../audio/model-download.js", () => ({
	ensureModelDownloaded: mocks.ensureModelDownloaded,
	isModelDownloaded: mocks.isModelDownloaded,
	assertModelIntact: mocks.assertModelIntact,
	removeModelInstall: mocks.removeModelInstall,
	getModelPaths: mocks.getModelPaths,
	ModelInstallError: mocks.ModelInstallError,
}));

vi.mock("../audio/tts-engine.js", () => ({
	createTtsEngine: mocks.createTtsEngine,
}));

vi.mock("../audio/pcm-playback.js", () => ({
	playPcm: mocks.playPcm,
	stopPlayback: mocks.stopPlayback,
}));

vi.mock("../config/yapper-config.js", () => ({
	loadYapperConfig: mocks.loadYapperConfig,
}));

const {
	ensureModelDownloaded,
	isModelDownloaded,
	assertModelIntact,
	removeModelInstall,
	getModelPaths,
	ModelInstallError,
	ttsEngineRelease,
	ttsEngineSpeak,
	createTtsEngine,
	playPcm,
	loadYapperConfig,
} = mocks;

import type {
	ExtensionAPI,
	ExtensionCommandContext,
	ExtensionContext,
	SessionStartEvent,
} from "@earendil-works/pi-coding-agent";
import type { TtsModelPaths } from "../audio/model-download.js";
import {
	YAP_COMMAND_NAME,
	getMessageText,
	registerYapCommand,
	splitIntoSentences,
	stripThinkingBlocks,
} from "./yap-command.js";

// Helper to capture registerCommand registration
type Handler = (args: string, ctx: ExtensionCommandContext) => Promise<void>;

function captureHandler(): {
	handler: Handler;
	registerCommand: ReturnType<typeof vi.fn>;
	on: ReturnType<typeof vi.fn>;
} {
	let handler: Handler | undefined;
	const registerCommand = vi.fn((_n: string, spec: { handler: Handler }) => {
		handler = spec.handler;
	});
	const mockPi = {
		registerCommand,
		registerShortcut: vi.fn(),
		on: vi.fn(),
	} as unknown as ExtensionAPI;
	registerYapCommand(mockPi);
	if (!handler) {
		throw new Error("Handler not registered");
	}
	return { handler, registerCommand, on: mockPi.on };
}

function makeCtx() {
	const notify = vi.fn();
	const setStatus = vi.fn();
	const ctx = {
		ui: {
			notify,
			setStatus,
		},
	};
	return { ctx, notify, setStatus };
}

describe("yap-command", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		isModelDownloaded.mockReturnValue(true);
	});

	describe("YAP_COMMAND_NAME", () => {
		it("should export 'yap'", () => {
			expect(YAP_COMMAND_NAME).toBe("yap");
		});
	});

	describe("registerYapCommand", () => {
		it("should register command yap with description and handler", () => {
			const { registerCommand } = captureHandler();
			expect(registerCommand).toHaveBeenCalledOnce();
			expect(registerCommand.mock.calls[0][0]).toBe("yap");
			expect(registerCommand.mock.calls[0][1]).toHaveProperty("description");
		});
	});

	describe("handleYapCommand - parameter validation", () => {
		it("should notify error when text is empty", async () => {
			const { handler } = captureHandler();
			const { ctx, notify } = makeCtx();

			await handler("   ", ctx);
			expect(notify).toHaveBeenCalledWith("No text provided. Usage: /yap <text to speak>", "error");
			expect(createTtsEngine).not.toHaveBeenCalled();
		});
	});

	describe("handleYapCommand - model download checks", () => {
		it("should skip download when model is already downloaded", async () => {
			const { handler } = captureHandler();
			const { ctx } = makeCtx();

			await handler("hello", ctx);
			expect(ensureModelDownloaded).not.toHaveBeenCalled();
			expect(createTtsEngine).toHaveBeenCalled();
		});

		it("should download model when model is missing", async () => {
			isModelDownloaded.mockReturnValue(false);
			ensureModelDownloaded.mockImplementation(async (onProgress) => {
				onProgress({ phase: "downloading", message: "Downloading..." });
				return {} as unknown as TtsModelPaths;
			});

			const { handler } = captureHandler();
			const { ctx, setStatus } = makeCtx();

			await handler("hello", ctx);
			expect(ensureModelDownloaded).toHaveBeenCalledOnce();
			expect(setStatus).toHaveBeenCalledWith("yap", "Downloading...");
			expect(createTtsEngine).toHaveBeenCalled();
		});

		it("should handle model download failure gracefully", async () => {
			isModelDownloaded.mockReturnValue(false);
			ensureModelDownloaded.mockRejectedValueOnce(new ModelInstallError("download"));

			const { handler } = captureHandler();
			const { ctx, notify } = makeCtx();

			await handler("hello", ctx);
			expect(notify).toHaveBeenCalledWith("Failed to download TTS model. Check your internet connection.", "error");
			expect(createTtsEngine).not.toHaveBeenCalled();
		});

		it("should handle model extract failure gracefully", async () => {
			isModelDownloaded.mockReturnValue(false);
			ensureModelDownloaded.mockRejectedValueOnce(new ModelInstallError("extract"));

			const { handler } = captureHandler();
			const { ctx, notify } = makeCtx();

			await handler("hello", ctx);
			expect(notify).toHaveBeenCalledWith("Downloaded TTS model archive is corrupt. Please retry.", "error");
		});

		it("should handle model verification failure gracefully", async () => {
			isModelDownloaded.mockReturnValue(false);
			ensureModelDownloaded.mockRejectedValueOnce(new ModelInstallError("verify"));

			const { handler } = captureHandler();
			const { ctx, notify } = makeCtx();

			await handler("hello", ctx);
			expect(notify).toHaveBeenCalledWith("TTS model files are incomplete after download. Please retry.", "error");
		});
	});

	describe("handleYapCommand - integrity checks", () => {
		it("should wipe and notify when model files are not intact", async () => {
			assertModelIntact.mockImplementationOnce(() => {
				throw new Error("missing voices.bin");
			});

			const { handler } = captureHandler();
			const { ctx, notify } = makeCtx();

			await handler("hello", ctx);
			expect(removeModelInstall).toHaveBeenCalledOnce();
			expect(notify).toHaveBeenCalledWith(
				"TTS model files were removed or corrupted. They will be redownloaded on next launch.",
				"error",
			);
			expect(createTtsEngine).not.toHaveBeenCalled();
		});
	});

	describe("handleYapCommand - speak and play", () => {
		it("should speak text, play raw PCM, and release engine", async () => {
			const { handler } = captureHandler();
			const { ctx, setStatus } = makeCtx();

			await handler("hello world", ctx);

			expect(createTtsEngine).toHaveBeenCalledWith({
				paths: getModelPaths(),
				speakerId: 0,
				speed: 1.0,
			});
			expect(ttsEngineSpeak).toHaveBeenCalledWith("hello world");
			expect(playPcm).toHaveBeenCalledWith(new Float32Array([0.1, -0.1]), 24000, undefined);
			expect(ttsEngineRelease).toHaveBeenCalledOnce();
			expect(setStatus).toHaveBeenCalledWith("yap", expect.stringContaining("Speaking…"));
			expect(setStatus).toHaveBeenLastCalledWith("yap", undefined);
		});

		it("should handle playPcm failures gracefully", async () => {
			playPcm.mockRejectedValueOnce(new Error("ALSA device busy"));

			const { handler } = captureHandler();
			const { ctx, notify, setStatus } = makeCtx();

			await handler("hello", ctx);
			expect(notify).toHaveBeenCalledWith(
				"Audio playback failed. Check that an audio output device is available.",
				"error",
			);
			expect(ttsEngineRelease).toHaveBeenCalledOnce();
			expect(setStatus).toHaveBeenLastCalledWith("yap", undefined);
		});

		it("should notify if engine creation fails", async () => {
			createTtsEngine.mockRejectedValueOnce(new Error("onnx init failed"));

			const { handler } = captureHandler();
			const { ctx, notify } = makeCtx();

			await handler("hello", ctx);
			expect(notify).toHaveBeenCalledWith("Failed to load TTS engine.", "error");
		});

		it("should speak multiple sentences sequentially and handle abort signals", async () => {
			const { handler } = captureHandler();
			const abortController = new AbortController();
			const ctx = {
				ui: { notify: vi.fn(), setStatus: vi.fn() },
				signal: abortController.signal,
			};

			// We will abort during the second sentence by having playPcm trigger the abort
			playPcm.mockImplementationOnce(async () => {}); // First sentence completes
			playPcm.mockImplementationOnce(async () => {
				abortController.abort(); // Second sentence triggers abort
			});

			await handler("Sentence one. Sentence two. Sentence three.", ctx as unknown as ExtensionCommandContext);

			expect(ttsEngineSpeak).toHaveBeenCalledWith("Sentence one.");
			expect(ttsEngineSpeak).toHaveBeenCalledWith("Sentence two.");
			// Sentence three is pre-buffered during Sentence two, so engine.speak IS called for it.
			expect(ttsEngineSpeak).toHaveBeenCalledWith("Sentence three.");
			// But playPcm should only be called twice.
			expect(playPcm).toHaveBeenCalledTimes(2);
		});
	});

	describe("session_start startup download hook", () => {
		let sessionStartHandler: (event: SessionStartEvent, ctx: ExtensionContext) => Promise<void>;

		beforeEach(() => {
			const { on } = captureHandler();
			const call = on.mock.calls.find((args) => args[0] === "session_start");
			expect(call).toBeDefined();
			sessionStartHandler = call[1];
		});

		it("should skip download if reason is not startup or reload", async () => {
			isModelDownloaded.mockReturnValue(false);
			const { ctx } = makeCtx();
			await sessionStartHandler({ reason: "new" }, ctx);
			expect(ensureModelDownloaded).not.toHaveBeenCalled();
		});

		it("should skip download if model is already downloaded", async () => {
			isModelDownloaded.mockReturnValue(true);
			const { ctx } = makeCtx();
			await sessionStartHandler({ reason: "startup" }, ctx);
			expect(ensureModelDownloaded).not.toHaveBeenCalled();
		});

		it("should trigger download with progress bar if model is missing", async () => {
			isModelDownloaded.mockReturnValue(false);
			ensureModelDownloaded.mockImplementation(async (onProgress) => {
				onProgress({ phase: "downloading", percent: 50, bytesReceived: 50, totalBytes: 100 });
				onProgress({ phase: "downloading", percent: undefined, bytesReceived: 2000000 });
				onProgress({ phase: "extracting", message: "Extracting..." });
				return {} as unknown as TtsModelPaths;
			});

			const { ctx, setStatus } = makeCtx();
			await sessionStartHandler({ reason: "startup" }, ctx);

			expect(ensureModelDownloaded).toHaveBeenCalledOnce();
			expect(setStatus).toHaveBeenCalledWith("yap", "Downloading Kokoro TTS model…");
			expect(setStatus).toHaveBeenCalledWith("yap", "Downloading Kokoro model: [████████░░░░░░░] 50%");
			expect(setStatus).toHaveBeenCalledWith("yap", "Downloading Kokoro model: 1.9 MB");
			expect(setStatus).toHaveBeenCalledWith("yap", "Extracting...");
			expect(setStatus).toHaveBeenLastCalledWith("yap", undefined);
		});

		it("should notify error on failure", async () => {
			isModelDownloaded.mockReturnValue(false);
			ensureModelDownloaded.mockRejectedValueOnce(new Error("Net error"));

			const { ctx, notify, setStatus } = makeCtx();
			await sessionStartHandler({ reason: "startup" }, ctx);

			expect(notify).toHaveBeenCalledWith("Failed to download Kokoro TTS model at startup.", "error");
			expect(setStatus).toHaveBeenLastCalledWith("yap", undefined);
		});
	});

	describe("splitIntoSentences utility", () => {
		it("splits standard text by sentence endings", () => {
			const result = splitIntoSentences("Hello! How are you today? I am doing great.");
			expect(result).toEqual(["Hello!", "How are you today?", "I am doing great."]);
		});

		it("handles segments with no ending punctuation", () => {
			const result = splitIntoSentences("Hello. How are you");
			expect(result).toEqual(["Hello.", "How are you"]);
		});

		it("handles multiple newlines and spaces", () => {
			const result = splitIntoSentences("Hello\n\nWorld");
			expect(result).toEqual(["Hello", "World"]);
		});

		it("splits sentences exceeding 200 characters", () => {
			const longText = `${"a ".repeat(101)}, ${"b ".repeat(101)}`; // ~400 chars total
			const result = splitIntoSentences(longText);
			expect(result.length).toBeGreaterThan(1);
			expect(result.some((s) => s.includes("a"))).toBe(true);
			expect(result.some((s) => s.includes("b"))).toBe(true);
		});
	});

	describe("getMessageText utility", () => {
		it("handles string content", () => {
			expect(getMessageText({ content: "hello world" })).toBe("hello world");
		});

		it("handles TextContent array content", () => {
			expect(
				getMessageText({
					content: [{ type: "text", text: "hello" }, { type: "image" }, { type: "text", text: "world" }],
				}),
			).toBe("hello world");
		});

		it("returns empty string on unsupported content", () => {
			expect(getMessageText({ content: [] })).toBe("");
		});
	});

	describe("stripThinkingBlocks utility", () => {
		it("removes thought blocks correctly", () => {
			expect(stripThinkingBlocks("<thought>thinking...</thought>hello world")).toBe("hello world");
		});

		it("handles text without thought blocks", () => {
			expect(stripThinkingBlocks("hello world")).toBe("hello world");
		});
	});
});
