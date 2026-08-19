import assert from "node:assert/strict";
import { test } from "node:test";
import { loadConfig } from "../src/config.js";
import { grokRealtimeHeaders, grokRealtimeUrl } from "../src/grok-session.js";

test("Grok Speech to Speech URL is the documented realtime endpoint", () => {
  const url = grokRealtimeUrl({
    ...loadConfig(),
    xaiRealtimeUrl: "wss://api.x.ai/v1/realtime",
    xaiVoiceModel: "grok-voice-latest",
  });
  assert.equal(url, "wss://api.x.ai/v1/realtime?model=grok-voice-latest");
});

test("Grok realtime handshake uses Bearer auth and no subprotocol", () => {
  const headers = grokRealtimeHeaders("test-key");
  assert.deepEqual(headers, { Authorization: "Bearer test-key" });
  assert.equal(Object.keys(headers).length, 1);
});
