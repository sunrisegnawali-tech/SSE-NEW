import assert from "node:assert/strict";
import { test } from "node:test";
import { GHL_TEST_CONTACT_ID, loadConfig } from "../src/config.js";
import type { GateDecision } from "../src/doctrine.js";
import { decideOutboundDial, decideOutboundJob, OutboundJobQueue } from "../src/outbound.js";
import { CircuitBreaker } from "../src/reliability.js";
import { createApp } from "../src/server.js";
import { isForbiddenOutboundDestination, type OutboundDialer } from "../src/twilio-dial.js";
import { jsonRequest } from "./helpers/http.js";

function failReason(decision: GateDecision): string | undefined {
  return decision.ok ? undefined : decision.reason;
}

const allowed = {
  contactId: GHL_TEST_CONTACT_ID,
  identityKnown: true,
  ghlContactExists: true,
  expressConsent: true,
  source: "inbound",
  consentExpiresAt: "2099-01-01T00:00:00.000Z",
  to: "+61400000000",
};

function mockDialer(calls: Array<{ to: string; from: string; url: string }>): OutboundDialer {
  return {
    async createCall(request) {
      calls.push({ to: request.to, from: request.from, url: request.twimlUrl });
      return { sid: "CA_TEST", to: request.to, from: request.from };
    },
  };
}

test("outbound is blocked without consent", () => {
  assert.equal(failReason(decideOutboundJob({ ...allowed, expressConsent: false })), "missing_consent");
  assert.equal(
    failReason(
      decideOutboundDial(
        { ...loadConfig(), outboundJobsEnabled: true, outboundDialEnabled: true },
        { ...allowed, expressConsent: false },
      ),
    ),
    "missing_consent",
  );
});

test("outbound is blocked for an unknown person", () => {
  assert.equal(failReason(decideOutboundJob({ ...allowed, identityKnown: false })), "unknown_identity");
  assert.equal(failReason(decideOutboundJob({ ...allowed, contactId: "someone-else" })), "contact_not_allowlisted");
  assert.equal(
    failReason(
      decideOutboundDial(
        { ...loadConfig(), outboundJobsEnabled: true, outboundDialEnabled: true },
        { ...allowed, identityKnown: false },
      ),
    ),
    "unknown_identity",
  );
});

test("outbound is allowed only for the test contact with inbound source and consent", () => {
  assert.equal(failReason(decideOutboundJob({ ...allowed, source: "purchased_list" })), "blocked_source");
  assert.equal(failReason(decideOutboundJob({ ...allowed, source: "telemarketing" })), "blocked_source");
  assert.equal(failReason(decideOutboundJob({ ...allowed, source: "door_knock" })), "blocked_source");
  assert.equal(decideOutboundJob(allowed).ok, true);

  const blockedUnknown = decideOutboundDial(
    {
      ...loadConfig(),
      publicHost: "helios.test",
      outboundJobsEnabled: true,
      outboundDialEnabled: true,
      twilioFromNumber: "+61411111111",
    },
    { ...allowed, contactId: "someone-else", identityKnown: true },
  );
  assert.equal(blockedUnknown.ok, false);
  assert.equal(blockedUnknown.reason, "contact_not_allowlisted");

  const ready = decideOutboundDial(
    {
      ...loadConfig(),
      publicHost: "helios.test",
      outboundJobsEnabled: true,
      outboundDialEnabled: true,
      twilioFromNumber: "+61411111111",
    },
    allowed,
  );
  assert.equal(ready.ok, true);
  assert.equal(ready.to, "+61400000000");
});

test("gated dial never uses 1300 and circuit-breaks after error spikes", async () => {
  assert.equal(isForbiddenOutboundDestination("1300 130 786"), true);
  assert.equal(isForbiddenOutboundDestination("+611300130786"), true);
  assert.equal(isForbiddenOutboundDestination("+61400000000"), false);

  const forbidden = decideOutboundDial(
    {
      ...loadConfig(),
      publicHost: "helios.test",
      outboundJobsEnabled: true,
      outboundDialEnabled: true,
      twilioFromNumber: "+61411111111",
    },
    { ...allowed, to: "1300 130 786" },
  );
  assert.equal(failReason(forbidden), "forbidden_destination");

  const breaker = new CircuitBreaker({
    name: "outbound",
    failureThreshold: 2,
    windowMs: 60_000,
    cooldownMs: 60_000,
  });
  const calls: Array<{ to: string; from: string; url: string }> = [];
  const queue = new OutboundJobQueue(breaker, () => mockDialer(calls));
  const config = {
    ...loadConfig(),
    publicHost: "helios.test",
    outboundJobsEnabled: true,
    outboundDialEnabled: true,
    twilioFromNumber: "+61411111111",
  };

  const skipped = await new OutboundJobQueue(new CircuitBreaker({ name: "skip" })).submit(
    { ...config, outboundDialEnabled: false },
    allowed,
  );
  assert.equal(skipped.status, "skipped_no_dial");

  const dialed = await queue.submit(config, allowed);
  assert.equal(dialed.status, "dialed");
  assert.equal(dialed.contactId, GHL_TEST_CONTACT_ID);
  assert.equal(calls[0]?.to, "+61400000000");
  assert.doesNotMatch(calls[0]?.to ?? "", /1300/);
  assert.equal(calls[0]?.url, "https://helios.test/voice/outbound");

  queue.recordDialFailure();
  queue.recordDialFailure();
  const blocked = await queue.submit(config, allowed);
  assert.equal(blocked.status, "blocked");
  assert.equal(blocked.reason, "circuit_open");
});

test("jobs API stays gated and only dials the allowlisted test contact", async () => {
  const calls: Array<{ to: string; from: string; url: string }> = [];
  const app = createApp(
    {
      ...loadConfig(),
      publicHost: "helios.test",
      twilioValidateSignature: false,
      outboundJobsEnabled: true,
      outboundDialEnabled: true,
      outboundJobToken: "relay-test-token",
      twilioFromNumber: "+61411111111",
    },
    { outboundDialer: mockDialer(calls) },
  );
  const server = app.listen(0);
  const { port } = server.address() as { port: number };

  try {
    const denied = await jsonRequest(port, "/jobs/outbound", allowed);
    assert.equal(denied.status, 401);

    const noConsent = await jsonRequest(
      port,
      "/jobs/outbound",
      { ...allowed, expressConsent: false },
      { Authorization: "Bearer relay-test-token" },
    );
    const noConsentBody = JSON.parse(noConsent.body) as { job: { reason: string }; dialed: boolean };
    assert.equal(noConsent.status, 409);
    assert.equal(noConsentBody.job.reason, "missing_consent");
    assert.equal(noConsentBody.dialed, false);

    const unknown = await jsonRequest(
      port,
      "/jobs/outbound",
      { ...allowed, identityKnown: false },
      { Authorization: "Bearer relay-test-token" },
    );
    assert.equal(JSON.parse(unknown.body).job.reason, "unknown_identity");

    const blocked = await jsonRequest(
      port,
      "/jobs/outbound",
      { ...allowed, source: "telemarketing" },
      { Authorization: "Bearer relay-test-token" },
    );
    const blockedBody = JSON.parse(blocked.body) as { job: { reason: string }; dialed: boolean };
    assert.equal(blocked.status, 409);
    assert.equal(blockedBody.job.reason, "blocked_source");
    assert.equal(blockedBody.dialed, false);

    const company = await jsonRequest(
      port,
      "/jobs/outbound",
      { ...allowed, to: "1300130786" },
      { Authorization: "Bearer relay-test-token" },
    );
    assert.equal(JSON.parse(company.body).job.reason, "forbidden_destination");
    assert.equal(JSON.parse(company.body).dialed, false);

    const accepted = await jsonRequest(port, "/jobs/outbound", allowed, {
      Authorization: "Bearer relay-test-token",
    });
    const acceptedBody = JSON.parse(accepted.body) as { job: { status: string; contactId: string }; dialed: boolean };
    assert.equal(accepted.status, 202);
    assert.equal(acceptedBody.job.status, "dialed");
    assert.equal(acceptedBody.job.contactId, GHL_TEST_CONTACT_ID);
    assert.equal(acceptedBody.dialed, true);
    assert.equal(calls.at(-1)?.to, "+61400000000");
    assert.doesNotMatch(calls.at(-1)?.to ?? "", /1300/);
  } finally {
    server.close();
  }
});
