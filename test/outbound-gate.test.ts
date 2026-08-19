import assert from "node:assert/strict";
import { test } from "node:test";
import { GHL_TEST_CONTACT_ID, loadConfig } from "../src/config.js";
import { decideOutboundJob, OutboundJobQueue } from "../src/outbound.js";
import { CircuitBreaker } from "../src/reliability.js";
import { createApp } from "../src/server.js";
import { jsonRequest } from "./helpers/http.js";

const allowed = {
  contactId: GHL_TEST_CONTACT_ID,
  identityKnown: true,
  ghlContactExists: true,
  expressConsent: true,
  source: "inbound",
  consentExpiresAt: "2099-01-01T00:00:00.000Z",
};

test("outbound job fails closed without consent or inbound source", () => {
  assert.equal(decideOutboundJob({ ...allowed, expressConsent: false }).reason, "missing_consent");
  assert.equal(decideOutboundJob({ ...allowed, source: "purchased_list" }).reason, "blocked_source");
  assert.equal(decideOutboundJob({ ...allowed, source: "telemarketing" }).reason, "blocked_source");
  assert.equal(decideOutboundJob({ ...allowed, source: "door_knock" }).reason, "blocked_source");
  assert.equal(decideOutboundJob({ ...allowed, contactId: "someone-else" }).reason, "contact_not_allowlisted");
  assert.equal(decideOutboundJob(allowed).ok, true);
});

test("gated job queue never dials and circuit-breaks after error spikes", () => {
  const breaker = new CircuitBreaker({
    name: "outbound",
    failureThreshold: 2,
    windowMs: 60_000,
    cooldownMs: 60_000,
  });
  const queue = new OutboundJobQueue(breaker);
  const config = {
    ...loadConfig(),
    outboundJobsEnabled: true,
    outboundDialEnabled: false,
  };

  const ready = queue.submit(config, allowed);
  assert.equal(ready.status, "skipped_no_dial");
  assert.equal(ready.contactId, GHL_TEST_CONTACT_ID);

  queue.recordDialFailure();
  queue.recordDialFailure();
  const blocked = queue.submit(config, allowed);
  assert.equal(blocked.status, "blocked");
  assert.equal(blocked.reason, "circuit_open");
});

test("jobs API stays gated and does not dial", async () => {
  const app = createApp({
    ...loadConfig(),
    publicHost: "helios.test",
    twilioValidateSignature: false,
    outboundJobsEnabled: true,
    outboundDialEnabled: false,
    outboundJobToken: "relay-test-token",
  });
  const server = app.listen(0);
  const { port } = server.address() as { port: number };

  try {
    const denied = await jsonRequest(port, "/jobs/outbound", allowed);
    assert.equal(denied.status, 401);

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

    const accepted = await jsonRequest(port, "/jobs/outbound", allowed, {
      Authorization: "Bearer relay-test-token",
    });
    const acceptedBody = JSON.parse(accepted.body) as { job: { status: string }; dialed: boolean };
    assert.equal(accepted.status, 202);
    assert.equal(acceptedBody.job.status, "skipped_no_dial");
    assert.equal(acceptedBody.dialed, false);
  } finally {
    server.close();
  }
});
