import assert from "node:assert/strict";
import { test } from "node:test";
import {
  GHL_LOCATION_ID,
  GHL_TEST_CONTACT_EMAIL,
  GHL_TEST_CONTACT_ID,
  loadConfig,
} from "../src/config.js";
import {
  assertTestContactOnly,
  buildGhlInboundPayload,
  GhlContactLockError,
  GhlContactMissingError,
  resetGhlIdempotency,
  writeTestContactConversation,
} from "../src/ghl.js";

test("GHL helper refuses any contact other than the locked test contact", () => {
  resetGhlIdempotency();
  assert.throws(() => assertTestContactOnly("someone-else"), GhlContactLockError);
  assert.doesNotThrow(() => assertTestContactOnly(GHL_TEST_CONTACT_ID));
});

test("built payload can only target the existing test contact", () => {
  const payload = buildGhlInboundPayload({
    callSid: "CA123",
    from: "+61400000000",
    transcript: "Caller: hello\nHelios: hi",
    recordingUrl: "https://api.twilio.com/recordings/RE123",
  });

  assert.equal(payload.contactId, GHL_TEST_CONTACT_ID);
  assert.equal(payload.contactId, "I0TJEjUvVJ2klfbX1OPb");
  assert.equal(payload.type, "Custom");
  assert.match(payload.message, /Helios inbound call transcript/);
  assert.deepEqual(payload.attachments, ["https://api.twilio.com/recordings/RE123"]);
  assert.match(payload.idempotencyKey, /^helios-/);
});

test("GHL write is skipped when the disable switch is off", async () => {
  const calls: unknown[] = [];
  const result = await writeTestContactConversation(
    { ...loadConfig(), ghlWriteEnabled: false, ghlPrivateToken: "secret" },
    { callSid: "CA123", transcript: "hello" },
    async (url, init) => {
      calls.push({ url, init });
      return new Response("{}", { status: 200 });
    },
  );

  assert.deepEqual(result, { skipped: true });
  assert.equal(calls.length, 0);
});

test("enabled GHL write posts only to the test contact at the locked location", async () => {
  resetGhlIdempotency();
  let seen: { url: string; body: Record<string, unknown> } | undefined;

  const result = await writeTestContactConversation(
    {
      ...loadConfig(),
      ghlWriteEnabled: true,
      ghlPrivateToken: "secret",
      ghlLocationId: GHL_LOCATION_ID,
      ghlTestContactId: GHL_TEST_CONTACT_ID,
    },
    { callSid: "CA999", transcript: "Caller: quote please" },
    async (url, init) => {
      seen = {
        url: String(url),
        body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
      };
      return new Response("{}", { status: 200 });
    },
  );

  assert.deepEqual(result, { skipped: false, status: 200 });
  assert.equal(seen?.url, "https://services.leadconnectorhq.com/conversations/messages/inbound");
  assert.equal(seen?.body.contactId, "I0TJEjUvVJ2klfbX1OPb");
  assert.equal(seen?.body.locationId, "Z0KEmcSTVf0Vvc4GzrwK");
  assert.equal(seen?.body.email, GHL_TEST_CONTACT_EMAIL);
  assert.notEqual(seen?.body.contactId, "third-contact");
});

test("enabled GHL write is idempotent and never creates a contact", async () => {
  resetGhlIdempotency();
  const calls: string[] = [];
  const fetchImpl: typeof fetch = async (url, init) => {
    calls.push(`${init?.method ?? "GET"} ${String(url)}`);
    return new Response("{}", { status: 200 });
  };
  const config = {
    ...loadConfig(),
    ghlWriteEnabled: true,
    ghlPrivateToken: "secret",
    ghlLocationId: GHL_LOCATION_ID,
    ghlTestContactId: GHL_TEST_CONTACT_ID,
  };
  const input = { callSid: "CA_IDEMP", transcript: "Caller: hello" };

  const first = await writeTestContactConversation(config, input, fetchImpl);
  const second = await writeTestContactConversation(config, input, fetchImpl);

  assert.deepEqual(first, { skipped: false, status: 200 });
  assert.deepEqual(second, { skipped: false, status: 200, idempotent: true });
  assert.equal(calls.filter((line) => line.startsWith("POST")).length, 1);
  assert.equal(calls.some((line) => line.includes("/contacts/") && !line.includes("messages")), true);
  assert.equal(calls.some((line) => line.includes("/contacts/") && line.startsWith("POST")), false);
});

test("enabled GHL write fails closed when the test contact is missing", async () => {
  resetGhlIdempotency();
  await assert.rejects(
    () =>
      writeTestContactConversation(
        {
          ...loadConfig(),
          ghlWriteEnabled: true,
          ghlPrivateToken: "secret",
          ghlLocationId: GHL_LOCATION_ID,
          ghlTestContactId: GHL_TEST_CONTACT_ID,
        },
        { callSid: "CA_MISSING", transcript: "nope" },
        async () => new Response("missing", { status: 404 }),
      ),
    GhlContactMissingError,
  );
});

test("enabled GHL write refuses a drifted contact id", async () => {
  await assert.rejects(
    () =>
      writeTestContactConversation(
        {
          ...loadConfig(),
          ghlWriteEnabled: true,
          ghlPrivateToken: "secret",
          ghlTestContactId: "another-contact",
        },
        { callSid: "CA999", transcript: "nope" },
      ),
    GhlContactLockError,
  );
});
