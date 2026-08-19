import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const HELIOS_VOICE_ID = "eve";

const promptPath = join(dirname(fileURLToPath(import.meta.url)), "../prompts/helios.md");

export function buildHeliosInstructions(): string {
  return readFileSync(promptPath, "utf8").trim();
}
