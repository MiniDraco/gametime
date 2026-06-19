/**
 * Slots engine.
 *
 *   spin(config, stakeMinor, lines, rng) → SpinResult
 *
 * RNG: caller passes a seed buffer; we run HMAC-counter to produce uniformly
 * distributed reel positions. Same shuffle mechanism as core/rng.ts so a
 * revealed seed lets a verifier reproduce the spin.
 *
 * Payouts are computed line-by-line; matches must be left-to-right on the
 * line's row. Wild substitutes for any non-WILD symbol; an all-WILD line
 * uses the WILD paytable instead of the substituted symbol's.
 */
import { createHmac, randomBytes } from "node:crypto";
import type { ReelConfig, Symbol as SlotSymbol } from "./reels.js";

const HMAC_KEY = process.env.RNG_SEED_HMAC_KEY ?? "DEV";

export interface PaylineHit {
  line: number;
  symbol: SlotSymbol;
  count: number;
  payoutMinor: bigint;
}

export interface SpinResult {
  spinId: string;
  seed: string;
  commit: string;
  positions: number[];               // chosen position per reel
  visible: SlotSymbol[][];           // rows × reels (length = rows × reelCount)
  hits: PaylineHit[];
  totalPayoutMinor: bigint;
}

export function spin(
  config: ReelConfig,
  args: { spinId: string; stakeMinor: bigint; lines: number },
): SpinResult {
  const linesPlayed = clamp(args.lines, 1, config.paylines.length);
  // Stake is the total wager; per-line bet = stake / lines (integer division).
  const perLine = args.stakeMinor / BigInt(linesPlayed);

  const seedBuf = randomBytes(32);
  const seed = seedBuf.toString("hex");
  const commit = createHmac("sha256", HMAC_KEY).update(seedBuf).digest("hex");

  const positions = config.reels.map((reel, i) => nextInt(seedBuf, i, reel.length));
  const visible = buildVisible(config, positions);

  const hits: PaylineHit[] = [];
  for (let lineIdx = 0; lineIdx < linesPlayed; lineIdx++) {
    const line = config.paylines[lineIdx]!;
    const symbols: SlotSymbol[] = line.map((rowIdx, reelIdx) => visible[rowIdx]![reelIdx]!);
    const hit = scoreLine(config, symbols, perLine);
    if (hit) hits.push({ line: lineIdx, ...hit });
  }
  const totalPayoutMinor = hits.reduce((acc, h) => acc + h.payoutMinor, 0n);
  return { spinId: args.spinId, seed, commit, positions, visible, hits, totalPayoutMinor };
}

function buildVisible(config: ReelConfig, positions: number[]): SlotSymbol[][] {
  const rows: SlotSymbol[][] = [];
  for (let r = 0; r < config.rows; r++) rows.push([]);
  for (let reelIdx = 0; reelIdx < config.reels.length; reelIdx++) {
    const reel = config.reels[reelIdx]!;
    const pos = positions[reelIdx]!;
    for (let r = 0; r < config.rows; r++) {
      const symPos = (pos + r) % reel.length;
      rows[r]![reelIdx] = reel[symPos]!;
    }
  }
  return rows;
}

function scoreLine(
  config: ReelConfig,
  symbols: SlotSymbol[],
  perLineStakeMinor: bigint,
): { symbol: SlotSymbol; count: number; payoutMinor: bigint } | null {
  if (symbols.length === 0) return null;
  const wild = config.wildSymbol;
  // Determine the streak symbol (first non-wild, or wild if all wilds).
  let streakSymbol: SlotSymbol | null = null;
  for (const s of symbols) {
    if (s !== wild) { streakSymbol = s; break; }
  }
  const allWilds = streakSymbol === null;
  if (allWilds) streakSymbol = wild;

  // Count how many leading positions match streakSymbol or wild.
  let count = 0;
  for (const s of symbols) {
    if (s === streakSymbol || s === wild) count += 1;
    else break;
  }
  if (count < 2) return null;

  const table = config.paytable[streakSymbol!];
  if (!table) return null;
  const idx = Math.min(count - 2, table.length - 1);
  const multiplier = table[idx] ?? 0;
  if (multiplier <= 0) return null;
  const payoutMinor = perLineStakeMinor * BigInt(multiplier);
  return { symbol: streakSymbol!, count, payoutMinor };
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function nextInt(seed: Buffer, counter: number, max: number): number {
  const limit = Math.floor(0xffffffff / max) * max;
  let block = counter;
  let v: number;
  do {
    const buf = createHmac("sha256", seed).update(intToBuf(block++)).digest();
    v = buf.readUInt32BE(0);
  } while (v >= limit);
  return v % max;
}

function intToBuf(n: number): Buffer {
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(BigInt(n));
  return b;
}
