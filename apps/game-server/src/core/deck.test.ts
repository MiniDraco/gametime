/**
 * Deck determinism + reshuffle behaviour.
 * Important: a revealed seed must reproduce exactly the same draw sequence so
 * any auditor can verify a hand from its commit/reveal pair.
 */
import { describe, it, expect } from "vitest";
import { SingleDeck, Shoe } from "./deck";

describe("SingleDeck", () => {
  it("contains all 52 cards, no duplicates", () => {
    const d = new SingleDeck();
    const seen = new Set<string>();
    for (let i = 0; i < 52; i++) seen.add(d.draw());
    expect(seen.size).toBe(52);
  });

  it("same seed produces same sequence (deterministic shuffle)", () => {
    const seedHex = "01".repeat(32);
    const a = new SingleDeck({ seedHex });
    const b = new SingleDeck({ seedHex });
    for (let i = 0; i < 52; i++) {
      expect(a.draw()).toBe(b.draw());
    }
  });

  it("commit is deterministic from seed", () => {
    const seedHex = "01".repeat(32);
    const a = new SingleDeck({ seedHex });
    const b = new SingleDeck({ seedHex });
    expect(a.commit).toBe(b.commit);
  });

  it("draw past 52 throws", () => {
    const d = new SingleDeck();
    for (let i = 0; i < 52; i++) d.draw();
    expect(() => d.draw()).toThrow();
  });
});

describe("Shoe", () => {
  it("6 decks = 312 cards", () => {
    const s = new Shoe({ numDecks: 6 });
    expect(s.remaining()).toBe(312);
  });

  it("needsReshuffle becomes true past penetration threshold", () => {
    const s = new Shoe({ numDecks: 1, reshufflePenetration: 0.5 });
    // After drawing more than half (52/2 = 26), needsReshuffle should be true.
    expect(s.needsReshuffle()).toBe(false);
    for (let i = 0; i < 27; i++) s.draw();
    expect(s.needsReshuffle()).toBe(true);
  });

  it("draws every card at least once across multiple decks", () => {
    const s = new Shoe({ numDecks: 2 });
    const counts = new Map<string, number>();
    while (s.remaining() > 0) {
      const c = s.draw();
      counts.set(c, (counts.get(c) ?? 0) + 1);
    }
    // 52 unique cards each appearing exactly twice = 2 decks.
    expect(counts.size).toBe(52);
    for (const v of counts.values()) expect(v).toBe(2);
  });
});
