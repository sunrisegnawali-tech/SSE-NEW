import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BLOCKED_LEAD_SOURCES,
  checkConsent,
  type GateDecision,
  buildHeliosInstructions,
  loadDoctrinePrompt,
  resolveSchemeFact,
  REFUSAL_FREE,
  REFUSAL_OUTBOUND,
  REFUSAL_PRICE,
  REFUSAL_UNKNOWN,
} from "../src/doctrine.js";
import { GHL_TEST_CONTACT_ID as LOCKED_CONTACT } from "../src/config.js";

test("inbound and outbound share one doctrine prompt", () => {
  const base = loadDoctrinePrompt();
  const inbound = buildHeliosInstructions({ direction: "inbound" });
  const outbound = buildHeliosInstructions({ direction: "outbound", memory: "Caller: suburb is Brunswick" });

  assert.equal(inbound.includes(base), true);
  assert.equal(outbound.includes(base), true);
  assert.match(inbound, /## Verified knowledge/);
  assert.match(outbound, /## Verified knowledge/);
  assert.match(inbound, /You are Eve/);
  assert.match(outbound, /You are Eve/);
  assert.doesNotMatch(inbound, /You are Helios/);
  assert.match(inbound, /Australian English/);
  assert.match(inbound, /verify address and mobile before you go further/i);
  assert.match(inbound, /Do not invent bill dollars/);
  assert.match(inbound, /Helios is the CEO/);
  assert.match(inbound, new RegExp(REFUSAL_PRICE));
  assert.match(outbound, new RegExp(REFUSAL_FREE));
  assert.match(base, new RegExp(REFUSAL_OUTBOUND));
  assert.match(base, new RegExp(REFUSAL_UNKNOWN));
  assert.doesNotMatch(base, /Sunrise Gnawali/);
  assert.match(outbound, /Shared memory:\nCaller: suburb is Brunswick/);
  assert.match(outbound, /Sales consultant close/);
});

test("consent check fails closed on blocked sources and missing facts", () => {
  const good = checkConsent({
    contactId: LOCKED_CONTACT,
    identityKnown: true,
    ghlContactExists: true,
    expressConsent: true,
    source: "inbound",
    consentExpiresAt: "2099-01-01T00:00:00.000Z",
  });
  assert.equal(good.ok, true);

  assert.equal(failReason(checkConsent({ identityKnown: false, ghlContactExists: true, expressConsent: true, source: "inbound" })), "unknown_identity");
  assert.equal(failReason(checkConsent({ identityKnown: true, ghlContactExists: false, expressConsent: true, source: "inbound", contactId: LOCKED_CONTACT })), "missing_ghl_contact");
  assert.equal(failReason(checkConsent({ identityKnown: true, ghlContactExists: true, expressConsent: false, source: "inbound", contactId: LOCKED_CONTACT })), "missing_consent");
  assert.equal(failReason(checkConsent({ identityKnown: true, ghlContactExists: true, expressConsent: true, source: "unknown", contactId: LOCKED_CONTACT })), "source_not_inbound");
  assert.equal(
    failReason(checkConsent({
      identityKnown: true,
      ghlContactExists: true,
      expressConsent: true,
      source: "inbound",
      contactId: LOCKED_CONTACT,
      consentExpiresAt: "2020-01-01T00:00:00.000Z",
    })),
    "consent_expired",
  );

  for (const source of BLOCKED_LEAD_SOURCES) {
    const blocked = checkConsent({
      contactId: LOCKED_CONTACT,
      identityKnown: true,
      ghlContactExists: true,
      expressConsent: true,
      source,
    });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.reason, "blocked_source");
  }
});

test("missing scheme facts fail closed", () => {
  assert.equal(resolveSchemeFact("accreditation").ok, true);
  assert.deepEqual(resolveSchemeFact("rebate_amount"), { ok: false, reason: "missing_scheme_fact" });
  assert.deepEqual(resolveSchemeFact("certificate_value"), { ok: false, reason: "missing_scheme_fact" });
});

function failReason(decision: GateDecision): string | undefined {
  return decision.ok ? undefined : decision.reason;
}
