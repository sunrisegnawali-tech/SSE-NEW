import { GHL_TEST_CONTACT_ID, type AppConfig } from "./config.js";
import { checkConsent, type ConsentRecord, type FailClosedReason, type GateDecision } from "./doctrine.js";
import { FailClosedError, type CircuitBreaker } from "./reliability.js";
import {
  createTwilioDialer,
  isForbiddenOutboundDestination,
  type OutboundDialer,
} from "./twilio-dial.js";

export type OutboundJobRequest = ConsentRecord & {
  reason?: string;
  to?: string;
};

export type OutboundJob = {
  id: string;
  contactId: string;
  status: "queued" | "blocked" | "ready" | "skipped_no_dial" | "dialed";
  reason?: FailClosedReason;
  createdAt: string;
  callSid?: string;
  to?: string;
};

export function decideOutboundJob(input: OutboundJobRequest): GateDecision {
  return checkConsent(input);
}

export function decideOutboundDial(
  config: AppConfig,
  input: OutboundJobRequest,
): GateDecision & { to?: string; from?: string } {
  if (!config.outboundJobsEnabled) {
    return { ok: false, reason: "outbound_jobs_disabled" };
  }

  const consent = decideOutboundJob(input);
  if (!consent.ok) {
    return consent;
  }

  if (input.contactId !== GHL_TEST_CONTACT_ID) {
    return { ok: false, reason: "contact_not_allowlisted" };
  }

  if (!config.outboundDialEnabled) {
    return { ok: false, reason: "outbound_dial_disabled" };
  }

  const to = (input.to ?? config.outboundTestTo ?? "").trim();
  if (!to) {
    return { ok: false, reason: "missing_destination" };
  }
  if (isForbiddenOutboundDestination(to)) {
    return { ok: false, reason: "forbidden_destination" };
  }

  const from = config.twilioFromNumber.trim();
  if (!from) {
    return { ok: false, reason: "missing_caller_id" };
  }
  if (isForbiddenOutboundDestination(from)) {
    return { ok: false, reason: "forbidden_destination" };
  }

  if (!config.publicHost) {
    return { ok: false, reason: "missing_public_host" };
  }

  return { ok: true, to, from };
}

export function assertOutboundJobAllowed(config: AppConfig, input: OutboundJobRequest): void {
  const decision = decideOutboundDial(config, input);
  if (!decision.ok) {
    throw new FailClosedError(decision.reason ?? "missing_consent");
  }
}

export class OutboundJobQueue {
  private readonly jobs = new Map<string, OutboundJob>();
  private seq = 0;

  constructor(
    private readonly breaker: CircuitBreaker,
    private readonly dialerFactory: (config: AppConfig) => OutboundDialer = createTwilioDialer,
  ) {}

  async submit(config: AppConfig, input: OutboundJobRequest): Promise<OutboundJob> {
    if (!this.breaker.allow()) {
      return this.store({
        id: this.nextId(),
        contactId: input.contactId ?? "",
        status: "blocked",
        reason: "circuit_open",
        createdAt: new Date().toISOString(),
      });
    }

    if (!config.outboundJobsEnabled) {
      return this.store({
        id: this.nextId(),
        contactId: input.contactId ?? "",
        status: "blocked",
        reason: "outbound_jobs_disabled",
        createdAt: new Date().toISOString(),
      });
    }

    const consent = decideOutboundJob(input);
    if (!consent.ok) {
      return this.store({
        id: this.nextId(),
        contactId: input.contactId ?? "",
        status: "blocked",
        reason: consent.reason,
        createdAt: new Date().toISOString(),
      });
    }

    if (!config.outboundDialEnabled) {
      this.breaker.recordSuccess();
      return this.store({
        id: this.nextId(),
        contactId: GHL_TEST_CONTACT_ID,
        status: "skipped_no_dial",
        createdAt: new Date().toISOString(),
      });
    }

    const dial = decideOutboundDial(config, input);
    if (!dial.ok) {
      return this.store({
        id: this.nextId(),
        contactId: input.contactId ?? GHL_TEST_CONTACT_ID,
        status: "blocked",
        reason: dial.reason,
        createdAt: new Date().toISOString(),
      });
    }

    try {
      const result = await this.dialerFactory(config).createCall({
        to: dial.to ?? "",
        from: dial.from ?? "",
        twimlUrl: `https://${config.publicHost}/voice/outbound`,
        statusCallbackUrl: `https://${config.publicHost}/voice/status`,
      });
      this.breaker.recordSuccess();
      return this.store({
        id: this.nextId(),
        contactId: GHL_TEST_CONTACT_ID,
        status: "dialed",
        createdAt: new Date().toISOString(),
        callSid: result.sid,
        to: result.to,
      });
    } catch {
      this.breaker.recordFailure();
      return this.store({
        id: this.nextId(),
        contactId: GHL_TEST_CONTACT_ID,
        status: "blocked",
        reason: "dial_failed",
        createdAt: new Date().toISOString(),
      });
    }
  }

  recordDialFailure(): void {
    this.breaker.recordFailure();
  }

  get(id: string): OutboundJob | undefined {
    return this.jobs.get(id);
  }

  private store(job: OutboundJob): OutboundJob {
    this.jobs.set(job.id, job);
    return job;
  }

  private nextId(): string {
    this.seq += 1;
    return `job_${this.seq.toString().padStart(4, "0")}`;
  }
}

export function isOpenDialerPath(path: string): boolean {
  return path === "/outbound-twiml" || path === "/outbound-stream";
}
