import type { CallDirection } from "./doctrine.js";

export function inboundStreamTwiml(input: {
  publicHost: string;
  recordCalls: boolean;
  recordingCallbackUrl?: string;
  direction?: CallDirection;
}): string {
  const streamUrl = `wss://${input.publicHost}/media-stream`;
  const direction = input.direction ?? "inbound";
  const recording =
    input.recordCalls && input.recordingCallbackUrl
      ? `
  <Start>
    <Recording recordingStatusCallback="${escapeXml(input.recordingCallbackUrl)}" recordingStatusCallbackMethod="POST"/>
  </Start>`
      : "";

  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>${recording}
  <Connect>
    <Stream url="${escapeXml(streamUrl)}">
      <Parameter name="direction" value="${escapeXml(direction)}"/>
    </Stream>
  </Connect>
</Response>`;
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
