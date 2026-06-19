/**
 * Lightweight client-error sink. The error boundary POSTs here with just a
 * digest + sanitized message. Rate-limited per IP to defeat log flooding;
 * unauthenticated callers are accepted (errors during sign-in matter too)
 * but bound to a tighter bucket than authenticated ones.
 */
import { NextResponse, type NextRequest } from "next/server";
import { log } from "@/lib/logger";
import { rateLimit, clientIp } from "@/lib/rate-limit";
import { auth, userIdFromSession } from "@/lib/auth";

export async function POST(req: NextRequest) {
  const session = await auth();
  const userId = userIdFromSession(session);
  const ip = clientIp(req);
  const key = userId ? `cerr:u:${userId}` : `cerr:ip:${ip}`;
  const capacity = userId ? 30 : 6;
  const refillPerSec = userId ? 1 / 60 : 1 / 600;
  const ok = await rateLimit({ key, capacity, refillPerSec });
  if (!ok) return NextResponse.json({ ok: true, throttled: true });

  try {
    const raw = await req.text();
    if (raw.length > 4000) return NextResponse.json({ ok: false, error: "too large" }, { status: 413 });
    const body = JSON.parse(raw) as { digest?: string; message?: string };
    log.warn(
      { digest: String(body.digest ?? "").slice(0, 64), message: String(body.message ?? "").slice(0, 500), userId, ip },
      "client error",
    );
  } catch {
    // Ignore malformed bodies — don't leak parse error details.
  }
  return NextResponse.json({ ok: true });
}
