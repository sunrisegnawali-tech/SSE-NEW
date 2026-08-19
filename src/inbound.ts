export type InboundDecision =
  | { ok: true; from: string }
  | { ok: false; reason: "outbound_refused" | "caller_not_allowlisted" };

export function normalizePhone(value: string | undefined): string {
  return (value ?? "").replace(/[^\d+]/g, "");
}

export function isInboundDirection(direction: string | undefined): boolean {
  const value = (direction ?? "inbound").trim().toLowerCase();
  return value === "inbound" || value === "incoming";
}

export function decideInboundCall(input: {
  direction?: string;
  from?: string;
  allowedFrom: string[];
}): InboundDecision {
  if (!isInboundDirection(input.direction)) {
    return { ok: false, reason: "outbound_refused" };
  }
  // The inbound webhook answers people who contacted us first.
  // Gated outbound CreateCall uses /voice/outbound, never this path.

  const from = normalizePhone(input.from);
  if (input.allowedFrom.length === 0) {
    return { ok: true, from };
  }

  const allowed = new Set(input.allowedFrom.map(normalizePhone));
  if (!from || !allowed.has(from)) {
    return { ok: false, reason: "caller_not_allowlisted" };
  }

  return { ok: true, from };
}

export function rejectTwiml(): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Reject reason="rejected"/>
</Response>`;
}
