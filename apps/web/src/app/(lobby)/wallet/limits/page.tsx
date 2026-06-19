/**
 * Player-facing RG controls. Three sections:
 *   1. Deposit / loss limits (decreases immediate, increases queued)
 *   2. Cool-off (24h to 6 weeks)
 *   3. Self-exclusion (180 days to 5 years, or indefinite)
 *
 * Required by every regulator. Helpline always visible at the bottom.
 */
import { brand } from "@gametime/branding";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { auth, requireUser, userIdFromSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getCurrentLimits } from "@/lib/rg";
import { setRgLimitAction, applyCooloffAction, selfExcludeAction } from "@/lib/rg-actions";

export default async function LimitsPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  await requireUser();
  const session = await auth();
  const userId = userIdFromSession(session)!;
  const sp = await searchParams;

  const [user, limits, pendingIncreases] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { status: true, cooloffUntil: true, selfExcludedUntil: true } }),
    getCurrentLimits(userId),
    prisma.rgLimit.findMany({
      where: { userId, replacedAt: null, effectiveAt: { gt: new Date() } },
      orderBy: { effectiveAt: "asc" },
    }),
  ]);

  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10">
        <h1 className="font-display text-3xl text-text-hi">{brand.copy.responsibleGambling.title}</h1>
        <p className="mt-1 text-sm text-text-mid">
          You can set limits, take a break, or self-exclude at any time.
        </p>

        {sp.ok === "1" && (
          <div className="mt-4 rounded-md border border-win/40 bg-win/10 p-3 text-sm text-win">
            Saved.
          </div>
        )}
        {sp.error && (
          <div className="mt-4 rounded-md border border-loss/40 bg-loss/10 p-3 text-sm text-loss">
            {sp.error}
          </div>
        )}

        {/* Deposit limits */}
        <section className="mt-8">
          <h2 className="mb-3 text-sm uppercase tracking-wider text-text-lo">Deposit limits</h2>
          <div className="grid gap-3 md:grid-cols-3">
            <LimitCard scope="DEPOSIT_DAILY"   label="Daily"   value={limits.dailyDepositMinor}   />
            <LimitCard scope="DEPOSIT_WEEKLY"  label="Weekly"  value={limits.weeklyDepositMinor}  />
            <LimitCard scope="DEPOSIT_MONTHLY" label="Monthly" value={limits.monthlyDepositMinor} />
          </div>
          <p className="mt-2 text-xs text-text-lo">
            Reductions take effect immediately. Increases take effect after a {process.env.RG_COOLOFF_INCREASE_DELAY_HOURS ?? "24"}-hour cooling-off period.
          </p>
          {pendingIncreases.length > 0 && (
            <div className="mt-3 rounded-md border border-warn/30 bg-warn/10 p-3 text-xs text-warn">
              <div className="mb-1 font-medium">Pending increases</div>
              <ul>
                {pendingIncreases.map((p) => (
                  <li key={p.id}>
                    {p.scope}: {brand.formatMoney(p.valueMinor)} — effective{" "}
                    {p.effectiveAt.toISOString().slice(0, 16).replace("T", " ")}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        {/* Cool-off */}
        <section className="mt-10">
          <h2 className="mb-3 text-sm uppercase tracking-wider text-text-lo">Take a break (cool-off)</h2>
          <div className="rounded-lg border border-surface-3 bg-surface-1 p-5">
            <p className="text-sm text-text-mid">
              Lock yourself out for 24 hours up to 6 weeks. Login is blocked during the period.
            </p>
            <form action={applyCooloffAction} className="mt-4 flex items-end gap-3">
              <label className="block">
                <span className="mb-1 block text-xs text-text-lo">Hours (24–1008)</span>
                <input
                  type="number" name="hours" min={24} max={1008} defaultValue={168}
                  className="w-32 rounded-md border border-surface-3 bg-surface-2 px-3 py-2 text-text-hi focus:border-brand-500 focus:outline-none"
                />
              </label>
              <button className="rounded-md bg-warn/20 px-4 py-2 text-warn ring-1 ring-warn/40 hover:bg-warn/30">
                {brand.copy.responsibleGambling.coolOffCta}
              </button>
            </form>
            {user?.cooloffUntil && (
              <div className="mt-3 text-xs text-warn">
                Currently on cool-off until {user.cooloffUntil.toISOString().replace("T", " ").slice(0, 16)}.
              </div>
            )}
          </div>
        </section>

        {/* Self-exclusion */}
        <section className="mt-10">
          <h2 className="mb-3 text-sm uppercase tracking-wider text-text-lo">Self-exclude</h2>
          <div className="rounded-lg border border-loss/30 bg-loss/5 p-5">
            <p className="text-sm text-text-mid">
              Self-exclusion blocks login, deposits, and play for the chosen duration. Minimum 6 months.
              Reversal is not automatic — contact support after the period to re-open the account.
            </p>
            {user?.status === "SELF_EXCLUDED" ? (
              <div className="mt-4 text-sm text-loss">
                Account is currently self-excluded
                {user.selfExcludedUntil ? ` until ${user.selfExcludedUntil.toISOString().slice(0, 10)}` : " indefinitely"}.
              </div>
            ) : (
              <form action={selfExcludeAction} className="mt-4 grid gap-3 md:grid-cols-3">
                <label className="block">
                  <span className="mb-1 block text-xs text-text-lo">Duration</span>
                  <select
                    name="days"
                    className="w-full rounded-md border border-surface-3 bg-surface-2 px-3 py-2 text-text-hi"
                  >
                    <option value="180">6 months</option>
                    <option value="365">1 year</option>
                    <option value="730">2 years</option>
                    <option value="1825">5 years</option>
                    <option value="indefinite">Indefinite</option>
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs text-text-lo">Type "I+UNDERSTAND" to confirm</span>
                  <input
                    name="confirm" type="text" required
                    className="w-full rounded-md border border-surface-3 bg-surface-2 px-3 py-2 text-text-hi"
                  />
                </label>
                <div className="flex items-end">
                  <button className="rounded-md bg-loss/20 px-4 py-2 text-loss ring-1 ring-loss/40 hover:bg-loss/30">
                    {brand.copy.responsibleGambling.selfExcludeCta}
                  </button>
                </div>
              </form>
            )}
          </div>
        </section>

        <p className="mt-10 text-center text-xs text-text-lo">
          Need to talk to someone? <a className="underline" href={brand.config.responsibleGambling.helplineUrl} target="_blank" rel="noopener">{brand.config.responsibleGambling.helplineLabel}</a> · {brand.config.responsibleGambling.helplinePhone}
        </p>
      </main>
      <Footer />
    </div>
  );
}

function LimitCard({ scope, label, value }: { scope: string; label: string; value: bigint }) {
  return (
    <div className="rounded-lg border border-surface-3 bg-surface-1 p-4">
      <div className="text-xs uppercase tracking-wider text-text-lo">{label}</div>
      <div className="mt-1 font-mono text-2xl text-text-hi">{brand.formatMoney(value)}</div>
      <form action={setRgLimitAction} className="mt-3 flex gap-2">
        <input type="hidden" name="scope" value={scope} />
        <input
          type="number" name="valueMajor" min={0} max={100000} required
          placeholder="0"
          className="w-full rounded-md border border-surface-3 bg-surface-2 px-2 py-1 text-sm"
        />
        <button className="rounded-md border border-brand-500/40 px-3 py-1 text-xs text-brand-400 hover:bg-brand-500/10">
          Set
        </button>
      </form>
    </div>
  );
}
