import express from "express";
import expressWs from "express-ws";
import twilio from "twilio";
import type { IncomingHttpHeaders } from "node:http";
import { loadConfig, type AppConfig } from "./config.js";
import { writeTestContactConversation } from "./ghl.js";
import { openGrokVoiceSession, type GrokVoiceSocket } from "./grok-session.js";
import { decideInboundCall, rejectTwiml } from "./inbound.js";
import { CallTranscript } from "./transcript.js";
import { inboundStreamTwiml } from "./twiml.js";
import { clearTwilioPlayback, sendTwilioMedia, type TwilioMediaEvent } from "./twilio-media.js";

export function createApp(config: AppConfig = loadConfig()) {
  const { app } = expressWs(express());
  app.use(express.urlencoded({ extended: false }));
  app.use(express.json());

  const transcripts = new Map<string, CallTranscript>();

  app.get("/health", (_req, res) => {
    res.json({
      ok: true,
      product: "xAI Grok Speech to Speech",
      model: config.xaiVoiceModel,
      voice: config.xaiVoice,
      inboundOnly: true,
      ghlWriteEnabled: config.ghlWriteEnabled,
    });
  });

  app.post("/voice", (req, res) => {
    if (!validTwilioSignature(config, req.headers, publicHttpUrl(config, req, "/voice"), req.body)) {
      res.status(403).type("text/plain").send("Forbidden");
      return;
    }

    const decision = decideInboundCall({
      direction: String(req.body.Direction ?? ""),
      from: String(req.body.From ?? ""),
      allowedFrom: config.inboundAllowedFrom,
    });

    if (!decision.ok) {
      res.type("text/xml").send(rejectTwiml());
      return;
    }

    const host = resolvePublicHost(config, req);
    if (!host) {
      res.status(500).type("text/plain").send("PUBLIC_HOST is required so Twilio can open the media stream.");
      return;
    }

    const callSid = String(req.body.CallSid ?? "");
    if (callSid) {
      const transcript = transcripts.get(callSid) ?? new CallTranscript(callSid);
      transcript.from = decision.from;
      transcripts.set(callSid, transcript);
    }

    res.type("text/xml").send(
      inboundStreamTwiml({
        publicHost: host,
        recordCalls: config.recordCalls,
        recordingCallbackUrl: `${publicHttpUrl(config, req, "/voice/recording")}`,
      }),
    );
  });

  app.post("/voice/status", (req, res) => {
    if (!validTwilioSignature(config, req.headers, publicHttpUrl(config, req, "/voice/status"), req.body)) {
      res.status(403).send("Forbidden");
      return;
    }
    res.status(204).end();
  });

  app.post("/voice/recording", async (req, res) => {
    if (!validTwilioSignature(config, req.headers, publicHttpUrl(config, req, "/voice/recording"), req.body)) {
      res.status(403).send("Forbidden");
      return;
    }

    const callSid = String(req.body.CallSid ?? "");
    const recordingUrl = String(req.body.RecordingUrl ?? "");
    if (callSid && recordingUrl) {
      const transcript = transcripts.get(callSid) ?? new CallTranscript(callSid);
      transcript.recordingUrl = recordingUrl;
      transcripts.set(callSid, transcript);
      await safeGhlWrite(config, transcript);
    }

    res.status(204).end();
  });

  app.ws("/media-stream", (ws) => {
    let streamSid = "";
    let callSid = "";
    let grok: GrokVoiceSocket | undefined;

    ws.on("message", (raw) => {
      let message: TwilioMediaEvent;
      try {
        message = JSON.parse(raw.toString()) as TwilioMediaEvent;
      } catch {
        return;
      }

      if (message.event === "start") {
        streamSid = message.start?.streamSid ?? "";
        callSid = message.start?.callSid ?? "";
        const transcript = transcripts.get(callSid) ?? new CallTranscript(callSid || streamSid);
        transcripts.set(callSid || streamSid, transcript);

        grok = openGrokVoiceSession({
          config,
          transcript,
          twilio: {
            sendMedia: (payload) => {
              if (streamSid) {
                sendTwilioMedia(ws, streamSid, payload);
              }
            },
            clearPlayback: () => {
              if (streamSid) {
                clearTwilioPlayback(ws, streamSid);
              }
            },
          },
        });
        return;
      }

      if (message.event === "media" && message.media?.payload && grok) {
        grok.appendPcmu(message.media.payload);
        return;
      }

      if (message.event === "stop") {
        const sid = message.stop?.callSid || callSid;
        const transcript = transcripts.get(sid);
        if (transcript) {
          void safeGhlWrite(config, transcript);
        }
        grok?.close();
      }
    });

    ws.on("close", () => {
      grok?.close();
    });
  });

  return app;
}

function resolvePublicHost(config: AppConfig, req: { get(name: string): string | undefined }): string {
  if (config.publicHost) {
    return config.publicHost;
  }
  return (req.get("host") ?? "").replace(/^https?:\/\//, "");
}

function publicHttpUrl(
  config: AppConfig,
  req: { get(name: string): string | undefined; protocol?: string },
  path: string,
): string {
  const host = resolvePublicHost(config, req);
  const proto = config.publicHost ? "https" : req.protocol || "https";
  return `${proto}://${host}${path}`;
}

function validTwilioSignature(
  config: AppConfig,
  headers: IncomingHttpHeaders,
  url: string,
  body: Record<string, unknown>,
): boolean {
  if (!config.twilioValidateSignature || !config.twilioAuthToken) {
    return true;
  }

  const signature = headers["x-twilio-signature"];
  if (typeof signature !== "string") {
    return false;
  }

  const params = Object.fromEntries(
    Object.entries(body).map(([key, value]) => [key, String(value ?? "")]),
  );
  return twilio.validateRequest(config.twilioAuthToken, signature, url, params);
}

async function safeGhlWrite(config: AppConfig, transcript: CallTranscript): Promise<void> {
  try {
    await writeTestContactConversation(config, {
      callSid: transcript.callSid,
      from: transcript.from,
      transcript: transcript.toText(),
      recordingUrl: transcript.recordingUrl,
    });
  } catch (error) {
    console.error("GHL post-call write failed", error);
  }
}

if (process.argv[1] && process.argv[1].endsWith("server.ts")) {
  const config = loadConfig();
  const app = createApp(config);
  app.listen(config.port, () => {
    console.log(`Helios inbound voice on http://localhost:${config.port}`);
    console.log(`Twilio Voice webhook: POST /voice`);
    console.log(`Grok product: Speech to Speech ${config.xaiVoiceModel} voice=${config.xaiVoice}`);
    console.log(`GHL write: ${config.ghlWriteEnabled ? "enabled (test contact only)" : "disabled"}`);
  });
}
