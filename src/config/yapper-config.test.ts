/**
 * Tests for yapper-config.ts.
 *
 * @module yapper-config.test
 */

import { describe, expect, it, vi } from "vitest";

// vi.mock calls must be ABOVE all imports in test files (vitest hoisting)
vi.mock("./config-io.js", () => {
	return {
		configPath: vi.fn().mockReturnValue("/mock/path/yapper.json"),
		loadJsonConfig: vi.fn(),
		saveJsonConfig: vi.fn(),
	};
});

import { loadJsonConfig, saveJsonConfig } from "./config-io.js";
import { loadYapperConfig, saveYapperConfig } from "./yapper-config.js";

const mockedLoadJsonConfig = vi.mocked(loadJsonConfig);
const mockedSaveJsonConfig = vi.mocked(saveJsonConfig);

describe("yapper-config", () => {
	describe("loadYapperConfig", () => {
		it("should return {} when config file is missing", () => {
			mockedLoadJsonConfig.mockReturnValueOnce({});
			const config = loadYapperConfig();
			expect(config).toEqual({});
			expect(mockedLoadJsonConfig).toHaveBeenCalledWith("/mock/path/yapper.json");
		});

		it("should return loaded configuration", () => {
			const expected = { ttsModelType: "kokoro-en", speakerId: 2, speed: 1.2 };
			mockedLoadJsonConfig.mockReturnValueOnce(expected);
			const config = loadYapperConfig();
			expect(config).toEqual(expected);
		});
	});

	describe("saveYapperConfig", () => {
		it("should delegate to saveJsonConfig and return true/false", () => {
			const config = { ttsModelType: "kokoro-multi-lang-v1_0", speakerId: 5, speed: 0.9 };
			mockedSaveJsonConfig.mockReturnValueOnce(true);

			const success = saveYapperConfig(config);
			expect(success).toBe(true);
			expect(mockedSaveJsonConfig).toHaveBeenCalledWith("/mock/path/yapper.json", config);

			mockedSaveJsonConfig.mockReturnValueOnce(false);
			const failure = saveYapperConfig(config);
			expect(failure).toBe(false);
		});
	});
});
