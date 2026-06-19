import Link from "next/link";
import { brand } from "@gametime/branding";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { auth, requireUser, userIdFromSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export default async function WalletPage() {
  await requireUser();
  const session = await auth();
  const userId = userIdFromSession(session)!;

  const wallet = await prisma.wallet.findUnique({ where: { userId } });
  const cash = wallet?.cashBalanceMinor ?? 0n;
  const bonus = wallet?.bonusBalanceMinor ?? 0n;

  // Last 10 movements: deposits, withdrawals, bets aggregated by net.
  const [deposits, withdrawals] = await Promise.all([
    prisma.deposit.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 5 }),
    prisma.withdrawal.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 5 }),
  ]);

  return (
    <div className="flex min-h-screen flex-col">
      <Header balance={cash} />
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-10">
        <h1 className="font-display text-4xl text-text-hi">{brand.copy.lobby.walletLabel}</h1>

        <div className="mt-6 grid gap-4 md:grid-cols-2">
          <div className="rounded-lg border border-surface-3 bg-surface-1 p-6">
            <div className="text-sm text-text-mid">Cash</div>
            <div className="mt-1 font-mono text-4xl text-text-hi">{brand.formatMoney(cash)}</div>
          </div>
          <div className="rounded-lg border border-surface-3 bg-surface-1 p-6">
            <div className="text-sm text-text-mid">Bonus</div>
            <div className="mt-1 font-mono text-4xl text-text-hi">{brand.formatMoney(bonus)}</div>
            <div className="mt-1 text-xs text-text-lo">Bonus balance is segregated; play-through rules may apply.</div>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/shop" className="rounded-md bg-brand-500 px-5 py-2 font-medium text-ink hover:bg-brand-400">
            {brand.copy.lobby.depositCta}
          </Link>
          <Link href="/wallet/withdraw" className="rounded-md border border-surface-4 px-5 py-2 text-text-hi hover:border-brand-500">
            {brand.copy.lobby.withdrawCta}
          </Link>
          <Link href="/wallet/limits" className="rounded-md border border-surface-4 px-5 py-2 text-text-hi hover:border-brand-500">
            Play limits
          </Link>
          <Link href="/wallet/kyc" className="rounded-md border border-surface-4 px-5 py-2 text-text-hi hover:border-brand-500">
            Identity
          </Link>
        </div>

        <h2 className="mt-10 mb-3 text-sm uppercase tracking-wider text-text-lo">Recent deposits</h2>
        <table className="w-full overflow-hidden rounded-lg border border-surface-3 text-sm">
          <thead className="bg-surface-2 text-left text-text-mid">
            <tr><th className="px-3 py-2">When</th><th className="px-3 py-2">Status</th><th className="px-3 py-2 text-right">Amount</th><th className="px-3 py-2 text-right">Credited</th></tr>
          </thead>
          <tbody className="bg-surface-1 text-text-hi">
            {deposits.length === 0 ? (
              <tr><td colSpan={4} className="px-3 py-4 text-center text-text-lo">No deposits yet.</td></tr>
            ) : deposits.map((d) => (
              <tr key={d.id} className="border-t border-surface-3">
                <td className="px-3 py-2 font-mono text-xs text-text-mid">{d.createdAt.toISOString().slice(0, 19).replace("T", " ")}</td>
                <td className="px-3 py-2 capitalize">{d.status.toLowerCase()}</td>
                <td className="px-3 py-2 text-right font-mono">{brand.formatMoney(d.amountMinor)}</td>
                <td className="px-3 py-2 text-right font-mono">{brand.formatMoney(d.creditMinor)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <h2 className="mt-8 mb-3 text-sm uppercase tracking-wider text-text-lo">Recent withdrawals</h2>
        <table className="w-full overflow-hidden rounded-lg border border-surface-3 text-sm">
          <thead className="bg-surface-2 text-left text-text-mid">
            <tr><th className="px-3 py-2">When</th><th className="px-3 py-2">Status</th><th className="px-3 py-2 text-right">Amount</th></tr>
          </thead>
          <tbody className="bg-surface-1 text-text-hi">
            {withdrawals.length === 0 ? (
              <tr><td colSpan={3} className="px-3 py-4 text-center text-text-lo">No withdrawals yet.</td></tr>
            ) : withdrawals.map((w) => (
              <tr key={w.id} className="border-t border-surface-3">
                <td className="px-3 py-2 font-mono text-xs text-text-mid">{w.createdAt.toISOString().slice(0, 19).replace("T", " ")}</td>
                <td className="px-3 py-2 capitalize">{w.status.toLowerCase()}</td>
                <td className="px-3 py-2 text-right font-mono">{brand.formatMoney(w.amountMinor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </main>
      <Footer />
    </div>
  );
}
