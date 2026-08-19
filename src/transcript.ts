export type TranscriptTurn = {
  role: "caller" | "helios";
  text: string;
};

export class CallTranscript {
  readonly callSid: string;
  from?: string;
  recordingUrl?: string;
  direction?: "inbound" | "outbound";
  private readonly turns: TranscriptTurn[] = [];
  private heliosBuffer = "";

  constructor(callSid: string) {
    this.callSid = callSid;
  }

  addCaller(text: string): void {
    const value = text.trim();
    if (!value) {
      return;
    }
    this.turns.push({ role: "caller", text: value });
  }

  addHeliosDelta(text: string): void {
    this.heliosBuffer += text;
  }

  flushHelios(): void {
    const value = this.heliosBuffer.trim();
    this.heliosBuffer = "";
    if (!value) {
      return;
    }
    this.turns.push({ role: "helios", text: value });
  }

  toText(): string {
    this.flushHelios();
    return this.turns
      .map((turn) => `${turn.role === "caller" ? "Caller" : "Helios"}: ${turn.text}`)
      .join("\n");
  }
}
