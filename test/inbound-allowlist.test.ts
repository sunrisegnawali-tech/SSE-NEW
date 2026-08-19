import assert from "node:assert/strict";
import { test } from "node:test";
import request from "./helpers/http.js";
import { decideInboundCall, rejectTwiml } from "../src/inbound.js";
import { createApp } from "../src/server.js";
import { loadConfig } from "../src/config.js";

test("accepts inbound when the allowlist is empty", () => {
  const decision = decideInboundCall({
    direction: "inbound",
    from: "+61400000000",
    allowedFrom: [],
  });
  assert.equal(decision.ok, true);
});

test("accepts only allowlisted inbound callers", () => {
  const allowed = decideInboundCall({
    direction: "inbound",
    from: "+61 400 000 000",
    allowedFrom: ["+61400000000"],
  });
  const blocked = decideInboundCall({
    direction: "inbound",
    from: "+61411111111",
    allowedFrom: ["+61400000000"],
  });
  assert.equal(allowed.ok, true);
  assert.equal(blocked.ok, false);
  if (!blocked.ok) {
    assert.equal(blocked.reason, "caller_not_allowlisted");
  }
});

test("inbound webhook allowlist rejects a caller not on the list", async () => {
  const app = createApp({
    ...loadConfig(),
    publicHost: "helios.test",
    twilioValidateSignature: false,
    inboundAllowedFrom: ["+61400000000"],
  });
  const server = app.listen(0);
  const { port } = server.address() as { port: number };

  try {
    const blocked = await request(port, "/voice", {
      Direction: "inbound",
      From: "+61411111111",
      CallSid: "CA_BLOCKED",
    });
    assert.equal(blocked.status, 200);
    assert.equal(blocked.body, rejectTwiml());

    const allowed = await request(port, "/voice", {
      Direction: "inbound",
      From: "+61400000000",
      CallSid: "CA_OK",
    });
    assert.match(allowed.body, /<Stream url="wss:\/\/helios.test\/media-stream"\/>/);
  } finally {
    server.close();
  }
});
