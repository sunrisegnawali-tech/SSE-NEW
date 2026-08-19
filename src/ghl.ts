import {
  GHL_LOCATION_ID,
  GHL_TEST_CONTACT_EMAIL,
  GHL_TEST_CONTACT_ID,
  type AppConfig,
} from "./config.js";

export const GHL_INBOUND_MESSAGES_URL =
  "https://services.leadconnectorhq.com/conversations/messages/inbound";

export type CallTranscriptWrite = {
  callSid: string;
  from?: string;
  transcript: string;
  recordingUrl?: string;
};

export class GhlContactLockError extends Error {
  constructor(contactId: string) {
    super(`GHL write refused. Only the test contact ${GHL_TEST_CONTACT_ID} is allowed. Got ${contactId}.`);
    this.name = "GhlContactLockError";
  }
}

export function assertTestContactOnly(contactId: string): void {
  if (contactId !== GHL_TEST_CONTACT_ID) {
    throw new GhlContactLockError(contactId);
  }
}

export function buildGhlInboundPayload(input: CallTranscriptWrite) {
  assertTestContactOnly(GHL_TEST_CONTACT_ID);

  const lines = [
    "Helios inbound call transcript",
    `Call SID: ${input.callSid}`,
    input.from ? `Caller: ${input.from}` : undefined,
    input.recordingUrl ? `Recording: ${input.recordingUrl}` : undefined,
    "",
    input.transcript.trim() || "(no transcript captured)",
  ].filter((line) => line !== undefined);

  return {
    type: "Custom" as const,
    contactId: GHL_TEST_CONTACT_ID,
    message: lines.join("\n"),
    attachments: input.recordingUrl ? [input.recordingUrl] : [],
  };
}

export async function writeTestContactConversation(
  config: AppConfig,
  input: CallTranscriptWrite,
  fetchImpl: typeof fetch = fetch,
): Promise<{ skipped: true } | { skipped: false; status: number }> {
  if (!config.ghlWriteEnabled) {
    return { skipped: true };
  }

  if (config.ghlLocationId !== GHL_LOCATION_ID) {
    throw new Error(`GHL location lock refused. Expected ${GHL_LOCATION_ID}.`);
  }

  assertTestContactOnly(config.ghlTestContactId);

  if (!config.ghlPrivateToken) {
    throw new Error("GHL_PRIVATE_TOKEN is required when GHL_WRITE_ENABLED is true.");
  }

  const payload = buildGhlInboundPayload(input);
  const response = await fetchImpl(GHL_INBOUND_MESSAGES_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.ghlPrivateToken}`,
      Version: "2021-07-28",
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      ...payload,
      locationId: GHL_LOCATION_ID,
      email: GHL_TEST_CONTACT_EMAIL,
    }),
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`GHL write failed (${response.status}): ${detail}`);
  }

  return { skipped: false, status: response.status };
}
