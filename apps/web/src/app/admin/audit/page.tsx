/**
 * Audit log viewer. Append-only — no edits ever from the UI.
 * Filterable by action; defaults to the regulator-facing severities.
 */
import Link from "next/link";
import { prisma } from "@/lib/prisma";

const PAGE_SIZE = 50;

const SEVERITY_GROUPS = {
  all: undefined,
  admin: ["ADMIN_BALANCE_ADJUSTMENT", "ADMIN_USER_SUSPENDED", "ADMIN_USER_REINSTATED", "ADMIN_WITHDRAWAL_HELD", "ADMIN_WITHDRAWAL_RELEASED", "ADMIN_LOGIN"] as const,
  rg: ["USER_SELF_EXCLUDED", "USER_COOLOFF", "USER_RG_LIMIT_CHANGED", "RG_LIMIT_BLOCKED_DEPOSIT", "GEO_BLOCK_REJECTION"] as const,
  kyc: ["USER_KYC_SUBMITTED", "USER_KYC_VERIFIED", "USER_KYC_REJECTED"] as const,
  rng: ["RNG_SEED_GENERATED", "RNG_SEED_REVEALED"] as const,
};

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<{ group?: string; page?: string }>;
}) {
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page ?? 1));
  const group = (sp.group ?? "all") as keyof typeof SEVERITY_GROUPS;
  const actions = SEVERITY_GROUPS[group];

  const where = actions ? { action: { in: actions as unknown as string[] as Parameters<typeof prisma.auditLog.findMany>[0]["where"]["action"]["in"] } } : {};
  const [rows, total] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: PAGE_SIZE,
      skip: (page - 1) * PAGE_SIZE,
      include: { actor: { select: { email: true, displayName: true } } },
    }),
    prisma.auditLog.count({ where }),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div>
      <h1 className="font-display text-2xl text-text-hi">Audit log</h1>
      <p className="mt-1 text-sm text-text-mid">
        Append-only record of every admin action and sensitive event. Retained per regulator requirements.
      </p>

      <div className="mt-4 flex flex-wrap gap-2">
        {(Object.keys(SEVERITY_GROUPS) as Array<keyof typeof SEVERITY_GROUPS>).map((g) => (
          <Link
            key={g}
            href={`/admin/audit?group=${g}`}
            className={`rounded-md border px-3 py-1 text-xs uppercase ${
              group === g
                ? "border-brand-500 bg-brand-500/20 text-text-hi"
                : "border-surface-3 text-text-mid hover:border-brand-500"
            }`}
          >
            {g}
          </Link>
        ))}
      </div>

      <table className="mt-6 w-full overflow-hidden rounded-lg border border-surface-3 text-sm">
        <thead className="bg-surface-2 text-left text-text-mid">
          <tr>
            <th className="px-3 py-2">When</th>
            <th className="px-3 py-2">Action</th>
            <th className="px-3 py-2">Actor</th>
            <th className="px-3 py-2">Subject</th>
            <th className="px-3 py-2">IP</th>
            <th className="px-3 py-2">Detail</th>
          </tr>
        </thead>
        <tbody className="bg-surface-1 text-text-hi">
          {rows.length === 0 ? (
            <tr><td colSpan={6} className="px-3 py-6 text-center text-text-lo">No entries.</td></tr>
          ) : rows.map((r) => (
            <tr key={r.id} className="border-t border-surface-3">
              <td className="px-3 py-2 font-mono text-xs text-text-mid">{r.createdAt.toISOString().slice(0, 19).replace("T", " ")}</td>
              <td className="px-3 py-2 font-mono text-xs">{r.action}</td>
              <td className="px-3 py-2 text-xs">{r.actor?.email ?? r.actorId ?? "system"}</td>
              <td className="px-3 py-2 font-mono text-xs text-text-mid">{r.subjectId ?? ""}</td>
              <td className="px-3 py-2 font-mono text-xs text-text-mid">{r.ip ?? ""}</td>
              <td className="px-3 py-2 max-w-md truncate font-mono text-xs text-text-mid">
                {r.detailJson ? JSON.stringify(r.detailJson) : ""}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {totalPages > 1 && (
        <div className="mt-4 flex items-center justify-between text-sm text-text-mid">
          <div>Page {page} of {totalPages}</div>
          <div className="flex gap-2">
            {page > 1 && <Link href={`/admin/audit?group=${group}&page=${page - 1}`} className="rounded border border-surface-3 px-3 py-1 hover:border-brand-500">← Prev</Link>}
            {page < totalPages && <Link href={`/admin/audit?group=${group}&page=${page + 1}`} className="rounded border border-surface-3 px-3 py-1 hover:border-brand-500">Next →</Link>}
          </div>
        </div>
      )}
    </div>
  );
}
