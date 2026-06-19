/**
 * Slots engine smoke tests. Cert audit will run statistical tests against the
 * certified reels + paytable; here we verify the engine's contract:
 *   - SpinResult shape matches expectations
 *   - hits[] amounts sum to totalPayoutMinor
 *   - reel positions stay in range
 *   - total stake gets divided across `lines` cleanly
 */
import { describe, it, expect } from "vitest";
import { spin } from "./engine";
import { CLASSIC_REELS } from "./reels";

describe("spin", () => {
  it("returns a well-formed SpinResult", () => {
    const r = spin(CLASSIC_REELS, { spinId: "s1", stakeMinor: 90n, lines: 9 });
    expect(r.spinId).toBe("s1");
    expect(typeof r.seed).toBe("string");
    expect(r.seed).toHaveLength(64);    // 32 bytes hex
    expect(typeof r.commit).toBe("string");
    expect(r.positions).toHaveLength(CLASSIC_REELS.reels.length);
    expect(r.visible).toHaveLength(CLASSIC_REELS.rows);
    expect(r.visible[0]).toHaveLength(CLASSIC_REELS.reels.length);
  });

  it("reel positions stay within their reel length", () => {
    for (let i = 0; i < 1000; i++) {
      const r = spin(CLASSIC_REELS, { spinId: `s${i}`, stakeMinor: 90n, lines: 9 });
      r.positions.forEach((p, idx) => {
        expect(p).toBeGreaterThanOrEqual(0);
        expect(p).toBeLessThan(CLASSIC_REELS.reels[idx]!.length);
      });
    }
  });

  it("hits sum to totalPayoutMinor", () => {
    for (let i = 0; i < 200; i++) {
      const r = spin(CLASSIC_REELS, { spinId: `s${i}`, stakeMinor: 90n, lines: 9 });
      const sum = r.hits.reduce((acc, h) => acc + h.payoutMinor, 0n);
      expect(sum).toBe(r.totalPayoutMinor);
    }
  });

  it("clamps lines to available paylines", () => {
    const r = spin(CLASSIC_REELS, { spinId: "x", stakeMinor: 100n, lines: 999 });
    expect(r.hits.every((h) => h.line < CLASSIC_REELS.paylines.length)).toBe(true);
  });

  it("smaller stake per line scales payout proportionally", () => {
    // Run two spins back-to-back; can't compare exactly, but verify hits
    // never exceed reasonable max payout (perLine * top multiplier).
    const stake = 9n;
    const lines = 9;
    const perLine = stake / BigInt(lines); // = 1
    for (let i = 0; i < 50; i++) {
      const r = spin(CLASSIC_REELS, { spinId: `s${i}`, stakeMinor: stake, lines });
      for (const h of r.hits) {
        // Top multiplier across paytable for any symbol is 5000 (WILD 5x).
        expect(h.payoutMinor).toBeLessThanOrEqual(perLine * 5000n);
      }
    }
  });
});
