/**
 * Minimal JSON config I/O — standalone equivalent of rpiv-config's
 * loadJsonConfig / saveJsonConfig / configPath. No TypeBox, no guidance
 * fields, no model-key codec — just the config plumbing pi-yapper needs.
 *
 * @module config-io
 */

import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

const CONFIG_FILE_MODE = 0o600;

/**
 * Resolve a config file path under `~/.config/<name>/`.
 *
 * @param name The application name directory.
 * @param file The filename within the config directory (defaults to "config.json").
 * @returns The resolved absolute path.
 */
export function configPath(name: string, file = "config.json"): string {
	return join(homedir(), ".config", name, file);
}

/**
 * Load and parse a JSON config file. Returns `{}` for missing files,
 * malformed JSON, or non-plain-object values.
 *
 * @param path The absolute path to the config file.
 * @returns The parsed object or `{}` as T.
 */
export function loadJsonConfig<T>(path: string): T {
	if (!existsSync(path)) return {} as T;
	try {
		const parsed = JSON.parse(readFileSync(path, "utf-8")) as unknown;
		if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return {} as T;
		return parsed as T;
	} catch {
		return {} as T;
	}
}

/**
 * Persist a config object as formatted JSON. Returns true on success.
 *
 * @param path The absolute path to write.
 * @param data The content to save.
 * @returns True if successful, false otherwise.
 */
export function saveJsonConfig(path: string, data: unknown): boolean {
	try {
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`, "utf-8");
	} catch {
		return false;
	}
	try {
		chmodSync(path, CONFIG_FILE_MODE);
	} catch {
		// best-effort
	}
	return true;
}
