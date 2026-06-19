/**
 * Slot machine "Classic Reels" config.
 *
 * Each reel is a strip of symbols; a spin picks one position per reel and
 * displays the picked row +/- 1 (3 rows visible). Paylines are evaluated
 * left-to-right starting on reel 0; first matching streak per line scores.
 *
 * The reel composition + paytable jointly determine RTP. For a regulated
 * launch, this file would be replaced by a certified module signed off by
 * GLI / iTech Labs / BMM. The math here is intentionally simple — the
 * structure is what matters for the seam.
 */

export type Symbol = "7" | "BAR" | "BELL" | "CHERRY" | "LEMON" | "PLUM" | "WILD";

export interface ReelConfig {
  reels: Symbol[][];
  /** Row count visible per reel. 3 is standard. */
  rows: number;
  /** Paylines as (rowIndex per reel) — length 5. */
  paylines: number[][];
  /** Pay table: payout multiplier for [symbol][matchCount-2]. 5+ uses last entry. */
  paytable: Record<Symbol, number[]>;
  /** Wild substitutes for any non-scatter (here we only have one scatter-less variant). */
  wildSymbol: Symbol;
}

export const CLASSIC_REELS: ReelConfig = {
  rows: 3,
  // 5 reels of 30 stops each. Symbol frequencies weighted to target ~96% RTP.
  reels: [
    ["7","BAR","BELL","BELL","CHERRY","CHERRY","LEMON","LEMON","LEMON","PLUM","PLUM","PLUM","BAR","BELL","CHERRY","LEMON","PLUM","WILD","BAR","BELL","CHERRY","LEMON","PLUM","BAR","BELL","CHERRY","LEMON","PLUM","BAR","BELL"],
    ["7","BAR","BAR","BELL","BELL","CHERRY","CHERRY","LEMON","LEMON","PLUM","PLUM","BAR","BELL","CHERRY","LEMON","PLUM","WILD","BAR","BELL","CHERRY","LEMON","PLUM","BAR","BELL","CHERRY","LEMON","PLUM","7","BAR","BELL"],
    ["7","BAR","BELL","CHERRY","LEMON","PLUM","WILD","BAR","BAR","BELL","BELL","CHERRY","LEMON","PLUM","BAR","BELL","CHERRY","LEMON","PLUM","BAR","BELL","CHERRY","LEMON","PLUM","7","BAR","BELL","CHERRY","LEMON","PLUM"],
    ["7","BAR","BAR","BELL","BELL","CHERRY","CHERRY","LEMON","LEMON","PLUM","PLUM","BAR","BELL","CHERRY","LEMON","PLUM","WILD","BAR","BELL","CHERRY","LEMON","PLUM","BAR","BELL","CHERRY","LEMON","PLUM","7","BAR","BELL"],
    ["7","BAR","BELL","BELL","CHERRY","CHERRY","LEMON","LEMON","LEMON","PLUM","PLUM","PLUM","BAR","BELL","CHERRY","LEMON","PLUM","WILD","BAR","BELL","CHERRY","LEMON","PLUM","BAR","BELL","CHERRY","LEMON","PLUM","BAR","BELL"],
  ],
  // 9 lines (3 horizontals, 2 V/inverted-V, 4 zig-zags).
  paylines: [
    [1,1,1,1,1], // middle row
    [0,0,0,0,0], // top row
    [2,2,2,2,2], // bottom row
    [0,1,2,1,0], // V
    [2,1,0,1,2], // inverted V
    [1,0,0,0,1],
    [1,2,2,2,1],
    [0,0,1,2,2],
    [2,2,1,0,0],
  ],
  paytable: {
    "7":      [0, 50, 200, 500, 2000],
    "BAR":    [0, 20, 80,  200, 500],
    "BELL":   [0, 10, 40,  120, 300],
    "CHERRY": [2,  5, 25,  80,  200],
    "LEMON":  [0,  4, 15,  50,  120],
    "PLUM":   [0,  3, 12,  40,  100],
    "WILD":   [0, 100, 500, 1000, 5000], // wild line bonus when all wilds
  },
  wildSymbol: "WILD",
};
