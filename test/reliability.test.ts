import assert from "node:assert/strict";
import { test } from "node:test";
import { CircuitBreaker, RetryableError, retryWithBackoff } from "../src/reliability.js";

test("retry with backoff retries retryable errors then succeeds", async () => {
  let attempts = 0;
  const sleeps: number[] = [];
  const result = await retryWithBackoff(
    async () => {
      attempts += 1;
      if (attempts < 3) {
        throw new RetryableError("try again");
      }
      return "ok";
    },
    {
      attempts: 3,
      baseMs: 10,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    },
  );
  assert.equal(result, "ok");
  assert.equal(attempts, 3);
  assert.deepEqual(sleeps, [10, 20]);
});

test("circuit breaker opens after a spike and fails closed", () => {
  const breaker = new CircuitBreaker({
    name: "outbound",
    failureThreshold: 3,
    windowMs: 1_000,
    cooldownMs: 5_000,
  });
  const t0 = 1_000;
  breaker.recordFailure(t0);
  breaker.recordFailure(t0 + 1);
  assert.equal(breaker.allow(t0 + 2), true);
  breaker.recordFailure(t0 + 2);
  assert.equal(breaker.allow(t0 + 3), false);
  assert.equal(breaker.snapshot(t0 + 3).state, "open");
});
