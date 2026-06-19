import { brand } from "@gametime/branding";
import { prisma } from "@/lib/prisma";

/**
 * Operator dashboard. Real Prisma queries — no mock data.
 * 24h windows are rolling from `now`.
 */
export default async function AdminOverview() {
  const now = new Date();
  const since24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);

  const [activePlayers, openTables, pendingWithdrawals, pendingKyc, deposits24h, rake24h, rgBreaches24h, selfExclusions] =
    await Promise.all([
      prisma.user.count({ where: { lastLoginAt: { gte: since24h } } }),
      prisma.pokerTable.count({ where: { status: "OPEN" } }),
      prisma.withdrawal.count({ where: { status: "PENDING" } }),
      prisma.user.count({ where: { kycStatus: "PENDING" } }),
      prisma.deposit.aggregate({
        where: { status: "CAPTURED", capturedAt: { gte: since24h } },
        _sum: { amountMinor: true },
      }),
      prisma.hand.aggregate({
        where: { endedAt: { gte: since24h } },
        _sum: { rakeMinor: true },
      }),
      prisma.auditLog.count({
        where: { action: { in: ["RG_LIMIT_BLOCKED_DEPOSIT", "USER_SELF_EXCLUDED"] }, createdAt: { gte: since24h } },
      }),
      prisma.user.count({ where: { status: "SELF_EXCLUDED" } }),
    ]);

  const cards = [
    { label: "Active players (24h)", value: String(activePlayers), tone: "neutral" as const },
    { label: "Open tables", value: String(openTables), tone: "neutral" as const },
    { label: "Pending withdrawals", value: String(pendingWithdrawals), tone: "warn" as const },
    { label: "Pending KYC", value: String(pendingKyc), tone: "warn" as const },
    { label: "Net deposits (24h)", value: brand.formatMoney(deposits24h._sum.amountMinor ?? 0n), tone: "good" as const },
    { label: "Net rake (24h)", value: brand.formatMoney(rake24h._sum.rakeMinor ?? 0n), tone: "good" as const },
    { label: "RG breaches (24h)", value: String(rgBreaches24h), tone: "warn" as const },
    { label: "Self-exclusions (active)", value: String(selfExclusions), tone: "neutral" as const },
  ];

  return (
    <div>
      <h1 className="font-display text-2xl text-text-hi">Overview</h1>
      <p className="mt-1 text-sm text-text-mid">
        Snapshot of operator-relevant metrics. All admin actions are recorded in the audit log.
      </p>
      <div className="mt-6 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {cards.map((c) => (
          <div key={c.label} className="rounded-lg border border-surface-3 bg-surface-1 p-4">
            <div className="text-xs uppercase tracking-wider text-text-lo">{c.label}</div>
            <div
              className={
                "mt-1 font-mono text-2xl " +
                (c.tone === "warn" ? "text-warn" : "text-text-hi")
              }
            >
              {c.value}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
