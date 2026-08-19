import twilio from "twilio";
import { PUBLIC_COMPANY_PHONE, type AppConfig } from "./config.js";
import { FailClosedError } from "./reliability.js";

export type OutboundCallRequest = {
  to: string;
  from: string;
  twimlUrl: string;
  statusCallbackUrl?: string;
};

export type OutboundCallResult = {
  sid: string;
  to: string;
  from: string;
};

export type OutboundDialer = {
  createCall(request: OutboundCallRequest): Promise<OutboundCallResult>;
};

export function normalizeDialNumber(value: string | undefined): string {
  return (value ?? "").replace(/[^\d+]/g, "");
}

export function isCompany1300(value: string | undefined): boolean {
  const digits = (value ?? "").replace(/\D/g, "");
  const company = PUBLIC_COMPANY_PHONE.replace(/\D/g, "");
  return digits === company || digits.endsWith(company);
}

export function isForbiddenOutboundDestination(value: string | undefined): boolean {
  const digits = (value ?? "").replace(/\D/g, "");
  if (!digits) {
    return true;
  }
  if (digits.startsWith("1300") || digits.includes("1300")) {
    return true;
  }
  return isCompany1300(value);
}

export function assertDialAllowed(request: OutboundCallRequest): void {
  if (!request.to) {
    throw new FailClosedError("missing_destination");
  }
  if (!request.from) {
    throw new FailClosedError("missing_caller_id");
  }
  if (isForbiddenOutboundDestination(request.to) || isCompany1300(request.to)) {
    throw new FailClosedError("forbidden_destination");
  }
  if (isForbiddenOutboundDestination(request.from) || isCompany1300(request.from)) {
    throw new FailClosedError("forbidden_destination");
  }
}

export function createTwilioDialer(config: AppConfig): OutboundDialer {
  return {
    async createCall(request) {
      assertDialAllowed(request);
      if (!config.twilioAccountSid || !config.twilioAuthToken) {
        throw new FailClosedError("dial_failed");
      }
      const client = twilio(config.twilioAccountSid, config.twilioAuthToken);
      const call = await client.calls.create({
        to: request.to,
        from: request.from,
        url: request.twimlUrl,
        method: "POST",
        statusCallback: request.statusCallbackUrl,
        statusCallbackMethod: request.statusCallbackUrl ? "POST" : undefined,
      });
      return { sid: call.sid, to: request.to, from: request.from };
    },
  };
}
