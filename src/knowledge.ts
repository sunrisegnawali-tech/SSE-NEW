import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const KNOWLEDGE_VERSION = "2026-08-19";

const knowledgeDir = join(dirname(fileURLToPath(import.meta.url)), "../knowledge");

const REQUIRED_FILES = ["hws-playbook.md", "sales-academy.md", "quote-book.md"] as const;

export type KnowledgePack = {
  loadedAt: string;
  files: string[];
  missing: string[];
  text: string;
};

let cached: KnowledgePack | undefined;

export function knowledgeDirPath(): string {
  return knowledgeDir;
}

export function loadKnowledge(force = false): KnowledgePack {
  if (cached && !force) {
    return cached;
  }

  const files: string[] = [];
  const missing: string[] = [];
  const chunks: string[] = [];

  if (!existsSync(knowledgeDir)) {
    cached = {
      loadedAt: new Date().toISOString(),
      files,
      missing: [...REQUIRED_FILES],
      text: "",
    };
    return cached;
  }

  const present = new Set(readdirSync(knowledgeDir).filter((name) => name.endsWith(".md")));
  for (const name of REQUIRED_FILES) {
    if (!present.has(name)) {
      missing.push(name);
      continue;
    }
    files.push(name);
    chunks.push(`# ${name}\n${readFileSync(join(knowledgeDir, name), "utf8").trim()}`);
  }

  cached = {
    loadedAt: new Date().toISOString(),
    files,
    missing,
    text: chunks.join("\n\n"),
  };
  return cached;
}

export function knowledgePromptBlock(pack: KnowledgePack = loadKnowledge()): string {
  if (!pack.text) {
    return [
      "## Verified knowledge",
      "No knowledge files loaded. Every product figure is UNKNOWN.",
      "Confirm facts in writing after the home facts. Do not invent market prices.",
    ].join("\n");
  }

  const missing =
    pack.missing.length > 0
      ? `Missing knowledge files are UNKNOWN: ${pack.missing.join(", ")}.`
      : "Required knowledge files loaded.";

  return [
    "## Verified knowledge",
    "Use only this pack. If a fact is not here, it is UNKNOWN.",
    missing,
    pack.text,
  ].join("\n\n");
}

export function verifiedRoughQuote(product: "hws" | "battery", pack: KnowledgePack = loadKnowledge()): {
  ok: false;
  reason: "UNKNOWN";
} {
  const haystack = pack.text.toLowerCase();
  const key = product === "hws" ? "heat pump hot water rough quote" : "battery rough quote";
  if (!haystack.includes(key) || haystack.includes(`${key}: unknown`)) {
    return { ok: false, reason: "UNKNOWN" };
  }
  return { ok: false, reason: "UNKNOWN" };
}
