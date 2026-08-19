export function inboundStreamTwiml(input: {
  publicHost: string;
  recordCalls: boolean;
  recordingCallbackUrl?: string;
}): string {
  const streamUrl = `wss://${input.publicHost}/media-stream`;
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
    <Stream url="${escapeXml(streamUrl)}"/>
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
