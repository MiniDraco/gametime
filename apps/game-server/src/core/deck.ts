/**
 * Card deck primitives.
 *
 * Two flavours:
 *   - SingleDeck: 52 cards, used per-hand by poker. Built from rng.newDeck.
 *   - Shoe:       N decks pre-shuffled, used by blackjack until penetration
 *                 threshold triggers a reshuffle.
 *
 * Both deal from index 0 forward and expose deterministic `seed`/`commit`
 * pairs for verifiability (commit published before play, seed revealed after).
 */
import { ALL_CARDS, type Card } from "@gametime/shared/cards";
import { createHmac, randomBytes } from "node:crypto";

const HMAC_KEY = process.env.RNG_SEED_HMAC_KEY ?? "DEV";

export class SingleDeck {
  readonly seed: string;
  readonly commit: string;
  private cards: Card[];
  private idx = 0;

  constructor(opts?: { seedHex?: string }) {
    const seedBuf = opts?.seedHex ? Buffer.from(opts.seedHex, "hex") : randomBytes(32);
    this.seed = seedBuf.toString("hex");
    this.commit = createHmac("sha256", HMAC_KEY).update(seedBuf).digest("hex");
    this.cards = shuffle([...ALL_CARDS], seedBuf);
  }

  draw(): Card {
    const c = this.cards[this.idx++];
    if (!c) throw new Error("deck exhausted");
    return c;
  }

  remaining(): number {
    return this.cards.length - this.idx;
  }
}

export class Shoe {
  readonly seed: string;
  readonly commit: string;
  readonly numDecks: number;
  readonly reshufflePenetration: number; // 0..1; reshuffle when remaining/total < this
  private cards: Card[];
  private idx = 0;
  private total: number;

  constructor(opts: { numDecks?: number; reshufflePenetration?: number; seedHex?: string } = {}) {
    this.numDecks = opts.numDecks ?? 6;
    this.reshufflePenetration = opts.reshufflePenetration ?? 0.25;
    const seedBuf = opts.seedHex ? Buffer.from(opts.seedHex, "hex") : randomBytes(32);
    this.seed = seedBuf.toString("hex");
    this.commit = createHmac("sha256", HMAC_KEY).update(seedBuf).digest("hex");

    const all: Card[] = [];
    for (let i = 0; i < this.numDecks; i++) all.push(...ALL_CARDS);
    this.cards = shuffle(all, seedBuf);
    this.total = this.cards.length;
  }

  draw(): Card {
    const c = this.cards[this.idx++];
    if (!c) throw new Error("shoe exhausted");
    return c;
  }

  /** True when penetration threshold reached — caller should rebuild shoe before next round. */
  needsReshuffle(): boolean {
    return (this.total - this.idx) / this.total < this.reshufflePenetration;
  }

  remaining(): number {
    return this.cards.length - this.idx;
  }
}

/**
 * Deterministic Fisher-Yates seeded by the 32-byte seed. Same algorithm as
 * core/rng.ts so verifiers can reproduce shuffles from a revealed seed.
 */
function shuffle<T>(arr: T[], seed: Buffer): T[] {
  const out = arr.slice();
  let counter = 0;
  for (let i = out.length - 1; i > 0; i--) {
    const j = nextInt(seed, counter++, i + 1);
    const tmp = out[i]!;
    out[i] = out[j]!;
    out[j] = tmp;
  }
  return out;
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
