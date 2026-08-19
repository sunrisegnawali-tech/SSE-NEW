import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import http from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import WebSocket from "ws";
import { loadConfig } from "../src/config.js";
import {
  openGrokVoiceSession,
  redactHandshakeSecrets,
  statusCodeFromWsError,
  type GrokHandshakeFailure,
} from "../src/grok-session.js";
import { createApp } from "../src/server.js";
import { CallTranscript } from "../src/transcript.js";
import { get } from "./helpers/http.js";

const require = createRequire(import.meta.url);
const tsxCli = path.join(path.dirname(require.resolve("tsx/package.json")), "dist/cli.mjs");
const childScript = fileURLToPath(new URL("./helpers/grok-400-child.ts", import.meta.url));

function listen400(body: string): Promise<http.Server> {
  const server = http.createServer((_req, res) => {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(body);
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function serverPort(server: http.Server): number {
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("expected a TCP port");
  }
  return address.port;
}

test("redacts handshake secrets and parses ws 400 status", () => {
  assert.equal(
    redactHandshakeSecrets('Bearer xai-secret-key Authorization: "Bearer xai-secret-key"'),
    'Bearer [redacted] Authorization: "Bearer [redacted]"',
  );
  assert.equal(statusCodeFromWsError({ message: "Unexpected server response: 400" }), 400);
});

test("Grok 400 handshake does not exit the process", async () => {
  const child = spawn(process.execPath, [tsxCli, childScript], {
    env: { ...process.env, XAI_API_KEY: "test-not-a-real-key" },
  });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => {
    stdout += String(chunk);
  });
  child.stderr.on("data", (chunk) => {
    stderr += String(chunk);
  });

  const [code] = (await once(child, "close")) as [number | null];
  assert.equal(code, 0, stderr);
  assert.match(stdout, /still-alive/);
});

test("Grok 400 fails the call closed and logs status plus body", async () => {
  const body = JSON.stringify({
    error: { message: "bad handshake Bearer xai-secret-should-not-leak" },
  });
  const grokServer = await listen400(body);
  const logged: string[] = [];
  const originalError = console.error;
  console.error = (line?: unknown) => {
    logged.push(String(line ?? ""));
  };

  try {
    const failure = await new Promise<GrokHandshakeFailure>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("handshake did not fail closed")), 5000);
      openGrokVoiceSession({
        config: {
          ...loadConfig(),
          xaiApiKey: "test-not-a-real-key",
          xaiRealtimeUrl: `ws://127.0.0.1:${serverPort(grokServer)}/v1/realtime`,
          xaiVoiceModel: "grok-voice-latest",
        },
        transcript: new CallTranscript("CA_LOG"),
        twilio: {
          sendMedia() {},
          clearPlayback() {},
          failClosed(next) {
            clearTimeout(timer);
            resolve(next);
          },
        },
      });
    });

    assert.equal(failure.statusCode, 400);
    assert.match(String(failure.body), /bad handshake/);
    assert.doesNotMatch(String(failure.body), /xai-secret-should-not-leak/);
    assert.match(logged.join("\n"), /"event":"grok\.handshake\.failed"/);
    assert.match(logged.join("\n"), /"statusCode":400/);
    assert.doesNotMatch(logged.join("\n"), /xai-secret-should-not-leak/);
  } finally {
    console.error = originalError;
    grokServer.close();
  }
});

test("inbound media stream stays serving after Grok returns 400", async () => {
  const grokServer = await listen400(JSON.stringify({ error: { message: "mock 400" } }));
  const app = createApp({
    ...loadConfig(),
    twilioValidateSignature: false,
    outboundJobsEnabled: false,
    outboundDialEnabled: false,
    xaiApiKey: "test-not-a-real-key",
    xaiRealtimeUrl: `ws://127.0.0.1:${serverPort(grokServer)}/v1/realtime`,
    xaiVoiceModel: "grok-voice-latest",
  });
  const server = app.listen(0);
  const { port } = server.address() as { port: number };

  try {
    const media = new WebSocket(`ws://127.0.0.1:${port}/media-stream`);
    await once(media, "open");
    media.send(
      JSON.stringify({
        event: "start",
        start: {
          streamSid: "MZ_TEST",
          callSid: "CA_TEST",
          customParameters: { direction: "inbound" },
        },
      }),
    );
    await once(media, "close");

    const health = await get(port, "/health");
    assert.equal(health.status, 200);
    assert.equal(JSON.parse(health.body).ok, true);
  } finally {
    server.close();
    grokServer.close();
  }
});
