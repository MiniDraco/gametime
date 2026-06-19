/**
 * Monte-Carlo RTP measurement for the bundled CLASSIC_REELS config.
 *
 * Runs N=20k spins at uniform stake, sums payouts, asserts realised RTP is
 * within ±2.5 percentage points of the published target.
 *
 * This is a sanity check for the dev defaults — it is NOT a substitute for
 * formal cert-lab math review. The real cert process runs ≥ 1B spins and
 * verifies each pay-line distribution independently against the certified
 * reel-strip composition.
 *
 * Marked `slow` — skipped by default; opt in with VITEST_RUN_RTP=1.
 */
import { describe, it, expect } from "vitest";
import { spin } from "./engine";
import { CLASSIC_REELS } from "./reels";

const SHOULD_RUN = process.env.VITEST_RUN_RTP === "1";
const N = 20_000;
const STAKE = 90n;          // divisible by 9 lines
const LINES = 9;
const TARGET_BP = 9650;     // 96.50%
const TOLERANCE_BP = 250;   // ±2.5%

(SHOULD_RUN ? describe : describe.skip)("Slots RTP — Monte-Carlo", () => {
  it(`${N} spins lands within ±${TOLERANCE_BP / 100}% of ${TARGET_BP / 100}%`, () => {
    let totalStake = 0n;
    let totalPayout = 0n;
    for (let i = 0; i < N; i++) {
      const r = spin(CLASSIC_REELS, { spinId: `r${i}`, stakeMinor: STAKE, lines: LINES });
      totalStake += STAKE;
      totalPayout += r.totalPayoutMinor;
    }
    const rtpBp = Number((totalPayout * 10000n) / totalStake);
    console.log(`  measured RTP: ${(rtpBp / 100).toFixed(2)}% over ${N} spins`);
    expect(Math.abs(rtpBp - TARGET_BP)).toBeLessThan(TOLERANCE_BP);
  }, /* 60s budget */ 60_000);

  it("no single spin exceeds the per-line top multiplier × stake", () => {
    const perLine = STAKE / BigInt(LINES);
    const topMultiplier = 5000n; // WILD top
    const cap = perLine * topMultiplier * BigInt(LINES);
    for (let i = 0; i < N; i++) {
      const r = spin(CLASSIC_REELS, { spinId: `cap${i}`, stakeMinor: STAKE, lines: LINES });
      expect(r.totalPayoutMinor).toBeLessThanOrEqual(cap);
    }
  }, 60_000);
});
