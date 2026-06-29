/**
 * Configuration schemas and loaders for pi-yapper.
 *
 * @module yapper-config
 */

import { configPath, loadJsonConfig, saveJsonConfig } from "./config-io.js";

const CONFIG_PATH = configPath("pi-yapper", "yapper.json");

/**
 * Configuration options for the yapper extension.
 */
export interface YapperConfig {
	/** Kokoro model variant. Default: "kokoro-en" */
	readonly ttsModelType?: string;
	/** Speaker index within the model. Default: 0 */
	readonly speakerId?: number;
	/** Playback speed multiplier. Default: 1.0 */
	readonly speed?: number;
	/** Custom models storage directory. */
	readonly modelsDir?: string;
}

/**
 * Load the current yapper configuration.
 *
 * @returns The loaded configuration object.
 */
export function loadYapperConfig(): YapperConfig {
	return loadJsonConfig<YapperConfig>(CONFIG_PATH);
}

/**
 * Save the provided configuration back to disk.
 *
 * @param config The config object to save.
 * @returns True if successful, false otherwise.
 */
export function saveYapperConfig(config: YapperConfig): boolean {
	return saveJsonConfig(CONFIG_PATH, config);
}
