/** A standard 52-card deck representation, shared by all card games. */

export const SUITS = ["c", "d", "h", "s"] as const;        // clubs, diamonds, hearts, spades
export const RANKS = [
  "2", "3", "4", "5", "6", "7", "8", "9", "T", "J", "Q", "K", "A",
] as const;

export type Suit = (typeof SUITS)[number];
export type Rank = (typeof RANKS)[number];

/** Two-character card code, e.g. "Ah" = Ace of Hearts, "Td" = 10 of Diamonds. */
export type Card = `${Rank}${Suit}`;

export const ALL_CARDS: readonly Card[] = RANKS.flatMap((r) =>
  SUITS.map((s) => `${r}${s}` as Card),
);

export function rankOf(c: Card): Rank {
  return c[0] as Rank;
}
export function suitOf(c: Card): Suit {
  return c[1] as Suit;
}
/** 2..14, where 14 = Ace. */
export function rankValue(r: Rank): number {
  return RANKS.indexOf(r) + 2;
}
