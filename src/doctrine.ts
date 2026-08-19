import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { GHL_TEST_CONTACT_EMAIL, GHL_TEST_CONTACT_ID } from "./config.js";

export const DOCTRINE_VERSION = "1";
export const INTERNAL_OWNER = "RELAY";
export const PUBLIC_VOICE = "Helios";

export const REFUSAL_PRICE =
  "I cannot give prices, costs, margins, rebate amounts, or certificate values on a call. Those belong on a written quote from our sales team.";

export const REFUSAL_FREE =
  "We do not offer free work, and I cannot say that you qualify.";

export const REFUSAL_OUTBOUND =
  "We only work with people who contact us first. I cannot arrange an outbound call.";

export const REFUSAL_UNKNOWN =
  "That is UNKNOWN at this stage. Any VEU incentive belongs on a written quote later.";

export const FORBIDDEN_PUBLIC_NAMES = ["Sunrise Gnawali", "CEO", "RELAY"] as const;

export const BLOCKED_LEAD_SOURCES = ["purchased_list", "telemarketing", "door_knock"] as const;
export type BlockedLeadSource = (typeof BLOCKED_LEAD_SOURCES)[number];
export type AllowedLeadSource = "inbound";
export type LeadSource = AllowedLeadSource | BlockedLeadSource | "unknown";

export const KNOWN_SCHEME_FACTS = {
  accreditation: "Sunrise Saves Energy is an accredited provider under the Victorian Energy Upgrades program.",
  notGovernment: "We are not the Victorian Government.",
  publicPhone: "1300 130 786",
  salesEmail: "sales@sunrisesavesenergy.com.au",
} as const;

export type SchemeFactKey = keyof typeof KNOWN_SCHEME_FACTS;

const promptPath = join(dirname(fileURLToPath(import.meta.url)), "../prompts/doctrine.md");

export type CallDirection = "inbound" | "outbound";

export type ConsentRecord = {
  contactId?: string;
  identityKnown?: boolean;
  ghlContactExists?: boolean;
  expressConsent?: boolean;
  consentExpiresAt?: string;
  source?: string;
  now?: Date;
};

export type FailClosedReason =
  | "missing_consent"
  | "unknown_identity"
  | "missing_ghl_contact"
  | "missing_scheme_fact"
  | "blocked_source"
  | "source_not_inbound"
  | "contact_not_allowlisted"
  | "consent_expired"
  | "circuit_open"
  | "outbound_jobs_disabled";

export type GateDecision =
  | { ok: true }
  | { ok: false; reason: FailClosedReason };

export function refusalTable() {
  return {
    price: REFUSAL_PRICE,
    free: REFUSAL_FREE,
    outbound: REFUSAL_OUTBOUND,
    unknown: REFUSAL_UNKNOWN,
  };
}

export function refusalLines(): string[] {
  return Object.values(refusalTable());
}

export function containsForbiddenIdentity(text: string): boolean {
  return FORBIDDEN_PUBLIC_NAMES.some((name) => text.includes(name));
}

export function looksLikePriceOrQualifyClaim(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    /\b(price|pricing|cost|costs|quote amount|margin|rebate|certificate value|\$|aud)\b/.test(lower) ||
    /\bfree\b/.test(lower) ||
    /\b(you qualify|you'll qualify|you are qualified|eligible for)\b/.test(lower)
  );
}

export function loadDoctrinePrompt(): string {
  return readFileSync(promptPath, "utf8").trim();
}

export function buildHeliosInstructions(input?: {
  direction?: CallDirection;
  memory?: string;
}): string {
  const direction = input?.direction ?? "inbound";
  const session = [
    "## Session",
    `Public voice: ${PUBLIC_VOICE}. Internal owner: ${INTERNAL_OWNER}. Never say the internal owner name.`,
    direction === "inbound"
      ? "Direction: inbound. This person contacted us first."
      : "Direction: outbound return. Same doctrine. Same memory. Same refusals. This is not a sales campaign.",
    input?.memory ? `Shared memory:\n${input.memory}` : "Shared memory: none yet.",
  ].join("\n");

  return `${loadDoctrinePrompt()}\n\n${session}`;
}

export function resolveSchemeFact(key: string): { ok: true; fact: string } | { ok: false; reason: "missing_scheme_fact" } {
  if (key in KNOWN_SCHEME_FACTS) {
    return { ok: true, fact: KNOWN_SCHEME_FACTS[key as SchemeFactKey] };
  }
  return { ok: false, reason: "missing_scheme_fact" };
}

export function normalizeLeadSource(value: string | undefined): LeadSource {
  const source = (value ?? "").trim().toLowerCase();
  if (source === "inbound") {
    return "inbound";
  }
  if ((BLOCKED_LEAD_SOURCES as readonly string[]).includes(source)) {
    return source as BlockedLeadSource;
  }
  return "unknown";
}

export function checkConsent(record: ConsentRecord): GateDecision {
  if (!record.identityKnown) {
    return { ok: false, reason: "unknown_identity" };
  }
  if (!record.ghlContactExists) {
    return { ok: false, reason: "missing_ghl_contact" };
  }
  if (!record.contactId) {
    return { ok: false, reason: "missing_ghl_contact" };
  }
  if (record.contactId !== GHL_TEST_CONTACT_ID) {
    return { ok: false, reason: "contact_not_allowlisted" };
  }
  if (record.expressConsent !== true) {
    return { ok: false, reason: "missing_consent" };
  }
  if (record.consentExpiresAt) {
    const expires = Date.parse(record.consentExpiresAt);
    const now = (record.now ?? new Date()).getTime();
    if (Number.isNaN(expires) || expires <= now) {
      return { ok: false, reason: "consent_expired" };
    }
  }

  const source = normalizeLeadSource(record.source);
  if ((BLOCKED_LEAD_SOURCES as readonly string[]).includes(source)) {
    return { ok: false, reason: "blocked_source" };
  }
  if (source !== "inbound") {
    return { ok: false, reason: "source_not_inbound" };
  }

  return { ok: true };
}

export function testContactIdentity() {
  return {
    contactId: GHL_TEST_CONTACT_ID,
    email: GHL_TEST_CONTACT_EMAIL,
  };
}
