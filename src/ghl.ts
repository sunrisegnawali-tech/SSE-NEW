import { createHash } from "node:crypto";
import {
  GHL_LOCATION_ID,
  GHL_TEST_CONTACT_EMAIL,
  GHL_TEST_CONTACT_ID,
  type AppConfig,
} from "./config.js";
import { RetryableError, retryWithBackoff } from "./reliability.js";

export const GHL_INBOUND_MESSAGES_URL =
  "https://services.leadconnectorhq.com/conversations/messages/inbound";
export const GHL_CONTACT_URL = "https://services.leadconnectorhq.com/contacts";

export type CallTranscriptWrite = {
  callSid: string;
  from?: string;
  transcript: string;
  recordingUrl?: string;
  direction?: "inbound" | "outbound";
};

export class GhlContactLockError extends Error {
  constructor(contactId: string) {
    super(`GHL write refused. Only the test contact ${GHL_TEST_CONTACT_ID} is allowed. Got ${contactId}.`);
    this.name = "GhlContactLockError";
  }
}

export class GhlContactMissingError extends Error {
  constructor() {
    super(`Fail closed: missing GHL contact ${GHL_TEST_CONTACT_ID}. No contact will be created.`);
    this.name = "GhlContactMissingError";
  }
}

const writtenKeys = new Set<string>();

export function resetGhlIdempotency(): void {
  writtenKeys.clear();
}

export function assertTestContactOnly(contactId: string): void {
  if (contactId !== GHL_TEST_CONTACT_ID) {
    throw new GhlContactLockError(contactId);
  }
}

export function transcriptIdempotencyKey(input: CallTranscriptWrite): string {
  const material = [input.callSid, input.direction ?? "inbound", input.transcript, input.recordingUrl ?? ""].join("|");
  return `helios-${createHash("sha256").update(material).digest("hex").slice(0, 24)}`;
}

export function buildGhlInboundPayload(input: CallTranscriptWrite) {
  assertTestContactOnly(GHL_TEST_CONTACT_ID);
  const direction = input.direction ?? "inbound";
  const lines = [
    `Helios ${direction} call transcript`,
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
    idempotencyKey: transcriptIdempotencyKey(input),
  };
}

export async function verifyTestContactExists(
  config: AppConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  assertTestContactOnly(config.ghlTestContactId);
  if (!config.ghlPrivateToken) {
    return false;
  }

  const response = await fetchImpl(`${GHL_CONTACT_URL}/${GHL_TEST_CONTACT_ID}`, {
    method: "GET",
    headers: ghlHeaders(config),
  });
  return response.ok;
}

export async function writeTestContactConversation(
  config: AppConfig,
  input: CallTranscriptWrite,
  fetchImpl: typeof fetch = fetch,
): Promise<{ skipped: true; reason?: string } | { skipped: false; status: number; idempotent?: boolean }> {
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
  if (writtenKeys.has(payload.idempotencyKey)) {
    return { skipped: false, status: 200, idempotent: true };
  }

  const exists = await verifyTestContactExists(config, fetchImpl);
  if (!exists) {
    throw new GhlContactMissingError();
  }

  const status = await retryWithBackoff(
    async () => {
      const response = await fetchImpl(GHL_INBOUND_MESSAGES_URL, {
        method: "POST",
        headers: ghlHeaders(config),
        body: JSON.stringify({
          ...payload,
          locationId: GHL_LOCATION_ID,
          email: GHL_TEST_CONTACT_EMAIL,
        }),
      });

      if (response.status >= 500) {
        throw new RetryableError(`GHL write failed (${response.status})`);
      }
      if (!response.ok) {
        const detail = await response.text();
        throw new Error(`GHL write failed (${response.status}): ${detail}`);
      }
      return response.status;
    },
    { attempts: 3, baseMs: 50 },
  );

  writtenKeys.add(payload.idempotencyKey);
  return { skipped: false, status };
}

function ghlHeaders(config: AppConfig): Record<string, string> {
  return {
    Authorization: `Bearer ${config.ghlPrivateToken}`,
    Version: "2021-07-28",
    "Content-Type": "application/json",
    Accept: "application/json",
  };
}
