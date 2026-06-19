/**
 * Blackjack engine coverage:
 *   - handTotal: hard, soft, ace downgrade chain
 *   - Naturals: BJ vs non-BJ, BJ vs BJ push, dealer BJ takes from non-BJ
 *   - Hit / stand / bust / dealer S17
 *   - Double = stake doubled, single card, hand closes
 *   - Split: pairs only, ace-split locked to one card each, 21-after-split is 21 not BJ
 *   - Surrender: half stake returned
 *
 * Card scripting: a tiny `ScriptedShoe` lets us deal exact sequences. The
 * BlackjackRound only consumes Shoe via `draw()` / `commit` / `seed`, so a
 * minimal duck-type works.
 */
import { describe, it, expect } from "vitest";
import { BlackjackRound, handTotal, isBlackjack } from "./engine";
import type { Card } from "@gametime/shared/cards";
import type { Shoe } from "../../core/deck";

class ScriptedShoe {
  readonly seed = "00".repeat(32);
  readonly commit = "deadbeef";
  private idx = 0;
  constructor(private cards: Card[]) {}
  draw(): Card {
    const c = this.cards[this.idx++];
    if (!c) throw new Error("scripted shoe exhausted");
    return c;
  }
  needsReshuffle(): boolean { return false; }
  remaining(): number { return this.cards.length - this.idx; }
}

const shoe = (cs: string[]): Shoe => new ScriptedShoe(cs as Card[]) as unknown as Shoe;

const round = (cards: string[], stake = 100n): BlackjackRound =>
  new BlackjackRound({ roundId: "r1", shoe: shoe(cards), stakeMinor: stake });

// ------------------------------------------------------------------ totals

describe("handTotal", () => {
  it("hard total", () => {
    expect(handTotal(["7c", "9d"] as Card[])).toEqual({ total: 16, soft: false });
  });
  it("soft total with one ace", () => {
    expect(handTotal(["Ac", "6d"] as Card[])).toEqual({ total: 17, soft: true });
  });
  it("ace downgrades to 1 when needed", () => {
    expect(handTotal(["Ac", "6d", "9h"] as Card[])).toEqual({ total: 16, soft: false });
  });
  it("two aces: one soft", () => {
    // A+A = 12 (one ace = 11, the other = 1)
    expect(handTotal(["Ac", "Ad"] as Card[]).total).toBe(12);
  });
  it("face cards count 10", () => {
    expect(handTotal(["Kc", "Qd"] as Card[]).total).toBe(20);
  });
  it("blackjack detection requires exactly 2 cards", () => {
    expect(isBlackjack(["Ac", "Kd"] as Card[])).toBe(true);
    expect(isBlackjack(["Ac", "Kd", "0c" as unknown as Card])).toBe(false);
    expect(isBlackjack(["7c", "Kc", "4d"] as Card[])).toBe(false);
  });
});

// --------------------------------------------------------------- naturals

describe("naturals", () => {
  it("player BJ pays 3:2", () => {
    // P1=A, D1=7, P2=K, D2=5  → player BJ; dealer 12 hits.
    const r = round(["Ac", "7c", "Kd", "5h", "9c"], 100n);
    const v = r.deal();
    expect(v.phase).toBe("settled");
    expect(v.hands[0]!.result).toBe("blackjack");
    expect(v.hands[0]!.payoutMinor).toBe(250n); // 100 stake + 150 winnings
  });

  it("BJ vs BJ pushes", () => {
    // Both naturals.
    const r = round(["Ac", "Ad", "Kc", "Qd"], 100n);
    const v = r.deal();
    expect(v.phase).toBe("settled");
    expect(v.hands[0]!.result).toBe("push");
    expect(v.hands[0]!.payoutMinor).toBe(100n); // stake returned
  });

  it("dealer BJ beats player non-BJ", () => {
    // P1=9, D1=A, P2=8, D2=K → dealer BJ.
    const r = round(["9c", "Ah", "8d", "Kd"], 100n);
    const v = r.deal();
    expect(v.phase).toBe("settled");
    expect(v.hands[0]!.result).toBe("lose");
    expect(v.hands[0]!.payoutMinor).toBe(0n);
  });
});

// --------------------------------------------------------------- hit/stand

describe("hit and stand", () => {
  it("hit busts → lose", () => {
    // P=10,6 (16) hits and gets K → 26 bust.
    const r = round(["Tc", "5d", "6c", "9h", "Kd"], 100n);
    r.deal();
    const v = r.hit(0);
    expect(v.hands[0]!.result).toBe("bust");
    expect(v.phase).toBe("settled");
    expect(v.hands[0]!.payoutMinor).toBe(0n);
  });

  it("stand wins when dealer busts", () => {
    // P=10,8 (18). Dealer 6,K (16 → must hit) draws 9 → 25 bust.
    const r = round(["Tc", "6c", "8d", "Kd", "9h"], 100n);
    r.deal();
    const v = r.stand(0);
    expect(v.phase).toBe("settled");
    expect(v.hands[0]!.result).toBe("win");
    expect(v.hands[0]!.payoutMinor).toBe(200n);
  });

  it("dealer stands on soft 17 (S17)", () => {
    // Dealer Ace + 6 = soft 17 → must stand. Player 20.
    const r = round(["Tc", "Ah", "Kd", "6d"], 100n);
    r.deal();
    const v = r.stand(0);
    expect(v.dealer.length).toBe(2);              // no extra draw
    expect(v.hands[0]!.result).toBe("win");       // 20 > 17
  });

  it("push when totals equal", () => {
    // P=10,9 (19). Dealer 9,T → 19, stand. Push.
    const r = round(["Tc", "9c", "9d", "Td"], 100n);
    r.deal();
    const v = r.stand(0);
    expect(v.hands[0]!.result).toBe("push");
    expect(v.hands[0]!.payoutMinor).toBe(100n);
  });
});

// --------------------------------------------------------------- doubles

describe("double", () => {
  it("doubles stake, deals one card, closes the hand, settles", () => {
    // P=5,6 (11). Dealer 7,Q (17 stand). Player doubles, gets 9 → 20 win.
    const r = round(["5c", "7c", "6d", "Qd", "9h"], 100n);
    r.deal();
    const v = r.double(0);
    expect(v.phase).toBe("settled");
    expect(v.hands[0]!.stakeMinor).toBe(200n);    // doubled
    expect(v.hands[0]!.result).toBe("win");
    expect(v.hands[0]!.payoutMinor).toBe(400n);   // 2 * 200
  });

  it("rejects double on >2 cards", () => {
    const r = round(["5c", "7c", "6d", "Qd", "9h", "2c"], 100n);
    r.deal();
    r.hit(0);
    expect(() => r.double(0)).toThrow();
  });
});

// --------------------------------------------------------------- splits

describe("split", () => {
  it("split eights vs dealer 6 — both hands play out", () => {
    // P1=8, D1=6, P2=8, D2=K (dealer 16, must hit later)
    // Split → hand A: 8 + new card, hand B: 8 + new card
    // Cards after split: 7 (to hand A), 5 (to hand B)
    // A = 15, B = 13. We'll stand both. Then dealer 16 + 9 = 25 bust → both win.
    const cards = ["8c", "6c", "8d", "Kd",  "7h", "5s",  "9h"];
    const r = round(cards, 100n);
    r.deal();
    r.split(0);
    r.stand(0);
    const v = r.stand(1);
    expect(v.hands).toHaveLength(2);
    expect(v.hands[0]!.result).toBe("win");
    expect(v.hands[1]!.result).toBe("win");
  });

  it("ace split: each hand gets exactly one card, hands close immediately", () => {
    // P1=A, D1=8, P2=A, D2=8 (dealer 16, will hit)
    // Split aces → hand A = A + K = 21 (not BJ), hand B = A + 5 = 16
    // Dealer 16 + 9 = 25 bust → both win.
    const cards = ["Ac", "8c", "Ad", "8d",  "Kh", "5s",  "9h"];
    const r = round(cards, 100n);
    r.deal();
    const v = r.split(0);
    // Hands closed immediately after one card each → settlement runs.
    expect(v.phase).toBe("settled");
    expect(v.hands[0]!.cards.length).toBe(2);
    expect(v.hands[1]!.cards.length).toBe(2);
    // 21 after split is treated as a normal 21, not blackjack.
    expect(v.hands[0]!.result).toBe("win");
    expect(v.hands[0]!.payoutMinor).toBe(200n);   // 2x stake, not 2.5x
  });

  it("split rejects non-pair", () => {
    const r = round(["8c", "6c", "9d", "Kd"], 100n);
    r.deal();
    expect(() => r.split(0)).toThrow();
  });

  it("split rejects when not on 2 initial cards", () => {
    // Pair of 8s, hit first → 3 cards, can't split.
    const r = round(["8c", "6c", "8d", "Kd", "2h"], 100n);
    r.deal();
    r.hit(0);
    expect(() => r.split(0)).toThrow();
  });
});

// --------------------------------------------------------------- surrender

describe("surrender", () => {
  it("returns half the stake, hand closes immediately", () => {
    const r = round(["Tc", "Ah", "6d", "Kd"], 200n);
    r.deal();
    // Player 16 vs dealer A — but we resolve naturals immediately, so make sure
    // dealer doesn't have BJ here (D=A,K is BJ). Use different cards.
    const r2 = round(["Tc", "9c", "6d", "Kd"], 200n);
    r2.deal();
    const v = r2.surrender(0);
    expect(v.phase).toBe("settled");
    expect(v.hands[0]!.payoutMinor).toBe(100n);   // half stake
  });
});
