/**
 * Tests for config-io.ts.
 *
 * @module config-io.test
 */

import { describe, expect, it, vi } from "vitest";

// vi.mock calls must be ABOVE all imports in test files (vitest hoisting)
vi.mock("node:fs", () => {
	return {
		existsSync: vi.fn(),
		readFileSync: vi.fn(),
		writeFileSync: vi.fn(),
		mkdirSync: vi.fn(),
		chmodSync: vi.fn(),
	};
});

import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { configPath, loadJsonConfig, saveJsonConfig } from "./config-io.js";

const mockedExistsSync = vi.mocked(existsSync);
const mockedReadFileSync = vi.mocked(readFileSync);
const mockedWriteFileSync = vi.mocked(writeFileSync);
const mockedMkdirSync = vi.mocked(mkdirSync);
const mockedChmodSync = vi.mocked(chmodSync);

describe("config-io", () => {
	describe("configPath", () => {
		it("should resolve a config path under ~/.config/<name>/file", () => {
			const expected = join(homedir(), ".config", "test-app", "test-file.json");
			expect(configPath("test-app", "test-file.json")).toBe(expected);
		});

		it("should default to config.json if file name is omitted", () => {
			const expected = join(homedir(), ".config", "test-app", "config.json");
			expect(configPath("test-app")).toBe(expected);
		});
	});

	describe("loadJsonConfig", () => {
		it("should return {} when file does not exist", () => {
			mockedExistsSync.mockReturnValueOnce(false);
			const result = loadJsonConfig("/path/to/missing.json");
			expect(result).toEqual({});
			expect(mockedExistsSync).toHaveBeenCalledWith("/path/to/missing.json");
		});

		it("should return {} on malformed JSON", () => {
			mockedExistsSync.mockReturnValueOnce(true);
			mockedReadFileSync.mockReturnValueOnce("{invalid-json}");
			const result = loadJsonConfig("/path/to/invalid.json");
			expect(result).toEqual({});
		});

		it("should return {} when parsed JSON is not a plain object", () => {
			mockedExistsSync.mockReturnValueOnce(true);
			mockedReadFileSync.mockReturnValueOnce(JSON.stringify([1, 2, 3]));
			const result = loadJsonConfig("/path/to/array.json");
			expect(result).toEqual({});

			mockedExistsSync.mockReturnValueOnce(true);
			mockedReadFileSync.mockReturnValueOnce(JSON.stringify(null));
			const resultNull = loadJsonConfig("/path/to/null.json");
			expect(resultNull).toEqual({});
		});

		it("should return parsed object on valid JSON", () => {
			const data = { key: "value", num: 42 };
			mockedExistsSync.mockReturnValueOnce(true);
			mockedReadFileSync.mockReturnValueOnce(JSON.stringify(data));
			const result = loadJsonConfig<{ key: string; num: number }>("/path/to/valid.json");
			expect(result).toEqual(data);
		});
	});

	describe("saveJsonConfig", () => {
		it("should create directory, write formatted JSON, set permissions, and return true", () => {
			mockedMkdirSync.mockReturnValueOnce(undefined);
			mockedWriteFileSync.mockReturnValueOnce(undefined);
			mockedChmodSync.mockReturnValueOnce(undefined);

			const data = { some: "config" };
			const result = saveJsonConfig("/path/to/dir/config.json", data);

			expect(result).toBe(true);
			expect(mockedMkdirSync).toHaveBeenCalledWith("/path/to/dir", { recursive: true });
			expect(mockedWriteFileSync).toHaveBeenCalledWith(
				"/path/to/dir/config.json",
				`${JSON.stringify(data, null, 2)}\n`,
				"utf-8",
			);
			expect(mockedChmodSync).toHaveBeenCalledWith("/path/to/dir/config.json", 0o600);
		});

		it("should return false on write failure", () => {
			mockedMkdirSync.mockReturnValueOnce(undefined);
			mockedWriteFileSync.mockImplementationOnce(() => {
				throw new Error("Disk full");
			});

			const result = saveJsonConfig("/path/to/dir/config.json", {});
			expect(result).toBe(false);
		});
	});
});
