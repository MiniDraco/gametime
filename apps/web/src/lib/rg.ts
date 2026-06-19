/**
 * Responsible-gambling state + enforcement.
 *
 * Limits live in `RgLimit` rows; the *current* value for a (user, scope) pair
 * is the most recent row whose `effectiveAt <= now` and `replacedAt IS NULL`.
 * Increases must wait `RG_COOLOFF_INCREASE_DELAY_HOURS`; decreases are immediate.
 *
 * Defaults come from env so the operator can tune without a schema change:
 *   RG_DEFAULT_DAILY_DEPOSIT_LIMIT   (in major units, e.g. "500" = $500/day)
 *   RG_DEFAULT_WEEKLY_DEPOSIT_LIMIT
 *   RG_DEFAULT_MONTHLY_DEPOSIT_LIMIT
 *   RG_COOLOFF_INCREASE_DELAY_HOURS
 */
import { prisma } from "./prisma";
import { brand } from "@gametime/branding";
import { rgDepositLimitCheck, type GateResult } from "./compliance";

export type LimitScope =
  | "DEPOSIT_DAILY" | "DEPOSIT_WEEKLY" | "DEPOSIT_MONTHLY"
  | "LOSS_DAILY"    | "LOSS_WEEKLY"    | "LOSS_MONTHLY"
  | "WAGER_DAILY"   | "WAGER_WEEKLY"   | "WAGER_MONTHLY"
  | "SESSION_TIME_MIN";

const ENV_DEFAULTS: Partial<Record<LimitScope, bigint>> = {
  DEPOSIT_DAILY:   majorEnv("RG_DEFAULT_DAILY_DEPOSIT_LIMIT", 500n),
  DEPOSIT_WEEKLY:  majorEnv("RG_DEFAULT_WEEKLY_DEPOSIT_LIMIT", 2000n),
  DEPOSIT_MONTHLY: majorEnv("RG_DEFAULT_MONTHLY_DEPOSIT_LIMIT", 5000n),
};

const COOLOFF_INCREASE_HOURS = Number(process.env.RG_COOLOFF_INCREASE_DELAY_HOURS ?? "24");

function majorEnv(name: string, fallback: bigint): bigint {
  const raw = process.env[name];
  if (!raw) return fallback * BigInt(brand.currency.minorPerMajor);
  return BigInt(raw) * BigInt(brand.currency.minorPerMajor);
}

export interface CurrentLimits {
  dailyDepositMinor: bigint;
  weeklyDepositMinor: bigint;
  monthlyDepositMinor: bigint;
}

export async function getCurrentLimits(userId: string): Promise<CurrentLimits> {
  const now = new Date();
  const rows = await prisma.rgLimit.findMany({
    where: { userId, replacedAt: null, effectiveAt: { lte: now } },
  });
  const get = (scope: LimitScope): bigint =>
    rows.find((r) => r.scope === scope)?.valueMinor ??
    ENV_DEFAULTS[scope] ??
    0n;
  return {
    dailyDepositMinor: get("DEPOSIT_DAILY"),
    weeklyDepositMinor: get("DEPOSIT_WEEKLY"),
    monthlyDepositMinor: get("DEPOSIT_MONTHLY"),
  };
}

/**
 * Set or change a limit. Decreases are effective immediately; increases are
 * queued to take effect after the cooling-off delay. The previous row is
 * marked `replacedAt = now` so historical lookups remain valid.
 */
export async function setLimit(args: {
  userId: string;
  scope: LimitScope;
  valueMinor: bigint;
  actorId: string;
  reason?: string;
}): Promise<{ effectiveAt: Date }> {
  return prisma.$transaction(async (tx) => {
    const now = new Date();
    const current = await tx.rgLimit.findFirst({
      where: { userId: args.userId, scope: args.scope, replacedAt: null, effectiveAt: { lte: now } },
      orderBy: { effectiveAt: "desc" },
    });
    const isIncrease = current ? args.valueMinor > current.valueMinor : true;
    const effectiveAt = isIncrease
      ? new Date(now.getTime() + COOLOFF_INCREASE_HOURS * 60 * 60 * 1000)
      : now;

    if (current) {
      await tx.rgLimit.update({
        where: { id: current.id },
        data: { replacedAt: now },
      });
    }
    await tx.rgLimit.create({
      data: {
        userId: args.userId,
        scope: args.scope,
        valueMinor: args.valueMinor,
        effectiveAt,
      },
    });
    await tx.auditLog.create({
      data: {
        action: "USER_RG_LIMIT_CHANGED",
        actorId: args.actorId,
        subjectId: args.userId,
        detailJson: {
          scope: args.scope,
          previousMinor: current?.valueMinor.toString() ?? null,
          newMinor: args.valueMinor.toString(),
          effectiveAt: effectiveAt.toISOString(),
          reason: args.reason ?? null,
        },
      },
    });
    return { effectiveAt };
  });
}

export async function applyCooloff(userId: string, hours: number, actorId: string): Promise<void> {
  const until = new Date(Date.now() + hours * 60 * 60 * 1000);
  await prisma.user.update({
    where: { id: userId },
    data: { status: "COOLOFF", cooloffUntil: until },
  });
  await prisma.auditLog.create({
    data: { action: "USER_COOLOFF", actorId, subjectId: userId, detailJson: { until: until.toISOString() } },
  });
}

/**
 * Self-exclusion. Most regulators set a minimum of 6 months. Pass `null` for
 * the indefinite option (manual operator review required to unwind).
 */
export async function applySelfExclusion(
  userId: string,
  durationDays: number | null,
  actorId: string,
): Promise<void> {
  const until = durationDays === null
    ? null
    : new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000);
  const updated = await prisma.user.update({
    where: { id: userId },
    data: { status: "SELF_EXCLUDED", selfExcludedUntil: until },
    select: { email: true },
  });
  await prisma.auditLog.create({
    data: {
      action: "USER_SELF_EXCLUDED",
      actorId,
      subjectId: userId,
      detailJson: { until: until?.toISOString() ?? "indefinite" },
    },
  });
  try {
    const { sendSelfExclusionConfirmedEmail } = await import("./email");
    await sendSelfExclusionConfirmedEmail({
      to: updated.email,
      until: until?.toISOString().slice(0, 10) ?? "indefinite",
    });
  } catch (e) {
    console.warn("self-exclusion email failed:", e);
  }
}

/**
 * Pre-deposit check: returns ok=false if this deposit would breach a limit.
 * Caller should write a `RG_LIMIT_BLOCKED_DEPOSIT` audit row on rejection.
 */
export async function checkDepositLimits(args: {
  userId: string;
  proposedMinor: bigint;
}): Promise<GateResult> {
  const limits = await getCurrentLimits(args.userId);
  const now = new Date();
  const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const monthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  // CRITICAL: count PENDING + AUTHORIZED + CAPTURED deposits, not just
  // CAPTURED. Otherwise a user firing N parallel /api/checkout requests each
  // just under the daily cap would all pass the gate (none have webhook-
  // captured yet) and silently blow past the regulatory limit.
  // For pending deposits we use createdAt (capturedAt is null until webhook).
  const inWindow = (since: Date) => ({
    userId: args.userId,
    OR: [
      { status: "CAPTURED" as const,                       capturedAt: { gte: since } },
      { status: { in: ["PENDING", "AUTHORIZED"] as const }, createdAt: { gte: since } },
    ],
  });
  const [d, w, m] = await Promise.all([
    prisma.deposit.aggregate({ _sum: { amountMinor: true }, where: inWindow(dayAgo)   }),
    prisma.deposit.aggregate({ _sum: { amountMinor: true }, where: inWindow(weekAgo)  }),
    prisma.deposit.aggregate({ _sum: { amountMinor: true }, where: inWindow(monthAgo) }),
  ]);

  return rgDepositLimitCheck({
    proposedMinor: args.proposedMinor,
    dailyTotalMinor: d._sum.amountMinor ?? 0n,
    weeklyTotalMinor: w._sum.amountMinor ?? 0n,
    monthlyTotalMinor: m._sum.amountMinor ?? 0n,
    dailyCapMinor: limits.dailyDepositMinor,
    weeklyCapMinor: limits.weeklyDepositMinor,
    monthlyCapMinor: limits.monthlyDepositMinor,
  });
}
