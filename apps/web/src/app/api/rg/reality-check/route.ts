/**
 * Audit-only endpoint hit by the reality-check dialog when dismissed.
 * Records a USER_REALITY_CHECK_SHOWN row so the regulator-required count
 * surfaces on /admin/rg.
 *
 * Auth + rate-limit gated to defeat unauthenticated audit-log flooding (and
 * to throttle a malicious or buggy client from spamming dismissals).
 */
import { NextResponse, type NextRequest } from "next/server";
import { auth, userIdFromSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { rateLimit, clientIp } from "@/lib/rate-limit";

export async function POST(req: NextRequest) {
  const session = await auth();
  const userId = userIdFromSession(session);
  if (!userId) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });

  const ip = clientIp(req);
  const ok = await rateLimit({ key: `rc:${userId}:${ip}`, capacity: 6, refillPerSec: 1 / 600 });
  if (!ok) return NextResponse.json({ ok: true, throttled: true });

  await prisma.auditLog.create({
    data: { action: "USER_REALITY_CHECK_SHOWN", actorId: userId, subjectId: userId },
  });
  return NextResponse.json({ ok: true });
}
