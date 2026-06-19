/**
 * Pure side-pot construction. Used by both Hold'em/Omaha (engine.ts) and
 * Stud (stud.ts). Extracted so it can be unit-tested in isolation.
 *
 * Algorithm (Marina del Rey):
 *   1. Sort all positive contribution levels ascending.
 *   2. For each level L (with previous P), the pot piece is
 *        (L - P) * (number of seats whose contribution >= L)
 *      and only seats that contributed >= L AND did not fold are eligible
 *      to win it.
 *   3. Sum of all pot amounts equals total contribution.
 *
 * Orphan-pot handling: when every contributor at a level folded, no live
 * seat is eligible to win that piece. Earlier versions silently dropped the
 * chips (sum-of-pots != total contribution → engine settle() then plugged
 * the missing amount into RAKE, hiding a real money-loss bug). We now KEEP
 * the piece in the result with `orphan: true`; the caller's settle() is
 * responsible for routing it (standard rule: it stays with the higher pot
 * level when one exists, otherwise sweeps to RAKE/HOUSE explicitly).
 */

export interface PotPiece {
  amount: bigint;
  /** Seats eligible to win this piece. Empty iff this is an orphan piece. */
  eligibleSeats: number[];
  /** True when no eligible seats remain (every contributor at this level folded). */
  orphan: boolean;
}

export function buildSidePots(args: {
  contributions: Map<number /* seat */, bigint>;
  foldedSeats: Set<number>;
}): PotPiece[] {
  const seats = Array.from(args.contributions.entries());
  const levels = uniqueAscending(seats.map(([, c]) => c).filter((c) => c > 0n));

  let prev = 0n;
  const pots: PotPiece[] = [];
  for (const level of levels) {
    const eligibleSeats: number[] = [];
    let contributors = 0;
    for (const [seat, contrib] of seats) {
      if (contrib >= level) contributors += 1;
      if (contrib >= level && !args.foldedSeats.has(seat)) eligibleSeats.push(seat);
    }
    const amount = (level - prev) * BigInt(contributors);
    if (amount > 0n) {
      pots.push({ amount, eligibleSeats, orphan: eligibleSeats.length === 0 });
    }
    prev = level;
  }
  return pots;
}

function uniqueAscending(arr: bigint[]): bigint[] {
  const set = new Set(arr.map((b) => b.toString()));
  return Array.from(set).map(BigInt).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}
