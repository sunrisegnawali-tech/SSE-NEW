export type CircuitState = "closed" | "open" | "half_open";

export class CircuitBreaker {
  private failures: number[] = [];
  private openedAt = 0;
  private halfOpenProbe = false;

  constructor(
    private readonly options: {
      name: string;
      failureThreshold?: number;
      windowMs?: number;
      cooldownMs?: number;
    },
  ) {}

  get name(): string {
    return this.options.name;
  }

  snapshot(now = Date.now()): { name: string; state: CircuitState; failures: number } {
    this.prune(now);
    return {
      name: this.options.name,
      state: this.state(now),
      failures: this.failures.length,
    };
  }

  allow(now = Date.now()): boolean {
    const state = this.state(now);
    if (state === "open") {
      return false;
    }
    if (state === "half_open") {
      if (this.halfOpenProbe) {
        return false;
      }
      this.halfOpenProbe = true;
    }
    return true;
  }

  recordSuccess(now = Date.now()): void {
    this.failures = [];
    this.openedAt = 0;
    this.halfOpenProbe = false;
    this.prune(now);
  }

  recordFailure(now = Date.now()): void {
    this.failures.push(now);
    this.halfOpenProbe = false;
    this.prune(now);
    if (this.failures.length >= (this.options.failureThreshold ?? 5)) {
      this.openedAt = now;
    }
  }

  private state(now: number): CircuitState {
    if (!this.openedAt) {
      return "closed";
    }
    if (now - this.openedAt >= (this.options.cooldownMs ?? 300_000)) {
      return "half_open";
    }
    return "open";
  }

  private prune(now: number): void {
    const windowMs = this.options.windowMs ?? 60_000;
    this.failures = this.failures.filter((stamp) => now - stamp <= windowMs);
  }
}

export async function retryWithBackoff<T>(
  work: () => Promise<T>,
  options: {
    attempts?: number;
    baseMs?: number;
    retryOn?: (error: unknown) => boolean;
    sleep?: (ms: number) => Promise<void>;
  } = {},
): Promise<T> {
  const attempts = options.attempts ?? 3;
  const baseMs = options.baseMs ?? 50;
  const sleep = options.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const retryOn = options.retryOn ?? ((error: unknown) => error instanceof RetryableError);

  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await work();
    } catch (error) {
      lastError = error;
      if (attempt === attempts || !retryOn(error)) {
        throw error;
      }
      await sleep(baseMs * 2 ** (attempt - 1));
    }
  }
  throw lastError;
}

export class RetryableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RetryableError";
  }
}

export class FailClosedError extends Error {
  constructor(public readonly reason: string) {
    super(`Fail closed: ${reason}. Prefer a missed call over a wrong promise.`);
    this.name = "FailClosedError";
  }
}
