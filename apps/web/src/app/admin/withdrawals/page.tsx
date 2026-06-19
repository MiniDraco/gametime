/**
 * Withdrawal review queue. Operator releases or holds withdrawals here.
 * Each action writes an AuditLog row and (when releasing) calls the
 * payment provider's `initiatePayout` to dispatch the payment.
 *
 * UI is intentionally dense — this is a back-office tool.
 */
import { brand } from "@gametime/branding";
import { prisma } from "@/lib/prisma";
import { holdWithdrawal, releaseWithdrawal } from "@/lib/withdrawal-actions";

export default async function WithdrawalsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const sp = await searchParams;
  const status = (sp.status ?? "PENDING").toUpperCase();

  const rows = await prisma.withdrawal.findMany({
    where: { status: status as Parameters<typeof prisma.withdrawal.findMany>[0]["where"]["status"] },
    orderBy: { createdAt: "asc" },
    take: 100,
    include: { user: { select: { email: true, kycStatus: true, countryCode: true } } },
  });

  return (
    <div>
      <h1 className="font-display text-2xl text-text-hi">Withdrawal review</h1>
      <p className="mt-1 text-sm text-text-mid">
        Queue of withdrawals awaiting operator action. Releasing dispatches the payment to the licensed processor.
      </p>

      <div className="mt-4 flex gap-2">
        {(["PENDING", "AUTHORIZED", "FAILED", "REFUNDED"] as const).map((s) => (
          <a
            key={s}
            href={`/admin/withdrawals?status=${s}`}
            className={`rounded-md border px-3 py-1 text-xs uppercase ${
              status === s
                ? "border-brand-500 bg-brand-500/20 text-text-hi"
                : "border-surface-3 text-text-mid hover:border-brand-500"
            }`}
          >
            {s}
          </a>
        ))}
      </div>

      <table className="mt-6 w-full overflow-hidden rounded-lg border border-surface-3 text-sm">
        <thead className="bg-surface-2 text-left text-text-mid">
          <tr>
            <th className="px-3 py-2">When</th>
            <th className="px-3 py-2">User</th>
            <th className="px-3 py-2">KYC</th>
            <th className="px-3 py-2">Country</th>
            <th className="px-3 py-2 text-right">Amount</th>
            <th className="px-3 py-2">Hold reason</th>
            <th className="px-3 py-2 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="bg-surface-1 text-text-hi">
          {rows.length === 0 ? (
            <tr><td colSpan={7} className="px-3 py-6 text-center text-text-lo">No withdrawals in this state.</td></tr>
          ) : rows.map((w) => (
            <tr key={w.id} className="border-t border-surface-3">
              <td className="px-3 py-2 font-mono text-xs text-text-mid">{w.createdAt.toISOString().slice(0, 19).replace("T", " ")}</td>
              <td className="px-3 py-2 text-xs">{w.user?.email ?? w.userId}</td>
              <td className={`px-3 py-2 text-xs ${w.user?.kycStatus === "VERIFIED" ? "text-win" : "text-warn"}`}>{w.user?.kycStatus ?? ""}</td>
              <td className="px-3 py-2 font-mono text-xs">{w.user?.countryCode ?? ""}</td>
              <td className="px-3 py-2 text-right font-mono">{brand.formatMoney(w.amountMinor)}</td>
              <td className="px-3 py-2 text-xs text-text-mid">{w.reviewHoldReason ?? ""}</td>
              <td className="px-3 py-2">
                <div className="flex justify-end gap-2">
                  <form action={releaseWithdrawal}>
                    <input type="hidden" name="id" value={w.id} />
                    <button className="rounded border border-win/40 px-3 py-1 text-xs text-win hover:bg-win/10" disabled={w.status !== "PENDING"}>
                      Release
                    </button>
                  </form>
                  <form action={holdWithdrawal} className="flex items-center gap-1">
                    <input type="hidden" name="id" value={w.id} />
                    <input
                      type="text"
                      name="reason"
                      placeholder="hold reason"
                      required
                      className="w-32 rounded border border-surface-3 bg-surface-2 px-2 py-1 text-xs"
                    />
                    <button className="rounded border border-warn/40 px-3 py-1 text-xs text-warn hover:bg-warn/10">
                      Hold
                    </button>
                  </form>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
