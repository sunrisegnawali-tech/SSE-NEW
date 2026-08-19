import assert from "node:assert/strict";
import { test } from "node:test";
import { knowledgePromptBlock, loadKnowledge, verifiedRoughQuote } from "../src/knowledge.js";

test("knowledge folder loads at boot and missing quotes stay UNKNOWN", () => {
  const pack = loadKnowledge(true);
  assert.deepEqual(pack.missing, []);
  assert.ok(pack.files.includes("hws-playbook.md"));
  assert.ok(pack.files.includes("sales-academy.md"));
  assert.ok(pack.files.includes("quote-book.md"));
  assert.match(pack.text, /Heat pump hot water rough quote: UNKNOWN/);
  assert.match(knowledgePromptBlock(pack), /Verified knowledge/);
  assert.deepEqual(verifiedRoughQuote("hws", pack), { ok: false, reason: "UNKNOWN" });
  assert.deepEqual(verifiedRoughQuote("battery", pack), { ok: false, reason: "UNKNOWN" });
});
