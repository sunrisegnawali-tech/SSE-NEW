import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { GHL_TEST_CONTACT_EMAIL, GHL_TEST_CONTACT_ID } from "./config.js";
import { knowledgePromptBlock, loadKnowledge } from "./knowledge.js";

export const DOCTRINE_VERSION = "2026-08-19";
export const INTERNAL_OWNER = "RELAY";
export const PUBLIC_VOICE = "Eve";

export const REFUSAL_PRICE =
  "I cannot talk money, finance, costs, or margins on a call. A rough figure only comes from our verified book, and it is not a promise.";

export const REFUSAL_FREE =
  "We do not offer free work, and I cannot say that you qualify.";

export const REFUSAL_OUTBOUND =
  "We only work with people who contact us first. I cannot arrange an outbound call.";

export const REFUSAL_UNKNOWN =
  "That is UNKNOWN. We confirm it in writing after we have the home facts.";

export const REFUSAL_GOVERNMENT_SUPPORT =
  "It depends on the eligible system, and we confirm that in the written quote.";

export const FORBIDDEN_PUBLIC_NAMES = ["Sunrise Gnawali", "CEO", "RELAY", "Helios"] as const;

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
  | "outbound_jobs_disabled"
  | "outbound_dial_disabled"
  | "forbidden_destination"
  | "missing_destination"
  | "missing_caller_id"
  | "missing_public_host"
  | "dial_failed";

export type GateDecision =
  | { ok: true }
  | { ok: false; reason: FailClosedReason };

const CERTIFICATE_NAME_RE =
  /\b(stcs?|veecs?|certificate(?:s)?(?:\s+(?:value|count|price|prices))?|trading value|small-scale technology)\b/i;

const GOVERNMENT_SUPPORT_RE =
  /\b(stcs?|veecs?|certificate(?:s)?|trading value|government support|rebate|rebates|incentive|incentives|eligible for)\b/i;

const MONEY_RE =
  /\b(price|pricing|cost|costs|quote amount|margin|margins|finance|financing|\$|aud)\b/i;

export function refusalTable() {
  return {
    price: REFUSAL_PRICE,
    free: REFUSAL_FREE,
    outbound: REFUSAL_OUTBOUND,
    unknown: REFUSAL_UNKNOWN,
    governmentSupport: REFUSAL_GOVERNMENT_SUPPORT,
  };
}

export function refusalLines(): string[] {
  return Object.values(refusalTable());
}

export function namesCertificates(text: string): boolean {
  return CERTIFICATE_NAME_RE.test(text);
}

export function looksLikeGovernmentSupportQuestion(text: string): boolean {
  return GOVERNMENT_SUPPORT_RE.test(text);
}

export function refusalForCallerText(text: string): string | undefined {
  if (looksLikeGovernmentSupportQuestion(text)) {
    return REFUSAL_GOVERNMENT_SUPPORT;
  }
  if (MONEY_RE.test(text)) {
    return REFUSAL_PRICE;
  }
  if (/\bfree\b/i.test(text) || /\b(you qualify|you'll qualify|you are qualified)\b/i.test(text)) {
    return REFUSAL_FREE;
  }
  return undefined;
}

export function containsForbiddenIdentity(text: string): boolean {
  return FORBIDDEN_PUBLIC_NAMES.some((name) => text.includes(name));
}

export function looksLikePriceOrQualifyClaim(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    /\b(price|pricing|cost|costs|quote amount|margin|finance|rebate|\$|aud)\b/.test(lower) ||
    namesCertificates(text) ||
    /\bfree\b/.test(lower) ||
    /\b(you qualify|you'll qualify|you are qualified|eligible for)\b/.test(lower)
  );
}

export function spokenTextIsSafe(text: string): boolean {
  if (namesCertificates(text)) {
    return false;
  }
  if (/\$\s*\d/.test(text) || /\b\d+\s*(aud|dollars?)\b/i.test(text)) {
    return false;
  }
  return true;
}

export function loadDoctrinePrompt(): string {
  return readFileSync(promptPath, "utf8").trim();
}

export function buildHeliosInstructions(input?: {
  direction?: CallDirection;
  memory?: string;
  identityKnown?: boolean;
}): string {
  const direction = input?.direction ?? "inbound";
  const identityKnown = input?.identityKnown ?? Boolean(input?.memory);
  const session = [
    "## Session",
    `Public voice: ${PUBLIC_VOICE}. The caller hears Eve. Helios is the CEO and must not be the spoken name. Internal owner: ${INTERNAL_OWNER}. Never say Helios, CEO, or the internal owner name.`,
    direction === "inbound"
      ? "Direction: inbound. This person contacted us first."
      : "Direction: outbound return. Same doctrine. Same memory. Same refusals. Sales consultant close. This is not a campaign.",
    identityKnown
      ? "CRM identity is present. Confirm who they are, then verify address and mobile before you go further."
      : "CRM identity is missing. Fail closed. Do not continue a close. Do not guess a name.",
    input?.memory ? `Shared memory:\n${input.memory}` : "Shared memory: none yet.",
  ].join("\n");

  return `${loadDoctrinePrompt()}\n\n${knowledgePromptBlock(loadKnowledge())}\n\n${session}`;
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
