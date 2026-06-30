/**
 * Tests for tts-engine.ts.
 *
 * @module tts-engine.test
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGenerate, MockOfflineTts, MockWorker } = vi.hoisted(() => {
	const mockGenerate = vi.fn();
	const MockOfflineTts = vi.fn().mockImplementation(function (this: Record<string, unknown>) {
		this.generate = mockGenerate;
	});

	// biome-ignore lint/suspicious/noExplicitAny: mock
	let workerConfig: any = null;
	class MockWorker {
		// biome-ignore lint/suspicious/noExplicitAny: mock
		listeners: Record<string, any[]> = {};
		// biome-ignore lint/suspicious/noExplicitAny: mock
		on(evt: string, cb: any) {
			this.listeners[evt] = this.listeners[evt] || [];
			this.listeners[evt].push(cb);
		}
		// biome-ignore lint/suspicious/noExplicitAny: mock
		emit(evt: string, ...args: any[]) {
			for (const cb of this.listeners[evt] || []) cb(...args);
		}

		// biome-ignore lint/suspicious/noExplicitAny: mock
		postMessage(msg: any) {
			if (msg.type === "init") {
				workerConfig = msg.config;
				new MockOfflineTts({
					model: {
						kokoro: {
							model: msg.config.paths.modelPath,
							voices: msg.config.paths.voicesPath,
							tokens: msg.config.paths.tokensPath,
							dataDir: msg.config.paths.dataDirPath,
						},
						numThreads: msg.config.numThreads ?? 2,
						provider: msg.config.provider ?? "cpu",
					},
				});
				setTimeout(() => this.emit("message", { id: msg.id, type: "init_done" }), 0);
			} else if (msg.type === "speak") {
				mockGenerate({
					text: msg.text,
					sid: workerConfig?.speakerId ?? 0,
					speed: workerConfig?.speed ?? 1.0,
				});
				setTimeout(() => {
					this.emit("message", {
						id: msg.id,
						type: "speak_done",
						samples: new Float32Array([0.1, -0.1]),
						sampleRate: 24000,
					});
				}, 0);
			} else if (msg.type === "release") {
				setTimeout(() => this.emit("message", { id: msg.id, type: "release_done" }), 0);
			}
		}
		terminate() {}
	}

	return { mockGenerate, MockOfflineTts, MockWorker };
});

// vi.mock calls must be ABOVE all imports in test files (vitest hoisting)
vi.mock("sherpa-onnx-node", () => {
	return {
		default: { OfflineTts: MockOfflineTts },
		OfflineTts: MockOfflineTts,
	};
});

vi.mock("node:worker_threads", () => ({
	Worker: MockWorker,
	isMainThread: true,
	parentPort: null,
}));

import { type TtsEngineConfig, createTtsEngine } from "./tts-engine.js";

const BASE_PATHS = {
	modelPath: "/mock/model.onnx",
	voicesPath: "/mock/voices.bin",
	tokensPath: "/mock/tokens.txt",
	dataDirPath: "/mock/espeak-ng-data",
};

const BASE_CONFIG: TtsEngineConfig = {
	paths: BASE_PATHS,
};

describe("tts-engine", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockGenerate.mockReturnValue({
			samples: new Float32Array([0.1, -0.1]),
			sampleRate: 24000,
		});
	});

	describe("createTtsEngine", () => {
		it("should return an object with speak and release methods", async () => {
			const engine = await createTtsEngine(BASE_CONFIG);
			expect(engine).toHaveProperty("speak");
			expect(engine).toHaveProperty("release");
			expect(typeof engine.speak).toBe("function");
			expect(typeof engine.release).toBe("function");
		});

		it("should pass config paths to OfflineTts constructor", async () => {
			await createTtsEngine(BASE_CONFIG);
			expect(MockOfflineTts).toHaveBeenCalledOnce();
			const config = MockOfflineTts.mock.calls[0][0];
			expect(config.model.kokoro).toEqual({
				model: BASE_PATHS.modelPath,
				voices: BASE_PATHS.voicesPath,
				tokens: BASE_PATHS.tokensPath,
				dataDir: BASE_PATHS.dataDirPath,
			});
		});

		it("should default numThreads to 2 and provider to 'cpu'", async () => {
			await createTtsEngine(BASE_CONFIG);
			const config = MockOfflineTts.mock.calls[0][0];
			expect(config.model.numThreads).toBe(2);
			expect(config.model.provider).toBe("cpu");
		});

		it("should use custom numThreads and provider when specified", async () => {
			await createTtsEngine({
				...BASE_CONFIG,
				numThreads: 4,
				provider: "cuda",
			});
			const config = MockOfflineTts.mock.calls[0][0];
			expect(config.model.numThreads).toBe(4);
			expect(config.model.provider).toBe("cuda");
		});
	});

	describe("TtsEngine.speak", () => {
		it("should call generate with default speakerId and speed", async () => {
			const engine = await createTtsEngine(BASE_CONFIG);
			const result = await engine.speak("hello");

			expect(mockGenerate).toHaveBeenCalledOnce();
			expect(mockGenerate).toHaveBeenCalledWith({
				text: "hello",
				sid: 0,
				speed: 1.0,
			});
			expect(result.samples).toEqual(new Float32Array([0.1, -0.1]));
			expect(result.sampleRate).toBe(24000);
		});

		it("should call generate with configured speakerId and speed", async () => {
			const engine = await createTtsEngine({
				...BASE_CONFIG,
				speakerId: 5,
				speed: 1.5,
			});
			await engine.speak("test speak");

			expect(mockGenerate).toHaveBeenCalledWith({
				text: "test speak",
				sid: 5,
				speed: 1.5,
			});
		});
	});

	describe("TtsEngine.release", () => {
		it("should be a no-op and not throw", async () => {
			const engine = await createTtsEngine(BASE_CONFIG);
			expect(() => engine.release()).not.toThrow();
		});
	});
});
