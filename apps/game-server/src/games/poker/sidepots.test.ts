/**
 * Side-pot algorithm coverage. Each test asserts:
 *   - Pot pieces sum to total contribution
 *   - Eligibility excludes folded seats
 *   - Multiple all-ins create separate pots in the right order
 */
import { describe, it, expect } from "vitest";
import { buildSidePots } from "./sidepots";

function totalContrib(map: Map<number, bigint>): bigint {
  let sum = 0n;
  for (const v of map.values()) sum += v;
  return sum;
}

describe("buildSidePots", () => {
  it("single pot when nobody is all-in", () => {
    const contributions = new Map<number, bigint>([[0, 100n], [1, 100n], [2, 100n]]);
    const pots = buildSidePots({ contributions, foldedSeats: new Set() });
    expect(pots).toHaveLength(1);
    expect(pots[0]!.amount).toBe(300n);
    expect(pots[0]!.eligibleSeats.sort()).toEqual([0, 1, 2]);
    expect(pots[0]!.orphan).toBe(false);
  });

  it("two-level: short-stack all-in for 50, two others 100 each", () => {
    const contributions = new Map<number, bigint>([[0, 50n], [1, 100n], [2, 100n]]);
    const pots = buildSidePots({ contributions, foldedSeats: new Set() });
    // Main pot: 50 * 3 = 150 (everyone eligible)
    // Side  pot: (100 - 50) * 2 = 100 (only seats 1, 2 eligible)
    expect(pots).toHaveLength(2);
    expect(pots[0]!).toEqual({ amount: 150n, eligibleSeats: [0, 1, 2], orphan: false });
    expect(pots[1]!).toEqual({ amount: 100n, eligibleSeats: [1, 2],     orphan: false });
    expect(pots[0]!.amount + pots[1]!.amount).toBe(totalContrib(contributions));
  });

  it("three-level: 30 / 70 / 200", () => {
    const contributions = new Map<number, bigint>([[0, 30n], [1, 70n], [2, 200n]]);
    const pots = buildSidePots({ contributions, foldedSeats: new Set() });
    // Main:  30 * 3 = 90  (0, 1, 2)
    // Side1: 40 * 2 = 80  (1, 2)
    // Side2: 130 * 1 = 130 (2 only) — but 2 is the only contributor at that level,
    //   meaning it's an uncalled bet that should be returned. Algorithm still
    //   creates a "pot" with one eligible — caller is responsible for handling
    //   the uncalled-bet case (typically just give it back).
    expect(pots).toHaveLength(3);
    expect(pots[0]!.amount).toBe(90n);
    expect(pots[1]!.amount).toBe(80n);
    expect(pots[2]!.amount).toBe(130n);
    expect(pots[2]!.eligibleSeats).toEqual([2]);
    expect(pots.reduce((acc, p) => acc + p.amount, 0n)).toBe(totalContrib(contributions));
  });

  it("folded seat contributes to pot but is not eligible to win it", () => {
    const contributions = new Map<number, bigint>([[0, 100n], [1, 100n], [2, 100n]]);
    const pots = buildSidePots({ contributions, foldedSeats: new Set([2]) });
    expect(pots).toHaveLength(1);
    expect(pots[0]!.amount).toBe(300n);     // seat 2's chips still in pot
    expect(pots[0]!.eligibleSeats.sort()).toEqual([0, 1]); // but seat 2 cannot win
  });

  it("short all-in plus folded seat: contributions still build correct levels", () => {
    // Seat 0 all-in 50, seat 1 calls 100, seat 2 raises to 100 then folds preflop with 100 contributed.
    const contributions = new Map<number, bigint>([[0, 50n], [1, 100n], [2, 100n]]);
    const pots = buildSidePots({ contributions, foldedSeats: new Set([2]) });
    expect(pots).toHaveLength(2);
    expect(pots[0]!).toEqual({ amount: 150n, eligibleSeats: [0, 1], orphan: false });
    expect(pots[1]!).toEqual({ amount: 100n, eligibleSeats: [1],    orphan: false });
  });

  it("orphan piece: every contributor at a level folded — flagged orphan, NOT dropped", () => {
    // Three seats all contribute 100. Seats 0 and 1 fold; seat 2 wins.
    // The single pot piece (300 chips) has only seat 2 eligible — not orphan.
    // But construct a scenario where one *level* is all-folded:
    //   seat 0 short-all-in 50, seat 1 calls 100 then folds, seat 2 calls 100 then folds.
    //   level 50: contributors=3 → 150 chips, eligible=[0]
    //   level 100: contributors=2 → 100 chips, eligible=[] (1 and 2 both folded) — ORPHAN
    const contributions = new Map<number, bigint>([[0, 50n], [1, 100n], [2, 100n]]);
    const pots = buildSidePots({ contributions, foldedSeats: new Set([1, 2]) });
    expect(pots).toHaveLength(2);
    expect(pots[0]!).toEqual({ amount: 150n, eligibleSeats: [0], orphan: false });
    expect(pots[1]!.amount).toBe(100n);
    expect(pots[1]!.eligibleSeats).toEqual([]);
    expect(pots[1]!.orphan).toBe(true);
    // CRITICAL: sum of pot amounts still equals total contribution (no chips dropped).
    expect(pots.reduce((acc, p) => acc + p.amount, 0n)).toBe(totalContrib(contributions));
  });

  it("everyone folds except one — single pot with one eligible (winner takes all)", () => {
    const contributions = new Map<number, bigint>([[0, 100n], [1, 100n], [2, 50n]]);
    const pots = buildSidePots({ contributions, foldedSeats: new Set([1, 2]) });
    expect(pots.reduce((acc, p) => acc + p.amount, 0n)).toBe(250n);
    for (const p of pots) {
      // All folded except seat 0; every level either has seat 0 eligible OR is orphan.
      if (!p.orphan) expect(p.eligibleSeats).toEqual([0]);
    }
  });

  it("returns no pots when nobody contributed", () => {
    const pots = buildSidePots({ contributions: new Map([[0, 0n], [1, 0n]]), foldedSeats: new Set() });
    expect(pots).toEqual([]);
  });

  it("five seats, three all-ins at distinct levels", () => {
    // Seats 0..4 contribute: 25, 50, 100, 100, 100. Seat 0 short-1, seat 1 short-2.
    const contributions = new Map<number, bigint>([[0, 25n], [1, 50n], [2, 100n], [3, 100n], [4, 100n]]);
    const pots = buildSidePots({ contributions, foldedSeats: new Set() });
    // Level 25: 25 * 5 = 125, eligible 0..4
    // Level 50: 25 * 4 = 100, eligible 1..4
    // Level 100: 50 * 3 = 150, eligible 2..4
    expect(pots).toHaveLength(3);
    expect(pots[0]!.amount).toBe(125n);
    expect(pots[0]!.eligibleSeats.sort()).toEqual([0, 1, 2, 3, 4]);
    expect(pots[1]!.amount).toBe(100n);
    expect(pots[1]!.eligibleSeats.sort()).toEqual([1, 2, 3, 4]);
    expect(pots[2]!.amount).toBe(150n);
    expect(pots[2]!.eligibleSeats.sort()).toEqual([2, 3, 4]);
    expect(pots.reduce((acc, p) => acc + p.amount, 0n)).toBe(totalContrib(contributions));
  });
});
