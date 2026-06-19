/**
 * Token-bucket smoke. Note these tests share the in-process Map across test
 * cases by design (each test uses a unique key so they don't collide).
 */
import { describe, it, expect } from "vitest";
import { rateLimit } from "./rate-limit";

// Mock the audit DB write — rate-limit module doesn't import prisma at the
// top level and audit is only called by `auditRateLimit` (not here), so we
// can test rateLimit in isolation.

describe("rateLimit", () => {
  it("allows up to capacity then rejects", async () => {
    const key = `t1-${Math.random()}`;
    for (let i = 0; i < 5; i++) {
      expect(await rateLimit({ key, capacity: 5, refillPerSec: 0 })).toBe(true);
    }
    expect(await rateLimit({ key, capacity: 5, refillPerSec: 0 })).toBe(false);
  });

  it("refills proportionally to elapsed time", async () => {
    const key = `t2-${Math.random()}`;
    expect(await rateLimit({ key, capacity: 2, refillPerSec: 100 })).toBe(true);
    expect(await rateLimit({ key, capacity: 2, refillPerSec: 100 })).toBe(true);
    expect(await rateLimit({ key, capacity: 2, refillPerSec: 100 })).toBe(false);
    await new Promise((r) => setTimeout(r, 50)); // ~5 tokens refilled
    expect(await rateLimit({ key, capacity: 2, refillPerSec: 100 })).toBe(true);
  });

  it("isolates buckets by key", async () => {
    const a = `t3a-${Math.random()}`;
    const b = `t3b-${Math.random()}`;
    expect(await rateLimit({ key: a, capacity: 1, refillPerSec: 0 })).toBe(true);
    expect(await rateLimit({ key: a, capacity: 1, refillPerSec: 0 })).toBe(false);
    expect(await rateLimit({ key: b, capacity: 1, refillPerSec: 0 })).toBe(true);
  });
});
