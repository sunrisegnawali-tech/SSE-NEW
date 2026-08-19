import WebSocket from "ws";
import type { AppConfig } from "./config.js";
import { buildHeliosInstructions, type CallDirection } from "./doctrine.js";
import { CallTranscript } from "./transcript.js";

type TwilioSender = {
  sendMedia: (payload: string) => void;
  clearPlayback: () => void;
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
    headers: {
      Authorization: `Bearer ${input.config.xaiApiKey}`,
    },
  });

  let sessionReady = false;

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
