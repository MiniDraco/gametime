/**
 * Poker hand evaluator. Returns a single integer "score" so hands can be
 * compared with `>`. Higher score wins; equal scores are exact ties.
 *
 *   evaluate5(cards)  → score for exactly 5 cards
 *   evaluate7(cards)  → best score over C(7,5)=21 5-card subsets (Hold'em / Stud)
 *   evaluateOmaha(hole, board) → best over exactly-2-hole + exactly-3-board (60 subsets)
 *
 * Score layout (24 bits): [cat:4][k1:4][k2:4][k3:4][k4:4][k5:4]
 *   cat = 0 high-card, 1 pair, 2 two-pair, 3 trips, 4 straight,
 *         5 flush, 6 full-house, 7 quads, 8 straight-flush.
 *   kickers: descending rank values (2..14, A=14). Wheel A-2-3-4-5 uses 5 as
 *   the high card, not 14.
 *
 * No external deps, ~250 LOC; fast enough for a poker server's hand frequency.
 */
import { rankOf, suitOf, rankValue, type Card, type Rank } from "@gametime/shared/cards";

export type Category =
  | "high"
  | "pair"
  | "twoPair"
  | "trips"
  | "straight"
  | "flush"
  | "fullHouse"
  | "quads"
  | "straightFlush";

const CAT: Record<Category, number> = {
  high: 0, pair: 1, twoPair: 2, trips: 3, straight: 4,
  flush: 5, fullHouse: 6, quads: 7, straightFlush: 8,
};

export interface Eval {
  score: number;
  category: Category;
  /** The 5 cards that made the hand, best-first. */
  cards: Card[];
}

export function evaluate5(cards: Card[]): Eval {
  if (cards.length !== 5) throw new Error("evaluate5 needs exactly 5 cards");
  const ranks = cards.map((c) => rankValue(rankOf(c))).sort((a, b) => b - a);
  const suits = cards.map((c) => suitOf(c));
  const flush = suits.every((s) => s === suits[0]);

  // Straight: 5 unique ranks, max-min == 4.
  const uniq = Array.from(new Set(ranks)).sort((a, b) => b - a);
  let straightHigh = 0;
  if (uniq.length === 5) {
    if (uniq[0]! - uniq[4]! === 4) straightHigh = uniq[0]!;
    // Wheel: A,5,4,3,2 → ranks [14,5,4,3,2], straightHigh = 5.
    else if (uniq[0] === 14 && uniq[1] === 5 && uniq[2] === 4 && uniq[3] === 3 && uniq[4] === 2) {
      straightHigh = 5;
    }
  }

  if (flush && straightHigh) {
    return { score: pack(CAT.straightFlush, [straightHigh, 0, 0, 0, 0]), category: "straightFlush", cards: orderForCategory(cards, "straightFlush", straightHigh) };
  }

  // Group ranks by count.
  const counts = new Map<number, number>();
  for (const r of ranks) counts.set(r, (counts.get(r) ?? 0) + 1);
  const grouped = Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  // grouped[i] = [rank, count], primary by count desc then rank desc.

  if (grouped[0]![1] === 4) {
    const quad = grouped[0]![0];
    const kicker = grouped[1]![0];
    return { score: pack(CAT.quads, [quad, kicker, 0, 0, 0]), category: "quads", cards: orderForCategory(cards, "quads", quad, kicker) };
  }
  if (grouped[0]![1] === 3 && grouped[1]?.[1] === 2) {
    const trips = grouped[0]![0];
    const pair = grouped[1]![0];
    return { score: pack(CAT.fullHouse, [trips, pair, 0, 0, 0]), category: "fullHouse", cards: orderForCategory(cards, "fullHouse", trips, pair) };
  }
  if (flush) {
    return { score: pack(CAT.flush, [ranks[0]!, ranks[1]!, ranks[2]!, ranks[3]!, ranks[4]!]), category: "flush", cards: cards.slice().sort((a, b) => rankValue(rankOf(b)) - rankValue(rankOf(a))) };
  }
  if (straightHigh) {
    return { score: pack(CAT.straight, [straightHigh, 0, 0, 0, 0]), category: "straight", cards: orderForCategory(cards, "straight", straightHigh) };
  }
  if (grouped[0]![1] === 3) {
    const trips = grouped[0]![0];
    const k1 = grouped[1]![0];
    const k2 = grouped[2]![0];
    return { score: pack(CAT.trips, [trips, k1, k2, 0, 0]), category: "trips", cards: orderForCategory(cards, "trips", trips, k1, k2) };
  }
  if (grouped[0]![1] === 2 && grouped[1]?.[1] === 2) {
    const hi = Math.max(grouped[0]![0], grouped[1]![0]);
    const lo = Math.min(grouped[0]![0], grouped[1]![0]);
    const kicker = grouped[2]![0];
    return { score: pack(CAT.twoPair, [hi, lo, kicker, 0, 0]), category: "twoPair", cards: orderForCategory(cards, "twoPair", hi, lo, kicker) };
  }
  if (grouped[0]![1] === 2) {
    const pair = grouped[0]![0];
    const kickers = grouped.slice(1).map((g) => g[0]).sort((a, b) => b - a);
    return { score: pack(CAT.pair, [pair, kickers[0]!, kickers[1]!, kickers[2]!, 0]), category: "pair", cards: orderForCategory(cards, "pair", pair, kickers[0]!, kickers[1]!, kickers[2]!) };
  }
  return { score: pack(CAT.high, [ranks[0]!, ranks[1]!, ranks[2]!, ranks[3]!, ranks[4]!]), category: "high", cards: cards.slice().sort((a, b) => rankValue(rankOf(b)) - rankValue(rankOf(a))) };
}

export function evaluate7(cards: Card[]): Eval {
  if (cards.length < 5 || cards.length > 7) throw new Error("evaluate7 needs 5..7 cards");
  let best: Eval | null = null;
  for (const subset of combinations(cards, 5)) {
    const e = evaluate5(subset);
    if (!best || e.score > best.score) best = e;
  }
  return best!;
}

/** Omaha: must use exactly 2 hole + exactly 3 board. */
export function evaluateOmaha(hole: Card[], board: Card[]): Eval {
  if (hole.length !== 4) throw new Error("Omaha hole must be 4");
  if (board.length !== 5) throw new Error("Omaha board must be 5");
  let best: Eval | null = null;
  for (const h of combinations(hole, 2)) {
    for (const b of combinations(board, 3)) {
      const e = evaluate5([...h, ...b]);
      if (!best || e.score > best.score) best = e;
    }
  }
  return best!;
}

// ---------- helpers ----------

function pack(cat: number, kickers: number[]): number {
  let s = cat;
  for (const k of kickers) s = (s << 4) | (k & 0xf);
  return s;
}

function* combinations<T>(arr: T[], k: number): Generator<T[]> {
  const n = arr.length;
  if (k > n) return;
  const idx = Array.from({ length: k }, (_, i) => i);
  while (true) {
    yield idx.map((i) => arr[i]!);
    let i = k - 1;
    while (i >= 0 && idx[i] === i + n - k) i--;
    if (i < 0) return;
    idx[i] = idx[i]! + 1;
    for (let j = i + 1; j < k; j++) idx[j] = idx[j - 1]! + 1;
  }
}

/** Order cards inside the resulting hand so the relevant ranks come first. */
function orderForCategory(cards: Card[], cat: Category, ...primary: number[]): Card[] {
  const score = (c: Card): number => {
    const r = rankValue(rankOf(c));
    if (primary.length === 0) return r;
    const idx = primary.indexOf(r);
    return idx >= 0 ? 100 - idx : -r;
  };
  return cards.slice().sort((a, b) => score(b) - score(a));
}

/** Human label, e.g. "Aces full of Kings". Useful for chat / hand history. */
export function describe(e: Eval): string {
  const r1 = rankOf(e.cards[0]!);
  const r2 = rankOf(e.cards[e.cards.length - 1]!);
  const name = (r: Rank): string => ({A:"Ace",K:"King",Q:"Queen",J:"Jack",T:"Ten","9":"Nine","8":"Eight","7":"Seven","6":"Six","5":"Five","4":"Four","3":"Three","2":"Two"}[r] ?? r);
  switch (e.category) {
    case "straightFlush": return r1 === "A" ? "Royal flush" : `Straight flush, ${name(r1)} high`;
    case "quads":         return `Four ${name(r1)}s`;
    case "fullHouse":     return `${name(rankOf(e.cards[0]!))}s full of ${name(rankOf(e.cards[3]!))}s`;
    case "flush":         return `Flush, ${name(r1)} high`;
    case "straight":      return `Straight, ${name(r1)} high`;
    case "trips":         return `Three ${name(r1)}s`;
    case "twoPair":       return `Two pair, ${name(rankOf(e.cards[0]!))}s and ${name(rankOf(e.cards[2]!))}s`;
    case "pair":          return `Pair of ${name(r1)}s`;
    case "high":          return `${name(r1)} high`;
  }
}
