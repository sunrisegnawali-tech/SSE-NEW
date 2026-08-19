import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { get, jsonRequest } from "./helpers/http.js";
import request from "./helpers/http.js";
import { decideInboundCall, rejectTwiml } from "../src/inbound.js";
import { REFUSAL_OUTBOUND } from "../src/policy.js";
import { createApp } from "../src/server.js";
import { loadConfig } from "../src/config.js";
import { isOpenDialerPath } from "../src/outbound.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("inbound webhook still refuses Twilio outbound Direction", () => {
  const decision = decideInboundCall({
    direction: "outbound",
    from: "+61400000000",
    allowedFrom: [],
  });
  assert.equal(decision.ok, false);
  if (!decision.ok) {
    assert.equal(decision.reason, "outbound_refused");
  }
});

test("there is no open dialer route", async () => {
  const app = createApp({
    ...loadConfig(),
    publicHost: "helios.test",
    twilioValidateSignature: false,
    outboundJobsEnabled: false,
    outboundDialEnabled: false,
  });
  const server = app.listen(0);
  const { port } = server.address() as { port: number };

  try {
    const inboundWebhook = await request(port, "/voice", {
      Direction: "outbound",
      From: "+61400000000",
      CallSid: "CA_OUT",
    });
    assert.equal(inboundWebhook.body, rejectTwiml());

    const missing = await get(port, "/outbound-twiml");
    assert.equal(missing.status, 404);

    const missingPost = await request(port, "/outbound-twiml", { To: "+61400000000" });
    assert.equal(missingPost.status, 404);

    const job = await jsonRequest(port, "/jobs/outbound", {
      contactId: "I0TJEjUvVJ2klfbX1OPb",
      identityKnown: true,
      ghlContactExists: true,
      expressConsent: true,
      source: "inbound",
    });
    const payload = JSON.parse(job.body) as { job: { status: string; reason?: string }; dialed: boolean };
    assert.equal(job.status, 409);
    assert.equal(payload.job.status, "blocked");
    assert.equal(payload.job.reason, "outbound_jobs_disabled");
    assert.equal(payload.dialed, false);
  } finally {
    server.close();
  }
});

test("inbound still answers people who contacted us first", async () => {
  const app = createApp({
    ...loadConfig(),
    publicHost: "helios.test",
    twilioValidateSignature: false,
  });
  const server = app.listen(0);
  const { port } = server.address() as { port: number };

  try {
    const inbound = await request(port, "/voice", {
      Direction: "inbound",
      From: "+61400000000",
      CallSid: "CA_IN",
    });
    assert.equal(inbound.status, 200);
    assert.match(inbound.body, /<Stream url="wss:\/\/helios.test\/media-stream">/);
    assert.match(inbound.body, /<Parameter name="direction" value="inbound"\/>/);
  } finally {
    server.close();
  }
});

test("repo does not ship an open Twilio dialer and never dials 1300", () => {
  const guarded = [
    "src/server.ts",
    "src/inbound.ts",
    "src/ghl.ts",
    "src/grok-session.ts",
    "package.json",
  ].map((file) => readFileSync(join(root, file), "utf8"));

  for (const source of guarded) {
    assert.doesNotMatch(source, /\/outbound-twiml/);
    assert.doesNotMatch(source, /outbound-stream/);
  }

  const dialer = readFileSync(join(root, "src/twilio-dial.ts"), "utf8");
  assert.match(dialer, /calls\.create/);
  assert.match(dialer, /forbidden_destination/);
  assert.doesNotMatch(dialer, /to:\s*["']1300/);

  assert.equal(isOpenDialerPath("/outbound-twiml"), true);
  assert.equal(isOpenDialerPath("/jobs/outbound"), false);
  assert.equal(isOpenDialerPath("/voice/outbound"), false);
  assert.match(readFileSync(join(root, "prompts/doctrine.md"), "utf8"), new RegExp(REFUSAL_OUTBOUND));
});
