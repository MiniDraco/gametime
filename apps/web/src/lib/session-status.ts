/**
 * Live status check — read-through for routes/pages that need to verify the
 * signed-in user is still ACTIVE. The JWT carries role + sub but never the
 * up-to-date status, so a SELF_EXCLUDED / SUSPENDED / COOLOFF user with a
 * stale token must be re-checked at every gameplay/withdrawal entry point.
 *
 *   const live = await ensurePlayable(userId);
 *   if (!live.ok) redirect(live.redirect);
 */
import { redirect } from "next/navigation";
import { prisma } from "./prisma";

export type LiveStatus =
  | { ok: true; userId: string }
  | { ok: false; redirect: string };

export async function getLiveStatus(userId: string): Promise<LiveStatus> {
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: { status: true, cooloffUntil: true, selfExcludedUntil: true },
  });
  if (!u) return { ok: false, redirect: "/login" };
  if (u.status === "SUSPENDED" || u.status === "CLOSED") {
    return { ok: false, redirect: "/blocked?reason=suspended" };
  }
  if (u.status === "SELF_EXCLUDED") {
    if (!u.selfExcludedUntil || u.selfExcludedUntil > new Date()) {
      return { ok: false, redirect: "/blocked?reason=self-excluded" };
    }
  }
  if (u.cooloffUntil && u.cooloffUntil > new Date()) {
    return { ok: false, redirect: "/blocked?reason=cooloff" };
  }
  return { ok: true, userId };
}

/** Page-side: redirects unless the user is live. */
export async function ensurePlayable(userId: string): Promise<void> {
  const live = await getLiveStatus(userId);
  if (!live.ok) redirect(live.redirect);
}
