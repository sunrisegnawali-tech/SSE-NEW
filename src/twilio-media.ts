import type { WebSocket } from "ws";

export type TwilioMediaEvent = {
  event: string;
  streamSid?: string;
  media?: {
    track?: string;
    payload?: string;
  };
  start?: {
    streamSid?: string;
    callSid?: string;
    customParameters?: Record<string, string>;
  };
  stop?: {
    callSid?: string;
  };
};

export function sendTwilioMedia(ws: WebSocket, streamSid: string, payload: string): void {
  ws.send(
    JSON.stringify({
      event: "media",
      streamSid,
      media: { payload },
    }),
  );
}

export function clearTwilioPlayback(ws: WebSocket, streamSid: string): void {
  ws.send(
    JSON.stringify({
      event: "clear",
      streamSid,
    }),
  );
}
