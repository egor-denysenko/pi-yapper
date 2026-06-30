/**
 * pi-yapper — Pi extension.
 * Registers the `/yap-test` command for local, offline Text-to-Speech
 * backed by sherpa-onnx Kokoro-82M.
 *
 * @module index
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerConfigCommands } from "./src/command/config-commands.js";
import { registerYapCommand } from "./src/command/yap-command.js";

/**
 * Default entry point for the Pi extension.
 *
 * @param pi The Pi extension API surface.
 */
export default function (pi: ExtensionAPI): void {
	registerYapCommand(pi);
	registerConfigCommands(pi);
}
