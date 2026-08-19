import assert from "node:assert/strict";
import { test } from "node:test";
import { buildHeliosInstructions } from "../src/helios-prompt.js";
import { buildSessionUpdate } from "../src/grok-session.js";
import { loadConfig } from "../src/config.js";
import {
  REFUSAL_FREE,
  REFUSAL_GOVERNMENT_SUPPORT,
  REFUSAL_OUTBOUND,
  REFUSAL_PRICE,
  REFUSAL_UNKNOWN,
  containsForbiddenIdentity,
  looksLikePriceOrQualifyClaim,
  namesCertificates,
} from "../src/policy.js";

test("Eve prompt includes the locked refusal lines", () => {
  const prompt = buildHeliosInstructions();
  assert.match(prompt, /You are Eve/);
  assert.doesNotMatch(prompt, /You are Helios/);
  assert.match(prompt, new RegExp(REFUSAL_PRICE));
  assert.match(prompt, new RegExp(REFUSAL_FREE));
  assert.match(prompt, new RegExp(REFUSAL_OUTBOUND));
  assert.match(prompt, new RegExp(REFUSAL_UNKNOWN));
  assert.match(prompt, new RegExp(REFUSAL_GOVERNMENT_SUPPORT));
  assert.doesNotMatch(prompt, /Sunrise Gnawali/);
  assert.match(prompt, /Victorian Energy Upgrades/);
  assert.match(prompt, /We are not the Victorian Government/);
  assert.equal(namesCertificates(prompt), false);
});

test("Grok session update uses the documented Speech to Speech voice path", () => {
  const session = buildSessionUpdate({
    ...loadConfig(),
    xaiVoice: "eve",
    xaiVoiceModel: "grok-voice-latest",
  });

  assert.equal(session.session.voice, "eve");
  assert.equal(session.session.audio.input.format.type, "audio/pcmu");
  assert.equal(session.session.audio.output.format.type, "audio/pcmu");
  assert.match(session.session.instructions, new RegExp(REFUSAL_PRICE));
});

test("policy flags price, free, and qualify claims", () => {
  assert.equal(looksLikePriceOrQualifyClaim("The upgrade is free"), true);
  assert.equal(looksLikePriceOrQualifyClaim("You qualify for the rebate"), true);
  assert.equal(looksLikePriceOrQualifyClaim("The cost is $1200"), true);
  assert.equal(looksLikePriceOrQualifyClaim("I can take your suburb"), false);
});

test("public face must not be a named person or CEO title", () => {
  assert.equal(containsForbiddenIdentity("Hi, this is Sunrise Gnawali"), true);
  assert.equal(containsForbiddenIdentity("I am the CEO"), true);
  assert.equal(containsForbiddenIdentity("Hi, this is Helios from Sunrise Saves Energy"), true);
  assert.equal(containsForbiddenIdentity("Hi, this is Eve from Sunrise Saves Energy"), false);
});
