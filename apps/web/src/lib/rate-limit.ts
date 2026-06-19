/**
 * In-process token bucket — sized for single-instance deploys. For multi-
 * instance Web tier the operator should swap the storage to Redis (interface
 * is intentionally tiny so a Redis-backed implementation drops in).
 *
 * Each call:
 *   const ok = await rateLimit({ key: `login:${ip}`, capacity: 5, refillPerSec: 0.1 });
 *   if (!ok) → 429
 *
 * On rejection the caller should consider writing a `RATE_LIMIT_TRIGGERED`
 * audit row — `auditRateLimit()` does that for you.
 */
import { prisma } from "./prisma";

type Bucket = { tokens: number; updatedAt: number };
const buckets = new Map<string, Bucket>();

export async function rateLimit(args: {
  key: string;
  capacity: number;
  refillPerSec: number;
}): Promise<boolean> {
  const now = Date.now();
  const b = buckets.get(args.key) ?? { tokens: args.capacity, updatedAt: now };
  const elapsed = (now - b.updatedAt) / 1000;
  b.tokens = Math.min(args.capacity, b.tokens + elapsed * args.refillPerSec);
  b.updatedAt = now;
  if (b.tokens < 1) {
    buckets.set(args.key, b);
    return false;
  }
  b.tokens -= 1;
  buckets.set(args.key, b);
  return true;
}

export async function auditRateLimit(args: {
  key: string;
  ip: string | null;
  userId?: string | null;
  endpoint: string;
}): Promise<void> {
  await prisma.auditLog.create({
    data: {
      action: "RATE_LIMIT_TRIGGERED",
      actorId: args.userId ?? null,
      ip: args.ip,
      detailJson: { key: args.key, endpoint: args.endpoint },
    },
  });
}

/** Pull the client IP from the most-trusted CDN header available, then fall back. */
export function clientIp(req: { headers: Headers }): string {
  return (
    req.headers.get("x-vercel-forwarded-for") ||
    req.headers.get("cf-connecting-ip") ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "0.0.0.0"
  );
}
