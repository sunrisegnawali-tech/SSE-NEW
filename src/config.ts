import "dotenv/config";

export const GHL_LOCATION_ID = "Z0KEmcSTVf0Vvc4GzrwK";
export const GHL_TEST_CONTACT_ID = "I0TJEjUvVJ2klfbX1OPb";
export const GHL_TEST_CONTACT_EMAIL = "hisunriseg@gmail.com";

export const PUBLIC_COMPANY_PHONE = "1300 130 786";
export const SALES_EMAIL = "sales@sunrisesavesenergy.com.au";

function envFlag(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined || raw === "") {
    return fallback;
  }
  return ["1", "true", "yes", "on"].includes(raw.trim().toLowerCase());
}

function csv(name: string): string[] {
  return (process.env[name] ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

export function loadConfig() {
  return {
    port: Number(process.env.PORT || 3000),
    publicHost: (process.env.PUBLIC_HOST ?? "").replace(/^https?:\/\//, "").replace(/\/$/, ""),
    twilioAccountSid: process.env.TWILIO_ACCOUNT_SID ?? "",
    twilioAuthToken: process.env.TWILIO_AUTH_TOKEN ?? "",
    twilioValidateSignature: envFlag("TWILIO_VALIDATE_SIGNATURE", true),
    recordCalls: envFlag("RECORD_CALLS", false),
    xaiApiKey: process.env.XAI_API_KEY ?? "",
    xaiRealtimeUrl: process.env.XAI_REALTIME_URL ?? "wss://api.x.ai/v1/realtime",
    xaiVoiceModel: process.env.XAI_VOICE_MODEL ?? "grok-voice-latest",
    xaiVoice: (process.env.XAI_VOICE ?? "eve").toLowerCase(),
    ghlPrivateToken: process.env.GHL_PRIVATE_TOKEN ?? "",
    ghlLocationId: process.env.GHL_LOCATION_ID ?? GHL_LOCATION_ID,
    ghlTestContactId: process.env.GHL_TEST_CONTACT_ID ?? GHL_TEST_CONTACT_ID,
    ghlWriteEnabled: envFlag("GHL_WRITE_ENABLED", false),
    inboundAllowedFrom: csv("INBOUND_ALLOWED_FROM"),
    twilioFromNumber: (process.env.TWILIO_FROM_NUMBER ?? "").trim(),
    outboundTestTo: (process.env.OUTBOUND_TEST_TO ?? "").trim(),
    outboundJobsEnabled: envFlag("OUTBOUND_JOBS_ENABLED", true),
    outboundDialEnabled: envFlag("OUTBOUND_DIAL_ENABLED", true),
    outboundJobToken: process.env.OUTBOUND_JOB_TOKEN ?? "",
  };
}

export type AppConfig = ReturnType<typeof loadConfig>;
