/**
 * Tests for pcm-playback.ts.
 *
 * @module pcm-playback.test
 */

import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { Writable } from "node:stream";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Define Mock Process structure using standard Writable stream for stdin
class FakeProcess extends EventEmitter {
	public killed = false;
	public stdin: Writable;
	constructor() {
		super();
		this.stdin = new Writable({
			write(chunk, encoding, callback) {
				callback();
			},
		});
	}
	public kill = vi.fn().mockImplementation(() => {
		this.killed = true;
		process.nextTick(() => this.emit("close", 0));
	});
}

const mockSpawn = vi.fn();

// vi.mock calls must be ABOVE all imports in test files (vitest hoisting)
vi.mock("node:child_process", () => {
	return {
		spawn: (...args: unknown[]) => mockSpawn(...args),
		spawnSync: () => ({ status: 0 }),
	};
});

import { float32ToInt16, playPcm, stopPlayback } from "./pcm-playback.js";

describe("pcm-playback", () => {
	describe("float32ToInt16", () => {
		it("converts 0.0 to 0", () => {
			const input = new Float32Array([0.0]);
			const output = float32ToInt16(input);
			expect(output[0]).toBe(0);
		});

		it("converts 1.0 to 32767", () => {
			const input = new Float32Array([1.0]);
			const output = float32ToInt16(input);
			expect(output[0]).toBe(32767);
		});

		it("converts -1.0 to -32768", () => {
			const input = new Float32Array([-1.0]);
			const output = float32ToInt16(input);
			expect(output[0]).toBe(-32768);
		});

		it("clips values exceeding 1.0", () => {
			const input = new Float32Array([1.5]);
			const output = float32ToInt16(input);
			expect(output[0]).toBe(32767);
		});

		it("clips values exceeding -1.0", () => {
			const input = new Float32Array([-2.0]);
			const output = float32ToInt16(input);
			expect(output[0]).toBe(-32768);
		});
	});

	describe("playPcm", () => {
		let fakeProc: FakeProcess;

		beforeEach(() => {
			vi.clearAllMocks();
			fakeProc = new FakeProcess();
			mockSpawn.mockReturnValue(fakeProc);
		});

		it("should spawn aplay with correct parameters", async () => {
			const samples = new Float32Array([0, 0.5, -0.5]);
			const sampleRate = 24000;

			// Auto-resolve close event after next tick
			process.nextTick(() => fakeProc.emit("close", 0));

			await playPcm(samples, sampleRate);

			expect(mockSpawn).toHaveBeenCalledWith("aplay", ["-f", "S16_LE", "-r", "24000", "-c", "1", "-t", "raw", "-q"], {
				stdio: ["pipe", "ignore", "ignore"],
			});
		});

		it("should reject if aplay exits with non-zero code", async () => {
			const samples = new Float32Array([0]);
			process.nextTick(() => fakeProc.emit("close", 1));

			await expect(playPcm(samples, 24000)).rejects.toThrow("aplay exited with code 1");
		});

		it("should kill process when abort signal is triggered", async () => {
			const samples = new Float32Array([0]);
			const controller = new AbortController();

			// Auto-abort on next tick
			process.nextTick(() => controller.abort());

			await playPcm(samples, 24000, controller.signal);

			expect(fakeProc.kill).toHaveBeenCalled();
		});

		it("should kill active process when stopPlayback is called", async () => {
			const samples = new Float32Array([0]);
			const playPromise = playPcm(samples, 24000);

			stopPlayback();

			await playPromise;

			expect(fakeProc.kill).toHaveBeenCalled();
		});
	});
});
