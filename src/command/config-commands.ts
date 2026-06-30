import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { loadYapperConfig, saveYapperConfig } from "../config/yapper-config.js";

export const YAP_VOICE_COMMAND_NAME = "yap-voice";
export const YAP_SPEED_COMMAND_NAME = "yap-speed";
export const YAP_AUTO_COMMAND_NAME = "yap-auto";
export const YAP_PROVIDER_COMMAND_NAME = "yap-provider";
export const YAP_VOICES_COMMAND_NAME = "yap-voices";
export const YAP_CONFIG_COMMAND_NAME = "yap-config";

export function registerConfigCommands(pi: ExtensionAPI): void {
	pi.registerCommand(YAP_CONFIG_COMMAND_NAME, {
		description: "Open the interactive configuration UI",
		handler: async (args: string, ctx: ExtensionCommandContext) => handleYapConfigCommand(args, ctx),
	});
	pi.registerCommand(YAP_VOICES_COMMAND_NAME, {
		description: "List all available voices for the current model",
		handler: async (args: string, ctx: ExtensionCommandContext) => handleYapVoicesCommand(args, ctx),
	});
	pi.registerCommand(YAP_VOICE_COMMAND_NAME, {
		description: "Change the Kokoro TTS voice (e.g. 0 to 50)",
		handler: async (args: string, ctx: ExtensionCommandContext) => handleYapVoiceCommand(args, ctx),
	});

	pi.registerCommand(YAP_SPEED_COMMAND_NAME, {
		description: "Change the Kokoro TTS playback speed (e.g. 1.0 or 1.5)",
		handler: async (args: string, ctx: ExtensionCommandContext) => handleYapSpeedCommand(args, ctx),
	});

	pi.registerCommand(YAP_AUTO_COMMAND_NAME, {
		description: "Toggle auto-speech of assistant responses (on/off)",
		handler: async (args: string, ctx: ExtensionCommandContext) => handleYapAutoCommand(args, ctx),
	});

	pi.registerCommand(YAP_PROVIDER_COMMAND_NAME, {
		description: "Change the ONNX execution provider (e.g. cpu, vulkan, cuda)",
		handler: async (args: string, ctx: ExtensionCommandContext) => handleYapProviderCommand(args, ctx),
	});
}

async function handleYapVoiceCommand(args: string, ctx: ExtensionCommandContext): Promise<void> {
	const voiceIdStr = args.trim();
	if (!voiceIdStr) {
		const currentConfig = loadYapperConfig();
		ctx.ui.notify(`Current /yap voice ID is ${currentConfig.speakerId ?? 0}`, "info");
		return;
	}

	const voiceId = Number.parseInt(voiceIdStr, 10);
	if (Number.isNaN(voiceId) || voiceId < 0) {
		ctx.ui.notify("Invalid voice ID. Please provide a positive integer (e.g., 0, 1, 2).", "error");
		return;
	}

	const config = loadYapperConfig();
	if (saveYapperConfig({ ...config, speakerId: voiceId })) {
		ctx.ui.notify(`Successfully set /yap voice to ${voiceId}`, "info");
	} else {
		ctx.ui.notify("Failed to save configuration.", "error");
	}
}

async function handleYapSpeedCommand(args: string, ctx: ExtensionCommandContext): Promise<void> {
	const speedStr = args.trim();
	if (!speedStr) {
		const currentConfig = loadYapperConfig();
		ctx.ui.notify(`Current /yap speed is ${currentConfig.speed ?? 1.0}`, "info");
		return;
	}

	const speed = Number.parseFloat(speedStr);
	if (Number.isNaN(speed) || speed <= 0) {
		ctx.ui.notify("Invalid speed. Please provide a positive number (e.g., 1.0, 1.5).", "error");
		return;
	}

	const config = loadYapperConfig();
	if (saveYapperConfig({ ...config, speed: speed })) {
		ctx.ui.notify(`Successfully set /yap speed to ${speed}`, "info");
	} else {
		ctx.ui.notify("Failed to save configuration.", "error");
	}
}

async function handleYapAutoCommand(args: string, ctx: ExtensionCommandContext): Promise<void> {
	const arg = args.trim().toLowerCase();
	const config = loadYapperConfig();
	let newVal: boolean;

	if (!arg) {
		newVal = !config.autoYap;
	} else if (arg === "on" || arg === "true" || arg === "yes" || arg === "1") {
		newVal = true;
	} else if (arg === "off" || arg === "false" || arg === "no" || arg === "0") {
		newVal = false;
	} else {
		ctx.ui.notify("Invalid argument. Usage: /yap-auto [on|off]", "error");
		return;
	}

	if (saveYapperConfig({ ...config, autoYap: newVal })) {
		ctx.ui.notify(`Successfully set auto-yap to ${newVal ? "ON" : "OFF"}`, "info");
	} else {
		ctx.ui.notify("Failed to save configuration.", "error");
	}
}

async function handleYapProviderCommand(args: string, ctx: ExtensionCommandContext): Promise<void> {
	const provider = args.trim().toLowerCase();
	if (!provider) {
		const currentConfig = loadYapperConfig();
		ctx.ui.notify(`Current /yap execution provider is ${currentConfig.provider ?? "cpu"}`, "info");
		return;
	}

	const allowedProviders = ["cpu", "cuda", "vulkan", "rocm", "directml", "opencl"];
	if (!allowedProviders.includes(provider)) {
		ctx.ui.notify(`Invalid provider. Choose from: ${allowedProviders.join(", ")}`, "error");
		return;
	}

	const config = loadYapperConfig();
	if (saveYapperConfig({ ...config, provider })) {
		ctx.ui.notify(`Successfully set execution provider to ${provider}`, "info");
	} else {
		ctx.ui.notify("Failed to save configuration.", "error");
	}
}

const KOKORO_EN_VOICES = [
	{ id: 0, name: "af", gender: "Female", accent: "US" },
	{ id: 1, name: "af_bella", gender: "Female", accent: "US" },
	{ id: 2, name: "af_nicole", gender: "Female", accent: "US" },
	{ id: 3, name: "af_sarah", gender: "Female", accent: "US" },
	{ id: 4, name: "af_sky", gender: "Female", accent: "US" },
	{ id: 5, name: "am_adam", gender: "Male", accent: "US" },
	{ id: 6, name: "am_michael", gender: "Male", accent: "US" },
	{ id: 7, name: "bf_emma", gender: "Female", accent: "UK" },
	{ id: 8, name: "bf_isabella", gender: "Female", accent: "UK" },
	{ id: 9, name: "bm_george", gender: "Male", accent: "UK" },
	{ id: 10, name: "bm_lewis", gender: "Male", accent: "UK" },
];

async function handleYapVoicesCommand(_args: string, ctx: ExtensionCommandContext): Promise<void> {
	const config = loadYapperConfig();
	const modelType = config.ttsModelType || "kokoro-en";
	const currentId = config.speakerId ?? 0;

	let message = `Available Voices for ${modelType}:\n`;

	if (modelType === "kokoro-en") {
		for (const v of KOKORO_EN_VOICES) {
			const isCurrent = v.id === currentId ? " *active*" : "";
			message += `  ID ${v.id}: ${v.name} (${v.accent} ${v.gender})${isCurrent}\n`;
		}
	} else {
		const maxSpeakers = modelType === "kokoro-multi-lang-v1_0" ? 53 : 103;
		message += `Supports ${maxSpeakers} voices (IDs 0 to ${maxSpeakers - 1}).\n`;
		message += "Common English voices (IDs 0-10):\n";
		for (const v of KOKORO_EN_VOICES) {
			const isCurrent = v.id === currentId ? " *active*" : "";
			message += `  ID ${v.id}: ${v.name} (${v.accent} ${v.gender})${isCurrent}\n`;
		}
		message += `  IDs 11-${maxSpeakers - 1}: Multilingual/Chinese speakers\n`;
		if (currentId >= 11) {
			message += `  Current speaker ID: ${currentId} *active*\n`;
		}
	}

	ctx.ui.notify(message, "info");
}

async function handleYapConfigCommand(args: string, ctx: ExtensionCommandContext): Promise<void> {
	if (!ctx.hasUI) {
		ctx.ui.notify("Interactive configuration is only available in TUI mode.", "error");
		return;
	}

	const config = loadYapperConfig();

	// 1. Select option to configure
	const menuOptions = [
		"1. Select Voice & Preview",
		`2. Toggle Auto-Speech (Current: ${config.autoYap ? "ON" : "OFF"})`,
		`3. Adjust Playback Speed (Current: ${config.speed ?? 1.0}x)`,
		`4. Choose Execution Provider (Current: ${config.provider ?? "cpu"})`,
		`5. Change Model Type (Current: ${config.ttsModelType ?? "kokoro-en"})`,
		"Exit",
	];

	const selection = await ctx.ui.select("Pi-Yapper Configuration", menuOptions);
	if (!selection || selection === "Exit") {
		return;
	}

	if (selection.startsWith("1.")) {
		// Voice selection & preview
		const modelType = config.ttsModelType || "kokoro-en";
		const voiceOptions: string[] = [];

		if (modelType === "kokoro-en") {
			for (const v of KOKORO_EN_VOICES) {
				voiceOptions.push(`ID ${v.id}: ${v.name} (${v.accent} ${v.gender})`);
			}
		} else {
			const maxSpeakers = modelType === "kokoro-multi-lang-v1_0" ? 53 : 103;
			for (const v of KOKORO_EN_VOICES) {
				voiceOptions.push(`ID ${v.id}: ${v.name} (${v.accent} ${v.gender})`);
			}
			voiceOptions.push(`Custom ID (11-${maxSpeakers - 1})`);
		}
		voiceOptions.push("< Back to Menu");

		while (true) {
			const currentConfig = loadYapperConfig();
			const voiceSelection = await ctx.ui.select(
				`Select Voice (Current: ID ${currentConfig.speakerId ?? 0})`,
				voiceOptions,
			);
			if (!voiceSelection || voiceSelection === "< Back to Menu") {
				return handleYapConfigCommand(args, ctx);
			}

			let voiceId: number;
			if (voiceSelection.startsWith("Custom ID")) {
				const customIdStr = await ctx.ui.input("Enter Custom Voice ID number:");
				if (!customIdStr) continue;
				voiceId = Number.parseInt(customIdStr, 10);
				const maxSpeakers = modelType === "kokoro-multi-lang-v1_0" ? 53 : 103;
				if (Number.isNaN(voiceId) || voiceId < 0 || voiceId >= maxSpeakers) {
					ctx.ui.notify(`Invalid ID. Must be between 0 and ${maxSpeakers - 1}.`, "error");
					continue;
				}
			} else {
				const match = voiceSelection.match(/^ID (\d+):/);
				if (!match) continue;
				voiceId = Number.parseInt(match[1], 10);
			}

			const actionSelection = await ctx.ui.select(`Voice ID ${voiceId} Selected`, [
				"1. Preview / Test Voice",
				"2. Set as Active Voice",
				"< Cancel & Back to List",
			]);

			if (actionSelection === "1. Preview / Test Voice") {
				ctx.ui.notify(`Playing preview using voice ${voiceId}...`, "info");
				const { speakText } = await import("./yap-command.js");
				await speakText(`This is a test of voice number ${voiceId}.`, ctx, { speakerId: voiceId });
			} else if (actionSelection === "2. Set as Active Voice") {
				const updatedConfig = { ...loadYapperConfig(), speakerId: voiceId };
				saveYapperConfig(updatedConfig);
				ctx.ui.notify(`Successfully set active voice to ID ${voiceId}`, "info");
				return handleYapConfigCommand(args, ctx);
			}
		}
	}

	if (selection.startsWith("2.")) {
		const updatedConfig = { ...loadYapperConfig(), autoYap: !config.autoYap };
		saveYapperConfig(updatedConfig);
		ctx.ui.notify(`Auto-speech is now ${updatedConfig.autoYap ? "ON" : "OFF"}.`, "info");
		return handleYapConfigCommand(args, ctx);
	}

	if (selection.startsWith("3.")) {
		const speedStr = await ctx.ui.input("Enter playback speed multiplier (e.g. 1.0, 1.25, 1.5):");
		if (speedStr) {
			const speed = Number.parseFloat(speedStr);
			if (Number.isNaN(speed) || speed <= 0) {
				ctx.ui.notify("Invalid speed. Must be a positive number.", "error");
			} else {
				saveYapperConfig({ ...loadYapperConfig(), speed });
				ctx.ui.notify(`Playback speed set to ${speed}x`, "info");
			}
		}
		return handleYapConfigCommand(args, ctx);
	}

	if (selection.startsWith("4.")) {
		const providers = ["cpu", "cuda", "vulkan", "rocm", "< Back to Menu"];
		const providerSelection = await ctx.ui.select("Select ONNX Execution Provider", providers);
		if (providerSelection && providerSelection !== "< Back to Menu") {
			saveYapperConfig({ ...loadYapperConfig(), provider: providerSelection });
			ctx.ui.notify(`ONNX execution provider set to ${providerSelection}`, "info");
		}
		return handleYapConfigCommand(args, ctx);
	}

	if (selection.startsWith("5.")) {
		const models = ["kokoro-en", "kokoro-multi-lang-v1_0", "kokoro-multi-lang-v1_1", "< Back to Menu"];
		const modelSelection = await ctx.ui.select("Select TTS Model Variant", models);
		if (modelSelection && modelSelection !== "< Back to Menu") {
			saveYapperConfig({ ...loadYapperConfig(), ttsModelType: modelSelection });
			ctx.ui.notify(`TTS model variant set to ${modelSelection}. It will be verified/downloaded on next use.`, "info");
		}
		return handleYapConfigCommand(args, ctx);
	}
}
