/**
 * Responsible-gambling breaches: deposits blocked by limits, geo blocks,
 * cool-offs, self-exclusions. Aggregated for regulator-required reporting.
 */
import Link from "next/link";
import { prisma } from "@/lib/prisma";

const PAGE_SIZE = 100;

const RG_ACTIONS = [
  "RG_LIMIT_BLOCKED_DEPOSIT",
  "USER_SELF_EXCLUDED",
  "USER_COOLOFF",
  "USER_RG_LIMIT_CHANGED",
  "GEO_BLOCK_REJECTION",
  "USER_REALITY_CHECK_SHOWN",
] as const;

export default async function RgBreachesPage({
  searchParams,
}: {
  searchParams: Promise<{ since?: string; action?: string }>;
}) {
  const sp = await searchParams;
  const sinceDays = Math.max(1, Math.min(180, Number(sp.since ?? 30)));
  const since = new Date(Date.now() - sinceDays * 24 * 60 * 60 * 1000);
  const action = sp.action ?? "all";

  const where = {
    createdAt: { gte: since },
    action: action === "all"
      ? { in: RG_ACTIONS as unknown as Parameters<typeof prisma.auditLog.findMany>[0]["where"]["action"]["in"] }
      : { equals: action as Parameters<typeof prisma.auditLog.findMany>[0]["where"]["action"]["equals"] },
  } as const;

  const [rows, counts] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: PAGE_SIZE,
      include: { actor: { select: { email: true } } },
    }),
    prisma.auditLog.groupBy({
      by: ["action"],
      where: { createdAt: { gte: since }, action: { in: RG_ACTIONS as unknown as Parameters<typeof prisma.auditLog.groupBy>[0]["where"]["action"]["in"] } },
      _count: { _all: true },
    }),
  ]);
  const countMap = new Map(counts.map((c) => [c.action, c._count._all]));

  return (
    <div>
      <h1 className="font-display text-2xl text-text-hi">Responsible-play breaches</h1>
      <p className="mt-1 text-sm text-text-mid">
        Last {sinceDays} day{sinceDays === 1 ? "" : "s"}. Use the filters to drill into a specific action.
      </p>

      <div className="mt-4 flex flex-wrap gap-2">
        {[7, 30, 90].map((d) => (
          <Link key={d} href={`/admin/rg?since=${d}&action=${action}`}
            className={`rounded-md border px-3 py-1 text-xs ${sinceDays === d ? "border-brand-500 bg-brand-500/20 text-text-hi" : "border-surface-3 text-text-mid hover:border-brand-500"}`}>
            {d} days
          </Link>
        ))}
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-3 lg:grid-cols-6">
        <Stat label="Deposits blocked"   value={countMap.get("RG_LIMIT_BLOCKED_DEPOSIT") ?? 0} action="RG_LIMIT_BLOCKED_DEPOSIT" since={sinceDays} />
        <Stat label="Self-exclusions"    value={countMap.get("USER_SELF_EXCLUDED") ?? 0}        action="USER_SELF_EXCLUDED"        since={sinceDays} />
        <Stat label="Cool-offs"          value={countMap.get("USER_COOLOFF") ?? 0}              action="USER_COOLOFF"              since={sinceDays} />
        <Stat label="Limit changes"      value={countMap.get("USER_RG_LIMIT_CHANGED") ?? 0}    action="USER_RG_LIMIT_CHANGED"    since={sinceDays} />
        <Stat label="Geo blocks"         value={countMap.get("GEO_BLOCK_REJECTION") ?? 0}      action="GEO_BLOCK_REJECTION"      since={sinceDays} />
        <Stat label="Reality checks"     value={countMap.get("USER_REALITY_CHECK_SHOWN") ?? 0} action="USER_REALITY_CHECK_SHOWN" since={sinceDays} />
      </div>

      <table className="mt-6 w-full overflow-hidden rounded-lg border border-surface-3 text-sm">
        <thead className="bg-surface-2 text-left text-text-mid">
          <tr>
            <th className="px-3 py-2">When</th>
            <th className="px-3 py-2">Action</th>
            <th className="px-3 py-2">Actor</th>
            <th className="px-3 py-2">Subject</th>
            <th className="px-3 py-2">Detail</th>
          </tr>
        </thead>
        <tbody className="bg-surface-1 text-text-hi">
          {rows.length === 0 ? (
            <tr><td colSpan={5} className="px-3 py-6 text-center text-text-lo">No breaches in the selected window.</td></tr>
          ) : rows.map((r) => (
            <tr key={r.id} className="border-t border-surface-3">
              <td className="px-3 py-2 font-mono text-xs text-text-mid">{r.createdAt.toISOString().slice(0, 19).replace("T", " ")}</td>
              <td className="px-3 py-2 font-mono text-xs">{r.action}</td>
              <td className="px-3 py-2 text-xs">{r.actor?.email ?? r.actorId ?? "system"}</td>
              <td className="px-3 py-2 font-mono text-xs text-text-mid">{r.subjectId ?? ""}</td>
              <td className="px-3 py-2 max-w-md truncate font-mono text-xs text-text-mid">{r.detailJson ? JSON.stringify(r.detailJson) : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Stat({ label, value, action, since }: { label: string; value: number; action: string; since: number }) {
  return (
    <Link href={`/admin/rg?since=${since}&action=${action}`} className="rounded-lg border border-surface-3 bg-surface-1 p-4 hover:border-brand-500">
      <div className="text-xs uppercase tracking-wider text-text-lo">{label}</div>
      <div className="mt-1 font-mono text-2xl text-text-hi">{value}</div>
    </Link>
  );
}
