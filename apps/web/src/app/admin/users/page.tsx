/**
 * User search + balance / status admin actions.
 *
 * Search matches email (substring) or user ID (exact).
 * Balance adjustments require a reason and write an AuditLog + ADJUSTMENT
 * journal so any operator change is traceable in both ledger and audit.
 */
import Link from "next/link";
import { brand } from "@gametime/branding";
import { prisma } from "@/lib/prisma";
import { adjustBalance, suspendUser, reinstateUser } from "@/lib/user-actions";

export default async function UsersAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const users = q
    ? await prisma.user.findMany({
        where: {
          OR: [{ email: { contains: q, mode: "insensitive" } }, { id: q }],
        },
        include: { wallet: { select: { cashBalanceMinor: true, bonusBalanceMinor: true } } },
        take: 50,
      })
    : [];

  return (
    <div>
      <h1 className="font-display text-2xl text-text-hi">Users</h1>
      <form className="mt-4 flex gap-2">
        <input
          name="q"
          defaultValue={q}
          placeholder="Email or user ID"
          className="w-full max-w-md rounded-md border border-surface-3 bg-surface-2 px-3 py-2 text-text-hi focus:border-brand-500 focus:outline-none"
        />
        <button className="rounded-md bg-brand-500 px-4 py-2 font-medium text-ink hover:bg-brand-400">
          Search
        </button>
      </form>

      <table className="mt-6 w-full overflow-hidden rounded-lg border border-surface-3 text-sm">
        <thead className="bg-surface-2 text-left text-text-mid">
          <tr>
            <th className="px-3 py-2">Email</th>
            <th className="px-3 py-2">Country</th>
            <th className="px-3 py-2">KYC</th>
            <th className="px-3 py-2">Status</th>
            <th className="px-3 py-2 text-right">Balance</th>
            <th className="px-3 py-2 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="bg-surface-1 text-text-hi">
          {users.length === 0 ? (
            <tr><td colSpan={6} className="px-3 py-6 text-center text-text-lo">{q ? "No matches." : "Type a search query above."}</td></tr>
          ) : users.map((u) => (
            <tr key={u.id} className="border-t border-surface-3 align-top">
              <td className="px-3 py-3">
                <div>{u.email}</div>
                {u.displayName && <div className="text-xs text-text-mid">@{u.displayName}</div>}
                <div className="font-mono text-xs text-text-lo">{u.id}</div>
              </td>
              <td className="px-3 py-3 font-mono">{u.countryCode ?? ""}</td>
              <td className={`px-3 py-3 ${u.kycStatus === "VERIFIED" ? "text-win" : u.kycStatus === "REJECTED" ? "text-loss" : "text-warn"}`}>
                {u.kycStatus}
              </td>
              <td className={`px-3 py-3 ${u.status === "ACTIVE" ? "text-text-hi" : u.status === "SELF_EXCLUDED" || u.status === "SUSPENDED" ? "text-loss" : "text-warn"}`}>
                {u.status}
              </td>
              <td className="px-3 py-3 text-right font-mono">
                {brand.formatMoney(u.wallet?.cashBalanceMinor ?? 0n)}
              </td>
              <td className="px-3 py-3">
                <div className="flex flex-col items-end gap-2">
                  <form action={adjustBalance} className="flex items-center gap-1">
                    <input type="hidden" name="userId" value={u.id} />
                    <input
                      type="number" name="amountMinor" placeholder="±cents"
                      required
                      className="w-24 rounded border border-surface-3 bg-surface-2 px-2 py-1 text-xs"
                    />
                    <input
                      type="text" name="reason" placeholder="reason" required
                      className="w-32 rounded border border-surface-3 bg-surface-2 px-2 py-1 text-xs"
                    />
                    <button className="rounded border border-brand-500/40 px-2 py-1 text-xs text-brand-400 hover:bg-brand-500/10">
                      Adjust
                    </button>
                  </form>
                  {u.status === "ACTIVE" ? (
                    <form action={suspendUser}>
                      <input type="hidden" name="userId" value={u.id} />
                      <button className="rounded border border-loss/40 px-2 py-1 text-xs text-loss hover:bg-loss/10">
                        Suspend
                      </button>
                    </form>
                  ) : u.status === "SUSPENDED" ? (
                    <form action={reinstateUser}>
                      <input type="hidden" name="userId" value={u.id} />
                      <button className="rounded border border-win/40 px-2 py-1 text-xs text-win hover:bg-win/10">
                        Reinstate
                      </button>
                    </form>
                  ) : null}
                  <Link href={`/admin/transactions?kind=ADJUSTMENT`} className="text-xs text-text-lo hover:text-text-hi">
                    See adjustments
                  </Link>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
