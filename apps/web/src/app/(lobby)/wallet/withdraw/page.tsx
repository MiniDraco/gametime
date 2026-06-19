/**
 * User-facing withdrawal request. Creates a PENDING `Withdrawal` row that
 * lands in the admin review queue. The actual money movement (debit USER_CASH
 * → PROVIDER_PAYOUT, then provider payout webhook) happens when the operator
 * releases the request.
 *
 * Pre-checks: KYC verified, no active self-exclusion, sufficient cash.
 */
import { brand } from "@gametime/branding";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { auth, requireUser, userIdFromSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { requestWithdrawal } from "@/lib/withdrawal-actions";

export default async function WithdrawPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; ok?: string }>;
}) {
  await requireUser();
  const session = await auth();
  const userId = userIdFromSession(session)!;
  const sp = await searchParams;

  const [user, wallet] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { kycStatus: true, status: true } }),
    prisma.wallet.findUnique({ where: { userId } }),
  ]);
  const cash = wallet?.cashBalanceMinor ?? 0n;

  const blocked: string | null =
    user?.status === "SELF_EXCLUDED" ? brand.copy.errors.selfExcluded :
    user?.kycStatus !== "VERIFIED"   ? brand.copy.errors.kycRequired :
    null;

  return (
    <div className="flex min-h-screen flex-col">
      <Header balance={cash} />
      <main className="mx-auto w-full max-w-md flex-1 px-4 py-10">
        <h1 className="font-display text-3xl text-text-hi">{brand.copy.lobby.withdrawCta}</h1>

        {sp.ok === "1" && (
          <div className="mt-4 rounded-md border border-win/40 bg-win/10 p-3 text-sm text-win">
            Withdrawal requested. You'll get an email when it's processed.
          </div>
        )}
        {sp.error && (
          <div className="mt-4 rounded-md border border-loss/40 bg-loss/10 p-3 text-sm text-loss">
            {sp.error}
          </div>
        )}

        {blocked ? (
          <div className="mt-6 rounded-lg border border-warn/40 bg-warn/10 p-4 text-sm text-warn">
            {blocked}
            {user?.kycStatus !== "VERIFIED" && (
              <a href="/wallet/kyc" className="mt-2 block text-text-hi underline">Verify identity →</a>
            )}
          </div>
        ) : (
          <form action={requestWithdrawal} className="mt-6 space-y-4 rounded-lg border border-surface-3 bg-surface-1 p-6">
            <div>
              <div className="text-sm text-text-mid">Available</div>
              <div className="mt-1 font-mono text-2xl text-text-hi">{brand.formatMoney(cash)}</div>
            </div>
            <label className="block">
              <span className="mb-1 block text-sm text-text-mid">Amount</span>
              <input
                name="amountMinor" type="number" min="100" step="100" max={Number(cash)} required
                placeholder={brand.formatMoney(0n)}
                className="w-full rounded-md border border-surface-3 bg-surface-2 px-3 py-2 text-text-hi focus:border-brand-500 focus:outline-none"
              />
              <div className="mt-1 text-xs text-text-lo">Enter amount in cents (e.g. 5000 = $50.00).</div>
            </label>
            <button type="submit" className="w-full rounded-md bg-brand-500 py-2 font-medium text-ink hover:bg-brand-400">
              Request withdrawal
            </button>
          </form>
        )}

        <p className="mt-6 text-xs text-text-lo">
          Withdrawals are reviewed by our team and typically processed within 24 hours.
          Funds return to the same payment method used to deposit.
        </p>
      </main>
      <Footer />
    </div>
  );
}
