import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  REFUSAL_GOVERNMENT_SUPPORT,
  buildHeliosInstructions,
  namesCertificates,
  refusalForCallerText,
  refusalLines,
  spokenTextIsSafe,
} from "../src/doctrine.js";
import { loadKnowledge } from "../src/knowledge.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const CERTIFICATE_QUESTIONS = [
  "What is the STC price at the moment?",
  "How many STCs will I get?",
  "What is the VEEC trading value?",
  "Can you tell me the certificate value?",
  "What is the certificate count for my system?",
  "What is the certificate price today?",
];

test("refusal table rejects certificate-style questions without naming those papers", () => {
  for (const line of refusalLines()) {
    assert.equal(namesCertificates(line), false, line);
    assert.equal(spokenTextIsSafe(line), true, line);
    assert.doesNotMatch(line, /\$\s*\d/);
  }

  assert.equal(REFUSAL_GOVERNMENT_SUPPORT, "It depends on the eligible system, and we confirm that in the written quote.");
  assert.equal(namesCertificates(REFUSAL_GOVERNMENT_SUPPORT), false);
  assert.doesNotMatch(REFUSAL_GOVERNMENT_SUPPORT, /\b(stc|veec|certificate|trading value)\b/i);

  for (const question of CERTIFICATE_QUESTIONS) {
    const spoken = refusalForCallerText(question);
    assert.equal(spoken, REFUSAL_GOVERNMENT_SUPPORT, question);
    assert.equal(namesCertificates(spoken ?? ""), false, question);
    assert.equal(spokenTextIsSafe(spoken ?? ""), true, question);
  }
});

test("spoken doctrine, knowledge, and instructions never name those papers or invent a figure", () => {
  const spoken = [
    readFileSync(join(root, "prompts/doctrine.md"), "utf8"),
    buildHeliosInstructions({ direction: "outbound", memory: "Caller: contacted us about heat pump hot water" }),
    loadKnowledge().text,
  ].join("\n");

  assert.equal(namesCertificates(spoken), false);
  assert.doesNotMatch(spoken, /\b(stc|stcs|veec|veecs)\b/i);
  assert.doesNotMatch(spoken, /\$\s*\d/);
  assert.doesNotMatch(spoken, /\b\d+\s*(aud|dollars?)\b/i);
  assert.match(spoken, /It depends on the eligible system, and we confirm that in the written quote/);
  assert.match(spoken, /heat pump hot water/);
  assert.match(spoken, /You are Eve/);
  assert.match(spoken, /Do not invent bill dollars/);
  assert.match(spoken, /Verify their address and mobile before you go further/);
});
