/**
 * Tests for config-commands.ts.
 *
 * @module config-commands.test
 */

import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	YAP_AUTO_COMMAND_NAME,
	YAP_CONFIG_COMMAND_NAME,
	YAP_PROVIDER_COMMAND_NAME,
	YAP_SPEED_COMMAND_NAME,
	YAP_VOICES_COMMAND_NAME,
	YAP_VOICE_COMMAND_NAME,
	registerConfigCommands,
} from "./config-commands.js";

const mocks = vi.hoisted(() => {
	const loadYapperConfig = vi.fn(() => ({
		speakerId: 0,
		speed: 1.0,
		autoYap: false,
		provider: "cpu",
		ttsModelType: "kokoro-en",
	}));
	const saveYapperConfig = vi.fn(() => true);

	return {
		loadYapperConfig,
		saveYapperConfig,
	};
});

vi.mock("../config/yapper-config.js", () => ({
	loadYapperConfig: mocks.loadYapperConfig,
	saveYapperConfig: mocks.saveYapperConfig,
}));

const { loadYapperConfig, saveYapperConfig } = mocks;

type Handler = (args: string, ctx: ExtensionCommandContext) => Promise<void>;

describe("config-commands", () => {
	let registered: Record<string, Handler> = {};

	const mockPi = {
		registerCommand: vi.fn((name: string, spec: { handler: Handler }) => {
			registered[name] = spec.handler;
		}),
	} as unknown as ExtensionAPI;

	beforeEach(() => {
		vi.clearAllMocks();
		registered = {};
		registerConfigCommands(mockPi);
	});

	it("should register all config commands", () => {
		expect(mockPi.registerCommand).toHaveBeenCalledTimes(6);
		expect(registered[YAP_VOICE_COMMAND_NAME]).toBeDefined();
		expect(registered[YAP_SPEED_COMMAND_NAME]).toBeDefined();
		expect(registered[YAP_AUTO_COMMAND_NAME]).toBeDefined();
		expect(registered[YAP_PROVIDER_COMMAND_NAME]).toBeDefined();
		expect(registered[YAP_VOICES_COMMAND_NAME]).toBeDefined();
		expect(registered[YAP_CONFIG_COMMAND_NAME]).toBeDefined();
	});

	describe("handleYapVoiceCommand", () => {
		it("notifies current voice ID if args are empty", async () => {
			const notify = vi.fn();
			const ctx = { ui: { notify } } as unknown as ExtensionCommandContext;
			loadYapperConfig.mockReturnValueOnce({ speakerId: 4 });

			await registered[YAP_VOICE_COMMAND_NAME]("", ctx);
			expect(notify).toHaveBeenCalledWith("Current /yap voice ID is 4", "info");
			expect(saveYapperConfig).not.toHaveBeenCalled();
		});

		it("sets voice ID if valid", async () => {
			const notify = vi.fn();
			const ctx = { ui: { notify } } as unknown as ExtensionCommandContext;
			loadYapperConfig.mockReturnValueOnce({ speakerId: 0 });

			await registered[YAP_VOICE_COMMAND_NAME]("3", ctx);
			expect(saveYapperConfig).toHaveBeenCalledWith({ speakerId: 3 });
			expect(notify).toHaveBeenCalledWith("Successfully set /yap voice to 3", "info");
		});

		it("notifies error if voice ID is invalid", async () => {
			const notify = vi.fn();
			const ctx = { ui: { notify } } as unknown as ExtensionCommandContext;

			await registered[YAP_VOICE_COMMAND_NAME]("abc", ctx);
			expect(notify).toHaveBeenCalledWith(
				"Invalid voice ID. Please provide a positive integer (e.g., 0, 1, 2).",
				"error",
			);
			expect(saveYapperConfig).not.toHaveBeenCalled();
		});
	});

	describe("handleYapSpeedCommand", () => {
		it("notifies current speed if args are empty", async () => {
			const notify = vi.fn();
			const ctx = { ui: { notify } } as unknown as ExtensionCommandContext;
			loadYapperConfig.mockReturnValueOnce({ speed: 1.5 });

			await registered[YAP_SPEED_COMMAND_NAME]("", ctx);
			expect(notify).toHaveBeenCalledWith("Current /yap speed is 1.5", "info");
		});

		it("sets speed if valid", async () => {
			const notify = vi.fn();
			const ctx = { ui: { notify } } as unknown as ExtensionCommandContext;
			loadYapperConfig.mockReturnValueOnce({ speed: 1.0 });

			await registered[YAP_SPEED_COMMAND_NAME]("1.25", ctx);
			expect(saveYapperConfig).toHaveBeenCalledWith({ speed: 1.25 });
			expect(notify).toHaveBeenCalledWith("Successfully set /yap speed to 1.25", "info");
		});
	});

	describe("handleYapAutoCommand", () => {
		it("toggles value if no arg is provided", async () => {
			const notify = vi.fn();
			const ctx = { ui: { notify } } as unknown as ExtensionCommandContext;
			loadYapperConfig.mockReturnValueOnce({ autoYap: false });

			await registered[YAP_AUTO_COMMAND_NAME]("", ctx);
			expect(saveYapperConfig).toHaveBeenCalledWith({ autoYap: true });
			expect(notify).toHaveBeenCalledWith("Successfully set auto-yap to ON", "info");
		});

		it("sets to true for 'on'", async () => {
			const notify = vi.fn();
			const ctx = { ui: { notify } } as unknown as ExtensionCommandContext;
			loadYapperConfig.mockReturnValueOnce({ autoYap: false });

			await registered[YAP_AUTO_COMMAND_NAME]("on", ctx);
			expect(saveYapperConfig).toHaveBeenCalledWith({ autoYap: true });
		});

		it("sets to false for 'off'", async () => {
			const notify = vi.fn();
			const ctx = { ui: { notify } } as unknown as ExtensionCommandContext;
			loadYapperConfig.mockReturnValueOnce({ autoYap: true });

			await registered[YAP_AUTO_COMMAND_NAME]("off", ctx);
			expect(saveYapperConfig).toHaveBeenCalledWith({ autoYap: false });
		});
	});

	describe("handleYapProviderCommand", () => {
		it("notifies current provider if empty", async () => {
			const notify = vi.fn();
			const ctx = { ui: { notify } } as unknown as ExtensionCommandContext;
			loadYapperConfig.mockReturnValueOnce({ provider: "vulkan" });

			await registered[YAP_PROVIDER_COMMAND_NAME]("", ctx);
			expect(notify).toHaveBeenCalledWith("Current /yap execution provider is vulkan", "info");
		});

		it("sets provider if allowed", async () => {
			const notify = vi.fn();
			const ctx = { ui: { notify } } as unknown as ExtensionCommandContext;
			loadYapperConfig.mockReturnValueOnce({ provider: "cpu" });

			await registered[YAP_PROVIDER_COMMAND_NAME]("vulkan", ctx);
			expect(saveYapperConfig).toHaveBeenCalledWith({ provider: "vulkan" });
			expect(notify).toHaveBeenCalledWith("Successfully set execution provider to vulkan", "info");
		});

		it("notifies error if not allowed", async () => {
			const notify = vi.fn();
			const ctx = { ui: { notify } } as unknown as ExtensionCommandContext;

			await registered[YAP_PROVIDER_COMMAND_NAME]("invalid", ctx);
			expect(notify).toHaveBeenCalledWith(expect.stringContaining("Invalid provider"), "error");
		});
	});

	describe("handleYapVoicesCommand", () => {
		it("lists voices for kokoro-en", async () => {
			const notify = vi.fn();
			const ctx = { ui: { notify } } as unknown as ExtensionCommandContext;
			loadYapperConfig.mockReturnValueOnce({ ttsModelType: "kokoro-en", speakerId: 1 });

			await registered[YAP_VOICES_COMMAND_NAME]("", ctx);
			expect(notify).toHaveBeenCalledWith(expect.stringContaining("Available Voices for kokoro-en:"), "info");
			expect(notify).toHaveBeenCalledWith(expect.stringContaining("ID 1: af_bella"), "info");
		});
	});
});
