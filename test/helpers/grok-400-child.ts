import http from "node:http";
import { loadConfig } from "../../src/config.js";
import { openGrokVoiceSession } from "../../src/grok-session.js";
import { CallTranscript } from "../../src/transcript.js";

const server = http.createServer((_req, res) => {
  res.writeHead(400, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ error: { message: "mock grok handshake 400" } }));
});

server.listen(0, "127.0.0.1", () => {
  const address = server.address();
  if (!address || typeof address === "string") {
    process.stderr.write("mock grok server failed to bind\n");
    process.exit(2);
    return;
  }

  let settled = false;
  const finish = (code: number) => {
    if (settled) {
      return;
    }
    settled = true;
    server.close();
    process.exit(code);
  };

  openGrokVoiceSession({
    config: {
      ...loadConfig(),
      xaiApiKey: "test-not-a-real-key",
      xaiRealtimeUrl: `ws://127.0.0.1:${address.port}/v1/realtime`,
      xaiVoiceModel: "grok-voice-latest",
    },
    transcript: new CallTranscript("CA_GROK_400"),
    twilio: {
      sendMedia() {},
      clearPlayback() {},
      failClosed() {
        process.stdout.write("still-alive\n");
        finish(0);
      },
    },
  });

  setTimeout(() => {
    process.stderr.write("timed out waiting for Grok 400 fail-closed\n");
    finish(2);
  }, 5000);
});
