import { GHL_TEST_CONTACT_ID, type AppConfig } from "./config.js";
import { checkConsent, type ConsentRecord, type FailClosedReason } from "./doctrine.js";
import { FailClosedError, type CircuitBreaker } from "./reliability.js";

export type OutboundJobRequest = ConsentRecord & {
  reason?: string;
  to?: string;
};

export type OutboundJob = {
  id: string;
  contactId: string;
  status: "queued" | "blocked" | "ready" | "skipped_no_dial";
  reason?: FailClosedReason;
  createdAt: string;
};

export function decideOutboundJob(input: OutboundJobRequest): {
  ok: boolean;
  reason?: FailClosedReason;
} {
  return checkConsent(input);
}

export function assertOutboundJobAllowed(config: AppConfig, input: OutboundJobRequest): void {
  if (!config.outboundJobsEnabled) {
    throw new FailClosedError("outbound_jobs_disabled");
  }
  const decision = decideOutboundJob(input);
  if (!decision.ok) {
    throw new FailClosedError(decision.reason ?? "missing_consent");
  }
  if (input.contactId !== GHL_TEST_CONTACT_ID) {
    throw new FailClosedError("contact_not_allowlisted");
  }
}

export class OutboundJobQueue {
  private readonly jobs = new Map<string, OutboundJob>();
  private seq = 0;

  constructor(private readonly breaker: CircuitBreaker) {}

  submit(config: AppConfig, input: OutboundJobRequest): OutboundJob {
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

    const decision = decideOutboundJob(input);
    if (!decision.ok) {
      return this.store({
        id: this.nextId(),
        contactId: input.contactId ?? "",
        status: "blocked",
        reason: decision.reason,
        createdAt: new Date().toISOString(),
      });
    }

    const job: OutboundJob = {
      id: this.nextId(),
      contactId: GHL_TEST_CONTACT_ID,
      status: config.outboundDialEnabled ? "ready" : "skipped_no_dial",
      createdAt: new Date().toISOString(),
    };
    this.breaker.recordSuccess();
    return this.store(job);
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
