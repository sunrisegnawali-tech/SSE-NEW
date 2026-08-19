import type { IncomingMessage } from "node:http";
import WebSocket from "ws";
import type { AppConfig } from "./config.js";
import { buildHeliosInstructions, type CallDirection } from "./doctrine.js";
import { logEvent } from "./logger.js";
import { CallTranscript } from "./transcript.js";

export type GrokHandshakeFailure = {
  statusCode?: number;
  body?: string;
  message: string;
};

type TwilioSender = {
  sendMedia: (payload: string) => void;
  clearPlayback: () => void;
  failClosed: (failure: GrokHandshakeFailure) => void;
};

export type GrokVoiceSocket = {
  appendPcmu: (audio: string) => void;
  close: () => void;
  isSessionReady: () => boolean;
};

export function grokRealtimeUrl(config: AppConfig): string {
  const url = new URL(config.xaiRealtimeUrl);
  url.searchParams.set("model", config.xaiVoiceModel);
  return url.toString();
}

/** Server-side handshake from current xAI Speech to Speech docs. No subprotocol. */
export function grokRealtimeHeaders(apiKey: string): { Authorization: string } {
  return { Authorization: `Bearer ${apiKey}` };
}

export function redactHandshakeSecrets(text: string): string {
  return text
    .replace(/Bearer\s+[^\s"'\\]+/gi, "Bearer [redacted]")
    .replace(/\bxai-[A-Za-z0-9_-]+/gi, "[redacted]");
}

export function statusCodeFromWsError(error: { message?: string }): number | undefined {
  const match = /Unexpected server response:\s*(\d+)/i.exec(String(error.message ?? ""));
  return match ? Number(match[1]) : undefined;
}

function readLimitedBody(res: IncomingMessage, limit = 4096): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;

    const finish = () => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      res.removeListener("data", onData);
      res.removeListener("end", finish);
      res.removeListener("error", finish);
      resolve(Buffer.concat(chunks).toString("utf8"));
    };

    const onData = (chunk: Buffer | string) => {
      if (size >= limit) {
        return;
      }
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      chunks.push(buf.subarray(0, limit - size));
      size += buf.length;
    };

    const timer = setTimeout(finish, 1000);
    res.on("data", onData);
    res.on("end", finish);
    res.on("error", finish);
  });
}

export function buildSessionUpdate(
  config: AppConfig,
  session?: { direction?: CallDirection; memory?: string; identityKnown?: boolean },
) {
  return {
    type: "session.update",
    session: {
      instructions: buildHeliosInstructions(session),
      voice: config.xaiVoice,
      turn_detection: { type: "server_vad" },
      audio: {
        input: {
          format: { type: "audio/pcmu" },
          transcription: {
            model: "grok-transcribe",
            language_hint: "en",
            keyterms: [
              "Helios",
              "Sunrise Saves Energy",
              "Victorian Energy Upgrades",
              "VEU",
              "heat pump",
              "hot water",
              "battery",
            ],
          },
        },
        output: {
          format: { type: "audio/pcmu" },
        },
      },
      replace: {
        VEU: "V E U",
        "1300 130 786": "one three hundred one three zero seven eight six",
      },
    },
  };
}

export function openGrokVoiceSession(input: {
  config: AppConfig;
  transcript: CallTranscript;
  twilio: TwilioSender;
  direction?: CallDirection;
  memory?: string;
  identityKnown?: boolean;
}): GrokVoiceSocket {
  if (!input.config.xaiApiKey) {
    throw new Error("XAI_API_KEY is required for a Grok voice session.");
  }

  const grok = new WebSocket(grokRealtimeUrl(input.config), {
    headers: grokRealtimeHeaders(input.config.xaiApiKey),
  });

  let sessionReady = false;
  let handshakeFailed = false;

  const failClosed = (failure: GrokHandshakeFailure) => {
    if (handshakeFailed) {
      return;
    }
    handshakeFailed = true;
    sessionReady = false;
    const safe: GrokHandshakeFailure = {
      statusCode: failure.statusCode,
      message: redactHandshakeSecrets(failure.message),
      ...(failure.body
        ? { body: redactHandshakeSecrets(failure.body).slice(0, 2048) }
        : {}),
    };
    logEvent("error", "grok.handshake.failed", {
      statusCode: safe.statusCode,
      message: safe.message,
      ...(safe.body ? { body: safe.body } : {}),
    });
    if (grok.readyState === WebSocket.OPEN || grok.readyState === WebSocket.CONNECTING) {
      grok.close();
    }
    input.twilio.failClosed(safe);
  };

  grok.on("unexpected-response", (req, res) => {
    void readLimitedBody(res).then((body) => {
      req.destroy();
      failClosed({
        statusCode: res.statusCode,
        body: body || undefined,
        message: `Unexpected server response: ${res.statusCode ?? "unknown"}`,
      });
    });
  });

  grok.on("error", (error: Error) => {
    failClosed({
      statusCode: statusCodeFromWsError(error),
      message: error.message,
    });
  });

  grok.on("open", () => {
    grok.send(
      JSON.stringify(
        buildSessionUpdate(input.config, {
          direction: input.direction,
          memory: input.memory,
          identityKnown: input.identityKnown,
        }),
      ),
    );
  });

  grok.on("message", (raw) => {
    let event: Record<string, unknown>;
    try {
      event = JSON.parse(raw.toString()) as Record<string, unknown>;
    } catch {
      return;
    }

    const type = String(event.type ?? "");

    if (type === "session.updated") {
      sessionReady = true;
      grok.send(JSON.stringify({ type: "response.create" }));
      return;
    }

    if (type === "response.output_audio.delta" && typeof event.delta === "string") {
      input.twilio.sendMedia(event.delta);
      return;
    }

    if (type === "response.output_audio_transcript.delta" && typeof event.delta === "string") {
      input.transcript.addHeliosDelta(event.delta);
      return;
    }

    if (type === "response.done" || type === "response.cancelled") {
      input.transcript.flushHelios();
      return;
    }

    if (
      type === "conversation.item.input_audio_transcription.completed" &&
      typeof event.transcript === "string"
    ) {
      input.transcript.addCaller(event.transcript);
      return;
    }

    if (type === "input_audio_buffer.speech_started") {
      input.twilio.clearPlayback();
      return;
    }

    if (type === "error") {
      console.error("Grok session error", event);
    }
  });

  return {
    isSessionReady: () => sessionReady,
    appendPcmu: (base64Audio: string) => {
      if (!sessionReady || grok.readyState !== WebSocket.OPEN) {
        return;
      }
      grok.send(
        JSON.stringify({
          type: "input_audio_buffer.append",
          audio: base64Audio,
        }),
      );
    },
    close: () => {
      if (grok.readyState === WebSocket.OPEN || grok.readyState === WebSocket.CONNECTING) {
        grok.close();
      }
    },
  };
}
