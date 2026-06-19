/**
 * Transactions explorer. Lists JournalEntry rows with their postings, filterable
 * by kind. Each row links to the related Hand / Deposit / Withdrawal when set.
 */
import Link from "next/link";
import { brand } from "@gametime/branding";
import { prisma } from "@/lib/prisma";

const PAGE_SIZE = 50;

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<{ kind?: string; page?: string; user?: string; hand?: string }>;
}) {
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page ?? 1));
  const kind = (sp.kind ?? "all").toUpperCase();
  const user = (sp.user ?? "").trim();
  const hand = (sp.hand ?? "").trim();

  const baseWhere: Parameters<typeof prisma.journalEntry.findMany>[0]["where"] = {};
  if (kind !== "ALL") baseWhere.kind = kind as Parameters<typeof prisma.journalEntry.findMany>[0]["where"]["kind"];
  if (hand) baseWhere.handId = hand;
  if (user) {
    // Resolve user id by exact match or by email substring.
    const u = await prisma.user.findFirst({
      where: { OR: [{ id: user }, { email: { contains: user, mode: "insensitive" } }] },
      select: { id: true },
    });
    if (u) {
      baseWhere.postings = { some: { account: { ownerUserId: u.id } } };
    } else {
      baseWhere.id = "no-such-user";   // forces empty result
    }
  }
  const where = baseWhere;
  const [entries, total] = await Promise.all([
    prisma.journalEntry.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: PAGE_SIZE,
      skip: (page - 1) * PAGE_SIZE,
      include: {
        postings: {
          include: { account: { select: { type: true, ownerUserId: true } } },
        },
      },
    }),
    prisma.journalEntry.count({ where }),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const kinds = ["all", "DEPOSIT", "WITHDRAWAL", "BET", "PAYOUT", "RAKE", "ADJUSTMENT", "REFUND", "CHARGEBACK", "BONUS_GRANT"];

  return (
    <div>
      <h1 className="font-display text-2xl text-text-hi">Transactions</h1>
      <p className="mt-1 text-sm text-text-mid">
        All ledger journal entries. Each shows its balanced postings.
      </p>

      <form className="mt-4 flex flex-wrap gap-2">
        <input
          name="user" defaultValue={user} placeholder="user email or id"
          className="w-56 rounded-md border border-surface-3 bg-surface-2 px-3 py-1 text-sm text-text-hi focus:border-brand-500 focus:outline-none"
        />
        <input
          name="hand" defaultValue={hand} placeholder="hand id"
          className="w-56 rounded-md border border-surface-3 bg-surface-2 px-3 py-1 text-sm text-text-hi focus:border-brand-500 focus:outline-none"
        />
        <input type="hidden" name="kind" value={kind === "ALL" ? "all" : kind} />
        <button className="rounded-md bg-brand-500 px-3 py-1 text-sm font-medium text-ink hover:bg-brand-400">
          Search
        </button>
      </form>

      <div className="mt-3 flex flex-wrap gap-2">
        {kinds.map((k) => {
          const params = new URLSearchParams({ kind: k });
          if (user) params.set("user", user);
          if (hand) params.set("hand", hand);
          return (
            <Link
              key={k}
              href={`/admin/transactions?${params.toString()}`}
              className={`rounded-md border px-3 py-1 text-xs ${
                kind === k.toUpperCase()
                  ? "border-brand-500 bg-brand-500/20 text-text-hi"
                  : "border-surface-3 text-text-mid hover:border-brand-500"
              }`}
            >
              {k.toLowerCase()}
            </Link>
          );
        })}
      </div>

      <div className="mt-6 space-y-2">
        {entries.length === 0 ? (
          <div className="rounded-lg border border-surface-3 bg-surface-1 p-6 text-center text-text-lo">
            No transactions match this filter.
          </div>
        ) : entries.map((j) => (
          <details key={j.id} className="rounded-lg border border-surface-3 bg-surface-1 p-3 text-sm">
            <summary className="flex cursor-pointer items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="rounded bg-surface-3 px-2 py-0.5 font-mono text-xs text-text-hi">{j.kind}</span>
                <span className="font-mono text-xs text-text-lo">{j.createdAt.toISOString().slice(0, 19).replace("T", " ")}</span>
                {j.reason && <span className="text-text-mid">{j.reason}</span>}
              </div>
              <div className="font-mono text-xs text-text-lo">{j.idempotencyKey}</div>
            </summary>
            <table className="mt-3 w-full text-xs">
              <thead className="text-text-mid">
                <tr><th className="px-2 py-1 text-left">Account</th><th className="px-2 py-1 text-left">Owner</th><th className="px-2 py-1 text-right">Amount</th></tr>
              </thead>
              <tbody>
                {j.postings.map((p) => (
                  <tr key={p.id} className="border-t border-surface-3">
                    <td className="px-2 py-1 font-mono">{p.account.type}</td>
                    <td className="px-2 py-1 font-mono text-text-mid">{p.account.ownerUserId ?? "—"}</td>
                    <td className={`px-2 py-1 text-right font-mono ${p.amountMinor >= 0n ? "text-win" : "text-loss"}`}>
                      {p.amountMinor > 0n ? "+" : ""}{brand.formatMoney(p.amountMinor)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        ))}
      </div>

      {totalPages > 1 && (
        <div className="mt-4 flex items-center justify-between text-sm text-text-mid">
          <div>Page {page} of {totalPages}</div>
          <div className="flex gap-2">
            {page > 1 && <Link href={`/admin/transactions?kind=${kind}&page=${page - 1}`} className="rounded border border-surface-3 px-3 py-1 hover:border-brand-500">← Prev</Link>}
            {page < totalPages && <Link href={`/admin/transactions?kind=${kind}&page=${page + 1}`} className="rounded border border-surface-3 px-3 py-1 hover:border-brand-500">Next →</Link>}
          </div>
        </div>
      )}
    </div>
  );
}
