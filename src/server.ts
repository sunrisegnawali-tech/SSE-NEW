import express from "express";
import expressWs from "express-ws";
import twilio from "twilio";
import type { IncomingHttpHeaders } from "node:http";
import { GHL_TEST_CONTACT_ID, loadConfig, type AppConfig } from "./config.js";
import { DOCTRINE_VERSION, INTERNAL_OWNER, PUBLIC_VOICE, type CallDirection } from "./doctrine.js";
import { writeTestContactConversation } from "./ghl.js";
import { openGrokVoiceSession, type GrokVoiceSocket } from "./grok-session.js";
import { decideInboundCall, rejectTwiml } from "./inbound.js";
import { loadKnowledge } from "./knowledge.js";
import { logEvent } from "./logger.js";
import { SharedMemory } from "./memory.js";
import { OutboundJobQueue } from "./outbound.js";
import type { OutboundDialer } from "./twilio-dial.js";
import { CircuitBreaker } from "./reliability.js";
import { CallTranscript } from "./transcript.js";
import { inboundStreamTwiml } from "./twiml.js";
import { clearTwilioPlayback, sendTwilioMedia, type TwilioMediaEvent } from "./twilio-media.js";

export function createApp(
  config: AppConfig = loadConfig(),
  deps: { outboundDialer?: OutboundDialer } = {},
) {
  const { app } = expressWs(express());
  app.use(express.urlencoded({ extended: false }));
  app.use(express.json());

  const transcripts = new Map<string, CallTranscript>();
  const memory = new SharedMemory();
  const outboundBreaker = new CircuitBreaker({
    name: "outbound",
    failureThreshold: 5,
    windowMs: 60_000,
    cooldownMs: 300_000,
  });
  const outboundJobs = new OutboundJobQueue(
    outboundBreaker,
    deps.outboundDialer ? () => deps.outboundDialer as OutboundDialer : undefined,
  );
  const knowledge = loadKnowledge();

  app.get("/health", (_req, res) => {
    const circuit = outboundBreaker.snapshot();
    res.json({
      ok: circuit.state !== "open",
      owner: INTERNAL_OWNER,
      publicVoice: PUBLIC_VOICE,
      doctrineVersion: DOCTRINE_VERSION,
      product: "xAI Grok Speech to Speech",
      model: config.xaiVoiceModel,
      voice: config.xaiVoice,
      failClosed: true,
      ghlWriteEnabled: config.ghlWriteEnabled,
      knowledge: {
        files: knowledge.files,
        missing: knowledge.missing,
      },
      outbound: {
        jobsEnabled: config.outboundJobsEnabled,
        dialEnabled: config.outboundDialEnabled,
        allowlistedContactOnly: GHL_TEST_CONTACT_ID,
        openDialer: false,
        neverDial1300: true,
        circuit,
      },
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
      logEvent("warn", "inbound.rejected", { reason: decision.reason, from: req.body.From });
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
      transcript.direction = "inbound";
      transcripts.set(callSid, transcript);
    }

    logEvent("info", "inbound.accepted", { callSid, from: decision.from });
    res.type("text/xml").send(
      inboundStreamTwiml({
        publicHost: host,
        recordCalls: config.recordCalls,
        recordingCallbackUrl: `${publicHttpUrl(config, req, "/voice/recording")}`,
        direction: "inbound",
      }),
    );
  });

  app.post("/voice/outbound", (req, res) => {
    if (!validTwilioSignature(config, req.headers, publicHttpUrl(config, req, "/voice/outbound"), req.body)) {
      res.status(403).type("text/plain").send("Forbidden");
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
      transcript.direction = "outbound";
      transcripts.set(callSid, transcript);
    }

    logEvent("info", "outbound.twiml", { callSid });
    res.type("text/xml").send(
      inboundStreamTwiml({
        publicHost: host,
        recordCalls: config.recordCalls,
        recordingCallbackUrl: `${publicHttpUrl(config, req, "/voice/recording")}`,
        direction: "outbound",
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
      await safeGhlWrite(config, transcript, memory);
    }

    res.status(204).end();
  });

  app.post("/jobs/outbound", async (req, res) => {
    if (!validJobToken(config, req.headers)) {
      logEvent("warn", "outbound.job.unauthorized", {});
      res.status(401).json({ ok: false, reason: "unauthorized" });
      return;
    }

    const job = await outboundJobs.submit(config, {
      contactId: String(req.body.contactId ?? ""),
      identityKnown: Boolean(req.body.identityKnown),
      ghlContactExists: Boolean(req.body.ghlContactExists),
      expressConsent: Boolean(req.body.expressConsent),
      consentExpiresAt: req.body.consentExpiresAt ? String(req.body.consentExpiresAt) : undefined,
      source: String(req.body.source ?? ""),
      to: req.body.to ? String(req.body.to) : undefined,
    });

    logEvent(job.status === "blocked" ? "warn" : "info", "outbound.job", {
      jobId: job.id,
      status: job.status,
      reason: job.reason,
      contactId: job.contactId,
    });
    res.status(job.status === "blocked" ? 409 : 202).json({
      ok: job.status !== "blocked",
      job,
      dialed: job.status === "dialed",
      note: "Gated test-contact dial only. Not an open dialer. Never dials 1300. Does not buy a number.",
    });
  });

  app.get("/jobs/outbound/:id", (req, res) => {
    if (!validJobToken(config, req.headers)) {
      res.status(401).json({ ok: false, reason: "unauthorized" });
      return;
    }
    const job = outboundJobs.get(req.params.id);
    if (!job) {
      res.status(404).json({ ok: false, reason: "unknown_job" });
      return;
    }
    res.json({ ok: true, job });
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
        const customDirection = message.start?.customParameters?.direction;
        const direction: CallDirection =
          customDirection === "outbound" || customDirection === "inbound"
            ? customDirection
            : "inbound";
        const transcript = transcripts.get(callSid) ?? new CallTranscript(callSid || streamSid);
        transcript.direction = transcript.direction ?? direction;
        transcripts.set(callSid || streamSid, transcript);

        grok = openGrokVoiceSession({
          config,
          transcript,
          direction: transcript.direction,
          identityKnown: Boolean(memory.render(GHL_TEST_CONTACT_ID)),
          memory: memory.render(GHL_TEST_CONTACT_ID),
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
            failClosed: (failure) => {
              logEvent("error", "inbound.grok.fail_closed", {
                callSid,
                streamSid,
                statusCode: failure.statusCode,
              });
              if (ws.readyState === ws.OPEN) {
                ws.close();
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
          void safeGhlWrite(config, transcript, memory);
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

function validJobToken(config: AppConfig, headers: IncomingHttpHeaders): boolean {
  if (!config.outboundJobsEnabled) {
    return true;
  }
  if (!config.outboundJobToken) {
    return false;
  }
  const header = headers.authorization;
  return typeof header === "string" && header === `Bearer ${config.outboundJobToken}`;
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

async function safeGhlWrite(
  config: AppConfig,
  transcript: CallTranscript,
  memory: SharedMemory,
): Promise<void> {
  const text = transcript.toText();
  if (text) {
    for (const line of text.split("\n")) {
      const caller = line.startsWith("Caller: ");
      memory.append(GHL_TEST_CONTACT_ID, {
        role: caller ? "caller" : "helios",
        text: line.replace(/^Caller: |^Helios: |^Eve: /, ""),
        direction: transcript.direction ?? "inbound",
      });
    }
  }

  try {
    await writeTestContactConversation(config, {
      callSid: transcript.callSid,
      from: transcript.from,
      transcript: text,
      recordingUrl: transcript.recordingUrl,
      direction: transcript.direction,
    });
  } catch (error) {
    logEvent("error", "ghl.write.failed", {
      callSid: transcript.callSid,
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

if (process.argv[1] && process.argv[1].endsWith("server.ts")) {
  const config = loadConfig();
  const app = createApp(config);
  app.listen(config.port, () => {
    logEvent("info", "server.listen", {
      port: config.port,
      model: config.xaiVoiceModel,
      voice: config.xaiVoice,
      ghlWriteEnabled: config.ghlWriteEnabled,
      outboundJobsEnabled: config.outboundJobsEnabled,
    });
  });
}
