/**
 * Token-bucket rate limit per (userId, ip). In-memory for now; replace with
 * Redis when scaling beyond one game-server instance.
 */
const BUCKET_CAP = 30;       // tokens
const REFILL_PER_SEC = 15;

type Bucket = { tokens: number; updatedAt: number };
const buckets = new Map<string, Bucket>();

export function rateLimit(userId: string | undefined, ip: string): boolean {
  const key = `${userId ?? "anon"}:${ip}`;
  const now = Date.now();
  const b = buckets.get(key) ?? { tokens: BUCKET_CAP, updatedAt: now };
  const elapsed = (now - b.updatedAt) / 1000;
  b.tokens = Math.min(BUCKET_CAP, b.tokens + elapsed * REFILL_PER_SEC);
  b.updatedAt = now;
  if (b.tokens < 1) {
    buckets.set(key, b);
    return false;
  }
  b.tokens -= 1;
  buckets.set(key, b);
  return true;
}
