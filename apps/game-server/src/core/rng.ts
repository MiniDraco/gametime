/**
 * Cryptographic RNG with provable-fair commit/reveal.
 *
 * Per hand:
 *   1. Generate a 256-bit random `seed` using crypto.randomBytes.
 *   2. Publish `commit = HMAC(RNG_SEED_HMAC_KEY, seed)` BEFORE dealing.
 *   3. After the hand ends, reveal `seed`. Anyone can recompute HMAC and
 *      verify the cards were not adjusted post-hoc.
 *
 * The seed drives a deterministic Fisher-Yates shuffle. The shuffled deck
 * is consumed in deal order, recorded in the hand's event log.
 *
 * NOTE: For a regulated launch, the operator must use an RNG library
 * certified by GLI / iTech Labs / BMM. This module's interface is
 * compatible with such drop-ins (replace `randomBytes` with the certified
 * provider's API and keep commit/reveal semantics).
 */
import { createHmac, randomBytes } from "node:crypto";
import { ALL_CARDS, type Card } from "@gametime/shared/cards";
import { appendFileSync } from "node:fs";

const HMAC_KEY = process.env.RNG_SEED_HMAC_KEY ?? "";
const AUDIT_PATH = process.env.RNG_AUDIT_LOG_PATH ?? "./audit-exports/rng.log";

if (!HMAC_KEY && process.env.NODE_ENV === "production") {
  throw new Error("RNG_SEED_HMAC_KEY must be set in production");
}

export type SeededDeck = {
  seed: string;          // hex; revealed at end of hand
  commit: string;        // hex; published before deal
  cards: Card[];         // shuffled deck, deal from index 0
};

/** Generate a fresh shuffled deck plus the public commit. */
export function newDeck(handPublicId: string): SeededDeck {
  const seedBuf = randomBytes(32);
  const seed = seedBuf.toString("hex");
  const commit = createHmac("sha256", HMAC_KEY || "DEV").update(seedBuf).digest("hex");

  const cards = shuffle([...ALL_CARDS], seedBuf);

  // Append-only audit row. In production this should write to a write-once
  // bucket (S3 Object Lock) so revealed seeds can't be tampered with.
  try {
    appendFileSync(
      AUDIT_PATH,
      JSON.stringify({ ts: new Date().toISOString(), handPublicId, commit }) + "\n",
    );
  } catch {
    // log only; do not block the hand on audit-log unavailability in dev.
  }

  return { seed, commit, cards };
}

/** Verify a previously revealed seed against a commit. Public, deterministic. */
export function verifyReveal(seedHex: string, commit: string): boolean {
  const expected = createHmac("sha256", HMAC_KEY || "DEV")
    .update(Buffer.from(seedHex, "hex"))
    .digest("hex");
  return expected === commit;
}

/**
 * Deterministic Fisher-Yates seeded by the 32-byte seed.
 * Uses HMAC-SHA256 as a counter-based stream so the shuffle is reproducible
 * without pulling in a heavier CSPRNG dependency.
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
  // Rejection sampling to avoid modulo bias.
  const range = max;
  const limit = Math.floor(0xffffffff / range) * range;
  let block = counter;
  let v: number;
  do {
    const buf = createHmac("sha256", seed).update(intToBuf(block++)).digest();
    v = buf.readUInt32BE(0);
  } while (v >= limit);
  return v % range;
}

function intToBuf(n: number): Buffer {
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(BigInt(n));
  return b;
}
