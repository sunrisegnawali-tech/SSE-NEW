import { GHL_TEST_CONTACT_ID } from "./config.js";

export type MemoryTurn = {
  role: "caller" | "helios";
  text: string;
  at: string;
  direction: "inbound" | "outbound";
};

export class SharedMemory {
  private readonly turns = new Map<string, MemoryTurn[]>();

  append(contactId: string, turn: Omit<MemoryTurn, "at"> & { at?: string }): void {
    if (contactId !== GHL_TEST_CONTACT_ID) {
      return;
    }
    const list = this.turns.get(contactId) ?? [];
    list.push({
      ...turn,
      at: turn.at ?? new Date().toISOString(),
    });
    this.turns.set(contactId, list);
  }

  snapshot(contactId: string): MemoryTurn[] {
    return [...(this.turns.get(contactId) ?? [])];
  }

  render(contactId: string): string {
    const turns = this.snapshot(contactId);
    if (turns.length === 0) {
      return "";
    }
    return turns
      .map((turn) => `${turn.role === "caller" ? "Caller" : "Helios"} (${turn.direction}): ${turn.text}`)
      .join("\n");
  }
}
