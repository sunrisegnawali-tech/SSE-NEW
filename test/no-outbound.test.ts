import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { get } from "./helpers/http.js";
import request from "./helpers/http.js";
import { decideInboundCall, rejectTwiml } from "../src/inbound.js";
import { REFUSAL_OUTBOUND } from "../src/policy.js";
import { createApp } from "../src/server.js";
import { loadConfig } from "../src/config.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("outbound Direction is refused", () => {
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

test("voice webhook rejects outbound Direction and has no outbound routes", async () => {
  const app = createApp({
    ...loadConfig(),
    publicHost: "helios.test",
    twilioValidateSignature: false,
  });
  const server = app.listen(0);
  const { port } = server.address() as { port: number };

  try {
    const outbound = await request(port, "/voice", {
      Direction: "outbound",
      From: "+61400000000",
      CallSid: "CA_OUT",
    });
    assert.equal(outbound.body, rejectTwiml());

    const missing = await get(port, "/outbound-twiml");
    assert.equal(missing.status, 404);

    const missingPost = await request(port, "/outbound-twiml", { To: "+61400000000" });
    assert.equal(missingPost.status, 404);
  } finally {
    server.close();
  }
});

test("repo first slice does not create Twilio outbound calls", () => {
  const files = [
    "src/server.ts",
    "src/inbound.ts",
    "src/ghl.ts",
    "src/grok-session.ts",
    "package.json",
  ].map((file) => readFileSync(join(root, file), "utf8"));

  for (const source of files) {
    assert.doesNotMatch(source, /calls\.create/i);
    assert.doesNotMatch(source, /\/outbound-twiml/);
    assert.doesNotMatch(source, /outbound-stream/);
  }

  assert.match(readFileSync(join(root, "prompts/helios.md"), "utf8"), new RegExp(REFUSAL_OUTBOUND));
});
