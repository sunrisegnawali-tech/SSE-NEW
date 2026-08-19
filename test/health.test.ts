import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../src/server.js";
import { loadConfig } from "../src/config.js";
import { get } from "./helpers/http.js";

test("health endpoint reports RELAY, Helios, and fail-closed outbound", async () => {
  const app = createApp({
    ...loadConfig(),
    twilioValidateSignature: false,
    outboundJobsEnabled: false,
    outboundDialEnabled: false,
  });
  const server = app.listen(0);
  const { port } = server.address() as { port: number };

  try {
    const res = await get(port, "/health");
    const body = JSON.parse(res.body) as {
      ok: boolean;
      owner: string;
      publicVoice: string;
      failClosed: boolean;
      knowledge: { files: string[]; missing: string[] };
      outbound: { openDialer: boolean; jobsEnabled: boolean; dialEnabled: boolean; neverDial1300: boolean };
    };
    assert.equal(res.status, 200);
    assert.equal(body.owner, "RELAY");
    assert.equal(body.publicVoice, "Helios");
    assert.equal(body.failClosed, true);
    assert.equal(body.outbound.openDialer, false);
    assert.equal(body.outbound.jobsEnabled, false);
    assert.equal(body.outbound.dialEnabled, false);
    assert.equal(body.outbound.neverDial1300, true);
    assert.ok(body.knowledge.files.includes("hws-playbook.md"));
    assert.deepEqual(body.knowledge.missing, []);
  } finally {
    server.close();
  }
});
