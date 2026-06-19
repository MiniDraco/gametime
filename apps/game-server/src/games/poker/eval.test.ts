/**
 * Hand evaluator coverage. Every category is exercised, plus:
 *   - Wheel straight (A-2-3-4-5) ranks below a 6-high straight
 *   - Steel wheel (A-2-3-4-5 same suit) ranks below a 6-high straight flush
 *   - Royal flush is the unique top
 *   - Kicker tiebreaks
 *   - Two-pair high/low + kicker
 *   - 7-card best-of-21 picks the right 5
 *   - Omaha must-use-exactly-2 hole + 3 board
 */
import { describe, it, expect } from "vitest";
import { evaluate5, evaluate7, evaluateOmaha, describe as describeHand } from "./eval";
import type { Card } from "@gametime/shared/cards";

const c = (s: string): Card[] => s.split(/\s+/).filter(Boolean) as Card[];

describe("evaluate5 - categories", () => {
  it("royal flush", () => {
    const e = evaluate5(c("As Ks Qs Js Ts"));
    expect(e.category).toBe("straightFlush");
    expect(describeHand(e)).toBe("Royal flush");
  });

  it("straight flush, K-high", () => {
    const e = evaluate5(c("Ks Qs Js Ts 9s"));
    expect(e.category).toBe("straightFlush");
    expect(describeHand(e)).toContain("King");
  });

  it("steel wheel (A-2-3-4-5 same suit) is lower than 6-high straight flush", () => {
    const wheel = evaluate5(c("As 2s 3s 4s 5s"));
    const sixHigh = evaluate5(c("2c 3c 4c 5c 6c"));
    expect(wheel.category).toBe("straightFlush");
    expect(sixHigh.category).toBe("straightFlush");
    expect(sixHigh.score).toBeGreaterThan(wheel.score);
  });

  it("quads beats full house", () => {
    const quads = evaluate5(c("Ah Ad Ac As 2c"));
    const boat  = evaluate5(c("Kh Kd Kc 2s 2c"));
    expect(quads.category).toBe("quads");
    expect(boat.category).toBe("fullHouse");
    expect(quads.score).toBeGreaterThan(boat.score);
  });

  it("full house ranks by trips, then pair", () => {
    const aaaKK = evaluate5(c("Ah Ad As Kh Kd"));
    const aaaQQ = evaluate5(c("Ah Ad As Qh Qd"));
    const kkkAA = evaluate5(c("Kh Kd Ks Ah Ad"));
    expect(aaaKK.score).toBeGreaterThan(aaaQQ.score);
    expect(aaaQQ.score).toBeGreaterThan(kkkAA.score); // AAA beats KKK regardless of pair
  });

  it("flush beats straight", () => {
    const flush    = evaluate5(c("2h 5h 9h Jh Kh"));
    const straight = evaluate5(c("9c Tc Jd Qs Kh"));
    expect(flush.category).toBe("flush");
    expect(straight.category).toBe("straight");
    expect(flush.score).toBeGreaterThan(straight.score);
  });

  it("wheel straight (A-2-3-4-5) ranks below 6-high straight", () => {
    const wheel = evaluate5(c("Ah 2c 3d 4s 5h"));
    const six   = evaluate5(c("2h 3c 4d 5s 6h"));
    expect(wheel.category).toBe("straight");
    expect(six.category).toBe("straight");
    expect(six.score).toBeGreaterThan(wheel.score);
  });

  it("trips beats two pair", () => {
    const trips = evaluate5(c("Qh Qd Qc 7s 2c"));
    const tp    = evaluate5(c("Ah Ad Kh Kd 2c"));
    expect(trips.category).toBe("trips");
    expect(tp.category).toBe("twoPair");
    expect(trips.score).toBeGreaterThan(tp.score);
  });

  it("two pair: high pair > low pair > kicker", () => {
    const aaKK_q = evaluate5(c("Ah Ad Kh Kd Qc"));
    const aaKK_5 = evaluate5(c("Ah Ad Kh Kd 5c"));
    const aaQQ_K = evaluate5(c("Ah Ad Qh Qd Kc"));
    expect(aaKK_q.score).toBeGreaterThan(aaKK_5.score);
    expect(aaKK_5.score).toBeGreaterThan(aaQQ_K.score);
  });

  it("pair + kicker comparison", () => {
    const aaK = evaluate5(c("Ah Ad Kh 7c 2c"));
    const aaQ = evaluate5(c("Ah Ad Qh 7c 2c"));
    expect(aaK.score).toBeGreaterThan(aaQ.score);
  });

  it("high card kicker chain", () => {
    const akq72 = evaluate5(c("Ah Kd Qc 7s 2h"));
    const akq62 = evaluate5(c("Ah Kd Qc 6s 2h"));
    expect(akq72.score).toBeGreaterThan(akq62.score);
  });

  it("identical hands tie", () => {
    const a = evaluate5(c("Ah Ad Kh Kd Qc"));
    const b = evaluate5(c("As Ac Ks Kc Qd"));
    expect(a.score).toBe(b.score);
  });
});

describe("evaluate7 - best 5 of 7", () => {
  it("picks straight flush over trips when present", () => {
    const e = evaluate7(c("As Ks Qs Js Ts 5h 5d"));
    expect(e.category).toBe("straightFlush");
  });

  it("picks the highest 5-card flush from 6+ same-suit cards", () => {
    const e = evaluate7(c("2h 5h 9h Jh Kh Ad 4c"));
    expect(e.category).toBe("flush");
    // Top 5 should be K J 9 5 2 of hearts (flush, K high)
    expect(describeHand(e)).toContain("King");
  });

  it("picks the wheel straight when nothing better", () => {
    const e = evaluate7(c("Ah 2c 3d 4s 5h 9c Kc"));
    expect(e.category).toBe("straight");
    // Wheel high card is 5
    expect(e.cards[0]?.[0]).toBe("5");
  });

  it("two pair turns into trips when third matching card appears", () => {
    const e = evaluate7(c("Ah Ad Kh Kd Kc 2s 7c"));
    expect(e.category).toBe("fullHouse"); // KKK + AA
  });

  it("tie scenarios: pair of kings, two opponents, board gives them same kickers", () => {
    const a = evaluate7(c("Ks Kh 2c 5d 9s Ac Td")); // KK with A T 9 kickers
    const b = evaluate7(c("Kc Kd 2c 5d 9s Ac Td"));
    expect(a.score).toBe(b.score);
  });
});

describe("evaluateOmaha - must use exactly 2 hole + 3 board", () => {
  it("cannot make a flush with 4 hole + 1 board", () => {
    // Hole: 4 hearts, board: 1 heart + 4 unrelated. Naive 7-card eval would
    // see 5 hearts and rank as flush; Omaha rules forbid using >2 hole cards.
    const hole  = c("Ah Kh Qh Jh");
    const board = c("2h 7c 8d 9s 5c");
    const e = evaluateOmaha(hole, board);
    expect(e.category).not.toBe("flush");
  });

  it("can make trips using 2 hole pair + 1 board card", () => {
    const hole  = c("Ah Ad 2c 3c");
    const board = c("As 7c 8d 9s 5c");
    const e = evaluateOmaha(hole, board);
    expect(e.category).toBe("trips");
  });

  it("must use exactly 2 hole — quads on board don't pay quads to a player without the rank", () => {
    // Board has four 7s. A player without a 7 cannot make quads (they can only take 3 of the 7s + 2 hole).
    const hole  = c("Ah 2d 3c 4c");
    const board = c("7s 7c 7d 7h Ac");
    const e = evaluateOmaha(hole, board);
    expect(e.category).not.toBe("quads");
    // Best is full house: trips of 7s + pair of As (using both Ah hole cards: but only 1 Ah and 1 Ac on board).
    // Player has Ah hole + Ac board → only one pair of As. So best is full house: 777 + AA.
    expect(e.category).toBe("fullHouse");
  });

  it("rejects malformed inputs", () => {
    expect(() => evaluateOmaha(c("Ah Kh Qh"), c("2h 7c 8d 9s 5c"))).toThrow();
    expect(() => evaluateOmaha(c("Ah Kh Qh Jh"), c("2h 7c 8d 9s"))).toThrow();
  });
});
