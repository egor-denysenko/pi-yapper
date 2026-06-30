/**
 * Tests for model-download.ts.
 *
 * @module model-download.test
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// vi.mock calls must be ABOVE all imports in test files (vitest hoisting)
vi.mock("node:fs", async (importOriginal) => {
	const actual = await importOriginal<typeof import("node:fs")>();
	return {
		...actual,
		existsSync: vi.fn(actual.existsSync),
		mkdirSync: vi.fn(actual.mkdirSync),
		rmSync: vi.fn(actual.rmSync),
		writeFileSync: vi.fn(actual.writeFileSync),
		createWriteStream: vi.fn(actual.createWriteStream),
	};
});

vi.mock("../config/yapper-config.js", async (importOriginal) => {
	const actual = await importOriginal<typeof import("../config/yapper-config.js")>();
	return {
		...actual,
		loadYapperConfig: vi.fn(() => ({ modelsDir: "/tmp/pi-yapper-test-models" })),
	};
});

import { existsSync, rmSync } from "node:fs";
import { loadYapperConfig } from "../config/yapper-config.js";
import {
	ModelInstallError,
	assertModelIntact,
	computeSha256,
	ensureModelDownloaded,
	getModelDir,
	getModelPaths,
	getModelsDir,
	isModelDownloaded,
	removeModelInstall,
} from "./model-download.js";

const mockedExistsSync = vi.mocked(existsSync);
const mockedRmSync = vi.mocked(rmSync);
const mockedLoadYapperConfig = vi.mocked(loadYapperConfig);

beforeEach(() => {
	mockedLoadYapperConfig.mockReturnValue({ modelsDir: "/tmp/pi-yapper-test-models" });
});

describe("model-download", () => {
	describe("isModelDownloaded", () => {
		it("returns true when sentinel file exists", () => {
			mockedExistsSync.mockReturnValueOnce(true);
			expect(isModelDownloaded()).toBe(true);
		});

		it("returns false when sentinel file is missing", () => {
			mockedExistsSync.mockReturnValueOnce(false);
			expect(isModelDownloaded()).toBe(false);
		});
	});

	describe("getModelPaths", () => {
		it("returns paths under kokoro-en/ by default", () => {
			const paths = getModelPaths();
			expect(paths.modelPath).toContain("kokoro-en");
			expect(paths.voicesPath).toContain("kokoro-en");
			expect(paths.tokensPath).toContain("kokoro-en");
			expect(paths.dataDirPath).toContain("kokoro-en");
		});

		it("returns paths under custom modelType when configured", () => {
			mockedLoadYapperConfig.mockReturnValue({ ttsModelType: "kokoro-multi-lang-v1_0" });
			const paths = getModelPaths();
			expect(paths.modelPath).toContain("kokoro-multi-lang-v1_0");
			expect(paths.voicesPath).toContain("kokoro-multi-lang-v1_0");
			expect(paths.tokensPath).toContain("kokoro-multi-lang-v1_0");
			expect(paths.dataDirPath).toContain("kokoro-multi-lang-v1_0");
		});
	});

	describe("ensureModelDownloaded", () => {
		it("skips download when model already exists", async () => {
			mockedExistsSync.mockReturnValue(true);
			const onProgress = vi.fn();
			const paths = await ensureModelDownloaded(onProgress);
			expect(paths.modelPath).toContain("kokoro-en/model.onnx");
			expect(onProgress).not.toHaveBeenCalled();
		});

		it("skips download when custom model already exists", async () => {
			mockedLoadYapperConfig.mockReturnValue({ ttsModelType: "kokoro-multi-lang-v1_0" });
			mockedExistsSync.mockReturnValue(true);
			const onProgress = vi.fn();
			const paths = await ensureModelDownloaded(onProgress);
			expect(paths.modelPath).toContain("kokoro-multi-lang-v1_0/model.onnx");
			expect(onProgress).not.toHaveBeenCalled();
		});
	});

	describe("ensureModelDownloaded — failure rollback", () => {
		const originalFetch = globalThis.fetch;

		beforeEach(() => {
			mockedExistsSync.mockReturnValue(false); // sentinel never exists during these runs
			mockedRmSync.mockClear();
		});

		afterEach(() => {
			globalThis.fetch = originalFetch;
			vi.restoreAllMocks();
		});

		it("wipes the model dir when fetch fails (network down)", async () => {
			globalThis.fetch = vi.fn().mockRejectedValue(new Error("ENOTFOUND")) as unknown as typeof fetch;

			await expect(ensureModelDownloaded(() => {})).rejects.toMatchObject({
				name: "ModelInstallError",
				stage: "download",
			});

			const expectedDir = getModelDir("kokoro-en");
			const wiped = mockedRmSync.mock.calls.some((args) => args[0] === expectedDir && args[1]?.recursive === true);
			expect(wiped).toBe(true);
		});

		it("wipes the model dir when HTTP returns non-200", async () => {
			globalThis.fetch = vi.fn().mockResolvedValue({
				ok: false,
				status: 503,
				body: null,
			} as unknown as Response) as unknown as typeof fetch;

			const err = await ensureModelDownloaded(() => {}).catch((e) => e);
			expect(err).toBeInstanceOf(ModelInstallError);
			expect((err as ModelInstallError).stage).toBe("download");

			const expectedDir = getModelDir("kokoro-en");
			const wiped = mockedRmSync.mock.calls.some((args) => args[0] === expectedDir && args[1]?.recursive === true);
			expect(wiped).toBe(true);
		});
	});

	describe("removeModelInstall", () => {
		it("rmSyncs the kokoro-en dir recursively + force by default", () => {
			mockedRmSync.mockClear();
			removeModelInstall();
			const expectedDir = getModelDir("kokoro-en");
			expect(mockedRmSync).toHaveBeenCalledWith(expectedDir, { recursive: true, force: true });
		});
	});

	describe("ensureModelDownloaded — progress reporting", () => {
		const originalFetch = globalThis.fetch;

		beforeEach(() => {
			mockedExistsSync.mockReturnValue(false);
		});

		afterEach(() => {
			globalThis.fetch = originalFetch;
			vi.restoreAllMocks();
		});

		function fakeResponse(chunks: Uint8Array[], totalHeader: string | null): Response {
			const stream = new ReadableStream<Uint8Array>({
				start(controller) {
					for (const c of chunks) controller.enqueue(c);
					controller.close();
				},
			});
			return new Response(stream, {
				status: 200,
				headers: totalHeader ? { "content-length": totalHeader } : {},
			});
		}

		it("emits a final progress event with percent=100 when Content-Length is known", async () => {
			const chunks = [new Uint8Array(50), new Uint8Array(50)]; // total 100 bytes
			globalThis.fetch = vi.fn().mockResolvedValue(fakeResponse(chunks, "100")) as unknown as typeof fetch;

			const events: Array<{ percent?: number; bytesReceived?: number; totalBytes?: number }> = [];
			await ensureModelDownloaded((p) => {
				events.push({ percent: p.percent, bytesReceived: p.bytesReceived, totalBytes: p.totalBytes });
			}).catch(() => {
				// Extract/verify will fail on zero-byte fake archive
			});

			let final: (typeof events)[number] | undefined;
			for (let i = events.length - 1; i >= 0; i--) {
				if (events[i].bytesReceived === 100) {
					final = events[i];
					break;
				}
			}
			expect(final).toBeDefined();
			expect(final?.percent).toBe(100);
			expect(final?.totalBytes).toBe(100);
		});

		it("emits byte counts without percent when Content-Length is missing", async () => {
			const chunks = [new Uint8Array(75)];
			globalThis.fetch = vi.fn().mockResolvedValue(fakeResponse(chunks, null)) as unknown as typeof fetch;

			const events: Array<{ percent?: number; bytesReceived?: number; totalBytes?: number }> = [];
			await ensureModelDownloaded((p) => {
				events.push({ percent: p.percent, bytesReceived: p.bytesReceived, totalBytes: p.totalBytes });
			}).catch(() => {});

			const observed = events.filter((e) => e.bytesReceived !== undefined);
			expect(observed.length).toBeGreaterThan(0);
			for (const e of observed) {
				expect(e.percent).toBeUndefined();
				expect(e.totalBytes).toBeUndefined();
			}
		});
	});

	describe("assertModelIntact", () => {
		it("throws when a required model file is missing", () => {
			const seq = [true, true, false]; // modelPath, voicesPath exist, tokensPath missing
			mockedExistsSync.mockImplementation(() => seq.shift() ?? false);
			expect(() => assertModelIntact()).toThrow(/Model verification failed/);
		});

		it("does not throw when all required files exist", () => {
			mockedExistsSync.mockReturnValue(true);
			expect(() => assertModelIntact()).not.toThrow();
		});
	});

	describe("getModelsDir", () => {
		it("returns default ~/.pi/models when no config is set", () => {
			mockedLoadYapperConfig.mockReturnValue({});
			const dir = getModelsDir();
			expect(dir).toContain(".pi/models");
		});

		it("returns custom modelsDir when absolute path config is set", () => {
			mockedLoadYapperConfig.mockReturnValue({ modelsDir: "/tmp/custom-models" });
			const dir = getModelsDir();
			expect(dir).toBe("/tmp/custom-models");
		});

		it("expands tilde paths for custom modelsDir", () => {
			mockedLoadYapperConfig.mockReturnValue({ modelsDir: "~/custom-models" });
			const dir = getModelsDir();
			expect(dir).not.toContain("~/");
			expect(dir).toContain("custom-models");
		});
	});

	describe("computeSha256", () => {
		it("correctly computes the SHA-256 hash of a file", async () => {
			const { join } = await import("node:path");
			const { homedir } = await import("node:os");
			const tempFile = join(homedir(), "temp-sha-test.txt");
			const { writeFileSync, rmSync } = await import("node:fs");
			writeFileSync(tempFile, "hello", "utf-8");
			try {
				const hash = await computeSha256(tempFile);
				expect(hash).toBe("2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824");
			} finally {
				rmSync(tempFile, { force: true });
			}
		});
	});
});
